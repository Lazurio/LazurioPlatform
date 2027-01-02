import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ContentGitHub, GitHubRepository } from "../content/github";
import { organizationDashboardUrl } from "../launchpad/shell-document";
import { creatorAccess } from "./module-create-private";

// A private Application whose repositories the Organization's overview founds
// (`governance.member_applications` is `"service"`; decision F52's addendum
// of 2027-01-02). This command creates nothing on GitHub. The Member confirms
// each repository on the overview's page, the service there creates it and
// lets them in as `maintain`, and this command puts content in only after the
// service checked once more, for this very question, who can get in:
//
//   - the command writes a question with a random code into the repository's
//     topics (`lazurio-ask-<code>`), which the founder may write;
//   - the service starts its check only after it read that question, and
//     answers with the same code (`lazurio-checked-<code>`);
//   - the command starts its push at most 30 seconds after its question, by
//     its own clock, whatever was slow on the way: the service, GitHub or
//     this Machine. A later answer is worth nothing; it asks with a new code.
//     What it pushes is complete before the question.
//
// The service reads what GitHub does not show the founder (Teams without a
// person, invitations, deploy keys, GitHub Apps). What the founder can read,
// the command reads itself after the answer.

/** From a question to the start of the push, at most. */
export const insertionLimitMs = 30_000;
/** How long one repository waits for the person on the overview's page. */
export const personWaitMs = 10 * 60_000;
const lookMs = 2_000;

const ours = /^lazurio-(?:ask|checked)-/;

/** The time and the codes; a test's own in tests. */
export type FoundingClock = Readonly<{
  /** Milliseconds since this call, the Machine's sleep included; `Infinity`
   * where that is not known. */
  stopwatch: () => () => number;
  sleep: (ms: number) => Promise<unknown>;
  code: () => string;
}>;

/** The time since the Machine started by Linux's `/proc/uptime`: it counts
 * the Machine's sleep and nobody sets it, unlike the monotonic clock, which
 * stands still meanwhile, and the wall clock. */
export const uptimeStopwatch =
  (read = () => readFileSync("/proc/uptime", "utf8")) =>
  () => {
    const uptime = () => {
      try {
        const seconds = /^(\d+\.\d+) /.exec(read())?.[1];
        return seconds === undefined ? null : Number(seconds) * 1_000;
      } catch {
        return null;
      }
    };
    const from = uptime();
    return () => {
      const now = uptime();
      return from === null || now === null || now < from
        ? Number.POSITIVE_INFINITY
        : now - from;
    };
  };

export const foundingClock: FoundingClock = Object.freeze({
  stopwatch: uptimeStopwatch(),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  code: () => randomBytes(12).toString("hex"),
});

/** The overview's page where the person founds the repository, or allows the
 * insertion into it, with the plan filled in. Opening it does nothing. */
export function foundingPage(
  organization: string,
  plan: Readonly<{ name: string; description: string; data: boolean }>,
): string {
  const query = new URLSearchParams({
    name: plan.name,
    description: plan.description,
    ...(plan.data ? { data: "true" } : {}),
    insert: "true",
  });
  return `${organizationDashboardUrl(organization)}/new-application?${query}`;
}

type Reads = Pick<ContentGitHub, "repository" | "read" | "owners">;

/** One repository the overview founds. */
export type FoundedRepository = Readonly<{
  owner: string;
  name: string;
  /** The Member who founds it. */
  creator: string;
  page: string;
  /** The branch the command pushes. */
  branch: string;
}>;

