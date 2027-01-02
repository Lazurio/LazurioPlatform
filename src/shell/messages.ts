import { type ShellEnvironmentKind, shellEnvironmentKinds } from "./contract";
import { type KindLocale, kindLabel, kindName, kindShort } from "./kind-name";

// The words of the shell elements, in the two languages of the Launchpad, in
// its tone (decision F16 naming: Environment, never Machine or VM). The
// elements live in other apps too (the forks), so they carry their own words
// rather than the Launchpad's catalogue. A label of the rail is the item's
// name alone (F36's addendum of 2026-10-16): no line about how many
// Environments a space has, which one was last, or what a click does. The
// kinds are three, and your own computer has none (decision F28's addendum of
// 2026-10-18, kind-name.ts); a text about the Environment the page is in
// names its kind through the tokens of `inKind` ({tomto}, {this}).

export type ShellCopy = Readonly<{
  rail: string;
  dashboard: string;
  jump: string;
  personal: string;
  addOrganization: string;
  account: string;
  /** The two entries of the account's menu where the document names a
   * sign-out (F36's addendum of 2026-10-16). */
  accountSettings: string;
  signOut: string;
  /** Chat's own panel (F36's addendum of 2026-12-23): its tools, named as
   * the Launchpad names those pages, the profile and its entries. */
  tools: string;
  files: string;
  integrations: string;
  profile: string;
  /** The head of the profile's menu, which opens the list of Environments,
   * and who is signed in, both for a screen reader (F36's addendum of
   * 2027-01-01). */
  switchEnvironment: string;
  signedInAs: string;
  /** A newer Lazurio of the Environment (F36's addendum of 2026-12-29): what
   * a press on the notice does, what puts it away, and what its dot at the
   * profile says. */
  updateOpen: string;
  updateLater: string;
  updateWaits: string;
  /** The name of an Environment without its own name, by kind: an
   * automated one is Pracovní, your own computer Váš počítač. */
  names: Readonly<Record<ShellEnvironmentKind, string>>;
  /** The kind on an Environment's second line, left out where the name
   * already says it (root decision 0170 addendum 2026-10-15; the brand
   * voice, "Druh Prostředí stačí"): Osobní, Pracovní or Týmové, and on your
   * own computer, which has no kind, Váš počítač. */
  kinds: Readonly<Record<ShellEnvironmentKind, string>>;
  /** The kind as a label, under a name that does not say it: Osobní,
   * Pracovní or Týmové Prostředí, Váš počítač (the column head and a Team's
   * line in the switcher, F36's addendum of 2026-11-03). */
  kindLabels: Readonly<Record<ShellEnvironmentKind, string>>;
  /** The headings of an Organization's Environments in the switcher (F36's
   * addendum of 2026-11-03): the people they are assigned to, the Teams,
   * and the Organization's own (server services, automations). */
  groups: Readonly<{ people: string; teams: string; organization: string }>;
  /** A work Environment assigned to someone other than the viewer. */
  assignedTo: string;
  /** An Environment known not to run. */
  offline: string;
  pick: string;
  /** The gear beside the picker, by the kind it opens the Settings of
   * ("Nastavení Týmového Prostředí", the prototype's `SettingsGear`). */
  settings: Readonly<Record<ShellEnvironmentKind, string>>;
  /** The gear on an Organization's Dashboard (F36's addendum of
   * 2026-10-05). */
  organizationSettings: string;
  switcher: string;
  searchIn: string;
  searchAll: string;
  organizationDashboard: string;
  here: string;
  noEnvironment: string;
  nothing: string;
  widen: string;
  choose: string;
  go: string;
  close: string;
  /** The switch's name, with a token of `inKind`. */
  switchLabel: string;
  chat: string;
  apps: string;
  automate: string;
  /** The products of the switch Lazurio Chat · Lazurio Bots
   * (`<lazurio-product>`), the name of its button and of its menu, and of
   * the name alone, which is the link home. */
  products: Readonly<{ chat: string; automate: string }>;
  productSwitch: string;
  productMenu: string;
  productHome: string;
  /** A missing app's title, with a token of `inKind`. */
  chatMissing: string;
  automateMissing: string;
  /** The quiet prompt under the switch while the Environment lacks a basic
   * (root decision 0201 point 2): "{done}" of "{total}" done. */
  setupPrompt: string;
  /** The quiet notice of the column head on a public Environment (root
   * decision 0204 point 4, decision F55 and its addendum of 2026-10-20): two
   * sentences, with a token of `inKind`, that say only what is true there:
   * it may be wiped or set up again at any time (no nightly reset is
   * promised), a visitor who signs in to an own account signs out after use,
   * and GitHub sign-in is not available (root decision 0191 point 39). */
  publicNotice: string;
  /** The link after it: the terms for trying Lazurio, the page in this
   * language on lazurio.ai. */
  publicTerms: string;
  publicTermsUrl: string;
  /** The rail on a host's page with nobody signed in (F36's addendum of
   * 2026-10-06): its accessible name, and the key's name and label. */
  signedOutRail: string;
  signIn: string;
  /** The guide's card (decision F56): the step on, the last step, the way
   * out, the answer while Začínáme wants attention, the invitation at the
   * end of an explanation about Buddy for a person without one, and the
   * neutral guide's name for assistive technology; the link to an
   * explanation's documentation at its last step (F56's addendum of
   * 2026-10-18). */
  guideNext: string;
  guideDone: string;
  guideClose: string;
  guideBusy: string;
  guideInvite: string;
  guideName: string;
  guideDocs: string;
  /** Buddy's bubble before the person met him (decision F60's addendum of
   * 2026-10-26; prototypes-lazurio's `windowIntro`): the launcher's name
   * with his "1", his hello and the one thing he needs, and its action, in
   * his own words. Before anyone chose ty or vy he says vy, as Lazurio does
   * (root decision 0199); his name is not known here, so he is "your
   * Buddy". The window's close button. */
  buddyNew: string;
  /** The sign by Buddy GEN4's avatar, in words for assistive technology. */
  buddyWaiting: string;
  buddyFailed: string;
  buddyAnswered: string;
  buddyUnavailable: string;
  /** The launcher's menu (right click, long press, the menu key) and the
   * browser's notices of Buddy GEN4's sign. */
  buddyNotices: string;
  buddyNoticesBlocked: string;
  buddyNoticesAllow: string;
  buddyNoticeQuestion: string;
  buddyNoticeApproval: string;
  buddyNoticeFailed: string;
  buddyNoticeAnswered: string;
  buddyHello: string;
  buddyNeedsMeeting: string;
  buddyMeet: string;
  buddyClose: string;
  /** Buddy greyed where he does not reach the page (F60's addendum of
   * 2026-12-30), for another network (`buddyAway…`) and for no answer
   * (`buddySilent…`): the launcher's name, and the explanation's title,
   * text and what "More information" unfolds; its button to try again. */
  buddyAwayLabel: string;
  buddyAwayTitle: string;
  buddyAwayText: string;
  buddyAwayMore: string;
  buddySilentLabel: string;
  buddySilentTitle: string;
  buddySilentText: string;
  buddySilentMore: string;
  buddyMore: string;
  buddyRetry: string;
  buddyRetrying: string;
}>;

