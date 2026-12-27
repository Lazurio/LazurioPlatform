import {
  type TourBox,
  tourPlacement,
  tourWidth,
} from "../shell/guide-placement";
import { chatLink } from "./chat-link";
import {
  finishedTourProgress,
  firstProgress,
  freshTourProgress,
  parseTourProgress,
  putsOffBuddy,
  type TourDraw,
  type TourFacts,
  type TourProgress,
  type TourTarget,
  tourAdvance,
  tourAnchor,
  tourArea,
  tourDraw,
  tourStep,
  tourStop,
  tourStorageKey,
} from "./first-run";
import type { MessageKey } from "./messages";
import type { PageRoute } from "./routes";

type Copy = Readonly<Record<MessageKey, string>>;

// The first-run tour over the real interface (root decisions 0188 and 0201;
// the wireframe's Tour.tsx, prototypes-lazurio 1eefc3d): a ring around a real
// element and a bubble beside it. The layer lets every click through, so the
// person does each step on the page and learns where it lives; the bubble
// explains in a few words and, where a step needs no click, moves on. While
// a basic is missing it points at the next one on Začínáme; then the
// introduction runs. It steps aside while a dialog (a sign-in) is open.
// Beside the open right panel it stays, in the room the panel leaves; where
// the panel covers its element it stands over the panel, says the guide goes
// on under it and offers the way back (#1519).
// "Dokončím později" puts it away for this view only: until the basics
// exist it is back on the next page load, and Začínáme starts the
// introduction again. On a stop that leads to Buddy's step it also puts his
// step off, behind the other basics (Matěj 2026-11-29). This browser keeps only where the introduction
// points, per Environment (first-run.ts). The rules are pure in
// first-run.ts, where the bubble stands in the shell's guide-placement.ts
// (Lazurio/LazurioPlatform#461), which the shell's guide follows too; this
// module only draws them. Never two tours at once (decision F56): it tells
// the shell's guide whether it wants attention, and a "?" asked meanwhile
// nudges its bubble instead of opening a second one; it waits while the
// guide explains a page.

