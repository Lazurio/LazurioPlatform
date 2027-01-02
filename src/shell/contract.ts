// The data contract of the Lazurio shell (decision F36 and its addendum of
// 2026-10-04): `lazurio.shell.v1`, the document the Launchpad serves at
// `/.lazurio/shell.json` on the Environment's origin and the elements of
// `/.lazurio/shell.js` draw. It names the Environment the page is served
// from, the other Environments the person may enter, their Organizations
// with their Dashboards, and the addresses of the apps. Today the Launchpad
// knows one Environment, its own; the Dashboard fills the others later
// through the Lazurio account, in this same shape, so the elements do not
// change. Pure: no DOM and no I/O, shared by the producer, the page and the
// elements.
//
// Additive only (F36's addendum of 2026-10-05): a host page that is no
// Environment's (the Dashboard) produces `lazurio.shell.v1` and
// `lazurio.account.v1` itself while it pins one release's library, so a
// release never removes, renames or narrows a member of either document.
// It may add members and accept what it refused before; a change that
// would break a v1 document is that document's v2 (`lazurio.shell.v2`,
// `lazurio.account.v2`), decided and announced first. This ends "changed in
// place" of the Organization-rail addendum. A host page with nobody signed in
// has a third document of its own, `lazurio.shell-signed-out.v1` (below,
// F36's addendum of 2026-10-06), under the same rule.

import {
  environmentIdOf as environmentIdOfOrigin,
  isEnvironmentId as environmentIdRule,
} from "../browser/contract/pure";
import { parseBuddySignal, unavailableSignal } from "./buddy-signal";

export const shellSchema = "lazurio.shell.v1";

/** What kind of place an Environment is (decision 0165, 0169): the Operator's
 * personal Remote Environment, an Organization's work, Team or Automated
 * Environment, or the workstation the person sits at. */
export const shellEnvironmentKinds = [
  "personal",
  "work",
  "team",
  "automated",
  "workstation",
] as const;
export type ShellEnvironmentKind = (typeof shellEnvironmentKinds)[number];

/** The apps of one Environment, each its own origin (the switch Chat · Apps ·
 * Automate): Apps is the Launchpad, always present; Chat is T3 Code and
 * Automate is MausBot, null where the Environment has none. Apps may be the
 * path `/` when it is the document's own origin (a workstation, whose loopback
 * port changes with every start). */
export type ShellApps = Readonly<{
  apps: string;
  chat: string | null;
  automate: string | null;
}>;

export type ShellEnvironment = Readonly<{
  /** Its identity, unique across Organizations (`isEnvironmentId`): a hosted
   * Environment's base host (`environmentIdOf`), a workstation's local id.
   * `current` names one of them. */
  id: string;
  /** Its own name when it has one: a Team Environment's Team, an Automated
   * Environment's persona, a workstation's computer. Null: the elements name
   * it by its kind (Pracovní, Osobní, Tento počítač). Never a hosted
   * machine's technical name. */
  label: string | null;
  kind: ShellEnvironmentKind;
  /** The slugs of `organizations` it holds, in order; empty for a personal
   * one. A workstation may hold several. */
  organizations: readonly string[];
  /** The GitHub login of the one person a work Environment is assigned to,
   * for its "who" line; null otherwise. */
  assignee: string | null;
  /** The name of that person as their profile gives it (F36's addendum of
   * 2026-11-03, additive in v1): the switcher names a person's Environment
   * by them. Only beside an `assignee`; absent, the elements show the
   * login. */
  assigneeName?: string;
  apps: ShellApps;
  /** The Dashboard's display name, when the account names it (F37's
   * addendum of 2026-10-04): the purpose name, with an order number for a
   * second Environment of the same Team, or an Organization Admin's rename. Absent: the
   * elements name it by `label` or its kind. */
  name?: string;
  /** The line saying whom it serves, as the Dashboard words it; absent: the
   * elements word it from the kind and `assignee`. */
  who?: string;
  /** True when the account knows it is off. */
  offline?: boolean;
  /** The login a personal Environment's owner is shown by (decision 0248's
   * addendum of 2026-11-15, additive in v1): their GitHub login or Lazurio
   * username. Display only, as `assignee` is: logins are no identity (a
   * GitHub rename or relink changes one, and a GitHub login may equal
   * another person's frozen username), so whose it is compares only
   * `ownerIdentity`. Only on a personal one. */
  owner?: string;
  /** The verified identity of the one person the Environment belongs to
   * (decision 0248's addendum of 2026-11-15, additive in v1): a personal
   * Environment's owner or the person a work one is assigned to, by their
   * Lazurio Auth subject and their immutable GitHub id where the Environment
   * records them. The frame compares only this with the viewer's
   * `ShellAccount.identity` (`env-frame.ts`). Absent where it records
   * neither; then the page is framed. */
  ownerIdentity?: ShellIdentity;
  /** The services Environment of a server (root decision 0209), which
   * people see as a work Environment and the frame of 0248's addendum marks
   * as shared (additive in v1). Only on a work one; absent otherwise. */
  services?: true;
}>;

/** A person's identity that survives a rename (decision 0248's addendum of
 * 2026-11-15): the Lazurio Auth subject (`<issuer>/<sub>`, root decision
 * 0192) and the immutable GitHub id, each where it is known and verified;
 * at least one. Never a login or a username. */
export type ShellIdentity = Readonly<{
  subject?: string;
  githubId?: number;
}>;

// The Lazurio Auth subject as the assignment receipt holds it
// (`isAccountSubject` in machine-binding.ts).
const identitySubject = /^https:\/\/[^\s/]+(?:\/[^\s/]+)*\/[^\s/]+$/;

/** A `ShellIdentity` in its exact shape with at least one member; anything
 * else is no identity (`undefined`), which the frame reads as unknown. */
export function parseShellIdentity(value: unknown): ShellIdentity | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  const record = value as Record<string, unknown>;
  const { subject, githubId } = record;
  if (
    Object.keys(record).some((key) => key !== "subject" && key !== "githubId")
  )
    return undefined;
  const hasSubject =
    typeof subject === "string" &&
    subject.length <= 512 &&
    identitySubject.test(subject);
  const hasGithub =
    typeof githubId === "number" &&
    Number.isSafeInteger(githubId) &&
    githubId >= 1;
  if (subject !== undefined && !hasSubject) return undefined;
  if (githubId !== undefined && !hasGithub) return undefined;
  if (!hasSubject && !hasGithub) return undefined;
  return Object.freeze({
    ...(hasSubject ? { subject: subject as string } : {}),
    ...(hasGithub ? { githubId: githubId as number } : {}),
  });
}

export type ShellOrganization = Readonly<{
  /** The Organization slug, as the catalog names it. */
  slug: string;
  name: string;
  /** An https URL of the GitHub Organization's avatar; null shows its
   * initials. */
  avatar: string | null;
  /** The Organization's page in the Dashboard (the head of the picker): an
   * https URL, or in `lazurio.shell.v1` a path on the page's own origin (a
   * host that is the Dashboard); always https in `lazurio.account.v1`, which
   * crosses origins. */
  dashboard: string;
}>;

