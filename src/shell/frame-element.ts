import type { VersionFrame } from "./env-frame";
import { frameCss } from "./frame-styles";
import { vendorText } from "./vendor-text" with { type: "macro" };
import {
  APP_CONTEXT_PATH,
  LAZURIO_HOME,
  type PreviewSupport,
  previewSupportOf,
  type ViewCopy,
  type ViewPreview,
  viewCookie,
  viewCopy,
  viewOf,
} from "./view-preview";

const lockup = vendorText("lockup-color.svg");

// The frame that `<lazurio-buddy>` draws (decision 0248's addendum of
// 2026-11-15 and 0249's of 2026-11-22): one element carries Buddy and the
// frame, as the overlay of 0180 does, so whoever delivers Buddy to a page
// (the Environment's gateway for STAGING, the module kit's development
// server for DEV, the application host's gateway for PROD, where nothing is
// framed) delivers the frame with him and nothing else decides it. Whether
// and which frame is drawn is the pure rule of env-frame.ts, from the page's
// shell document and the account, never from the page.
//
// The frame lives in a layer of its own on the document, not inside the
// element: the element may be hidden (its launcher, F60's addendum of
// 2026-10-25), the frame never is. The frame never takes a click and does
// not move. Since the view preview (view-preview.ts; Matěj, 2026-12-06:
// „Přepínač pohledu: A, ve štítku STAGING“) the label of a Module's version
// is the one part that takes a click: its version opens "Zobrazit jako",
// and a preview shows beside it with a way back.

/** What the layer needs from the page: its cookies, a fresh load that
 * changes the view only if the page really leaves, and the app's answer to
 * `get_app_context` on its own origin. */
export type FrameIo = Readonly<{
  cookies(): string;
  setCookie(value: string): void;
  /** Loads the page again with the cookie `next`, the browser's ordinary
   * way: the app's own guard of unsaved work ("leave the page?") applies.
   * The cookie, and with `unconfirmed` the mark that the app did not confirm
   * the Application User's view, are set only when this load really goes
   * ahead; when the person stays, nothing changes, now or later. */
  reloadWith(next: string, unconfirmed?: boolean): void;
  /** Whether the load that brought this page went back from a view the app
   * did not confirm, so its menu says so. Read once. */
  unconfirmed(): boolean;
  appContext(): Promise<unknown>;
}>;

/** The session's mark of a view the app did not confirm (`unconfirmed`). */
const UNCONFIRMED_MARK = "lazurio-view-unconfirmed";

/** The Navigation API, where the browser has it: its `navigate` event comes
 * before the new page is requested, and a navigation the person declines at
 * the page's "leave the page?" is aborted, which rejects its `committed`. */
type NavigationLike = Readonly<{
  reload(options: {
    info: unknown;
  }): { committed?: Promise<unknown> } | undefined;
  addEventListener(type: "navigate", listener: (event: Event) => void): void;
  removeEventListener(type: "navigate", listener: (event: Event) => void): void;
}>;

function pageIo(target: Document): FrameIo {
  const win = target.defaultView;
  // The one change of the view on its way; a newer one ends it.
  let pending: (() => void) | null = null;
  const settle = () => {
    pending?.();
    pending = null;
  };
  return {
    cookies: () => target.cookie,
    setCookie: (value) => {
      target.cookie = value;
    },
    reloadWith: (next, unconfirmed = false) => {
      if (win === null) return;
      settle();
      const before = viewCookie(viewOf(target.cookie));
      const apply = () => {
        pending = null;
        target.cookie = next;
        if (unconfirmed)
          try {
            win.sessionStorage.setItem(UNCONFIRMED_MARK, "1");
          } catch {}
      };
      // The person stayed: the cookie and the mark go back to what they were.
      const undo = () => {
        target.cookie = before;
        if (unconfirmed)
          try {
            win.sessionStorage.removeItem(UNCONFIRMED_MARK);
          } catch {}
      };
      const navigation = (win as unknown as { navigation?: NavigationLike })
        .navigation;
      if (navigation !== undefined) {
        // Only this load carries this token: a load the person declines never
        // fires it, and no later reload, close or navigation does either
        // (review of #1464).
        const token = `lazurio-view-${Date.now()}-${Math.random()}`;
        const onNavigate = (event: Event) => {
          if ((event as Event & { info?: unknown }).info !== token) return;
          navigation.removeEventListener("navigate", onNavigate);
          apply();
        };
        navigation.addEventListener("navigate", onNavigate);
        pending = () => navigation.removeEventListener("navigate", onNavigate);
        const result = navigation.reload({ info: token });
        result?.committed?.catch(() => {
          navigation.removeEventListener("navigate", onNavigate);
          pending = null;
          undo();
        });
        return;
      }
      // Without it, the view changes only when nobody asks: an app that asks
      // first loads again as it was, and the person chooses once more.
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        win.removeEventListener("beforeunload", onBeforeUnload);
        pending = null;
        const asks =
          event.defaultPrevented ||
          (typeof event.returnValue === "string" && event.returnValue !== "");
        if (!asks) apply();
      };
      win.addEventListener("beforeunload", onBeforeUnload);
      pending = () => win.removeEventListener("beforeunload", onBeforeUnload);
      win.location.reload();
    },
    unconfirmed: () => {
      try {
        if (win?.sessionStorage.getItem(UNCONFIRMED_MARK) !== "1") return false;
        win.sessionStorage.removeItem(UNCONFIRMED_MARK);
        return true;
      } catch {
        return false;
      }
    },
    appContext: async () => {
      try {
        const response = await fetch(APP_CONTEXT_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          credentials: "same-origin",
        });
        return response.ok ? await response.json() : null;
      } catch {
        return null;
      }
    },
  };
}

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const CHEVRON =
  '<svg class="chev" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** What the layer draws besides the frame: the view the person chose, the
 * menu, and what the app said it can show. */
