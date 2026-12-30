import type { Shell } from "./contract";
import { launchpadPageUrl } from "./new-tab-protocol";
import {
  acceptScreenPageMessage,
  isDarkScheme,
  type ScreenHostMessage,
  type SettingsSectionName,
  screenFits,
  screenFrameSource,
  screenHostMessageOf,
  screenMessage,
  screenNameOf,
  screenVersion,
  settingsSectionsOf,
} from "./screen-protocol";

// `<lazurio-screen>` (F36's addendum of 2026-12-26): one screen of the
// Platform in the main area of Chat. In its shadow root it frames the
// Launchpad's page of the screen, which reads and writes there, same-origin
// with the Launchpad. The element never navigates the app and never writes
// history: it hands the page the place (`at`), the language and the colours,
// and tells the app where the page wants to go (`lazurio-screen`). The app
// changes its own address and sets `at` again, so Back, a reload and a copied
// link are the app's as everywhere else in it.
//
// Attributes (interface v1, additive): `screen` (its name), `at` (the place
// inside it, absent: its start), `lang`, and those that are there or not:
// `compose`, `phone` and, for Settings, `fit` (screen-protocol.ts,
// `screenHostFlags`). The event's `detail` is `{kind: "navigate", at}`,
// `{kind: "close"}` or `{kind: "compose", text}`.
//
// A page that does not answer in time, one of another version and one that
// lost its session are covered by the element's own words, outside the
// frame: the gateway's sign-in page refuses to be framed, so the frame alone
// would stay empty. Why the page is silent is not known here, and the words
// do not claim it. A screen this release does not have, asked for by a newer
// app, is said in the same place.
//
// The element's class says which sections the screen `settings` has here
// (`settingsSections`), so that the app lists no other. An older one says
// nothing of it.

export type ScreenElementSeams = Readonly<{
  /** The page's own `lazurio.shell.v1` document of a person, or null. */
  shell: () => Shell | null;
  listen: (changed: () => void) => () => void;
  request: () => void;
  /** Reads the page's document again. */
  reread: () => void;
}>;

/** How long a page has to say it is ready, from when it was asked for. */
export const screenReadyMs = 5000;

/** The frame's sandbox: the page keeps its origin, scripts and forms, saves
 * files, and opens a sensitive step in a tab of its own that is not
 * sandboxed. Nothing in the frame navigates the app around it. */
export const screenFrameSandbox =
  "allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox";

// A browser puts an opaque ground under a page whose colour scheme is not that
// of its frame: a white one, until the page has heard that Chat is dark. The
// page starts light, so the frame is light too and lets Chat show through.
const css = `
:host { display: block; position: relative; min-width: 0; min-height: 0; overflow: hidden; }
:host([hidden]) { display: none; }
iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: light; }
iframe[inert] { visibility: hidden; }
:host([fit]) .fits { height: var(--shown-height, 150px); }
:host([fit]) .fits[inert] { display: none; }
.notice { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 24px; text-align: center; font-size: 14px; line-height: 1.5; }
:host([fit]) .fits ~ .notice, :host([fit]) .notice:only-child { position: static; }
.notice p { margin: 0; max-width: 44ch; text-wrap: balance; }
.actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.actions > * { box-sizing: border-box; display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border: 1px solid var(--border, currentColor); border-radius: 8px; background: transparent; color: inherit; font: inherit; text-decoration: none; cursor: pointer; }
.actions > :hover { background: var(--accent, transparent); }
.actions > :focus-visible { outline: 2px solid var(--ring, Highlight); outline-offset: 2px; }
@media (pointer: coarse) { .actions > * { min-height: 44px; } }
`;