export type ShellOperator = Readonly<{
  /** Up to three letters for the personal space; null shows a person icon. */
  initials: string | null;
  /** The GitHub login, when the Environment knows whose it is. */
  login: string | null;
  /** An https URL of the person's GitHub photo, for the account; null shows
   * the initials. */
  avatar: string | null;
}>;

/** The content a setup line is about: an Organization by its name and
 * GitHub login, or the person's Personalspace (with their GitHub login when
 * it is known). */
export type ShellSetupItem = Readonly<
  | { kind: "organization"; name: string; login: string }
  | { kind: "personalspace"; login: string | null }
>;

/** What the current Environment still lacks before it is usable (root
 * decision 0188, the first run, and 0201 point 1: its basics): its AI, the
 * GitHub sign-in of its person (on an Automated Environment, of its
 * persona) and its content, the Organization or the Personalspace, as its
 * Launchpad reads them. The column head counts them in a quiet prompt that
 * opens Začínáme. Only an Environment with the onboarding has it (every
 * preset but the Team one); the document leaves it out elsewhere and
 * whenever the Launchpad cannot tell GitHub's state. */
export type ShellSetup = Readonly<{
  /** Buddy's step where the Environment has him (decision F65, additive in
   * v1): `ready` when the person confirmed his names, `unknown` while that
   * cannot be read. Absent: no Buddy here. */
  buddy?: "ready" | "missing" | "unknown";
  /** What Buddy's step needs next before the person met him (decision F60's
   * addendum of 2026-10-26, additive in v1), only with `buddy` `missing`
   * while his names are not confirmed: `introduce`, his meeting. Absent
   * once the names are confirmed, whenever it is not known, and without
   * Buddy. Never a name or a code. */
  buddyNext?: "introduce";
  /** Absent: not known. `ready`: an agent can work here (the person's
   * sign-in or the Organization's AI); additive in v1 (root decision 0201). */
  ai?: "ready" | "missing";
  github: "connected" | "missing";
  /** Absent: not known (no content routes here, or they could not be
   * read). `failed`: the last preparation stopped. */
  content?: "ready" | "missing" | "failed";
  /** With `content` missing: the first content not here; with `failed`:
   * the one that stopped. */
  item?: ShellSetupItem;
}>;

/** The colour names an Environment theme gives a value for (F36's addendum of
 * 2026-10-18, root decision 0208): the token names interface v1 promises
 * (`declares.tokens`) that are colours, without the type and the radius,
 * which stay the design system's. */
export const shellThemeColors = [
  "--lz-surface",
  "--lz-paper",
  "--lz-ink",
  "--lz-ink-muted",
  "--lz-line",
  "--lz-accent",
  "--lz-accent-button",
  "--lz-accent-button-hover",
  "--lz-on-accent",
  "--lz-gray-50",
  "--lz-gray-100",
  "--lz-red-500",
  "--lz-danger",
  "--lz-danger-bg",
  "--lz-warning",
  "--lz-warning-bg",
  "--lz-green-500",
  "--lz-success",
  "--lz-info",
  "--lz-info-bg",
] as const;
export type ShellThemeColor = (typeof shellThemeColors)[number];

/** One appearance of a theme: a literal sRGB colour `#rrggbb` for every
 * name of `shellThemeColors`, never a reference, because an app may read the
 * values from script (T3 Code's terminal does). */
export type ShellThemeValues = Readonly<Record<ShellThemeColor, string>>;

/** The Environment's theme (F36's addendum of 2026-10-18, root decision
 * 0208): one record of the Environment, which its Launchpad owns and every app
 * of the Environment takes through the shell, as it takes the language. */
export type ShellTheme = Readonly<{
  /** Lowercase letters, digits and `-` (`lazurio`, `ocean`, …): new ids
   * may come with any release. */
  id: string;
  /** Its name, the same in every language (a palette's own name). */
  label: string;
  /** The record's revision: 0 while nobody chose one, one more with every
   * change. */
  revision: number;
  /** The light values, always. */
  light: ShellThemeValues;
  /** The dark values, where the theme has a dark variant. */
  dark?: ShellThemeValues;
}>;

/** The sign by Buddy GEN4's avatar (plan LZD-0033): whether he waits for
 * the person, failed, has answered, is quiet, or cannot be read. */
export type ShellBuddySignalState =
  | "waiting"
  | "failed"
  | "answered"
  | "quiet"
  | "unavailable";

/** The sign as the shell shows it: no thread id, nothing but what the
 * avatar draws and the browser's notice needs. */
export type ShellBuddySignal = Readonly<{
  state: ShellBuddySignalState;
  /** Since when the state holds (ISO); null where T3 Code names none. */
  since: string | null;
  /** What Buddy waits for, while `waiting`. */
  request: Readonly<{ kind: "question" | "approval" }> | null;
  /** Who started the turns `answered` is about. */
  startedBy: "person" | "other" | null;
}>;

/** Buddy's bubble (root decision 0210, plan DEV-6676 P3, decision F60):
 * where the person's Buddy answers, the origin of his frame,
 * `https://buddy.<personal-dns-slug>.lazurio.io`, served by the person's
 * Osobní Prostředí. An address and, for Buddy GEN4, the sign by his avatar:
 * never Buddy's name, character or what he said, which stay his
 * (Personalspace). Absent, the page shows the neutral guide of Lazurio as
 * before. */
export type ShellBuddy = Readonly<{
  origin: string;
  /** The sign by his avatar (plan LZD-0033), only for Buddy GEN4 on the
   * person's own Osobní Prostředí, whose Launchpad follows it; absent
   * wherever the account names him. */
  signal?: ShellBuddySignal;
  /** The page's Environment and Buddy's are in two known, different
   * networks (F60's addendum of 2026-12-30, additive in v1): he is drawn
   * greyed, never opened. Only the account says it; absent otherwise. */
  otherNetwork?: true;
}>;