export type ViewState = Readonly<{
  view: ViewPreview;
  open: boolean;
  /** Null while the app has not answered. */
  support: PreviewSupport | null;
}>;

export type ViewActions = Readonly<{
  toggle(): void;
  choose(view: ViewPreview): void;
}>;

/** What the layer draws: the frame's box with its label, or nothing; on a
 * Module's version also the menu, the preview and the "no access" card. */
export function frameNodes(
  frame: VersionFrame | null,
  view?: ViewState,
  actions?: ViewActions,
  copy: ViewCopy = viewCopy.cs,
): HTMLElement[] {
  if (frame === null) return [];
  const switchable =
    frame.version !== null && view !== undefined && actions !== undefined;
  const nodes: HTMLElement[] = [];
  if (switchable && view.view === "none") nodes.push(noAccessCard(copy));
  const box = element("div", "frame");
  box.dataset.tone = frame.tone;
  if (frame.dashed) box.dataset.dashed = "";
  const label = element("span", "label");
  if (frame.version !== null) {
    const version = element("span", "version");
    if (switchable) {
      const open = element("button");
      open.type = "button";
      open.className = "open";
      open.setAttribute("aria-haspopup", "menu");
      open.setAttribute("aria-expanded", String(view.open));
      open.setAttribute("aria-label", `${frame.version} · ${copy.open}`);
      open.innerHTML = `${frame.version}${CHEVRON}`;
      open.addEventListener("click", () => actions.toggle());
      version.append(open);
      if (view.open) label.dataset.open = "";
    } else version.textContent = frame.version;
    label.append(version);
  }
  if (switchable && view.view !== "admin") {
    const preview = element("span", "preview");
    preview.append(
      element(
        "span",
        undefined,
        view.view === "user" ? copy.previewUser : copy.previewNone,
      ),
    );
    const back = element("button", "x", "✕");
    back.type = "button";
    back.setAttribute("aria-label", copy.back);
    back.addEventListener("click", () => actions.choose("admin"));
    preview.append(back);
    label.append(preview);
  }
  if (frame.environment !== null) {
    const environment = element("span", "environment", frame.environment);
    label.append(environment);
  }
  box.append(label);
  nodes.push(box);
  if (switchable)
    nodes.push(menu(view, actions, copy, frame.version === "DEV"));
  return nodes;
}

function menu(
  view: ViewState,
  actions: ViewActions,
  copy: ViewCopy,
  /** DEV runs on loopback as the Environment's local entry, which names no
   * person, so the module kit cannot answer it as an Application User. */
  dev: boolean,
) {
  const list = element("div", "menu");
  list.setAttribute("role", "menu");
  list.setAttribute("aria-label", copy.title);
  // A closed menu is out of reach of the keyboard and assistive technology.
  if (view.open) list.dataset.open = "";
  else list.inert = true;
  list.append(element("div", "title", copy.title));
  const unsupported = !dev && view.support !== null && !view.support.supported;
  const item = (choice: ViewPreview, name: string, under?: string) => {
    const button = element("button");
    button.type = "button";
    button.setAttribute("role", "menuitemradio");
    button.setAttribute("aria-checked", String(view.view === choice));
    button.dataset.view = choice;
    const text = element("span", undefined, name);
    if (under !== undefined) text.append(element("small", undefined, under));
    button.append(text);
    const disabled =
      choice === "user" && (dev || view.support?.supported !== true);
    if (disabled) button.setAttribute("aria-disabled", "true");
    else button.addEventListener("click", () => actions.choose(choice));
    return button;
  };
  list.append(
    item("admin", copy.admin, copy.yours),
    item(
      "user",
      copy.user,
      dev ? copy.devOnly : unsupported ? copy.unsupported : undefined,
    ),
    item("none", copy.none),
    element("div", "note", copy.note),
  );
  return list;
}

/** The gateway's "no access" card for an application (Machines
 * `noAccessPage`), drawn over the page: the same words, drawn with the
 * design system the shell carries. Its button loads the page again (the
 * preview stays) and its link leads to Lazurio, as the gateway's do. */
