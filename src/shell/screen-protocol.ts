import { surfaceLanguageOf } from "../browser/contract/pure";
import { currentEnvironment, type Shell } from "./contract";
import { launchpadPageUrl, themeValue } from "./new-tab-protocol";

// A screen of the Platform inside an app of the Environment (F36's addendum
// of 2026-12-26): the messages between the shell element `<lazurio-screen>`
// (screen-element.ts), which Chat and Bots place in their main area, and the
// Launchpad's page of that screen (`/screen/<name>`), which the element
// frames. The page keeps the data, the access checks and what it draws; the
// app keeps the address, the history and the way back. A place inside the
// screen is one string, `at`, whose meaning only the page knows. Pure: no
// DOM, shared by the element, the pages and their tests.
//
//   element → page: {type: "lazurio-screen:hello"}
//                   {type: "lazurio-screen:host", at, lang, dark, theme,
//                    compose?, phone?, fit?}
//   page → element: {type: "lazurio-screen:ready", version}
//                   {type: "lazurio-screen:navigate", at}
//                   {type: "lazurio-screen:close"}
//                   {type: "lazurio-screen:compose", text}
//                   {type: "lazurio-screen:changed"}
//                   {type: "lazurio-screen:height", height}
//                   {type: "lazurio-screen:unavailable"}
//
// `compose` asks the app to open a new conversation with a text ready in its
// field. The app only prepares it: the person sends it. A page asks only an
// app that said it can (`compose: true` of `host`), and says nothing but the
// text: no project, no model, no path.
//
// `changed` says that the page saved something the Environment's document
// tells every app, its theme or its language. The element then reads that
// document again, as it does when the app is shown again, and the app hears
// of a new theme and language the way it always does.
//
// `height` says how tall what the page shows is. The element takes it only
// where the app asked it to fit (`fit: true` of `host`).
//
// No message carries a session, a token, an address outside the screen or
// anything of the app's own content.

/** The screens an app may place. */
export const screenNames = [
  "files",
  "apps",
  "connections",
  "settings",
] as const;
export type ScreenName = (typeof screenNames)[number];

export const screenNameOf = (value: unknown): ScreenName | null =>
  screenNames.find((name) => name === value) ?? null;

/** The sections of the screen `settings`, by the place each one is. */
export const settingsSections = [
  "account",
  "agents",
  "devices",
  "environment",
  "skills",
  "start",
  "theme",
  "vault",
] as const;
export type SettingsSectionName = (typeof settingsSections)[number];

/** Those with something in them for the current Environment, for the app's
 * own list: skills belong to an Organization or to the person of a Personal
 * Environment. */
export function settingsSectionsOf(
  shell: Shell | null,
): readonly SettingsSectionName[] {
  const here = shell === null ? null : currentEnvironment(shell);
  const skills =
    here !== null &&
    (here.kind === "personal" || here.organizations.length > 0);
  return settingsSections.filter((name) => name !== "skills" || skills);
}

/** Where the Launchpad serves a screen. */
export const screenPagePath = (name: ScreenName) => `/screen/${name}`;
export const screenPagePaths: readonly string[] =
  screenNames.map(screenPagePath);

/** The screens with a step page (F36's addendum of 2026-12-29): one sign-in,
 * consent, key or removal of the screen, in a tab of its own and never in a
 * frame. `at` says which one, as the screen's page reads it: never a secret
 * and never how it went. */
export const stepNames = [
  "connections",
  "settings",
] as const satisfies readonly ScreenName[];
export type StepName = (typeof stepNames)[number];

/** Where the Launchpad serves a screen's step page. */
export const stepPagePath = (name: StepName) => `/step/${name}`;
export const stepPagePaths: readonly string[] = stepNames.map(stepPagePath);

/** The address of one step. */
export const stepUrl = (name: StepName, at: string) =>
  `${stepPagePath(name)}?at=${encodeURIComponent(at)}`;

/** The address of a page of the Launchpad's own that is meant itself: a
 * plain one leads to its place in Chat (chat-pages.ts), and a query stays. */
export const ownPage = (path: string) => `${path}?launchpad`;

/** The protocol's version, which the page says with `ready`. An app's tab
 * keeps the element it loaded while the Launchpad may already serve the page
 * of a newer release. Added members keep it; a page of another version is
 * not shown. */
export const screenVersion = 1;

export const screenMessage = Object.freeze({
  hello: "lazurio-screen:hello",
  host: "lazurio-screen:host",
  ready: "lazurio-screen:ready",
  navigate: "lazurio-screen:navigate",
  close: "lazurio-screen:close",
  compose: "lazurio-screen:compose",
  changed: "lazurio-screen:changed",
  height: "lazurio-screen:height",
  unavailable: "lazurio-screen:unavailable",
});

const maxPlace = 8192;
const maxText = 16_384;
const maxHeight = 10_000;

/** What an app says of itself with an attribute that is there or not, and
 * the element to its page with `true` or nothing:
 *
 * - `compose`: it opens a new conversation with a text it is given.
 * - `phone`: it shows itself as on a phone. The page cannot tell it: its
 *   frame is narrower than the window around the app.
 * - `fit`: the screen is one part of a page of the app. It has no margins and
 *   no scrolling of its own, and the element is as tall as what it shows.
 *   Only Settings can be one (`screenFits`). */