export type Shell = Readonly<{
  schema: typeof shellSchema;
  /** The language of the person's profile; the elements speak it. */
  locale: "cs" | "en";
  /** The id of the Environment this document is served from; null on a
   * page that belongs to no Environment (F36's addendum of 2026-10-05: a
   * host's page such as the Dashboard's). Only a host produces null; a
   * Launchpad always names its own Environment. */
  current: string | null;
  /** What the current Environment still lacks (additive in v1); absent
   * when there is nothing to say or nothing known, and always absent on a
   * page that belongs to no Environment. */
  setup?: ShellSetup;
  /** True where the current Environment keeps the offline guide on its
   * origins (decision F41, additive in v1): a node of a tailnet, never a
   * workstation. The elements register the guide's worker only with it;
   * without it they only check a worker registered before, which the
   * worker's address then retires. Absent otherwise, and always absent on a
   * page that belongs to no Environment. */
  offlineGuide?: true;
  /** True where the current Environment lets its Chat draw Lazurio's tools
   * and the profile in its own left panel instead of the rail (F36's addendum
   * of 2026-12-23, additive in v1): `subscribePanel` says so to the page and
   * `<lazurio-tools>` and `<lazurio-profile>` draw. `<lazurio-product>` draws
   * then too, and in the column head of MausBot stands for the switch (F36's
   * addendum of 2026-12-29). Absent, the panel is off and these elements draw
   * nothing. A Launchpad sends it only while its Machine
   * handover permits it (`entry.chat_panel`). */
  chatPanel?: true;
  /** The version of Lazurio the current Environment can be updated to now
   * (F36's addendum of 2026-12-29, additive in v1): `<lazurio-profile>`
   * announces it and leads to the Environment's Settings, where the update
   * is. A Launchpad sends it only with `chatPanel`; absent while there is
   * none, while an update runs and where none can be started, and always
   * absent on a page that belongs to no Environment. */
  updateTo?: string;
  operator: ShellOperator;
  environments: readonly ShellEnvironment[];
  organizations: readonly ShellOrganization[];
  /** The personal Dashboard (the logo at the top of the rail). The three
   * Dashboard addresses are https URLs, or paths on the page's own origin
   * (a host that is the Dashboard). */
  dashboard: string;
  /** The account settings in the Dashboard (the account at the bottom). */
  account: string;
  /** Where an Organization is added (the "+" under the Organizations); null
   * hides it. */
  addOrganization: string | null;
  /** `public` where the current Environment is public and shared by its
   * visitors (root decision 0204, decision F55, additive in v1): the column
   * head says so in Apps, Chat and Automate. Absent otherwise, and always
   * absent on a page that belongs to no Environment. It grants nothing: the
   * Environment's gateway decides who enters. */
  audience?: "public";
  /** Where the person signs out in this browser (F36's addendum of
   * 2026-10-16, additive in v1): an https URL, or a path on the page's own
   * origin as the Dashboard's addresses. On an Environment's page it is the
   * sign-out its gateway serves on the shell's origins (Machines#358,
   * `entry.sign_out`), which ends the Environment's session and the Lazurio
   * account's. With it the account at the bottom opens a menu of the account
   * settings and the sign-out; absent (or null) there is no sign-out and the
   * account is the link to its settings, as before. */
  signOut?: string;
  /** The current Environment's theme (F36's addendum of 2026-10-18, root
   * decision 0208, additive in v1): the shell declares its values on the
   * app's document (`src/shell/theme.ts`). A Launchpad always names one, the
   * design system's `lazurio` while nobody chose another; absent on a page
   * that belongs to no Environment. */
  theme?: ShellTheme;
  /** Buddy's bubble on the person's own Osobní Prostředí (decision F60,
   * additive in v1): its Launchpad names it from the recorded hosted entry
   * where the gateway routes Buddy's frame. Only beside a current Environment
   * of kind `personal` whose id is the origin's (`environmentIdOf`); absent
   * everywhere else, where the person's account says whether Buddy may show
   * (`ShellAccount.buddy`, merge.ts). */
  buddy?: ShellBuddy;
}>;

type Data = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Data =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max = 200): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  ![...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

/** An absolute https URL without credentials or fragment. */
export function isShellUrl(value: unknown): value is string {
  if (!text(value, 512)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.href === value
    );
  } catch {
    return false;
  }
}

/** A version as a release of Lazurio is named, bounded: it is only shown. The
 * producer asks this too and does not announce another one, which would cost
 * the whole document. */
export const isShellVersion = (value: unknown): value is string =>
  text(value, 64) && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(value);

/** An address of `lazurio.shell.v1`, which is always the page's own document
 * (its host provides it, or the elements read it on the page's own origin):
 * an https URL, or a path on that origin (`/…`, never `//…`, no fragment).
 * Apps takes it (a workstation's Launchpad, whose port changes with every
 * start), and since F36's addendum of 2026-10-05 so do the Dashboard's
 * addresses (`dashboard`, `account`, `addOrganization`, an Organization's
 * `dashboard`), so that a host that is the Dashboard names its own pages.
 * The signed-out document's `signIn`, also the page's own, follows the same
 * rule (F36's addendum of 2026-10-06). */
const isPageUrl = (value: unknown): value is string =>
  isShellUrl(value) ||
  (text(value, 512) &&
    /^\/(?!\/)[^\s\\]*$/.test(value) &&
    !value.includes("#"));

// The identity of an Environment entry (F37's addendum of 2026-10-04): its
// base host in lowercase DNS form, `<machine>.<org>` or a personal Remote
// Environment's slug, derived from an app origin of its own; a workstation,
// which has no such address, keeps its local id. The Environment browser's
// contract defines both (decision F50 point 1): its view addresses name the
// Environment by the same id, and the forks take that contract alone. These
// bindings pass the one definition on, typed here, so the declarations of
// `contract.js` that the shell artifact ships stay complete on their own.

/** A workstation's id: it has no hosted address to take one from. */
export const workstationId = "local";

/** An Environment id: one lowercase DNS label (a personal Remote
 * Environment's slug, a workstation's `local`) or two (`<machine>.<org>`). */
export const isEnvironmentId: (value: unknown) => value is string =
  environmentIdRule;

/** The id of a hosted Environment from an app origin of its own
 * (`https://<app>.<base>.lazurio.io`, with or without the trailing slash of
 * an Apps address): `<base>` in lowercase, one label for a personal Remote
 * Environment, two for an Organization's. Null for anything else: another
 * scheme, a port, credentials, a path, a query or a fragment, another
 * domain, or a base of another depth. */
export const environmentIdOf: (origin: string) => string | null =
  environmentIdOfOrigin;

/** The origin of Buddy's frame as the documents may name it (decision F60):
 * exactly `https://buddy.<slug>.lazurio.io`, the label `buddy` before the one
 * label of a personal Remote Environment's base host, in lowercase, without
 * a port, path or trailing slash. Its `environmentIdOf` is that slug. */
const buddyOriginPattern =
  /^https:\/\/buddy\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.lazurio\.io$/;
export const isShellBuddyOrigin = (value: unknown): value is string =>
  typeof value === "string" &&
  buddyOriginPattern.test(value) &&
  environmentIdOf(value) !== null;

/** Whether a page on `origin` is Buddy's own (decision F60's addendum of
 * 2026-10-22): his chat, a T3 Code of his own served on his origin, which
 * the bubble frames and which loads the shell like every app of an
 * Environment. Nothing but Buddy is served on an origin of this shape, and
 * the merged document's `buddy.origin` always has it, so the page knows
 * before any document arrives. There the shell draws no rail and no bubble:
 * no Environment's chrome inside Buddy's window and no Buddy inside Buddy. */
