// The GitHub intake: what it says to a request it does not start. Every
// request GitHub shows for the account is begun or answered on its pull
// request within ANSWER_WITHIN_MS. The intake (./intake.ts) asks GitHub and
// posts; the contract is docs/intake.md and tests/intake/.
import type { z } from "zod";

import { latestAssignment, type Notice } from "./assignment";
import { PACE_CAP_MS, PACE_SPREAD } from "./pace";
import { type eventsSchema, type login, pendingRequest } from "./review";

export const ANSWER_WITHIN_MS = 15 * 60_000;
/** What one poll may take, its pauses between searches included. */
const POLL_MS = 2 * 60_000;

/** How old a request that still waits may be before it is told: the poll after this one would come too late. */
export const answerAfterMs = (intervalMs: number): number =>
  Math.max(
    0,
    ANSWER_WITHIN_MS -
      Math.max(intervalMs * (1 + PACE_SPREAD), PACE_CAP_MS) -
      POLL_MS,
  );

/** A person's request as GitHub recorded it. */
export interface Ask {
  kind: "review" | "assignment";
  /** The GitHub event that made it. */
  id: number;
  at: number;
  /** Made to a team the account is in, so others were asked too. */
  team?: boolean | undefined;
}

/** The latest request that stands for the account; an older one is answered with it. */
export function standingAsk(
  events: z.output<typeof eventsSchema>,
  pull: {
    requested: ReadonlyArray<z.output<typeof login>>;
    assigned: boolean;
    /** Whether the search found a request, by name or through a team. */
    sought: boolean;
  },
  account: { login: string; id?: number | undefined },
  /** Since when an assignment hands work over; undefined while it does not. */
  assignmentsSince: number | undefined,
): Ask | undefined {
  const isAccount = (user: z.output<typeof login> | null | undefined) =>
    user?.login.toLowerCase() === account.login.toLowerCase() &&
    (account.id === undefined ||
      user.id === undefined ||
      user.id === account.id);
  const asks: Ask[] = [];
  if (pull.requested.some(isAccount)) {
    const request = pendingRequest(events, isAccount);
    if (request)
      asks.push({ kind: "review", id: request.eventId, at: request.at });
  } else if (pull.sought) {
    const request = events
      .filter(
        (event) =>
          event.event === "review_requested" && !event.requested_reviewer,
      )
      .at(-1);
    if (request?.id)
      asks.push({
        kind: "review",
        id: request.id,
        at: Date.parse(request.created_at),
        team: true,
      });
  }
  if (pull.assigned && assignmentsSince !== undefined) {
    const event = latestAssignment(events, account.login);
    const at = Date.parse(event?.created_at ?? "");
    if (
      event?.id &&
      event.event === "assigned" &&
      event.assigner &&
      !isAccount(event.assigner) &&
      at > assignmentsSince
    )
      asks.push({ kind: "assignment", id: event.id, at });
  }
  return asks
    .filter((ask) => Number.isFinite(ask.at))
    .sort((a, b) => a.at - b.at)
    .at(-1);
}

const named = (ask: Ask): string =>
  `The ${ask.kind === "review" ? "review request" : "assignment"} of this pull request (event ${ask.id})`;

/** Whether a comment is an answer of the intake and no note of the team. */
export const isAnswer = (body: string): boolean =>
  /^The (?:review request|assignment) of this pull request \(event \d+\) /.test(
    body,
  );

const elsewhere = (ask: Ask): string =>
  ask.kind === "review"
    ? "ask another reviewer with write access to this repository"
    : "assign it to another person with write access to this repository";
const responsible = (persona: string, escalate: string | undefined): string =>
  escalate
    ? `@${escalate}, the person responsible for ${persona},`
    : `the person responsible for ${persona}`;
const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** From an owner the settings leave out. */
export const outsideAnswer = (
  ask: Ask,
  repo: string,
  number: number,
  persona: string,
  escalate: string | undefined,
): Notice => {
  const lead = `${named(ask)} is not taken over here`;
  return {
    key: `answer:outside:${repo}#${number}:${ask.id}`,
    lead,
    body: [
      `${lead}: ${persona} takes no work from \`${repo.split("/")[0]}\`.`,
      "",
      `${capital(elsewhere(ask))}. Only ${responsible(persona, escalate)} can change which owners it works for.`,
      "",
      `— ${persona}`,
    ].join("\n"),
    what: "its request is not taken over from this owner",
  };
};

export const draftAnswer = (
  ask: Ask,
  repo: string,
  number: number,
  persona: string,
): Notice => {
  const lead = `${named(ask)} is not taken over while it is a draft`;
  return {
    key: `answer:draft:${repo}#${number}:${ask.id}`,
    lead,
    body: [
      `${lead}.`,
      "",
      `Mark the pull request ready for review and ${persona} picks it up; no new request is needed. If you want a look at the draft itself, ${elsewhere(ask)}.`,
      "",
      `— ${persona}`,
    ].join("\n"),
    what: "its request waits until it is no draft",
  };
};

/** Why an accepted request has not started, by the intake's state or its own rule. Never the words of an error: they may name a person's files. */
const WAITS: Readonly<Record<string, { why: string; person?: boolean }>> = {
  earlier: { why: "earlier work on this pull request has not ended" },
  queued: { why: "other work is before it" },
  queue_full: { why: "it has as much other work as it may at once" },
  paused: {
    why: "a person paused the work that comes from GitHub",
    person: true,
  },
  ai_signed_out: { why: "its AI is signed out", person: true },
  disk_low: {
    why: "its Environment is short of room on the disk",
    person: true,
  },
  bots_unreachable: { why: "Lazurio Bots does not answer", person: true },
  no_target: {
    why: "the bot that should do it does not exist in its Environment",
    person: true,
  },
};

export const waitingAnswer = (
  ask: Ask,
  repo: string,
  number: number,
  persona: string,
  wait: string,
  escalate: string | undefined,
): Notice => {
  const { why, person } = WAITS[wait] ?? {
    why: "it could not be handed over",
    person: true,
  };
  const lead = `${named(ask)} is taken over and waits`;
  return {
    key: `answer:waits:${repo}#${number}:${ask.id}`,
    lead,
    body: [
      `${lead}: ${why}.`,
      "",
      `It starts by itself once that has passed; no new request is needed.${person ? ` ${capital(responsible(persona, escalate))} has to look at it.` : ""} If you cannot wait, ${elsewhere(ask)}.`,
      "",
      `— ${persona}`,
    ].join("\n"),
    what: `its request waits: ${why}`,
  };
};
