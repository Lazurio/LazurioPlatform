// The GitHub intake: what a finished run left on GitHub and who is next. A bot
// names its result in the last line of its work (lazurio/work.md in
// Lazurio/lazurio-bots); here the claim is checked against GitHub. The intake
// (./intake.ts) asks GitHub and records; the contract is docs/intake.md and
// tests/intake/.
import type { z } from "zod";

import { isAnswer } from "./answer";
import { blockedMarker, type RunReceipt, retryableBlock } from "./recovery";
import {
  type GithubReview,
  leavesApprovalToOwner,
  type login,
  sameAccount,
} from "./review";

/** What a run may end with besides a verdict, which GitHub shows without a claim. */
export const RESULT_KINDS = ["commented", "handed-over", "blocked"] as const;
type ResultKind = (typeof RESULT_KINDS)[number];

export type WaitingKind =
  | ResultKind
  | "approved"
  | "changes-requested"
  | "needs-person";

/** On whom a pull request the account has dealt with waits, and since when. */
export interface Waiting {
  kind: WaitingKind;
  /** GitHub logins; empty when only the person responsible for the bots can help and the settings name none. */
  on: string[];
  url?: string | undefined;
  since: number;
}

type Account = { login: string; id?: number | undefined };
type People = {
  author: string;
  assignees: ReadonlyArray<{ login: string }>;
  reviewers: ReadonlyArray<{ login: string }>;
};
/** The highest ids of a review and a comment right before the run was handed
 * over. Ids only grow, so only what lies above is the run's own, however close
 * in time an earlier run was. */
