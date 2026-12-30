import {
  browserStore,
  pageAccountJson,
  readFrameAccount,
  retryPageAccount,
  type Store,
} from "./account";
import {
  type BuddyBubble,
  buddyMeeting,
  buddyName,
  createBuddyBubble,
} from "./buddy-bubble";
import type { BuddyMenuItem } from "./buddy-element";
import { type BuddyBubbleView, createBuddyBubbleView } from "./buddy-element";
import {
  browserNoticesSeams,
  buddyNoticePath,
  buddyNoticesAskedKey,
  buddyViewingEveryMs,
  createBuddyNotifier,
  createNoticesChoiceCache,
  deliverBuddyNotice,
  enableBuddyNotices,
  parseBuddyClaimAnswer,
  readLaunchpadNoticesChoice,
  shouldAskBuddyNotices,
  writeLaunchpadNoticesChoice,
} from "./buddy-notice";
import {
  type BuddyTheme,
  buddyAvatarSource,
  buddyHostApplication,
} from "./buddy-protocol";
import { checkBuddySession, personActed } from "./buddy-session";
import {
  buddySignalPath,
  parseBuddySignal,
  unavailableSignal,
} from "./buddy-signal";
import {
  currentEnvironment,
  isBuddysOwnPage,
  parseShell,
  type Shell,
  type ShellAccount,
  type ShellBuddy,
  type ShellBuddySignal,
  type ShellSignedOut,
  shellSchema,
} from "./contract";
import {
  createDocumentReads,
  readShellDocumentJson,
  watchPageReturn,
} from "./document-read";
import { appVersionOf, pageFrame } from "./env-frame";
import { installShellFonts, shellFontBaseOf } from "./fonts";
import { createFrameLayer } from "./frame-element";
import {
  createGuide,
  type GuideBuddy,
  type GuideElement,
  type GuideEvent,
  type GuideLayer,
} from "./guide";
import { createGuideLayer } from "./guide-layer";
import { icon, type ShellIcon, tileIcon, tilePaints } from "./icons";
import {
  badgedMark,
  drawIdentity,
  environmentElement,
  organizationMark,
  personMark,
} from "./identity-element";
import { createIdentityResponder } from "./identity-protocol";
import { inKind } from "./kind-name";
import { appOf, keptVisit, reportLast } from "./last";
import { fillShell, type ShellCopy, shellMessages } from "./messages";
import { newTabElement } from "./new-tab-element";
import { registerGuide } from "./offline-guide";
import {
  panelEnvironmentCss,
  productCss,
  profileCss,
  toolsCss,
} from "./panel-styles";
import { screenElement } from "./screen-element";
import { parseHostScreens } from "./screen-protocol";
import { accountSourceOf, createShellState } from "./state";
import { columnHeadCss, railCss, railWidth } from "./styles";
import { applyTabIcon } from "./tab-icon";
import {
  createEnvironmentTheme,
  environmentTheme,
  type ThemeDocument,
} from "./theme";
import { installShellTokens } from "./tokens";
import { vendorText } from "./vendor-text" with { type: "macro" };
import {
  type ColumnNotice,
  type ColumnSetupPrompt,
  columnHead,
  elementIdentity,
  environmentName,
  environmentOrganization,
  environmentSettingsHref,
  hereOf,
  identityOrganization,
  identityText,
  initialsOf,
  organizationBadge,
  type Place,
  type Product,
  panelTools,
  personalSpace,
  personalStandIn,
  placeOf,
  products,
  type RailAccount,
  type RailAccountEntry,
  railAccount,
  railHome,
  railSpaces,
  type ShellApp,
  type SwitcherKind,
  type SwitcherRow,
  type SwitcherSection,
  type SwitchTab,
  shellApps,
  signedOutRail,
  switcherKey,
  switcherList,
  viewIdentity,
} from "./view";

// The Lazurio shell as framework-free custom elements (decision F36,
// addendum of 2026-10-04): `<lazurio-rail>` (level 1: the logo to the
// Dashboard, the jump to an Environment, your personal space when you have
// an Environment there, one avatar per Organization, the account) and
// `<lazurio-column-head>` (the head of an app's left column: the Environment
// picker with the gear of this Environment's Settings beside it, then the
// switch Chat · Apps · Automate).
// Each draws into its own shadow root, so neither the host's styles nor these
// leak across. The panel below the head stays the app's own.
// `<lazurio-buddy>` (decision F56, guide.ts) is where the guide draws: a
// "?" of the page (`data-guide-help`) makes Buddy, or without him the
// neutral guide of Lazurio, explain the page in place. Since decision F60 it
// is also Buddy's bubble (buddy-bubble.ts, root decision 0210 point 8):
// where the page's merged document names Buddy's origin, a launcher at the
// bottom right opens his frame, which hears the page's context and may ask
// the guide for an explanation. Without explanations handed over
// (`provideGuides`) and without Buddy's origin it draws nothing and listens
// to nothing on the page; it only follows the shell's own state to learn
// whether the origin comes. The forks place it, hand over nothing and get
// the bubble with the shell, without a release of their own. Buddy's own
// page, his chat on his origin inside the bubble's window, loads the shell
// too (F60's addendum of 2026-10-22): there neither the rail nor the bubble
// draws anything.
//
// Data: the `lazurio.shell.v1` document. A host that has it calls
// `provideShell`; otherwise the elements read `/.lazurio/shell.json` on
// their own origin (the forks), in one bounded cycle that retries transient
// failures (document-read.ts). A host that provides it marks
// `<html data-lazurio-shell="host">` so nothing is fetched twice. Alongside
// it the elements draw the person's account merged in (merge.ts, F37): this
// Environment as its document says, and the other spaces and Environments
// of the person signed in at the browser. By default they read the account
// on their own origin once (`/.lazurio/account/environments`, account.ts);
// a host that has it marks `<html data-lazurio-account="host">` and calls
// `provideAccount`, and then nothing is read, remembered or reported
// (state.ts, F36's addendum of 2026-10-05). Until there is an account, and
// whenever there is none, they draw the document alone. A host's page with
// nobody signed in provides `lazurio.shell-signed-out.v1` instead, with the
// same `provideShell` (F36's addendum of 2026-10-06): the rail then draws the
// logo and the sign-in key, and the column head nothing.
//
// Attributes: `app` on the rail (`chat`, `apps`, `automate`: a click on a
// space stays in that app), `space` on both (the space you are in, when the
// host knows it better than the document: a workstation opened for one
// Organization; on a page that is no Environment's, the Organization whose
// Dashboard it is), `active` (`chat`, `apps`, `automate` or `settings`) and
// `settings` (the Settings address) on the head.
//
// Events, both cancelable and composed, so a host can take a click over:
// `lazurio-navigate` (detail `{ href }`) for a link on the document's own
// origin, and `lazurio-app` (detail `{ app, href }`) for a switch tab.
// Without a listener that cancels them, the links simply navigate.
//
// `<lazurio-new-tab>` (decision F47, new-tab-element.ts) is Nová karta in an
// app's right panel: it frames the Launchpad's `/new-tab` from the same
// document's `apps` and reports what the tab became (`lazurio-new-tab`).
//
// `<lazurio-environment>` (F39's addendum of 2026-10-12, identity-element.ts)
// names one Environment as the column head's picker does, from the same
// merged state: an app names another Environment's view by it. The same
// state answers a framed view of the Environment browser that asks how its
// Environment is named (identity-protocol.ts), on every page that defines
// the elements, so the view's bar says what the switcher says.
//
// `<lazurio-tools>` and `<lazurio-profile>` (F36's addendum of 2026-12-23)
// are what a Chat with one left panel of its own places there instead of the
// rail, off until the page's document permits them (`subscribePanel`).
// `<lazurio-product>` (F36's addendum of 2026-12-29) is the product's name
// with the switch Lazurio Chat · Lazurio Bots, in that Chat and, drawn by the
// column head, in the Bots beside it.
//
// In the page's own document the shell declares only what interface v1
// promises there (F36's addendum of 2026-10-13): the brand fonts' faces
// (fonts.ts) and the design system's tokens on the root with the mark
// `data-lazurio-theme="light"` (tokens.ts), each once, and neither where the
// document has them already; and since F36's addendum of 2026-10-18 (root
// decision 0208) the Environment's theme over them (theme.ts): the one this
// origin remembers as the script evaluates, then the document's.

const logo = vendorText("symbol-color.svg");

// The Environment theme of this page (theme.ts): declared in its document,
// remembered on its origin, announced as `lazurio-theme`.
const theme = createEnvironmentTheme({
  document:
    typeof document === "undefined"
      ? null
      : (document as unknown as ThemeDocument),
  store: browserStore(),
  announce: (change) =>
    document.dispatchEvent(
      new CustomEvent("lazurio-theme", { detail: change }),
    ),
});

// The page's document, the person's account and the two merged (what the
// elements draw), shared by every element of the page.
const state = createShellState({
  source: () =>
    accountSourceOf(document.documentElement.dataset.lazurioAccount),
  read: pageAccountJson,
  retry: retryPageAccount,
  report: reportLast,
  guide: registerGuide,
  tabIcon: applyTabIcon,
  theme: (shell) => theme.provide(shell.theme ?? null),
});
let requested = false;

// Only the local document speaks for Apps. The account, element language
// overrides and the last rail left on screen after a failed read do not.
type AppsLocale = Shell["locale"] | null;
let appsLocale: AppsLocale = null;
let pageAway = false;
const languageChanges = new EventTarget();

function publishAppsLocale(shell: Shell | ShellSignedOut | null): void {
  const next =
    !pageAway &&
    shell?.schema === shellSchema &&
    shell.current !== null &&
    (shell.locale === "cs" || shell.locale === "en")
      ? shell.locale
      : null;
  if (next === appsLocale) return;
  appsLocale = next;
  languageChanges.dispatchEvent(new Event("change"));
}

// Chat's own left panel (F36's addendum of 2026-12-23): ready only while the
// local document permits it (`chatPanel`), by the same reads and losses as
// the language of Apps. A departing page is not ready before the browser
// keeps it, so what it restores shows nothing of the panel until its document
// is read again.
let panelReady = false;
const panelChanges = new EventTarget();
const permitsPanel = (shell: Shell | ShellSignedOut | null): boolean =>
  shell?.schema === shellSchema &&
  shell.chatPanel === true &&
  !onBuddysOwnPage();

function publishPanel(shell: Shell | ShellSignedOut | null): void {
  const next = !pageAway && permitsPanel(shell);
  if (next === panelReady) return;
  panelReady = next;
  panelChanges.dispatchEvent(new Event("change"));
}

/** Interface v1: whether `<lazurio-tools>` and `<lazurio-profile>` may draw,
 * immediately and then on each change until unsubscribed. */
export function subscribePanel(listener: (ready: boolean) => void): () => void {
  const notify = () => listener(panelReady);
  notify();
  panelChanges.addEventListener("change", notify);
  return () => panelChanges.removeEventListener("change", notify);
}

/** What the panel draws: the page's document merged with the account of
 * whoever views the page now, and alone while that is not known. Never the
 * account this origin remembered or the one from before the page was left:
 * their Environments may no longer be this person's. */
function panelShell(): Shell | null {
  if (!panelReady) return null;
  const { shell, viewer } = state.frame();
  return viewer === null ? personsDocument() : shell;
}

/** Interface v1: the current value immediately, then each change until
 * unsubscribed. A missing or no longer valid language is null. */
export function subscribeAppsLocale(
  listener: (locale: AppsLocale) => void,
): () => void {
  const notify = () => listener(appsLocale);
  notify();
  languageChanges.addEventListener("change", notify);
  return () => languageChanges.removeEventListener("change", notify);
}

// A host handoff or a departing page supersedes even a read in flight.
let documentGeneration = 0;

/** Gives the elements the page's own document, which replaces the one
 * before; they redraw. `lazurio.shell.v1` (`parseShell`) is drawn merged with
 * the person's account once there is one; on a host's page with nobody signed
 * in, `lazurio.shell-signed-out.v1` (`parseShellSignedOut`) is drawn as the
 * logo and the sign-in key, and the column head draws nothing. */
export function provideShell(shell: Shell | ShellSignedOut): void {
  documentGeneration++;
  state.provideShell(shell);
  publishAppsLocale(state.local());
  publishPanel(state.local());
}

/** Gives the elements the person's account on a host's page (`<html
 * data-lazurio-account="host">`): the document `parseShellAccount` read, or
 * null for none. They redraw; nothing is requested, remembered or
 * reported. */
export function provideAccount(account: ShellAccount | null): void {
  state.provideAccount(account);
}

