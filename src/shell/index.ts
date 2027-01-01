import { defineShellElements } from "./elements";

// The entry of `/.lazurio/shell.js` (decision F36): the script an app of the
// Environment loads to get the Lazurio rail and app switch. It defines the
// elements and declares in the app's document only the brand fonts and the
// design system's tokens with their mark (F36's addendum of 2026-10-13) and
// the Environment's theme over them (F36's addendum of 2026-10-18), the
// tokens and the theme this origin remembers synchronously as it evaluates;
// without it the elements stay undefined and the app is unchanged. A host
// that provides the documents itself
// (`<html data-lazurio-shell="host">`, and since F36's addendum of
// 2026-10-05 `<html data-lazurio-account="host">`) parses them with the same
// parsers and hands them over; with nobody signed in it hands over the
// signed-out document (`parseShellSignedOut`, F36's addendum of 2026-10-06)
// with the same `provideShell`. A page that takes part in the guide hands
// over its explanations with `provideGuides` (decision F56). An app can
// follow the local document's language with `subscribeAppsLocale`, and a Chat
// with its own left panel whether the shell draws in it with
// `subscribePanel` (F36's addendum of 2026-12-23). Bots follow where their
// Chat is with `subscribeBotsChat`. These
// exports are part of interface v1 (`interface.ts`).
export {
  parseShell,
  parseShellAccount,
  parseShellSignedOut,
} from "./contract";
export {
  provideAccount,
  provideGuides,
  provideShell,
  subscribeAppsLocale,
  subscribeBotsChat,
  subscribePanel,
} from "./elements";

// The script's own address: its fonts are beside it (fonts.ts).
defineShellElements(import.meta.url);
