// The GitHub intake: polling of GitHub for real work, without a model.
//
// It asks GitHub, under the signed-in `gh` CLI of this service's user, which
// pull requests need the account (a review request, a new head of one it
// reviewed, an assignment, a deployment to approve) and hands each to one bot
// of this Environment once, through Lazurio Bots (../work.ts). Bots queues it,
// runs it and says how it stands; what it means, whether it is tried again and
// who is told is decided here. Idle polls never start a turn.
//
// Contract: docs/intake.md and tests/intake/. Taken over from
// Lazurio/OpenMausBot (server/github-intake.ts at 9fe7948), where it ran
// inside the bots' server.
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { type WorkDoor, WorkRefusal } from "../work";
import {
  answerAfterMs,
  draftAnswer,
  outsideAnswer,
  standingAsk,
  waitingAnswer,
} from "./answer";
import {
  assignmentFacts,
  assignmentRefusal,
  endedCompletion,
  handoffOf,
  independentlyApproved,
  latestAssignment,
  type Notice,
  ownPullRequest,
  refusedAssignment,
} from "./assignment";
import {
  type GithubIntakeConfig,
  INTAKE_DEFAULTS,
  repoPatternRegex,
} from "./config";
import {
  approvalPayload,
  approvalRecord,
  deploymentDecision,
  deploymentFacts,
  deploymentReads,
  pendingApprovals,
  runPull,
} from "./deployments";
import {
  GhError,
  type GhRunner,
  ghFailure,
  ghText,
  longestRefusal,
  type RateLimit,
  statedWaitMs,
} from "./gh";
import type { JsonValue } from "./json";
import { hasPublishMarker, PUBLISH_MARKER } from "./marker";
import { pollDelayMs, refusalLine, spacedSearches } from "./pace";
import { INTAKE_INSTRUCTIONS, QA_INTAKE_INSTRUCTIONS } from "./prompts";
import {
  type AttemptFloor,
  answeredKey,
  attemptCategories,
  endedReview,
  FAULT_TOLD_MS,
  faultBackoffMs,
  faultLead,
  faultNotice,
  faultOf,
  HANDED_OVER,
  hasVerdict,
  headSince,
  lastHandedOver,
  notesFloorOf,
  oldestOwed,
  type ProgressAt,
  previousAttempt,
  qaRecoveryLead,
  type RunReceipt,
  recoveryLead,
  recoveryNotice,
  retryAt,
  retryableBlock,
  runStanding,
  type TeamNotes,
  teamNotes,
  type WorkLive,
} from "./recovery";
import { afterVerdict, movedOn, resultOnGithub, type Waiting } from "./result";
import {
  ACTIVE_RUN,
  attemptKey,
  attemptOf,
  commitSchema,
  deliveryConcerns,
  deliveryIdFor,
  eventsSchema,
  login,
  type ReviewDelivery,
  type ReviewReads,
  reviewPlan,
  reviewsSchema,
} from "./review";
import { type SearchHit, searchPullRequests } from "./search";

export { type GithubIntakeConfig, githubIntakeConfigFromEnv } from "./config";
export { hasPublishMarker, PUBLISH_MARKER };

/** Unfinished runs the source may hold; the leader distributes them. */
export const INTAKE_MAX_PENDING_RUNS = 6;

const GH_CONCURRENCY = 4;
const LIST_PAGES = 10;
const REPO_REFRESH_MS = 15 * 60_000;
const MAX_RECORDS = 10_000;
const RECORD_TTL_MS = 180 * 24 * 60 * 60_000;
const RECENT = 50;
/** An answer GitHub refused is not tried again sooner: some conversations never take one. */
const ANSWER_RETRY_MS = 5 * 60_000;
/** Part of every settled signature, so a version whose judgement differs judges every pull request once again. */
const DECISIONS = 2;

// ── GitHub response shapes (only the fields the intake reads) ─────────────

const userSchema = login;
const repoListSchema = z.array(
  z.object({
    full_name: z.string(),
    archived: z.boolean().optional(),
    owner: z.object({ login: z.string(), type: z.string().optional() }),
    permissions: z.object({ push: z.boolean().optional() }).optional(),
  }),
);
const pullSchema = z.object({
  number: z.number().int(),
  title: z.string().optional().default(""),
  html_url: z.string(),
  state: z.string(),
  draft: z.boolean().optional().default(false),
  user: login.nullable().optional(),
  head: z.object({ sha: z.string() }),
  base: z.object({ ref: z.string() }).optional(),
  assignees: z.array(login).nullable().optional(),
  requested_reviewers: z.array(login).nullable().optional(),
});
const noteSchema = z.object({
  id: z.number().int(),
  user: login.nullable().optional(),
  body: z.string().nullable().optional(),
  created_at: z.string(),
  html_url: z.string().optional(),
});
const commentsSchema = z.array(noteSchema);
const commentSchema = noteSchema.extend({ issue_url: z.string() });
const postedSchema = z.object({ html_url: z.string().optional() });
const permissionSchema = z.object({
  permission: z.string().optional(),
  role_name: z.string().optional(),
  user: login.optional(),
});

// ── durable state ─────────────────────────────────────────────────────────

export type IntakeKind = "review" | "publish" | "deployment";
export const INTAKE_OUTCOMES = [
  "delivered",
  "duplicate",
  "already_reviewed",
  "needs_human_approval",
  "ignored",
  "needs_recovery",
  "concluded",
  "notified",
  "approved",
  "rejected",
  "ended",
] as const;
export type IntakeOutcome = (typeof INTAKE_OUTCOMES)[number];

export interface IntakeRecord {
  key: string;
  at: number;
  kind: IntakeKind;
  outcome: IntakeOutcome;
  repository: string;
  /** The pull request; for a deployment, the workflow run id. */
  number: number;
  headSha?: string | undefined;
  requester?: string | undefined;
  /** What a review answers: the head, or the GitHub `review_requested` event `requestEventId`. */
  obligation?: "head" | "request" | undefined;
  requestEventId?: number | undefined;
  runId?: string | undefined;
  reason?: string | undefined;
  /** For a review attempt: the highest issue comment id when it was handed over (`AttemptFloor`). */
  notesFloor?: number | undefined;
  /** The highest review id of the pull request when it was handed over (`RunFloor`). */
  reviewsFloor?: number | undefined;
}

const recordSchema = z.object({
  key: z.string().min(1),
  at: z.number().finite().nonnegative(),
  kind: z.enum(["review", "publish", "deployment"]),
  outcome: z.enum(INTAKE_OUTCOMES),
  repository: z.string(),
  number: z.number().int(),
  headSha: z.string().optional(),
  requester: z.string().optional(),
  obligation: z.enum(["head", "request"]).optional(),
  requestEventId: z.number().int().positive().optional(),
  runId: z.string().optional(),
  reason: z.string().optional(),
  notesFloor: z.number().int().nonnegative().optional(),
  reviewsFloor: z.number().int().nonnegative().optional(),
});
const stateSchema = z.object({
  version: z.literal(1),
  assignmentActivatedAt: z.number().finite().nonnegative().optional(),
  records: z.array(recordSchema),
  /** `owner/repo#n` → the search `updated_at` and roles last fully handled. */
  settled: z.record(z.string(), z.string()),
  /** Why this intake stopped a run, for as long as a record names it. */
  stops: z.record(z.string(), z.string()).optional(),
  /** Runs that had not begun when Bots last said how they stand, so an outage does not make them look begun. */
  queued: z.array(z.string()).optional(),
  /** On whom each open `owner/repo#n` waits after the account's work. */
  waiting: z
    .record(
      z.string(),
      z.object({
        kind: z.enum([
          "approved",
          "changes-requested",
          "commented",
          "handed-over",
          "blocked",
          "needs-person",
        ]),
        on: z.array(z.string()),
        url: z.string().optional(),
        since: z.number(),
      }),
    )
    .optional(),
  /** How each run ended, for as long as a record names it: Bots forgets a run sooner. */
  ends: z
    .record(
      z.string(),
      z.object({
        status: z.string(),
        at: z.number(),
        cause: z.string().optional(),
        error: z.string().optional(),
      }),
    )
    .optional(),
});
type IntakeState = z.output<typeof stateSchema>;