// The `<lazurio-buddy>` that draws Buddy's bubble (decision F60): the last
// connected, the one the guide draws in too.
let bubbleHost: LazurioBuddy | null = null;

/** Whether this page is Buddy's own (`isBuddysOwnPage`, decision F60's
 * addendum of 2026-10-22): his chat in his window, around which the shell
 * draws no rail and no bubble. */
const onBuddysOwnPage = (): boolean => isBuddysOwnPage(location.origin);

// The guide of this page (guide.ts): what it plays and when, drawn by
// guide-layer.ts in each `<lazurio-buddy>`'s own shadow root. Every step it
// shows is the last step Buddy's context names (buddy-bubble.ts), and every
// explanation's start and end reaches Buddy's frame where it asked for it.
// Where the page shows Buddy's bubble he presents it, with his launcher's
// picture, leaping from the launcher, which waits empty until he is back
// (decision F56's addendum (7) of 2026-10-25).
const guideLayers = new WeakMap<GuideElement, GuideLayer>();
const guide = createGuide({
  shell: () => state.drawn(),
  copy: shellMessages,
  follow: (changed) => state.listen(changed),
  listenHelp: (play) => {
    // A plain click of a "?" (`data-guide-help`), the keyboard's included:
    // a button fires `click` for Enter and Space.
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const help = event
        .composedPath()
        .find(
          (node): node is HTMLElement =>
            node instanceof HTMLElement && node.dataset.guideHelp !== undefined,
        );
      if (help === undefined) return;
      if (play(help.dataset.guideHelp ?? "", help)) event.preventDefault();
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  },
  layer: (element) => {
    let layer = guideLayers.get(element);
    if (layer === undefined) {
      const buddy = element as LazurioBuddy;
      const drawn = createGuideLayer(buddy, logo, {
        home: () => buddy.bubbleHome(),
        away: (out) => buddy.guideOut(out),
      });
      layer = Object.freeze({
        draw: (view, actions) => {
          if (view !== null) buddy.guideShown(view.explanation.id, view.stop);
          drawn.draw(view, actions);
        },
        say: drawn.say,
      });
      guideLayers.set(element, layer);
    }
    return layer;
  },
  announce: (element, event) => {
    const buddy = element as LazurioBuddy;
    buddy.dispatchEvent(
      new CustomEvent("lazurio-guide", {
        detail: event,
        bubbles: true,
        composed: true,
      }),
    );
    buddy.guided(event);
  },
  buddy: () => bubbleHost?.guideBuddy() ?? null,
});

/** Hands over the explanations of the page the host shows now (decision
 * F56), replacing those before: a list of `{id, title, steps: [{text, sub?,
 * at?}]}`, each step pointing at a `data-guide` mark of the page; null
 * withdraws. Once a page hands them over and places `<lazurio-buddy>`, a "?"
 * (`data-guide-help="<id>"`) plays the explanation it names: one of these,
 * or one of the shell's principles. */
export function provideGuides(guides: unknown): void {
  guide.provide(guides);
}

/** The arbiter between the guide and a host's own onboarding tour: never
 * two at once. Not part of interface v1; the Launchpad's tour uses it. */
export const guideAttention = guide.attention;

function requestShell(): void {
  state.requestAccount();
  requestDocument();
}

/** The page's document only, read once on this origin unless the host
 * provides it; Nová karta needs no account. */
function requestDocument(): void {
  if (
    requested ||
    state.local() !== null ||
    document.documentElement.dataset.lazurioShell === "host"
  )
    return;
  requested = true;
  readDocument();
}

// One bounded read of the page's document (document-read.ts): transient
// failures retry within it, so a Launchpad that restarts as the page loads
// no longer leaves the rail an empty column. One read at a time; a request
// during a read is one more read after it, never lost.
let requestedGeneration = 0;
const documentReads = createDocumentReads(async () => {
  const generation = requestedGeneration;
  if (generation !== documentGeneration) return;
  const declared = theme.current();
  const shell = parseShell(await readShellDocumentJson());
  if (generation !== documentGeneration) return;
  // Another tab declared a theme meanwhile, and this answer may be older.
  if (shell !== null && theme.current() !== declared) return readDocument();
  // A page without its document still reads the account, whose `401`
  // re-enters the Environment to sign in again (state.ts).
  if (shell === null) state.documentUnavailable();
  if (shell !== null) {
    // Drawn again only when it says something else.
    if (JSON.stringify(shell) !== JSON.stringify(state.local()))
      state.provideShell(shell);
    // The same document still names the theme, which another tab may have
    // taken from this page meanwhile.
    else theme.provide(shell.theme ?? null);
  }
  // Recovery may return exactly the document the rail still shows.
  if (generation !== documentGeneration) return;
  publishAppsLocale(shell);
  // The panel offers only what the account answered since this return.
  if (permitsPanel(shell) && !viewerAsked) askViewer();
  publishPanel(shell);
});
function readDocument(): void {
  requestedGeneration = documentGeneration;
  documentReads.request();
}

// Whether the account was asked who views the page since it was last shown;
// the page's first read asks by itself.
let viewerAsked = true;
function askViewer(): void {
  viewerAsked = true;
  void state.refreshFrame(readFrameAccount);
}

// The rail can retry a transient account failure even where the host
// provides the shell document (the Launchpad, F37).
function rereadDocument(): void {
  viewerAsked = state.retryAccount();
  if (
    !viewerAsked &&
    (permitsPanel(state.local()) ||
      (bubbleHost !== null &&
        !onBuddysOwnPage() &&
        bubbleHost.getAttribute("version") !== "production"))
  )
    askViewer();
  readDocumentAgain();
}

/** The document alone again, on a page that read it itself. */
function readDocumentAgain(): void {
  if (requested && document.documentElement.dataset.lazurioShell !== "host")
    readDocument();
}

// The page's events that bring the theme (and the document) again: the
// storage of another tab of this origin, and the page shown again.
let watching = false;
function watchEnvironmentTheme(): void {
  if (watching) return;
  watching = true;
  window.addEventListener("storage", (event) => {
    if (event.key === environmentTheme.cacheKey) theme.stored(event.newValue);
  });
  window.addEventListener("pagehide", () => {
    pageAway = true;
    documentGeneration++;
    publishAppsLocale(null);
    publishPanel(null);
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    pageAway = false;
    if (document.documentElement.dataset.lazurioShell === "host")
      publishAppsLocale(state.local());
  });
  watchPageReturn(document, window, rereadDocument);
}

// Where you last were in each space, in this browser: a click on a space in
// the rail returns there. Only Environment ids of the document are kept,
// and nothing from a page that is no Environment's (`keptVisit`).
const lastKey = "lazurio.shell.last";
function lastBySpace(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(lastKey) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}
function remember(space: string, environment: string) {
  try {
    const last = lastBySpace();
    if (last[space] === environment) return;
    localStorage.setItem(
      lastKey,
      JSON.stringify({ ...last, [space]: environment }),
    );
  } catch {}
}

const sameOrigin = (href: string) =>
  href.startsWith("/") && !href.startsWith("//");

const plainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function logoImage(): HTMLImageElement {
  const image = element("img");
  image.alt = "";
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(logo)}`;
  return image;
}

/** The Lazurio logo on a white disc, so it reads the same in every app's
 * colours. */
function logoDisc(): HTMLSpanElement {
  const disc = element("span", "disc");
  disc.append(logoImage());
  return disc;
}

abstract class ShellElement extends HTMLElement {
  protected readonly root: ShadowRoot;
  private unlisten: (() => void) | null = null;
  constructor(css: string) {
    super();
    this.root = this.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    this.root.adoptedStyleSheets = [sheet];
  }
  connectedCallback() {
    this.unlisten ??= this.follow(() => this.render());
    requestShell();
    this.render();
  }
  disconnectedCallback() {
    this.unlisten?.();
    this.unlisten = null;
  }
  attributeChangedCallback() {
    if (this.isConnected) this.render();
  }
  /** What the element redraws on; returns the end of it. */
  protected follow(changed: () => void): () => void {
    return state.listen(changed);
  }
  /** The words in the `lang` attribute's language, else the document's. */
  protected language(shell: Readonly<{ locale: Shell["locale"] }>) {
    const lang = this.getAttribute("lang");
    return lang === "cs" || lang === "en" ? lang : shell.locale;
  }
  protected copy(shell: Readonly<{ locale: Shell["locale"] }>): ShellCopy {
    return shellMessages(this.language(shell));
  }
  /** The space you are in; null on the personal Dashboard. */
  protected here(shell: Shell): string | null {
    return hereOf(shell, this.getAttribute("space"));
  }
  protected app(): ShellApp {
    const app = this.getAttribute("app");
    return (shellApps as readonly string[]).includes(app ?? "")
      ? (app as ShellApp)
      : "apps";
  }
  /** A link the host may take over: same-origin links announce
   * `lazurio-navigate` before they navigate. */
  link(href: string, className: string): HTMLAnchorElement {
    const anchor = element("a", className);
    anchor.href = href;
    if (sameOrigin(href))
      anchor.addEventListener("click", (event) => {
        if (!plainClick(event)) return;
        const announced = this.dispatchEvent(
          new CustomEvent("lazurio-navigate", {
            detail: { href },
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
        if (!announced) event.preventDefault();
      });
    return anchor;
  }
  protected abstract render(): void;
}

/** Where you are in a list: the check, and its word ("tady jste") for screen
 * readers only (design-system-lazurio#62). */
function checkMark(word: string): HTMLSpanElement {
  const mark = element("span", "switcher-check");
  mark.append(icon("check", 14), element("span", "sr-only", word));
  return mark;
}

// Ids of the switcher's group headings, unique within the page's shadow
// roots.
let switcherGroupIds = 0;

/** The list of Environments, as a popover under the picker (the space you
 * are in, widened by "Všechny Organizace") or as the ⌘⇧E dialog (every
 * space), drawn from `switcherList` (F36's addendum of 2026-10-06): one line
 * per Environment, a search field only where the list has one, the keys of
 * `switcherKey`. With the field the focus stays in it and the cursor marks
 * the entry Enter opens; without it (the picker of a handful of
 * Environments) the focus itself is the cursor: it lands on the current
 * Environment, else the first, and moves with the arrows, Home, End and the
 * pointer. */
class Switcher {
  readonly box = element("div", "switcher-box");
  private readonly search = element("label", "switcher-search");
  private readonly input = element("input");
  private readonly list = element("div", "switcher-list");
  private readonly foot = element("div", "switcher-foot");
  private query = "";
  private widened = false;
  private cursor = 0;
  private links: HTMLAnchorElement[] = [];
  private widen: HTMLButtonElement | null = null;
  constructor(
    private readonly host: ShellElement,
    private shell: Shell,
    private readonly copy: ShellCopy,
    private readonly options: {
      kind: SwitcherKind;
      here: string | null;
      app: ShellApp;
      close: () => void;
    },
  ) {
    this.input.type = "search";
    this.input.setAttribute("aria-label", copy.switcher);
    this.input.addEventListener("input", () => {
      this.query = this.input.value;
      this.fill();
    });
    this.search.append(
      icon("search", 16),
      this.input,
      element("span", "kbd", "⌘⇧E"),
    );
    this.box.setAttribute("role", "dialog");
    this.box.setAttribute("aria-label", copy.switcher);
    // Focused only when the list offers nothing else to focus.
    this.box.tabIndex = -1;
    this.box.addEventListener("keydown", (event) => this.key(event));
    this.box.append(this.list, this.foot);
    this.fill();
  }
  /** Where the focus lands when the list is shown or widened: the search
   * field where there is one, else the entry under the cursor, else
   * "Všechny Organizace"; the entry under the cursor is scrolled into
   * view. */
  focus() {
    this.mark();
    if (this.field()) this.input.focus();
    else (this.links[this.cursor] ?? this.widen ?? this.box).focus();
  }
  /** The same list over another document, what was searched for kept. */
  update(shell: Shell) {
    this.shell = shell;
    this.fill();
    this.focus();
  }
  private field(): boolean {
    return this.search.parentNode === this.box;
  }
  private key(event: KeyboardEvent) {
    // A key with a modifier is the browser's or the host's (⌘⇧E itself).
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    const action = switcherKey(event.key, {
      cursor: this.cursor,
      count: this.links.length,
      focus:
        target === this.input
          ? "field"
          : target instanceof HTMLAnchorElement && this.links.includes(target)
            ? "entry"
            : "other",
    });
    if (action === null) return;
    event.preventDefault();
    if (action.kind === "close") this.options.close();
    else if (action.kind === "open") this.links[this.cursor]?.click();
    else {
      this.cursor = action.cursor;
      this.mark();
      // On an entry the focus moves with the cursor.
      if (target !== this.input) this.links[this.cursor]?.focus();
    }
  }
  private mark() {
    for (const [index, link] of this.links.entries())
      link.classList.toggle("is-cursor", index === this.cursor);
    this.links[this.cursor]?.scrollIntoView({ block: "nearest" });
  }
  /** Draws the list afresh, the cursor on its start (`switcherList`). */
  private fill(): void {
    const list = switcherList(this.shell, this.copy, {
      kind: this.options.kind,
      here: this.options.here,
      widened: this.widened,
      app: this.options.app,
      query: this.query,
    });
    // The search field only where the list has one.
    if (list.search === null) this.search.remove();
    else {
      this.input.placeholder = list.search;
      if (!this.field()) this.box.prepend(this.search);
    }
    this.links = [];
    this.list.replaceChildren(
      ...list.sections.map((section) => this.section(section)),
    );
    if (list.nothing !== null)
      this.list.append(element("p", "switcher-empty", list.nothing));
    this.cursor = Math.min(list.start, Math.max(0, this.links.length - 1));
    this.mark();
    const foot: Node[] = [];
    this.widen = null;
    if (list.widen !== null) {
      const widen = element("button", "switcher-widen");
      widen.type = "button";
      widen.append(icon("globe", 14), list.widen);
      widen.addEventListener("click", () => {
        this.widened = true;
        this.fill();
        this.focus();
      });
      this.widen = widen;
      foot.push(widen);
    }
    for (const { key, word } of list.hints) {
      const span = element("span");
      span.append(element("span", "kbd", key), ` ${word}`);
      foot.push(span);
    }
    this.foot.replaceChildren(...foot);
    this.foot.hidden = foot.length === 0;
  }
  private track(link: HTMLAnchorElement) {
    const at = this.links.length;
    this.links.push(link);
    link.addEventListener("mouseenter", () => {
      this.cursor = at;
      this.mark();
      // Without the field the focus is the cursor, so Enter opens what the
      // pointer marks.
      if (!this.field()) link.focus({ preventScroll: true });
    });
    link.addEventListener("focus", () => {
      if (this.cursor === at) return;
      this.cursor = at;
      this.mark();
    });
    link.addEventListener("click", () => this.options.close());
    return link;
  }
  /** One row: its glyph (the person's photo, your initials or the kind's
   * icon), its name and, under it, who it is for; the check where you
   * are. */
  private row(row: SwitcherRow): HTMLAnchorElement {
    const link = this.track(this.host.link(row.href, "switcher-row"));
    if (row.current) link.setAttribute("aria-current", "page");
    const glyph = element("span", "switcher-glyph");
    if (row.glyph.kind === "buddy")
      glyph.append(organizationMark(row.glyph.picture, row.glyph.initials));
    else if (row.glyph.kind === "initials") glyph.textContent = row.glyph.text;
    else if (row.glyph.kind === "person")
      glyph.append(personMark(row.glyph.avatar, row.glyph.initials));
    else glyph.append(icon(row.glyph.icon, 16));
    const text = element("span", "switcher-copy");
    text.append(element("span", "switcher-name", row.name));
    if (row.who !== "") text.append(element("span", "switcher-who", row.who));
    link.append(glyph, text);
    if (row.current) link.append(checkMark(this.copy.here));
    return link;
  }
  private section(section: SwitcherSection): HTMLElement {
    const copy = this.copy;
    const group = element("div", "switcher-group");
    if (section.head !== null) {
      const { organization, href, current } = section.head;
      const head = this.track(this.host.link(href, "switcher-head"));
      const meta = element("span", "switcher-head-meta");
      // On the Organization's Dashboard its head is where you are.
      if (current) {
        head.setAttribute("aria-current", "page");
        meta.append(checkMark(copy.here));
      } else meta.textContent = copy.organizationDashboard;
      head.append(
        organizationMark(organization.avatar, initialsOf(organization.name)),
        element("span", "switcher-head-name", organization.name),
        meta,
      );
      group.append(head);
    }
    if (section.title !== null)
      group.append(element("div", "switcher-title", section.title));
    // An Organization's Environments under their headings (F36's addendum
    // of 2026-11-03): each a group named by its heading, so a screen reader
    // says "Lidé" or "Týmy" as it enters; the rows stay one list for the
    // cursor and the keys.
    for (const kind of section.groups) {
      let place: HTMLElement = group;
      if (kind.title !== null) {
        const id = `switcher-group-${++switcherGroupIds}`;
        const heading = element("div", "switcher-subtitle", kind.title);
        heading.id = id;
        place = element("div", "switcher-rows");
        place.setAttribute("role", "group");
        place.setAttribute("aria-labelledby", id);
        group.append(heading, place);
      }
      for (const row of kind.rows) place.append(this.row(row));
    }
    if (section.empty !== null)
      group.append(element("p", "switcher-empty", section.empty));
    return group;
  }
}

const isJumpKey = (event: KeyboardEvent): boolean =>
  event.shiftKey &&
  !event.altKey &&
  (event.metaKey || event.ctrlKey) &&
  event.key.toLowerCase() === "e";

// One rail at a time answers ⌘⇧E / Ctrl+Shift+E: the last one connected.
// The keys are taken only when the jump opens: with nobody signed in, or
// before the document arrives, there is none, and they stay the browser's.
let jumpTarget: LazurioRail | null = null;
let shortcutInstalled = false;
function installShortcut() {
  if (shortcutInstalled) return;
  shortcutInstalled = true;
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || !isJumpKey(event)) return;
    if (jumpTarget === null || !jumpTarget.isConnected) return;
    if (jumpTarget.openJump()) event.preventDefault();
  });
}

/** Shows the list of every Environment in `dialog`, the focus in it. */
function openSwitcher(
  dialog: HTMLDialogElement,
  host: ShellElement,
  shell: Shell,
  copy: ShellCopy,
  at: Readonly<{ here: string | null; app: ShellApp }>,
): Switcher {
  const switcher = new Switcher(host, shell, copy, {
    kind: "jump",
    ...at,
    close: () => dialog.close(),
  });
  dialog.replaceChildren(switcher.box);
  if (!dialog.open) dialog.showModal();
  switcher.focus();
  return switcher;
}

/** The person's picture; their initials or the person icon where there is
 * none or it does not load. */
function accountPhoto(shell: Shell): HTMLElement {
  const { avatar, initials } = shell.operator;
  const standIn = () => {
    const mark = element("span", "avatar");
    if (initials !== null) mark.textContent = initials;
    else mark.append(icon("user", 16));
    return mark;
  };
  if (avatar === null) return standIn();
  const picture = element("img", "avatar");
  picture.alt = "";
  picture.referrerPolicy = "no-referrer";
  picture.src = avatar;
  picture.addEventListener("error", () => picture.replaceWith(standIn()), {
    once: true,
  });
  return picture;
}

/** An entry of the account (`railAccount`) as a line of a menu. The
 * sign-out is a plain link, never announced, so the browser navigates to it
 * whatever the host routes. */
function accountRow(
  host: ShellElement,
  entry: RailAccountEntry,
  settings: ShellIcon,
  close: () => void,
): HTMLAnchorElement {
  const link = entry.announce
    ? host.link(entry.href, "switcher-row")
    : element("a", "switcher-row");
  if (!entry.announce) link.href = entry.href;
  link.dataset.entry = entry.kind;
  link.append(
    ...rowWords(entry.kind === "settings" ? settings : "logout", entry.label),
  );
  link.addEventListener("click", close);
  return link;
}

/** A line of a menu: its glyph, its name and, under it, what it is about. */
function rowWords(
  glyph: ShellIcon,
  name: string,
  about?: string,
): HTMLElement[] {
  const mark = element("span", "switcher-glyph");
  mark.append(icon(glyph, 16));
  const title = element("span", "switcher-name", name);
  if (about === undefined) return [mark, title];
  const text = element("span", "switcher-copy");
  text.append(title, element("span", "switcher-who", about));
  return [mark, text];
}

/** The dialog that list opens in; a click beside it closes it. */
function switcherDialog(): HTMLDialogElement {
  const dialog = element("dialog", "switcher-dialog");
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  return dialog;
}

export class LazurioRail extends ShellElement {
  static observedAttributes = ["app", "space", "lang"];
  private tip: HTMLDivElement | null = null;
  private jump: HTMLDialogElement | null = null;
  constructor() {
    // On Buddy's own page (decision F60's addendum of 2026-10-22) there is
    // no rail: not even its empty column, which its styles draw.
    super(onBuddysOwnPage() ? "" : railCss);
  }
  override connectedCallback() {
    // Nor a width kept for it, a jump, or anything read or reported.
    if (onBuddysOwnPage()) return;
    document.documentElement.style.setProperty(
      "--lazurio-rail-width",
      railWidth,
    );
    jumpTarget = this;
    installShortcut();
    super.connectedCallback();
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    if (jumpTarget === this) jumpTarget = null;
  }

  /** Opens the jump to any Environment (⌘⇧E); false when there is none to
   * open: before the document arrives, and with nobody signed in. */
  openJump(): boolean {
    const shell = state.drawn();
    if (shell === null || this.jump === null) return false;
    openSwitcher(this.jump, this, shell, this.copy(shell), {
      here: this.here(shell),
      app: this.stayIn(shell) ?? "apps",
    });
    return true;
  }

  /** The app a click stays in: the rail's own (`app`) on an Environment's
   * page; none on a page that is no Environment's (F36's addendum of
   * 2026-10-05), where a space opens the app its last visit was in. */
  private stayIn(shell: Shell): ShellApp | null {
    return shell.current === null ? null : this.app();
  }

  private withTip<T extends HTMLElement>(node: T, title: string) {
    node.dataset.tip = title;
    return node;
  }

  /** The rail's own label: at once, beside the item under the pointer or
   * the focus, the item's name alone (F36's addendum of 2026-10-16).
   * Appended as the last child of `nav`. */
  private labelled(nav: HTMLElement): void {
    const tip = element("div", "tip");
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    tip.append(element("strong"));
    this.tip = tip;
    nav.append(tip);
    const show = (event: Event) => {
      const target = event
        .composedPath()
        .find(
          (node): node is HTMLElement =>
            node instanceof HTMLElement && node.dataset.tip !== undefined,
        );
      if (!target || !this.tip) return;
      const [title] = [...this.tip.children] as HTMLElement[];
      if (title) title.textContent = target.dataset.tip ?? "";
      const rect = target.getBoundingClientRect();
      this.tip.style.left = `${rect.right + 10}px`;
      this.tip.style.top = `${rect.top + rect.height / 2}px`;
      this.tip.hidden = false;
    };
    const hide = () => {
      if (this.tip) this.tip.hidden = true;
    };
    nav.addEventListener("pointerover", show);
    nav.addEventListener("focusin", show);
    nav.addEventListener("pointerleave", hide);
    nav.addEventListener("focusout", hide);
    nav.addEventListener("click", hide);
  }

  /** The rail with nobody signed in (`signedOutRail`, F36's addendum of
   * 2026-10-06): the logo and the sign-in key, links in the signed-in rail's
   * order, labelled as its items are. A path on the page's own origin
   * announces `lazurio-navigate`, as every link on it does. */
  private renderSignedOut(signedOut: ShellSignedOut) {
    const rail = signedOutRail(signedOut, this.copy(signedOut));
    const nav = element("nav");
    nav.setAttribute("aria-label", rail.label);
    for (const item of rail.items) {
      const link = this.withTip(
        this.link(item.href, `item ${item.kind}`),
        item.label,
      );
      link.setAttribute("aria-label", item.label);
      link.append(item.kind === "home" ? logoDisc() : icon("key", 20));
      nav.append(link);
    }
    this.labelled(nav);
    // No jump without a person.
    this.jump = null;
    this.root.replaceChildren(nav);
  }

  /** The account at the foot of the rail (`railAccount`): the link to its
   * settings, or the button that opens its menu with the sign-out. The menu
   * is a popover in the top layer, as the list under the picker, beside the
   * account; the button is its invoker, so the browser opens and closes it
   * (a second click, a click outside or Escape) and returns the focus. Its
   * sign-out is a plain link, never announced, so the browser navigates to
   * it whatever the host routes. */
  private account(
    shell: Shell,
    model: RailAccount,
  ): Readonly<{ item: HTMLElement; menu: HTMLElement | null }> {
    const account =
      model.kind === "link"
        ? this.link(model.href, "item account")
        : element("button", "item account");
    this.withTip(account, model.label);
    account.setAttribute("aria-label", model.label);
    account.append(accountPhoto(shell));
    if (model.kind === "link") return { item: account, menu: null };

    const button = account as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    const menu = element("div", "switcher-box switcher-popover account-menu");
    menu.popover = "auto";
    menu.setAttribute("aria-label", model.label);
    const list = element("div", "switcher-list");
    for (const entry of model.entries)
      list.append(
        accountRow(this, entry, "settings", () => menu.hidePopover()),
      );
    menu.append(list);
    button.popoverTargetElement = menu;
    // Beside the account, its foot level with the account's, never below
    // the window.
    menu.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState !== "open") return;
      const rect = button.getBoundingClientRect();
      menu.style.left = `${rect.right + 8}px`;
      menu.style.bottom = `${Math.max(8, window.innerHeight - rect.bottom)}px`;
    });
    menu.addEventListener("toggle", (event) => {
      const open = (event as ToggleEvent).newState === "open";
      button.setAttribute("aria-expanded", String(open));
      if (open) (list.firstElementChild as HTMLElement | null)?.focus();
    });
    return { item: button, menu };
  }

  protected render() {
    if (onBuddysOwnPage()) {
      this.root.replaceChildren();
      return;
    }
    const signedOut = state.signedOut();
    if (signedOut !== null) {
      this.renderSignedOut(signedOut);
      return;
    }
    const shell = state.drawn();
    if (shell === null) {
      this.root.replaceChildren();
      return;
    }
    const copy = this.copy(shell);
    const here = this.here(shell);
    // This browser's memory of the space's last Environment; nothing from a
    // page that is no Environment's.
    const kept = keptVisit(shell, here);
    if (kept !== null) remember(kept.space, kept.environment);
    // The last Environment used (S8, last.ts): a host that names its app,
    // never a host that provides the account (state.ts) or a page that is
    // no Environment's (last.ts).
    state.report(appOf(this.getAttribute("app")), here);
    const app = this.stayIn(shell);
    const accountLast = state.lastBySpace();
    const last = lastBySpace();
    const spaces = railSpaces(shell, copy, {
      here,
      app,
      last:
        app === null
          ? // A page that is no Environment's: the account's last visit
            // (railSpaces opens an Organization's in Apps, your personal
            // space's in its app); this origin keeps none.
            (space) => accountLast.get(space) ?? null
          : // Where you were last in each other space: the account's
            // memory (every Environment is its own origin, so this
            // browser's memory on this origin knows little else), else
            // this browser's; in the space you are in, this Environment.
            (space) => {
              const browser = last[space];
              return (
                (space === here ? null : accountLast.get(space)?.environment) ??
                (typeof browser === "string" ? browser : null)
              );
            },
    });
    const nav = element("nav");
    nav.setAttribute("aria-label", copy.rail);

    // The logo: the personal Dashboard, the page you are on when you are on
    // it (F36's addendum of 2026-10-05). A host's own path announces
    // `lazurio-navigate`, as every link on the page's origin does.
    const dashboard = railHome(shell, this.getAttribute("space"));
    const home = this.withTip(
      this.link(dashboard.href, "item home"),
      copy.dashboard,
    );
    home.setAttribute("aria-label", copy.dashboard);
    if (dashboard.current) home.setAttribute("aria-current", "page");
    home.append(logoDisc());

    const search = this.withTip(element("button", "item search"), copy.jump);
    search.type = "button";
    search.setAttribute("aria-label", copy.jump);
    search.setAttribute("aria-keyshortcuts", "Meta+Shift+E Control+Shift+E");
    search.append(icon("search", 16));
    search.addEventListener("click", () => this.openJump());

    const scroll = element("div", "scroll");
    // Your personal space, when the rail lists it, comes first with your
    // initials, a divider between it and the Organizations.
    spaces.forEach((space, index) => {
      const personal = space.space === personalSpace;
      if (index > 0 && spaces[index - 1]?.space === personalSpace)
        scroll.append(element("div", "divider"));
      const link = this.withTip(
        this.link(space.href, "item space"),
        space.title,
      );
      link.setAttribute("aria-label", space.title);
      if (space.active) link.setAttribute("aria-current", "true");
      if (personal) {
        // Your initials, else the person icon (`personalStandIn`): the mark
        // without Buddy, and what replaces his picture if it does not load.
        const standIn = () => {
          const mark = element("span", "initials");
          const stand = personalStandIn(space);
          if (stand.kind === "initials") mark.textContent = stand.text;
          else mark.append(icon(stand.icon, 16));
          return mark;
        };
        if (space.avatar === null) link.append(standIn());
        else {
          // Buddy's picture on the Organizations' rounded square.
          const mark = organizationMark(space.avatar, "");
          mark
            .querySelector("img")
            ?.addEventListener("error", () => mark.replaceWith(standIn()), {
              once: true,
            });
          link.append(mark);
        }
      } else link.append(organizationMark(space.avatar, space.initials ?? ""));
      scroll.append(link);
    });
    if (shell.addOrganization !== null) {
      const add = this.withTip(
        this.link(shell.addOrganization, "item add"),
        copy.addOrganization,
      );
      add.setAttribute("aria-label", copy.addOrganization);
      add.append(icon("plus", 16));
      scroll.append(add);
    }

    const { item: account, menu } = this.account(
      shell,
      railAccount(shell, copy),
    );

    const jump = switcherDialog();
    this.jump = jump;

    nav.append(home, search, element("div", "divider"), scroll, account);
    this.labelled(nav);
    this.root.replaceChildren(nav, jump, ...(menu === null ? [] : [menu]));
  }
}

// Chat's own left panel (F36's addendum of 2026-12-23): the tools and the
// profile a Chat places where it would otherwise keep the rail. Both draw
// `panelShell` and nothing else, so nothing of theirs outlives the panel.
abstract class PanelElement extends ShellElement {
  protected override follow(changed: () => void): () => void {
    const stop = state.listenFrame(changed);
    panelChanges.addEventListener("change", changed);
    return () => {
      stop();
      panelChanges.removeEventListener("change", changed);
    };
  }
  /** What to draw now (`panelShell`). The panel stands where the rail and
   * the column head report the last Environment used (S8, last.ts), so it
   * does, as Chat. It asks only once the account answered: a report left
   * waiting for the answer would be sent even if the panel went off first. */
  protected panel(): Shell | null {
    const shell = panelShell();
    if (shell !== null && state.frame().viewer !== null)
      state.report("chat", this.here(shell));
    return shell;
  }
}

export class LazurioTools extends PanelElement {
  static readonly supportsTileSlot = true;
  static observedAttributes = [
    "layout",
    "lang",
    "screens",
    "current",
    "product",
  ];
  private drawn = "";
  constructor() {
    super(toolsCss);
  }
  protected render() {
    const shell = this.panel();
    const copy = shell === null ? null : this.copy(shell);
    const tiles = this.getAttribute("layout") === "tiles";
    const tools =
      shell === null || copy === null
        ? []
        : panelTools(
            shell,
            copy,
            parseHostScreens(this.getAttribute("screens")),
            { product: this.hasAttribute("product"), tiles },
          );
    this.toggleAttribute(
      "data-tinted",
      !!shell?.theme && shell.theme.id !== "lazurio",
    );
    // Links that did not change stay, and with them the focus.
    const next = JSON.stringify([tools, tiles]);
    if (next === this.drawn) {
      this.mark();
      return;
    }
    this.drawn = next;
    if (copy === null || tools.length === 0) {
      this.root.replaceChildren();
      return;
    }
    const focused = this.root.activeElement;
    const nav = element("nav");
    nav.setAttribute("aria-label", copy.tools);
    for (const tool of tools) {
      const link = this.link(tool.href, "tool");
      if (tool.screen !== undefined) link.dataset.screen = tool.screen;
      const label = element("span", undefined, tool.label);
      if (tiles) link.append(label, tileIcon(tool.icon));
      else link.append(icon(tool.icon), label);
      nav.append(link);
    }
    if (tiles) nav.append(document.createElement("slot"));
    this.root.replaceChildren(nav);
    if (tiles) this.root.prepend(tilePaints());
    this.mark();
    // Changing layout replaces the icons, but the same link keeps focus.
    if (focused instanceof HTMLAnchorElement)
      [...nav.querySelectorAll("a")]
        .find((item) => item.href === focused.href)
        ?.focus({ preventScroll: true });
  }
  /** Marks the screen the host shows now (`current`). */
  private mark() {
    const current = this.getAttribute("current");
    for (const link of this.root.querySelectorAll<HTMLElement>("[data-screen]"))
      if (link.dataset.screen === current)
        link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
  }
}

// The connected profiles, the last connected last. ⌘⇧E / Ctrl+Shift+E opens
// the list in one of them: the one that has it open, else the last one the
// page shows, since a dialog inside a hidden part of the page would not show.
// Taken before the app sees the keys, and only when the list opens.
const profiles = new Set<LazurioProfile>();

// Only the current name in a Chat that actually places a panel profile.
// The Environment browser has its own factory instance and keeps its mark.
const phoneName = new CSSStyleSheet();
phoneName.replaceSync(panelEnvironmentCss);
phoneName.disabled = true;
/** Opens the list of every Environment in the profile that shows. */
function showPanelEnvironments(): boolean {
  const connected = [...profiles].reverse();
  const profile =
    connected.find((entry) => entry.choosing) ??
    connected.find((entry) => entry.checkVisibility());
  return profile?.showEnvironments() ?? false;
}

let panelShortcutInstalled = false;
function installPanelShortcut() {
  if (panelShortcutInstalled) return;
  panelShortcutInstalled = true;
  window.addEventListener(
    "keydown",
    (event) => {
      if (!panelReady || !isJumpKey(event)) return;
      if (!showPanelEnvironments()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
}

// The version whose notice this browser put off (Later), on the page's own
// origin: the Launchpad's origin keeps its own for Settings. A later version
// announces itself again. Without storage it holds until the page is left.
const updateLaterKey = "lazurio.shell.update-later";
let updateLater: string | null = null;
function updatePutOff(): string | null {
  try {
    return localStorage.getItem(updateLaterKey) ?? updateLater;
  } catch {
    return updateLater;
  }
}
function putUpdateOff(version: string): void {
  updateLater = version;
  try {
    localStorage.setItem(updateLaterKey, version);
  } catch {
    // Kept above.
  }
}

/** The person and what is theirs: the Environment's Settings, the list of
 * Environments, the account and the sign-out the gateway supplies. The menu
 * and the list are modal dialogs, in the top layer above whatever drawer the
 * host placed the element in, and keep their keys and clicks from it. */
export class LazurioProfile extends PanelElement {
  static observedAttributes = ["layout", "lang", "screens"];
  private readonly button = element("button", "profile");
  private readonly menu = element("dialog", "profile-menu");
  private readonly picker = switcherDialog();
  private readonly notice = element("div", "update");
  private switcher: Switcher | null = null;
  private drawn = "";
  constructor() {
    super(profileCss);
    this.button.type = "button";
    this.button.setAttribute("aria-haspopup", "dialog");
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => this.show());
    this.menu.addEventListener("click", (event) => {
      if (event.target === this.menu) this.menu.close();
    });
    // `close` arrives after the dialog may be open again.
    this.menu.addEventListener("close", () =>
      this.button.setAttribute("aria-expanded", String(this.menu.open)),
    );
    for (const dialog of [this.menu, this.picker])
      for (const type of ["keydown", "keyup", "pointerdown", "click"])
        dialog.addEventListener(type, (event) => event.stopPropagation());
  }
  override connectedCallback() {
    profiles.add(this);
    installPanelShortcut();
    super.connectedCallback();
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    profiles.delete(this);
    if (profiles.size === 0) phoneName.disabled = true;
    this.clear();
  }

  /** Whether this profile's list of Environments is open. */
  get choosing(): boolean {
    return this.picker.open;
  }

  /** Interface v1: opens the menu, beside the button where there is one. */
  show(): void {
    if (!this.isConnected || panelShell() === null || this.menu.open) return;
    const { top, right, bottom, left, width } =
      this.button.getBoundingClientRect();
    if (width === 0) this.menu.removeAttribute("style");
    else {
      const above = top > window.innerHeight / 2;
      const over = `${window.innerHeight - top + 6}px`;
      const under = `${bottom + 6}px`;
      // Its edge level with the button's, on the side with more room.
      const side =
        left + right > window.innerWidth
          ? `${window.innerWidth - right}px`
          : null;
      this.menu.style.setProperty(
        "--menu-inset",
        `${above ? "auto" : under} ${side ?? "auto"} ${above ? over : "auto"} ${side === null ? `${left}px` : "auto"}`,
      );
      this.menu.style.setProperty(
        "--menu-room",
        `calc(100dvh - ${above ? over : under} - 12px)`,
      );
    }
    this.menu.showModal();
    this.button.setAttribute("aria-expanded", "true");
  }

  /** Interface v1: opens the list of every Environment, as ⌘⇧E does; false
   * while there is none to open. */
  showEnvironments(): boolean {
    const shell = panelShell();
    if (!this.isConnected || shell === null) return false;
    if (this.picker.open) return true;
    // The menu gives the focus back first, so the list returns it there.
    this.menu.close();
    const copy = this.copy(shell);
    this.switcher = openSwitcher(this.picker, this, shell, copy, {
      here: this.here(shell),
      app: "chat",
    });
    this.picker.setAttribute("aria-label", copy.switcher);
    this.switcher.box.removeAttribute("role");
    this.switcher.box.removeAttribute("aria-label");
    const header = element("div", "sheet-head");
    const close = element("button");
    close.type = "button";
    close.setAttribute("aria-label", copy.buddyClose);
    close.append(icon("xmark", 17));
    close.addEventListener("click", () => this.picker.close());
    header.append(element("h2", undefined, copy.switcher), close);
    this.picker.prepend(header);
    return true;
  }

  private clear() {
    this.drawn = "";
    this.menu.close();
    this.picker.close();
    this.menu.replaceChildren();
    this.picker.replaceChildren();
    this.root.replaceChildren();
  }

  protected render() {
    const shell = this.panel();
    phoneName.disabled = shell === null;
    if (shell === null) {
      this.clear();
      return;
    }
    const screens = parseHostScreens(this.getAttribute("screens"));
    const version = shell.updateTo ?? null;
    const putOff = version !== null && updatePutOff() === version;
    const layout = this.getAttribute("layout");
    const next = JSON.stringify([
      shell,
      this.getAttribute("lang"),
      screens,
      putOff,
      layout,
    ]);
    if (next === this.drawn) return;
    this.drawn = next;
    const copy = this.copy(shell);
    const environment = currentEnvironment(shell);
    const person = shell.operator.login ?? copy.account;
    // Whose Environment it is comes first: people have several, often of the
    // same name.
    const organization =
      environment === null
        ? undefined
        : environmentOrganization(shell, environment);
    const where =
      environment === null
        ? null
        : [organization?.name, environmentName(environment, copy)]
            .filter((part) => part !== undefined)
            .join(" · ");
    const photo = () => {
      const picture = accountPhoto(shell);
      if (organization === undefined) return picture;
      const mark = badgedMark(picture, organizationBadge(organization));
      // The words beside it name the Organization.
      mark.setAttribute("aria-hidden", "true");
      return mark;
    };
    const words = () => {
      const text = element("span", "profile-words");
      text.append(element("span", "profile-name", person));
      if (where !== null) {
        const place = element("span", "profile-where", where);
        // A narrow panel cuts it at the end.
        place.title = where;
        text.append(place);
      }
      return text;
    };
    // A newer Lazurio stands on its card; where there is none, or it was put
    // off, a dot here says so. The menu leads to it either way.
    const carded = version !== null && !putOff && layout !== "icon";
    const dot =
      version === null || carded
        ? null
        : copy.updateWaits.replace("{version}", version);
    this.button.setAttribute(
      "aria-label",
      `${copy.profile}: ${[person, where].filter((part) => part !== null).join(", ")}${dot === null ? "" : `. ${dot}`}`,
    );
    this.button.title = dot ?? "";
    this.button.replaceChildren(photo(), words());
    if (dot !== null) this.button.append(element("span", "update-dot"));
    this.announce(
      carded && environment !== null ? version : null,
      environment === null ? "" : environmentSettingsHref(environment, screens),
      copy,
    );

    const close = () => this.menu.close();
    const account = railAccount(shell, copy);
    const rows: HTMLElement[] = [];
    if (environment !== null && version !== null) {
      const update = this.link(
        environmentSettingsHref(environment, screens),
        "switcher-row",
      );
      update.append(
        ...rowWords("download", copy.updateOpen, `Lazurio ${version}`),
      );
      update.addEventListener("click", close);
      rows.push(update);
    }
    if (environment !== null) {
      const settings = this.link(
        environmentSettingsHref(environment, screens),
        "switcher-row",
      );
      const title =
        screens.settings === undefined
          ? copy.settings[environment.kind]
          : this.language(shell) === "cs"
            ? "Nastavení"
            : "Settings";
      settings.append(...rowWords("settings", title));
      settings.addEventListener("click", close);
      rows.push(settings);
    }
    const environments = element("button", "switcher-row");
    environments.type = "button";
    environments.setAttribute("aria-haspopup", "dialog");
    environments.setAttribute(
      "aria-keyshortcuts",
      "Meta+Shift+E Control+Shift+E",
    );
    environments.append(...rowWords("building", copy.environments));
    environments.addEventListener("click", () => this.showEnvironments());
    rows.push(environments);
    const theirs: readonly RailAccountEntry[] =
      account.kind === "menu"
        ? account.entries
        : [
            {
              kind: "settings",
              href: account.href,
              label: copy.accountSettings,
              announce: true,
            },
          ];
    const own = theirs.map((entry) => accountRow(this, entry, "user", close));
    const head = element("div", "profile-head");
    head.append(photo(), words());
    const list = element("div", "switcher-list");
    list.append(head, ...rows, element("hr"), ...own);
    // The account may answer while the menu or the list is open.
    const at = [...this.menu.querySelectorAll("a, button")].indexOf(
      this.root.activeElement as Element,
    );
    this.menu.setAttribute("aria-label", copy.profile);
    this.menu.replaceChildren(list);
    if (at >= 0) [...rows, ...own][at]?.focus();
    if (this.picker.open) this.switcher?.update(shell);
    if (this.button.parentNode === null)
      this.root.replaceChildren(
        this.notice,
        this.button,
        this.menu,
        this.picker,
      );
  }

  /** The card of a newer Lazurio above the profile; none without one. It
   * leads to the Settings the update is in and starts nothing. */
  private announce(version: string | null, href: string, copy: ShellCopy) {
    this.notice.hidden = version === null;
    if (version === null) {
      this.notice.replaceChildren();
      return;
    }
    const open = this.link(href, "update-open");
    const mark = element("span", "update-mark");
    mark.append(icon("download", 16));
    const text = element("span", "update-words");
    text.append(
      element("span", undefined, copy.updateOpen),
      element("span", undefined, `Lazurio ${version}`),
    );
    open.append(mark, text);
    const later = element("button", "update-later");
    later.type = "button";
    later.title = copy.updateLater;
    later.setAttribute("aria-label", copy.updateLater);
    later.append(icon("xmark", 16));
    later.addEventListener("click", () => {
      putUpdateOff(version);
      this.render();
      this.button.focus({ preventScroll: true });
    });
    this.notice.replaceChildren(open, later);
  }
}

/** The name of the product the page is, and, where the Environment has the
 * other one too, the switch between them (F36's addendum of 2026-12-29). The
 * menu lies in the top layer, above a sidebar that clips, and keeps its keys
 * and clicks from the host. It names only the current Environment's own
 * addresses from the page's document, so it asks nothing of the account.
 * Beside a head that says where the person is (F36's addendum of 2026-12-30,
 * `layout="place"`) the name stands under it, and `switch` leaves it out where
 * there is nothing to switch. */
export class LazurioProduct extends ShellElement {
  static observedAttributes = ["active", "lang", "layout"];
  /** Interface v1: the values of `layout` this script knows. */
  static readonly layouts: readonly string[] = ["menu", "place", "switch"];
  private drawn = "";
  constructor() {
    super(productCss);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    // Removed, an open menu closes without a word.
    this.drawn = "";
    this.root.replaceChildren();
  }
  protected render() {
    const shell = state.drawn();
    const list =
      shell === null
        ? []
        : products(shell, this.copy(shell), this.getAttribute("active"));
    const layout = this.getAttribute("layout");
    const place =
      shell !== null && layout === "place"
        ? placeOf(shell, this.copy(shell))
        : null;
    // The same products stay, and with them the focus and an open menu.
    const next = JSON.stringify([
      shell && this.language(shell),
      list,
      layout,
      place,
      layout === "place" && shell?.operator,
    ]);
    if (next === this.drawn) return;
    this.drawn = next;
    const focused = this.root.activeElement !== null;
    if (layout === "place") {
      const part = shell && place && this.place(place, shell);
      this.root.replaceChildren(...(part === null ? [] : [part]));
      if (focused) part?.focus({ preventScroll: true });
      return;
    }
    const current = list.find((product) => product.current);
    if (
      shell === null ||
      current === undefined ||
      (layout === "switch" && list.length === 1)
    ) {
      this.root.replaceChildren();
      return;
    }
    const copy = this.copy(shell);
    const control =
      list.length === 1
        ? this.link(current.href, "product")
        : element("button", "product");
    const mark = logoImage();
    mark.draggable = false;
    control.append(
      mark,
      element("span", "product-name", current.name),
      ...(list.length === 1 ? [] : [icon("chevron-down", 14)]),
    );
    control.setAttribute(
      "aria-label",
      fillShell(list.length === 1 ? copy.productHome : copy.productSwitch, {
        name: current.name,
      }),
    );
    this.root.replaceChildren(control);
    if (control instanceof HTMLButtonElement)
      this.root.append(this.menu(control, list, copy));
    if (focused) control.focus({ preventScroll: true });
  }
  /** Where the person is. A press opens the list of Environments, the one
   * that the phone's header and ⌘⇧E open. */
  private place(
    { title, sub, organization }: Place,
    shell: Shell,
  ): HTMLButtonElement {
    const button = element("button", "place");
    button.type = "button";
    const under = element("span", "place-sub");
    under.append(element("span", undefined, sub), icon("chevron-down", 12));
    const words = element("span", "place-words");
    words.append(element("span", "place-title", title), under);
    button.append(
      organization === null
        ? accountPhoto(shell)
        : organizationMark(organization.avatar, initialsOf(organization.name)),
      words,
    );
    const name = [title, sub].filter((part) => part !== "").join(" · ");
    // Whole, where the column cuts it.
    button.title = name;
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute(
      "aria-label",
      fillShell(this.copy(shell).pick, { name }),
    );
    button.addEventListener("click", () => {
      if (!showPanelEnvironments()) jumpTarget?.openJump();
    });
    return button;
  }
  private menu(
    button: HTMLButtonElement,
    list: readonly Product[],
    copy: ShellCopy,
  ): HTMLElement {
    const menu = element("div", "product-menu");
    menu.popover = "auto";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", copy.productMenu);
    const dismiss = () => {
      menu.hidePopover();
      button.focus({ preventScroll: true });
    };
    const rows = list.map((product) => {
      const row = this.link(product.href, "product-row");
      row.setAttribute("role", "menuitem");
      row.tabIndex = -1;
      if (product.current) row.setAttribute("aria-current", "page");
      row.append(
        icon(product.app, 16),
        element("span", undefined, product.name),
        product.current ? checkMark(copy.here) : icon("external", 14),
      );
      row.addEventListener("click", dismiss);
      return row;
    });
    menu.append(...rows);

    button.type = "button";
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.popoverTargetElement = menu;
    button.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      menu.showPopover();
    });
    menu.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState !== "open") return;
      const { left, bottom } = button.getBoundingClientRect();
      menu.style.top = `${bottom + 6}px`;
      menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - 240))}px`;
    });
    menu.addEventListener("toggle", (event) => {
      const open = (event as ToggleEvent).newState === "open";
      button.setAttribute("aria-expanded", String(open));
      if (open) rows[list.findIndex((product) => product.current)]?.focus();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Tab") {
        // On from the button, as if the menu were not there.
        dismiss();
        return;
      }
      const cursor = rows.indexOf(event.target as HTMLAnchorElement);
      const action = switcherKey(event.key === " " ? "Enter" : event.key, {
        cursor,
        count: rows.length,
        focus: "entry",
      });
      if (action === null) return;
      event.preventDefault();
      if (action.kind === "move") rows[action.cursor]?.focus();
      else if (action.kind === "open") rows[cursor]?.click();
      else dismiss();
    });
    for (const type of ["keydown", "keyup", "pointerdown", "click"])
      menu.addEventListener(type, (event) => event.stopPropagation());
    return menu;
  }
}

