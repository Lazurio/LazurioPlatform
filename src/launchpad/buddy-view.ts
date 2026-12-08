import { namesStep } from "../buddy/names-confirmed";
import type { BuddyPersonaShown } from "../buddy/persona-save";
import {
  type BuddyNoticesChoice,
  type BuddyNoticesState,
  buddyNoticesState,
} from "../shell/buddy-notice";
import { keepTogether } from "../shell/messages";
import { namesFromInput, type PersonNames } from "./buddy-names";
import type { BuddyFact } from "./first-run";
import type { MessageKey } from "./messages";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;

// Buddy in the Launchpad's page (decisions F65 and F66; the wireframe of
// prototypes-lazurio #90): what Začínáme's step "Seznamte se s Buddym", its
// dialog and Nastavení → Buddy say, from `GET /api/buddy`. Lazurio's own
// lines say vy (root decision 0199); the
// lines Buddy says himself in the dialog (his introduction and his
// questions) follow how he addresses the person, and change at
// once with "Tykej mi". No line names a model, Hermes, a code name or a
// reason code. Pure: the DOM is start-panel.ts, buddy-dialog.ts and
// buddy-panel.ts.
//
// His first meeting (decision F60's addendum of 2026-10-26; the prototype of
// prototypes-lazurio #92, approved by the Admin): the introduction is five short
// beats in his own words, each with one small drawing (who he is, what he
// takes care of, his bots, his memory, where he is), then his questions in
// the order people introduce themselves: his name, the person's name and
// how he writes it, then ty or vy, which nobody chooses for the person.
// Until they choose he says vy, as Lazurio does.
//
// Buddy GEN4 introduces himself in six beats of his own (the guide to Buddy
// the Admin approved on 2026-11-21): who he is, that he watches over the
// person's chats, that he takes care of things (a short one himself, a
// longer one handed to a chat he keeps an eye on), that he is on every page
// and knows which, what he remembers, and the signs at his figure. A person
// moved over from the older Buddy already met him: the same beats play once
// as a tour (`tour`), without his questions, and end in his window.

/** His default name, as the installer names a Buddy nobody named. */
export const defaultBuddyName = "Buddy";

/** What `GET /api/buddy` answers, as the page reads it. */
export type BuddyReading = Readonly<{
  state: "works" | "unknown";
  reason?: "not-running";
  /** `not-needed`: Buddy GEN4, a thread of the shared T3 Code, who has no
   * sign-in of his own; `unknown` where the reading names no Buddy GEN4. */
  signIn: "unknown" | "not-needed";
  persona: BuddyPersonaShown | null;
}>;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const revisionShape = /^[0-9a-f]{64}$/;

/** A persona of an answer, or null for none or any other shape. */
export function parsePersona(value: unknown): BuddyPersonaShown | null {
  if (!isRecord(value) || !isRecord(value.user)) return null;
  const { buddyName, address, confirmed, revision, pending } = value;
  const { nominative, accusative, dative } = value.user;
  if (
    typeof buddyName !== "string" ||
    (address !== "ty" && address !== "vy") ||
    typeof nominative !== "string" ||
    typeof accusative !== "string" ||
    typeof dative !== "string" ||
    typeof confirmed !== "boolean" ||
    typeof revision !== "string" ||
    !revisionShape.test(revision) ||
    typeof pending !== "boolean"
  )
    return null;
  return {
    buddyName,
    address,
    user: { nominative, accusative, dative },
    confirmed,
    revision,
    pending,
  };
}

/** `GET /api/buddy`'s answer, or null for any other shape. */
export function parseBuddyReading(value: unknown): BuddyReading | null {
  if (!isRecord(value) || value.kind !== "buddy" || !isRecord(value.signIn))
    return null;
  const { state, reason } = value;
  const signIn = value.signIn.state;
  if (
    (state !== "works" && state !== "unknown") ||
    (signIn !== "unknown" && signIn !== "not-needed") ||
    !(reason === undefined || reason === "not-running")
  )
    return null;
  const persona = value.persona === null ? null : parsePersona(value.persona);
  if (value.persona !== null && persona === null) return null;
  return {
    state,
    ...(reason === undefined ? {} : { reason }),
    signIn,
    persona,
  };
}