/** A state file's text, also one of the intake that ran inside Lazurio MausBot; null when it is none. */
export function readIntakeState(text: string): IntakeState | null {
  try {
    return stateSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

// ── status ────────────────────────────────────────────────────────────────

export type IntakeHealth =
  | "starting"
  | "needs_recovery"
  | "ok"
  | "gh_missing"
  | "gh_signed_out"
  | "no_target"
  | "bots_unreachable"
  | "ai_signed_out"
  | "disk_low"
  | "paused"
  | "queue_full"
  | "rate_limited"
  | "error";

export interface GithubIntakeStatus {
  enabled: true;
  state: IntakeHealth;
  login?: string | undefined;
  bot?: { id: string; name: string };
  /** The name the intake's own comments name and sign with: `LAZURIO_GITHUB_INTAKE_PERSONA`, else the target bot's name once it is found. */
  persona?: string | undefined;
  scope: GithubIntakeConfig["scope"];
  owners: string[];
  exclude: string[];
  intervalSeconds: number;
  publishMarker: string;
  assignmentHandoff: boolean;
  assignmentActivatedAt?: number | undefined;
  lastPollAt?: number | undefined;
  lastSuccessAt?: number | undefined;
  nextPollInMs: number;
  lastError?: string | undefined;
  /** The latest call GitHub refused with a rate limit: what its headers said, when, and how long the intake then waited. */
  lastRateLimit?: RateLimit & { at: number; waitMs: number };
  /** Open pull requests in `needs_recovery`, as of the last poll that read them. */
  needsRecovery: number;
  /** Review attempts that ran for each `owner/repo#n` in `needs_recovery`. */
  attempts: Record<string, number>;
  /** What each `owner/repo#n` whose review waits for a fault to pass waits for. */
  faults: Record<string, string>;
  /** Why each `owner/repo#n` whose request had to be answered could not be told. */
  unanswered: Record<string, string>;
  /** On whom each open `owner/repo#n` the account has dealt with waits, with what result and since when. */
  waiting: Record<string, Waiting>;
  /** Minutes since the oldest open review obligation was first handed over, as of the last poll; null when none is open. */
  oldestOwed: number | null;
  /** Run attempts that waited for this account's deployment approval, by their latest outcome. */
  deployments: Partial<Record<IntakeOutcome, number>>;
  recent: IntakeRecord[];
}

export interface PollSummary {
  state: IntakeHealth;
  candidates: number;
  delivered: number;
}

export interface GithubIntakeOptions {
  config: GithubIntakeConfig;
  gh: GhRunner;
  /** Durable dedupe state, `<data>/github-intake.json`. */
  file: string;
  work: WorkDoor;
  now?: (() => number) | undefined;
  log?: ((line: string) => void) | undefined;
  concurrency?: number | undefined;
  /** Read the existing native execution receipt; absence is never proof of completion. */
  runState?: ((runId: string) => RunReceipt | null) | undefined;
  /** The work of this source as Bots lists it, so what is in flight is found even when the intake's own records are lost. */
  runs?:
    | (() => ReadonlyArray<
        RunReceipt & { id: string; deliveryId?: string | undefined }
      >)
    | undefined;
  /** Stops a native run past its limit and every piece of work its conversation handed out; without it a run is never cut short. */
  cancelRun?:
    | ((runId: string, reason: string) => unknown | Promise<unknown>)
    | undefined;
  /** The latest sign of progress of a run's conversation and the work it handed out; unknown means only the hard cap stops a run. */
  progressAt?: ProgressAt | undefined;
  /** Whether work a run's conversation handed out is still live: until it ends, the run holds its pull request. */
  workLive?: WorkLive | undefined;
  /** A number in [0, 1) that spreads every wait, and the sleep a poll waits between its searches with. */
  random?: (() => number) | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  /** Why nothing may be handed over now for want of room on the disk; null while there is enough. */
  disk?: (() => Promise<string | null>) | undefined;
  /** Whether the bot's AI is signed in; undefined where nobody knows. */
  aiReady?: (() => boolean | undefined) | undefined;
  /** Told how the intake stands after every poll, before the next one is timed. */
  polled?: ((status: GithubIntakeStatus) => unknown) | undefined;
}

type Role = "requested" | "reviewed" | "organization" | "assigned";

interface Candidate {
  repo: string;
  number: number;
  updatedAt: string;
  roles: Set<Role>;
  /** Of an owner the settings leave out: its request is answered, never taken over. */
  outside: boolean;
}
type Pull = z.output<typeof pullSchema>;
type Events = z.output<typeof eventsSchema>;

type Work = {
  key: string;
  kind: IntakeKind;
  repository: string;
  number: number;
  headSha: string;
  requester: string;
  obligation?: "head" | "request" | undefined;
  requestEventId?: number | undefined;
  notesFloor?: number | undefined;
  reviewsFloor?: number | undefined;
  payload: Record<string, JsonValue>;
};

type Deferred = {
  state: IntakeHealth;
  message: string;
  pullRequest?: string | undefined;
  attempts?: number | undefined;
};

const sameLogin = (a: string | undefined | null, b: string) =>
  Boolean(a) && a?.toLowerCase() === b.toLowerCase();
const peopleOf = (pr: Pull) => ({
  author: pr.user?.login ?? "",
  assignees: pr.assignees ?? [],
  reviewers: pr.requested_reviewers ?? [],
});
/** The state in which this poll stopped handing work over. */
const refusedBy = (deferred: readonly Deferred[]): string | undefined =>
  deferred.find((entry) => entry.state !== "needs_recovery")?.state;
const repoKey = (repo: string, number: number) =>
  `${repo.toLowerCase()}#${number}`;

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

export class GithubIntake {
  private readonly options: GithubIntakeOptions;
  private readonly config: GithubIntakeConfig;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly excluded: RegExp[];
  private state: IntakeState;
  private accountId?: number | undefined;
  private running: Promise<PollSummary> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private setAside = false;
  /** Reviews that wait for a fault to pass, as this poll found them. */
  private readonly faulty = new Map<string, string>();
  private readonly unanswered = new Map<string, { why: string; at: number }>();
  private failures = 0;
  private active = 0;
  private waiting: Array<() => void> = [];
  private repos: { at: number; list: z.output<typeof repoListSchema> } | null =
    null;
  private current: {
    state: IntakeHealth;
    login?: string | undefined;
    bot?: { id: string; name: string };
    lastPollAt?: number | undefined;
    lastSuccessAt?: number | undefined;
    lastError?: string | undefined;
    nextPollInMs?: number | undefined;
    rateLimit?: RateLimit & { at: number; waitMs: number };
    needsRecovery: number;
    attempts: Record<string, number>;
    faults: Record<string, string>;
    oldestOwed: number | null;
  } = {
    state: "starting",
    needsRecovery: 0,
    attempts: {},
    faults: {},
    oldestOwed: null,
  };
  /** The account's notes read once per ended review run. */
  private readonly notes = new Map<string, TeamNotes>();
  /** Progress signals live in memory, so none before this start counts as idleness. */
  private readonly startedAt: number;
  /** The stops asked for in this poll, once each; the poll waits for their answers. */
  private readonly stopping = new Map<string, Promise<unknown>>();

  constructor(options: GithubIntakeOptions) {
    this.options = options;
    this.config = options.config;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.log(line));
    this.excluded = this.config.exclude.map(repoPatternRegex);
    this.startedAt = this.now();
    this.state = this.load();
    // A new record stands at once: a start without one would be taken for the first ever (src/intake/service.ts).
    if (this.setAside) this.persist();
    if (
      this.config.assignmentHandoff &&
      this.state.assignmentActivatedAt === undefined
    ) {
      this.state.assignmentActivatedAt = this.now();
      this.state.settled = {};
      this.persist();
    }
  }

  // ── lifecycle ──────────────────────────────────────────────────────────

  /** Poll now, then keep polling at the interval (longer while backing off). */
  start(initialDelayMs = 5_000): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.log(
      `[github-intake] on: ${this.config.scope} scope for bot "${this.config.bot}", every ${this.config.intervalMs / 1_000} s`,
    );
    this.schedule(initialDelayMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.pollOnce();
    }, delayMs);
    this.timer.unref?.();
  }

  status(): GithubIntakeStatus {
    const recent = [...this.state.records]
      .sort((a, b) => b.at - a.at)
      .slice(0, RECENT);
    const persona = this.config.persona ?? this.current.bot?.name.trim();
    return {
      enabled: true,
      state: this.current.state,
      ...(this.current.login ? { login: this.current.login } : {}),
      ...(this.current.bot ? { bot: { ...this.current.bot } } : {}),
      ...(persona ? { persona } : {}),
      scope: this.config.scope,
      owners: [...this.config.owners],
      exclude: [...this.config.exclude],
      intervalSeconds: this.config.intervalMs / 1_000,
      publishMarker: PUBLISH_MARKER,
      assignmentHandoff: this.config.assignmentHandoff === true,
      ...(this.state.assignmentActivatedAt !== undefined
        ? { assignmentActivatedAt: this.state.assignmentActivatedAt }
        : {}),
      ...(this.current.lastPollAt
        ? { lastPollAt: this.current.lastPollAt }
        : {}),
      ...(this.current.lastSuccessAt
        ? { lastSuccessAt: this.current.lastSuccessAt }
        : {}),
      nextPollInMs: this.current.nextPollInMs ?? this.config.intervalMs,
      ...(this.current.lastError ? { lastError: this.current.lastError } : {}),
      ...(this.current.rateLimit
        ? { lastRateLimit: { ...this.current.rateLimit } }
        : {}),
      needsRecovery: this.current.needsRecovery,
      attempts: { ...this.current.attempts },
      faults: { ...this.current.faults },
      unanswered: Object.fromEntries(
        [...this.unanswered].map(([pull, { why }]) => [pull, why]),
      ),
      waiting: { ...this.state.waiting },
      oldestOwed: this.current.oldestOwed,
      deployments: this.deploymentCounts(),
      recent,
    };
  }

  /** One poll. Concurrent callers share the poll in flight. Every poll, a manual one too, sets the timer to the wait it chose. */
  pollOnce(): Promise<PollSummary> {
    if (!this.running) {
      this.running = this.poll()
        .catch((error: unknown) => {
          // Nothing of a poll's own: its state could not be written, most likely for want of room.
          this.current.state = "error";
          this.current.lastError = errorText(error);
          this.log(`[github-intake] error: ${this.current.lastError}`);
          return { state: "error", candidates: 0, delivered: 0 } as const;
        })
        .then(async (summary) => {
          await this.options.polled?.(this.status());
          return summary;
        })
        .finally(() => {
          this.running = null;
          this.schedule(this.current.nextPollInMs ?? this.config.intervalMs);
        });
    }
    return this.running;
  }

  /** Resolves once no poll is under way. */
  async settled(): Promise<void> {
    await this.running;
  }

  // ── one poll ───────────────────────────────────────────────────────────

  private async poll(): Promise<PollSummary> {
    const summary: PollSummary = { state: "ok", candidates: 0, delivered: 0 };
    this.current.lastPollAt = this.now();
    this.faulty.clear();
    const previous = this.current.state;
    // Back off on a rate limit, and on a failure before any pull request
    // could be looked at; a single pull request failing does not slow the rest.
    const finish = (
      state: IntakeHealth,
      error?: string,
      backoff = state === "rate_limited",
      refusal?: RateLimit,
    ) => {
      summary.state = state;
      this.current.state = state;
      if (error) this.current.lastError = error;
      else delete this.current.lastError;
      this.failures = backoff ? this.failures + 1 : 0;
      const waitMs = pollDelayMs(
        this.config.intervalMs,
        this.failures,
        refusal && statedWaitMs(refusal, this.now()),
        this.options.random ?? Math.random,
      );
      this.current.nextPollInMs = waitMs;
      if (refusal)
        this.current.rateLimit = { ...refusal, at: this.now(), waitMs };
      if (state === "ok") this.current.lastSuccessAt = this.now();
      if (state !== previous || (error && state !== "ok")) {
        this.log(
          `[github-intake] ${state}${refusal ? `: ${refusalLine(refusal, waitMs)}` : ""}${error ? `: ${error}` : ""}`,
        );
      }
      return summary;
    };

    let account: string;
    try {
      const user = await this.api("user", userSchema);
      account = user.login;
      this.accountId = user.id;
      if (this.config.qaAccountId && user.id !== this.config.qaAccountId)
        return finish(
          "error",
          "GitHub account does not match the configured QA account",
        );
      if (this.config.assignmentHandoff && !user.id)
        return finish(
          "error",
          "GitHub did not identify the assignment recipient by immutable account id",
        );
    } catch (error) {
      if (error instanceof GhError && error.kind === "missing")
        return finish(
          "gh_missing",
          "the gh CLI is not installed or not on PATH",
        );
      if (error instanceof GhError && error.kind === "signed_out")
        return finish(
          "gh_signed_out",
          "gh is not signed in; run `gh auth login` as this service's user",
        );
      return this.failed(finish, error);
    }
    this.current.login = account;

    let bot = { id: "", name: this.config.bot };
    /** Why nothing can be handed over in this poll; requests are still found and answered. */
    let closed: { state: IntakeHealth; message: string } | undefined;
    try {
      ({ bot } = await this.options.work.open({
        bot: this.config.bot,
        instructions: this.instructions(),
        maxPending: INTAKE_MAX_PENDING_RUNS,
      }));
    } catch (error) {
      const missing =
        error instanceof WorkRefusal &&
        ["bot-missing", "bot-ambiguous"].includes(error.code);
      closed = {
        state: missing ? "no_target" : "bots_unreachable",
        message: errorText(error),
      };
    }
    if (!closed) {
      this.current.bot = { id: bot.id, name: bot.name };
      const runs = new Set(
        this.state.records.flatMap((record) => record.runId ?? []),
      );
      this.state.queued = [...runs].filter(
        (run) => this.runState(run)?.status === "queued",
      );
    } else if (this.current.bot) bot = this.current.bot;

    // The deployments are read beside the pull request searches, not after their pauses; a failed search fails the poll afterwards.
    const errors: unknown[] = [];
    const deferred: Deferred[] = [];
    const approving =
      this.config.deployments?.length && !closed
        ? this.approvals(account, bot, summary, deferred, errors).catch(
            (error: unknown) => {
              errors.push(error);
            },
          )
        : undefined;
    const candidates = await this.candidates(
      account,
      errors,
      closed !== undefined,
    ).catch((error: unknown) => {
      errors.push(error);
      return null;
    });
    summary.candidates = candidates?.length ?? 0;

    const settled = new Map<string, string>();
    await Promise.all([
      approving,
      ...(candidates ?? []).map(async (candidate) => {
        const signature = `${closed ? "closed:" : ""}${this.config.qaAccountId ? `qa:${this.config.qaAccountId}:` : ""}${DECISIONS}|${candidate.updatedAt}|${[...candidate.roles].sort().join(",")}|`;
        const key = repoKey(candidate.repo, candidate.number);
        const prior = this.state.settled[key];
        const resettleMs =
          (this.config.resettleMinutes ?? INTAKE_DEFAULTS.resettleMinutes) *
          60_000;
        if (
          prior?.startsWith(signature) &&
          this.now() - Number(prior.slice(signature.length)) < resettleMs &&
          (closed ||
            candidate.outside ||
            !(
              this.needsReconciliation(candidate) || this.untoldQueue(candidate)
            ))
        ) {
          settled.set(key, prior);
          return;
        }
        try {
          const done =
            closed || candidate.outside
              ? await this.onlyAnswer(candidate, account, bot, closed?.state)
              : await this.handle(candidate, account, bot, summary, deferred);
          if (done) settled.set(key, `${signature}${this.now()}`);
        } catch (error) {
          errors.push(error);
        }
      }),
    ]);

    // A stop that did not get through is a problem of this poll; the next one reads the run again and asks again.
    for (const stop of await Promise.allSettled(this.stopping.values()))
      if (stop.status === "rejected") errors.push(stop.reason);
    this.stopping.clear();

    // Keep only the pull requests this poll still saw: closed ones drop out.
    if (candidates) {
      this.state.settled = {
        // A poll that looked only for requests did not see the rest.
        ...(closed ? this.state.settled : {}),
        ...Object.fromEntries(settled),
      };
      const open = new Set(
        candidates.map(({ repo, number }) => repoKey(repo, number)),
      );
      for (const pull of this.unanswered.keys())
        if (!open.has(pull)) this.unanswered.delete(pull);
      if (!closed && this.state.waiting)
        this.state.waiting = Object.fromEntries(
          Object.entries(this.state.waiting).filter(([pull]) => open.has(pull)),
        );
    }
    if (closed) {
      // How the work stands is unknown until Bots says it; what the last poll knew stays.
      this.persist();
      const refusal = longestRefusal(errors, this.now());
      const message = [closed.message, ...errors.map(errorText)].join("; ");
      return refusal
        ? finish("rate_limited", message, true, refusal)
        : finish(closed.state, message, closed.state !== "no_target");
    }
    const recovering = deferred.filter(
      (entry) => entry.state === "needs_recovery",
    );
    this.current.needsRecovery = new Set(
      recovering.map((entry) => entry.pullRequest),
    ).size;
    this.current.attempts = Object.fromEntries(
      recovering.map((entry) => [entry.pullRequest ?? "", entry.attempts ?? 1]),
    );
    this.current.faults = Object.fromEntries(this.faulty);
    if (candidates)
      this.current.oldestOwed = oldestOwed(
        this.state.records,
        candidates,
        this.now(),
      );
    this.persist();

    // Every problem of the poll is in its message, so none masks another.
    const message = [
      ...deferred.map((entry) => entry.message),
      ...errors.map(errorText),
    ].join("; ");
    const refusal = longestRefusal(errors, this.now());
    if (refusal) return finish("rate_limited", message, true, refusal);
    if (!candidates) return finish("error", message, true);
    if (deferred[0]) return finish(deferred[0].state, message);
    if (errors.length) return finish("error", message);
    return finish("ok");
  }

  private failed(
    finish: (
      state: IntakeHealth,
      error?: string,
      backoff?: boolean,
      refusal?: RateLimit,
    ) => PollSummary,
    error: unknown,
  ): PollSummary {
    if (error instanceof GhError && error.kind === "rate_limited")
      return finish("rate_limited", errorText(error), true, error.limit ?? {});
    return finish("error", errorText(error), true);
  }

  /** What the bot is told with every piece of work: the intake's own words, or the operator's. */
  private instructions(): string {
    return this.config.qaAccountId
      ? QA_INTAKE_INSTRUCTIONS
      : (this.config.instructions ?? INTAKE_INSTRUCTIONS);
  }

  // ── finding candidates ─────────────────────────────────────────────────

  private async candidates(
    account: string,
    errors: unknown[],
    /** Only what somebody asked this account for. */
    askedOnly: boolean,
  ): Promise<Candidate[]> {
    const spaced = spacedSearches(
      (this.config.searchGapSeconds ?? INTAKE_DEFAULTS.searchGapSeconds) *
        1_000,
      {
        now: this.now,
        sleep:
          this.options.sleep ??
          ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
        random: this.options.random ?? Math.random,
      },
    );
    const found = new Map<string, Candidate>();
    const add = (
      hits: SearchHit[],
      role: Role,
      allow?: (repo: string) => boolean,
    ) => {
      for (const { repo, number, updatedAt } of hits) {
        const outside = !this.ownerAllowed(repo);
        // Only what somebody asked this account for is answered there.
        if (outside && role !== "requested" && role !== "assigned") continue;
        if (allow && !allow(repo)) continue;
        const key = repoKey(repo, number);
        const candidate = found.get(key) ?? {
          repo,
          number,
          updatedAt,
          roles: new Set(),
          outside,
        };
        candidate.roles.add(role);
        found.set(key, candidate);
      }
    };

    const search = (query: string, role: Role) =>
      searchPullRequests(
        (path, schema, flags) => this.api(path, schema, flags),
        query,
        role,
        spaced,
        (line) => {
          this.log(`[github-intake] ${line}`);
          errors.push(new Error(line));
        },
      );
    add(
      await search(
        `is:pr is:open archived:false review-requested:${account}`,
        "requested",
      ),
      "requested",
    );
    if (!askedOnly)
      add(
        await search(
          `is:pr is:open archived:false draft:false reviewed-by:${account}`,
          "reviewed",
        ),
        "reviewed",
      );
    add(
      await search(
        `is:pr is:open archived:false assignee:${account}`,
        "assigned",
      ),
      "assigned",
    );

    if (this.config.scope === "organization" && !askedOnly) {
      const pushable = new Map<string, { owner: string; type: string }>();
      for (const repo of await this.pushableRepos()) {
        if (repo.archived || !repo.permissions?.push) continue;
        if (
          !this.ownerAllowed(repo.full_name) ||
          this.isExcluded(repo.full_name)
        )
          continue;
        pushable.set(repo.full_name.toLowerCase(), {
          owner: repo.owner.login,
          type: repo.owner.type ?? "User",
        });
      }
      const owners = new Map<string, string>();
      for (const { owner, type } of pushable.values())
        owners.set(
          owner.toLowerCase(),
          `${type === "Organization" ? "org" : "user"}:${owner}`,
        );
      for (const qualifier of owners.values()) {
        add(
          await search(
            `is:pr is:open archived:false draft:false ${qualifier}`,
            "organization",
          ),
          "organization",
          (repo) => pushable.has(repo.toLowerCase()),
        );
      }
    }
    return [...found.values()];
  }

  private ownerAllowed(repo: string): boolean {
    if (!this.config.owners.length) return true;
    return this.config.owners.includes(
      (repo.split("/")[0] ?? "").toLowerCase(),
    );
  }

  private isExcluded(repo: string): boolean {
    return this.excluded.some((pattern) => pattern.test(repo));
  }

  private async pushableRepos(): Promise<z.output<typeof repoListSchema>> {
    if (this.repos && this.now() - this.repos.at < REPO_REFRESH_MS)
      return this.repos.list;
    const repos = await this.pages(
      "user/repos?affiliation=owner,collaborator,organization_member",
      repoListSchema,
    );
    this.repos = { at: this.now(), list: repos };
    return repos;
  }

  // ── one pull request ───────────────────────────────────────────────────

  /** True when everything this pull request asked for is handled. */
  private async handle(
    candidate: Candidate,
    account: string,
    bot: { id: string; name: string },
    summary: PollSummary,
    deferred: Deferred[],
  ): Promise<boolean> {
    const { repo, number } = candidate;
    const pr = await this.api(`repos/${repo}/pulls/${number}`, pullSchema);
    if (pr.state !== "open") return true;
    const head = pr.head.sha;
    const author = pr.user?.login ?? "";
    const assigned = (pr.assignees ?? []).some((user) =>
      sameLogin(user.login, account),
    );
    if (pr.draft) return this.answerDraft(candidate, pr, account, bot);
    const reads = this.headReads(repo, number, head);
    let roles: ReadonlySet<string> = candidate.roles;
    if (assigned && this.config.assignmentHandoff) {
      const handoff = await this.assignment(
        repo,
        number,
        pr,
        account,
        bot,
        summary,
        deferred,
      );
      // One completion owner: a review the assignment still needs goes first, then its completion.
      if (handoff === "review" && this.config.qaAccountId) {
        const lead = `Completion of head ${head} needs independent code approval.`;
        const body = `${lead} Request a code reviewer. This account tests changes and cannot provide that approval.\n\n— ${this.config.persona ?? bot.name.trim()}`;
        await this.tellOnce(repo, number, head, account, "publish", {
          key: `approval-needed:${repo}#${number}@${head}`,
          lead,
          body,
          what: "independent approval is needed",
        });
      } else if (handoff === "review")
        roles = new Set([...candidate.roles, "assignment_review"]);
      else if (handoff === false)
        return this.answerWaiting(
          candidate,
          pr,
          account,
          bot,
          this.hasActiveRun(repo, number)
            ? "earlier"
            : (refusedBy(deferred) ?? "error"),
          reads.events,
        ).then(() => false);
      else if (handoff !== null) {
        if (this.queuedRun(candidate) === undefined) return true;
        return this.answerWaiting(
          candidate,
          pr,
          account,
          bot,
          "queued",
          reads.events,
        );
      }
    }
    let done = true;
    /** Why what was asked for has not started, when it has not. */
    let waits: string | undefined;

    if (
      roles.has("requested") ||
      roles.has("reviewed") ||
      roles.has("organization") ||
      roles.has("assignment_review")
    ) {
      if (sameLogin(author, account)) {
        const ownKey = `own:${repo}#${number}@${head}`;
        if (!this.hasRecord(ownKey)) {
          this.record({
            key: ownKey,
            kind: "review",
            outcome: "needs_human_approval",
            repository: repo,
            number,
            headSha: head,
            reason: "authored by this account; a person approves it",
          });
          this.log(
            `[github-intake] ${repo}#${number} at ${head.slice(0, 12)} is this account's own pull request: it needs human approval`,
          );
        }
      } else {
        const reviews = reads.reviews;
        const plan = await reviewPlan(reads, {
          repository: repo,
          number,
          head,
          author,
          roles,
          records: this.state.records,
          qaComments: this.config.qaAccountId
            ? () =>
                this.pages(
                  `repos/${repo}/issues/${number}/comments`,
                  commentsSchema,
                  true,
                )
            : undefined,
          account: { login: account, id: this.accountId },
          requestedReviewers: pr.requested_reviewers ?? [],
        });
        const people = peopleOf(pr);
        const self = { login: account, id: this.accountId };
        if (plan.action === "deliver") this.waitsOnNobody(repo, number);
        if (plan.action === "answered") {
          const left = this.config.qaAccountId
            ? undefined
            : afterVerdict(await reviews(), head, self, people);
          if (left)
            this.waitsOn(
              repo,
              number,
              movedOn(left, await reviews(), head, self, people),
            );
          this.recordOnce({
            key: answeredKey(this.state.records, repo, number, head),
            kind: "review",
            outcome: "already_reviewed",
            repository: repo,
            number,
            headSha: head,
            reason: plan.reason,
          });
        } else if (
          plan.action === "covered" &&
          this.latestRecord(plan.record.key)?.outcome === "concluded"
        ) {
          const left = this.state.waiting?.[repoKey(repo, number)];
          if (left)
            this.waitsOn(
              repo,
              number,
              movedOn(left, await reviews(), head, self, people),
            );
        } else if (plan.action === "covered") {
          const receipt = this.receipt(plan.record.runId);
          if (
            this.options.runState &&
            !ACTIVE_RUN.includes(receipt?.status ?? "")
          ) {
            done = await this.afterAttempt({
              ...plan,
              receipt,
              pr,
              account,
              bot,
              summary,
              deferred,
              reviews,
            });
          } else if (receipt?.status === "queued") waits = "queued";
        } else if (this.hasActiveRun(repo, number)) {
          waits = "earlier";
          done = false; // one review at a time: earlier work on this pull request finishes first
        } else {
          done =
            (await this.deliver(deferred, summary, {
              key: plan.key,
              kind: "review",
              repository: repo,
              number,
              headSha: head,
              requester: plan.requester,
              ...plan.record,
              notesFloor: await this.notesFloor(repo),
              reviewsFloor: notesFloorOf(await reviews()),
              payload: {
                ...this.payload(
                  "review",
                  plan.reason,
                  account,
                  repo,
                  pr,
                  plan.requester,
                ),
                ...plan.extras,
                ...(await this.unfinished(pr, repo, number, account, reviews)),
              },
            })) && done;
          if (!done) waits = refusedBy(deferred);
        }
      }
    }
    if (waits)
      done =
        (await this.answerWaiting(
          candidate,
          pr,
          account,
          bot,
          waits,
          reads.events,
        )) && done;

    if (
      candidate.roles.has("assigned") &&
      (pr.assignees ?? []).some((assignee) =>
        sameLogin(assignee.login, account),
      )
    ) {
      done =
        (await this.publications(
          repo,
          number,
          pr,
          account,
          bot,
          summary,
          deferred,
        )) && done;
    }
    return done;
  }

  /** Native work of this pull request in flight: by the intake's records, or by the runs of this source when the records are lost. */
  private hasActiveRun(repo: string, number: number): boolean {
    return (
      this.state.records.some(
        (record) =>
          record.repository.toLowerCase() === repo.toLowerCase() &&
          record.number === number &&
          ACTIVE_RUN.includes(this.receipt(record.runId)?.status ?? ""),
      ) ||
      Boolean(
        this.options
          .runs?.()
          .some(
            (run) =>
              deliveryConcerns(run.deliveryId, repo, number) &&
              ACTIVE_RUN.includes(this.receipt(run.id, run)?.status ?? ""),
          ),
      )
    );
  }

  /** As Bots tells it, or as it ended when Bots has forgotten it. Bots tells that a run was stopped, not why; why this intake stopped it is its own to remember. */
  private runState(runId: string): RunReceipt | null {
    const run = this.options.runState?.(runId) ?? null;
    if (!run) {
      const end = this.state.ends?.[runId];
      return end
        ? {
            status: end.status,
            finishedAt: end.at,
            cause: end.cause,
            error: end.error,
          }
        : null;
    }
    const stop = this.state.stops?.[runId];
    return stop && run.error === undefined && run.status === "cancelled"
      ? { ...run, error: stop }
      : run;
  }

  /** Keeps how a run ended, from when it and all it handed on are first seen to have ended. */
  private remember(runId: string | undefined, receipt: RunReceipt | null) {
    if (
      !runId ||
      !receipt ||
      ACTIVE_RUN.includes(receipt.status) ||
      this.state.ends?.[runId]
    )
      return;
    const ours =
      receipt.error !== undefined &&
      receipt.error === this.state.stops?.[runId];
    this.state.ends = {
      ...this.state.ends,
      [runId]: {
        status: receipt.status,
        at: receipt.finishedAt ?? this.now(),
        ...(receipt.cause ? { cause: receipt.cause } : {}),
        // Only the intake's own words: a run's may name a person's files.
        ...(ours ? { error: receipt.error } : {}),
      },
    };
    this.persist();
  }

  /** A native run's receipt as it holds the pull request (`runStanding`); one past its limits is stopped with its delegated work first. */
  private receipt(
    runId: string | undefined,
    known?: RunReceipt,
  ): RunReceipt | null {
    const run = known ?? (runId ? this.runState(runId) : null);
    if (!runId || !run) return run;
    const { run: standing, stop } = runStanding(
      run,
      this.now(),
      {
        idleMs:
          (this.config.runIdleMinutes ?? INTAKE_DEFAULTS.runIdleMinutes) *
          60_000,
        maxMs:
          (this.config.runMaxMinutes ?? INTAKE_DEFAULTS.runMaxMinutes) * 60_000,
      },
      {
        workLive: this.options.workLive,
        progressAt: this.options.progressAt,
        since: this.startedAt,
      },
    );
    if (!stop || !this.options.cancelRun) return standing;
    if (!this.stopping.has(runId)) {
      if (this.state.stops?.[runId] === undefined)
        this.log(
          `[github-intake] stopping run ${runId} and the work it handed out: ${stop}`,
        );
      this.state.stops = { ...this.state.stops, [runId]: stop };
      const { cancelRun } = this.options;
      const asked = Promise.resolve().then(() => cancelRun(runId, stop));
      asked.catch(() => {}); // told at the end of the poll
      this.stopping.set(runId, asked);
    }
    // Asked for is not done: the run holds its pull request until Bots says that it, and all it handed on, has ended.
    return standing;
  }

  private async afterAttempt(work: {
    record: IntakeRecord;
    delivery: ReviewDelivery;
    receipt: RunReceipt | null;
    pr: z.output<typeof pullSchema>;
    account: string;
    bot: { id: string; name: string };
    summary: PollSummary;
    deferred: Deferred[];
    reviews: () => Promise<z.output<typeof reviewsSchema>>;
  }): Promise<boolean> {
    const { record, delivery, receipt, pr, account, bot } = work;
    const { repository: repo, number } = record;
    const head = pr.head.sha;
    const attempt = attemptOf(record.key);
    this.remember(record.runId, receipt);
    const delivered =
      this.state.records.find((entry) => entry.key === record.key) ?? record;
    if (
      await this.conclude(record, delivered, receipt, pr, account, work.reviews)
    )
      return true;
    const faultAt = (run: string | undefined) => {
      const end = run === undefined ? null : this.runState(run);
      const cause = faultOf(end);
      return cause ? { cause, at: end?.finishedAt ?? this.now() } : undefined;
    };
    const fault = faultAt(record.runId);
    const runs = Array.from({ length: attempt }, (_, index) =>
      this.latestRecord(attemptKey(delivery.key, index + 1)),
    ).map((handed) => handed?.runId);
    /** Attempts at the review itself; a fault is none. */
    const made = runs.filter((run) => !faultAt(run)).length;
    const attempts = Math.max(
      made,
      this.config.reviewAttempts ?? INTAKE_DEFAULTS.reviewAttempts,
    );
    const notes =
      this.notes.get(`${record.key}|${record.runId}`) ??
      (await this.readNotes(work, {
        notesFloor: delivered.notesFloor,
        deliveredAt: delivered.at,
      }));
    const { blocked } = notes;
    let next = retryAt(made + 1, receipt, delivered.at);
    if (fault && !blocked) {
      const row: string[] = [];
      for (const run of [...runs].reverse()) {
        if (run === undefined || !faultAt(run)) break;
        row.unshift(run);
      }
      const since = faultAt(row[0])?.at ?? fault.at;
      next = fault.at + faultBackoffMs(row.length);
      this.faulty.set(repoKey(repo, number), fault.cause);
      if (this.now() - since >= FAULT_TOLD_MS)
        await this.tellOnce(repo, number, head, account, "review", {
          key: `fault-notice:${repo}#${number}@${head}`,
          lead: faultLead(head),
          body: faultNotice(
            head,
            this.config.persona ?? bot.name.trim(),
            { cause: fault.cause, run: record.runId, since },
            this.config.escalate,
          ),
          what: "its review waits for a fault to pass",
        });
      // Signed out is no better by trying: it waits until Bots says that somebody signed in.
      if (fault.cause === "sign-in" && this.options.aiReady?.() === false)
        return false;
    }
    if (
      (!blocked || retryableBlock(blocked, head)) &&
      (fault !== undefined || made < attempts)
    ) {
      if (this.now() < next || this.hasActiveRun(repo, number)) return false;
      return this.deliver(work.deferred, work.summary, {
        ...delivery.record,
        key: attemptKey(delivery.key, attempt + 1),
        kind: "review",
        repository: repo,
        number,
        headSha: head,
        requester: delivery.requester,
        notesFloor: await this.notesFloor(repo),
        reviewsFloor: notesFloorOf(await work.reviews()),
        payload: {
          ...this.payload(
            "review",
            delivery.reason,
            account,
            repo,
            pr,
            delivery.requester,
          ),
          ...delivery.extras,
          attempt: { number: made + 1, of: Math.max(attempts, made + 1) },
          previous_attempt: previousAttempt(
            attempt,
            record.runId,
            receipt,
            blocked ?? notes.progress,
          ),
        },
      });
    }
    const categories = attemptCategories(
      attempt,
      Boolean(blocked),
      (n) => this.latestRecord(attemptKey(delivery.key, n)),
      (id) => this.runState(id),
    );
    const qa = Boolean(this.config.qaAccountId);
    const reason = qa
      ? `No QA report for this head after ${attempt} attempts. Check worker receipts and the test station.`
      : `Native review run ${receipt?.status ?? "unavailable"} (${categories.at(-1)}) after ${made} of ${attempts} attempts; no current-head GitHub verdict. Inspect worker/delegation receipts before recovering this review.`;
    this.recovery(record, work.deferred, reason, attempt);
    this.needsPerson(repo, number, blocked?.url);
    const body = recoveryNotice(
      head,
      this.config.persona ?? bot.name.trim(),
      categories,
      {
        qa,
        escalate: this.config.escalate,
        blocked,
        earlierBlocked: notes.earlierBlocked,
        runs: runs.flatMap((run) => run ?? []),
      },
    );
    await this.tellOnce(
      repo,
      number,
      head,
      account,
      "review",
      qa
        ? {
            key: `qa-notice:${repo}#${number}@${head}`,
            lead: qaRecoveryLead(head),
            body,
            what: "QA evidence is missing",
          }
        : endedReview(repo, number, head, body),
    );
    return true;
  }

  /** Records the result a run claims once GitHub shows it: the work is done and waits on whoever the result names. */
  private async conclude(
    record: IntakeRecord,
    /** Its first record: when it was handed over and what was on the pull request then. */
    delivered: IntakeRecord,
    receipt: RunReceipt | null,
    pr: Pull,
    account: string,
    reviews: () => Promise<z.output<typeof reviewsSchema>>,
  ): Promise<boolean> {
    const { repository: repo, number } = record;
    if (this.config.qaAccountId) return false;
    const result = await resultOnGithub(
      receipt,
      { repository: repo, number, head: pr.head.sha, ...peopleOf(pr) },
      { login: account, id: this.accountId },
      { review: delivered.reviewsFloor, comment: delivered.notesFloor },
      {
        reviews,
        comment: (id) => this.comment(repo, number, id),
        canWrite: (login) => this.canWrite(repo, login),
      },
    );
    if (!result) return false;
    this.waitsOn(repo, number, result);
    this.record({
      ...record,
      outcome: "concluded",
      reason: `${result.kind}, next is ${result.on.join(", ")}: ${result.url}`,
    });
    this.log(
      `[github-intake] ${repo}#${number} at ${pr.head.sha.slice(0, 12)}: run ${record.runId} ended with ${result.kind}; next is ${result.on.join(", ")}`,
    );
    return true;
  }

  /** By its id, so no clock decides whether it is seen; undefined when it is gone or on another pull request. */
  private async comment(repo: string, number: number, id: number) {
    try {
      const comment = await this.api(
        `repos/${repo}/issues/comments/${id}`,
        commentSchema,
      );
      return comment.issue_url.endsWith(`/issues/${number}`)
        ? comment
        : undefined;
    } catch (error) {
      if (error instanceof GhError && error.kind === "not_found")
        return undefined;
      throw error;
    }
  }

  private waitsOn(repo: string, number: number, waiting: Waiting): void {
    this.state.waiting = {
      ...this.state.waiting,
      [repoKey(repo, number)]: waiting,
    };
  }

  private waitsOnNobody(repo: string, number: number): void {
    if (!this.state.waiting) return;
    const { [repoKey(repo, number)]: _, ...left } = this.state.waiting;
    this.state.waiting = left;
  }

  private needsPerson(repo: string, number: number, url?: string): void {
    const known = this.state.waiting?.[repoKey(repo, number)];
    if (known?.kind === "needs-person") return;
    this.waitsOn(repo, number, {
      kind: "needs-person",
      on: this.config.escalate ? [this.config.escalate] : [],
      ...(url ? { url } : {}),
      since: this.now(),
    });
  }

  /** A new request for a head whose last run ended without a verdict: its event says how that run ended and what it left, like a later attempt's. */
  private async unfinished(
    pr: z.output<typeof pullSchema>,
    repo: string,
    number: number,
    account: string,
    reviews: () => Promise<z.output<typeof reviewsSchema>>,
  ): Promise<Record<string, JsonValue>> {
    const ended = this.config.qaAccountId
      ? null
      : lastHandedOver(this.state.records, repo, number, pr.head.sha);
    if (
      !ended ||
      this.latestRecord(ended.last.key)?.outcome === "concluded" ||
      hasVerdict(await reviews(), account, pr.head.sha, ended.delivered.at)
    )
      return {};
    const { last, delivered } = ended;
    const { blocked, progress } = await this.readNotes(
      { record: last, pr, account, reviews },
      { notesFloor: delivered.notesFloor, deliveredAt: delivered.at },
    );
    return {
      previous_attempt: previousAttempt(
        attemptOf(last.key),
        last.runId,
        this.receipt(last.runId),
        blocked ?? progress,
      ),
    };
  }

  /** The account's comments and review bodies since the head was first handed over; one read per ended run. */
  private async readNotes(
    work: {
      record: IntakeRecord;
      pr: z.output<typeof pullSchema>;
      account: string;
      reviews: () => Promise<z.output<typeof reviewsSchema>>;
    },
    attempt: AttemptFloor,
  ): Promise<TeamNotes> {
    const { record, pr, account } = work;
    const since = headSince(this.state.records, record, pr.head.sha);
    const comments = await this.pages(
      `repos/${record.repository}/issues/${record.number}/comments?since=${new Date(since).toISOString()}`,
      commentsSchema,
    );
    const notes = teamNotes(
      {
        comments: comments.map((comment) => ({
          ...comment,
          at: comment.created_at,
        })),
        reviews: (await work.reviews()).map((review) => ({
          ...review,
          at: review.submitted_at,
        })),
      },
      account,
      pr.head.sha,
      since,
      recoveryLead(pr.head.sha),
      attempt,
    );
    if (this.notes.size >= 1_000) this.notes.clear();
    this.notes.set(`${record.key}|${record.runId}`, notes);
    return notes;
  }

  /** Read before every review attempt is handed over; a failed read hands nothing over in this poll. */
  private readonly notesFloor = async (repo: string) =>
    notesFloorOf(
      await this.api(
        `repos/${repo}/issues/comments?sort=created&direction=desc&per_page=10`,
        commentsSchema,
      ),
    );

  /** Waiting deployments this account may approve, each attempt handed over
   * once with its facts, and how each handed-over attempt ended (./deployments.ts). */
  private async approvals(
    account: string,
    _bot: { id: string },
    summary: PollSummary,
    deferred: Deferred[],
    errors: unknown[],
  ): Promise<void> {
    const api = <T>(path: string, schema: z.ZodType<T>) =>
      this.api(path, schema);
    const reads = deploymentReads(api, (path) =>
      this.limited(() => ghText(this.options.gh, path)),
    );
    const scan = await pendingApprovals(
      reads,
      this.config.deployments ?? [],
      this.accountId,
      errors,
    );
    for (const approval of scan.approvals) {
      const base = approvalRecord(approval);
      const prior = this.latestRecord(approval.key);
      if (approval.own) {
        this.recordOnce({
          ...base,
          outcome: "ignored",
          reason: "started by this account, which never approves its own run",
        });
      } else if (prior && HANDED_OVER.includes(prior.outcome)) {
        const receipt = this.receipt(prior.runId);
        if (
          this.options.runState &&
          !ACTIVE_RUN.includes(receipt?.status ?? "")
        ) {
          this.recovery(
            prior,
            deferred,
            `Native approval run ${receipt?.status ?? "unavailable"}; the deployment still waits for this account. Check the GitHub run and native receipts before handing it over again.`,
          );
        }
      } else {
        const facts = await deploymentFacts(reads, approval).catch(
          (error: unknown) => {
            errors.push(error);
          },
        );
        if (facts)
          await this.deliver(deferred, summary, {
            ...base,
            payload: approvalPayload(
              approval,
              account,
              facts,
              await runPull(api, approval, errors),
            ),
          });
      }
    }
    for (const record of this.latestDeployments()) {
      if (
        !HANDED_OVER.includes(record.outcome) ||
        !scan.read.has(record.repository) ||
        scan.waiting.has(record.key)
      )
        continue;
      const decision = await deploymentDecision(reads, record).catch(
        (error: unknown) => {
          errors.push(error);
        },
      );
      if (decision) this.record({ ...record, ...decision });
    }
  }

  private latestDeployments(): IntakeRecord[] {
    return [
      ...new Map(
        this.state.records
          .filter((record) => record.kind === "deployment")
          .map((record) => [record.key, record]),
      ).values(),
    ];
  }

  private deploymentCounts(): Partial<Record<IntakeOutcome, number>> {
    const counts: Partial<Record<IntakeOutcome, number>> = {};
    for (const record of this.latestDeployments())
      counts[record.outcome] = (counts[record.outcome] ?? 0) + 1;
    return counts;
  }

  /** Assignment itself is the scoped handoff; only new, attributable events
   * qualify. An unapproved head gets its review first ("review"). */
  private async assignment(
    repo: string,
    number: number,
    pr: z.output<typeof pullSchema>,
    account: string,
    bot: { id: string; name: string },
    summary: PollSummary,
    deferred: Deferred[],
  ): Promise<boolean | null | "review"> {
    const events = await this.pages(
      `repos/${repo}/issues/${number}/events`,
      eventsSchema,
      true,
    );
    const event = latestAssignment(events, account);
    const eventKey = `assignment:${repo}#${number}:${event?.id ?? "unverified"}`;
    const [head, requester] = [pr.head.sha, event?.assigner?.login ?? ""];
    const base = {
      key: eventKey,
      kind: "publish" as const,
      repository: repo,
      number,
      headSha: head,
      requester,
    };
    const persona = this.config.persona ?? bot.name.trim();
    const canWrite = (user: string, id?: number) =>
      this.canWrite(repo, user, id);
    const refusal = await assignmentRefusal({
      event,
      assignees: pr.assignees ?? [],
      account,
      accountId: this.accountId,
      activatedAt: this.state.assignmentActivatedAt ?? this.now(),
      canWrite,
    });
    if (refusal) {
      this.recordOnce({ ...base, outcome: "ignored", reason: refusal });
      await this.tellOnce(
        repo,
        number,
        head,
        account,
        "publish",
        refusedAssignment(
          repo,
          number,
          event?.id ?? "unverified",
          refusal,
          persona,
        ),
      );
      return null;
    }
    const key = `${eventKey}@${head}`;
    const reads = this.headReads(repo, number, head);
    const prior = handoffOf(
      this.latestRecord(key),
      this.latestRecord(eventKey),
      head,
      HANDED_OVER,
    );
    if (prior?.outcome === "concluded") return true;
    if (prior && HANDED_OVER.includes(prior.outcome)) {
      const receipt = this.receipt(prior.runId);
      if (
        this.options.runState &&
        !["queued", "running", "waiting"].includes(receipt?.status ?? "")
      ) {
        const handed =
          this.state.records.find((entry) => entry.key === prior.key) ?? prior;
        if (
          await this.conclude(
            prior,
            handed,
            receipt,
            pr,
            account,
            reads.reviews,
          )
        )
          return true;
        this.needsPerson(repo, number);
        this.recovery(
          prior,
          deferred,
          `Native handoff run ${receipt?.status ?? "unavailable"}; PR is still open and assigned. Verify native workers and the current mandate; do not replay publication as a review.`,
        );
        await this.tellOnce(
          repo,
          number,
          head,
          account,
          "publish",
          endedCompletion(repo, number, head, persona, this.config.escalate),
        );
      }
      return true;
    }
    if (sameLogin(pr.user?.login, account)) {
      await this.tellOnce(
        repo,
        number,
        head,
        account,
        "publish",
        ownPullRequest(repo, number, head, persona),
      );
      return true;
    }
    if (
      !(await independentlyApproved(reads, {
        head,
        author: pr.user?.login ?? "",
        account,
        accountId: this.accountId,
        canWrite,
      }))
    )
      return "review";
    // Assignment can arrive after a review was already handed to a worker.
    // Wait for existing native work instead of starting a concurrent publisher.
    if (this.hasActiveRun(repo, number)) return false;
    return this.deliver(deferred, summary, {
      ...base,
      key,
      notesFloor: await this.notesFloor(repo),
      reviewsFloor: notesFloorOf(await reads.reviews()),
      payload: {
        ...this.payload(
          "publish",
          "assignment_handoff",
          account,
          repo,
          pr,
          requester,
        ),
        assignment: assignmentFacts(event, account, this.accountId),
      },
    });
  }

  private needsReconciliation(candidate: Candidate): boolean {
    if (this.config.assignmentHandoff && candidate.roles.has("assigned"))
      return true;
    if (!this.options.runState) return false;
    const latest = [...this.state.records]
      .reverse()
      .find(
        (record) =>
          record.repository.toLowerCase() === candidate.repo.toLowerCase() &&
          record.number === candidate.number &&
          record.kind === "review" &&
          record.outcome !== "notified",
      );
    if (!latest || !HANDED_OVER.includes(latest.outcome)) return false;
    return !ACTIVE_RUN.includes(this.receipt(latest.runId)?.status ?? "");
  }

  /** The latest run handed over for this pull request, while it waits for its turn in Bots. */
  private queuedRun({ repo, number }: Candidate): string | undefined {
    const run = this.state.records
      .filter(
        (record) =>
          record.kind !== "deployment" &&
          HANDED_OVER.includes(record.outcome) &&
          sameLogin(record.repository, repo) &&
          record.number === number,
      )
      .at(-1)?.runId;
    return this.receipt(run)?.status === "queued" ? run : undefined;
  }

  /** What was asked for waits for its turn in Bots and the pull request may not know: looked at again until it has begun or was told. */
  private untoldQueue(candidate: Candidate): boolean {
    const { repo, number, roles } = candidate;
    if (!roles.has("requested") && !roles.has("assigned")) return false;
    const run = this.queuedRun(candidate);
    if (run === undefined) return false;
    const handed = this.state.records.find((entry) => entry.runId === run);
    const told = `answer:waits:${repo}#${number}:`;
    return !this.state.records.some(
      (record) =>
        record.key === `${told}${handed?.requestEventId}` ||
        (record.key.startsWith(told) && record.at >= (handed?.at ?? 0)),
    );
  }

  private recovery(
    prior: IntakeRecord,
    deferred: Deferred[],
    reason: string,
    attempts?: number,
  ): void {
    this.recordOnce({ ...prior, outcome: "needs_recovery", reason });
    deferred.push({
      state: "needs_recovery",
      message: `${prior.repository}#${prior.number}: ${reason}`,
      pullRequest: repoKey(prior.repository, prior.number),
      attempts,
    });
  }

  /** One conversation comment per notice key. The record is pruned with age
   * and lost with the state file, so the account's own earlier comment with the
   * notice's first words counts too, and a conversation too long to read
   * completely gets none. A failed post is tried again on a later poll; a rate limit also makes the poll wait. */
  private async tellOnce(
    repo: string,
    number: number,
    head: string,
    account: string,
    kind: IntakeKind,
    notice: Notice,
  ): Promise<string | undefined> {
    if (this.hasRecord(notice.key)) return undefined;
    const path = `repos/${repo}/issues/${number}/comments`;
    let url: string | undefined;
    try {
      const earlier = (await this.pages(path, commentsSchema, true)).find(
        (comment) =>
          sameLogin(comment.user?.login, account) &&
          (comment.body ?? "").startsWith(notice.lead),
      );
      url = earlier
        ? earlier.html_url
        : (await this.post(path, postedSchema, { body: notice.body })).html_url;
      if (!earlier)
        this.log(
          `[github-intake] ${repo}#${number} at ${head.slice(0, 12)}: told the pull request that ${notice.what}`,
        );
    } catch (error) {
      this.log(
        `[github-intake] ${repo}#${number} at ${head.slice(0, 12)}: could not tell the pull request that ${notice.what}, trying again next poll: ${errorText(error)}`,
      );
      if (error instanceof GhError && error.kind === "rate_limited")
        throw error;
      return errorText(error);
    }
    this.record({
      key: notice.key,
      kind,
      outcome: "notified",
      repository: repo,
      number,
      headSha: head,
      reason: `told the pull request that ${notice.what}${url ? `: ${url}` : ""}`,
    });
    return undefined;
  }

  // ── requests that do not start ─────────────────────────────────────────

  private ask(candidate: Candidate, pr: Pull, account: string, events: Events) {
    return standingAsk(
      events,
      {
        requested: pr.requested_reviewers ?? [],
        assigned: (pr.assignees ?? []).some((user) =>
          sameLogin(user.login, account),
        ),
        sought: candidate.roles.has("requested"),
      },
      { login: account, id: this.accountId },
      this.config.assignmentHandoff
        ? (this.state.assignmentActivatedAt ?? this.now())
        : undefined,
    );
  }

  /** True once the pull request holds the answer. One GitHub refuses stays in the status and is tried again. */
  private async answer(
    candidate: Candidate,
    pr: Pull,
    account: string,
    kind: "review" | "assignment",
    notice: Notice,
  ): Promise<boolean> {
    const { repo, number } = candidate;
    const key = repoKey(repo, number);
    const failed = this.unanswered.get(key);
    if (failed && this.now() - failed.at < ANSWER_RETRY_MS) return false;
    const why = await this.tellOnce(
      repo,
      number,
      pr.head.sha,
      account,
      kind === "review" ? "review" : "publish",
      notice,
    );
    if (why === undefined) this.unanswered.delete(key);
    else this.unanswered.set(key, { why, at: this.now() });
    return why === undefined;
  }

  private async answerDraft(
    candidate: Candidate,
    pr: Pull,
    account: string,
    bot: { name: string },
  ): Promise<boolean> {
    const { repo, number } = candidate;
    const ask = this.ask(
      candidate,
      pr,
      account,
      await this.headReads(repo, number, pr.head.sha).events(),
    );
    if (!ask || ask.team) return true;
    return this.answer(
      candidate,
      pr,
      account,
      ask.kind,
      draftAnswer(ask, repo, number, this.config.persona ?? bot.name.trim()),
    );
  }

  /** Tells a request that is due and has not started why. True when nothing is left to say. */
  private async answerWaiting(
    candidate: Candidate,
    pr: Pull,
    account: string,
    bot: { name: string },
    wait: string,
    events: () => Promise<Events>,
  ): Promise<boolean> {
    const { repo, number } = candidate;
    const ask = this.ask(candidate, pr, account, await events());
    if (!ask) return true;
    // Begun for this request once, whatever holds up what follows from it.
    if (
      this.state.records.some(
        (record) =>
          !this.state.queued?.includes(record.runId ?? "") &&
          HANDED_OVER.includes(record.outcome) &&
          record.repository.toLowerCase() === repo.toLowerCase() &&
          record.number === number &&
          (record.requestEventId === ask.id || record.at >= ask.at),
      )
    )
      return true;
    if (this.now() - ask.at < answerAfterMs(this.config.intervalMs))
      return false;
    return this.answer(
      candidate,
      pr,
      account,
      ask.kind,
      waitingAnswer(
        ask,
        repo,
        number,
        this.config.persona ?? bot.name.trim(),
        wait,
        this.config.escalate,
      ),
    );
  }

  /** A pull request nothing is handed over for in this poll: of an owner left out, or while Bots takes no work. */
  private async onlyAnswer(
    candidate: Candidate,
    account: string,
    bot: { name: string },
    closed: IntakeHealth | undefined,
  ): Promise<boolean> {
    const { repo, number, outside, roles } = candidate;
    if (!roles.has("requested") && !roles.has("assigned")) return true;
    const pr = await this.api(`repos/${repo}/pulls/${number}`, pullSchema);
    if (pr.state !== "open") return true;
    if (!outside && pr.draft)
      return this.answerDraft(candidate, pr, account, bot);
    const { events } = this.headReads(repo, number, pr.head.sha);
    if (!outside)
      return this.answerWaiting(
        candidate,
        pr,
        account,
        bot,
        closed ?? "error",
        events,
      );
    const ask = this.ask(candidate, pr, account, await events());
    if (!ask || ask.team) return true;
    return this.answer(
      candidate,
      pr,
      account,
      ask.kind,
      outsideAnswer(
        ask,
        repo,
        number,
        this.config.persona ?? bot.name.trim(),
        this.config.escalate,
      ),
    );
  }

  private async publications(
    repo: string,
    number: number,
    pr: z.output<typeof pullSchema>,
    account: string,
    _bot: { id: string },
    summary: PollSummary,
    deferred: Deferred[],
  ): Promise<boolean> {
    const comments = await this.pages(
      `repos/${repo}/issues/${number}/comments`,
      commentsSchema,
    );
    const instructions = comments.filter(
      (comment) =>
        hasPublishMarker(comment.body ?? "") &&
        !sameLogin(comment.user?.login, account) &&
        !this.hasRecord(`publish:${repo}#${number}:${comment.id}`),
    );
    if (!instructions.length) return true;

    // An instruction counts only after the latest assignment to this account,
    // which only the complete event history establishes: past the verification
    // bound this throws, and the pull request waits instead of trusting an
    // older assignment (the same rule as the assignment handoff).
    const events = await this.pages(
      `repos/${repo}/issues/${number}/events`,
      eventsSchema,
      true,
    );
    const assignedAt = events
      .filter(
        (event) =>
          event.event === "assigned" &&
          sameLogin(event.assignee?.login, account),
      )
      .map((event) => Date.parse(event.created_at))
      .filter(Number.isFinite)
      .reduce((latest, at) => Math.max(latest, at), Number.NEGATIVE_INFINITY);

    let done = true;
    const writers = new Map<string, boolean>();
    for (const comment of instructions) {
      const key = `publish:${repo}#${number}:${comment.id}`;
      const requester = comment.user?.login ?? "";
      const base = {
        key,
        kind: "publish" as const,
        repository: repo,
        number,
        headSha: pr.head.sha,
        requester,
      };
      // GitHub timestamps have one-second resolution: a comment in the same
      // second as the assignment cannot be ordered after it, so it fails closed.
      if (!(Date.parse(comment.created_at) > assignedAt)) {
        this.record({
          ...base,
          outcome: "ignored",
          reason:
            "the instruction is older than the assignment to this account",
        });
        this.log(
          `[github-intake] ${repo}#${number}: ignored a publish instruction by ${requester} from before the assignment`,
        );
        continue;
      }
      let writer = writers.get(requester.toLowerCase());
      if (writer === undefined) {
        writer = requester ? await this.canWrite(repo, requester) : false;
        writers.set(requester.toLowerCase(), writer);
      }
      if (!writer) {
        this.record({
          ...base,
          outcome: "ignored",
          reason:
            "the author has no write, maintain or admin role on the repository",
        });
        this.log(
          `[github-intake] ${repo}#${number}: ignored a publish instruction by ${requester || "an unknown user"}, who cannot write to the repository`,
        );
        continue;
      }
      // One piece of work on a pull request at a time: the instruction waits for the review, or the publication, before it.
      if (this.hasActiveRun(repo, number)) {
        done = false;
        break;
      }
      done =
        (await this.deliver(deferred, summary, {
          ...base,
          payload: {
            ...this.payload(
              "publish",
              "publish_instruction",
              account,
              repo,
              pr,
              requester,
            ),
            instruction: {
              comment_id: comment.id,
              ...(comment.html_url ? { url: comment.html_url } : {}),
              author: requester,
              created_at: comment.created_at,
              marker: PUBLISH_MARKER,
            },
          },
        })) && done;
    }
    return done;
  }

  /** What a verdict on the head is read from; the reviews are read once. */
  private headReads(repo: string, number: number, head: string): ReviewReads {
    let read: Promise<z.output<typeof reviewsSchema>> | undefined;
    let history: Promise<Events> | undefined;
    return {
      reviews: () =>
        (read ??= this.pages(
          `repos/${repo}/pulls/${number}/reviews`,
          reviewsSchema,
        )),
      events: () =>
        (history ??= this.pages(
          `repos/${repo}/issues/${number}/events`,
          eventsSchema,
        )),
      committerDate: async () =>
        (await this.api(`repos/${repo}/commits/${head}`, commitSchema)).commit
          .committer?.date,
    };
  }

  private async canWrite(
    repo: string,
    user: string,
    expectedId?: number,
  ): Promise<boolean> {
    try {
      const permission = await this.api(
        `repos/${repo}/collaborators/${encodeURIComponent(user)}/permission`,
        permissionSchema,
      );
      if (expectedId !== undefined && permission.user?.id !== expectedId)
        return false;
      return (
        ["admin", "maintain", "write"].includes(permission.role_name ?? "") ||
        ["admin", "write"].includes(permission.permission ?? "")
      );
    } catch (error) {
      if (error instanceof GhError && error.kind === "not_found") return false;
      throw error;
    }
  }

  private payload(
    kind: IntakeKind,
    reason: string,
    account: string,
    repo: string,
    pr: z.output<typeof pullSchema>,
    requester: string,
  ): Record<string, JsonValue> {
    return {
      source: "lazurio-github-intake",
      kind: kind === "review" && this.config.qaAccountId ? "qa" : kind,
      reason,
      account,
      repository: repo,
      number: pr.number,
      url: pr.html_url,
      head_sha: pr.head.sha,
      ...(pr.base?.ref ? { base_ref: pr.base.ref } : {}),
      title: pr.title.slice(0, 300),
      author: pr.user?.login ?? "",
      requester,
    };
  }

  // ── delivery ───────────────────────────────────────────────────────────

  /** One after another, so a refusal is seen before the next piece of work is tried. */
  private delivering: Promise<unknown> = Promise.resolve();

  private deliver(
    deferred: Deferred[],
    summary: PollSummary,
    work: Work,
  ): Promise<boolean> {
    const next = this.delivering.then(() =>
      this.handOver(deferred, summary, work),
    );
    this.delivering = next.catch(() => {});
    return next;
  }

  private async handOver(
    deferred: Deferred[],
    summary: PollSummary,
    work: Work,
  ): Promise<boolean> {
    // After one refusal this poll stops trying: one refused attempt per poll,
    // never one per pull request.
    if (deferred.some((entry) => entry.state !== "needs_recovery"))
      return false;
    const full = await this.options.disk?.();
    if (full) {
      deferred.push({ state: "disk_low", message: full });
      return false;
    }
    let result: { run: string; duplicate: boolean };
    try {
      result = await this.options.work.take({
        id: deliveryIdFor(work.key),
        event: `github.${work.kind}`,
        payload: work.payload,
      });
    } catch (error) {
      const code = error instanceof WorkRefusal ? error.code : "failed";
      deferred.push({
        state:
          code === "paused"
            ? "paused"
            : code === "full"
              ? "queue_full"
              : code === "signed-out"
                ? "ai_signed_out"
                : code === "unreachable" || code === "busy"
                  ? "bots_unreachable"
                  : "error",
        message: errorText(error),
      });
      return false;
    }
    this.waitsOnNobody(work.repository, work.number);
    const outcome: IntakeOutcome = result.duplicate ? "duplicate" : "delivered";
    // Handed over is not begun: that is for the next reading of Bots to say.
    if (this.options.runState)
      this.state.queued = [...(this.state.queued ?? []), result.run];
    this.record({
      key: work.key,
      kind: work.kind,
      outcome,
      repository: work.repository,
      number: work.number,
      headSha: work.headSha,
      requester: work.requester,
      ...(work.obligation ? { obligation: work.obligation } : {}),
      ...(work.requestEventId ? { requestEventId: work.requestEventId } : {}),
      runId: result.run,
      ...(work.notesFloor !== undefined ? { notesFloor: work.notesFloor } : {}),
      ...(work.reviewsFloor !== undefined
        ? { reviewsFloor: work.reviewsFloor }
        : {}),
    });
    if (!result.duplicate) summary.delivered++;
    this.log(
      `[github-intake] ${work.kind} ${work.repository}#${work.number} at ${work.headSha.slice(0, 12)} ${outcome === "delivered" ? `handed to the bot (run ${result.run})` : "was already handed over"}`,
    );
    return true;
  }

  // ── records and persistence ────────────────────────────────────────────

  private latestRecord(key: string): IntakeRecord | undefined {
    return [...this.state.records]
      .reverse()
      .find((record) => record.key === key);
  }

  private recordOnce(entry: Omit<IntakeRecord, "at">): void {
    const prior = this.latestRecord(entry.key);
    if (
      prior?.outcome === entry.outcome &&
      prior?.reason === entry.reason &&
      prior?.runId === entry.runId
    )
      return;
    this.record(entry);
  }

  private hasRecord(key: string): boolean {
    return this.state.records.some((record) => record.key === key);
  }

  private record(entry: Omit<IntakeRecord, "at">): void {
    this.state.records.push({ ...entry, at: this.now() });
    this.persist();
  }

  private load(): IntakeState {
    if (existsSync(this.options.file)) {
      const state = readIntakeState(readFileSync(this.options.file, "utf8"));
      if (state) return state;
      // Kept for a person to look at, never written over.
      const aside = `${this.options.file}.unreadable-${this.now()}`;
      renameSync(this.options.file, aside);
      this.setAside = true;
      this.log(
        `[github-intake] the record cannot be read and is set aside as ${aside}; what Bots holds still prevents duplicate runs`,
      );
    }
    return { version: 1, records: [], settled: {} };
  }

  /** On the disk before the poll goes on: a reader, and a power cut, meet the whole old state or the whole new one. */
  private persist(): void {
    const cutoff = this.now() - RECORD_TTL_MS;
    this.state.records = this.state.records
      .filter((record) => record.at >= cutoff)
      .slice(-MAX_RECORDS);
    if (this.state.stops) {
      const named = new Set(this.state.records.map((record) => record.runId));
      this.state.stops = Object.fromEntries(
        Object.entries(this.state.stops).filter(([runId]) => named.has(runId)),
      );
    }
    if (this.state.ends) {
      const named = new Set(this.state.records.map((record) => record.runId));
      this.state.ends = Object.fromEntries(
        Object.entries(this.state.ends).filter(([runId]) => named.has(runId)),
      );
    }
    const { file } = this.options,
      next = `${file}.next`;
    mkdirSync(dirname(file), { recursive: true });
    const handle = openSync(next, "w", 0o600);
    try {
      writeSync(handle, JSON.stringify(this.state, null, 2));
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    renameSync(next, file);
  }

  // ── gh plumbing ────────────────────────────────────────────────────────

  private async pages<T>(
    path: string,
    schema: z.ZodType<T[]>,
    requireComplete = false,
  ): Promise<T[]> {
    const items: T[] = [];
    const joiner = path.includes("?") ? "&" : "?";
    for (let page = 1; page <= LIST_PAGES; page++) {
      const batch = await this.api(
        `${path}${joiner}per_page=100&page=${page}`,
        schema,
      );
      items.push(...batch);
      if (batch.length < 100) break;
      if (requireComplete && page === LIST_PAGES)
        throw new GhError(
          "failed",
          `The GitHub history of ${path} exceeds the verification bound of ${LIST_PAGES * 100} entries`,
        );
    }
    return items;
  }

  private post<T>(
    path: string,
    schema: z.ZodType<T>,
    fields: Record<string, string>,
  ): Promise<T> {
    return this.api(path, schema, [
      "--method",
      "POST",
      ...Object.entries(fields).flatMap(([name, value]) => [
        "-f",
        `${name}=${value}`,
      ]),
    ]);
  }

  private async api<T>(
    path: string,
    schema: z.ZodType<T>,
    flags: readonly string[] = [],
  ): Promise<T> {
    const result = await this.limited(() =>
      this.options.gh(["api", ...flags, path]),
    );
    if (!result.ok) throw ghFailure(path, result);
    let value: unknown;
    try {
      value = JSON.parse(result.stdout);
    } catch {
      throw new GhError(
        "failed",
        `gh api ${path.split("?")[0]}: the response is not JSON`,
      );
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new GhError(
        "failed",
        `gh api ${path.split("?")[0]}: unexpected response`,
      );
    return parsed.data;
  }

  private async limited<T>(work: () => Promise<T>): Promise<T> {
    while (
      this.active >= Math.max(1, this.options.concurrency ?? GH_CONCURRENCY)
    )
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}