export class LazurioColumnHead extends ShellElement {
  static observedAttributes = ["active", "settings", "space", "lang"];
  private open: { close: () => void } | null = null;
  constructor() {
    super(columnHeadCss);
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.scheme.removeEventListener("change", this.retone);
    this.open?.close();
  }

  /** Opens the list of this space's Environments under the picker, in the
   * top layer (a popover): the host's sidebar may clip or stack over its
   * children, the top layer is above both. A click outside or Escape closes
   * it (light dismiss). On an Organization's Dashboard the list is that
   * Organization's Environments, none of them current; the list never leads
   * to the Dashboard itself (F36's addendum of 2026-10-06). */
  private toggle(picker: HTMLButtonElement, shell: Shell, here: string) {
    if (this.open !== null) {
      this.open.close();
      return;
    }
    const copy = this.copy(shell);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (switcher.box.matches(":popover-open")) switcher.box.hidePopover();
      switcher.box.remove();
      picker.setAttribute("aria-expanded", "false");
      this.open = null;
    };
    const switcher = new Switcher(this, shell, copy, {
      kind: "picker",
      here,
      app: this.activeApp() ?? "apps",
      close,
    });
    const rect = picker.getBoundingClientRect();
    const box = switcher.box;
    box.classList.add("switcher-popover");
    box.popover = "auto";
    box.style.top = `${rect.bottom + 6}px`;
    box.style.left = `${rect.left}px`;
    // As wide as the picker, at least 320 px, so a person's name and whole
    // login fit beside the photo (F36's addendum of 2026-11-03; a longer
    // one wraps), never past the window.
    box.style.width = `${Math.min(Math.max(rect.width, 320), window.innerWidth - rect.left - 8)}px`;
    box.addEventListener("toggle", (event) => {
      if ((event as ToggleEvent).newState === "closed") {
        close();
        if (document.activeElement === this || this.root.activeElement === null)
          picker.focus();
      }
    });
    this.root.append(box);
    box.showPopover();
    picker.setAttribute("aria-expanded", "true");
    this.open = { close };
    switcher.focus();
  }

  // The host's tone (the forks have light and dark skins): the custom
  // property `--lazurio-host-tone: dark | light` wins; otherwise the
  // luminance of the nearest ancestor with an opaque background decides.
  // Read on connect and when the colour scheme changes.
  private readonly scheme = window.matchMedia("(prefers-color-scheme: dark)");
  private readonly retone = () => this.tone();
  override connectedCallback() {
    super.connectedCallback();
    this.tone();
    this.scheme.addEventListener("change", this.retone);
  }
  private tone() {
    const declared = getComputedStyle(this)
      .getPropertyValue("--lazurio-host-tone")
      .trim();
    const dark =
      declared === "dark" || declared === "light"
        ? declared === "dark"
        : hostIsDark(this);
    if ((this.dataset.hostTone === "dark") !== dark)
      this.dataset.hostTone = dark ? "dark" : "light";
  }

  override attributeChangedCallback() {
    super.attributeChangedCallback();
    // The app and the space Buddy's context names (decision F60).
    bubbleHost?.contextChanged();
  }

  private activeApp(): ShellApp | null {
    const active = this.getAttribute("active");
    return (shellApps as readonly string[]).includes(active ?? "")
      ? (active as ShellApp)
      : null;
  }

  protected render() {
    this.open?.close();
    const shell = state.drawn();
    if (shell === null) {
      this.root.replaceChildren();
      return;
    }
    const copy = this.copy(shell);
    const model = columnHead(shell, copy, {
      space: this.getAttribute("space"),
      active: this.getAttribute("active"),
      settings: this.getAttribute("settings"),
    });
    // Nothing on the personal Dashboard (F36's addendum of 2026-10-05).
    if (model === null) {
      this.root.replaceChildren();
      return;
    }
    // The last Environment used (S8, last.ts): Chat, Apps or Automate.
    state.report(appOf(this.getAttribute("active")), model.here);

    // What it names, drawn as everywhere an Environment is named (F39's
    // addendum of 2026-10-12, identity-element.ts).
    const picker = element("button", "pick");
    picker.type = "button";
    picker.setAttribute("aria-haspopup", "dialog");
    picker.setAttribute("aria-expanded", "false");
    picker.setAttribute(
      "aria-label",
      fillShell(copy.pick, {
        // The Organization its badge shows, which a screen reader would not
        // hear inside the button's own label (F39's addendum of 2026-11-16).
        name: [identityOrganization(model.picker), model.picker.name]
          .filter((part): part is string => part !== null)
          .join(" · "),
      }),
    );
    // The whole identity on hover, where the column cuts the name or the
    // kind under it ("Pracovní Prostředí", F36's addendum of 2026-11-03).
    picker.title = identityText(model.picker);
    picker.append(...drawIdentity(model.picker), icon("chevron-down", 14));
    picker.addEventListener("click", () =>
      this.toggle(picker, shell, model.here),
    );

    // The Settings of exactly what the picker names: the Environment's, or
    // on an Organization's Dashboard the Organization's.
    const gear = this.link(model.gear.href, "gear");
    // The first-run tour rings the gear and the tabs (root decision 0188).
    gear.dataset.tour = "gear";
    gear.setAttribute("aria-label", model.gear.label);
    gear.title = model.gear.label;
    if (model.gear.current) gear.setAttribute("aria-current", "page");
    gear.append(icon("settings", 18));

    const row = element("div", "row");
    row.append(picker, gear);
    const head = element("div", "head");
    head.append(row);
    // Under the name of the Environment, as in its Chat.
    if (model.product === true) {
      const product = document.createElement("lazurio-product");
      product.setAttribute("active", "automate");
      product.setAttribute("layout", "switch");
      const lang = this.getAttribute("lang");
      if (lang !== null) product.setAttribute("lang", lang);
      head.append(product);
    }
    // No switch on an Organization's Dashboard, nor under the product's name.
    if (model.tabs !== null)
      head.append(
        this.appSwitch(
          model.tabs,
          inKind(copy.switchLabel, currentEnvironment(shell)?.kind ?? null),
        ),
      );
    if (model.setup !== null) head.append(this.setupPrompt(model.setup));
    if (model.notice !== undefined)
      head.append(this.publicNotice(model.notice));
    this.root.replaceChildren(head);
  }

  /** The quiet notice under the switch on a public Environment (decision
   * F55): its words beside a dot that carries the colour (the design
   * system's `lz-notice--quiet`), a note whose one link opens the terms for
   * trying Lazurio in a new tab (F55's addendum of 2026-10-20). A narrow
   * column keeps the dot alone and the words for assistive technology. */
  private publicNotice(notice: ColumnNotice): HTMLElement {
    const note = element("p", "public-notice");
    note.setAttribute("role", "note");
    note.dataset.notice = "public";
    const terms = element("a", "public-notice-terms", notice.terms.label);
    terms.href = notice.terms.href;
    terms.target = "_blank";
    terms.rel = "noopener noreferrer";
    const words = element("span", "public-notice-text", `${notice.text} `);
    words.append(terms);
    note.append(words);
    return note;
  }

  /** The quiet prompt under the switch while the Environment lacks a basic
   * (root decision 0201 point 2): one link to Začínáme of its Launchpad, a
   * move within the Launchpad's own page, a plain link elsewhere. */
  private setupPrompt(prompt: ColumnSetupPrompt): HTMLElement {
    const link = this.link(prompt.href, "setup-prompt");
    link.dataset.tour = "setup-prompt";
    // Its name also where a narrow column shows the icon alone.
    link.setAttribute("aria-label", prompt.text);
    link.title = prompt.text;
    link.append(
      icon("sparks", 15),
      element("span", "setup-prompt-text", prompt.text),
      icon("chevron-right", 14),
    );
    return link;
  }

  /** The switch Chat · Apps · Automate. */
  private appSwitch(tabs: readonly SwitchTab[], label: string): HTMLElement {
    const nav = element("nav", "switch");
    nav.setAttribute("aria-label", label);
    nav.append(
      ...tabs.map((tab) => {
        const glyph = icon(tab.app, 16);
        const label = element("span", "", tab.label);
        if (tab.href === null) {
          const disabled = element("span", "tab");
          disabled.dataset.tour = `tab-${tab.app}`;
          disabled.setAttribute("aria-disabled", "true");
          disabled.title = tab.missing ?? "";
          disabled.append(glyph, label);
          return disabled;
        }
        const href = tab.href;
        const anchor = element("a", "tab");
        anchor.href = href;
        // The full name where a narrow column shortens the label to "…".
        anchor.title = tab.label;
        anchor.dataset.app = tab.app;
        anchor.dataset.tour = `tab-${tab.app}`;
        if (tab.active) anchor.setAttribute("aria-current", "page");
        anchor.addEventListener("click", (event) => {
          if (!plainClick(event)) return;
          const announced = this.dispatchEvent(
            new CustomEvent("lazurio-app", {
              detail: { app: tab.app, href },
              bubbles: true,
              composed: true,
              cancelable: true,
            }),
          );
          if (!announced) event.preventDefault();
        });
        anchor.append(glyph, label);
        return anchor;
      }),
    );
    return nav;
  }
}

