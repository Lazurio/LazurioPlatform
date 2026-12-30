import type { Store } from "./account";
import {
  acceptBuddyFrameMessage,
  type BuddyContext,
  type BuddyContextFacts,
  type BuddyFrameWindow,
  type BuddyGuideStep,
  type BuddyLayout,
  buddyAvatarSource,
  buddyContext,
  buddyContextLimits,
  buddyFrameAttributes,
  buddyFrameSource,
  buddyMessage,
  createBuddyContextSender,
  createBuddyLayoutSender,
  createBuddyShownSender,
} from "./buddy-protocol";
import {
  currentEnvironment,
  environmentIdOf,
  type Shell,
  type ShellBuddySignal,
  type ShellBuddySignalState,
  type ShellEnvironmentKind,
} from "./contract";
import type { GuideEvent } from "./guide";
import { createGuideReceiver } from "./guide-protocol";
import { keepTogether, shellMessages } from "./messages";
import { buddyMeetHref } from "./view";

// Buddy's bubble on a page of Lazurio, as the host's shell runs it (decision
// F60; root decision 0210 point 8, plan DEV-6676 P3): what `<lazurio-buddy>`
// draws and when, over seams, so its rules are tested without a DOM
// (buddy-element.ts draws it, elements.ts wires it to the page).
//
// - Only while the page's merged shell document names Buddy's origin
//   (`buddy.origin`, merge.ts): a launcher at the bottom right with his
//   picture, in its colours while Buddy is available here. Available means his
//   picture, which his T3 Code serves behind his Environment's gateway,
//   loaded here: his T3 Code answers, this browser has a session at his
//   Osobní Prostředí and its network reaches it (F60's addendum of
//   2026-12-09). Until that is known nothing is drawn. Without his origin
//   nothing at all either, and the guide stays as it was.
// - Where he does not reach the page the launcher is greyed and his window
//   holds an explanation instead of the frame (F60's addendum of
//   2026-12-30, `outOfReach`): `network`, where the document says he is in
//   another network, at once and with no check nor frame ever; `silent`,
//   where a check failed or his frame opened and did not say `ready` within
//   `buddyReadyMs`. A click there checks again first; a late `ready` brings
//   his window back.
// - The first click on the launcher makes the frame (buddy-protocol.ts,
//   `buddyFrameAttributes`), never earlier: nothing of Buddy's conversation
//   loads on a page where the person never opens him. The frame stays while
//   the origin stays, so closing and opening again keeps the conversation as
//   it was; another origin is another frame.
// - The window shows as the panel above the launcher (about 400 × 600) or
//   full screen (a modal that covers the whole window), in the size
//   the person last chose in this tab (`buddyLayoutKey`, `sessionStorage`).
//   The launcher opens and closes it; Escape on the host's page returns from
//   full screen to the panel and closes the panel.
// - The frame draws its window's controls and asks the host for a size
//   (`lazurio.buddy.layout`): it resizes or closes a window the person
//   opened, and never opens one itself.
// - It hears the page's context after `ready` and after every change, never
//   the same twice: the guide's last step on this page, counted from 1, is
//   part of it until the page's path changes.
// - It may ask for an explanation of the guide (`lazurio.guide.play`, F56):
//   only while its window shows (a hidden frame plays nothing), with the
//   principles known on every page, and the answers `started`, `done`,
//   `closed` and `busy` go back to it. While the explanation plays the window
//   steps aside, and it returns when the explanation ends.
// - Buddy presents every explanation himself (F56's addendum (7) of
//   2026-10-25): while the guide's figure is out of the launcher, from its
//   leap until it is back, the launcher waits empty, as in the prototype.
// - Before the person met him (F60's addendum of 2026-10-26; the prototype
//   of prototypes-lazurio #92): on a page of his own Osobní Prostředí whose
//   Launchpad says his step needs the meeting (`setup.buddyNext`), the
//   launcher shows "1" and his window holds his hello and the one thing he
//   needs, with one action that opens his dialog
//   in Začínáme there. No frame is made then, so nothing of his chat loads
//   before the meeting, and no window of his answers before he can.
// - The Launchpad, which hosts the meeting's dialog, opens his window at its
//   end (`open`) and lifts the launcher over its dialog while the dialog
//   shows his signs (`spotlight`). The frame still never opens it.

