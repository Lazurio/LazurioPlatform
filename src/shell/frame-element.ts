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
   * way: the app's own guard of unsaved work ("leave the page?") applies,
   * and when the person stays, nothing changes. */
  reloadWith(next: string): void;
  /** Whether the page that just loaded was left with the view set only as it
   * went (an app that asked first): it loads once more, so that its first
   * answer is drawn for the view too. Asked once. */
  reloadPending(): boolean;
  /** Loads the page again as it is, the cookie already set. */
  reload(): void;
  appContext(): Promise<unknown>;
}>;

/** The session's mark of a load that must follow (`reloadPending`). */
const RELOAD_MARK = "lazurio-view-reload";

function pageIo(target: Document): FrameIo {
  const win = target.defaultView;
  return {
    cookies: () => target.cookie,
    setCookie: (value) => {
      target.cookie = value;
    },
    reloadWith: (next) => {
      if (win === null) return;
      // Listened to last, so it sees whether the app asks the person first.
      const before = (event: BeforeUnloadEvent) => {
        win.removeEventListener("beforeunload", before);
        const asks =
          event.defaultPrevented ||
          (typeof event.returnValue === "string" && event.returnValue !== "");
        // Nobody asks: the page leaves, and its next request carries the view.
        if (!asks) {
          target.cookie = next;
          return;
        }
        // The app asks: the view changes only once the page really goes, and
        // the page that comes loads once more to be drawn for it. A person who
        // stays keeps the view and the label as they were.
        const gone = () => {
          target.cookie = next;
          try {
            win.sessionStorage.setItem(RELOAD_MARK, "1");
          } catch {}
        };
        win.addEventListener("pagehide", gone, { once: true });
        setTimeout(() => win.removeEventListener("pagehide", gone), 30_000);
      };
      win.addEventListener("beforeunload", before);
      win.location.reload();
    },
    reload: () => win?.location.reload(),
    reloadPending: () => {
      try {
        if (win?.sessionStorage.getItem(RELOAD_MARK) !== "1") return false;
        win.sessionStorage.removeItem(RELOAD_MARK);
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
  if (switchable) nodes.push(menu(view, actions, copy));
  return nodes;
}

function menu(view: ViewState, actions: ViewActions, copy: ViewCopy) {
  const list = element("div", "menu");
  list.setAttribute("role", "menu");
  list.setAttribute("aria-label", copy.title);
  if (view.open) list.dataset.open = "";
  list.append(element("div", "title", copy.title));
  const unsupported = view.support !== null && !view.support.supported;
  const item = (choice: ViewPreview, name: string, under?: string) => {
    const button = element("button");
    button.type = "button";
    button.setAttribute("role", "menuitemradio");
    button.setAttribute("aria-checked", String(view.view === choice));
    button.dataset.view = choice;
    const text = element("span", undefined, name);
    if (under !== undefined) text.append(element("small", undefined, under));
    button.append(text);
    const disabled = choice === "user" && view.support?.supported !== true;
    if (disabled) button.setAttribute("aria-disabled", "true");
    else button.addEventListener("click", () => actions.choose(choice));
    return button;
  };
  list.append(
    item("admin", copy.admin, copy.yours),
    item("user", copy.user, unsupported ? copy.unsupported : undefined),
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
  let confirmed = view !== "user";
  // A page left after the app asked was loaded before its view was set:
  // once more, now with it.
  if (io.reloadPending()) io.reload();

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
      if (!confirmed) {
        confirmed = true;
        if (!support.active) {
          support = { supported: false, active: false };
          view = "admin";
          io.setCookie(viewCookie("admin"));
          open = true;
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