export const isBuddysOwnPage = (origin: string): boolean =>
  isShellBuddyOrigin(origin);

/** The `buddy` member of either document: absent or null is none
 * (`undefined`); otherwise an object whose `origin` is Buddy's
 * (`isShellBuddyOrigin`), or `false` for anything else. Members it does not
 * know are ignored, as in every member of the documents, and so is an
 * `otherNetwork` that is not `true`. */
export function parseShellBuddy(
  value: unknown,
): ShellBuddy | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value) || !isShellBuddyOrigin(value.origin)) return false;
  // A sign it cannot read is unavailable, never quiet and never dropped.
  const signal =
    value.signal === undefined
      ? undefined
      : (parseBuddySignal(value.signal) ?? unavailableSignal);
  return Object.freeze({
    origin: value.origin,
    ...(signal === undefined ? {} : { signal }),
    ...(value.otherNetwork === true ? { otherNetwork: true as const } : {}),
  });
}

/** Whether an entry's id is the one its Apps address gives it: an https
 * Apps address is the Environment's own, so the id is its base host
 * (`environmentIdOf`); one from which no base host derives (another
 * domain, another depth) belongs only to a workstation (`local`). Apps on
 * the document's own origin (a path) keeps any id in the DNS form. */
function identityMatches(id: string, apps: ShellApps): boolean {
  if (!isShellUrl(apps.apps)) return true;
  const hosted = environmentIdOf(apps.apps);
  return hosted === null ? id === workstationId : id === hosted;
}

/** An Organization's slug as its canonical manifest admits it (any
 * nonblank text without surrounding space), bounded here at 128 and without
 * control characters. The elements only compare slugs and encode them into
 * URLs, so no character set narrower than the manifest's is needed. */
export const isShellSlug = (value: unknown): value is string =>
  text(value, 128) && value.trim() === value;
const initials = /^[\p{Lu}\p{N}]{1,3}$/u;
const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const isLogin = (value: unknown): value is string =>
  typeof value === "string" && login.test(value);

function apps(value: unknown): ShellApps | null {
  if (!isRecord(value)) return null;
  const nullable = (entry: unknown) => entry === null || isShellUrl(entry);
  if (
    !isPageUrl(value.apps) ||
    !nullable(value.chat) ||
    !nullable(value.automate)
  )
    return null;
  return Object.freeze({
    apps: value.apps,
    chat: value.chat as string | null,
    automate: value.automate as string | null,
  });
}

function environment(value: unknown): ShellEnvironment | null {
  if (!isRecord(value)) return null;
  const { id, label, kind, organizations, assignee, name, who, offline } =
    value;
  const assigneeName = value.assigneeName;
  const ownerIdentity = parseShellIdentity(value.ownerIdentity);
  const own = apps(value.apps);
  if (
    !isEnvironmentId(id) ||
    !(label === null || text(label, 128)) ||
    !(shellEnvironmentKinds as readonly unknown[]).includes(kind) ||
    !Array.isArray(organizations) ||
    !organizations.every((entry) => typeof entry === "string") ||
    !(assignee === null || isLogin(assignee)) ||
    own === null ||
    !identityMatches(id, own) ||
    // The optional members of F37's addendum: absent, or their exact shape
    // (`who` may also be null: the Dashboard's facts do not say; or empty:
    // the Dashboard has nothing to add beside the name, root decision 0170
    // addendum 2026-10-15).
    !(name === undefined || text(name, 128)) ||
    !(who === undefined || who === null || who === "" || text(who, 128)) ||
    !(offline === undefined || typeof offline === "boolean")
  )
    return null;
  return Object.freeze({
    id,
    label: label as string | null,
    kind: kind as ShellEnvironmentKind,
    organizations: Object.freeze([...(organizations as string[])]),
    assignee: assignee as string | null,
    apps: own,
    ...(typeof name === "string" ? { name } : {}),
    ...(typeof who === "string" ? { who } : {}),
    ...(offline === true ? { offline } : {}),
    // The person's name (F36's addendum of 2026-11-03): only beside an
    // assignee and only as display text; any other value is left out
    // rather than refusing the Environment, so a producer's slip never
    // costs the person their list.
    ...(assignee !== null && text(assigneeName, 128) ? { assigneeName } : {}),
    // Whose it is and whether it serves a server (0248's addendum of
    // 2026-11-15): only in their exact shape and beside their kind; any
    // other value is left out rather than refusing the Environment, and
    // without them the frame is drawn, never left out (`env-frame.ts`).
    ...(kind === "personal" && isLogin(value.owner)
      ? { owner: value.owner }
      : {}),
    ...(ownerIdentity !== undefined && (kind === "personal" || kind === "work")
      ? { ownerIdentity }
      : {}),
    ...(kind === "work" && value.services === true
      ? { services: true as const }
      : {}),
  });
}

function organization(value: unknown): ShellOrganization | null {
  if (!isRecord(value)) return null;
  const { avatar, name, dashboard } = value;
  if (
    typeof value.slug !== "string" ||
    !isShellSlug(value.slug) ||
    !text(name, 128) ||
    !(avatar === null || isShellUrl(avatar)) ||
    // A path only in `lazurio.shell.v1`: `parseShellAccount` narrows it.
    !isPageUrl(dashboard)
  )
    return null;
  return Object.freeze({
    slug: value.slug,
    name,
    avatar: avatar as string | null,
    dashboard,
  });
}

type Entries = Readonly<{
  locale: "cs" | "en";
  operator: ShellOperator;
  environments: readonly ShellEnvironment[];
  organizations: readonly ShellOrganization[];
}>;

/** The entries both documents share (F37 point 1: one parser for
 * `lazurio.shell.v1` and `lazurio.account.v1`): `locale`, `operator`,
 * `environments` and `organizations`, each in its exact shape, Environment
 * ids unique and in the form of `isEnvironmentId` (a hosted entry's the base
 * host of its Apps address), Organization slugs unique (ignoring case) and
 * every Organization an Environment names listed. Null otherwise. */
function entries(input: Data): Entries | null {
  if (input.locale !== "cs" && input.locale !== "en") return null;
  const operator = input.operator;
  if (
    !isRecord(operator) ||
    !(
      operator.initials === null ||
      (typeof operator.initials === "string" &&
        initials.test(operator.initials))
    ) ||
    !(operator.login === null || isLogin(operator.login)) ||
    !(operator.avatar === null || isShellUrl(operator.avatar))
  )
    return null;
  if (!Array.isArray(input.environments) || !Array.isArray(input.organizations))
    return null;
  const environments = input.environments.map(environment);
  const organizations = input.organizations.map(organization);
  if (environments.some((entry) => entry === null)) return null;
  if (organizations.some((entry) => entry === null)) return null;
  const envs = environments as ShellEnvironment[];
  const orgs = organizations as ShellOrganization[];
  const slugs = new Set(orgs.map((entry) => entry.slug.toLowerCase()));
  if (slugs.size !== orgs.length) return null;
  if (new Set(envs.map((entry) => entry.id)).size !== envs.length) return null;
  if (
    envs.some((entry) =>
      entry.organizations.some((name) => !slugs.has(name.toLowerCase())),
    )
  )
    return null;
  return {
    locale: input.locale,
    operator: Object.freeze({
      initials: operator.initials as string | null,
      login: operator.login as string | null,
      avatar: operator.avatar as string | null,
    }),
    environments: Object.freeze(envs),
    organizations: Object.freeze(orgs),
  };
}