/** A reading that could not be made: no claim either way. */
export const unknownBuddyReading: BuddyReading = Object.freeze({
  state: "unknown",
  signIn: "unknown",
  persona: null,
});

/** The first run's fact of Buddy (first-run.ts): `loading` until read; a
 * reading that failed claims nothing of his names, as an AI that could not
 * be read is never claimed missing. */
export function buddyFact(reading: BuddyReading | null): BuddyFact {
  if (reading === null) return "loading";
  return {
    signIn: reading.signIn,
    // Buddy GEN4's names count once ~/Buddy holds them; confirmed names
    // still owed there are neither (names-confirmed.ts).
    confirmed:
      reading.persona === null
        ? reading === unknownBuddyReading
          ? null
          : false
        : namesStep(reading.persona, reading.signIn === "not-needed"),
  };
}

/** Buddy GEN4 is here: the reading names him. Not while unread. */
const available = (reading: BuddyReading | null): boolean =>
  reading?.signIn === "not-needed";

// ---- Začínáme: the step -----------------------------------------------------

export type BuddyPartMark = "done" | "open" | "warn";

/** One quiet part of the step, with its state. */
export type BuddyPart = Readonly<{
  id: "persona";
  mark: BuddyPartMark;
  title: string;
  status: string;
}>;

/** The step's one action: "Pokračovat" to his introduction, or "Upravit"
 * (Nastavení → Buddy) once the step is done. */
export type BuddyStepAction = "introduce" | "edit" | "none";

export type BuddyStepView = Readonly<{
  /** Done only when Buddy GEN4 is here and the person confirmed the names. */
  done: boolean;
  /** A part needs attention: the step's mark says so. */
  failed: boolean;
  parts: readonly BuddyPart[];
  action: BuddyStepAction;
}>;

export type BuddyStepFacts = Readonly<{
  /** `GET /api/buddy`; null until it answered. */
  reading: BuddyReading | null;
}>;

/** Začínáme's step "Seznamte se s Buddym" (the wireframe's `BuddyStep`):
 * his names as its one quiet part, one action at a time. */
export function buddyStep(facts: BuddyStepFacts, copy: Copy): BuddyStepView {
  const { reading } = facts;
  const persona = reading?.persona ?? null;
  const confirmed = persona?.confirmed === true;
  const names: BuddyPart = {
    id: "persona",
    mark: confirmed ? "done" : "open",
    title: copy.buddyPartPersona,
    status:
      reading === null
        ? copy.startChecking
        : persona !== null && confirmed
          ? fill(
              persona.address === "ty"
                ? copy.buddyPersonaTy
                : copy.buddyPersonaVy,
              { name: persona.buddyName },
            )
          : copy.buddyNotYet,
  };
  const here = available(reading);
  const done = here && confirmed;
  return {
    done,
    failed: false,
    parts: [names],
    action: done ? "edit" : here ? "introduce" : "none",
  };
}

// ---- The dialog "Seznamte se s Buddym" --------------------------------------

export type MeetScreen = "introduce";
export const meetScreens: readonly MeetScreen[] = ["introduce"];

/** What the person fills in on the second screen: his name, their own name
 * in its three forms, and ty or vy, null until they choose. */
export type PersonaDraft = Readonly<{
  buddyName: string;
  address: "ty" | "vy" | null;
  user: PersonNames;
}>;

/** The draft from the persona there is: his name and the person's names as
 * the installer proposed them, which the dialog offers. Ty or vy is the
 * person's own choice (decision F60's addendum of 2026-10-26: both people of
 * the first handovers changed the preselected vy): in Czech it is chosen
 * only once they confirmed it, and the installer's proposal chooses
 * nothing. English asks no ty or vy and keeps what the file says. A Buddy
 * without a persona is Buddy and asks for the person's name. */
