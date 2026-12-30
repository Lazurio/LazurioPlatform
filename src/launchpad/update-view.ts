import { compareVersions } from "../update/version";
import type { MessageKey } from "./messages";
import {
  forgetStarted,
  type Preferences,
  rememberClosed,
  rememberLater,
  type UpdateMemory,
} from "./update-notice";
import type { PillState, PillStatus } from "./update-pill";

/** The one Lazurio update card of Apps (Lazurio/LazurioPlatform#1530):
 * pure, so it is testable without a DOM. Text comes from the messages;
 * values are filled in here.
 */
export function fill(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? (values[name] as string) : match,
  );
}

/** "<1 min", "12 min", "3 h", "2 d": coarse on purpose, an age not a clock. */
export function checkAge(checkedAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(checkedAt)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}

const states: Readonly<Record<PillState, true>> = {
  idle: true,
  checking: true,
  available: true,
  downloading: true,
  activating: true,
};

/** `GET /api/update/status`; null for an answer this page does not know. */
export function parsePillStatus(input: unknown): PillStatus | null {
  if (typeof input !== "object" || input === null) return null;
  const value = input as Record<keyof PillStatus, unknown>;
  const text = (each: unknown) => each === null || typeof each === "string";
  const { error } = value;
  return value.kind === "update-pill" &&
    typeof value.state === "string" &&
    Object.hasOwn(states, value.state) &&
    typeof value.running === "string" &&
    text(value.active) &&
    text(value.latest) &&
    text(value.target) &&
    text(value.notesUrl) &&
    text(value.checkedAt) &&
    text(value.action) &&
    text(value.errorSource) &&
    text(value.stateInvalid) &&
    typeof value.stale === "boolean" &&
    typeof value.restartRequired === "boolean" &&
    (error === null ||
      (typeof error === "object" &&
        typeof (error as { code?: unknown } | undefined)?.code === "string"))
    ? (input as PillStatus)
    : null;
}

/** The four states a person reads, and a failed check, which is only ever
 * a quiet line. */
export type CardState = "available" | "updating" | "done" | "failed" | "check";

export type CardView = Readonly<{
  state: CardState;
  /** A quiet line at the foot of the column instead of the card: after
   * Later or Close, and for a failed check. */
  quiet: boolean;
  title: string;
  detail: string | null;
  meta: string | null;
  /** `meta` is a warning: the last verified check is over a day old. */
  stale: boolean;
  notesUrl: string | null;
  /** A failure's code, selectable, on its own line. */
  code: string | null;
  /** The update is under way: the calm bar. */
  progress: boolean;
  action: Readonly<{
    label: string;
    kind: "update" | "retry";
    version: string;
  }> | null;
  dismiss: Readonly<{ label: string; kind: "later" | "close" }> | null;
  /** What Close remembers for a failure, so the same one stays quiet. */
  failure: string | null;
}>;

export type CardInput = Readonly<{
  status: PillStatus;
  memory: UpdateMemory;
  /** The server refused this page's click (its code), until the next one. */
  refused: Readonly<{ version: string; code: string }> | null;
  copy: Readonly<Record<MessageKey, string>>;
  now: number;
}>;

/** How long a click shows "starting" while the server does not report the
 * run yet. */
export const startingForMs = 60_000;

function atLeast(left: string, right: string): boolean {
  try {
    return compareVersions(left, right) >= 0;
  } catch {
    return false;
  }
}

/** Pure: the card for one status, or null when there is nothing to say. The
 * order is the precedence: state that needs a person, an update under way,
 * a failure, done, an offer, a failed check. "Done" is said only once the
 * running Lazurio is the version this browser asked for (never on the click
 * itself). "Up to date" and a running check say nothing. */
export function updateCard(input: CardInput): CardView | null {
  const view = cardOf(input);
  const { status, copy, now } = input;
  if (view === null || !status.stale || status.checkedAt === null) return view;
  // A last verified check over a day old is shown by its age in every state
  // the card shows (docs/update.md "Surfaces"): an update under way or
  // failed must not read as current knowledge either (Pablo's review of
  // #1532).
  return Object.freeze({
    ...view,
    meta: fill(copy.updateStale, { age: checkAge(status.checkedAt, now) }),
    stale: true,
  });
}