export interface RunFloor {
  review?: number | undefined;
  comment?: number | undefined;
}
interface Comment {
  id: number;
  user?: z.output<typeof login> | null | undefined;
  body?: string | null | undefined;
  created_at: string;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The people a text addresses: `@login` outside code and quotes, never a team. */
export function addressed(text: string, account: string): string[] {
  const plain = text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*\s*$|(?![\s\S]))/gm,
      "",
    )
    .replace(/`[^`\n]*`/g, "")
    .replace(/^ {0,3}>.*$/gm, "");
  const found: string[] = [];
  for (const [, name] of plain.matchAll(
    /(?<![\w./@-])@([a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38})(?![\w/-])/gi,
  ))
    if (
      name &&
      !same(name, account) &&
      !found.some((other) => same(other, name))
    )
      found.push(name);
  return found.slice(0, 5);
}

/** The review or comment a claim points at; null unless it is one of this pull request. */
function placeOf(
  url: string | undefined,
  repo: string,
  number: number,
): { review?: number; comment?: number } | null {
  let parsed: URL;
  try {
    parsed = new URL(url ?? "");
  } catch {
    return null;
  }
  if (!same(parsed.pathname.replace(/\/$/, ""), `/${repo}/pull/${number}`))
    return null;
  const [, kind, id] =
    /^#(pullrequestreview|issuecomment)-(\d{1,15})$/.exec(parsed.hash) ?? [];
  if (!id) return null;
  return kind === "issuecomment"
    ? { comment: Number(id) }
    : { review: Number(id) };
}

/** Without a floor nobody can say whose it is, so it is no run's. */
const isOwn = (id: number | undefined, floor: number | undefined): boolean =>
  id !== undefined && floor !== undefined && id > floor;

/** The result a run that ended on its own claims, as GitHub holds it: a
 * finished COMMENTED review of this head, or a comment of this attempt about
 * it, by the account, that addresses a person who can act on it. Anything less
 * is no result, above all a comment that leaves open who is next. */
export async function resultOnGithub(
  run: RunReceipt | null,
  pull: { repository: string; number: number; head: string } & People,
  account: Account,
  floor: RunFloor,
  read: {
    reviews: () => Promise<GithubReview[]>;
    comment: (id: number) => Promise<Comment | undefined>;
    canWrite: (login: string) => Promise<boolean>;
  },
): Promise<Waiting | undefined> {
  const claim = run?.status === "completed" ? run.result : undefined;
  const kind = RESULT_KINDS.find((known) => known === claim?.kind);
  const place = placeOf(claim?.url, pull.repository, pull.number);
  if (!kind || !place) return undefined;
  let text: string;
  let at: number;
  if (kind === "commented") {
    const review = (await read.reviews()).find(
      (entry) => entry.id !== undefined && entry.id === place.review,
    );
    at = Date.parse(review?.submitted_at ?? "");
    if (
      review?.state !== "COMMENTED" ||
      review.commit_id !== pull.head ||
      !sameAccount(review.user, account) ||
      !isOwn(review.id, floor.review)
    )
      return undefined;
    text = review.body ?? "";
  } else {
    const comment =
      place.comment === undefined
        ? undefined
        : await read.comment(place.comment);
    text = comment?.body ?? "";
    at = Date.parse(comment?.created_at ?? "");
    const blocked = text.split("\n", 1)[0]?.trim() === blockedMarker(pull.head);
    if (
      !comment ||
      !sameAccount(comment.user, account) ||
      !text.includes(pull.head) ||
      isAnswer(text) ||
      blocked !== (kind === "blocked") ||
      retryableBlock({ body: text, at }, pull.head) ||
      !isOwn(comment.id, floor.comment)
    )
      return undefined;
  }
  const involved = [
    pull.author,
    ...[...pull.assignees, ...pull.reviewers].map((user) => user.login),
  ];
  const on: string[] = [];
  for (const name of addressed(text, account.login))
    if (
      involved.some((login) => same(login, name)) ||
      (await read.canWrite(name))
    )
      on.push(name);
  return on.length ? { kind, on, url: claim?.url, since: at } : undefined;
}

const others = (
  users: ReadonlyArray<{ login: string }>,
  account: string,
): string[] =>
  users.map((user) => user.login).filter((login) => !same(login, account));

/** Who is next after a verdict: the author after a request for changes, whoever completes the change after an approval. */
const after = (
  verdict: "approved" | "changes-requested",
  people: People,
  account: string,
): string[] => {
  const assigned = others(people.assignees, account);
  return verdict === "approved" && assigned.length
    ? assigned
    : others([{ login: people.author }], account);
};

/** On whom the account's own verdict on this head leaves the pull request. */
export function afterVerdict(
  reviews: readonly GithubReview[],
  head: string,
  account: Account,
  people: People,
): Waiting | undefined {
  const review = reviews
    .filter(
      (entry) =>
        entry.commit_id === head &&
        sameAccount(entry.user, account) &&
        (["APPROVED", "CHANGES_REQUESTED"].includes(entry.state) ||
          leavesApprovalToOwner(entry, head)),
    )
    .at(-1);
  const since = Date.parse(review?.submitted_at ?? "");
  if (!review || !Number.isFinite(since)) return undefined;
  const place = { url: review.html_url, since };
  if (review.state === "COMMENTED") {
    const named = addressed(review.body ?? "", account.login);
    return {
      kind: "commented",
      on: named.length ? named : others(people.reviewers, account.login),
      ...place,
    };
  }
  const kind = review.state === "APPROVED" ? "approved" : "changes-requested";
  return { kind, on: after(kind, people, account.login), ...place };
}

/** The same once one of those it waited on has reviewed this head. */
export function movedOn(
  waiting: Waiting,
  reviews: readonly GithubReview[],
  head: string,
  account: Account,
  people: People,
): Waiting {
  const review = reviews
    .filter(
      (entry) =>
        entry.commit_id === head &&
        ["APPROVED", "CHANGES_REQUESTED"].includes(entry.state) &&
        waiting.on.some((login) => same(login, entry.user?.login ?? "")) &&
        Date.parse(entry.submitted_at ?? "") >= waiting.since,
    )
    .at(-1);
  if (!review) return waiting;
  const kind = review.state === "APPROVED" ? "approved" : "changes-requested";
  return {
    kind,
    on: after(kind, people, account.login),
    url: review.html_url,
    since: Date.parse(review.submitted_at ?? ""),
  };
}