export function draftOf(
  persona: BuddyPersonaShown | null,
  locale: "cs" | "en",
): PersonaDraft {
  if (persona === null)
    return {
      buddyName: defaultBuddyName,
      address: null,
      user: { nominative: "", accusative: "", dative: "" },
    };
  return {
    buddyName: persona.buddyName,
    address: persona.confirmed || locale === "en" ? persona.address : null,
    user: persona.user,
  };
}

/** How Buddy speaks to the person now: as they chose, and vy until then. */
export const addressOf = (draft: Pick<PersonaDraft, "address">): "ty" | "vy" =>
  draft.address ?? "vy";

/** The person typed their name: the forms are guessed from it again (a
 * correction by hand comes after, with Opravit). */
export function withYourName(
  draft: PersonaDraft,
  value: string,
  locale: "cs" | "en",
): PersonaDraft {
  return { ...draft, user: namesFromInput(value, locale) };
}

/** Opravit: one form corrected by hand. */
export function withForm(
  draft: PersonaDraft,
  form: "accusative" | "dative",
  value: string,
): PersonaDraft {
  return { ...draft, user: { ...draft.user, [form]: value } };
}

/** Whether the draft can be sent: a name for him and for the person, in
 * Czech both forms and ty or vy chosen. English has no ty or vy to choose. */
export function draftReady(draft: PersonaDraft, locale: "cs" | "en"): boolean {
  return (
    draft.buddyName.trim() !== "" &&
    draft.user.nominative.trim() !== "" &&
    draft.user.accusative.trim() !== "" &&
    draft.user.dative.trim() !== "" &&
    (locale === "en" || draft.address !== null)
  );
}

/** Whether the draft says something else than the persona. */
export function draftChanged(
  draft: PersonaDraft,
  persona: BuddyPersonaShown | null,
): boolean {
  if (persona === null) return true;
  return (
    draft.buddyName.trim() !== persona.buddyName ||
    draft.address !== persona.address ||
    draft.user.nominative.trim() !== persona.user.nominative ||
    draft.user.accusative.trim() !== persona.user.accusative ||
    draft.user.dative.trim() !== persona.user.dative
  );
}

/** What `POST /api/buddy/persona` takes for the draft; English keeps the
 * one form in all three. */
export function personaBody(
  draft: PersonaDraft,
  revision: string | null,
  confirm: boolean,
  locale: "cs" | "en",
): Readonly<Record<string, unknown>> {
  const name = draft.user.nominative.trim();
  return {
    buddyName: draft.buddyName.trim(),
    // English chooses none: Lazurio's vy, as the installer proposes.
    address: addressOf(draft),
    user:
      locale === "en"
        ? { nominative: name, accusative: name, dative: name }
        : {
            nominative: name,
            accusative: draft.user.accusative.trim(),
            dative: draft.user.dative.trim(),
          },
    revision,
    ...(confirm ? { confirm: true } : {}),
  };
}

/** A line Buddy says himself, in his address: the Ty or Vy one, and vy
 * before the person chose. */
export function said(
  copy: Copy,
  line:
    | "buddyHello"
    | "buddyHelloNamed"
    | "buddyHere"
    | "buddyDoes"
    | "buddyDoesFind"
    | "buddyMemory"
    | "buddyChats"
    | "buddyPlace"
    | "buddySigns"
    | "buddyOnPhone"
    | "buddyWhere"
    | "buddyWhereTelegram"
    | "buddyAskName"
    | "buddyAskAddress"
    | "buddyAskYou"
    | "buddyForms",
  address: "ty" | "vy" | null,
): string {
  return copy[`${line}${address === "ty" ? "Ty" : "Vy"}`];
}

// ---- His introduction: five beats ------------------------------------------

/** Czech typesetting of his lines on screen, as his bubble's: one function,
 * the shell's (`keepTogether`). */
export { keepTogether };

/** The beats of his introduction, in their order. */
export const meetBeats = Object.freeze([
  "hello",
  "does",
  "bots",
  "memory",
  "where",
] as const);

/** Buddy GEN4's beats, in their order: no bots and no Telegram, his chats,
 * the page he is asked from and his signs instead. */