/** The `setup` member: absent or null is none (`undefined`); otherwise its
 * exact shape, or `false` for any other. */
export function parseShellSetup(
  value: unknown,
): ShellSetup | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) return false;
  const { buddy, buddyNext, ai, github, content, item } = value;
  if (
    !(
      buddy === undefined ||
      buddy === "ready" ||
      buddy === "missing" ||
      buddy === "unknown"
    ) ||
    // Buddy's next part only beside his step that is missing.
    !(
      buddyNext === undefined ||
      (buddy === "missing" && buddyNext === "introduce")
    ) ||
    !(ai === undefined || ai === "ready" || ai === "missing") ||
    (github !== "connected" && github !== "missing") ||
    !(
      content === undefined ||
      content === "ready" ||
      content === "missing" ||
      content === "failed"
    )
  )
    return false;
  let read: ShellSetupItem | undefined;
  if (item !== undefined) {
    if (!isRecord(item)) return false;
    if (
      item.kind === "organization" &&
      text(item.name, 128) &&
      isLogin(item.login)
    )
      read = Object.freeze({
        kind: "organization",
        name: item.name,
        login: item.login,
      });
    else if (
      item.kind === "personalspace" &&
      (item.login === null || isLogin(item.login))
    )
      read = Object.freeze({
        kind: "personalspace",
        login: item.login as string | null,
      });
    else return false;
  }
  return Object.freeze({
    ...(buddy === undefined ? {} : { buddy }),
    ...(buddyNext === undefined ? {} : { buddyNext }),
    ...(ai === undefined ? {} : { ai }),
    github,
    ...(content === undefined ? {} : { content }),
    ...(read === undefined ? {} : { item: read }),
  });
}

const themeId = /^[a-z][a-z0-9-]{0,31}$/;
const themeColour = /^#[0-9a-fA-F]{6}$/;

/** One appearance of a theme: every name of `shellThemeColors` with a
 * literal `#rrggbb` (kept in lowercase, in that order); names this version
 * does not know are ignored. Null for anything else. */
function themeValues(value: unknown): ShellThemeValues | null {
  if (!isRecord(value)) return null;
  const read: Partial<Record<ShellThemeColor, string>> = {};
  for (const name of shellThemeColors) {
    const colour = Object.hasOwn(value, name) ? value[name] : undefined;
    if (typeof colour !== "string" || !themeColour.test(colour)) return null;
    read[name] = colour.toLowerCase();
  }
  return Object.freeze(read as Record<ShellThemeColor, string>);
}

/** The `theme` member: absent or null is none (`undefined`); otherwise its
 * exact shape (`ShellTheme`), or `false` for any other. Members it does not
 * know are ignored. The shell's cache of the last theme on an origin reads
 * with it too. */
export function parseShellTheme(
  value: unknown,
): ShellTheme | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) return false;
  const { id, label, revision } = value;
  const light = themeValues(value.light);
  const dark =
    value.dark === undefined || value.dark === null
      ? undefined
      : themeValues(value.dark);
  if (
    typeof id !== "string" ||
    !themeId.test(id) ||
    !text(label, 64) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    light === null ||
    dark === null
  )
    return false;
  return Object.freeze({
    id,
    label,
    revision,
    light,
    ...(dark === undefined ? {} : { dark }),
  });
}

/** The shell document, when the input is a valid `lazurio.shell.v1`; null
 * otherwise. Members this version does not know are ignored (a later producer
 * may add some); every known member must have its exact shape, Environment
 * ids are in the DNS form of `isEnvironmentId` and a hosted entry's is the
 * base host of its Apps address, ids and slugs are unique,
 * `current` names an Environment or is null (explicitly: a page that
 * belongs to no Environment, with any Environments or none; absent is
 * refused), and every Organization an Environment names is listed. The
 * Dashboard's addresses are https URLs or paths on the page's own origin.
 * The optional `setup` (root decision 0188) is absent, null or in its exact
 * shape beside a current Environment, which it describes, and absent (not
 * even null) on a page that belongs to no Environment. So is the optional
 * `offlineGuide` (decision F41): absent, false or true beside a current
 * Environment, kept only when true. So is the optional `chatPanel` (F36's
 * addendum of 2026-12-23). The optional `updateTo` (F36's addendum of
 * 2026-12-29) is absent, null or a version beside a current Environment,
 * kept only when it is one. The optional `signOut` (F36's addendum
 * of 2026-10-16) is absent, null or an address as the Dashboard's; kept only
 * when it is one. The optional `audience` (decision F55) is absent, null or
 * `public` beside a current Environment, kept only when `public`. The
 * optional `theme` (F36's addendum of 2026-10-18) is absent, null or in its
 * exact shape (`parseShellTheme`) beside a current Environment, and absent on
 * a page that belongs to no Environment. The optional `buddy` (decision F60)
 * is absent, null or `{origin}` with Buddy's origin (`parseShellBuddy`)
 * beside a current Environment of kind `personal` whose id is the origin's,
 * and absent on a page that belongs to no Environment. */
