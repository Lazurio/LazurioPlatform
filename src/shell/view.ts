import { buddyAvatarSource } from "./buddy-protocol";
import {
  type AccountVisit,
  currentEnvironment,
  isEnvironmentId,
  type Shell,
  type ShellEnvironment,
  type ShellOrganization,
  type ShellSignedOut,
} from "./contract";
import { inKind } from "./kind-name";
import { fillShell, type ShellCopy, shellMessages } from "./messages";
import type { HostScreens, ScreenName } from "./screen-protocol";

// Pure presentation of the shell document (decision F36, addendum of
// 2026-10-04): the rail of spaces (your personal space, then one avatar per
// Organization), the Environment picker at the head of the left column with
// its list, and the switch Chat · Apps · Automate. The elements in
// elements.ts only draw it. Every Environment is named one way everywhere:
// by its own name or its kind, with a line saying who it is for, never by
// the machine's technical name. The list under the picker and the jump to
// any Environment (⌘⇧E) are one line per Environment (F36's addendum of
// 2026-10-06, `switcherList`, and the keys of both, `switcherKey`).
//
// A page that is no Environment's (F36's addendum of 2026-10-05, a host such
// as the Dashboard; `current: null`) is the personal Dashboard or an
// Organization's Dashboard, as the host's `space` attribute names it
// (`pageOf`). There the rail marks that Organization as the space you are in
// or, on the personal Dashboard, the logo; the column head names the Organization with
// the gear of its Settings and no switch, and draws nothing on the personal
// Dashboard. An Environment's page is drawn exactly as before. With nobody
// signed in (F36's addendum of 2026-10-06, `lazurio.shell-signed-out.v1`) the
// rail is only the logo and the sign-in key (`signedOutRail`).
//
// One Environment is named by one identity wherever the shell or an app
// shows it (F39's addendum of 2026-10-12, `environmentIdentity`): the column
// head's picker, `<lazurio-environment>` in an app, and the bar of the
// Environment browser's view, which takes it from the app around it or from
// its own server. Its glyph, name and who line are the picker's.
//
// Whose an Environment is leads (F36's addendum of 2026-11-03, approved by
// the Organization Owner): a work Environment assigned to a person is named
// by that person (`environmentOwner`), with their GitHub photo, and the switcher
// lists an Organization's Environments under the headings People, Teams and
// Organization (`environmentGroup`), so the heading carries the kind and
// the row says whose it is. The column head says what the Environment is
// under its name (`kindLabels`).

/** A space of the rail: your personal space or one Organization. */
export const personalSpace = "personal";

/** The app a link of the shell leads into. */
export const shellApps = ["chat", "apps", "automate"] as const;
export type ShellApp = (typeof shellApps)[number];

/** Up to two letters of a name: the first letters of its first two words,
 * else its first two letters. */
