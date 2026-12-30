import type { Store } from "./account";
import type { BuddyBubbleModel } from "./buddy-bubble";
import {
  type BuddyBox,
  type BuddyPlace,
  buddyBeside,
  buddyBoxOf,
  buddyDragThreshold,
  buddyEdge,
  buddyNudge,
  buddyPlaceOf,
  buddyStep,
  readBuddyPlace,
  writeBuddyPlace,
} from "./buddy-place";
import {
  buddyBubbleCss,
  buddyExplanationWidth,
  buddyLauncherOffset,
  buddyLauncherSize,
  buddyPanelSize,
} from "./buddy-styles";
import { icon } from "./icons";

// How Buddy's bubble is drawn (decision F60): in `<lazurio-buddy>`'s own
// shadow root, made only when the page's document first names Buddy's origin
// (buddy-bubble.ts decides what, this draws it). The launcher is a button
// (`aria-expanded`, `aria-controls` the window) with Buddy's picture, which
// his origin serves. The bubble stays hidden until it is known whether that
// picture loads (no session at the Osobní Prostředí in this browser, a
// network that does not reach it or his T3 Code not answering, and it does
// not); a hidden picture still loads, and its load is what tells. Where it
// does not, and where the document says he is in another network, the
// launcher is greyed with an "i" and the window holds an explanation
// (F60's addendum of 2026-12-30). Without his picture the launcher shows
// the neutral guide's mark. The window is one `<dialog>` that holds the
// frame from its first open for as long as the origin stays: shown beside
// the page as the panel (`show`), as a modal over it in full screen
// (`showModal`, so the page behind is inert and Escape asks to return), and
// closed with the frame kept alive inside (a frame moved to another parent
// would load again). Full screen covers the whole window, so the way back
// is Escape or the frame's own control. The guide's layer stands after the
// bubble in the same shadow root (guide-layer.ts); while Buddy is out of the
// launcher presenting an explanation, the launcher waits empty (`data-away`,
// decision F56's addendum (7) of 2026-10-25). The page keeps no room for
// him: where he covers something, the person moves him (F60's addendum of
// 2026-12-09 on #1016; `--lazurio-buddy-clearance` is no longer written).
// Before the person met Buddy (F60's addendum of 2026-10-26) the launcher
// carries a "1" and the window holds his hello and one action, a real link
// to Začínáme, instead of the frame. While the Launchpad's dialog shows where
// Buddy is, the launcher itself rises over that dialog's top layer as a
// manual popover with a ring around it: inert, as the page behind a modal
// dialog is, so the dialog keeps the focus and its Escape.
//
// The person moves him (F60's addendum of 2026-11-14, buddy-place.ts): a
// drag puts him anywhere on the window, and this app remembers the place; a
// click opens his window as before, and the arrows move him while he has the
// focus, Home back to his corner. Away from his corner he stands at the
// `left` and `top` the place gives and his panel opens beside him; in it
// everything is as before. While the
// Launchpad lifts him over its dialog he is not dragged.

/** His window's name for assistive technology: his name, the same in every
 * language, also while the launcher says more. */
const buddyWindowName = "Buddy";

export type BuddyBubbleView = Readonly<{
  /** Checks now whether the page reaches Buddy's origin; the answer goes to
   * the `reachability` option with the same `probe` (review of #1253). */
  probe(probe: number): void;
  /** Draws the model; null removes the bubble (the shadow root stays, as
   * the guide's). */
  draw(model: BuddyBubbleModel | null): void;
  /** The frame's window; null before the frame is made. */
  frameWindow(): Window | null;
  /** Moves the focus to the launcher or into the frame. */
  focus(target: "launcher" | "frame"): void;
  /** The launcher's centre on the screen, where the guide's figure starts
   * and ends; null without it. */
  home(): Readonly<{ x: number; y: number }> | null;
}>;

/** A choice of the launcher's menu: its words, whether it is on (null for
 * an action that is neither on nor off), whether it can be chosen, and what
 * choosing it does. */
export type BuddyMenuItem = Readonly<{
  label: string;
  checked: boolean | null;
  disabled: boolean;
  select: () => void;
}>;