export function parseShell(input: unknown): Shell | null {
  if (!isRecord(input) || input.schema !== shellSchema) return null;
  if (!isPageUrl(input.dashboard) || !isPageUrl(input.account)) return null;
  if (!(input.addOrganization === null || isPageUrl(input.addOrganization)))
    return null;
  const signOut = input.signOut;
  if (!(signOut === undefined || signOut === null || isPageUrl(signOut)))
    return null;
  const shared = entries(input);
  if (shared === null) return null;
  const current = input.current;
  if (
    current !== null &&
    !shared.environments.some((entry) => entry.id === current)
  )
    return null;
  const setup = parseShellSetup(input.setup);
  // `setup` describes the current Environment, so a page that belongs to no
  // Environment carries none at all: absent, not even null.
  if (setup === false || (current === null && input.setup !== undefined))
    return null;
  const offlineGuide = input.offlineGuide;
  if (
    !(offlineGuide === undefined || typeof offlineGuide === "boolean") ||
    (current === null && offlineGuide !== undefined)
  )
    return null;
  const chatPanel = input.chatPanel;
  if (
    !(chatPanel === undefined || typeof chatPanel === "boolean") ||
    (current === null && chatPanel !== undefined)
  )
    return null;
  const updateTo = input.updateTo;
  if (
    !(
      updateTo === undefined ||
      updateTo === null ||
      isShellVersion(updateTo)
    ) ||
    (current === null && updateTo !== undefined)
  )
    return null;
  // A public Environment's audience describes the current Environment too.
  const audience = input.audience;
  if (
    !(audience === undefined || audience === null || audience === "public") ||
    (current === null && audience !== undefined)
  )
    return null;
  // So does its theme: none on a page that belongs to no Environment.
  const theme = parseShellTheme(input.theme);
  if (theme === false || (current === null && input.theme !== undefined))
    return null;
  // Buddy only on his own Osobní Prostředí: the current Environment is
  // personal and the frame's origin is of its base host. Anywhere else the
  // account decides (decision F60), so a document of another Environment that
  // names one is no document of this contract.
  const buddy = parseShellBuddy(input.buddy);
  if (
    buddy === false ||
    (buddy !== undefined &&
      (current === null ||
        shared.environments.find((entry) => entry.id === current)?.kind !==
          "personal" ||
        environmentIdOf(buddy.origin) !== current)) ||
    (current === null && input.buddy !== undefined)
  )
    return null;
  return Object.freeze({
    schema: shellSchema,
    locale: shared.locale,
    current: current as string | null,
    ...(setup === undefined ? {} : { setup }),
    ...(offlineGuide === true ? { offlineGuide } : {}),
    ...(chatPanel === true ? { chatPanel } : {}),
    ...(typeof updateTo === "string" ? { updateTo } : {}),
    operator: shared.operator,
    environments: shared.environments,
    organizations: shared.organizations,
    dashboard: input.dashboard,
    account: input.account,
    addOrganization: input.addOrganization as string | null,
    ...(typeof signOut === "string" ? { signOut } : {}),
    ...(audience === "public" ? { audience } : {}),
    ...(theme === undefined ? {} : { theme }),
    ...(buddy === undefined ? {} : { buddy }),
  });
}

// A host page with nobody signed in (F36's addendum of 2026-10-06):
// `lazurio.shell-signed-out.v1`, a document of its own beside
// `lazurio.shell.v1`. The Dashboard serves its page to anyone; signed out it
// has no person, and `operator`, which every signed-in consumer reads, stays
// required. This document says only what the rail draws then: the language
// and where sign-in starts. An Environment never needs it, because its
// gateway signs the person in before any page is served: the Launchpad never
// produces it, and the elements' own read of `/.lazurio/shell.json` takes
// only `lazurio.shell.v1`. Additive only, as the other two documents: a
// change that would break it is its v2.

export const shellSignedOutSchema = "lazurio.shell-signed-out.v1";

export type ShellSignedOut = Readonly<{
  schema: typeof shellSignedOutSchema;
  /** The language of the page; the elements speak it. */
  locale: "cs" | "en";
  /** Where sign-in starts; the logo and the key lead there. An https URL,
   * or a path on the page's own origin (`/…`, never `//…`, no fragment), as
   * the Dashboard's addresses of `lazurio.shell.v1`. */
  signIn: string;
}>;

/** The signed-out document, when the input is a valid
 * `lazurio.shell-signed-out.v1`; null otherwise. Members this version does not
 * know are ignored (a later producer may add some); `locale` and `signIn` must
 * have their exact shape. A host without a sign-in has none to provide. */
export function parseShellSignedOut(input: unknown): ShellSignedOut | null {
  if (!isRecord(input) || input.schema !== shellSignedOutSchema) return null;
  if (input.locale !== "cs" && input.locale !== "en") return null;
  if (!isPageUrl(input.signIn)) return null;
  return Object.freeze({
    schema: shellSignedOutSchema,
    locale: input.locale,
    signIn: input.signIn,
  });
}

// The person's Lazurio account (F37 and its addendum of 2026-10-04):
// `lazurio.account.v1`, which the Dashboard answers at
// `GET /api/environment/v1/account/environments` and the Environment's
// gateway relays on its own origins as `/.lazurio/account/environments`.
// The same entries as `lazurio.shell.v1`, without `current` and without the
// Dashboard's addresses, for the person signed in at the browser: their
// spaces (Organizations from live memberships, so one without an
// Environment keeps its avatar), the Environments they may open, and the
// account-only members below.

export const accountSchema = "lazurio.account.v1";

/** The apps a visit names (`last`, `lastBySpace`). */
const visitApps = ["chat", "apps", "automate"] as const;
type VisitApp = (typeof visitApps)[number];
const isVisitApp = (value: unknown): value is VisitApp =>
  (visitApps as readonly unknown[]).includes(value);

/** Where the person was last: an Environment of `environments`, the app,
 * and the Organization slug of the space (null in the personal one). */
export type AccountLast = Readonly<{
  environment: string;
  app: VisitApp;
  organization: string | null;
}>;

/** The last visit of one space (`lastBySpace`): the Environment and the
 * app the person was in there. */
export type AccountVisit = Readonly<{ environment: string; app: VisitApp }>;

export type AccountFavourite = Readonly<{
  kind: "module" | "repository";
  /** A module id, or a production repository's name. */
  id: string;
}>;

/** One application a colleague made available to the person from their
 * Work Environment (decision 0231, plan LZD-0009 M6; the shape Lazurio Auth
 * proposed in its contract `docs/application-roles.md`, Interfaces,
 * `AccountSharedApplication`, decided here). The person opens only its
 * interface, as an Application Admin or Application User; it is never a
 * Module of theirs: no source, no Chat and no entry into the hosting
 * Environment. The list is display only; the hosting Environment's gateway
 * decides every request. */
export type AccountSharedApplication = Readonly<{
  /** The Organization's Dashboard slug, one of the document's
   * `organizations`. */
  organization: string;
  /** The Module's slug, as Auth keys it. */
  module: string;
  /** The Module's display name from the Organization's manifest. */
  name: string;
  /** The application's https origin on the hosting Environment,
   * `https://<module>.<hosting Environment's host>`: an origin exactly, no
   * path, query or trailing slash. Never one of the person's own
   * Environments, which list their Modules themselves. */
  url: string;
  /** The person's application role there: `admin` the Application Admin,
   * `user` the Application User (decision 0234). */
  role: "admin" | "user";
  /** Who made it available: their login and, where the Dashboard knows it,
   * their name, for a "shared by" line. */
  host: Readonly<{ login: string | null; name?: string }>;
}>;

/** At most this many shared applications in one account document. */
export const accountSharedApplicationsMax = 64;

/** One Application the person may open (decision 0249): the released
 * version of a Module at its Organization's own address
 * (`https://<module>.<organization>.lazurio.app`, decision 0239), entered
 * with the person's Lazurio account and no source code. Apps joins it with
 * the tile of the same Module by `organization` and `module`: the tile then
 * opens the Application, and the app this Environment runs from `main` is
 * the Module's development version, in the tile's menu. A person with an
 * application role but not the Module gets a tile of the Application alone
 * (decision 0231). The list is display only; the Application's gateway
 * decides every request. */
