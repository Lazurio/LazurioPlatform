import { buddyRoutePaths } from "./buddy-paths";
import {
  type BuddyReading,
  type PersonaDraft,
  type PersonaSaveResult,
  parseBuddyReading,
  parsePersona,
  personaBody,
  unknownBuddyReading,
} from "./buddy-view";

// Buddy in the page (decision F65): his reading (`GET /api/buddy`) and a
// change of his persona (`POST /api/buddy/persona`), for Začínáme, its dialogs and
// Nastavení → Buddy alike. Nothing is kept in the browser: a reload reads it
// all again. While a change of the persona is still on its way to him the
// reading is asked again every ten seconds, while the page is shown, so the
// line that says so goes once it is in place.
//
// An answer never takes back what the page already knows (Pablo's review of
// #637). What the page learns from its own saves, a persona its save wrote
// or the persona a 409 says is there now, moves one epoch; a reading begun
// before that may have been served before it, so its answer is dropped and
// the reading asked again, at most three times. A save's answer is installed
// only when no later save's answer was. A counter, not the revision:
// revisions have no order (each is a sha256).

export type BuddyTransport = Readonly<{
  get: (path: string) => Promise<Readonly<{ ok: boolean; value: unknown }>>;
  post: (
    path: string,
    body: unknown,
  ) => Promise<Readonly<{ ok: boolean; value: unknown }>>;
}>;

export type BuddyTimers = Readonly<{
  after(callback: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
}>;

const pageTimers: BuddyTimers = {
  after: (callback, ms) => setTimeout(callback, ms),
  cancel: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/** How often a pending change of the persona is read again. */
export const buddyPendingReadMs = 10_000;
/** How many times a reading overtaken by newer knowledge is asked in all. */
export const buddyReadAttempts = 3;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function createBuddyClient(
  options: Readonly<{
    transport: BuddyTransport;
    /** Something changed: what shows Buddy is drawn again. */
    changed: () => void;
    timers?: BuddyTimers;
    /** Whether the page is shown: a pending change is read again only
     * then. */
    visible?: () => boolean;
  }>,
) {
  const timers = options.timers ?? pageTimers;
  const visible =
    options.visible ??
    (() =>
      typeof document === "undefined" ||
      document.visibilityState === "visible");
  let reading: BuddyReading | null = null;
  let absent = false;
  let rereadTimer: unknown;
  let reading$: Promise<void> | null = null;
  // What the page learned since a reading began (see the head of the file).
  let epoch = 0;
  // The saves started, and the latest whose answer was installed.
  let saves = 0;
  let installedSave = 0;
  /** The page learned something no reading begun before may take back. */
  const learned = () => {
    epoch += 1;
  };

  /** The reading again in ten seconds while a change of the persona is on
   * its way. */
  function follow() {
    timers.cancel(rereadTimer);
    rereadTimer = undefined;
    if (reading?.persona?.pending !== true) return;
    rereadTimer = timers.after(() => {
      rereadTimer = undefined;
      if (visible()) void read();
      else follow();
    }, buddyPendingReadMs);
  }

  async function readOnce(): Promise<void> {
    for (let attempt = 1; attempt <= buddyReadAttempts; attempt += 1) {
      const begun = epoch;
      let answer: Readonly<{ ok: boolean; value: unknown }> | undefined;
      try {
        answer = await options.transport.get(buddyRoutePaths.read);
      } catch {
        answer = undefined;
      }
      // Overtaken: the page learned something after this reading began, and
      // its answer may predate it. Asked again.
      if (begun !== epoch) continue;
      if (
        answer !== undefined &&
        !answer.ok &&
        isRecord(answer.value) &&
        answer.value.error === "buddy-absent"
      ) {
        absent = true;
        reading = null;
        options.changed();
        return;
      }
      const parsed =
        answer?.ok === true ? parseBuddyReading(answer.value) : null;
      // A failed read keeps what was read before; a first one claims nothing.
      if (parsed !== null) {
        reading = parsed;
        absent = false;
      } else if (reading === null) reading = unknownBuddyReading;
      follow();
      options.changed();
      return;
    }
    // Overtaken every time: what the page knows stays, and claims nothing
    // where it knows nothing yet.
    if (reading === null) reading = unknownBuddyReading;
    follow();
    options.changed();
  }

  /** `GET /api/buddy`; one at a time. */
  function read(): Promise<void> {
    if (reading$ !== null) return reading$;
    reading$ = readOnce().finally(() => {
      reading$ = null;
    });
    return reading$;
  }

  return Object.freeze({
    reading: (): BuddyReading | null => reading,
    /** The Environment has no Buddy (404 `buddy-absent`). */
    absent: (): boolean => absent,
    read,

    /** A change of his persona; `confirm` from Začínáme's introduction. */
    async savePersona(
      draft: PersonaDraft,
      confirm: boolean,
      locale: "cs" | "en",
    ): Promise<PersonaSaveResult> {
      const revision = reading?.persona?.revision ?? null;
      const mine = ++saves;
      /** The persona an answer says is there, unless a later save's answer
       * was installed already. */
      const install = (persona: BuddyReading["persona"]) => {
        if (mine < installedSave) return;
        installedSave = mine;
        learned();
        reading = { ...(reading ?? unknownBuddyReading), persona };
        follow();
        options.changed();
      };
      let answer: Readonly<{ ok: boolean; value: unknown }>;
      try {
        answer = await options.transport.post(
          buddyRoutePaths.persona,
          personaBody(draft, revision, confirm, locale),
        );
      } catch {
        return { kind: "failed" };
      }
      const value = answer.value;
      if (!isRecord(value)) return { kind: "failed" };
      if (answer.ok && value.kind === "persona") {
        const persona = parsePersona(value.persona);
        if (persona === null) return { kind: "failed" };
        install(persona);
        const applied = isRecord(value.applied) ? value.applied.state : null;
        return applied === "failed"
          ? { kind: "saved", pending: persona.pending, unapplied: true }
          : { kind: "saved", pending: persona.pending };
      }
      if (typeof value.error === "string") {
        if (value.error === "invalid-buddy-name")
          return { kind: "invalid", field: "buddy-name" };
        if (value.error.startsWith("invalid-user"))
          return { kind: "invalid", field: "user" };
        return { kind: "failed" };
      }
      if (value.kind === "blocked" && value.reason === "persona-changed") {
        // What is there now, for the page to show and to change again.
        install(parsePersona(value.current));
        return { kind: "changed" };
      }
      return { kind: "failed" };
    },

    /** The page goes: nothing more is asked. */
    stop() {
      timers.cancel(rereadTimer);
    },
  });
}

export type BuddyClient = ReturnType<typeof createBuddyClient>;
