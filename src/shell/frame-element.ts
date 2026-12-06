import type { VersionFrame } from "./env-frame";
import { frameCss } from "./frame-styles";
import { vendorText } from "./vendor-text" with { type: "macro" };
import {
  APP_CONTEXT_PATH,
  changesRole,
  LAZURIO_HOME,
  type PreviewSupport,
  previewSupportOf,
  UNCONFIRMED_PARAM,
  VIEW_PARAM,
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

/** What the layer needs from the page: its cookies, its address, the
 * browser's ordinary navigations, the app's answer to `get_app_context` on
 * its own origin, and the moments the page comes back into view. */
export type FrameIo = Readonly<{
  cookies(): string;
  setCookie(value: string): void;
  /** The page's address. */
  href(): string;
  /** Replaces the address of this history entry, without a load. */
  replaceHref(href: string): void;
  /** Goes to `href` in place of this entry, the browser's ordinary way: the
   * app's own guard of unsaved work ("leave the page?") applies, and when
   * the person stays, nothing happens. */
  go(href: string): void;
  /** Loads the page again, the same ordinary way. */
  reload(): void;
  appContext(): Promise<unknown>;
  /** Calls `back` when the page comes back into view: shown from the
   * back-forward cache, or its tab shown again. */
  onReturn(back: () => void): void;
}>;

function pageIo(target: Document): FrameIo {
  const win = target.defaultView;
  return {
    cookies: () => target.cookie,
    setCookie: (value) => {
      target.cookie = value;
    },
    href: () => win?.location.href ?? "",
    replaceHref: (href) =>
      win?.history.replaceState(win.history.state, "", href),
    go: (href) => win?.location.replace(href),
    reload: () => win?.location.reload(),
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
    onReturn: (back) => {
      win?.addEventListener("pageshow", (event) => {
        if (event.persisted) back();
      });
      target.addEventListener("visibilitychange", () => {
        if (target.visibilityState === "visible") back();
      });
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
 * view changes, removed when nothing is framed.
 *
 * How a view reaches the app (review of #1464; the coordinator of the
 * personal modules, 2026-12-06): nothing is written until the page that is to
 * show it has loaded. A choice that changes the app's role is an ordinary
 * navigation to the same address with `?lazurio-view=<view>`, so the app's
 * guard of unsaved work applies and a person who stays changes nothing. The
 * page that comes writes the cookie, removes the parameter from its address
 * and history, and loads once more to be drawn for the view. The label shows
 * the view this document was loaded with, the Application User only once the
 * app confirms it. The view holds for the whole app in this browser (the
 * cookie is the app's): a tab that comes back to a different one loads
 * again, the same ordinary way, and until it does its label says what it
 * shows. */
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
  // The view this document was requested with, and the one it now asks for
  // (they differ only by "no access", which the overlay draws in place).
  const loaded: ViewPreview = viewOf(io.cookies());
  let current: ViewPreview = loaded;
  let open = false;
  let support: PreviewSupport | null = null;
  let asking = false;
  let started = false;
  let shielding = false;
  let bodyWasInert = false;

  /** What the label shows: what this page shows, never only what the cookie
   * asks for. The Application User only once the app confirmed it. */
  const shown = (): ViewPreview => {
    if (current === "none") return "none";
    if (loaded === "user") return support?.active === true ? "user" : "admin";
    return "admin";
  };
  const address = (view: ViewPreview | null, unconfirmed: boolean) => {
    const url = new URL(io.href());
    url.searchParams.delete(VIEW_PARAM);
    url.searchParams.delete(UNCONFIRMED_PARAM);
    if (view !== null) url.searchParams.set(VIEW_PARAM, view);
    if (unconfirmed) url.searchParams.set(UNCONFIRMED_PARAM, "1");
    return url.toString();
  };
  const unsupported = () => {
    support = { supported: false, active: false };
    open = true;
  };

  /** The page came with `?lazurio-view`: write it, clean the address, and
   * load once more where the app's role changes. Never twice: the address
   * that loads again carries no view. */
  const arrive = (): boolean => {
    const url = new URL(io.href());
    const asked = url.searchParams.get(VIEW_PARAM);
    const unconfirmed = url.searchParams.get(UNCONFIRMED_PARAM) === "1";
    const view =
      asked === "user" || asked === "none" || asked === "admin" ? asked : null;
    if (view === null && !unconfirmed) return false;
    if (view === null || view === "none" || !changesRole(loaded, view)) {
      // Nothing to load again: the address loses the parameters now.
      io.replaceHref(address(null, false));
      if (unconfirmed) unsupported();
      if (view === null) return false;
      io.setCookie(viewCookie(view));
      const wrote = viewOf(io.cookies()) === view;
      if (wrote) current = view;
      else if (view === "user") unsupported();
      return false;
    }
    io.setCookie(viewCookie(view));
    if (viewOf(io.cookies()) !== view) {
      // The browser keeps no cookie here: the person's own view stays.
      io.replaceHref(address(null, false));
      unsupported();
      return false;
    }
    // Loaded once more, without the view; the mark of an unconfirmed view
    // rides along to the page that is drawn for it.
    io.replaceHref(address(null, unconfirmed));
    io.reload();
    return true;
  };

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
      // A page loaded as the Application User that the app does not confirm:
      // the label claims nothing, the menu says why, and the page goes back
      // to the person's own view the ordinary way (it may be drawn for the
      // view already).
      if (loaded === "user" && current === "user" && !support.active) {
        unsupported();
        io.go(address("admin", true));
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
      open = false;
      if (choice === shown() && choice === current) return render(true);
      // Between the person's own view and no access the app's role does not
      // change (the card covers the page), so the cookie changes in place.
      if (!changesRole(loaded, choice) && loaded !== "user") {
        io.setCookie(viewCookie(choice));
        current = viewOf(io.cookies());
        return render(true);
      }
      io.go(address(choice, false));
      render(true);
    },
  };
  // A tab that comes back to another view of the app (another tab changed
  // it, or the page came from the back-forward cache) loads again.
  io.onReturn(() => {
    if (frame?.version == null) return;
    if (viewOf(io.cookies()) !== current) io.reload();
  });

  function render(force = false): void {
    const key = JSON.stringify({
      frame,
      view: shown(),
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
      ...frameNodes(frame, { view: shown(), open, support }, actions, copy),
    );
    // While the "no access" card covers the page, the app under it takes no
    // focus and no input, as a person without a role never reaches it; the
    // card and the label's way back stay reachable (review of #1464).
    const covered = frame.version !== null && shown() === "none";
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
      // On a Module's version only: the address's view, then the app's
      // confirmation of a page loaded as the Application User.
      if (frame?.version != null && !started) {
        started = true;
        if (arrive()) return;
        if (loaded === "user") ask();
      }
      render();
    },
  };
}