const copies = {
  cs: {
    titles: {
      files: "Soubory",
      apps: "Aplikace",
      connections: "Napojení",
      settings: "Nastavení",
    },
    unavailable:
      "Tuto část se nepodařilo načíst. Možná vypršelo přihlášení. Otevřete ji v nové kartě, tam se případně přihlásíte, a vraťte se sem.",
    open: "Otevřít v nové kartě",
    retry: "Zkusit znovu",
    unknown: "Tuto část Lazurio v tomto Prostředí zatím nemá.",
    apps: "Otevřít Lazurio",
  },
  en: {
    titles: {
      files: "Files",
      apps: "Apps",
      connections: "Integrations",
      settings: "Settings",
    },
    unavailable:
      "This part could not be loaded. Your sign-in may have ended. Open it in a new tab, sign in there if asked, and come back.",
    open: "Open in a new tab",
    retry: "Try again",
    unknown: "Lazurio in this Environment does not have this part yet.",
    apps: "Open Lazurio",
  },
} as const;

function newTabLink(href: string, label: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = label;
  return link;
}

export function screenElement(
  seams: ScreenElementSeams,
): CustomElementConstructor {
  return class LazurioScreen extends HTMLElement {
    static observedAttributes = [
      "screen",
      "at",
      "lang",
      "compose",
      "phone",
      "fit",
    ];
    static get settingsSections(): readonly SettingsSectionName[] {
      return settingsSectionsOf(seams.shell());
    }
    private readonly root: ShadowRoot;
    private frame: HTMLIFrameElement | null = null;
    private source: string | null = null;
    private pageOrigin: string | null = null;
    private ready = false;
    private sent: string | null = null;
    private notice: HTMLElement | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private unlisten: (() => void) | null = null;
    private observer: MutationObserver | null = null;
    private readonly scheme = window.matchMedia("(prefers-color-scheme: dark)");
    private readonly onMessage = (event: MessageEvent) => this.receive(event);
    private readonly onTheme = () => this.send(false);
    // Coming back from the tab the notice opened: try again by itself.
    private readonly onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        this.notice !== null &&
        this.frame !== null
      )
        this.reload();
    };

    constructor() {
      super();
      this.root = this.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      this.root.adoptedStyleSheets = [sheet];
    }

    connectedCallback() {
      this.unlisten ??= seams.listen(() => this.render());
      seams.request();
      window.addEventListener("message", this.onMessage);
      document.addEventListener("visibilitychange", this.onVisible);
      this.observer ??= new MutationObserver(this.onTheme);
      this.observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      });
      this.scheme.addEventListener("change", this.onTheme);
      this.render();
    }

    disconnectedCallback() {
      this.unlisten?.();
      this.unlisten = null;
      window.removeEventListener("message", this.onMessage);
      document.removeEventListener("visibilitychange", this.onVisible);
      this.observer?.disconnect();
      this.observer = null;
      this.scheme.removeEventListener("change", this.onTheme);
      this.drop();
    }

    attributeChangedCallback() {
      if (this.isConnected) this.render();
    }

    private drop() {
      clearTimeout(this.timer);
      this.root.replaceChildren();
      this.frame = null;
      this.notice = null;
      this.source = null;
      this.pageOrigin = null;
      this.ready = false;
      this.sent = null;
    }

    private message(): ScreenHostMessage {
      const styles = getComputedStyle(this);
      return screenHostMessageOf({
        screen: screenNameOf(this.getAttribute("screen")),
        at: this.getAttribute("at"),
        lang: this.getAttribute("lang"),
        locale: seams.shell()?.locale ?? "en",
        dark: isDarkScheme(styles.colorScheme, this.scheme.matches),
        has: (flag) => this.hasAttribute(flag),
        // The document's text size: the page's own root takes it.
        role: (name) =>
          name === "font-size"
            ? getComputedStyle(document.documentElement).fontSize
            : styles.getPropertyValue(name),
      });
    }

    private render() {
      const asked = this.getAttribute("screen");
      const name = screenNameOf(asked);
      const shell = seams.shell();
      const source =
        name === null ? null : screenFrameSource(shell, location.href, name);
      if (source === null || name === null) {
        this.drop();
        const home = launchpadPageUrl(shell, location.href, "/");
        if (asked === null || name !== null || home === null) return;
        const copy = copies[this.message().lang];
        this.say(copy.unknown, [newTabLink(home.href, copy.apps)]);
        return;
      }
      const title = copies[this.message().lang].titles[name];
      if (source.href === this.source && this.frame !== null) {
        this.frame.title = title;
        if (this.notice !== null) this.explain();
        this.send(false);
        return;
      }
      this.drop();
      this.source = source.href;
      this.pageOrigin = source.origin;
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", screenFrameSandbox);
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.title = title;
      frame.classList.toggle("fits", screenFits(name));
      // Whatever the frame now shows has to say who it is: a page that
      // replaced the screen (a refused sign-in) never answers. A page that
      // has not answered yet keeps the time it was given.
      frame.addEventListener("load", () => {
        if (this.frame !== frame || this.pageOrigin === null) return;
        if (this.ready) this.wait();
        frame.contentWindow?.postMessage(
          { type: screenMessage.hello },
          this.pageOrigin,
        );
      });
      frame.src = source.href;
      this.frame = frame;
      this.root.append(frame);
      this.wait();
    }

    private wait() {
      this.ready = false;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.explain(), screenReadyMs);
    }

    private reload() {
      const focused = this.root.activeElement !== null;
      this.drop();
      this.render();
      if (focused) this.frame?.focus();
    }

    private explain() {
      const frame = this.frame;
      if (frame === null || this.source === null) return;
      clearTimeout(this.timer);
      const copy = copies[this.message().lang];
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = copy.retry;
      retry.addEventListener("click", () => this.reload());
      frame.inert = true;
      this.say(copy.unavailable, [newTabLink(this.source, copy.open), retry]);
    }

    /** The element's own words in the frame's place; the first of what can be
     * done takes the focus where the element had it. */
    private say(words: string, actions: readonly HTMLElement[]) {
      const focused =
        this.root.activeElement !== null || document.activeElement === this;
      const notice = document.createElement("div");
      notice.className = "notice";
      notice.setAttribute("role", "alert");
      const text = document.createElement("p");
      text.textContent = words;
      const row = document.createElement("div");
      row.className = "actions";
      row.append(...actions);
      notice.append(text, row);
      this.notice?.remove();
      this.notice = notice;
      this.root.append(notice);
      if (focused) actions[0]?.focus();
    }

    private receive(event: MessageEvent) {
      const frame = this.frame;
      if (frame === null) return;
      const message = acceptScreenPageMessage(
        {
          data: event.data,
          origin: event.origin,
          fromFrame:
            event.source !== null && event.source === frame.contentWindow,
        },
        this.pageOrigin,
      );
      if (message === null) return;
      switch (message.type) {
        case screenMessage.ready:
          if (message.version !== screenVersion) {
            this.explain();
            return;
          }
          clearTimeout(this.timer);
          this.ready = true;
          this.notice?.remove();
          this.notice = null;
          frame.inert = false;
          this.send(true);
          return;
        case screenMessage.unavailable:
          this.ready = false;
          this.explain();
          return;
        case screenMessage.navigate:
          this.announce({ kind: "navigate", at: message.at });
          return;
        case screenMessage.close:
          this.announce({ kind: "close" });
          return;
        case screenMessage.compose:
          if (this.hasAttribute("compose"))
            this.announce({ kind: "compose", text: message.text });
          return;
        case screenMessage.changed:
          if (this.ready) seams.reread();
          return;
        case screenMessage.height:
          frame.style.setProperty("--shown-height", `${message.height}px`);
      }
    }

    private announce(
      detail: Readonly<
        | { kind: "navigate"; at: string }
        | { kind: "close" }
        | { kind: "compose"; text: string }
      >,
    ) {
      if (!this.ready) return;
      this.dispatchEvent(
        new CustomEvent("lazurio-screen", {
          detail,
          bubbles: true,
          composed: true,
        }),
      );
    }

    /** The host message to a ready page, only when it says something new
     * unless the page has just loaded. */
    private send(force: boolean) {
      if (!this.ready || this.frame === null || this.pageOrigin === null)
        return;
      const message = this.message();
      const text = JSON.stringify(message);
      if (!force && text === this.sent) return;
      this.sent = text;
      this.frame.contentWindow?.postMessage(message, this.pageOrigin);
    }
  };
}