/** The size of the window this tab remembers, in `sessionStorage`. */
export const buddyLayoutKey = "lazurio.buddy.layout";

/** How long an opened frame may take to say `ready` before the page counts
 * Buddy as silent: a browser never tells that a frame was refused. */
export const buddyReadyMs = 8_000;

/** Why Buddy does not reach the page. */
export type BuddyOutOfReach = "network" | "silent";

/** The window's open sizes. */
export type BuddyWindowSize = Exclude<BuddyLayout, "closed">;

/** The frame as the view makes it, once per origin. */
export type BuddyFrameModel = Readonly<{
  src: string;
  title: string;
  sandbox: string;
  referrerpolicy: string;
  allow: string;
}>;

/** Buddy's step before the person met him, as the page knows it (F60's
 * addendum of 2026-10-26): what it needs next, Začínáme of his Launchpad
 * with his dialog to open, and the page's language. */
export type BuddyMeeting = Readonly<{
  step: "introduce";
  href: string;
  lang: "cs" | "en";
}>;

/** Buddy's step before the meeting on a page of his own Osobní Prostředí:
 * Buddy's origin is of the current Environment's base host (only a personal
 * Environment's id has one label, as his origin's does), and its Launchpad
 * says what his step needs next (`setup.buddyNext`, with `buddy` missing).
 * Začínáme is on the Apps address the document names for that Environment,
 * an https one, never one composed from another origin. Null anywhere else:
 * on another Environment's page its Launchpad does not know him, so his
 * bubble is as before. */
export function buddyMeeting(
  shell: Shell | null,
  origin: string | null,
  lang: string | null,
): BuddyMeeting | null {
  if (shell === null || origin === null) return null;
  const step = shell.setup?.buddyNext;
  if (step === undefined || shell.setup?.buddy !== "missing") return null;
  const current = currentEnvironment(shell);
  if (
    current === null ||
    environmentIdOf(origin) !== current.id ||
    !current.apps.apps.startsWith("https:")
  )
    return null;
  return Object.freeze({
    step,
    href: buddyMeetHref(current.apps.apps),
    lang: lang === "cs" || lang === "en" ? lang : shell.locale,
  });
}

/** His window before the meeting: his hello, the one thing he needs, its
 * action leading to `href`, and the window's close button, in the page's
 * language. */
export type BuddyMeetingModel = Readonly<{
  step: BuddyMeeting["step"];
  hello: string;
  line: string;
  action: string;
  href: string;
  close: string;
}>;

/** His window where he does not reach the page, in the page's language:
 * `retry` is null where trying again cannot help, `busy` while it tries. */
export type BuddyOutOfReachModel = Readonly<{
  title: string;
  text: string;
  more: string;
  detail: string;
  retry: string | null;
  busy: boolean;
  close: string;
}>;

/** What the view draws. */
export type BuddyBubbleModel = Readonly<{
  origin: string;
  /** Whether the bubble is on the page: it is known whether Buddy reaches
   * it, or his step before the meeting shows. While false the view keeps it
   * hidden and only loads his picture, which tells. */
  shown: boolean;
  /** Buddy's picture, its name for assistive technology, whether the
   * window shows, whether Buddy is out presenting the guide, the launcher
   * waiting empty, the "1" before the meeting (none while the window shows
   * or he is out), and whether the Launchpad lifts it over its dialog. */
  launcher: Readonly<{
    avatar: string;
    label: string;
    expanded: boolean;
    away: boolean;
    /** Why he is greyed; null while he is available or before the
     * meeting. */
    outOfReach: BuddyOutOfReach | null;
    badge: string | null;
    /** The sign by Buddy GEN4's avatar while the launcher shows it (not
     * while his window shows or he is out, never before the meeting);
     * null for none, `quiet` included. */
    sign: Exclude<ShellBuddySignalState, "quiet"> | null;
    spot: boolean;
  }>;
  /** The frame, from the first open on; null before. */
  frame: BuddyFrameModel | null;
  /** Before the meeting the window shows this instead of the frame. */
  meeting: BuddyMeetingModel | null;
  /** Where he does not reach the page the window shows this instead of the
   * frame, always as the panel. */
  outOfReach: BuddyOutOfReachModel | null;
  layout: BuddyLayout;
}>;