export const gen4Beats = Object.freeze([
  "hello",
  "chats",
  "does",
  "place",
  "memory",
  "signs",
] as const);
/** His beat on the person's phone (the product owner confirmed it works
 * there, 2026-11-21): after his signs, only where the page knows his own
 * address. */
export const phoneBeat = "phone";
export type MeetBeat =
  | (typeof meetBeats)[number]
  | (typeof gen4Beats)[number]
  | typeof phoneBeat;

/** Buddy's notices on this page's origin, as the shell reads them
 * (`readBuddyNoticesState`): `on` only where the browser allows them and the
 * person's choice is on; `off` where a click is still to turn them on;
 * `blocked` by the browser; `unsupported` without notices. */
export type { BuddyNoticesState };

/** What the guide knows of his notices: the shell's state, or `unknown`
 * where the Environment's choice could not be read. The shell's own reading
 * takes an unreadable choice as on (`readBuddyNoticesState`), which is right
 * for sending notices but would let the guide claim they are on: the guide
 * says it does not know instead (review of #1166). */
export type GuideNoticesState = BuddyNoticesState | "unknown";

/** The guide's reading: the browser's permission first (no notices, or
 * blocked, needs no choice), then the Environment's choice; a choice that
 * cannot be read is `unknown`, never on. */
export async function readGuideNoticesState(
  permission: () => NotificationPermission | null,
  readChoice: () => Promise<BuddyNoticesChoice>,
): Promise<GuideNoticesState> {
  const allowed = permission();
  if (allowed === null) return "unsupported";
  if (allowed === "denied") return "blocked";
  try {
    return buddyNoticesState(allowed, await readChoice());
  } catch {
    return "unknown";
  }
}

/** The notices' row under his signs (Matěj, 2026-11-21: notices on from
 * the start, and in the guide how to turn them off): one click asks the
 * browser where it is still to ask; how to turn them off is said whether
 * they are on or about to be. Lazurio's words, in vy. Nothing where the
 * browser has no notices. */
export type BuddyNoticesView = Readonly<{
  button: string | null;
  line: string | null;
}>;

export function buddyNoticesView(
  state: GuideNoticesState,
  copy: Copy,
): BuddyNoticesView {
  switch (state) {
    // Not known: no claim either way, and the click that turns them on
    // (it saves the choice again and reads it after).
    case "unknown":
      return {
        button: copy.buddyNoticesTurnOn,
        line: copy.buddyNoticesUnknown,
      };
    case "off":
      return { button: copy.buddyNoticesTurnOn, line: copy.buddyNoticesHowOff };
    case "on":
      return { button: null, line: copy.buddyNoticesAreOn };
    case "blocked":
      return { button: null, line: copy.buddyNoticesBlockedHere };
    case "unsupported":
      return { button: null, line: null };
  }
}

/** The beats of his introduction: Buddy GEN4's, or the older Buddy's. */
export const beatsOf = (gen4: boolean, phone = false): readonly MeetBeat[] =>
  gen4 ? (phone ? [...gen4Beats, phoneBeat] : gen4Beats) : meetBeats;

/** On the introduction screen of the older Buddy: a beat (`0` to `4`), then
 * his questions. Buddy GEN4's questions come at `beatsOf(true).length`. */
export const meetQuestionsAt = meetBeats.length;

/** The small drawing of a beat, built from the design system's parts; the
 * first beat has none, his waving figure is its picture. */