export type AccountApplication = Readonly<{
  /** The Organization's Dashboard slug, one of the document's
   * `organizations`. */
  organization: string;
  /** The Module's slug, as Auth keys it. */
  module: string;
  /** The Application's display name. */
  name: string;
  /** The Application's https origin: an origin exactly, no path, query or
   * trailing slash (`isAccountApplicationOrigin`). */
  url: string;
  /** The person's application role there (decision 0234). */
  role: "admin" | "user";
  /** The source's optional statement that the Application serves MCP at
   * `<url>/mcp`. A missing value is unknown: the current account producer
   * omits Auth's null hint. Unless explicitly false, the host's probe may
   * offer sign-in. Only a verified get_app_context answer from the selected
   * connection proves a working Application connection; the probe sees the
   * gateway and cannot establish whether the Application behind it has MCP. */
  mcp?: boolean;
}>;

/** At most this many Applications in one account document. */
export const accountApplicationsMax = 128;

export type ShellAccount = Readonly<{
  schema: typeof accountSchema;
  /** The language `name` and `who` are worded in. */
  locale: "cs" | "en";
  /** The person signed in at the browser. */
  operator: ShellOperator;
  /** The Environments they may open, with absolute https Apps addresses. */
  environments: readonly ShellEnvironment[];
  /** Their spaces: every Organization they are a member of. */
  organizations: readonly ShellOrganization[];
  /** The last Environment overall; null when none is known. */
  last: AccountLast | null;
  /** The last Environment per space: `personal` and Organization slugs. */
  lastBySpace: Readonly<Record<string, AccountVisit>>;
  /** Favourites by Organization slug, only for the requesting
   * Environment's Organization(s). */
  favourites: Readonly<Record<string, readonly AccountFavourite[]>>;
  preferences: Readonly<{ openApps: "tab" | "same" }>;
  /** Buddy's bubble for the requesting Environment (decision F60, additive in
   * v1): the Dashboard names it for everyone who has Buddy, whatever network
   * the request comes from (root decision 0210, addendum of 2026-11-25), and
   * says where the two are in different networks (`otherNetwork`); otherwise
   * the page alone decides whether it can reach his window. Its origin is that of
   * an Environment of kind `personal` the document lists. */
  buddy?: ShellBuddy;
  /** The applications colleagues made available to the person (decision
   * 0231, additive in v1): every effective availability of their
   * Organizations that gives them entry to the application alone, in the
   * Dashboard's order. Absent: none. Apps lists them as applications, never
   * as Modules (`parseAccountSharedApplications`). */
  sharedApplications?: readonly AccountSharedApplication[];
  /** The Applications the person may open (decision 0249, additive in v1),
   * in the Dashboard's order. Absent: none known. Apps joins each with the
   * tile of its Module (`parseAccountApplications`). */
  applications?: readonly AccountApplication[];
  /** The verified identity of the person signed in (decision 0248's
   * addendum of 2026-11-15, additive in v1): their Lazurio Auth subject and
   * their immutable GitHub id where the account has one. The frame compares
   * it with an Environment's `ownerIdentity`; absent, every page of an
   * Environment is framed. */
  identity?: ShellIdentity;
}>;

const accountPersonalSpace = "personal";

/** An application's origin as the account names it: `https:`, and the
 * origin exactly (`URL.origin`), so no credentials, path, query, fragment,
 * trailing slash, default port or capitals. */
export function isAccountApplicationOrigin(value: unknown): value is string {
  if (!text(value, 512)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value;
  } catch {
    return false;
  }
}

/** The `sharedApplications` member of `lazurio.account.v1` (decision 0231):
 * absent or null is none (`undefined`); otherwise a list of at most
 * `accountSharedApplicationsMax` entries, each in its exact shape
 * (`AccountSharedApplication`) and naming an Organization of
 * `organizations` (by its slug, ignoring case) and an https origin
 * (`isAccountApplicationOrigin`); `false` for anything else, which makes the
 * whole document invalid, as `buddy` does. A host's name is display text
 * only: a value that is no name is left out rather than refusing the entry,
 * as the shell does with an Environment's `assigneeName`. Members it does
 * not know are ignored. One reader for every consumer of the list: the
 * shell's parser, Apps, and the Folder's list for agents (plan LZD-0009 M9,
 * `src/agent-entry/relay.ts`). That list is the Environment's own read
 * (`lazurio.environment-shared-applications.v1`), which lists no
 * Organizations: with `organizations` null an entry names any Dashboard
 * slug (`isShellSlug`). */
export function parseAccountSharedApplications(
  value: unknown,
  organizations: readonly Pick<ShellOrganization, "slug">[] | null,
): readonly AccountSharedApplication[] | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > accountSharedApplicationsMax)
    return false;
  const slugs =
    organizations === null
      ? null
      : new Set(organizations.map((entry) => entry.slug.toLowerCase()));
  const read: AccountSharedApplication[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return false;
    const { organization, module, name, url, role, host } = entry;
    if (
      typeof organization !== "string" ||
      !(slugs === null
        ? isShellSlug(organization)
        : slugs.has(organization.toLowerCase())) ||
      !isShellSlug(module) ||
      !text(name, 128) ||
      !isAccountApplicationOrigin(url) ||
      (role !== "admin" && role !== "user") ||
      !isRecord(host) ||
      !(host.login === null || isLogin(host.login))
    )
      return false;
    read.push(
      Object.freeze({
        organization,
        module,
        name,
        url,
        role,
        host: Object.freeze({
          login: host.login as string | null,
          ...(text(host.name, 128) ? { name: host.name } : {}),
        }),
      }),
    );
  }
  return Object.freeze(read);
}

/** The `applications` member of `lazurio.account.v1` (decision 0249):
 * absent or null is none known (`undefined`); otherwise a list of at most
 * `accountApplicationsMax` entries in their exact shape
 * (`AccountApplication`), each naming an Organization of `organizations`
 * (by its slug, ignoring case) and an https origin, with no Module twice in
 * one Organization; `false` for anything else, which makes the whole
 * document invalid, as `sharedApplications` does. Members it does not know
 * are ignored. */
export function parseAccountApplications(
  value: unknown,
  organizations: readonly Pick<ShellOrganization, "slug">[],
): readonly AccountApplication[] | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > accountApplicationsMax)
    return false;
  const slugs = new Set(organizations.map((entry) => entry.slug.toLowerCase()));
  const seen = new Set<string>();
  const read: AccountApplication[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return false;
    const { organization, module, name, url, role, mcp } = entry;
    if (
      typeof organization !== "string" ||
      !slugs.has(organization.toLowerCase()) ||
      !isShellSlug(module) ||
      !text(name, 128) ||
      !isAccountApplicationOrigin(url) ||
      (role !== "admin" && role !== "user")
    )
      return false;
    const key = `${organization.toLowerCase()}/${module}`;
    if (seen.has(key)) return false;
    seen.add(key);
    // `mcp` is a hint: a value that is no boolean is left out, never the entry.
    read.push(
      Object.freeze({
        organization,
        module,
        name,
        url,
        role,
        ...(typeof mcp === "boolean" ? { mcp } : {}),
      }),
    );
  }
  return Object.freeze(read);
}