export function createTour(
  options: Readonly<{
    copy: () => Copy;
    /** What the rules read, or null while the profile is not loaded. */
    facts: () => TourFacts | null;
    /** The Environment's id, the key of its progress; null until known. */
    environment: () => string | null;
    route: () => PageRoute;
    /** Whether Chat and Automate run on this Environment. */
    apps: () => Readonly<{ chat: boolean; automate: boolean }>;
    /** The shell's column head, whose gear and tabs the tour rings. */
    columnHead: () => HTMLElement | null;
    /** Recovery mode: no tour. */
    off: () => boolean;
    /** The right panel's left edge in the window while it is open, null
     * while it is closed: the tour stands left of it (#1519). */
    panelEdge?: () => number | null;
    /** Closes the right panel: "Zpět na stránku" where it covers the
     * tour's element. */
    closePanel?: () => void;
    /** The person moved the introduction on (Další, Hotovo): what waits for
     * its end (Buddy GEN4's introduction) looks again. */
    advanced?: () => void;
    /** "Dokončím později" on a stop that leads to Buddy's step: his step
     * waits behind the other basics from now on (`putsOffBuddy`). */
    putOffBuddy?: () => void;
    /** The shell's guide (decision F56): told whether the tour wants
     * attention, asked whether it is out, heard when it ends, and when a
     * "?" asked while the tour comes first. */
    attention?: Readonly<{
      tour(wants: boolean): void;
      playing(): string | null;
      listen(listener: () => void): () => void;
      asked(listener: () => void): () => void;
    }>;
  }>,
) {
  const layer = document.createElement("div");
  layer.className = "tour";
  layer.hidden = true;
  const ring = document.createElement("div");
  ring.className = "tour-ring";
  const bubble = document.createElement("div");
  bubble.className = "tour-bubble";
  bubble.setAttribute("role", "dialog");
  bubble.setAttribute("aria-live", "polite");
  const title = document.createElement("h2");
  title.className = "tour-title";
  const text = document.createElement("p");
  text.className = "tour-text";
  const actions = document.createElement("div");
  actions.className = "tour-actions";
  bubble.append(title, text, actions);
  layer.append(ring, bubble);
  document.body.append(layer);

  // The progress of the Environment shown, read once per Environment.
  let progress: { environment: string; value: TourProgress | null } | null =
    null;
  // "Dokončím později": put away for this view (this page load) only.
  let later = false;
  let drawnFor: string | null = null;
  let target: TourTarget | null = null;
  // How the stop is drawn now (`tourDraw`), null while nothing is.
  let mode: TourDraw | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  function read(environment: string, facts: TourFacts): TourProgress | null {
    if (progress?.environment === environment && progress.value !== null)
      return progress.value;
    let stored: TourProgress | null = null;
    try {
      stored = parseTourProgress(
        localStorage.getItem(tourStorageKey(environment)),
      );
    } catch {}
    const value = stored ?? firstProgress(facts);
    if (stored === null && value !== null) write(environment, value);
    progress = { environment, value };
    return value;
  }
  function write(environment: string, value: TourProgress) {
    progress = { environment, value };
    try {
      localStorage.setItem(
        tourStorageKey(environment),
        JSON.stringify({ intro: value.intro }),
      );
    } catch {}
  }

  const settingsOf = (route: PageRoute) =>
    route.view === "settings" ? route.section : null;

  function element(name: TourTarget): Element | null {
    const head = options.columnHead()?.shadowRoot ?? null;
    const query = (selector: string, root: ParentNode | null = document) =>
      root?.querySelector(selector) ?? null;
    switch (name) {
      case "gear":
      case "tab-apps":
      case "tab-chat":
      case "tab-automate":
        return query(`[data-tour="${name}"]`, head);
      case "settings-start":
        return query('#settings-nav a[data-section="start"]');
      case "start-buddy":
      case "start-ai":
      case "start-github":
      case "prepare":
        return query(`#section-start [data-tour="${name}"]`);
    }
  }

  // The window's visible area: without a scrollbar, which a classic one
  // (Windows, a Mac with a mouse) takes from the page and would cover the
  // bubble at the window's edge.
  // With the right panel open, only the part left of it (#1519); the whole
  // window where the panel covers the element and the bubble stands over it.
  const panelEdge = () => options.panelEdge?.() ?? null;
  const whole = () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  });
  const visible = () => tourArea(whole(), panelEdge());

  // Where the page's own head ends above the element: the sticky head of
  // the page (`.topbar`, "Nastavení / Začínáme") stays on top while the page
  // scrolls under it, so whatever slides under it is out of sight there.
  function headBottom(found: Element, box: DOMRect): number {
    let bottom = 0;
    for (const head of document.querySelectorAll<HTMLElement>(".topbar")) {
      if (head.contains(found)) continue;
      const at = head.getBoundingClientRect();
      if (at.height === 0 || at.right <= box.left || at.left >= box.right)
        continue;
      bottom = Math.max(bottom, at.bottom);
    }
    return bottom;
  }

  // Where the ringed element is now, only its part that shows: below the
  // page's head (2026-12-02: a card scrolled under "Nastavení / Začínáme"
  // kept its ring and the bubble over the head). Null when none of it is
  // on screen.
  function rect(name: TourTarget): TourBox | null {
    const found = element(name);
    if (found === null) return null;
    const box = found.getBoundingClientRect();
    return tourAnchor(box, visible(), headBottom(found, box));
  }

  // One rule for every stop (tour-placement.ts): beside the element when
  // there is room, else under, above or left of it, always whole in the
  // window, its arrow at the element; without it, at the bottom right.
  function place() {
    if (target === null) return;
    // Over the panel: no ring, the bubble in the window's corner.
    const behind = mode === "behind-panel";
    const box = behind ? null : rect(target);
    const area = behind ? whole() : visible();
    // The width first: the height the rule needs is the bubble's at it.
    bubble.style.width = `${tourWidth(area.width)}px`;
    const at = tourPlacement({
      anchor: box,
      height: bubble.offsetHeight,
      viewport: area,
    });
    ring.hidden = box === null;
    if (box !== null)
      Object.assign(ring.style, {
        left: `${box.left - 5}px`,
        top: `${box.top - 5}px`,
        width: `${box.right - box.left + 10}px`,
        height: `${box.bottom - box.top + 10}px`,
      });
    if (at.side === null) delete bubble.dataset.side;
    else bubble.dataset.side = at.side;
    if (at.arrow === null) bubble.style.removeProperty("--tour-arrow");
    else bubble.style.setProperty("--tour-arrow", `${at.arrow}px`);
    Object.assign(bubble.style, { left: `${at.left}px`, top: `${at.top}px` });
  }

  // The layer, and the dimming of its ring, end at the open panel's edge:
  // what the person does in the panel stays undimmed (#1519).
  function fit() {
    const edge = mode === "behind-panel" ? null : panelEdge();
    const width = document.documentElement.clientWidth;
    if (edge === null) layer.style.removeProperty("right");
    else layer.style.right = `${Math.max(0, width - Math.floor(edge))}px`;
  }

  function hide() {
    layer.hidden = true;
    drawnFor = null;
    target = null;
    mode = null;
    clearInterval(timer);
    timer = undefined;
  }

  function button(label: string, className: string, act: () => void) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = label;
    node.addEventListener("click", act);
    return node;
  }

  /** Draws the stop for what the page shows now, or nothing. */
  function update() {
    const facts = options.facts();
    const environment = options.environment();
    if (
      later ||
      options.off() ||
      facts === null ||
      environment === null ||
      // A sign-in, a prompt: the tour steps aside while a dialog is open.
      document.querySelector("dialog[open]") !== null
    ) {
      options.attention?.tour(false);
      return hide();
    }
    const value = read(environment, facts);
    const next = tourStep(facts, value, settingsOf(options.route()));
    options.attention?.tour(next !== null);
    if (next === null) return hide();
    // The guide is out: the tour waits and comes back as it ends.
    if (options.attention?.playing() != null) return hide();
    const copy = options.copy();
    const stop = tourStop(next, facts, options.apps(), copy);
    // An element that is not on the page now (the action of a preparation
    // that runs, a row not drawn yet): the tour waits for it. One that is
    // there but off screen (the column of a narrow window) keeps the bubble
    // in the corner. With the right panel open, one the panel covers keeps
    // the bubble over the panel, with the way back to the page (`tourDraw`).
    mode = tourDraw(
      element(stop.target) !== null,
      rect(stop.target),
      panelEdge() !== null,
    );
    const behind = mode === "behind-panel";
    // The buttons are drawn again only for another stop, language or way of
    // drawing, so the focus stays on them.
    const drawn = JSON.stringify([next, copy.tourLater, behind, stop.chat]);
    const moved = drawn !== drawnFor;
    drawnFor = drawn;
    target = stop.target;
    const words = behind ? copy.tourBehindPanel : stop.text;
    if (title.textContent !== stop.title) title.textContent = stop.title;
    if (text.textContent !== (words ?? "")) text.textContent = words ?? "";
    text.hidden = words === null;
    bubble.setAttribute("aria-label", `${copy.tourLabel}: ${stop.title}`);
    if (moved) {
      const advance = () => {
        write(
          environment,
          tourAdvance(progress?.value ?? freshTourProgress, next),
        );
        update();
        options.advanced?.();
      };
      // Nothing is lost (0201 point 2): Začínáme stays in Settings, and
      // the next page load shows the tour again until the basics exist.
      // On a stop that leads to Buddy's step it also puts his step off:
      // from the next page load the tour leads to the rest first.
      const putAway = () => {
        const now = options.facts();
        if (now !== null && putsOffBuddy(now, next)) options.putOffBuddy?.();
        later = true;
        update();
      };
      // Over the panel the one way on is back to the page; the panel's own
      // close (its change) brings the stop back at its element.
      const back = () => options.closePanel?.();
      actions.replaceChildren(
        ...(behind
          ? [button(copy.tourBackToPage, "primary", back)]
          : stop.next === null
            ? []
            : [
                button(
                  stop.next === "done" ? copy.tourDone : copy.tourNext,
                  "primary",
                  advance,
                ),
              ]),
        ...(!behind && stop.chat
          ? [chatLink(stop.chat, "button first-task")]
          : []),
        ...(stop.later ? [button(copy.tourLater, "tour-later", putAway)] : []),
      );
    }
    layer.hidden = mode === null;
    if (!layer.hidden) {
      fit();
      place();
    }
    // The page and its layout change under the tour: keep the ring on it.
    if (timer === undefined) timer = setInterval(update, 250);
  }

  /** Začínáme's "Spustit prohlídku": the introduction from its start, back
   * in this view even after "Dokončím později". */
  function restart() {
    const environment = options.environment();
    if (environment === null) return;
    later = false;
    write(environment, freshTourProgress);
    update();
  }

  /** Whether the introduction was seen to its end here (Začínáme's
   * "Prohlédnuto"); null while the Environment is not known. */
  function toured(): boolean | null {
    const environment = options.environment();
    const facts = options.facts();
    if (environment === null || facts === null) return null;
    const value = read(environment, facts);
    return value === null ? null : value.intro >= finishedTourProgress.intro;
  }

  window.addEventListener("resize", () => {
    fit();
    place();
  });
  options.attention?.listen(() => update());
  // A "?" asked while the tour comes first: its bubble says where to go.
  let nudged: ReturnType<typeof setTimeout> | undefined;
  options.attention?.asked(() => {
    if (layer.hidden) return;
    clearTimeout(nudged);
    delete bubble.dataset.nudge;
    void bubble.offsetWidth;
    bubble.dataset.nudge = "";
    nudged = setTimeout(() => delete bubble.dataset.nudge, 700);
  });
  // A dialog opening or closing (a sign-in) moves the tour aside or back at
  // once.
  new MutationObserver(() => update()).observe(document.body, {
    attributes: true,
    attributeFilter: ["open"],
    subtree: true,
  });
  return { update, restart, toured };
}