// Whether the person typed or clicked on this page yet: Buddy's session is
// made by a top-level navigation only before that (buddy-session.ts).
let pageInteracted = false;
if (typeof document !== "undefined")
  for (const type of ["pointerdown", "keydown"] as const)
    document.addEventListener(
      type,
      () => {
        pageInteracted = true;
      },
      { capture: true, once: true },
    );

/** This tab's `sessionStorage`, where it can be reached; null otherwise. */
const sessionStore = (): Store | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

/** The colour scheme the page shows, for Buddy's context: dark where the
 * Environment theme's dark values are in effect (`--lazurio-color-scheme`),
 * else by the host's tone as the column head reads it (its
 * `--lazurio-host-tone`, else the nearest opaque background). */
function pageTheme(element: Element): BuddyTheme {
  const scheme = getComputedStyle(document.documentElement)
    .getPropertyValue("--lazurio-color-scheme")
    .trim();
  if (scheme === "dark") return "dark";
  const declared = getComputedStyle(element)
    .getPropertyValue("--lazurio-host-tone")
    .trim();
  if (declared === "dark" || declared === "light") return declared;
  return hostIsDark(element) ? "dark" : "light";
}

/** `<lazurio-buddy>`: the guide's place on the page (decision F56) and
 * Buddy's bubble (decision F60). Its `lang` picks the guide's language, else
 * the shell document's. Without explanations handed over and without Buddy's
 * origin it makes no shadow root and adds no listener to the page: the guide
 * draws in it only once the page takes part, and the bubble only while the
 * page's merged document names Buddy's origin. The page's events the frame's
 * context follows (its messages, the path, the colour scheme) are listened
 * to only while the frame exists. */