/** The account document, when the input is a valid `lazurio.account.v1`;
 * null otherwise, as a whole. The shared entries are read by the shell's own
 * parser (`entries`), with one narrowing: the account crosses origins (the
 * Dashboard answers it to every Environment), so an Environment's Apps
 * address and an Organization's Dashboard page are absolute https URLs,
 * never paths. The account-only members may be absent (`last` none,
 * `lastBySpace` and `favourites` empty, `openApps` `tab`, `buddy` none,
 * `sharedApplications` and `applications` none); present, they have their exact shape and name
 * only listed Environments and Organizations: `buddy`'s origin
 * (`parseShellBuddy`) is that of a listed Environment of kind `personal`,
 * and every shared application (`parseAccountSharedApplications`, at most
 * `accountSharedApplicationsMax`) names a listed Organization and an https
 * origin. Members this version does not know are ignored. */
export function parseShellAccount(input: unknown): ShellAccount | null {
  if (!isRecord(input) || input.schema !== accountSchema) return null;
  const shared = entries(input);
  if (shared === null) return null;
  if (
    shared.environments.some((entry) => !isShellUrl(entry.apps.apps)) ||
    shared.organizations.some((entry) => !isShellUrl(entry.dashboard))
  )
    return null;
  const ids = new Set(shared.environments.map((entry) => entry.id));
  const slugOf = new Map(
    shared.organizations.map((entry) => [entry.slug.toLowerCase(), entry.slug]),
  );
  const listedSlug = (value: unknown): value is string =>
    typeof value === "string" && slugOf.has(value.toLowerCase());

  let last: AccountLast | null = null;
  if (input.last !== undefined && input.last !== null) {
    const value = input.last;
    if (
      !isRecord(value) ||
      typeof value.environment !== "string" ||
      !ids.has(value.environment) ||
      !isVisitApp(value.app) ||
      !(value.organization === null || listedSlug(value.organization))
    )
      return null;
    last = Object.freeze({
      environment: value.environment,
      app: value.app,
      organization: value.organization as string | null,
    });
  }

  const lastBySpace: Record<string, AccountVisit> = {};
  if (input.lastBySpace !== undefined) {
    if (!isRecord(input.lastBySpace)) return null;
    for (const [space, value] of Object.entries(input.lastBySpace)) {
      if (
        !(space === accountPersonalSpace || listedSlug(space)) ||
        !isRecord(value) ||
        typeof value.environment !== "string" ||
        !ids.has(value.environment) ||
        !isVisitApp(value.app)
      )
        return null;
      lastBySpace[space] = Object.freeze({
        environment: value.environment,
        app: value.app,
      });
    }
  }

  const favourites: Record<string, readonly AccountFavourite[]> = {};
  if (input.favourites !== undefined) {
    if (!isRecord(input.favourites)) return null;
    for (const [slug, list] of Object.entries(input.favourites)) {
      if (!listedSlug(slug) || !Array.isArray(list)) return null;
      const read: AccountFavourite[] = [];
      for (const value of list) {
        if (
          !isRecord(value) ||
          (value.kind !== "module" && value.kind !== "repository") ||
          !text(value.id, 128)
        )
          return null;
        read.push(Object.freeze({ kind: value.kind, id: value.id }));
      }
      favourites[slug] = Object.freeze(read);
    }
  }

  let openApps: "tab" | "same" = "tab";
  if (input.preferences !== undefined) {
    const preferences = input.preferences;
    if (
      !isRecord(preferences) ||
      !(
        preferences.openApps === undefined ||
        preferences.openApps === "tab" ||
        preferences.openApps === "same"
      )
    )
      return null;
    if (preferences.openApps === "same") openApps = "same";
  }

  // Buddy's frame is served by the person's own Osobní Prostředí, so its
  // origin names one the account lists, of kind `personal`.
  const buddy = parseShellBuddy(input.buddy);
  if (
    buddy === false ||
    (buddy !== undefined &&
      !shared.environments.some(
        (entry) =>
          entry.kind === "personal" &&
          entry.id === environmentIdOf(buddy.origin),
      ))
  )
    return null;

  // The applications colleagues made available (decision 0231): each of an
  // Organization the document lists, at an https origin.
  const sharedApplications = parseAccountSharedApplications(
    input.sharedApplications,
    shared.organizations,
  );
  if (sharedApplications === false) return null;
  const identity = parseShellIdentity(input.identity);

  // The Applications the person may open (decision 0249): each of an
  // Organization the document lists, at an https origin.
  const applications = parseAccountApplications(
    input.applications,
    shared.organizations,
  );
  if (applications === false) return null;

  return Object.freeze({
    schema: accountSchema,
    locale: shared.locale,
    operator: shared.operator,
    environments: shared.environments,
    organizations: shared.organizations,
    last,
    lastBySpace: Object.freeze(lastBySpace),
    favourites: Object.freeze(favourites),
    preferences: Object.freeze({ openApps }),
    ...(buddy === undefined ? {} : { buddy }),
    ...(sharedApplications === undefined ? {} : { sharedApplications }),
    ...(applications === undefined ? {} : { applications }),
    // Left out when malformed rather than refusing the document: without it
    // the frame is drawn, never left out.
    ...(identity === undefined ? {} : { identity }),
  });
}

/** An Organization's slug as the Dashboard addresses it (its `org_slug`):
 * the manifest's slug lowercased, every run of other characters one `-`,
 * none at either end. The Dashboard derives it so from the same manifest
 * slug and matches `/orgs/<slug>` exactly, so a slug with capitals (`Acme-Co`)
 * is `acme-co` there. Null when nothing is left. The Dashboard disambiguates
 * two GitHub Organizations of one person that reduce to the same slug with a
 * suffix this Environment cannot know; that link then leads to the
 * Dashboard's own not-found page, never to another Organization's. The
 * account document names Organizations by this slug, so the shell's merge
 * compares an Environment's own slugs with the account's in this form. */
export function dashboardSlug(slug: string): string | null {
  const canonical = slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return canonical === "" ? null : canonical;
}

/** The Environment the document is served from; null on a page that
 * belongs to no Environment (`current: null`). */
export function currentEnvironment(shell: Shell): ShellEnvironment | null {
  if (shell.current === null) return null;
  const found = shell.environments.find((entry) => entry.id === shell.current);
  // parseShell guarantees it; a producer's document is parsed before use.
  if (found === undefined) throw new Error("No current Environment");
  return found;
}