type Box = Readonly<{
  left: number;
  top: number;
  width: number;
  height: number;
}>;

/** Where the launcher's menu goes for the launcher where it stands now:
 * above it, its right edge on his, and below him where there is no room
 * above; always within the viewport, `margin` from its edges. */
export function buddyMenuPlace(
  launcher: Box,
  menu: Readonly<{ width: number; height: number }>,
  viewport: Readonly<{ width: number; height: number }>,
  margin = 8,
): Readonly<{ left: number; top: number }> {
  const clamp = (value: number, low: number, high: number) =>
    Math.max(low, Math.min(value, Math.max(low, high)));
  const left = clamp(
    launcher.left + launcher.width - menu.width,
    margin,
    viewport.width - menu.width - margin,
  );
  const above = launcher.top - menu.height - margin;
  const top =
    above >= margin
      ? above
      : clamp(
          launcher.top + launcher.height + margin,
          margin,
          viewport.height - menu.height - margin,
        );
  return Object.freeze({ left, top });
}

/** One sway of his figure, restarted when it already runs. */
function sway(figure: HTMLElement): void {
  figure.removeAttribute("data-sway");
  // Reading the layout restarts the animation the attribute names.
  void figure.offsetWidth;
  figure.dataset.sway = "";
  figure.addEventListener(
    "animationend",
    () => figure.removeAttribute("data-sway"),
    { once: true },
  );
}

/** How long his picture may take before the page counts Buddy's origin as
 * unreachable (root decision 0210, addendum of 2026-11-25). */
export const buddyReachMs = 3_000;