export type BeatDrawing =
  | Readonly<{
      kind: "does";
      /** Four things he takes care of (Hlas: no list of three), each true
       * on an Osobní Prostředí without an Organization or a tailnet. */
      cards: readonly Readonly<{ icon: string; text: string }>[];
    }>
  | Readonly<{
      kind: "bots";
      /** Where his bots live, as the switch names it, and two at work. */
      title: string;
      rows: readonly Readonly<{
        task: string;
        status: string;
        done: boolean;
      }>[];
    }>
  | Readonly<{ kind: "memory"; title: string; items: readonly string[] }>
  | Readonly<{
      /** The person's chats he watches over: one at work that finishes,
       * one with a question for the person, one at work, one done. */
      kind: "chats";
      title: string;
      rows: readonly Readonly<{
        task: string;
        state: "work" | "finish" | "asks" | "done";
        status: string;
        /** The status a row that finishes ends with. */
        finished?: string;
      }>[];
    }>
  | Readonly<{
      /** A longer thing he hands to a chat: the person's message, then the
       * chat at work until it is done. */
      kind: "handoff";
      ask: string;
      title: string;
      task: string;
      working: string;
      done: string;
    }>
  | Readonly<{
      /** He is on every page of the Environment's apps and knows which:
       * the page's mark (the pin of his window) in each. */
      kind: "place";
      apps: readonly string[];
    }>
  | Readonly<{
      /** He is on the person's phone too, at his own address. */
      kind: "phone";
      host: string;
    }>
  | Readonly<{
      /** His signs at his figure, with the words his figure says. */
      kind: "signs";
      signs: readonly Readonly<{
        sign: "waiting" | "answered" | "failed";
        mark: string;
        label: string;
      }>[];
    }>
  | Readonly<{
      kind: "where";
      /** The Environment's apps as its switch names them, and the phone
       * (Telegram), none for Buddy GEN4. */
      apps: readonly string[];
      phone: string | null;
    }>;

export type BeatView = Readonly<{
  beat: MeetBeat;
  /** Its place, from 0, and how the progress names it ("2 z 5"). */
  index: number;
  progress: string;
  /** One or two of his speech bubbles. */
  lines: readonly string[];
  drawing: BeatDrawing | null;
  /** His figure waves (the first beat). */
  waves: boolean;
}>;

/** His hello: "Ahoj, já jsem váš Buddy." A Buddy named Buddy is never
 * "Buddy, váš Buddy" (as SOUL.md's `who`, F64). */
export function helloLine(
  buddyName: string,
  address: "ty" | "vy" | null,
  copy: Copy,
): string {
  const own = buddyName.trim() || defaultBuddyName;
  return own.toLowerCase() === defaultBuddyName.toLowerCase()
    ? said(copy, "buddyHello", address)
    : fill(said(copy, "buddyHelloNamed", address), { name: own });
}

/** One beat of his introduction, in his address (vy before the person
 * chose). `apps` names the Environment's apps as its switch does, the ones
 * it has; `automate` is the switch's name of the app where his bots work;
 * `telegram` is false for Buddy GEN4, who has no Telegram of his own;
 * `buddyHost` is his own address on the web (`buddy.<slug>.lazurio.io`),
 * which brings his phone beat, null or absent where the page has none. */