export type BuddyBubbleSeams = Readonly<{
  /** Buddy's origin in the page's merged document; null where there is
   * none. */
  origin: () => string | null;
  /** Whether the document says Buddy is in another network than the page's
   * Environment (`buddy.otherNetwork`). Absent, never. */
  otherNetwork?: () => boolean;
  /** What the context is built from, but the guide's step; null on a page
   * without a person's document. */
  facts: () => Omit<BuddyContextFacts, "guide"> | null;
  /** Buddy's step before the meeting (`buddyMeeting`); null otherwise. */
  meeting: () => BuddyMeeting | null;
  /** The sign by his avatar as the page follows it; null wherever none is
   * followed. */
  signal?: () => ShellBuddySignal | null;
  /** The window of the frame the view made; null before. */
  frameWindow: () => BuddyFrameWindow | null;
  /** This tab's memory (`sessionStorage`), or null. */
  session: Store | null;
  /** Asks the view to check now whether the page reaches Buddy's origin;
   * its answer comes back through `reachability` with the same `probe`
   * (root decision 0210, addendum of 2026-11-25). Absent: never asked, the
   * window opens. */
  probe?: (probe: number) => void;
  /** Runs `run` after `ms`, unless the returned cancel comes first. Absent,
   * his frame is waited for without an end. */
  later?: (run: () => void, ms: number) => () => void;
  /** Draws the bubble; null draws nothing. */
  draw: (model: BuddyBubbleModel | null) => void;
  /** Moves the focus to the launcher or into the frame. */
  focus: (target: "launcher" | "frame") => void;
  /** Whether the host hides the whole element (the standard `hidden`), his
   * window with it. Absent, never. */
  hidden?: () => boolean;
  /** His window came into view (true) or left it (false), told once per
   * change, after it is drawn and the focus moved. */
  opened?: (open: boolean) => void;
  /** Whether the person looks at this page now: the tab shows and it, or
   * Buddy's frame in it, has the focus. Absent, always. */
  viewing?: () => boolean;
  /** The page's guide (guide.ts). */
  guide: Readonly<{
    known: () => readonly string[];
    playing: () => string | null;
    tour: () => boolean;
    kind: () => ShellEnvironmentKind | null;
    /** Plays an explanation without a "?"; whether it played. */
    play: (explainer: string) => boolean;
  }>;
}>;

/** Buddy's name on the launcher and the frame, and on the guide's card
 * where he presents it: a name, the same in every language. */
export const buddyName = "Buddy";

// What the launcher's badge shows for each sign: a question mark while he
// waits for the person, an exclamation mark when something failed, a dot
// for an answer, and an empty, struck badge while the sign cannot be read.
const signBadge: Readonly<
  Record<Exclude<ShellBuddySignalState, "quiet">, string>
> = Object.freeze({ waiting: "?", failed: "!", answered: "", unavailable: "" });

const signLabel = (
  sign: Exclude<ShellBuddySignalState, "quiet">,
  copy: ReturnType<typeof shellMessages>,
): string =>
  ({
    waiting: copy.buddyWaiting,
    failed: copy.buddyFailed,
    answered: copy.buddyAnswered,
    unavailable: copy.buddyUnavailable,
  })[sign];