/** One word per kind of `lazurio.shell.v1`. */
function byKind(
  word: (kind: ShellEnvironmentKind) => string,
): Readonly<Record<ShellEnvironmentKind, string>> {
  return Object.freeze(
    Object.fromEntries(shellEnvironmentKinds.map((kind) => [kind, word(kind)])),
  ) as Readonly<Record<ShellEnvironmentKind, string>>;
}

// Names, the same in both languages.
const products = Object.freeze({
  chat: "Lazurio Chat",
  automate: "Lazurio Bots",
});

const en: ShellCopy = {
  rail: "Organizations",
  dashboard: "Dashboard",
  jump: "Go to an Environment",
  personal: "Personal",
  addOrganization: "Add an Organization",
  account: "Lazurio account",
  accountSettings: "Account settings",
  signOut: "Sign out",
  tools: "Tools",
  files: "Files",
  integrations: "Integrations",
  profile: "Profile",
  switchEnvironment: "Switch Environment",
  signedInAs: "signed in as {login}",
  updateOpen: "See the update",
  updateLater: "Later",
  updateWaits: "A new version is waiting: Lazurio {version}",
  names: byKind((kind) => kindShort(kind, "en")),
  kinds: byKind((kind) => kindShort(kind, "en")),
  kindLabels: byKind((kind) => kindLabel(kind, "en")),
  groups: { people: "People", teams: "Teams", organization: "Organization" },
  assignedTo: "assigned to {login}",
  offline: "offline",
  pick: "{name}, switch Environment",
  settings: byKind((kind) =>
    kind === "workstation"
      ? "Settings of your computer"
      : `${kindLabel(kind, "en")} Settings`,
  ),
  organizationSettings: "Organization Settings",
  switcher: "Go to an Environment",
  searchIn: "Search in {name}…",
  searchAll: "Environment or Organization…",
  organizationDashboard: "Organization Dashboard",
  here: "you are here",
  noEnvironment: "You have no Environment here.",
  nothing: "Nothing like that here.",
  widen: "All Organizations",
  choose: "choose",
  go: "go",
  close: "close",
  switchLabel: "Apps of {this}",
  chat: "Chat",
  apps: "Apps",
  automate: "Automate",
  products,
  productSwitch: "{name}, switch",
  productMenu: "Lazurio",
  productHome: "{name} · Home",
  chatMissing: "Chat does not run {in this}",
  automateMissing: "Automate does not run {in this}",
  setupPrompt: "Finish setting up ({done} of {total})",
  publicNotice:
    "{This} is public and shared and can be wiped or deployed again at any time. If you sign in to your own account, sign out after use, because others see what you leave behind; GitHub sign-in is not available here.",
  publicTerms: "Terms for trying Lazurio",
  publicTermsUrl: "https://lazurio.ai/try/terms/",
  signedOutRail: "Lazurio",
  signIn: "Sign in with your Lazurio account",
  guideNext: "Next",
  guideDone: "Got it",
  guideClose: "Close",
  guideBusy: "Finish Getting started first",
  guideInvite: "Get your Buddy",
  guideName: "Lazurio guide",
  guideDocs: "Documentation",
  buddyNew: "Buddy, 1 new message",
  buddyWaiting: "Buddy is waiting for you",
  buddyFailed: "Buddy: something went wrong",
  buddyAnswered: "Buddy has answered",
  buddyUnavailable: "Buddy cannot be reached right now",
  buddyNotices: "Show notifications",
  buddyNoticesBlocked: "The browser blocks notifications",
  buddyNoticesAllow: "Allow notifications in the browser",
  buddyNoticeQuestion: "Buddy has a question for you.",
  buddyNoticeApproval: "Buddy is waiting for your approval.",
  buddyNoticeFailed: "Something went wrong. Have a look at Buddy.",
  buddyNoticeAnswered: "Buddy has answered.",
  buddyHello: "Hi, I'm your Buddy.",
  buddyNeedsMeeting:
    "Let's get to know each other, so I know what to call you.",
  buddyMeet: "Meet Buddy",
  buddyClose: "Close",
  buddyAwayLabel: "Buddy cannot reach this page, more information",
  buddyAwayTitle: "Buddy cannot reach this page",
  buddyAwayText:
    "This Organization has its own separate network. So Buddy does not see what you have open here and cannot help you with it.",
  buddyAwayMore:
    "Buddy runs in your Personal Environment and reaches only its network. The separation protects the data of both sides and is not a fault.",
  buddySilentLabel: "Buddy is not answering right now, try again",
  buddySilentTitle: "Buddy is not answering right now",
  buddySilentText:
    "Your Personal Environment may be off, or this device may not reach it.",
  buddySilentMore:
    "Buddy runs in your Personal Environment. Check that this device is connected to its network and that you are signed in to it in this browser.",
  buddyMore: "More information",
  buddyRetry: "Try again",
  buddyRetrying: "Trying…",
};