export function initialsOf(name: string): string {
  const words = name
    .split(/[\s_.-]+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  const letters =
    words.length >= 2
      ? [words[0]?.[0], words[1]?.[0]]
      : [...(words[0] ?? name)].slice(0, 2);
  return letters
    .filter((letter): letter is string => letter !== undefined)
    .join("")
    .toLocaleUpperCase();
}

/** The name an Environment is shown under: the Dashboard's display name
 * where the account gives one (F37's addendum), else its own, else its
 * kind's. */
export const environmentName = (
  environment: ShellEnvironment,
  copy: ShellCopy,
): string =>
  environment.name ?? environment.label ?? copy.names[environment.kind];

/** The quieter line beside an Environment's name, the same rule as the
 * Dashboard's (root decision 0170 addendum 2026-10-15; the brand voice,
 * "Druh Prostředí stačí"). Since F36's addendum of 2026-11-03 the switcher
 * uses it only for the Organization's own Environments and your personal
 * space: a person's work Environment is named by the person, a Team's says
 * its kind as a label, the headings carry the kind, and the column head says
 * the kind (`kindLine`); the root rule awaits a matching addendum. The
 * account's line exactly as the Dashboard words
 * it where it gives one (empty: nothing to add); otherwise its kind, left out
 * where the name already says it, "assigned to @login" for a work
 * Environment of someone other than `viewer`, and "offline" when it is known
 * not to run. Never "only yours" or "shared by the Team"; empty when there is
 * nothing to add, so a default name such as "Pracovní" stands alone. */
export const environmentWho = (
  environment: ShellEnvironment,
  copy: ShellCopy,
  viewer: string | null = null,
): string => {
  if (environment.who !== undefined) return environment.who;
  const kind = copy.kinds[environment.kind];
  const assignee = environment.assignee;
  return [
    saysKind(environmentName(environment, copy), kind) ? null : kind,
    environment.kind === "work" &&
    assignee !== null &&
    assignee.toLowerCase() !== viewer?.toLowerCase()
      ? fillShell(copy.assignedTo, { login: `@${assignee}` })
      : null,
    environment.offline === true ? copy.offline : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
};

/** Whether a name already says a kind: the kind's words as whole words of
 * the name, in any case ("Pracovní 2" says Pracovní, "Team Sales" says
 * Team). */
function saysKind(name: string, kind: string): boolean {
  const words = (text: string) =>
    text
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const named = words(name);
  const said = words(kind);
  return named.some((_, at) =>
    said.every((word, offset) => named[at + offset] === word),
  );
}

const sameSlug = (left: string, right: string) =>
  left.toLowerCase() === right.toLowerCase();

/** The Organization of a slug the document lists. */
export const organizationOf = (
  shell: Shell,
  slug: string,
): ShellOrganization | undefined =>
  shell.organizations.find((entry) => sameSlug(entry.slug, slug));

/** The space an Environment stands in by itself: the personal one for a
 * personal Environment, a workstation and one without an Organization,
 * otherwise its first Organization's, the one that owns it (the producer
 * lists the owner first). */
export function environmentSpace(environment: ShellEnvironment): string {
  return environment.kind === "personal" || environment.kind === "workstation"
    ? personalSpace
    : (environment.organizations[0] ?? personalSpace);
}

/** The Organization an Environment belongs to by itself; none for a
 * personal one and your computer. */
export function environmentOrganization(
  shell: Shell,
  environment: ShellEnvironment,
): ShellOrganization | undefined {
  const space = environmentSpace(environment);
  return space === personalSpace ? undefined : organizationOf(shell, space);
}

/** Where a page is (F36's addendum of 2026-10-05): in an Environment, in
 * the space you are in there; or, on a page that is no Environment's, on an
 * Organization's Dashboard or on the personal Dashboard. */
export type ShellPage =
  | Readonly<{
      kind: "environment";
      environment: ShellEnvironment;
      /** The space you are in (`hereOf`). */
      space: string;
    }>
  | Readonly<{ kind: "organization"; organization: ShellOrganization }>
  | Readonly<{ kind: "dashboard" }>;

/** Where the page is. With a current Environment: the space the host names
 * (`space`, a workstation opened for one Organization) when it is
 * `personal` or a listed Organization, otherwise the current Environment's
 * own (`environmentSpace`). Without one (`current: null`): the Dashboard of
 * the Organization `space` names; without it, with `personal` or with a slug
 * the document does not list, the personal Dashboard. */
export function pageOf(shell: Shell, space: string | null): ShellPage {
  const named =
    space === null || space === personalSpace
      ? undefined
      : organizationOf(shell, space);
  const current = currentEnvironment(shell);
  if (current === null)
    return named === undefined
      ? { kind: "dashboard" }
      : { kind: "organization", organization: named };
  const here =
    space === personalSpace
      ? personalSpace
      : named !== undefined
        ? named.slug
        : environmentSpace(current);
  return { kind: "environment", environment: current, space: here };
}

/** The space you are in, in the document's spelling: on an Environment's
 * page as `pageOf` says, on an Organization's Dashboard that Organization,
 * and none (null) on the personal Dashboard. */
export function hereOf(shell: Shell, space: string | null): string | null {
  const page = pageOf(shell, space);
  return page.kind === "environment"
    ? page.space
    : page.kind === "organization"
      ? page.organization.slug
      : null;
}

/** The Environments of a space, in document order: your personal ones and
 * workstations for the personal space, and for an Organization those that
 * hold it (a workstation holding it among them). */
export function spaceEnvironments(
  shell: Shell,
  space: string,
): readonly ShellEnvironment[] {
  if (space === personalSpace)
    return shell.environments.filter(
      (entry) =>
        entry.kind === "personal" ||
        entry.kind === "workstation" ||
        entry.organizations.length === 0,
    );
  const own = shell.environments.filter(
    (entry) =>
      entry.kind !== "workstation" &&
      entry.organizations.some((slug) => sameSlug(slug, space)),
  );
  const workstations = shell.environments.filter(
    (entry) =>
      entry.kind === "workstation" &&
      entry.organizations.some((slug) => sameSlug(slug, space)),
  );
  return [...own, ...workstations];
}

/** Where a link to an Environment leads, in a space and an app: the app's
 * origin, Apps where the Environment has not that app; a workstation holding
 * several Organizations opens Apps for the space's (`o/<slug>`, the
 * Launchpad's route of one Organization). */
export function environmentHref(
  environment: ShellEnvironment,
  space: string,
  app: ShellApp,
): string {
  const base =
    app === "chat"
      ? environment.apps.chat
      : app === "automate"
        ? environment.apps.automate
        : null;
  if (base !== null) return base;
  const apps = environment.apps.apps;
  if (space === personalSpace || environment.organizations.length < 2)
    return apps;
  const root = apps.endsWith("/") ? apps : `${apps}/`;
  return `${root}o/${encodeURIComponent(space)}`;
}

export type RailSpace = Readonly<{
  space: string;
  /** Its label: the space's name, nothing else (F36's addendum of
   * 2026-10-16). */
  title: string;
  href: string;
  active: boolean;
  /** The Organization's avatar or initials; the personal space's Buddy
   * (`buddyPicture`) and your initials, which stand in where he is absent
   * or his picture does not load. */
  avatar: string | null;
  initials: string | null;
}>;

/** What stands for your personal space where Buddy's picture is absent or
 * does not load: your initials, else the person icon, never an empty mark. */
export function personalStandIn(
  space: Pick<RailSpace, "initials">,
): Readonly<
  { kind: "initials"; text: string } | { kind: "icon"; icon: "user" }
> {
  return space.initials !== null && space.initials !== ""
    ? { kind: "initials", text: space.initials }
    : { kind: "icon", icon: "user" };
}

/** The rail: your personal space when you have one, then every
 * Organization of the document in its order. The personal space is listed
 * only while it holds an Environment of yours (`spaceEnvironments`) or you
 * are in it: personal Environments are not offered by self-service yet
 * (product decision of 2026-10-16), so an empty personal space would be an
 * entry point to nothing. It appears by itself once one exists. A click
 * leads to the space's last Environment (`last`, by space: the account's or what this browser remembers), else its first;
 * a space without one leads to its Dashboard. On an Environment's page it
 * stays in the rail's app (`app`): from Chat you stay in Chat, from Automate
 * in Automate. On a page that is no Environment's (`app` null, F36's addendum
 * of 2026-10-05) an Organization opens Apps (F36's addendum of 2026-11-09),
 * never the app its last visit recorded; your personal space's last
 * Environment opens in the app its visit recorded, any other in Apps.
 * `here` is the space you are in; none on the personal Dashboard. */
export function railSpaces(
  shell: Shell,
  copy: ShellCopy,
  options: Readonly<{
    here: string | null;
    app: ShellApp | null;
    last: (space: string) => string | AccountVisit | null;
  }>,
): readonly RailSpace[] {
  const space = (
    id: string,
    title: string,
    dashboard: string,
    marks: Readonly<{ avatar: string | null; initials: string | null }>,
  ): RailSpace => {
    const environments = spaceEnvironments(shell, id);
    const remembered = options.last(id);
    const visit =
      typeof remembered === "string"
        ? { environment: remembered, app: null }
        : remembered;
    const last = environments.find((entry) => entry.id === visit?.environment);
    const target = last ?? environments[0];
    // Off an Environment's page an Organization opens Apps, not the app of
    // its last visit (F36's addendum of 2026-11-09).
    const recorded =
      id === personalSpace && last !== undefined ? visit?.app : null;
    const app: ShellApp = options.app ?? recorded ?? "apps";
    return Object.freeze({
      space: id,
      title,
      // A space without an Environment (an Organization the account lists
      // from the person's memberships) leads to its Dashboard.
      href: target === undefined ? dashboard : environmentHref(target, id, app),
      active: options.here === id,
      ...marks,
    });
  };
  const personal =
    options.here === personalSpace ||
    spaceEnvironments(shell, personalSpace).length > 0
      ? [
          space(personalSpace, copy.personal, shell.dashboard, {
            avatar: buddyPicture(shell),
            initials: shell.operator.initials,
          }),
        ]
      : [];
  return [
    ...personal,
    ...shell.organizations.map((organization) =>
      space(organization.slug, organization.name, organization.dashboard, {
        avatar: organization.avatar,
        initials: initialsOf(organization.name),
      }),
    ),
  ];
}

/** The logo at the top of the rail: the personal Dashboard, marked as the
 * page you are on (`aria-current="page"`) when you are on it (F36's
 * addendum of 2026-10-05); no space is marked then. */
export function railHome(
  shell: Shell,
  space: string | null,
): Readonly<{ href: string; current: boolean }> {
  return Object.freeze({
    href: shell.dashboard,
    current: pageOf(shell, space).kind === "dashboard",
  });
}

/** An entry of the account's menu. `announce`: a link the host may take
 * over (`lazurio-navigate`, as every link on the page's origin); the sign-out
 * never is one, because the gateway serves it and no host's router may stand
 * in for it. */
export type RailAccountEntry = Readonly<{
  kind: "settings" | "sign-out";
  href: string;
  label: string;
  announce: boolean;
}>;

/** The person's account at the foot of the rail: its accessible name, which
 * is its label too (the name alone, F36's addendum of 2026-10-16), and either
 * the link to the account settings or the menu it opens. */
export type RailAccount = Readonly<{
  label: string;
}> &
  (
    | Readonly<{ kind: "link"; href: string }>
    | Readonly<{ kind: "menu"; entries: readonly RailAccountEntry[] }>
  );

/** The account at the foot of the rail (F36's addendum of 2026-10-16, the
 * shell wireframe's menu of the account). Without a sign-out in the document
 * it is the link to the account settings it always was. With one it opens a
 * menu of the two: "Nastavení účtu" and "Odhlásit", which ends this
 * Environment's session and the Lazurio account's in this browser
 * (Machines#358). The sign-out is a plain navigation to the address the
 * document names (`announce: false`). */
export function railAccount(shell: Shell, copy: ShellCopy): RailAccount {
  if (shell.signOut === undefined)
    return Object.freeze({
      kind: "link",
      href: shell.account,
      label: copy.account,
    });
  return Object.freeze({
    kind: "menu",
    label: copy.account,
    entries: Object.freeze([
      Object.freeze({
        kind: "settings",
        href: shell.account,
        label: copy.accountSettings,
        announce: true,
      }),
      Object.freeze({
        kind: "sign-out",
        href: shell.signOut,
        label: copy.signOut,
        announce: false,
      }),
    ]),
  });
}

/** An item of the rail while nobody is signed in. */
export type SignedOutRailItem = Readonly<{
  /** `home`: the Lazurio logo at the top; `sign-in`: the key at the foot,
   * where a person's account stands. */
  kind: "home" | "sign-in";
  href: string;
  /** Its accessible name and its label. */
  label: string;
}>;

export type SignedOutRail = Readonly<{
  /** The rail's accessible name. */
  label: string;
  items: readonly SignedOutRailItem[];
}>;

/** The rail on a host's page with nobody signed in (F36's addendum of
 * 2026-10-06; the Dashboard's wireframe, 2.8): the Lazurio logo and the key
 * "Přihlásit Lazurio účtem", both leading to where sign-in starts, in the
 * signed-in rail's order. Nothing else: no search and no ⌘⇧E, no spaces, no
 * "+" and no account, for there is no person. The logo keeps its name and
 * label (the Dashboard, which sign-in leads to) and is not the page you are
 * on: it leads to sign-in, not to this page. */
export function signedOutRail(
  signedOut: ShellSignedOut,
  copy: ShellCopy,
): SignedOutRail {
  const item = (entry: SignedOutRailItem) => Object.freeze(entry);
  return Object.freeze({
    label: copy.signedOutRail,
    items: Object.freeze([
      item({ kind: "home", href: signedOut.signIn, label: copy.dashboard }),
      item({ kind: "sign-in", href: signedOut.signIn, label: copy.signIn }),
    ]),
  });
}

/** The mark the picker draws beside a name: the Organization's avatar (its
 * initials where it has none or the picture does not load, and its name for
 * the words), your initials, or the kind's icon. Display data only, so it
 * may cross to a framed view as it is (F39's addendum of 2026-10-12). */
export type EnvironmentGlyph =
  | Readonly<{
      kind: "avatar";
      /** The Organization's name. */
      organization: string;
      avatar: string | null;
      initials: string;
    }>
  | Readonly<{ kind: "initials"; text: string }>
  | Readonly<{
      kind: "icon";
      icon: "laptop" | "user" | "users" | "bot" | "building";
    }>
  /** The person a work Environment is assigned to (F36's addendum of
   * 2026-11-03): their GitHub photo, round, and their initials where it
   * does not load; their name for the words. `organization`, where the
   * page knows it, is the Organization the Environment belongs to, drawn
   * as a badge on the photo's corner (F39's addendum of 2026-11-16): an
   * optional member of v1, which an older view skips. */
  | Readonly<{
      kind: "person";
      name: string;
      avatar: string | null;
      initials: string;
      organization?: OrganizationBadge;
    }>;

/** An Organization's badge on a person's photo (F39's addendum of
 * 2026-11-16): its name for the words, its avatar, and its initials where
 * it has none or the picture does not load. */
export type OrganizationBadge = Readonly<{
  name: string;
  avatar: string | null;
  initials: string;
}>;

export const organizationBadge = (
  organization: ShellOrganization,
): OrganizationBadge =>
  Object.freeze({
    name: organization.name,
    avatar: organization.avatar,
    initials: initialsOf(organization.name),
  });

/** An Organization's mark: its avatar, its initials and its name. */
export const organizationGlyph = (
  organization: ShellOrganization,
): EnvironmentGlyph =>
  Object.freeze({
    kind: "avatar",
    organization: organization.name,
    avatar: organization.avatar,
    initials: initialsOf(organization.name),
  });

const kindIcons = {
  personal: "user",
  work: "user",
  team: "users",
  automated: "bot",
  workstation: "laptop",
} as const;

/** A GitHub account's photo, as the shell document gives the operator's. */
export const githubPhoto = (login: string): string =>
  `https://github.com/${encodeURIComponent(login)}.png?size=96`;

/** Text compared by its letters and digits only, without case or accents,
 * so "Pracovní", "pracovni" and "PRACOVNÍ" are one. */
const folded = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

// A work Environment's default names, in both languages: the Dashboard's
// name of a work Environment without a name of its own.
const defaultWorkNames = new Set(
  (["cs", "en"] as const).map((locale) =>
    folded(shellMessages(locale).names.work),
  ),
);

/** Whom a work Environment is assigned to, as the switcher names it (F36's
 * addendum of 2026-11-03): its login, the person's name where the document
 * gives it (`assigneeName`), and the name of its own an Organization Admin
 * or the person gave it (`name`, the Dashboard's), where that is no default kind name and
 * does not just restate the login or the person's name. Null for any other
 * Environment: a Team's, the Organization's own (server services, an
 * Automated one), a personal one, your computer. */
export type EnvironmentOwner = Readonly<{
  login: string;
  name: string | null;
  ownName: string | null;
}>;

export function environmentOwner(
  environment: ShellEnvironment,
): EnvironmentOwner | null {
  if (environment.kind !== "work" || environment.assignee === null) return null;
  const login = environment.assignee;
  const name = environment.assigneeName ?? null;
  const own = environment.name ?? null;
  const restates =
    own === null ||
    defaultWorkNames.has(folded(own)) ||
    folded(own) === folded(login) ||
    (name !== null && folded(own) === folded(name));
  return Object.freeze({ login, name, ownName: restates ? null : own });
}

/** The word a person's Environment is named by: the name of its own where
 * it has one (an Organization Admin's or the person's), else the person's name, else
 * their login. */
const ownerTitle = (owner: EnvironmentOwner): string =>
  owner.ownName ?? owner.name ?? owner.login;

/** The quieter line of a row in the switcher (F36's addendum of
 * 2026-11-03): under a person their whole `@login`, and their name where
 * the row shows the Environment's own name; under a Team its kind as a label
 * ("Týmové Prostředí"); under any other the line `environmentWho` says (the
 * Dashboard's line of whom it is for, else its kind). "offline" where it is
 * known not to run. Never "assigned to @login" under the person's name. */
function rowWho(
  environment: ShellEnvironment,
  owner: EnvironmentOwner | null,
  copy: ShellCopy,
  viewer: string | null,
): string {
  if (owner === null)
    return environment.kind === "team"
      ? kindLine(environment, environmentName(environment, copy), copy)
      : environmentWho(environment, copy, viewer);
  return [
    owner.ownName === null ? null : owner.name,
    ownerTitle(owner) === owner.login ? null : `@${owner.login}`,
    environment.offline === true ? copy.offline : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** A person's mark: their photo, their initials where it does not load,
 * and the badge of the Organization the Environment belongs to where one is
 * given (a head names it; a row of the list does not, its heading does). */
const ownerGlyph = (
  owner: EnvironmentOwner,
  organization?: ShellOrganization,
): EnvironmentGlyph =>
  Object.freeze({
    kind: "person",
    name: owner.name ?? owner.login,
    avatar: githubPhoto(owner.login),
    initials: initialsOf(owner.name ?? owner.login).slice(0, 2),
    ...(organization === undefined
      ? {}
      : { organization: organizationBadge(organization) }),
  });

/** The kind under an Environment's name in its head (F36's addendum of
 * 2026-11-03: "Pracovní Prostředí", "Týmové Prostředí"), and "offline" when
 * it is known not to run; the kind is left out where the name is the kind's
 * own word. */
function kindLine(
  environment: ShellEnvironment,
  name: string,
  copy: ShellCopy,
) {
  const kind = copy.kindLabels[environment.kind];
  const plain = folded(name);
  return [
    plain === folded(copy.names[environment.kind]) || plain === folded(kind)
      ? null
      : kind,
    environment.offline === true ? copy.offline : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** Buddy's picture where the document names his origin (`buddy`, decision
 * F60): the personal space's mark (root decision 0207, the prototype's
 * Buddy on a rounded square as an Organization's mark, Matěj 2026-10-17 and
 * 2026-11-05). The same address the bubble draws; null without Buddy. */
export const buddyPicture = (shell: Shell): string | null =>
  buddyAvatarSource(shell.buddy?.origin);

/** What the picker shows of an Environment in a space: the photo of the
 * person a work Environment is assigned to (F36's addendum of 2026-11-03),
 * with the badge of the space's Organization on its corner (F39's addendum
 * of 2026-11-16),
 * Buddy's picture for a personal one where the document names Buddy (your
 * initials, else those of `name`, if it does not load; F36's addendum of
 * 2026-11-05), else your initials, the space's Organization's mark where
 * the space is one, the kind's icon otherwise. `name` is what the head names
 * it, so the picture's label never adds a word to it (`identityText`). */
export function environmentGlyph(
  shell: Shell,
  environment: ShellEnvironment,
  space: string,
  name: string,
): EnvironmentGlyph {
  const owner = environmentOwner(environment);
  const organization =
    space === personalSpace ? undefined : organizationOf(shell, space);
  if (owner !== null) return ownerGlyph(owner, organization);
  const picture = buddyPicture(shell);
  if (environment.kind === "personal" && picture !== null)
    return {
      kind: "avatar",
      organization: name,
      avatar: picture,
      initials: shell.operator.initials ?? initialsOf(name),
    };
  if (environment.kind === "personal" && shell.operator.initials !== null)
    return { kind: "initials", text: shell.operator.initials };
  return organization !== undefined
    ? organizationGlyph(organization)
    : { kind: "icon", icon: kindIcons[environment.kind] };
}

/** What a head draws of what it names: its glyph, its name and, quieter
 * under or beside it, who it is for (`drawIdentity`). */
export type IdentityLook = Readonly<{
  glyph: EnvironmentGlyph;
  name: string;
  who: string;
}>;

// The kind's own words, in both languages: a personal Environment named by
// nothing else has no name of its own.
const defaultPersonalNames = new Set(
  (["cs", "en"] as const).flatMap((locale) => {
    const { names, kinds, kindLabels } = shellMessages(locale);
    return [names.personal, kinds.personal, kindLabels.personal].map(folded);
  }),
);

/** Where the person is, for the foot of Chat's panel and the head of its menu
 * (F36's addendum of 2027-01-01): the Organization first, under it what the
 * Environment is called and its kind, and a mark of whose it is. Who is signed
 * in is no part of it. A personal Environment is led by its own name, else by
 * its person. */
export type PanelPlace = Readonly<{
  title: string;
  detail: string | null;
  /** `account`: the picture of the person signed in. */
  mark:
    | Readonly<{ kind: "account" }>
    | Readonly<{ kind: "person"; avatar: string; initials: string }>
    | Readonly<{
        kind: "icon";
        icon: (typeof kindIcons)[keyof typeof kindIcons] | "building";
      }>;
  organization?: OrganizationBadge;
}>;

export function panelPlace(
  shell: Shell,
  environment: ShellEnvironment,
  copy: ShellCopy,
): PanelPlace {
  const { kind } = environment;
  const owner = environmentOwner(environment);
  const viewer = shell.operator.login;
  const mark: PanelPlace["mark"] =
    kind === "personal" ||
    (owner !== null && owner.login.toLowerCase() === viewer?.toLowerCase())
      ? { kind: "account" }
      : owner !== null
        ? {
            kind: "person",
            avatar: githubPhoto(owner.login),
            initials: initialsOf(owner.name ?? owner.login).slice(0, 2),
          }
        : // Work that belongs to no person is the Organization's.
          {
            kind: "icon",
            icon: kind === "work" ? "building" : kindIcons[kind],
          };
  const organization = environmentOrganization(shell, environment);
  if (organization === undefined) {
    const given = environment.name ?? environment.label;
    const title =
      kind !== "personal"
        ? environmentName(environment, copy)
        : given !== null && !defaultPersonalNames.has(folded(given))
          ? given
          : (viewer ?? copy.kindLabels.personal);
    const label = copy.kindLabels[kind];
    return { title, detail: saysKind(title, label) ? null : label, mark };
  }
  const name =
    owner === null ? environmentName(environment, copy) : ownerTitle(owner);
  return {
    title: organization.name,
    detail: saysKind(name, copy.kinds[kind])
      ? name
      : `${name} · ${copy.kinds[kind]}`,
    mark,
    organization: organizationBadge(organization),
  };
}

/** The person signed in, for the panel's menu: their name where one of their
 * own Environments gives it, else their login alone. The documents carry no
 * e-mail. */
export function panelAccount(
  shell: Shell,
  copy: ShellCopy,
): Readonly<{ title: string; detail: string | null }> {
  const { login } = shell.operator;
  if (login === null) return { title: copy.account, detail: null };
  const name = shell.environments.find(
    (environment) =>
      environment.assigneeName !== undefined &&
      environment.assignee?.toLowerCase() === login.toLowerCase(),
  )?.assigneeName;
  return name === undefined
    ? { title: login, detail: null }
    : { title: name, detail: `@${login}` };
}

/** How the shell names one Environment wherever it shows it (F39's addendum
 * of 2026-10-12): the column head's picker, `<lazurio-environment>`, and the
 * bar and title of the Environment browser's view. */
export type EnvironmentIdentity = IdentityLook &
  Readonly<{
    /** The Environment's id (`isEnvironmentId`). */
    id: string;
  }>;

/** One Environment's identity (F36's addendum of 2026-11-03): a person's
 * work Environment by that person (`environmentOwner`), every other by its
 * name, and under it what it is, its kind as a label (`kindLine`), never
 * whom else it is assigned to: the name or the photo says that. */
function identityOf(
  shell: Shell,
  environment: ShellEnvironment,
  copy: ShellCopy,
  space: string,
): EnvironmentIdentity {
  const owner = environmentOwner(environment);
  const name =
    owner === null ? environmentName(environment, copy) : ownerTitle(owner);
  return Object.freeze({
    id: environment.id,
    name,
    who: kindLine(environment, name, copy),
    glyph: environmentGlyph(shell, environment, space, name),
  });
}

/** The identity of the Environment `id` in a document, the person's account
 * merged in where the page has it (so a Dashboard name and who line show):
 * `environmentName`, `environmentWho` and `environmentGlyph` in the space
 * the Environment stands in by itself (`environmentSpace`), or in `space`
 * where the page knows better (a workstation opened for one Organization).
 * The only rule that names an Environment; never by the machine's technical
 * name or an address. Null for an id the document does not list. */
export function environmentIdentity(
  shell: Shell,
  id: string,
  copy: ShellCopy,
  space?: string,
): EnvironmentIdentity | null {
  const environment = shell.environments.find((entry) => entry.id === id);
  return environment === undefined
    ? null
    : identityOf(
        shell,
        environment,
        copy,
        space ?? environmentSpace(environment),
      );
}

/** How the app around a framed view of the Environment browser answers the
 * view's question (F39's addendum of 2026-10-12): its Environment in its own
 * space. A view belongs to a hosted Environment, which holds one Organization
 * (or is personal), so each page of its apps stands in that same space and
 * every column head of them names it alike. A workstation has no view: its
 * id, `local`, is never answered, so a view whose address reads as `local`
 * (a person's own Environment with that slug) is never named as this
 * computer (Pablo's review of #339). Null too for an Environment the
 * document does not know. */
export function viewIdentity(
  shell: Shell,
  environment: string,
  copy: ShellCopy,
): EnvironmentIdentity | null {
  const found = shell.environments.find((entry) => entry.id === environment);
  return found === undefined || found.kind === "workstation"
    ? null
    : environmentIdentity(shell, environment, copy);
}

/** The identity `<lazurio-environment>` draws for its attributes: of the
 * Environment `environment` names (an Environment id, in any case), else of
 * the page's own (`current`), in the language `lang` names, else the
 * document's. For the page's own Environment, `space` is the page's space as
 * the host names it to the column head, read by the same rule (`pageOf`), so
 * that the element and the column head of one page name it alike also on a
 * workstation opened for one Organization (Pablo's review of #339). Another
 * Environment, and the page's own without `space`, stands in its own space
 * (`environmentSpace`). Null for a value that is no id, an Environment the
 * document does not know, and a page that is no Environment's without the
 * attribute. */
export function elementIdentity(
  shell: Shell,
  environment: string | null,
  lang: string | null,
  space: string | null = null,
): EnvironmentIdentity | null {
  const named = environment?.trim().toLowerCase() ?? "";
  const id = named === "" ? shell.current : named;
  if (id === null || !isEnvironmentId(id)) return null;
  const page =
    id === shell.current && space !== null ? pageOf(shell, space) : null;
  return environmentIdentity(
    shell,
    id,
    shellMessages(lang === "cs" || lang === "en" ? lang : shell.locale),
    page?.kind === "environment" ? page.space : undefined,
  );
}

/** The Organization a glyph shows, in words: whose avatar the mark is, or
 * whose badge is on a person's photo (F39's addendum of 2026-11-16); null
 * where it shows none or the name already is the Organization's. */
export function identityOrganization(identity: IdentityLook): string | null {
  const glyph = identity.glyph;
  const organization =
    glyph.kind === "avatar"
      ? glyph.organization
      : glyph.kind === "person"
        ? (glyph.organization?.name ?? null)
        : null;
  return organization === identity.name ? null : organization;
}

/** An identity in words, where nothing draws its mark (a tab's title, a
 * tooltip): the Organization its glyph shows (`identityOrganization`), the
 * name and who it is for. */
export function identityText(identity: IdentityLook): string {
  return [identityOrganization(identity), identity.name, identity.who]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
}

/** A page's title with the identity of its Environment after it (`<page> —
 * <identity in words>`): a browser's tab strip shows only a title's start,
 * so the page's own words go first and its tabs stay apart (Matěj's smoke
 * test in Codex Desktop, 2026-10-12). Either part alone where the other is
 * missing. */
export function titleWithIdentity(
  title: string,
  identity: IdentityLook | null,
): string {
  return [title, identity === null ? "" : identityText(identity)]
    .filter((part) => part !== "")
    .join(" — ");
}

/** One line of the list: an Environment's glyph, its name and, quieter
 * under it, who it is for; the current one is marked. A person's work
 * Environment (F36's addendum of 2026-11-03) is named by the person, with
 * their whole `@login` under it; a Team's by its name over "Týmové
 * Prostředí"; the Organization's own by its name over the Dashboard's line
 * of whom it is for. */
export type SwitcherRow = Readonly<{
  id: string;
  name: string;
  who: string;
  href: string;
  current: boolean;
  /** A row's glyph: the person's photo for a person's work Environment,
   * Buddy's picture or your initials for a personal Environment, otherwise
   * its kind's icon, never an Organization's tile (the space is the picker's
   * own, a title or a head above). */
  glyph:
    | Exclude<EnvironmentGlyph, { kind: "avatar" }>
    | Readonly<{ kind: "buddy"; picture: string; initials: string }>;
}>;

/** The headings an Organization's Environments are listed under (F36's
 * addendum of 2026-11-03): the people they are assigned to, the Teams, and
 * the Organization's own. */
export type SwitcherGroupKind = "people" | "teams" | "organization";

/** Rows under one heading. Your personal space has one group without a
 * heading (`kind` and `title` null). */
export type SwitcherGroup = Readonly<{
  kind: SwitcherGroupKind | null;
  title: string | null;
  rows: readonly SwitcherRow[];
}>;

/** The heading an Environment of an Organization is listed under (F36's
 * addendum of 2026-11-03): People for a work Environment assigned to a
 * person and for your computer, which is yours; Teams for a Team's; the
 * Organization for the rest, which belong to no person (server services, an
 * Automated Environment). */
export function environmentGroup(
  environment: ShellEnvironment,
): SwitcherGroupKind {
  if (environment.kind === "team") return "teams";
  return environmentOwner(environment) !== null ||
    environment.kind === "workstation"
    ? "people"
    : "organization";
}

const groupOrder: readonly SwitcherGroupKind[] = [
  "people",
  "teams",
  "organization",
];

export type SwitcherSection = Readonly<{
  space: string;
  /** The space's name above its rows where nothing else names it: your
   * personal Environments in the jump, every space once "Všechny
   * Organizace" widened the picker. Null under an Organization's head and
   * for the picker's own space. */
  title: string | null;
  /** An Organization's head above its Environments, leading to its
   * Dashboard: only in the jump to any Environment (⌘⇧E), never under the
   * picker, which picks Environments only. `current` on that Dashboard (a
   * page that is no Environment's). */
  head: Readonly<{
    organization: ShellOrganization;
    href: string;
    current: boolean;
  }> | null;
  /** Every row of the section, in the order of its groups. */
  rows: readonly SwitcherRow[];
  /** The rows under their headings: an Organization's in People, Teams and
   * Organization, none of them empty; your personal space's under none. */
  groups: readonly SwitcherGroup[];
  /** The line under an Organization without an Environment while nothing is
   * searched ("Tady nemáš žádný Environment."); null otherwise. */
  empty: string | null;
}>;

/** Where the list of Environments is: under the column head's picker
 * (`picker`, the space you are in until "Všechny Organizace" widens it) or
 * the jump to any Environment (`jump`, ⌘⇧E, every space). */
export type SwitcherKind = "picker" | "jump";

/** The list as the elements draw it (F36's addendum of 2026-10-06, the
 * wireframe's compact picker, design-system-lazurio `lz-menu-item--compact`). */
export type SwitcherList = Readonly<{
  /** The search field's placeholder; null where the list has no field: under
   * the picker while its space has seven Environments or fewer. */
  search: string | null;
  sections: readonly SwitcherSection[];
  /** "Nic takového tu není." where a list of every space or a search finds
   * nothing; null otherwise. */
  nothing: string | null;
  /** "Všechny Organizace", the only thing at the picker's foot until it
   * widens the list; null once widened and in the jump. */
  widen: string | null;
  /** The keys the jump's foot names (↑↓, Enter, Esc); none under the
   * picker, which works as any menu. */
  hints: readonly Readonly<{ key: string; word: string }>[];
  /** The entry the cursor is on when the list is drawn afresh (it opens,
   * widens or is searched), heads and rows counted in their order: under
   * the picker as it opens the current Environment, else the first;
   * widened, searched and in the jump the first. */
  start: number;
}>;

/** The most Environments the picker lists without a search field; a space
 * with more gets one (Anička 2026-10-04: a handful needs no search). */
const pickerWithoutSearch = 7;

/** The list of the picker (`picker`: the space you are in, `widened` every
 * space) and of the jump (`jump`: every space): your personal Environments,
 * then each Organization's, one line each, the current one marked, filtered
 * by `query` against the space, the name, who it is for, the person's login
 * and name and the heading. An Organization's Environments stand under
 * their headings (F36's addendum of 2026-11-03, `environmentGroup`) in all
 * three lists, since a row no longer says its kind: People (yours first),
 * Teams, Organization, each in the document's order. Only the jump
 * has an Organization's head, which leads to its Dashboard and stays while
 * it matches; under the picker an Organization's Dashboard is its name in
 * the page's head (the Launchpad's Apps). A space stays listed empty only
 * when it is the one asked for. On an Organization's Dashboard (no current
 * Environment, `here` that Organization) no Environment is current, and in
 * the jump its head is; on the personal Dashboard (`here` null) nothing is
 * current. */
export function switcherList(
  shell: Shell,
  copy: ShellCopy,
  options: Readonly<{
    kind: SwitcherKind;
    here: string | null;
    /** Under the picker: "Všechny Organizace" widened it to every space. */
    widened: boolean;
    app: ShellApp;
    query: string;
  }>,
): SwitcherList {
  const jump = options.kind === "jump";
  const all = jump || options.widened;
  const words = options.query.trim().toLocaleLowerCase();
  const matches = (...parts: string[]) =>
    words === "" || parts.join(" ").toLocaleLowerCase().includes(words);
  const viewer = shell.operator.login?.toLowerCase() ?? null;
  const row = (environment: ShellEnvironment, space: string): SwitcherRow => {
    const owner = environmentOwner(environment);
    const picture = buddyPicture(shell);
    const name =
      owner === null ? environmentName(environment, copy) : ownerTitle(owner);
    const glyph: SwitcherRow["glyph"] =
      owner !== null
        ? (ownerGlyph(owner) as SwitcherRow["glyph"])
        : environment.kind === "personal" && picture !== null
          ? {
              kind: "buddy",
              picture,
              initials: shell.operator.initials ?? initialsOf(name),
            }
          : environment.kind === "personal" && shell.operator.initials !== null
            ? { kind: "initials", text: shell.operator.initials }
            : {
                kind: "icon",
                // Work that belongs to no person is the Organization's.
                icon:
                  environment.kind === "work"
                    ? "building"
                    : kindIcons[environment.kind],
              };
    return Object.freeze({
      id: environment.id,
      name,
      who: rowWho(environment, owner, copy, shell.operator.login),
      href: environmentHref(environment, space, options.app),
      current: environment.id === shell.current && options.here === space,
      glyph,
    });
  };
  /** What a search finds a row by besides its words: the person's login
   * and name. */
  const terms = (environment: ShellEnvironment): string[] => {
    const owner = environmentOwner(environment);
    return owner === null ? [] : [owner.login, owner.name ?? ""];
  };
  /** Yours first among the people, each group in the document's order. */
  const yours = (environment: ShellEnvironment): boolean =>
    environment.kind === "workstation" ||
    (viewer !== null && environment.assignee?.toLowerCase() === viewer);
  const nameOf = (space: string) =>
    (space === personalSpace ? undefined : organizationOf(shell, space))
      ?.name ?? copy.personal;
  const own = options.here ?? personalSpace;
  const spaces = all
    ? [personalSpace, ...shell.organizations.map((entry) => entry.slug)]
    : [own];
  const sections = spaces.flatMap((space): SwitcherSection[] => {
    const organization =
      space === personalSpace ? undefined : organizationOf(shell, space);
    const name = nameOf(space);
    const listed = spaceEnvironments(shell, space);
    const groups: SwitcherGroup[] =
      organization === undefined
        ? [
            {
              kind: null,
              title: null,
              rows: listed
                .map((environment) => row(environment, space))
                .filter((entry) => matches(name, entry.name, entry.who)),
            },
          ]
        : groupOrder.map((kind) => {
            const title = copy.groups[kind];
            const members = listed.filter(
              (environment) => environmentGroup(environment) === kind,
            );
            const ordered =
              kind === "people"
                ? [
                    ...members.filter(yours),
                    ...members.filter((environment) => !yours(environment)),
                  ]
                : members;
            return {
              kind,
              title,
              rows: ordered.flatMap((environment) => {
                const entry = row(environment, space);
                return matches(
                  name,
                  entry.name,
                  entry.who,
                  title,
                  ...terms(environment),
                )
                  ? [entry]
                  : [];
              }),
            };
          });
    const shown = groups
      .filter((group) => group.rows.length > 0)
      .map((group) =>
        Object.freeze({ ...group, rows: Object.freeze(group.rows) }),
      );
    const rows = shown.flatMap((group) => group.rows);
    const head =
      jump &&
      organization !== undefined &&
      matches(organization.name, copy.organizationDashboard)
        ? Object.freeze({
            organization,
            href: organization.dashboard,
            current: shell.current === null && options.here === space,
          })
        : null;
    if (rows.length === 0 && head === null && (all || words !== "")) return [];
    return [
      Object.freeze({
        space,
        title: head === null && all ? name : null,
        head,
        rows: Object.freeze(rows),
        groups: Object.freeze(shown),
        empty:
          organization !== undefined && rows.length === 0 && words === ""
            ? copy.noEnvironment
            : null,
      }),
    ];
  });
  const entries = sections.flatMap((section) => [
    ...(section.head === null ? [] : [section.head.current]),
    ...section.rows.map((entry) => entry.current),
  ]);
  const searchable =
    all || spaceEnvironments(shell, own).length > pickerWithoutSearch;
  return Object.freeze({
    search: !searchable
      ? null
      : all
        ? copy.searchAll
        : fillShell(copy.searchIn, { name: nameOf(own) }),
    sections: Object.freeze(sections),
    nothing:
      entries.length === 0 && (all || words !== "") ? copy.nothing : null,
    widen: jump || options.widened ? null : copy.widen,
    hints: Object.freeze(
      jump
        ? [
            { key: "↑↓", word: copy.choose },
            { key: "Enter", word: copy.go },
            { key: "Esc", word: copy.close },
          ]
        : [],
    ),
    start: all || words !== "" ? 0 : Math.max(0, entries.indexOf(true)),
  });
}

/** What a key does in the list of Environments: ↓ and ↑ move the cursor
 * through its entries and wrap; Home and End take the first and the last,
 * except in the search field, whose caret they move; Enter opens the entry
 * under the cursor; Escape closes the list. `focus` is where the key was
 * pressed: the search field, an entry of the list (the picker without a
 * field moves the focus itself), or another control (the button "Všechny
 * Organizace"), which keeps every key but Escape. Null: the key is not the
 * list's. */
export function switcherKey(
  key: string,
  at: Readonly<{
    cursor: number;
    count: number;
    focus: "field" | "entry" | "other";
  }>,
):
  | Readonly<{ kind: "move"; cursor: number }>
  | Readonly<{ kind: "open" }>
  | Readonly<{ kind: "close" }>
  | null {
  if (key === "Escape") return { kind: "close" };
  if (at.focus === "other" || at.count === 0) return null;
  const last = at.count - 1;
  const cursor = Math.min(Math.max(at.cursor, 0), last);
  switch (key) {
    case "ArrowDown":
      return { kind: "move", cursor: cursor === last ? 0 : cursor + 1 };
    case "ArrowUp":
      return { kind: "move", cursor: cursor === 0 ? last : cursor - 1 };
    case "Home":
      return at.focus === "entry" ? { kind: "move", cursor: 0 } : null;
    case "End":
      return at.focus === "entry" ? { kind: "move", cursor: last } : null;
    case "Enter":
      return { kind: "open" };
    default:
      return null;
  }
}

export type SwitchTab = Readonly<{
  app: ShellApp;
  label: string;
  /** Null where the Environment has no such app: the tab is shown
   * disabled with `missing` as its title. */
  href: string | null;
  missing: string | null;
  active: boolean;
}>;

/** The switch Chat · Apps · Automate of the current Environment, `active`
 * being the app the switch sits in (none inside Settings); none on a page
 * that is no Environment's. */
export function switchTabs(
  shell: Shell,
  copy: ShellCopy,
  active: ShellApp | null,
): readonly SwitchTab[] {
  const environment = currentEnvironment(shell);
  if (environment === null) return [];
  const { apps } = environment;
  const href: Readonly<Record<ShellApp, string | null>> = {
    chat: apps.chat,
    apps: apps.apps,
    automate: apps.automate,
  };
  // "Chat v tomto Týmovém Prostředí neběží" (decision F28's addendum of
  // 2026-10-18).
  const missing: Readonly<Record<ShellApp, string | null>> = {
    chat: inKind(copy.chatMissing, environment.kind),
    apps: null,
    automate: inKind(copy.automateMissing, environment.kind),
  };
  return shellApps.map((app) =>
    Object.freeze({
      app,
      label: copy[app],
      href: href[app],
      missing: href[app] === null ? missing[app] : null,
      active: app === active,
    }),
  );
}

/** A product of the switch Lazurio Chat · Lazurio Bots
 * (`<lazurio-product>`). */
export type Product = Readonly<{
  app: "chat" | "automate";
  name: string;
  href: string;
  current: boolean;
}>;

/** The products the switch offers in the one the host sits in (`active`),
 * in a fixed order (F36's addendum of 2026-12-29): that one, which leads to
 * its own start, and the other where the current Environment has it, on its
 * own address. None where the document does not permit Chat's panel
 * (`chatPanel`), so the switch exists only where the new Chat does. */
export function products(
  shell: Shell,
  copy: ShellCopy,
  active: string | null,
): readonly Product[] {
  const environment = currentEnvironment(shell);
  if (shell.chatPanel !== true || environment === null) return [];
  if (active !== "chat" && active !== "automate") return [];
  return (["chat", "automate"] as const).flatMap((app) => {
    const current = app === active;
    const href = current ? "/" : environment.apps[app];
    return href === null
      ? []
      : [{ app, name: copy.products[app], href, current }];
  });
}

/** The origin of the Chat the switch in Lazurio Bots leads to, null where it
 * leads to none. */
export function botsChatOrigin(shell: Shell, base: string): string | null {
  const chat = botsChat(shell, "automate");
  if (chat === null) return null;
  try {
    return new URL(chat, base).origin;
  } catch {
    return null;
  }
}

/** The Chat whose switch Lazurio Bots shows and whose Settings it leads to;
 * null where the Bots page keeps the switch Chat · Apps · Automate. */
function botsChat(shell: Shell, active: string | null): string | null {
  return shell.chatPanel === true && active === "automate"
    ? (currentEnvironment(shell)?.apps.chat ?? null)
    : null;
}

/** The quiet prompt of the column head while the current Environment lacks
 * a basic (root decision 0201 point 2): how many of the three are done, and
 * Začínáme of its Launchpad. */
export type ColumnSetupPrompt = Readonly<{
  text: string;
  href: string;
  /** Basics done, of `total`. */
  done: number;
  total: number;
}>;

/** Začínáme of the current Environment's Launchpad: a path when Apps is
 * this origin's, else on the Launchpad's own origin. */
function startHref(apps: string): string {
  return apps.startsWith("https:")
    ? new URL("settings/start", apps).href
    : "/settings/start";
}

/** The start request that opens Buddy's dialog in Začínáme where his step
 * stands (decision F60's addendum of 2026-10-26); the Launchpad takes it
 * from the fragment and ignores any other. */
export const buddyMeetRequest = "lazurio-start=meet-buddy";

/** Začínáme of the Launchpad named by `apps` (the current Environment's
 * Apps address in the shell document, never composed from another origin)
 * with Buddy's dialog to open. */
export const buddyMeetHref = (apps: string): string =>
  `${startHref(apps)}#${buddyMeetRequest}`;

/** The prompt the column head shows in Apps, Chat and Automate while one of
 * the current Environment's basics is missing (root decision 0201 points 1
 * and 2; the wireframe's `SetupPrompt`, prototypes-lazurio 1eefc3d): "Dokončit
 * nastavení (1 ze 3)", leading to Začínáme; with Buddy's step (decision F65)
 * "(1 ze 4)". Its basics count as done when they are ready (nothing to
 * prepare counts as not done only while it is not known); it shows only once
 * one is known to be missing. Settings have Začínáme in their own
 * navigation, and a page that is no Environment's has none. */
export function columnSetupPrompt(
  shell: Shell,
  copy: ShellCopy,
  active: ShellApp | null,
): ColumnSetupPrompt | null {
  const chat = botsChat(shell, active);
  const setup = shell.setup;
  if (setup === undefined || active === null) return null;
  const environment = currentEnvironment(shell);
  if (environment === null) return null;
  const missing =
    setup.buddy === "missing" ||
    setup.ai === "missing" ||
    setup.github === "missing" ||
    setup.content === "missing" ||
    setup.content === "failed";
  if (!missing) return null;
  const total = setup.buddy === undefined ? 3 : 4;
  const done = [
    setup.buddy === "ready",
    setup.ai === "ready",
    setup.github === "connected",
    setup.content === "ready",
  ].filter(Boolean).length;
  return {
    text: fillShell(copy.setupPrompt, {
      done: String(done),
      total: String(total),
    }),
    href:
      chat === null
        ? startHref(environment.apps.apps)
        : new URL("/settings/lazurio/start", chat).href,
    done,
    total,
  };
}

/** The quiet notice of the column head on a public Environment (root
 * decision 0204 point 4, decision F55): in Apps, Chat and Automate and in its
 * Settings alike, as long as the person is there. Its words, and after them
 * the one place it leads to: the terms for trying Lazurio in the page's
 * language (F55's addendum of 2026-10-20). */
export type ColumnNotice = Readonly<{
  text: string;
  terms: Readonly<{ label: string; href: string }>;
}>;

/** The notice where the current Environment is public; null elsewhere and
 * on a page that is no Environment's. */
export function columnNotice(
  shell: Shell,
  copy: ShellCopy,
): ColumnNotice | null {
  const environment = currentEnvironment(shell);
  if (shell.audience !== "public" || environment === null) return null;
  // Its kind, "Toto Pracovní Prostředí je veřejné…" (decision F28's addendum
  // of 2026-10-18). A public Environment is a hosted one (F55); a document
  // that calls a computer public keeps the plain words, which agree with
  // "veřejné", as "Tento počítač" would not.
  const kind = environment.kind === "workstation" ? null : environment.kind;
  return {
    text: inKind(copy.publicNotice, kind),
    terms: { label: copy.publicTerms, href: copy.publicTermsUrl },
  };
}

/** The Settings of an Environment, the gear's address beside its picker:
 * `/settings` of its Launchpad (Apps), a path when Apps is this origin's.
 * A host that draws them itself (`screens`, F36's addendum of 2026-12-26)
 * has them on its own address. */
export function environmentSettingsHref(
  environment: ShellEnvironment,
  screens: HostScreens = {},
): string {
  if (screens.settings !== undefined) return screens.settings;
  const apps = environment.apps.apps;
  return apps.startsWith("/") ? "/settings" : new URL("settings", apps).href;
}

/** A tool of the current Environment in Chat's panel (`<lazurio-tools>`). */
export type PanelTool = Readonly<{
  icon: "apps" | "folder" | "link" | "automate";
  label: string;
  href: string;
  /** The screen of this tool, which the host may draw itself. */
  screen?: ScreenName;
}>;

/** The tools of the current Environment, in the order `<lazurio-tools>` draws
 * them (F36's addendum of 2026-12-23): Apps, its Files and Integrations, and
 * Automate where the Environment has it. A public Environment (`audience`)
 * offers its visitors no Integrations, as its Launchpad does not. None on a
 * page that is no Environment's. A tool whose screen the host draws itself
 * (`screens`, F36's addendum of 2026-12-26) leads to the host's address.
 * In a host with the switch of products (`product`, F36's addendum of
 * 2026-12-29) Automate is Lazurio Bots: the switch leads there from the rows,
 * and a phone, which has no switch, keeps the tile under that name. */
export function panelTools(
  shell: Shell,
  copy: ShellCopy,
  screens: HostScreens = {},
  host: Readonly<{ product: boolean; tiles: boolean }> = {
    product: false,
    tiles: false,
  },
): PanelTool[] {
  const environment = currentEnvironment(shell);
  if (environment === null) return [];
  const { apps, automate } = environment.apps;
  const page = (path: string) =>
    apps.startsWith("/") ? `/${path}` : new URL(path, apps).href;
  return [
    {
      icon: "apps",
      label: copy.apps,
      href: screens.apps ?? apps,
      screen: "apps",
    },
    {
      icon: "folder",
      label: copy.files,
      href: screens.files ?? page("files"),
      screen: "files",
    },
    ...(shell.audience === "public"
      ? []
      : [
          {
            icon: "link" as const,
            label: copy.integrations,
            href: screens.connections ?? page("integrations"),
            screen: "connections" as const,
          },
        ]),
    ...(automate === null || (host.product && !host.tiles)
      ? []
      : [
          {
            icon: "automate" as const,
            label: host.product ? copy.products.automate : copy.automate,
            href: automate,
          },
        ]),
  ];
}

/** The Organization Settings, the gear's address on an Organization's
 * Dashboard: `<its Dashboard page>/settings`, the base "Přístup k modulu"
 * builds on (`moduleAccessUrl` in the Launchpad's `apps-view.ts`). A page on
 * this origin (a path) stays a path. */
export function organizationSettingsHref(dashboard: string): string {
  const url = new URL(dashboard, "https://page.invalid");
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/settings`;
  return dashboard.startsWith("/") ? `${url.pathname}${url.search}` : url.href;
}

/** The head of an app's left column as `<lazurio-column-head>` draws it:
 * the picker and what it names, the gear beside it (the Settings of exactly
 * that), the switch Chat · Apps · Automate and the setup prompt. */
export type ColumnHead = Readonly<{
  /** The space the picker's list shows. */
  here: string;
  /** What the picker names: on an Environment's page the Environment's
   * identity (`environmentIdentity`); on an Organization's Dashboard the
   * Organization's mark and name over "Organization Dashboard". */
  picker: EnvironmentIdentity | IdentityLook;
  gear: Readonly<{
    href: string;
    label: string;
    /** Inside those Settings (`active="settings"`): `aria-current`. */
    current: boolean;
  }>;
  /** The switch; null on an Organization's Dashboard, which has none, and
   * where `product` stands instead. */
  tabs: readonly SwitchTab[] | null;
  /** Lazurio Bots beside the new Chat: the switch of products instead of
   * Chat · Apps · Automate; absent elsewhere. */
  product?: true;
  setup: ColumnSetupPrompt | null;
  /** On a public Environment, that it is public and shared; absent
   * elsewhere, so every other head is what it was. */
  notice?: ColumnNotice;
}>;

/** What the column head shows, from the host's attributes (`space`,
 * `active`, `settings`). On an Environment's page: the Environment picker
 * (its identity in the space you are in), the gear of the Environment's
 * Settings (`settings`, else its Launchpad's `/settings`), the switch and
 * the setup prompt, as before. On an Organization's Dashboard (F36's addendum
 * of 2026-10-05, a page that is no Environment's with the Organization in
 * `space`): the picker names the Organization (its avatar, its name,
 * "Organization Dashboard"), the gear opens the Organization Settings
 * (`settings`, else `<its Dashboard page>/settings`), and there is no switch
 * and no setup prompt. On the personal Dashboard: nothing (null). `active`
 * `settings` marks the gear in either. In Lazurio Bots beside the new Chat
 * (`chatPanel`, F36's addendum of 2026-12-29) the switch is that of products,
 * and the gear and the prompt lead to that Chat's Settings. */
export function columnHead(
  shell: Shell,
  copy: ShellCopy,
  options: Readonly<{
    space: string | null;
    active: string | null;
    settings: string | null;
  }>,
): ColumnHead | null {
  const page = pageOf(shell, options.space);
  if (page.kind === "dashboard") return null;
  // An empty attribute is none, as the gear always read it.
  const own =
    options.settings === null || options.settings === ""
      ? null
      : options.settings;
  const inSettings = options.active === "settings";
  if (page.kind === "organization") {
    const { organization } = page;
    return {
      here: organization.slug,
      picker: {
        glyph: organizationGlyph(organization),
        name: organization.name,
        who: copy.organizationDashboard,
      },
      gear: {
        href: own ?? organizationSettingsHref(organization.dashboard),
        label: copy.organizationSettings,
        current: inSettings,
      },
      tabs: null,
      setup: null,
    };
  }
  const { environment, space } = page;
  const notice = columnNotice(shell, copy);
  const app = (shellApps as readonly (string | null)[]).includes(options.active)
    ? (options.active as ShellApp)
    : null;
  const chat = botsChat(shell, app);
  return {
    here: space,
    picker: identityOf(shell, environment, copy, space),
    gear: {
      href:
        own ??
        (chat === null
          ? environmentSettingsHref(environment)
          : new URL("/settings/lazurio/environment", chat).href),
      // "Nastavení Týmového Prostředí": the Settings of the kind it names.
      label: copy.settings[environment.kind],
      current: inSettings,
    },
    ...(chat === null
      ? { tabs: switchTabs(shell, copy, app) }
      : { tabs: null, product: true as const }),
    setup: columnSetupPrompt(shell, copy, app),
    ...(notice === null ? {} : { notice }),
  };
}