export function beatView(
  index: number,
  input: Readonly<{
    buddyName: string;
    address: "ty" | "vy" | null;
    apps: readonly string[];
    automate: string;
    telegram?: boolean;
    buddyHost?: string | null;
  }>,
  copy: Copy,
): BeatView {
  // Buddy GEN4 is the one without a Telegram of his own.
  const host = input.buddyHost ?? null;
  const beats = beatsOf(input.telegram === false, host !== null);
  const at = Math.max(0, Math.min(beats.length - 1, Math.floor(index)));
  const beat = beats[at] as MeetBeat;
  const { address } = input;
  const base = {
    beat,
    index: at,
    progress: fill(copy.buddyBeatProgress, {
      n: String(at + 1),
      total: String(beats.length),
    }),
    waves: beat === "hello",
  };
  switch (beat) {
    case "hello":
      return {
        ...base,
        lines: [
          helloLine(input.buddyName, address, copy),
          said(copy, "buddyHere", address),
        ],
        drawing: null,
      };
    case "chats":
      return {
        ...base,
        lines: [said(copy, "buddyChats", address)],
        drawing: {
          kind: "chats",
          title: copy.buddyChatsTitle,
          rows: [
            {
              task: copy.buddyBotFlights,
              state: "finish",
              status: copy.buddyBotWorking,
              finished: copy.buddyBotDone,
            },
            {
              task: copy.buddyChatWeb,
              state: "asks",
              status: copy.buddyChatAsks,
            },
            {
              task: copy.buddyChatInvoices,
              state: "work",
              status: copy.buddyBotWorking,
            },
            {
              task: copy.buddyBotContract,
              state: "done",
              status: copy.buddyBotDone,
            },
          ],
        },
      };
    case "place":
      return {
        ...base,
        lines: [said(copy, "buddyPlace", address)],
        drawing: { kind: "place", apps: input.apps },
      };
    case "phone":
      return {
        ...base,
        lines: [said(copy, "buddyOnPhone", address)],
        drawing: { kind: "phone", host: host ?? "" },
      };
    case "signs":
      return {
        ...base,
        lines: [said(copy, "buddySigns", address)],
        drawing: {
          kind: "signs",
          signs: [
            { sign: "waiting", mark: "?", label: copy.buddySignWaiting },
            { sign: "answered", mark: "", label: copy.buddySignAnswered },
            { sign: "failed", mark: "!", label: copy.buddySignFailed },
          ],
        },
      };
    case "does":
      if (input.telegram === false)
        return {
          ...base,
          lines: [said(copy, "buddyDoes", address)],
          drawing: {
            kind: "handoff",
            ask: copy.buddyHandoffAsk,
            title: copy.buddyChatsTitle,
            task: copy.buddyBotContract,
            working: copy.buddyBotWorking,
            done: copy.buddyBotDone,
          },
        };
      return {
        ...base,
        lines: [said(copy, "buddyDoes", address)],
        drawing: {
          kind: "does",
          cards: [
            { icon: "globe", text: copy.buddyDoesTrip },
            { icon: "search", text: said(copy, "buddyDoesFind", address) },
            { icon: "mail", text: copy.buddyDoesMail },
            { icon: "file", text: copy.buddyDoesSum },
          ],
        },
      };
    case "bots":
      return {
        ...base,
        lines: [copy.buddyBots],
        drawing: {
          kind: "bots",
          title: input.automate,
          rows: [
            {
              task: copy.buddyBotFlights,
              status: copy.buddyBotWorking,
              done: false,
            },
            {
              task: copy.buddyBotContract,
              status: copy.buddyBotDone,
              done: true,
            },
          ],
        },
      };
    case "memory":
      return {
        ...base,
        lines: [said(copy, "buddyMemory", address)],
        drawing: {
          kind: "memory",
          title: copy.buddyMemoryTitle,
          items: [
            copy.buddyMemoryInvoices,
            copy.buddyMemoryShort,
            copy.buddyMemoryMornings,
            copy.buddyMemoryHoliday,
          ],
        },
      };
    case "where":
      return {
        ...base,
        lines: [
          said(copy, "buddyWhere", address),
          ...(input.telegram === false
            ? []
            : [said(copy, "buddyWhereTelegram", address)]),
        ],
        drawing: {
          kind: "where",
          apps: input.apps,
          phone: input.telegram === false ? null : copy.buddyPhone,
        },
      };
  }
}

/** The introduction's way on, where it stands (`at`: a beat, then his
 * questions at `meetQuestionsAt`): Zpět from the second beat on; Další
 * through the beats, then Pokračovat, which may go only once the draft is
 * ready (in Czech: ty or vy chosen); and whether the launcher of his
 * bubble rises over the dialog, while the beat that shows where he is
 * stands. */
export type IntroduceNav = Readonly<{
  back: boolean;
  /** `finish`: the last beat of a tour, which opens his window. */
  next: "beat" | "confirm" | "finish";
  ready: boolean;
  spotlight: boolean;
}>;

/** `gen4`: Buddy GEN4's beats, whose launcher rises while his signs show;
 * `tour`: his beats alone, for a person who already met him. */
export function introduceNav(
  at: number,
  draft: PersonaDraft,
  locale: "cs" | "en",
  how: Readonly<{ gen4?: boolean; tour?: boolean; phone?: boolean }> = {},
): IntroduceNav {
  const beats = beatsOf(how.gen4 === true, how.phone === true);
  const last = beats.length - 1;
  if (how.tour === true)
    return {
      back: at > 0,
      next: at >= last ? "finish" : "beat",
      ready: true,
      spotlight: at === beats.indexOf(how.gen4 === true ? "signs" : "where"),
    };
  const questions = at >= beats.length;
  return {
    back: at > 0,
    next: questions ? "confirm" : "beat",
    ready: questions ? draftReady(draft, locale) : true,
    spotlight: at === beats.indexOf(how.gen4 === true ? "signs" : "where"),
  };
}