function cardOf(input: CardInput): CardView | null {
  const { status, memory, copy, now } = input;
  const running = fill(copy.updateRunning, { running: status.running });
  const base = {
    quiet: false,
    detail: null,
    meta: null,
    stale: false,
    notesUrl: null,
    code: null,
    progress: false,
    action: null,
    dismiss: null,
    failure: null,
  };
  const closed = (failure: string) => memory.closed?.key === failure;
  const close = { label: copy.updateClose, kind: "close" as const };

  if (status.stateInvalid !== null) {
    const failure = `state-invalid:${status.stateInvalid}`;
    return Object.freeze({
      ...base,
      state: "failed",
      quiet: closed(failure),
      title: copy.updateAttention,
      detail: fill(copy.updateStateInvalid, { path: status.stateInvalid }),
      code: fill(copy.updateCode, { code: "state-invalid" }),
      dismiss: closed(failure) ? null : close,
      failure,
    });
  }

  const started = memory.started;
  const starting =
    started !== null &&
    status.state === "available" &&
    started.to === status.latest &&
    status.errorSource !== "update" &&
    input.refused === null &&
    now - started.at < startingForMs;
  if (
    status.state === "downloading" ||
    status.state === "activating" ||
    starting
  ) {
    if (status.restartRequired)
      return Object.freeze({
        ...base,
        state: "updating",
        title: fill(copy.updateInstalled, {
          version: status.active ?? status.latest ?? "",
        }),
        detail: copy.updateRestart,
        meta: running,
      });
    const version =
      status.state === "activating"
        ? (status.active ?? status.latest ?? "")
        : (status.target ?? status.latest ?? started?.to ?? "");
    return Object.freeze({
      ...base,
      state: "updating",
      title: fill(copy.updateUpdating, { version }),
      detail:
        status.state === "activating"
          ? copy.updateActivating
          : status.state === "downloading"
            ? copy.updateDownloading
            : copy.updateStarting,
      meta: running,
      progress: true,
    });
  }

  // A release that needs a newer installer is found by the check, and it is
  // the update's failure: nothing to retry, a person installs again.
  const code =
    status.error !== null &&
    (status.errorSource === "update" ||
      status.error.code === "reinstall-required")
      ? status.error.code
      : input.refused !== null && input.refused.version === status.latest
        ? input.refused.code
        : null;
  if (code !== null) {
    const version = status.latest ?? started?.to ?? null;
    const failure = `failed:${version ?? ""}:${code}`;
    const quiet = closed(failure);
    const retry =
      status.latest !== null &&
      (status.action === "retry" || status.action === "update");
    return Object.freeze({
      ...base,
      state: "failed",
      quiet,
      title:
        version === null
          ? copy.updateFailedPlain
          : fill(copy.updateFailedTitle, { version }),
      detail: quiet
        ? null
        : fill(
            code === "reinstall-required"
              ? copy.updateReinstall
              : copy.updateFailedDetail,
            { running: status.running },
          ),
      code: fill(copy.updateCode, { code }),
      action:
        retry && status.latest !== null
          ? Object.freeze({
              label: copy.updateRetry,
              kind: "retry" as const,
              version: status.latest,
            })
          : null,
      dismiss: quiet ? null : close,
      failure,
    });
  }

  if (started !== null && atLeast(status.running, started.to))
    return Object.freeze({
      ...base,
      state: "done",
      title: fill(copy.updateDone, { version: status.running }),
      detail: copy.updateDoneDetail,
      notesUrl: status.latest === status.running ? status.notesUrl : null,
      dismiss: close,
    });

  if (status.state === "available" && status.latest !== null) {
    const later =
      memory.later !== null && memory.later.version === status.latest;
    return Object.freeze({
      ...base,
      state: "available",
      quiet: later,
      title: fill(copy.updateAvailable, { version: status.latest }),
      meta: later ? null : running,
      notesUrl: later ? null : status.notesUrl,
      action:
        status.action === "update" || status.action === "retry"
          ? Object.freeze({
              label: copy.updateAction,
              kind: status.action,
              version: status.latest,
            })
          : null,
      dismiss: later
        ? null
        : { label: copy.updateLater, kind: "later" as const },
    });
  }

  if (status.errorSource === "check" && status.error !== null)
    return Object.freeze({
      ...base,
      state: "check",
      quiet: true,
      title: copy.updateCheckFailed,
      code: fill(copy.updateCode, { code: status.error.code }),
    });
  return null;
}

/** What `/api/update/apply` said to a click: null when the update started,
 * else why not. A stale click has no code: the fresh status answers it. */
export function applyRefusal(
  ok: boolean,
  answer: unknown,
): Readonly<{ code: string | null }> | null {
  const { kind, code } = (answer ?? {}) as Readonly<{
    kind?: unknown;
    code?: unknown;
  }>;
  if (ok && kind === "started") return null;
  if (kind === "stale") return { code: null };
  return { code: typeof code === "string" ? code : "internal" };
}

/** Later or Close on the card: what this browser remembers of it. */
export function dismissCard(
  storage: () => Preferences,
  view: CardView,
  latest: string | null,
  now: number,
): void {
  if (view.state === "available") {
    if (latest !== null) rememberLater(storage, latest, now);
  } else if (view.state === "done") forgetStarted(storage, now);
  else if (view.failure !== null) rememberClosed(storage, view.failure, now);
}

/** Where the one card stands: in the column's foot while the column is
 * shown beside the page, otherwise at the top of the page, so a narrow
 * viewport never hides it in the closed sheet. A quiet line stays in the
 * column. Never both. */
export function placement(
  view: CardView,
  columnShown: boolean,
): "column" | "page" {
  return view.quiet || columnShown ? "column" : "page";
}