// The person's choice of the browser's notices of Buddy GEN4's sign, on
// this origin (each origin has its own permission).
/** Whether this origin already asked the browser for notices once. */
const noticesAsked = (): boolean => {
  try {
    return browserStore()?.getItem(buddyNoticesAskedKey) != null;
  } catch {
    return true;
  }
};
/** A name for this page among the tabs that say they view Buddy's window. */
const pageTabName = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random()}`.slice(0, 64);
  }
};
/** The browser's permission for notices; null where it has none. */
const notificationPermission = (): NotificationPermission | null =>
  typeof Notification === "undefined" ? null : Notification.permission;

// The page's one frame layer, made on first use (frame-element.ts).
let frames: ReturnType<typeof createFrameLayer> | null = null;
const frameLayer = () => {
  frames ??= createFrameLayer(document);
  return frames;
};

/** The verified account's language, as the bubble's facts take it. */
const viewerLocale = (
  viewer: Readonly<{ locale: "cs" | "en" }> | null,
): { locale?: "cs" | "en" } =>
  viewer === null ? {} : { locale: viewer.locale };

export class LazurioBuddy extends HTMLElement implements GuideElement {
  // `hidden` too: the bubble redraws when the host hides or shows it.
  // `version`: "staging"
  // or "dev" on a Module's app, whose frame this element draws with Buddy
  // (decision 0249's addendum of 2026-11-22, frame-element.ts).
  static observedAttributes = ["lang", "hidden", "version"];
  private unframe: (() => void) | null = null;
  private bubble: BuddyBubble | null = null;
  private view: BuddyBubbleView | null = null;
  private unfollow: (() => void) | null = null;
  private leavePage: (() => void) | null = null;
  // Buddy GEN4's sign as the stream says it now, while the document names
  // one (`buddy.signal`); the document's own until the stream speaks.
  private signalSource: EventSource | null = null;
  private liveSignal: ShellBuddySignal | null = null;
  private notifier: ReturnType<typeof createBuddyNotifier> | null = null;
  // The person's choice for the Environment, as the Launchpad last said:
  // read again whenever this page comes to the front (notices-choice.ts).
  private readonly noticesChoice = createNoticesChoiceCache(
    readLaunchpadNoticesChoice,
    writeLaunchpadNoticesChoice,
  );
  // While Buddy's window is in view here, the Launchpad hears so every
  // `buddyViewingEveryMs`, and no tab on any origin tells a notice; this
  // page's own name for it, so that leaving lets go of this view only.
  private viewingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly tab = pageTabName();
  private viewingSeq = 0;
  // The last change the person saw in Buddy's window here.
  private seenKey: string | null = null;
  // Read once the browser settled the focus: a blur while the focus moves
  // into Buddy's frame still leaves this page focused.
  private readonly viewingChanged = () => {
    setTimeout(() => {
      if (document.visibilityState === "visible")
        void this.noticesChoice.refresh();
      this.followViewing();
      this.bubble?.viewingChanged();
    }, 0);
  };

  // Coming back to this page, perhaps from Buddy's own page where the
  // person signed in: while Buddy is not available here the page asks
  // again, and his bubble gets its colours back on a yes (F60's addenda of
  // 2026-12-09 and 2026-12-30).
  private readonly cameBack = () => {
    if (document.visibilityState === "visible") this.bubble?.returned();
  };

  connectedCallback() {
    // Set by a host before the script defined the element, `open` would stand
    // in front of the accessor for good; without Buddy it asked nothing.
    if (Object.hasOwn(this, "open")) Reflect.deleteProperty(this, "open");
    window.addEventListener("focus", this.cameBack);
    document.addEventListener("visibilitychange", this.cameBack);
    const before = bubbleHost;
    bubbleHost = this;
    // One bubble a page: the element connected before lets go of it.
    if (before !== null && before !== this) before.follow();
    this.unfollow ??= state.listen(() => this.follow());
    // The frame's changes include the viewer becoming verified, which an
    // Application's page, with no shell document, takes Buddy's origin from
    // (review of #1568): the bubble follows them too.
    this.unframe ??= state.listenFrame(() => {
      this.drawFrame();
      this.follow();
    });
    // The frame needs the viewer's identity, so this element reads the
    // account even where it stands alone (review of #1244).
    state.requestAccount();
    guide.attach(this);
    this.follow();
    this.drawFrame();
  }
  disconnectedCallback() {
    window.removeEventListener("focus", this.cameBack);
    document.removeEventListener("visibilitychange", this.cameBack);
    this.unfollow?.();
    this.unfollow = null;
    this.unframe?.();
    this.unframe = null;
    // The frame goes with the element that carried it.
    if (bubbleHost === this || bubbleHost === null) frameLayer().draw(null);
    this.stopSignal();
    if (bubbleHost === this) bubbleHost = null;
    this.follow();
    guide.detach(this);
  }
  attributeChangedCallback() {
    if (!this.isConnected) return;
    guide.changed();
    this.bubble?.changed();
    this.drawFrame();
  }

  /** The frame of this page (env-frame.ts): its own Environment from the
   * page's document, the viewer from the account; a Module's app is framed
   * even before the document arrives, with its version alone. */
  private drawFrame(): void {
    const { shell, viewer } = state.frame();
    const here = shell?.environments.find(
      (environment) => environment.id === shell.current,
    );
    const lang = this.getAttribute("lang");
    const locale = (lang ?? shell?.locale ?? "cs") === "en" ? "en" : "cs";
    frameLayer().draw(
      pageFrame(
        onBuddysOwnPage(),
        here,
        viewer?.identity ?? null,
        appVersionOf(this.getAttribute("version")),
        locale,
        state.documentMissing(),
      ),
    );
  }

  /** Whether Buddy's window is in view, the panel or full screen (interface
   * v1, decision F60's addendum of 2026-12-27); false without Buddy and
   * while `hidden` hides the element. */
  get open(): boolean {
    return this.bubble?.inView() ?? false;
  }
  /** False closes the window and moves no focus; true is the launcher's
   * click, so the window opens only once Buddy proves available, and the
   * event `lazurio-buddy` says when. What already holds changes nothing. */
  set open(open: boolean) {
    const wanted = Boolean(open);
    if (wanted === this.open) return;
    if (!wanted) this.bubble?.close();
    // Hidden, there is no launcher to click.
    else if (!this.hasAttribute("hidden")) this.clickLauncher();
  }
  /** The launcher's click. */
  private clickLauncher(): void {
    this.askNoticesOnce();
    this.bubble?.toggle();
  }

  /** Whether this element shows Buddy's bubble now: it follows the origin
   * the page's state names (the bubble draws on every change of it). */
  shows(): boolean {
    return this.bubble !== null && this.origin() !== null;
  }
  /** Buddy as the guide draws him while this element shows his bubble
   * (decision F56's addendum (7)): his picture and his name, as his launcher
   * shows them; null without it. */
  guideBuddy(): GuideBuddy | null {
    const picture = this.shows() ? buddyAvatarSource(this.origin()) : null;
    return picture === null
      ? null
      : Object.freeze({ picture, name: buddyName });
  }
  /** The launcher's centre, where the guide's figure starts and ends. */
  bubbleHome(): Readonly<{ x: number; y: number }> | null {
    return this.shows() ? (this.view?.home() ?? null) : null;
  }
  /** The guide's figure left the launcher (true) or is back (false): the
   * launcher waits empty meanwhile. */
  guideOut(out: boolean): void {
    this.bubble?.guideOut(out);
  }
  /** The guide shows a step: the last step Buddy's context names. */
  guideShown(explainer: string, stop: number): void {
    this.bubble?.guideShown(explainer, stop);
  }
  /** The guide started, was done or closed an explanation. */
  guided(event: GuideEvent): void {
    this.bubble?.guided(event);
  }
  /** Something Buddy's context says changed outside the element (the
   * column head's app or space). */
  contextChanged(): void {
    this.bubble?.changed();
  }
  /** Opens Buddy's window as the launcher's click does, unless it shows
   * already; whether it shows. The Launchpad's end of the meeting with
   * Buddy (decision F60's addendum of 2026-10-26), not part of interface
   * v1: his frame still never opens it. */
  openWindow(): boolean {
    return this.shows() ? (this.bubble?.open() ?? false) : false;
  }
  /** Lifts the launcher over the page's own dialog with a ring while that
   * dialog shows where Buddy is (true), and lets it back (false). The
   * Launchpad's, not part of interface v1. */
  spotlight(on: boolean): void {
    this.bubble?.spotlight(on);
  }

  /** The action of Buddy's window before the meeting, a link to Začínáme of
   * his Launchpad: on this page's own origin the host may take it over
   * (`lazurio-navigate`, as the rail's links), anywhere else it navigates
   * the page. The window closes either way. */
  private followMeeting(href: string, event: MouseEvent): void {
    let target: URL | null = null;
    try {
      target = new URL(href);
    } catch {}
    if (target === null) {
      event.preventDefault();
      return;
    }
    // Buddy's own page in a new tab: this window stays open, so that coming
    // back asks again whether he loads here (#1382).
    if ((event.currentTarget as HTMLAnchorElement | null)?.target === "_blank")
      return;
    if (plainClick(event) && target.origin === location.origin) {
      const announced = this.dispatchEvent(
        new CustomEvent("lazurio-navigate", {
          detail: { href: `${target.pathname}${target.hash}` },
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      if (!announced) event.preventDefault();
    }
    this.bubble?.escape();
  }

  /** Follows the page's state: the bubble while the merged document names
   * Buddy's origin and this is the page's `<lazurio-buddy>`; otherwise none,
   * and nothing is made where there never was one. */
  follow(): void {
    const origin = this.origin();
    if (origin === null && this.bubble === null) return;
    this.bubble ??= createBuddyBubble({
      origin: () => this.origin(),
      otherNetwork: () => this.named()?.otherNetwork === true,
      probe: (probe) => this.view?.probe(probe),
      later: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
      facts: () => {
        const shell = state.drawn();
        if (shell === null && !this.onApplication()) return null;
        const head = document.querySelector("lazurio-column-head");
        return {
          shell,
          space: head?.getAttribute("space") ?? null,
          active: head?.getAttribute("active") ?? null,
          lang: this.getAttribute("lang"),
          path: location.pathname,
          theme: pageTheme(this),
          // An Organization's Application names no Environment (plan B2).
          application: this.onApplication()
            ? buddyHostApplication(location.origin)
            : null,
          ...viewerLocale(state.viewer()),
        };
      },
      // Buddy's step before the meeting, where the page is his own Osobní
      // Prostředí's (decision F60's addendum of 2026-10-26).
      meeting: () =>
        buddyMeeting(state.drawn(), this.origin(), this.getAttribute("lang")),
      signal: () => {
        const drawn = state.drawn()?.buddy?.signal;
        return drawn === undefined ? null : (this.liveSignal ?? drawn);
      },
      frameWindow: () => this.view?.frameWindow() ?? null,
      session: sessionStore(),
      draw: (model) => {
        if (model !== null)
          this.view ??= createBuddyBubbleView(this, {
            logo,
            toggle: () => this.clickLauncher(),
            escape: () => this.bubble?.escape() ?? false,
            retry: () => this.bubble?.retry(),
            follow: (href, event) => this.followMeeting(href, event),
            store: browserStore(),
            menu: () => this.noticeMenu(),
            reachability: (ok, probe) => {
              this.bubble?.reachability(ok, probe);
              // His picture did not load as the page came up: perhaps no
              // session yet at his Osobní Prostředí (A10, buddy-session.ts).
              if (!ok && probe === undefined) this.checkSession();
            },
          });
        this.view?.draw(model);
        this.followViewing();
        if (model?.frame != null) this.listenPage();
        else {
          this.leavePage?.();
          this.leavePage = null;
        }
      },
      focus: (target) => this.view?.focus(target),
      hidden: () => this.hasAttribute("hidden"),
      opened: (open) =>
        this.dispatchEvent(
          new CustomEvent("lazurio-buddy", {
            detail: { open },
            bubbles: true,
            composed: true,
          }),
        ),
      viewing: () =>
        document.visibilityState === "visible" && document.hasFocus(),
      guide: {
        known: guide.known,
        playing: guide.attention.playing,
        tour: guide.attention.tourWants,
        kind: () => {
          const shell = state.drawn();
          return shell === null
            ? null
            : (currentEnvironment(shell)?.kind ?? null);
        },
        play: (explainer) => guide.play(explainer, null),
      },
    });
    // The stream of Buddy GEN4's sign while this bubble shows him and the
    // document names one; none otherwise.
    if (origin !== null && state.drawn()?.buddy?.signal !== undefined)
      this.followSignal();
    else this.stopSignal();
    this.bubble.update();
    guide.changed();
  }

  /** Follows `/.lazurio/buddy/signal` on this page's own origin, which the
   * gateway forwards to the Launchpad behind the same admission as the
   * document. A message it cannot read and every error of the stream (it
   * reconnects by itself) are `unavailable`, never quiet. */
  private followSignal(): void {
    if (this.signalSource !== null || typeof EventSource === "undefined")
      return;
    const source = new EventSource(buddySignalPath);
    const show = (signal: ShellBuddySignal) => {
      this.liveSignal = signal;
      this.bubble?.update();
    };
    this.notifier ??= createBuddyNotifier({
      // The choice is the Launchpad's to apply at the claim: a page that
      // last heard it off still claims, and hears it on there.
      enabled: () => notificationPermission() === "granted",
      inView: () => this.windowInView(),
      claim: async (key) => {
        const answer = await fetch(buddyNoticePath, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key }),
        });
        return parseBuddyClaimAnswer(
          answer.ok ? await answer.json().catch(() => null) : null,
        );
      },
      show: (signal) => this.notice(signal),
      // Said at once, and again with every view and its release.
      seen: (key) => {
        this.seenKey = key;
        void deliverBuddyNotice(() => this.tell({ seen: key }));
      },
    });
    // The stream's own events, never the window's messages.
    source.onmessage = (event) => {
      let value: unknown;
      try {
        value = JSON.parse(String(event.data));
      } catch {}
      const signal = parseBuddySignal(value) ?? unavailableSignal;
      show(signal);
      void this.notifier?.observe(signal);
    };
    source.onerror = () => show(unavailableSignal);
    this.signalSource = source;
    document.addEventListener("visibilitychange", this.viewingChanged);
    window.addEventListener("focus", this.viewingChanged);
    window.addEventListener("blur", this.viewingChanged);
    void this.noticesChoice.refresh();
  }

  private stopSignal(): void {
    this.signalSource?.close();
    this.signalSource = null;
    this.liveSignal = null;
    this.notifier = null;
    document.removeEventListener("visibilitychange", this.viewingChanged);
    window.removeEventListener("focus", this.viewingChanged);
    window.removeEventListener("blur", this.viewingChanged);
    this.followViewing();
  }

  /** Whether the person is looking at Buddy's window here: the tab shows,
   * the window is open, and this page or Buddy's frame in it has the focus.
   * A window merely on screen behind another one holds no notice back
   * (Lazurio/LazurioPlatform#1151). */
  private windowInView(): boolean {
    return (
      document.visibilityState === "visible" &&
      document.hasFocus() &&
      (this.bubble?.windowShown() ?? false)
    );
  }

  /** Tells the Launchpad `body` on Buddy's notices; true where it answered. */
  private async tell(
    body: Readonly<Record<string, unknown>>,
    keepalive = false,
  ): Promise<boolean> {
    try {
      const answer = await fetch(buddyNoticePath, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        keepalive,
      });
      return answer.ok;
    } catch {
      return false;
    }
  }

  /** Says to the Launchpad that Buddy's window is in view here, at once and
   * then on a beat, while it is and a sign is followed, and that it no
   * longer is the moment the person leaves it. */
  private followViewing(): void {
    const inView = this.signalSource !== null && this.windowInView();
    // The beat may miss one; the release is retried on the delivery pauses,
    // as the beat that would carry what this tab saw has stopped. That is
    // best effort: a release lost on every try lets the hold run out
    // (`buddyViewingHoldMs`, the accepted limit of #1235).
    const say = (viewing: boolean) => {
      this.viewingSeq += 1;
      const body = {
        viewing,
        tab: this.tab,
        seq: this.viewingSeq,
        ...(this.seenKey === null ? {} : { seen: this.seenKey }),
      };
      if (viewing) void this.tell(body);
      else void deliverBuddyNotice(() => this.tell(body, true));
    };
    if (inView && this.viewingTimer === null) {
      say(true);
      this.viewingTimer = setInterval(() => say(true), buddyViewingEveryMs);
    } else if (!inView && this.viewingTimer !== null) {
      clearInterval(this.viewingTimer);
      this.viewingTimer = null;
      say(false);
    }
  }

  /** The launcher's menu where Buddy GEN4's sign is followed and the
   * browser has notices: the Environment's choice, which the person can
   * always turn off and on here, and this origin's permission beside it. */
  private noticeMenu(): readonly BuddyMenuItem[] {
    if (this.signalSource === null) return [];
    const permission = notificationPermission();
    if (permission === null) return [];
    const copy = shellMessages(this.pageLang());
    const on = this.noticesChoice.current() === "on";
    const items: BuddyMenuItem[] = [
      Object.freeze({
        label: copy.buddyNotices,
        checked: on,
        disabled: false,
        select: () => {
          if (on) void this.noticesChoice.set("off");
          else void this.enableNotices();
        },
      }),
    ];
    // On, but the browser has not been asked on this origin yet.
    if (on && permission === "default")
      items.push(
        Object.freeze({
          label: copy.buddyNoticesAllow,
          checked: null,
          disabled: false,
          select: () => void this.enableNotices(),
        }),
      );
    if (permission === "denied")
      items.push(
        Object.freeze({
          label: copy.buddyNoticesBlocked,
          checked: null,
          disabled: true,
          select: () => {},
        }),
      );
    return items;
  }

  /** The person's click turns the notices on: the browser asks on this
   * origin where it has not, and the choice is on for the Environment. */
  private enableNotices(): Promise<boolean> {
    return enableBuddyNotices({
      ...browserNoticesSeams(browserStore()),
      choose: async (choice) => {
        if (!(await this.noticesChoice.set(choice)))
          throw new Error("The choice was not saved");
      },
    });
  }

  /** The launcher's click that opens Buddy's window asks the browser for
   * notices once on this origin, where the person met him and the choice is
   * on: the click is the gesture the browser needs. */
  private askNoticesOnce(): void {
    if (this.signalSource === null || (this.bubble?.windowShown() ?? true))
      return;
    // A page that sets `open` without the person's click: the browser would
    // refuse, and this origin would never ask again.
    if (navigator.userActivation?.isActive === false) return;
    // Greyed, he may only explain himself: no moment to ask for notices.
    if (this.bubble?.model()?.launcher.outOfReach != null) return;
    if (
      !shouldAskBuddyNotices({
        permission: notificationPermission(),
        choice: this.noticesChoice.known()
          ? this.noticesChoice.current()
          : null,
        asked: noticesAsked(),
        met:
          buddyMeeting(
            state.drawn(),
            this.origin(),
            this.getAttribute("lang"),
          ) === null,
      })
    )
      return;
    // Opening Buddy is no choice: the browser is asked, the choice stays.
    void enableBuddyNotices({
      ...browserNoticesSeams(browserStore()),
      choose: async () => undefined,
    });
  }

  /** The browser's notice of a change of the sign; its click brings this
   * tab forward with Buddy's window open. */
  private notice(signal: ShellBuddySignal): void {
    const copy = shellMessages(this.pageLang());
    const body =
      signal.state === "waiting"
        ? signal.request?.kind === "approval"
          ? copy.buddyNoticeApproval
          : copy.buddyNoticeQuestion
        : signal.state === "failed"
          ? copy.buddyNoticeFailed
          : copy.buddyNoticeAnswered;
    try {
      const icon = buddyAvatarSource(this.origin());
      const shown = new Notification(buddyName, {
        body,
        tag: "lazurio-buddy",
        ...(icon === null ? {} : { icon }),
      });
      shown.addEventListener("click", () => {
        window.focus();
        this.openWindow();
        shown.close();
      });
    } catch {}
  }

  private pageLang(): "cs" | "en" {
    const lang = this.getAttribute("lang");
    return lang === "cs" || lang === "en"
      ? lang
      : (state.drawn()?.locale ?? "en");
  }

  /** Once per page, when his picture failed: if his origin is reachable,
   * makes his session as the Osobní Prostředí's Launchpad would (F60's
   * addendum of 2026-12-10, A10). Not before Buddy's meeting. */
  private sessionChecked = false;
  private checkSession(): void {
    const origin = this.origin();
    if (this.sessionChecked || origin === null) return;
    if (this.bubble?.model()?.meeting != null) return;
    this.sessionChecked = true;
    void checkBuddySession({
      origin,
      href: location.href,
      topLevel: window.top === window,
      interacted: () => personActed(document, navigator, pageInteracted),
      fetch: (url, init) => fetch(url, init),
      memory: browserStore(),
      now: () => Date.now(),
      go: (url) => location.assign(url),
    }).then((outcome) => console.debug(`lazurio: Buddy's session ${outcome}`));
  }

  /** Buddy's origin while this is the page's bubble; none on Buddy's own
   * page, where no Buddy is drawn inside Buddy. */
  private origin(): string | null {
    return this.named()?.origin ?? null;
  }
  /** Buddy as the page's documents name him, for `origin`. */
  private named(): ShellBuddy | null {
    if (!this.isConnected || bubbleHost !== this || onBuddysOwnPage())
      return null;
    const drawn = state.drawn();
    if (drawn !== null) return drawn.buddy ?? null;
    // An Organization's Application has no shell document: Buddy's origin
    // comes from the person's verified account, only on a page its
    // deliverer named the Application's (plan B2 of #1554).
    return this.onApplication() ? (state.viewer()?.buddy ?? null) : null;
  }

  /** Whether this is an Organization's Application's page, as its origin and
   * its deliverer (`version="production"`) both say. */
  private onApplication(): boolean {
    return (
      this.getAttribute("version") === "production" &&
      buddyHostApplication(location.origin) !== null
    );
  }

  /** The page's events the frame needs, while it exists: its messages, and
   * what changes its context (the path, by the Navigation API where the
   * browser has it, else checked every second; the colour scheme). */
  private listenPage(): void {
    if (this.leavePage !== null) return;
    const changed = () => this.bubble?.changed();
    const receive = (event: MessageEvent) => this.bubble?.receive(event);
    window.addEventListener("message", receive);
    window.addEventListener("popstate", changed);
    const navigation = (window as unknown as { navigation?: EventTarget })
      .navigation;
    navigation?.addEventListener("currententrychange", changed);
    let path = location.pathname;
    const timer =
      navigation === undefined
        ? setInterval(() => {
            if (location.pathname === path) return;
            path = location.pathname;
            changed();
          }, 1_000)
        : undefined;
    document.addEventListener(environmentTheme.event, changed);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", changed);
    const observer = new MutationObserver(changed);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "class",
        "style",
        "data-theme",
        environmentTheme.appearance,
      ],
    });
    this.leavePage = () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("popstate", changed);
      navigation?.removeEventListener("currententrychange", changed);
      clearInterval(timer);
      document.removeEventListener(environmentTheme.event, changed);
      scheme.removeEventListener("change", changed);
      observer.disconnect();
    };
  }
}