function noAccessCard(copy: ViewCopy): HTMLElement {
  const page = element("div", "card-page");
  const inner = element("div", "card-inner");
  const logo = element("div", "card-logo");
  logo.innerHTML = lockup;
  logo.setAttribute("aria-hidden", "true");
  const card = element("section", "card");
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", copy.cardTitle);
  const retry = element("button", "card-button", copy.cardRetry);
  retry.type = "button";
  retry.addEventListener("click", () => location.reload());
  const home = element("a", "card-link", copy.cardHome);
  home.href = LAZURIO_HOME;
  card.append(
    element("h1", undefined, copy.cardTitle),
    element("p", undefined, copy.cardText),
    retry,
    home,
    element("p", "card-code", copy.cardCode),
  );
  inner.append(logo, card);
  page.append(inner);
  return page;
}

/** The one frame layer of a document: drawn again when the frame or the
 * view changes, removed when nothing is framed. */
export function createFrameLayer(
  target: Document,
  io: FrameIo = pageIo(target),
  /** How long the app's answer may take before the Application User counts
   * as not shown. */
  answerMs = 3_000,
) {
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let drawn: string | undefined;
  let frame: VersionFrame | null = null;
  let copy: ViewCopy = viewCopy.cs;
  let view: ViewPreview = viewOf(io.cookies());
  let open = false;
  let support: PreviewSupport | null = null;
  let asking = false;
  let shielding = false;
  let bodyWasInert = false;
  let confirmed = view !== "user";
  // The load that brought this page went back from a view the app did not
  // confirm: the menu says so. Never while the page still asks for that view.
  if (io.unconfirmed() && view !== "user") {
    support = { supported: false, active: false };
    open = true;
  }

  const ask = () => {
    if (asking || support !== null) return;
    asking = true;
    // The menu opens at once and the Application User waits for the answer;
    // no answer within `answerMs` counts as an app that cannot show it.
    const late = new Promise<null>((done) =>
      setTimeout(() => done(null), answerMs),
    );
    void Promise.race([io.appContext(), late]).then((body) => {
      asking = false;
      support = previewSupportOf(body);
      // A view the app does not show is never claimed: the preview goes,
      // and the menu says why.
      // The page may already be drawn for it, so it goes back to the
      // person's own view by a load the browser's ordinary way, and that
      // load's menu says why (review of #1464).
      if (!confirmed) {
        confirmed = true;
        if (!support.active) {
          io.reloadWith(viewCookie("admin"), true);
          return;
        }
      }
      render(true);
    });
  };
  const close = (event: Event) => {
    if (!open || host === null) return;
    if (event.composedPath().includes(host)) return;
    open = false;
    render(true);
  };
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    open = false;
    render(true);
    (root?.querySelector("button.open") as HTMLElement | null)?.focus();
  };
  const actions: ViewActions = {
    toggle: () => {
      open = !open;
      if (open) ask();
      render(true);
    },
    choose: (choice) => {
      const before = view;
      open = false;
      if (choice === before) return render(true);
      // The app answers by the cookie on its next request; a page already
      // drawn for another role loads again, so it never shows one role
      // under the other's label.
      if (choice === "user" || before === "user")
        return io.reloadWith(viewCookie(choice));
      io.setCookie(viewCookie(choice));
      view = choice;
      render(true);
    },
  };

  function render(force = false): void {
    const key = JSON.stringify({
      frame,
      view,
      open,
      support,
      copy: copy.title,
    });
    if (!force && key === drawn) return;
    drawn = key;
    if (frame === null) {
      if (shielding && target.body !== null) target.body.inert = bodyWasInert;
      shielding = false;
      host?.remove();
      target.removeEventListener("pointerdown", close, true);
      target.removeEventListener("keydown", onEscape, true);
      host = null;
      root = null;
      return;
    }
    if (host === null || root === null) {
      host = target.createElement("div");
      host.dataset.lazurioPageFrame = "";
      root = host.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(frameCss);
      root.adoptedStyleSheets = [sheet];
      target.documentElement.append(host);
      target.addEventListener("pointerdown", close, true);
      target.addEventListener("keydown", onEscape, true);
    }
    // A screen reader hears whose page it is once, as a note.
    host.setAttribute("role", "note");
    host.setAttribute(
      "aria-label",
      [frame.version, frame.environment].filter(Boolean).join(" · "),
    );
    root.replaceChildren(
      ...frameNodes(frame, { view, open, support }, actions, copy),
    );
    // While the "no access" card covers the page, the app under it takes no
    // focus and no input, as a person without a role never reaches it; the
    // card and the label's way back stay reachable (review of #1464).
    const covered = frame.version !== null && view === "none";
    if (covered !== shielding) {
      shielding = covered;
      if (target.body !== null) {
        if (covered) {
          bodyWasInert = target.body.inert;
          target.body.inert = true;
        } else target.body.inert = bodyWasInert;
      }
      if (covered)
        (root.querySelector(".card-button") as HTMLElement | null)?.focus();
    }
    if (open)
      (
        root.querySelector('.menu [aria-checked="true"]') as HTMLElement | null
      )?.focus();
  }

  return {
    draw(next: VersionFrame | null, locale: "cs" | "en" = "cs"): void {
      frame = next;
      copy = viewCopy[locale];
      // A page that loaded with a preview asks the app at once whether it
      // shows it.
      if (frame?.version != null && !confirmed) ask();
      render();
    },
  };
}