export function createBuddyBubble(seams: BuddyBubbleSeams) {
  let origin: string | null = null;
  // Whether the document says he is in another network.
  let otherNetwork = false;
  let frame: BuddyFrameModel | null = null;
  // Whether the frame said `ready`, whether it is overdue, and the wait.
  let ready = false;
  let overdue = false;
  let stopWaiting: (() => void) | null = null;
  let layout: BuddyLayout = "closed";
  // Whether the guide's figure is out of the launcher; it stays out across
  // another origin, as the figure does.
  let away = false;
  // Buddy's step before the meeting, as the page last said it, and whether
  // the Launchpad lifts the launcher over its dialog.
  let meeting: BuddyMeeting | null = null;
  let spot = false;
  // Whether this page reaches Buddy's origin, as his picture's load told
  // the view: null while it is not known, false where it failed or took too
  // long (root decision 0210, addendum of 2026-11-25). Never the frame's.
  let reachable: boolean | null = null;
  // The probe an open waits for (0: none). Every open asks afresh (review
  // of #1253), so a tailnet turned on or lost is noticed there; only the
  // answer to that very probe opens the window, never an earlier probe's,
  // another origin's or the picture's own load.
  let probes = 0;
  let waiting = 0;
  // The probe a return to the page asked for while Buddy was not available
  // (0: none): its answer shows or keeps hiding the bubble, and opens
  // nothing.
  let checking = 0;
  // Why he does not reach the page; never before the meeting, whose step
  // needs no T3 Code of his (F60's addendum of 2026-12-30).
  const outOfReach = (): BuddyOutOfReach | null =>
    meeting !== null
      ? null
      : otherNetwork
        ? "network"
        : reachable === false || overdue
          ? "silent"
          : null;
  // His step before the meeting shows, or his frame may.
  const available = () =>
    meeting !== null || (reachable === true && outOfReach() === null);
  // The bubble is on the page, in colours or greyed.
  const onPage = () => available() || outOfReach() !== null;
  // The window shows his frame, not the hello nor the explanation.
  const frameShown = () =>
    layout !== "closed" && meeting === null && outOfReach() === null;
  // The explanation the frame asked for while it plays, and the size its
  // window returns to.
  let asked: Readonly<{ explainer: string; restore: BuddyLayout }> | null =
    null;
  // The guide's last step, on the page's path it showed on.
  let step: Readonly<{ path: string; guide: BuddyGuideStep }> | null = null;
  let sender: ReturnType<typeof createBuddyContextSender> | null = null;
  // Tells the frame whether his window shows it (F60's addendum of
  // 2026-11-20), so that a closed window reads none of his answers as seen.
  let shownSender: ReturnType<typeof createBuddyShownSender> | null = null;
  let layoutSender: ReturnType<typeof createBuddyLayoutSender> | null = null;
  let receiver: ReturnType<typeof createGuideReceiver> | null = null;

  // Whether his window is in view, the panel or full screen, and what the
  // page last heard about it (F60's addendum of 2026-12-27).
  const inView = () => layout !== "closed" && !(seams.hidden?.() ?? false);
  let toldOpen = false;
  const tellOpen = (): void => {
    const open = inView();
    if (open === toldOpen) return;
    toldOpen = open;
    seams.opened?.(open);
  };

  const remembered = (): BuddyWindowSize => {
    try {
      return seams.session?.getItem(buddyLayoutKey) === "fullscreen"
        ? "fullscreen"
        : "panel";
    } catch {
      return "panel";
    }
  };
  const remember = (size: BuddyWindowSize): void => {
    try {
      seams.session?.setItem(buddyLayoutKey, size);
    } catch {}
  };

  function model(): BuddyBubbleModel | null {
    if (origin === null) return null;
    const copy = meeting === null ? null : shellMessages(meeting.lang);
    const shown = layout === "closed" && !away;
    const out = outOfReach();
    const signal =
      meeting === null && out === null ? (seams.signal?.() ?? null) : null;
    const sign =
      shown && signal !== null && signal.state !== "quiet"
        ? signal.state
        : null;
    const badge =
      copy !== null && shown ? "1" : sign === null ? null : signBadge[sign];
    return Object.freeze({
      origin,
      shown: onPage(),
      launcher: Object.freeze({
        avatar: buddyAvatarSource(origin) ?? "",
        label:
          badge !== null && copy !== null
            ? copy.buddyNew
            : out !== null
              ? shellMessages(pageLang())[
                  out === "network" ? "buddyAwayLabel" : "buddySilentLabel"
                ]
              : sign === null
                ? buddyName
                : signLabel(sign, shellMessages(pageLang())),
        expanded: layout !== "closed",
        away,
        outOfReach: out,
        badge,
        sign,
        spot,
      }),
      frame,
      meeting:
        meeting === null || copy === null
          ? null
          : Object.freeze({
              step: meeting.step,
              hello: keepTogether(copy.buddyHello),
              line: keepTogether(copy.buddyNeedsMeeting),
              action: copy.buddyMeet,
              href: meeting.href,
              close: copy.buddyClose,
            }),
      outOfReach: out === null ? null : explained(out),
      layout,
    });
  }

  function explained(out: BuddyOutOfReach): BuddyOutOfReachModel {
    const copy = shellMessages(pageLang());
    const network = out === "network";
    const busy = waiting !== 0;
    return Object.freeze({
      title: network ? copy.buddyAwayTitle : copy.buddySilentTitle,
      text: keepTogether(network ? copy.buddyAwayText : copy.buddySilentText),
      more: copy.buddyMore,
      detail: keepTogether(network ? copy.buddyAwayMore : copy.buddySilentMore),
      retry: network ? null : busy ? copy.buddyRetrying : copy.buddyRetry,
      busy,
      close: copy.buddyClose,
    });
  }

  /** The frame goes, and the wait for its `ready` with it. */
  function dropFrame(): void {
    stopWaiting?.();
    stopWaiting = null;
    frame = null;
    ready = false;
    overdue = false;
  }

  /** The page's step before the meeting. A window open when the meeting
   * comes or goes closes: the hello never turns into the frame by itself,
   * nor the frame into the hello. */
  function readMeeting(): void {
    const was = meeting;
    meeting = origin === null ? null : seams.meeting();
    if ((was === null) !== (meeting === null) && layout !== "closed")
      layout = "closed";
  }

  /** An open the person or the page asked for: before the meeting his hello
   * and in another network the explanation at once; otherwise once a fresh
   * probe says whether the page reaches Buddy (`reachability`). */
  function requestOpen(): void {
    if (meeting === null && !otherNetwork && seams.probe !== undefined) {
      probes += 1;
      waiting = probes;
      // An explanation that shows says it is trying again.
      if (layout !== "closed") draw();
      seams.probe(waiting);
      return;
    }
    openWindow();
  }

  /** Opens the window: before the meeting his hello and out of his reach
   * the explanation, in the panel and without a frame; otherwise the frame,
   * made the first time, in the remembered size; while nothing is known,
   * nothing. */
  function openWindow(): void {
    if (meeting !== null || outOfReach() !== null) {
      show("panel", "frame");
      return;
    }
    if (!available()) {
      show("closed", null);
      return;
    }
    if (frame === null) {
      frame = Object.freeze({
        src: buddyFrameSource(origin) ?? "",
        title: buddyName,
        ...buddyFrameAttributes,
      });
      stopWaiting = seams.later?.(frameOverdue, buddyReadyMs) ?? null;
    }
    show(remembered(), "frame");
  }

  /** The frame did not say `ready` in time: an open window explains, as the
   * panel; a closed one stays closed. The view keeps the focus in it. */
  function frameOverdue(): void {
    stopWaiting = null;
    if (ready || frame === null) return;
    overdue = true;
    if (layout !== "closed" && meeting === null) layout = "panel";
    draw();
    tellOpen();
  }
  const draw = () => {
    seams.draw(model());
    shownSender?.changed();
    layoutSender?.changed();
  };
  // The page's language for the sign's words: the element's, else the
  // person's profile.
  const pageLang = (): "cs" | "en" => {
    const facts = seams.facts();
    const lang = facts?.lang;
    return lang === "cs" || lang === "en"
      ? lang
      : (facts?.shell?.locale ?? facts?.locale ?? "en");
  };

  /** The context now: the guide's step only on the path it showed on. */
  function context(): BuddyContext | null {
    const facts = seams.facts();
    if (facts === null) return null;
    if (step !== null && step.path !== facts.path) step = null;
    return buddyContext({ ...facts, guide: step?.guide ?? null });
  }

  function show(next: BuddyLayout, focus: "launcher" | "frame" | null): void {
    // Closed while an explanation tries again: the answer opens nothing.
    if (next === "closed" && layout !== "closed") waiting = 0;
    layout = next;
    draw();
    if (focus !== null) seams.focus(focus);
    tellOpen();
  }

  /** An explanation the frame asked for: the window steps aside while it
   * plays (`guided` brings it back). */
  function playAsked(explainer: string): void {
    const restore = layout;
    asked = Object.freeze({ explainer, restore });
    if (layout !== "closed") show("closed", null);
    if (seams.guide.play(explainer)) return;
    asked = null;
    if (restore !== "closed") show(restore, "frame");
  }

  function reset(next: string | null): void {
    origin = next;
    reachable = null;
    waiting = 0;
    checking = 0;
    dropFrame();
    layout = "closed";
    asked = null;
    step = null;
    sender =
      next === null
        ? null
        : createBuddyContextSender({
            origin: next,
            frame: seams.frameWindow,
            context,
            before: () => {
              shownSender?.beforeContext();
              layoutSender?.beforeContext();
            },
          });
    shownSender =
      next === null
        ? null
        : createBuddyShownSender({
            origin: next,
            frame: seams.frameWindow,
            // The window shows the frame only after the meeting: before it
            // the window holds his hello and the frame stays hidden.
            // And only while the person looks at it: a window behind
            // another one or in a hidden tab shows nothing (#1151).
            shown: () => frameShown() && (seams.viewing?.() ?? true),
          });
    layoutSender =
      next === null
        ? null
        : createBuddyLayoutSender({
            origin: next,
            frame: seams.frameWindow,
            layout: () => layout,
          });
    receiver =
      next === null
        ? null
        : createGuideReceiver({
            origin: next,
            frame: seams.frameWindow,
            // Only a frame the person sees asks.
            known: () => (frameShown() ? seams.guide.known() : []),
            playing: seams.guide.playing,
            tour: seams.guide.tour,
            kind: seams.guide.kind,
            play: playAsked,
          });
  }

  return Object.freeze({
    /** The page's state changed: Buddy's origin may come, go or change, and
     * the context with it. */
    update(): void {
      const next = seams.origin();
      const other = next !== null && (seams.otherNetwork?.() ?? false);
      // Whether he is in another network starts it anew as his origin does:
      // the view asks (or stops asking) his picture for it.
      if (next !== origin || other !== otherNetwork) {
        otherNetwork = other;
        reset(next);
      }
      readMeeting();
      draw();
      sender?.changed();
      tellOpen();
    },
    /** The launcher's click: opens the window in the remembered size, the
     * frame made the first time, or closes it. */
    toggle(): void {
      if (origin === null || !onPage()) return;
      // The person decides now: an explanation the frame asked for still
      // answers it, but the window no longer returns by itself.
      if (asked !== null)
        asked = Object.freeze({ ...asked, restore: "closed" });
      if (layout !== "closed") {
        show("closed", "launcher");
        return;
      }
      requestOpen();
    },
    /** The Launchpad's end of the meeting (F60's addendum of 2026-10-26):
     * his window opens as the launcher's click opens it, unless it shows
     * already; the frame still never opens it itself. Whether it shows. */
    open(): boolean {
      if (origin === null) return false;
      // The same gate as the launcher's click (review of #1253).
      if (layout === "closed" && waiting === 0) requestOpen();
      return true;
    },
    /** The explanation's "try again": a fresh check, whose yes opens his
     * frame in the same window. */
    retry(): void {
      if (layout === "closed" || outOfReach() !== "silent") return;
      if (waiting === 0) requestOpen();
    },
    /** The page closes his window (F60's addendum of 2026-12-27): as the
     * launcher's click closes it, but the focus is the page's to move. */
    close(): void {
      if (layout === "closed") return;
      if (asked !== null)
        asked = Object.freeze({ ...asked, restore: "closed" });
      show("closed", null);
    },
    /** Whether his window is in view: it shows and the host does not hide
     * the element. */
    inView,
    /** Whether his window shows (the panel or full screen), and not an
     * explanation of why he does not reach the page. */
    windowShown: (): boolean => layout !== "closed" && outOfReach() === null,
    /** The person looked at this page or away (focus, blur, the tab shown
     * or hidden): the frame hears whether it shows. */
    viewingChanged(): void {
      shownSender?.changed();
    },
    /** The Launchpad lifts the launcher over its own dialog while the
     * dialog shows where Buddy is (true), and lets it back (false). */
    spotlight(on: boolean): void {
      if (on === spot) return;
      spot = on;
      draw();
    },
    /** Escape on the host's page: from full screen to the panel (the
     * person's choice for this tab), from the panel closed. Whether it was
     * the bubble's. */
    escape(): boolean {
      if (layout === "fullscreen") {
        remember("panel");
        show("panel", "frame");
        return true;
      }
      if (layout === "panel") {
        show("closed", "launcher");
        return true;
      }
      return false;
    },
    /** A message to the page's window: the frame's request for an
     * explanation, its `ready` or its request for a size; anything else is
     * dropped. */
    receive(
      event: Readonly<{ data: unknown; origin: string; source: unknown }>,
    ): void {
      if (origin === null || frame === null) return;
      // Before the meeting the window is his hello, not the frame: the
      // frame asks for nothing then, but one loaded anew behind the hello
      // still hears its `ready` answered, that it is hidden among it.
      if (meeting === null && receiver?.receive(event) != null) return;
      const window = seams.frameWindow();
      const message = acceptBuddyFrameMessage(
        {
          data: event.data,
          origin: event.origin,
          fromBuddyFrame: window !== null && event.source === window,
        },
        origin,
      );
      if (message === null) return;
      if (message.type === buddyMessage.ready) {
        ready = true;
        stopWaiting?.();
        stopWaiting = null;
        if (overdue) {
          // Late, but he answers: an explanation that shows gives way to him.
          overdue = false;
          if (layout !== "closed" && meeting === null && available())
            layout = remembered();
          draw();
          tellOpen();
        }
        // `shown` and `layout` before the context: a frame takes a context
        // without `shown` for an older host's and would count a visit.
        shownSender?.ready();
        layoutSender?.ready();
        sender?.ready();
        shownSender?.answered();
        layoutSender?.answered();
        return;
      }
      if (meeting !== null || outOfReach() !== null) return;
      // A window the person opened is resized or closed; none is opened.
      if (layout === "closed" || message.mode === layout) return;
      if (message.mode === "closed") {
        show("closed", "launcher");
        return;
      }
      remember(message.mode);
      show(message.mode, "frame");
    },
    /** Something the context says may have changed (the page's path, the
     * column head, the colour scheme). */
    changed(): void {
      readMeeting();
      draw();
      sender?.changed();
      tellOpen();
    },
    /** The guide shows a step (`stop` from 0) of an explanation. */
    guideShown(explainer: string, stop: number): void {
      const path = seams.facts()?.path;
      if (path === undefined) return;
      step = Object.freeze({
        path,
        guide: Object.freeze({
          explainer,
          step: Math.min(Math.max(1, stop + 1), buddyContextLimits.steps),
        }),
      });
      sender?.changed();
    },
    /** The guide started, was done or closed an explanation: the frame hears
     * it about the one it asked for, and its window returns as it ends. */
    guided(event: GuideEvent): void {
      const was = asked;
      if (was === null || event.explainer !== was.explainer) return;
      receiver?.reply(event.type, event.explainer);
      if (event.type === "started") return;
      asked = null;
      // Never back into a window Buddy is no longer available in (review
      // of #1552): he stays greyed, and his window closed.
      if (layout === "closed" && was.restore !== "closed" && available())
        show(was.restore, "frame");
    },
    /** The guide's figure, Buddy presenting an explanation, left the
     * launcher (true) or is back in it (false): the launcher waits empty
     * meanwhile. The window and the frame are as they were. */
    guideOut(out: boolean): void {
      if (out === away) return;
      away = out;
      draw();
    },
    /** Whether this page reaches Buddy's origin, as the view learned it
     * from his picture. Where it does not, his window closes and the
     * launcher is greyed until it does (F60's addendum of 2026-12-30). */
    reachability(ok: boolean, probe?: number): void {
      if (origin === null || otherNetwork) return;
      // An open waits for its own probe: any other answer (an earlier
      // probe's, another origin's, the picture's load) changes nothing then.
      if (waiting !== 0) {
        if (probe !== waiting) return;
        waiting = 0;
        checking = 0;
        reachable = ok;
        // A frame that never answered is made anew, not shown again.
        if (ok && overdue) {
          dropFrame();
          draw();
        }
        openWindow();
        return;
      }
      if (probe !== undefined) {
        if (probe !== checking) return;
        checking = 0;
      }
      if (reachable === ok) return;
      reachable = ok;
      // The explanation shows, so the person asked for him: here he is.
      if (ok && layout !== "closed" && available()) {
        openWindow();
        return;
      }
      if (!available()) {
        if (layout !== "closed") layout = "closed";
        // An explanation under way no longer brings his window back.
        if (asked !== null)
          asked = Object.freeze({ ...asked, restore: "closed" });
      }
      draw();
      tellOpen();
    },
    /** The person came back to this page (its tab shows or it has the focus
     * again), perhaps from Buddy's own page where they signed in: while
     * Buddy is not available here, it asks afresh, and a yes brings his
     * colours back without a reload, and his frame only in place of an
     * explanation that shows. */
    returned(): void {
      if (origin === null || meeting !== null || reachable !== false) return;
      if (waiting !== 0 || checking !== 0 || seams.probe === undefined) return;
      probes += 1;
      checking = probes;
      seams.probe(checking);
    },
    /** What is drawn now. */
    model,
  });
}

export type BuddyBubble = ReturnType<typeof createBuddyBubble>;