/** Whether the nearest ancestor with an opaque background is dark (its
 * relative luminance below 0.4); none found is light. */
export function hostIsDark(start: Element): boolean {
  let node: Element | null = start.parentElement;
  while (node !== null) {
    const rgb = /rgba?\(([^)]+)\)/.exec(getComputedStyle(node).backgroundColor);
    const parts =
      rgb?.[1]
        ?.split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number) ?? [];
    const [r = 0, g = 0, b = 0, alpha = 1] = parts;
    if (parts.length >= 3 && alpha >= 0.9) return luminance(r, g, b) < 0.4;
    node = node.parentElement;
  }
  return false;
}

/** The relative luminance of an sRGB colour (WCAG). */
export function luminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The page's own document of a person, for Nová karta's frame: never the
 * signed-out one, which names no Environment. */
function personsDocument(): Shell | null {
  const local = state.local();
  return local !== null && local.schema === shellSchema ? local : null;
}

// The answer to a framed view of the Environment browser that asks how its
// Environment is named (F39's addendum of 2026-10-12): from the merged
// state, in the document's language, again whenever the state changes.
// Installed once per page, with the elements.
let answering = false;
function answerFramedViews(): void {
  if (answering) return;
  answering = true;
  const responder = createIdentityResponder({
    self: window,
    identity: (environment) => {
      const shell = state.drawn();
      return shell === null
        ? null
        : viewIdentity(shell, environment, shellMessages(shell.locale));
    },
    request: requestShell,
  });
  window.addEventListener("message", (event) => responder.receive(event));
  state.listen(() => responder.changed());
}