/** His questions after the beats (the second screen's last part): every
 * line his, in the address the person chose, vy until then. English asks
 * no ty or vy and shows the one form. Ty or vy is asked last, as people
 * introduce themselves, and nothing is chosen until the person chooses. */
export type IntroduceScreen = Readonly<{
  askName: string;
  askYou: string;
  forms: string;
  /** Null in English. */
  askAddress: string | null;
  answers: Readonly<{ vy: string; ty: string }>;
  /** What the person chose; null before (English asks nothing). */
  chosen: "ty" | "vy" | null;
  /** How he writes the person's name: „Buddy za Alenu“ and „Výsledek pošli
   * Aleně“; in English „Buddy for Alena“ alone. */
  traces: readonly string[];
  /** The forms can be corrected (Czech). */
  fixable: boolean;
  ready: boolean;
}>;

export function introduceScreen(
  draft: PersonaDraft,
  locale: "cs" | "en",
  copy: Copy,
): IntroduceScreen {
  const address = draft.address;
  const nominative = draft.user.nominative.trim();
  return {
    askName: said(copy, "buddyAskName", address),
    askYou: said(copy, "buddyAskYou", address),
    forms: said(copy, "buddyForms", address),
    askAddress: locale === "cs" ? said(copy, "buddyAskAddress", address) : null,
    answers: { vy: copy.buddyAnswerVy, ty: copy.buddyAnswerTy },
    chosen: address,
    traces:
      locale === "cs"
        ? [
            fill(copy.buddyTraceFor, { name: draft.user.accusative.trim() }),
            fill(copy.buddyTraceSend, { name: draft.user.dative.trim() }),
          ]
        : [fill(copy.buddyTraceFor, { name: nominative })],
    fixable: locale === "cs",
    ready: draftReady(draft, locale),
  };
}

/** What a change of the persona answered, as the page says it. */
export type PersonaSaveResult =
  /** `unapplied`: the names are saved, but what derives from them was not
   * put in place (the apply failed; the Launchpad tries again). */
  | Readonly<{ kind: "saved"; pending: boolean; unapplied?: true }>
  | Readonly<{ kind: "invalid"; field: "buddy-name" | "user" }>
  | Readonly<{ kind: "changed" }>
  | Readonly<{ kind: "failed" }>;

/** The line under the names after a change, or under the dialog's form. */
export function saveLine(result: PersonaSaveResult, copy: Copy): string | null {
  switch (result.kind) {
    case "saved":
      if (result.unapplied === true) return copy.buddyNotApplied;
      return result.pending ? copy.buddyPending : copy.buddySaved;
    case "invalid":
      return result.field === "buddy-name"
        ? copy.buddySaveInvalidName
        : copy.buddySaveInvalidYou;
    case "changed":
      return copy.buddySaveChanged;
    case "failed":
      return copy.buddySaveFailed;
  }
}

// ---- Nastavení → Buddy --------------------------------------------------------

/** His state in a dot and a word: Pracuje, or Buddy teď neběží; nothing
 * claimed while it is not known. */
export function buddyStateView(
  reading: BuddyReading | null,
  copy: Copy,
): Readonly<{ tone: "ok" | "off" | "warn"; word: string }> {
  if (reading === null) return { tone: "off", word: copy.startChecking };
  if (reading.state === "works") return { tone: "ok", word: copy.buddyWorks };
  return reading.reason === "not-running"
    ? { tone: "warn", word: copy.buddyStateNotRunning }
    : { tone: "off", word: copy.buddyStateUnknown };
}

/** His name as the page shows it. */
export const buddyNameOf = (reading: BuddyReading | null): string =>
  reading?.persona?.buddyName ?? defaultBuddyName;