const cs: ShellCopy = {
  rail: "Organizace",
  dashboard: "Přehled",
  jump: "Přejít na Prostředí",
  personal: "Buddy",
  addOrganization: "Přidat organizaci",
  account: "Lazurio účet",
  accountSettings: "Nastavení účtu",
  signOut: "Odhlásit",
  tools: "Nástroje",
  files: "Soubory",
  integrations: "Napojení",
  profile: "Profil",
  switchEnvironment: "Přepnout Prostředí",
  signedInAs: "přihlášený účet {login}",
  updateOpen: "Zobrazit aktualizaci",
  updateLater: "Později",
  updateWaits: "Čeká nová verze: Lazurio {version}",
  // The personal Environment is Buddy in the rail and the picker (root
  // decision 0207 point 1); in a sentence its kind stays Osobní.
  names: byKind((kind) =>
    kind === "personal" ? "Buddy" : kindShort(kind, "cs"),
  ),
  kinds: byKind((kind) => kindShort(kind, "cs")),
  kindLabels: byKind((kind) => kindLabel(kind, "cs")),
  groups: { people: "Lidé", teams: "Týmy", organization: "Organizace" },
  assignedTo: "přiřazeno {login}",
  offline: "offline",
  pick: "{name}, přepnout Prostředí",
  settings: byKind((kind) => `Nastavení ${kindName(kind, { case: "gen" })}`),
  organizationSettings: "Nastavení Organizace",
  switcher: "Přejít na Prostředí",
  searchIn: "Hledat v {name}…",
  searchAll: "Prostředí nebo Organizace…",
  organizationDashboard: "Přehled Organizace",
  here: "tady jste",
  noEnvironment: "Tady nemáte žádné Prostředí.",
  nothing: "Nic takového tu není.",
  widen: "Všechny Organizace",
  choose: "vybrat",
  go: "přejít",
  close: "zavřít",
  switchLabel: "Aplikace {tohoto}",
  chat: "Chat",
  apps: "Aplikace",
  automate: "Automatizace",
  products,
  productSwitch: "{name}, přepnout",
  productMenu: "Lazurio",
  productHome: "{name} · Domů",
  chatMissing: "Chat {v tomto} neběží",
  automateMissing: "Automatizace {v tomto} neběží",
  setupPrompt: "Dokončit nastavení ({done} ze {total})",
  publicNotice:
    "{Toto} je veřejné a sdílené a kdykoli se může smazat nebo založit znovu. Když se přihlásíte ke svému účtu, po použití se odhlaste, protože ostatní vidí, co tu necháte; ke GitHubu se tu přihlásit nejde.",
  publicTerms: "Podmínky vyzkoušení Lazuria",
  publicTermsUrl: "https://lazurio.ai/cs/vyzkouset/podminky/",
  signedOutRail: "Lazurio",
  signIn: "Přihlásit Lazurio účtem",
  guideNext: "Další",
  guideDone: "Rozumím",
  guideClose: "Ukončit",
  guideBusy: "Nejdřív dokončete Začínáme",
  guideInvite: "Založte si Buddyho",
  guideName: "Průvodce Lazuriem",
  guideDocs: "Dokumentace",
  buddyNew: "Buddy, 1 nová zpráva",
  buddyWaiting: "Buddy na vás čeká",
  buddyFailed: "Buddy: něco se nepovedlo",
  buddyAnswered: "Buddy odpověděl",
  buddyUnavailable: "Buddy teď není dostupný",
  buddyNotices: "Zobrazovat oznámení",
  buddyNoticesBlocked: "Oznámení prohlížeč blokuje",
  buddyNoticesAllow: "Povolit oznámení v prohlížeči",
  buddyNoticeQuestion: "Buddy se vás na něco ptá.",
  buddyNoticeApproval: "Buddy čeká na vaše svolení.",
  buddyNoticeFailed: "Něco se nepovedlo. Podívejte se k Buddymu.",
  buddyNoticeAnswered: "Buddy odpověděl.",
  buddyHello: "Ahoj, já jsem váš Buddy.",
  buddyNeedsMeeting: "Pojďme se seznámit, ať vím, jak vám mám říkat.",
  buddyMeet: "Seznámit se",
  buddyClose: "Zavřít",
  buddyAwayLabel: "Buddy sem nedosáhne, více informací",
  buddyAwayTitle: "Buddy sem nedosáhne",
  buddyAwayText:
    "Tato Organizace má vlastní oddělenou síť. Buddy proto nevidí, co tu máte otevřené, a nemůže vám tady pomoct.",
  buddyAwayMore:
    "Buddy běží ve vašem Osobním Prostředí a dostane se jen do jeho sítě. Oddělení chrání data obou stran a není to porucha.",
  buddySilentLabel: "Buddy teď neodpovídá, zkusit znovu",
  buddySilentTitle: "Buddy teď neodpovídá",
  buddySilentText:
    "Vaše Osobní Prostředí může být vypnuté, nebo se k němu toto zařízení nedostane.",
  buddySilentMore:
    "Buddy běží ve vašem Osobním Prostředí. Zkontrolujte, že je toto zařízení připojené do jeho sítě a že v tomto prohlížeči platí vaše přihlášení.",
  buddyMore: "Více informací",
  buddyRetry: "Zkusit znovu",
  buddyRetrying: "Zkouším…",
};

export const shellMessages = (locale: KindLocale): ShellCopy =>
  locale === "cs" ? cs : en;

/** Czech typesetting of Buddy's lines on screen (the prototype's
 * `keepTogether`, prototypes-lazurio #92): a one-letter word (k, s, v, z, o,
 * u, a, i) never ends a line, so "přihlaste mě k ChatGPT" keeps "k" with
 * "ChatGPT". The texts themselves keep plain spaces. */
export const keepTogether = (text: string): string =>
  text.replace(/(?<=(?:^|\s)[ksvzouai]) /giu, "\u00a0");

/** `{name}` style placeholders filled with plain text. */
export const fillShell = (
  template: string,
  values: Readonly<Record<string, string | number>>,
): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : whole,
  );