/** Defines the elements (once), declares the brand fonts, the design
 * system's tokens and the Environment theme in the document and answers
 * framed views of the Environment browser. The tokens, their mark and the
 * theme this origin remembers are declared synchronously, before anything
 * waits: `/.lazurio/shell.js` calls this as it evaluates, before the app's
 * own module runs (F36's addendum of 2026-10-18). */
export function defineShellElements(scriptUrl?: string): void {
  // Beside the script where it is a `/.lazurio/shell.js` on another origin
  // (a Module's app in DEV), on the page's own origin otherwise.
  installShellFonts(document, shellFontBaseOf(scriptUrl));
  installShellTokens(document);
  theme.start();
  watchEnvironmentTheme();
  // The document's theme even on a page that places no element.
  requestDocument();
  if (!customElements.get("lazurio-rail"))
    customElements.define("lazurio-rail", LazurioRail);
  // Before the column head, which places it.
  if (!customElements.get("lazurio-product"))
    customElements.define("lazurio-product", LazurioProduct);
  if (!customElements.get("lazurio-column-head"))
    customElements.define("lazurio-column-head", LazurioColumnHead);
  if (!customElements.get("lazurio-new-tab"))
    customElements.define(
      "lazurio-new-tab",
      newTabElement({
        shell: personsDocument,
        listen: (changed) => state.listen(changed),
        request: requestDocument,
      }),
    );
  if (!customElements.get("lazurio-screen"))
    customElements.define(
      "lazurio-screen",
      screenElement({
        shell: personsDocument,
        listen: (changed) => state.listen(changed),
        request: requestDocument,
        reread: readDocumentAgain,
      }),
    );
  if (!customElements.get("lazurio-buddy"))
    customElements.define("lazurio-buddy", LazurioBuddy);
  if (!customElements.get("lazurio-environment"))
    customElements.define(
      "lazurio-environment",
      class extends environmentElement({
        identity: (environment, lang, space) => {
          const shell = state.drawn();
          return shell === null
            ? null
            : elementIdentity(shell, environment, lang, space);
        },
        listen: (changed) => state.listen(changed),
        request: requestShell,
      }) {
        constructor() {
          super();
          this.shadowRoot?.adoptedStyleSheets.push(phoneName);
        }
      },
    );
  if (!customElements.get("lazurio-tools"))
    customElements.define("lazurio-tools", LazurioTools);
  if (!customElements.get("lazurio-profile"))
    customElements.define("lazurio-profile", LazurioProfile);
  answerFramedViews();
}