export const screenHostFlags = ["compose", "phone", "fit"] as const;
export type ScreenHostFlag = (typeof screenHostFlags)[number];

/** Whether the screen can be one part of a page of the app (`fit`): Settings,
 * whose sections stand among the app's own. Any other fills the place it is
 * given and scrolls by itself, as without the attribute, and its page never
 * hears of it. */
export const screenFits = (name: ScreenName | null): boolean =>
  name === "settings";

type ScreenHostFlags = Readonly<Partial<Record<ScreenHostFlag, true>>>;

const hostFlags = (has: (flag: ScreenHostFlag) => boolean): ScreenHostFlags =>
  Object.fromEntries(
    screenHostFlags.filter(has).map((flag) => [flag, true as const]),
  );

/** What a screen takes over of Chat's look, by the names it has in both: the
 * screen is drawn with the same components and stylesheet as Chat
 * (apps/web), so Chat's colours, contrast and text size are all it needs to
 * look like a part of it. Custom properties but the last, which is the
 * document's own. */
export const screenThemeRoles = [
  "--background",
  "--app-chrome-background",
  "--surface-raised",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted",
  "--muted-foreground",
  "--placeholder",
  "--secondary-label",
  "--icon-muted",
  "--accent",
  "--accent-foreground",
  "--error",
  "--error-foreground",
  "--error-surface",
  "--destructive",
  "--destructive-foreground",
  "--border",
  "--input",
  "--ring",
  "--sidebar",
  "--info",
  "--info-foreground",
  "--success",
  "--success-foreground",
  "--warning",
  "--warning-foreground",
  "--warning-surface",
  "--update",
  "--update-foreground",
  "--code-background",
  "--code-foreground",
  "--appearance-contrast-base",
  "--appearance-contrast-boost",
  "--appearance-contrast-border-boost",
  "--appearance-contrast-target",
  // Lazurio's neutral look: absent where Chat wears another theme.
  "--lazurio-button",
  "--lazurio-button-hover",
  "font-size",
] as const;
export type ScreenTheme = Readonly<
  Partial<Record<(typeof screenThemeRoles)[number], string>>
>;

/** The roles `read` gives a safe value for (`themeValue`: a colour, a name
 * or a number with its unit, nothing that could load anything). A role
 * without one keeps the screen's own. */
function screenTheme(read: (role: string) => unknown): ScreenTheme {
  const theme: Partial<Record<string, string>> = {};
  for (const role of screenThemeRoles) {
    const value = themeValue(read(role));
    if (value !== null) theme[role] = value;
  }
  return theme;
}

/** A place inside a screen: text without control characters; the empty one
 * is where the screen starts. Null for anything else. */
export function screenPlace(value: unknown): string | null {
  if (typeof value !== "string" || value.length > maxPlace) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refused here
  return /[\u0000-\u001f\u007f]/.test(value) ? null : value;
}

/** A text for a new conversation: some, of a bounded length, and of ASCII's
 * control characters only line breaks and tabs. Null for anything else. */
export function screenText(value: unknown): string | null {
  if (typeof value !== "string" || value === "" || value.length > maxText)
    return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refused here
  return /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value) ? null : value;
}

export type ScreenHostMessage = Readonly<{
  type: typeof screenMessage.host;
  at: string;
  lang: "cs" | "en";
  /** Whether the app shows itself dark. */
  dark: boolean;
  theme: ScreenTheme;
}> &
  ScreenHostFlags;

export type ScreenPageMessage =
  | Readonly<{ type: typeof screenMessage.ready; version: number }>
  | Readonly<{ type: typeof screenMessage.navigate; at: string }>
  | Readonly<{ type: typeof screenMessage.close }>
  | Readonly<{ type: typeof screenMessage.compose; text: string }>
  | Readonly<{ type: typeof screenMessage.changed }>
  | Readonly<{ type: typeof screenMessage.height; height: number }>
  | Readonly<{ type: typeof screenMessage.unavailable }>;

type Data = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Data =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A message of a screen's page, or null for anything else. */
export function parseScreenPageMessage(
  value: unknown,
): ScreenPageMessage | null {
  if (!isRecord(value)) return null;
  switch (value.type) {
    case screenMessage.ready:
      return typeof value.version === "number"
        ? { type: screenMessage.ready, version: value.version }
        : null;
    case screenMessage.navigate: {
      const at = screenPlace(value.at);
      return at === null ? null : { type: screenMessage.navigate, at };
    }
    case screenMessage.close:
      return { type: screenMessage.close };
    case screenMessage.compose: {
      const text = screenText(value.text);
      return text === null ? null : { type: screenMessage.compose, text };
    }
    case screenMessage.changed:
      return { type: screenMessage.changed };
    case screenMessage.height: {
      const { height } = value;
      return typeof height === "number" && height > 0 && height <= maxHeight
        ? { type: screenMessage.height, height }
        : null;
    }
    case screenMessage.unavailable:
      return { type: screenMessage.unavailable };
    default:
      return null;
  }
}