export type FoundedState =
  /** Not there, or not the Member's yet. */
  | Readonly<{ kind: "waiting" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{
      kind: "ready";
      repository: GitHubRepository;
      /** It has one commit on `branch` and nothing else, as an interrupted run
       * leaves it. Whether it is that run's, only its content says. */
      filled: boolean;
    }>
  /** Another repository of that name, or one with other content. */
  | Readonly<{ kind: "other"; detail: string }>;

/** What GitHub says of the repository now. Reads only. */
export async function foundedState(
  github: Pick<Reads, "repository" | "read">,
  target: FoundedRepository,
): Promise<FoundedState> {
  const answer = await github.repository(target.owner, target.name);
  if (answer.kind === "missing") return { kind: "waiting" };
  if (answer.kind === "unavailable") return { kind: "unavailable" };
  const { repository } = answer;
  const { fullName } = repository;
  if (!repository.private)
    return { kind: "other", detail: `${fullName} is not private` };
  if (repository.archived)
    return { kind: "other", detail: `${fullName} is archived` };
  // Who creates a repository by hand is its admin; the service never makes
  // the founder one.
  if (repository.permission === "admin")
    return {
      kind: "other",
      detail: `${fullName} was not founded in the Organization's overview`,
    };
  // Until the service lets the founder in, the Organization's base
  // permission may already show it to them.
  if (repository.permission !== "maintain") return { kind: "waiting" };
  const branches = await github.read?.(
    `repos/${fullName}/branches?per_page=100`,
  );
  if (branches?.kind !== "read" || !Array.isArray(branches.value))
    return { kind: "unavailable" };
  const names = branches.value.map((branch) => branch?.name);
  if (names.length === 0) return { kind: "ready", repository, filled: false };
  if (names.length === 1 && names[0] === target.branch) {
    const commits = await github.read?.(
      `repos/${fullName}/commits?sha=${target.branch}&per_page=2`,
    );
    if (commits?.kind !== "read" || !Array.isArray(commits.value))
      return { kind: "unavailable" };
    if (commits.value.length === 1)
      return { kind: "ready", repository, filled: true };
  }
  return { kind: "other", detail: `${fullName} already has content` };
}

export type FoundingStop = Readonly<{
  kind: "stopped";
  code:
    | "founding-not-finished"
    | "insertion-not-allowed"
    | "repository-exists"
    | "access-too-wide";
  detail: string;
}>;

const stopped = (code: FoundingStop["code"], detail: string): FoundingStop => ({
  kind: "stopped",
  code,
  detail,
});

/** Waits until the overview founded the repository and let the Member in. */
export async function awaitFounded(
  github: Pick<Reads, "repository" | "read">,
  target: FoundedRepository,
  clock: FoundingClock,
): Promise<Extract<FoundedState, { kind: "ready" }> | FoundingStop> {
  const waited = clock.stopwatch();
  for (;;) {
    const state = await foundedState(github, target);
    if (state.kind === "ready") return state;
    if (state.kind === "other")
      return stopped("repository-exists", state.detail);
    if (waited() >= personWaitMs)
      return stopped(
        "founding-not-finished",
        state.kind === "unavailable"
          ? `GitHub did not say whether ${target.owner}/${target.name} is founded`
          : `${target.owner}/${target.name} was not founded within 10 minutes`,
      );
    await clock.sleep(lookMs);
  }
}

/**
 * Lets `insert` run once the service answered a question of this command and
 * only the founder and the Owners reach the `founded` repository, still as it
 * was. Everything read for the decision is read after the question. `inTime`
 * says whether the 30 seconds since it are not over; `insert` asks it right
 * before its push starts, and answers `not-started` when they are, so that
 * the next question is asked.
 */
export async function insertAllowed<T>(
  github: Reads & Pick<ContentGitHub, "write">,
  target: FoundedRepository,
  founded: Extract<FoundedState, { kind: "ready" }>,
  clock: FoundingClock,
  insert: (inTime: () => boolean) => Promise<T | "not-started">,
): Promise<Readonly<{ kind: "inserted"; value: T }> | FoundingStop> {
  const { fullName, databaseId } = founded.repository;
  const path = `repos/${fullName}/topics`;
  const topics = async (): Promise<string[] | null> => {
    const answer = await github.read?.(path);
    if (answer?.kind !== "read") return null;
    const { names } = (answer.value ?? {}) as { names?: unknown };
    return Array.isArray(names) &&
      names.every((name): name is string => typeof name === "string")
      ? names
      : null;
  };
  /** The repository's own topics, with this command's `question` or none. */
  const ask = async (question: string | null) => {
    const names = await topics();
    if (names === null) return false;
    const kept = names.filter((name) => !ours.test(name));
    if (question === null && kept.length === names.length) return true;
    await github.write?.("PUT", path, {
      names: [...kept, ...(question === null ? [] : [question])],
    });
    // Whether GitHub took it, only the answer says.
    return true;
  };

  const waited = clock.stopwatch();
  let why = `nobody allowed it in the Organization's overview`;
  try {
    while (waited() < personWaitMs) {
      const code = clock.code();
      const since = clock.stopwatch();
      if (!(await ask(`lazurio-ask-${code}`))) {
        await clock.sleep(lookMs);
        continue;
      }
      let answered = false;
      while (!answered && since() < insertionLimitMs) {
        await clock.sleep(lookMs);
        answered =
          (await topics())?.includes(`lazurio-checked-${code}`) === true;
      }
      if (!answered) continue;
      const [state, access] = await Promise.all([
        foundedState(github, target),
        // GitHub names the Teams of a repository only to its admins. Their
        // people are in this list, and the service checked the Teams.
        creatorAccess(github, fullName, target.owner, target.creator, {
          teams: false,
        }),
      ]);
      if (access.kind === "others")
        return stopped(
          "access-too-wide",
          `${fullName} is also reached by ${access.who.join(", ")}`,
        );
      if (
        state.kind === "other" ||
        (state.kind === "ready" &&
          (state.filled !== founded.filled ||
            state.repository.databaseId !== databaseId))
      )
        return stopped(
          "repository-exists",
          state.kind === "other"
            ? state.detail
            : `${fullName} changed while the command waited`,
        );
      if (state.kind !== "ready" || access.kind !== "creator-only") {
        why =
          access.kind === "unverified"
            ? access.detail
            : "GitHub did not give the repository's state";
        await clock.sleep(lookMs);
        continue;
      }
      const value = await insert(() => since() < insertionLimitMs);
      if (value !== "not-started") return { kind: "inserted", value };
      why = "every answer came later than 30 seconds after its question";
    }
    return stopped(
      "insertion-not-allowed",
      `Within 10 minutes nothing went into ${fullName}: ${why}`,
    );
  } finally {
    // A question nobody waits for any more, and the answer that was used.
    await ask(null).catch(() => undefined);
  }
}