export function createBuddyBubbleView(
  host: HTMLElement,
  options: Readonly<{
    /** The Lazurio symbol (SVG text), the launcher's mark without Buddy's
     * picture. */
    logo: string;
    /** The launcher's click, and the close button of his window before
     * the meeting. */
    toggle: () => void;
    /** Escape on the host's page while the bubble has the focus, or the
     * full screen's cancel; whether it was the bubble's. */
    escape: () => boolean;
    /** The explanation's "try again". Absent, it does nothing. */
    retry?: () => void;
    /** A click on the action of his window before the meeting, a link to
     * Začínáme: the element announces a link on its own origin and closes
     * the window. */
    follow: (href: string, event: MouseEvent) => void;
    /** This app's memory (`localStorage`), where his place is kept; null
     * keeps it for this page only. */
    store: Store | null;
    /** Whether the page reaches Buddy's origin, as his picture tells it:
     * loaded, or failed or not there within `buddyReachMs` (root decision
     * 0210, addendum of 2026-11-25). Absent, nobody listens. */
    reachability?: (ok: boolean, probe?: number) => void;
    /** The launcher's menu (right click, long press, the menu key): its
     * choices now; none for no menu. */
    menu?: () => readonly BuddyMenuItem[];
  }>,
): BuddyBubbleView {
  const logoUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(options.logo)}`;
  let parts: ReturnType<typeof build> | null = null;
  let frame: HTMLIFrameElement | null = null;
  let avatar: string | null = null;
  // Whether he is drawn as in another network: then his picture is only a
  // picture and tells nothing.
  let network = false;
  // What the window holds.
  let holds: "frame" | "meeting" | "explanation" = "frame";
  // Whether his picture said the page reaches his origin, told once per
  // answer; the bound of the picture's wait.
  let reachTimer: ReturnType<typeof setTimeout> | undefined;
  let told: boolean | null = null;
  const reached = (ok: boolean): void => {
    clearTimeout(reachTimer);
    if (network || told === ok) return;
    told = ok;
    options.reachability?.(ok);
  };
  const win = host.ownerDocument.defaultView;
  const size = Object.freeze({
    width: buddyLauncherSize,
    height: buddyLauncherSize,
  });
  // His place in this app, the drag under way, and until when a click is
  // the end of a drag rather than the person's.
  let place: BuddyPlace = readBuddyPlace(options.store);
  let drag: {
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
    lastX: number;
    moved: boolean;
  } | null = null;
  let swallowUntil = 0;

  const view = () => ({
    width: win?.innerWidth ?? 0,
    height: win?.innerHeight ?? 0,
  });
  const boxOf = (element: Element): BuddyBox => {
    const r = element.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  /** His corner in the window as it is now: an invisible box the
   * stylesheet places as it places the launcher there, the host's offsets
   * and the safe area included; before it is drawn, the defaults. */
  const homeBox = (): BuddyBox => {
    const measured = parts === null ? null : boxOf(parts.corner);
    if (measured !== null && measured.width > 0) return measured;
    const { width, height } = view();
    return {
      left: width - buddyLauncherOffset.right - size.width,
      top: height - buddyLauncherOffset.bottom - size.height,
      ...size,
    };
  };

  /** Puts the launcher at his place and the panel beside him. */
  function applyPlace(): void {
    if (parts === null) return;
    const { launcher } = parts;
    if (place === "home") {
      for (const side of ["left", "top", "right", "bottom"])
        launcher.style.removeProperty(side);
      delete launcher.dataset.moved;
    } else {
      const box = buddyBoxOf(place, size, view(), homeBox());
      launcher.style.left = `${box.left}px`;
      launcher.style.top = `${box.top}px`;
      launcher.style.right = "auto";
      launcher.style.bottom = "auto";
      launcher.dataset.moved = "";
    }
    placePanel();
  }

  /** The neutral mark in place of his picture. */
  function standIn(): void {
    if (parts === null) return;
    parts.launcher.dataset.fallback = "";
    parts.picture.src = logoUrl;
  }

  /** The neutral mark until his picture is here, loaded aside: an address
   * the page cannot reach may keep it waiting for long. */
  function standInUntilLoaded(): void {
    const url = avatar;
    standIn();
    if (url === null || url === "") return;
    const image = new Image();
    image.addEventListener("load", () => {
      if (parts === null || avatar !== url) return;
      delete parts.launcher.dataset.fallback;
      parts.picture.src = url;
    });
    image.src = url;
  }

  /** The panel beside him away from his corner; in it, and in full screen,
   * the stylesheet's own place. */
  function placePanel(): void {
    if (parts === null) return;
    const { dialog, launcher } = parts;
    const modal = (() => {
      try {
        return dialog.matches(":modal");
      } catch {
        return false;
      }
    })();
    if ((place === "home" && drag?.moved !== true) || modal || !dialog.open) {
      for (const side of ["left", "top", "right", "bottom", "width", "height"])
        dialog.style.removeProperty(side);
      return;
    }
    let want: Readonly<{ width: number; height: number }> = buddyPanelSize;
    if (holds === "explanation") {
      // As tall as its words are at its width.
      dialog.style.width = `${Math.min(buddyExplanationWidth, view().width - 2 * buddyEdge)}px`;
      dialog.style.height = "auto";
      want = { width: buddyExplanationWidth, height: dialog.offsetHeight };
    }
    const at = buddyBeside(
      boxOf(launcher),
      want,
      buddyPanelSize.gap,
      view(),
      true,
    );
    dialog.style.left = `${at.left}px`;
    dialog.style.top = `${at.top}px`;
    dialog.style.width = `${at.width}px`;
    dialog.style.height = `${at.height}px`;
    dialog.style.right = "auto";
    dialog.style.bottom = "auto";
  }

  /** He lands where he was put: a short squash, played again each time. */
  function land(figure: HTMLElement): void {
    delete figure.dataset.landed;
    void figure.offsetWidth;
    figure.dataset.landed = "";
  }

  function settle(next: BuddyPlace): void {
    place = next;
    writeBuddyPlace(options.store, place);
    applyPlace();
    if (parts !== null) land(parts.figure);
  }

  function listenMoves(launcher: HTMLButtonElement, figure: HTMLElement) {
    launcher.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || launcher.dataset.spot !== undefined) return;
      const at = boxOf(launcher);
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: at.left,
        top: at.top,
        lastX: event.clientX,
        moved: false,
      };
      // Held from the press on, so a quick flick that leaves him at once
      // still drags him.
      try {
        launcher.setPointerCapture(event.pointerId);
      } catch {}
    });
    launcher.addEventListener("pointermove", (event) => {
      if (drag === null || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < buddyDragThreshold) return;
        drag.moved = true;
        launcher.dataset.drag = "";
      }
      // He leans the way he is pulled, a little.
      const tilt = Math.max(
        -14,
        Math.min(14, (event.clientX - drag.lastX) * 1.5),
      );
      drag.lastX = event.clientX;
      const { width, height } = view();
      const left = Math.max(
        buddyEdge,
        Math.min(drag.left + dx, width - size.width - buddyEdge),
      );
      const top = Math.max(
        buddyEdge,
        Math.min(drag.top + dy, height - size.height - buddyEdge),
      );
      launcher.style.left = `${left}px`;
      launcher.style.top = `${top}px`;
      launcher.style.right = "auto";
      launcher.style.bottom = "auto";
      launcher.style.setProperty("--buddy-tilt", `${tilt}deg`);
      placePanel();
    });
    const end = (event: PointerEvent, put: boolean) => {
      const was = drag;
      if (was === null || was.id !== event.pointerId) return;
      drag = null;
      if (!was.moved) return;
      delete launcher.dataset.drag;
      launcher.style.removeProperty("--buddy-tilt");
      // A browser may still click at the end of a drag; that is no click of
      // the person's.
      swallowUntil = performance.now() + 250;
      if (!put) {
        applyPlace();
        return;
      }
      settle(
        buddyPlaceOf(
          was.left + event.clientX - was.x,
          was.top + event.clientY - was.y,
          size,
          view(),
          homeBox(),
        ),
      );
    };
    launcher.addEventListener("pointerup", (event) => end(event, true));
    launcher.addEventListener("pointercancel", (event) => end(event, false));
    launcher.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (launcher.dataset.spot !== undefined) return;
      const step = event.shiftKey ? 4 * buddyStep : buddyStep;
      const moves: Record<string, readonly [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      if (event.key === "Home") {
        event.preventDefault();
        settle("home");
        return;
      }
      const move = moves[event.key];
      if (move === undefined) return;
      event.preventDefault();
      settle(buddyNudge(place, move[0], move[1], size, view(), homeBox()));
    });
    figure.addEventListener("animationend", (event) => {
      if (event.animationName === "buddy-land") delete figure.dataset.landed;
    });
    win?.addEventListener("resize", () => applyPlace());
  }

  function build() {
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(buddyBubbleCss);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    const dialog = document.createElement("dialog");
    dialog.className = "window";
    dialog.id = "lazurio-buddy-window";
    const launcher = document.createElement("button");
    launcher.type = "button";
    launcher.className = "launcher";
    launcher.setAttribute("aria-haspopup", "dialog");
    launcher.setAttribute("aria-controls", dialog.id);
    launcher.setAttribute("aria-expanded", "false");
    // His figure stands free on its ground; it lifts, leans and lands
    // without moving the launcher's box.
    const figure = document.createElement("span");
    figure.className = "figure";
    const picture = document.createElement("img");
    picture.alt = "";
    picture.decoding = "async";
    picture.draggable = false;
    picture.addEventListener("error", () => {
      if (picture.src === logoUrl) return;
      reached(false);
      standIn();
    });
    picture.addEventListener("load", () => {
      if (picture.src !== logoUrl) reached(true);
    });
    // Before the meeting his "1", after it Buddy GEN4's sign; the label
    // says either in words.
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.setAttribute("aria-hidden", "true");
    badge.hidden = true;
    // Greyed, he says so without colour too; the label says it in words.
    const info = document.createElement("span");
    info.className = "info";
    info.setAttribute("aria-hidden", "true");
    info.hidden = true;
    info.append(icon("info", 16));
    figure.append(picture);
    launcher.append(figure, badge, info);
    launcher.addEventListener("click", () => {
      if (performance.now() < swallowUntil) return;
      options.toggle();
    });
    // The launcher's menu: its choices, above him, gone on a choice, on
    // Escape and on a press anywhere else.
    const menu = document.createElement("div");
    menu.className = "menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    let chosen: readonly (() => void)[] = [];
    const closeMenu = () => {
      if (menu.hidden) return;
      menu.hidden = true;
      chosen = [];
      document.removeEventListener("pointerdown", outside, true);
    };
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(menu)) closeMenu();
    };
    const choices = (): HTMLButtonElement[] => [
      ...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    launcher.addEventListener("contextmenu", (event) => {
      const items = options.menu?.() ?? [];
      if (items.length === 0) return;
      event.preventDefault();
      menu.replaceChildren(
        ...items.map((item, index) => {
          const choice = document.createElement("button");
          choice.type = "button";
          if (item.checked === null) choice.setAttribute("role", "menuitem");
          else {
            choice.setAttribute("role", "menuitemcheckbox");
            choice.setAttribute("aria-checked", String(item.checked));
          }
          choice.textContent = item.label;
          choice.disabled = item.disabled;
          choice.dataset.index = String(index);
          return choice;
        }),
      );
      chosen = items.map((item) => item.select);
      menu.hidden = false;
      // Beside the launcher where it stands now, moved or not.
      const at = buddyMenuPlace(
        launcher.getBoundingClientRect(),
        menu.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight },
      );
      menu.style.left = `${at.left}px`;
      menu.style.top = `${at.top}px`;
      document.addEventListener("pointerdown", outside, true);
      (choices()[0] ?? launcher).focus();
    });
    menu.addEventListener("click", (event) => {
      const choice = (event.target as Element | null)?.closest("button");
      if (choice === null || choice === undefined || choice.disabled) return;
      const select = chosen[Number(choice.dataset.index)];
      closeMenu();
      launcher.focus();
      select?.();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const all = choices();
      // In the shadow root the document's active element is the host.
      const from = all.findIndex((choice) => choice.matches(":focus"));
      const step = event.key === "ArrowDown" ? 1 : -1;
      all[(from + step + all.length) % all.length]?.focus();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      launcher.focus();
    });
    listenMoves(launcher, figure);
    bubble.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (options.escape()) event.preventDefault();
    });
    // Full screen's Escape: the dialog would close; the bubble decides,
    // after the browser's own step, which closes it anyway when it does not
    // let the page keep it (a second Escape without an interaction).
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      setTimeout(() => options.escape(), 0);
    });
    // His window before the meeting: his hello and the one action, drawn
    // here from the model's words, never from the frame.
    const meet = document.createElement("section");
    meet.className = "meet";
    meet.hidden = true;
    const head = document.createElement("div");
    head.className = "meet-head";
    const name = document.createElement("strong");
    name.textContent = "Buddy";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "meet-close";
    close.append(icon("xmark", 18));
    close.addEventListener("click", () => options.toggle());
    head.append(name, close);
    const talk = document.createElement("div");
    talk.className = "meet-talk";
    const face = document.createElement("img");
    face.className = "meet-face";
    face.alt = "";
    face.decoding = "async";
    face.draggable = false;
    face.addEventListener("error", () => {
      if (face.src !== logoUrl) face.src = logoUrl;
    });
    const hello = document.createElement("h2");
    hello.className = "meet-line meet-hello";
    const line = document.createElement("p");
    line.className = "meet-line";
    talk.append(face, hello, line);
    const action = document.createElement("a");
    action.className = "meet-action";
    action.addEventListener("click", (event) =>
      options.follow(action.href, event),
    );
    meet.append(head, talk, action);
    dialog.append(meet);
    // His window where he does not reach the page: why, from the model's
    // words.
    const explain = document.createElement("section");
    explain.className = "explain";
    explain.hidden = true;
    const title = document.createElement("h2");
    title.id = "lazurio-buddy-explain";
    title.tabIndex = -1;
    const text = document.createElement("p");
    const more = document.createElement("details");
    const summary = document.createElement("summary");
    const detail = document.createElement("p");
    more.append(summary, detail);
    // It grows with what it unfolds.
    more.addEventListener("toggle", () => placePanel());
    const acts = document.createElement("div");
    acts.className = "explain-acts";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "explain-retry";
    retry.addEventListener("click", () => options.retry?.());
    const shut = document.createElement("button");
    shut.type = "button";
    shut.addEventListener("click", () => options.toggle());
    acts.append(retry, shut);
    explain.append(title, text, more, acts);
    dialog.append(explain);
    // His corner, measured where the person moved him away from it.
    const corner = document.createElement("span");
    corner.className = "corner";
    corner.setAttribute("aria-hidden", "true");
    bubble.append(corner, dialog, menu, launcher);
    // Before the guide's layer, which plays over the bubble.
    root.prepend(bubble);
    return {
      bubble,
      corner,
      dialog,
      launcher,
      figure,
      picture,
      badge,
      info,
      meet: { section: meet, close, face, hello, line, action },
      explain: {
        section: explain,
        title,
        text,
        more,
        summary,
        detail,
        retry,
        shut,
      },
    };
  }

  /** The launcher over the page's own top layer while the Launchpad's dialog
   * shows where Buddy is: a manual popover, shown after that dialog, so it
   * stands above it; never where the browser has no popovers. */
  function lift(launcher: HTMLButtonElement, on: boolean) {
    const open = (() => {
      try {
        return launcher.matches(":popover-open");
      } catch {
        return false;
      }
    })();
    if (on) {
      launcher.dataset.spot = "";
      if (open || typeof launcher.showPopover !== "function") return;
      launcher.setAttribute("popover", "manual");
      try {
        launcher.showPopover();
      } catch {}
      return;
    }
    delete launcher.dataset.spot;
    if (open)
      try {
        launcher.hidePopover();
      } catch {}
    launcher.removeAttribute("popover");
  }

  function layout(dialog: HTMLDialogElement, next: BuddyBubbleModel["layout"]) {
    const modal = dialog.matches(":modal");
    try {
      if (next === "closed") {
        if (dialog.open) dialog.close();
      } else if (next === "panel") {
        if (modal) dialog.close();
        if (!dialog.open) dialog.show();
      } else {
        if (dialog.open && !modal) dialog.close();
        if (!dialog.open) dialog.showModal();
      }
    } catch {
      // A dialog of a page that is going away: nothing to draw.
    }
    dialog.dataset.layout = next;
  }

  /** Moves the focus into the window, to what it holds. */
  function focusWindow(): void {
    if (parts === null) return;
    const target =
      holds === "meeting"
        ? parts.meet.action
        : holds === "explanation"
          ? parts.explain.title
          : frame;
    target?.focus({ preventScroll: true });
  }

  return Object.freeze({
    /** Checks again whether the page reaches Buddy's origin (review of
     * #1253): a fresh load of his picture, past the browser's cache, within
     * `buddyReachMs`. Its answer goes to `reachability` every time, and a
     * reached origin brings his picture back to the launcher. */
    probe(probe: number): void {
      if (avatar === null || avatar === "") {
        options.reachability?.(false, probe);
        return;
      }
      let url: URL;
      try {
        url = new URL(avatar, host.ownerDocument.baseURI);
      } catch {
        options.reachability?.(false, probe);
        return;
      }
      url.searchParams.set("lazurio-reach", String(Date.now()));
      const image = new Image();
      let settled = false;
      const settle = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        told = ok;
        if (ok && parts !== null && avatar !== null) {
          delete parts.launcher.dataset.fallback;
          parts.picture.src = avatar;
        }
        options.reachability?.(ok, probe);
      };
      const timer = setTimeout(() => settle(false), buddyReachMs);
      image.addEventListener("load", () => settle(true));
      image.addEventListener("error", () => settle(false));
      image.src = url.href;
    },
    draw(model: BuddyBubbleModel | null): void {
      if (model === null) {
        parts?.bubble.remove();
        parts = null;
        frame = null;
        avatar = null;
        return;
      }
      parts ??= build();
      const { bubble, dialog, launcher, figure, picture, badge, meet } = parts;
      const { info, explain } = parts;
      bubble.hidden = !model.shown;
      const out = model.launcher.outOfReach;
      if (avatar !== model.launcher.avatar || network !== (out === "network")) {
        avatar = model.launcher.avatar;
        network = out === "network";
        delete launcher.dataset.fallback;
        picture.src = avatar;
        meet.face.src = avatar;
        // A picture that neither loads nor fails within the bound (a
        // tailnet's address the page cannot reach) counts as unreachable.
        told = null;
        clearTimeout(reachTimer);
        if (network) standInUntilLoaded();
        else
          reachTimer = setTimeout(() => {
            if (picture.complete && picture.naturalWidth !== 0) return;
            reached(false);
            standInUntilLoaded();
          }, buddyReachMs);
      }
      if (out === null) delete launcher.dataset.out;
      else launcher.dataset.out = out;
      info.hidden = out === null || model.launcher.away;
      launcher.setAttribute("aria-label", model.launcher.label);
      launcher.setAttribute("aria-expanded", String(model.launcher.expanded));
      if (model.launcher.away) launcher.dataset.away = "";
      else delete launcher.dataset.away;
      badge.hidden = model.launcher.badge === null;
      // Before the meeting he hops now and then while his "1" waits.
      if (model.launcher.badge !== null && model.launcher.sign === null)
        launcher.dataset.calling = "";
      else delete launcher.dataset.calling;
      badge.textContent = model.launcher.badge ?? "";
      // Buddy GEN4's sign: one sway when it turns to something for the
      // person, then he stands still; no endless animation.
      const sign = model.launcher.sign;
      if (sign !== (launcher.dataset.sign ?? null)) {
        if (sign === "waiting" || sign === "failed" || sign === "answered")
          sway(figure);
        if (sign === null) delete launcher.dataset.sign;
        else launcher.dataset.sign = sign;
      }
      lift(launcher, model.launcher.spot);
      dialog.setAttribute("aria-label", buddyWindowName);
      // What the window holds may change while the person is in it: the
      // focus follows, and stays where it is when they are elsewhere.
      const held = holds;
      const within =
        dialog.open && dialog.contains(host.shadowRoot?.activeElement ?? null);
      holds =
        model.meeting !== null
          ? "meeting"
          : model.outOfReach !== null
            ? "explanation"
            : "frame";
      explain.section.hidden = model.outOfReach === null;
      dialog.dataset.explains = model.outOfReach === null ? "" : "shown";
      if (model.outOfReach === null) dialog.removeAttribute("aria-labelledby");
      else {
        const said = model.outOfReach;
        dialog.setAttribute("aria-labelledby", explain.title.id);
        explain.title.textContent = said.title;
        explain.text.textContent = said.text;
        explain.summary.textContent = said.more;
        explain.detail.textContent = said.detail;
        explain.retry.hidden = said.retry === null;
        explain.retry.textContent = said.retry ?? "";
        // Not disabled, which would drop the focus.
        explain.retry.setAttribute("aria-disabled", String(said.busy));
        explain.shut.textContent = said.close;
        if (!dialog.open) explain.more.open = false;
      }
      // Before the meeting: his hello in place of the frame, which stays
      // hidden where it exists.
      meet.section.hidden = model.meeting === null;
      dialog.dataset.meeting = model.meeting === null ? "" : "shown";
      if (model.meeting !== null) {
        meet.hello.textContent = model.meeting.hello;
        meet.line.textContent = model.meeting.line;
        meet.action.textContent = model.meeting.action;
        meet.action.href = model.meeting.href;
        meet.action.hidden = model.meeting.href === "";
        meet.close.setAttribute("aria-label", model.meeting.close);
        meet.close.title = model.meeting.close;
      }
      if (model.frame === null) {
        frame?.remove();
        frame = null;
      } else if (frame === null) {
        // Made once, with exactly these attributes, and never moved.
        const made = document.createElement("iframe");
        made.title = model.frame.title;
        made.setAttribute("sandbox", model.frame.sandbox);
        made.setAttribute("referrerpolicy", model.frame.referrerpolicy);
        made.setAttribute("allow", model.frame.allow);
        made.src = model.frame.src;
        dialog.append(made);
        frame = made;
      }
      layout(dialog, model.layout);
      if (within && dialog.open && held !== holds) focusWindow();
      if (drag?.moved !== true) applyPlace();
    },
    frameWindow: () => frame?.contentWindow ?? null,
    focus(target: "launcher" | "frame"): void {
      if (target === "launcher") parts?.launcher.focus({ preventScroll: true });
      else focusWindow();
    },
    home() {
      if (parts === null) return null;
      const box = parts.launcher.getBoundingClientRect();
      return box.width === 0
        ? null
        : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    },
  });
}