/** The element's message, or null for anything else. */
export function parseScreenHostMessage(
  value: unknown,
): ScreenHostMessage | null {
  if (!isRecord(value) || value.type !== screenMessage.host) return null;
  const at = screenPlace(value.at);
  const lang = surfaceLanguageOf(value.lang);
  const { theme } = value;
  if (
    at === null ||
    lang === null ||
    !isRecord(theme) ||
    typeof value.dark !== "boolean"
  )
    return null;
  return {
    type: screenMessage.host,
    at,
    lang,
    dark: value.dark,
    theme: screenTheme((role) => theme[role]),
    ...hostFlags((flag) => value[flag] === true),
  };
}

/** The element's side: only its own frame's window on the page's origin. */
export function acceptScreenPageMessage(
  event: Readonly<{ data: unknown; origin: string; fromFrame: boolean }>,
  pageOrigin: string | null,
): ScreenPageMessage | null {
  if (!event.fromFrame || pageOrigin === null || event.origin !== pageOrigin)
    return null;
  return parseScreenPageMessage(event.data);
}

/** The page's side: only its parent on an origin that may place it. */
export function acceptScreenHostMessage(
  event: Readonly<{ data: unknown; origin: string; fromParent: boolean }>,
  origins: readonly string[],
): ScreenHostMessage | "hello" | null {
  if (!event.fromParent || !origins.includes(event.origin)) return null;
  if (isRecord(event.data) && event.data.type === screenMessage.hello)
    return "hello";
  return parseScreenHostMessage(event.data);
}

const appOrigin = (address: string | null, pageOrigin: string) => {
  if (!address) return null;
  try {
    return new URL(address, pageOrigin).origin;
  } catch {
    return null;
  }
};

/** The Chat of the page's own Environment, null where it has none. */
export const screenChatOrigin = (
  shell: Shell | null,
  pageOrigin: string,
): string | null =>
  appOrigin(
    (shell === null ? null : currentEnvironment(shell)?.apps.chat) ?? null,
    pageOrigin,
  );

/** The origins that may place a screen: the Chat and the Bots of the page's
 * own Environment (0268 point 3), the ones the page's `frame-ancestors` names
 * (`screenPageHeaders`). Nová karta's list is wider and covers it alone. */
export function screenHostOrigins(
  shell: Shell | null,
  pageOrigin: string,
): readonly string[] {
  const apps = shell === null ? undefined : currentEnvironment(shell)?.apps;
  if (apps === undefined) return [];
  return [apps.chat, apps.automate]
    .map((address) => appOrigin(address, pageOrigin))
    .filter((origin) => origin !== null);
}

/** Where the element frames a screen: on the origin of the current
 * Environment's `apps`. */
export const screenFrameSource = (
  shell: Shell | null,
  base: string,
  name: ScreenName,
): URL | null => launchpadPageUrl(shell, base, screenPagePath(name));

/** What the element says to its page: the place, the language, whether the
 * app is dark, its look as it holds on the element and what the app says of
 * itself (`screenHostFlags`). */
export function screenHostMessageOf(
  input: Readonly<{
    /** Null for a screen this release does not have. */
    screen: ScreenName | null;
    at: string | null;
    lang: string | null;
    /** The shell document's language, when the element has no `lang`. */
    locale: "cs" | "en";
    dark: boolean;
    /** Whether the element has the attribute. */
    has: (flag: ScreenHostFlag) => boolean;
    role: (name: string) => string;
  }>,
): ScreenHostMessage {
  return {
    type: screenMessage.host,
    at: screenPlace(input.at) ?? "",
    lang: surfaceLanguageOf(input.lang) ?? input.locale,
    dark: input.dark,
    theme: screenTheme(input.role),
    ...hostFlags(
      (flag) => input.has(flag) && (flag !== "fit" || screenFits(input.screen)),
    ),
  };
}

/** Whether a computed `color-scheme` is dark: `dark`, or both where the
 * device is dark. */
export const isDarkScheme = (scheme: string, deviceDark: boolean): boolean =>
  /\bdark\b/.test(scheme) && (!/\blight\b/.test(scheme) || deviceDark);

export type HostScreens = Readonly<Partial<Record<ScreenName, string>>>;

/** The screens a host draws itself and their addresses on its own origin
 * (`screens` of `<lazurio-tools>` and `<lazurio-profile>`, JSON):
 * `{"files": "/lazurio/files"}`. An unknown name or an address that is no
 * path of the page's origin is left out, so its link keeps the Launchpad's
 * address. */
export function parseHostScreens(value: string | null): HostScreens {
  if (value === null) return {};
  let read: unknown;
  try {
    read = JSON.parse(value);
  } catch {
    return {};
  }
  if (!isRecord(read)) return {};
  const screens: Partial<Record<ScreenName, string>> = {};
  for (const name of screenNames) {
    const path = read[name];
    if (typeof path === "string" && /^\/(?![/\\])[^\s\\]*$/.test(path))
      screens[name] = path;
  }
  return screens;
}
