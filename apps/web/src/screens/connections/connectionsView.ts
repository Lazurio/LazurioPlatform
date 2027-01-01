import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import { integrationsCatalog } from "@lazurio/platform/integrations/catalog";
import {
  type CatalogApp,
  type CatalogIcon,
  type Category,
  categories,
} from "@lazurio/platform/integrations/catalog-schema";
import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import {
  type AccountState,
  applicationServerId,
  type CustomServer,
  type IntegrationAccount,
  type IntegrationApp,
  type IntegrationsOverview,
  type UnknownReason,
} from "@lazurio/platform/integrations/model";
import type { AppTool, PathChoice } from "@lazurio/platform/integrations/path";
import {
  isApplicationKey,
  normalize,
  offered,
  parseApplications,
  serverReconnects,
} from "@lazurio/platform/launchpad/integrations-view";
import { stepHref } from "./step/stepView";

// Pure rules of the Connections screen: what the Launchpad's reading
// (`GET /api/integrations`, its rules in src/integrations/model.ts) comes to
// as rows of one list. The words are the components', so that they go through
// the catalogs; a link is the step page that takes the step (`step/`).

/** The fields of the catalog, with the Organization's own Applications before
 * them and the person's own MCP servers after. */
export const fields = ["applications", ...categories, "custom"] as const;
export type Field = "applications" | Category | "custom";

/** How something stands: it works, it waits for the person, it cannot be told
 * now (never said as not connected), or it is not connected. */
export type Standing = "connected" | "attention" | "unknown" | "none";

export type AccountShown = Readonly<{
  key: string;
  /** Null for an account without a name of its own. */
  label: string | null;
  state: AccountState | "unknown" | "spare";
  /** The step that makes it work again; null where there is none, or the
   * Launchpad would refuse it now. */
  again: "sign-in" | "retry" | "finish" | null;
  /** Where that step is taken. */
  href: string;
  /** Where it is disconnected or managed; null where nothing here can. */
  leave: Readonly<{ kind: "disconnect" | "manage"; href: string }> | null;
}>;

/** What an app without an account offers. */
export type NextStep =
  | "connect"
  /** Lazurio may connect it once somebody allows or sets it up. */
  | "ask"
  /** Composio is signed in, but its switch for agents is off in the tools. */
  | "tools"
  | "none";

type Common = Readonly<{
  /** Unique in the list, and the row's name for the way back to it. */
  key: string;
  id: string;
  name: string;
  field: Field;
  standing: Standing;
  /** The person was at the page that changes it and it is not read since: it
   * shows how it stood, and nothing acts on that. */
  checking: boolean;
  accounts: readonly AccountShown[];
  /** What the search looks in. */
  words: readonly string[];
}>;

export type AppEntry = Common &
  Readonly<{
    kind: "app";
    about: string | null;
    icon: CatalogIcon | null;
    path: PathChoice;
    /** Only an agent's own harness connects it in full. */
    harness: boolean;
    unknown: UnknownReason | null;
    step: NextStep;
    /** A further account can be added. */
    more: boolean;
  }>;

/** An Application of the Organization, which agents use over its MCP. */
export type ApplicationEntry = Common &
  Readonly<{ kind: "application"; state: ApplicationCard["state"] }>;

export type ServerEntry = Common &
  Readonly<{ kind: "server"; server: CustomServer; reconnect: boolean }>;

export type ComposioEntry = Common &
  Readonly<{
    kind: "composio";
    state:
      | "ready"
      /** Signed in, with its organization missing or there twice. */
      | "organization"
      | "off"
      | "signed-out"
      /** Composio refuses the sign-in there is: the person signs in again. */
      | "lapsed"
      | "unreadable"
      | "not-allowed";
    /** The Launchpad offers an update that lets it disconnect accounts. */
    update: boolean;
  }>;

export type Entry = AppEntry | ApplicationEntry | ServerEntry | ComposioEntry;

/** The tools an agent sets up and signs in with the person in Chat; the step
 * page signs in to the others itself (`setup` of src/tools/catalog.ts). */
const agentTools: readonly AppTool[] = ["gogcli", "neon"];
export const byAgent = (tool: AppTool): boolean => agentTools.includes(tool);

/** The tool that connects the app or would; null where another way does. */
export const toolOf = ({ path }: AppEntry): AppTool | null =>
  path.path === "tool" || (path.path === null && path.missing === "tool")
    ? path.tool
    : null;

/** The place of one app: `app/<id>`, the id of the catalog or of an
 * Application of the Organization. */
export const placeOf = (id: string): string => `app/${id}`;

/** The place of the tools the agents work with. */
export const toolsPlace = "tools";

/** What a place names: the whole list, the tools, one app, or nothing there
 * is. */
export function connectionsPlace(
  at: string,
): Readonly<
  { kind: "list" } | { kind: "tools" } | { kind: "app"; id: string }
> | null {
  if (at === "") return { kind: "list" };
  if (at === toolsPlace) return { kind: "tools" };
  const id = /^app\/([^/]+)$/.exec(at)?.[1];
  return id === undefined ? null : { kind: "app", id };
}

export const catalogOf = (id: string): CatalogApp | undefined =>
  id === microsoft365Card.id
    ? microsoft365Card
    : integrationsCatalog.apps.find((app) => app.id === id);

const steps: Readonly<
  Record<AccountShown["state"], NonNullable<AccountShown["again"]> | null>
> = {
  expired: "sign-in",
  failed: "retry",
  pending: "finish",
  connected: null,
  unknown: null,
  spare: null,
};

function accountShown(
  app: IntegrationApp,
  account: IntegrationAccount,
  index: number,
  composioDisconnects: boolean,
): AccountShown {
  const state = account.spare ? "spare" : account.state;
  return {
    key: `${account.path}:${account.selector ?? index}`,
    label: account.label,
    state,
    again: steps[state],
    // Only a direct account signs in again by its name; Composio links the
    // app anew.
    href: stepHref(
      account.path === "direct" && account.selector !== null
        ? { kind: "again", app: app.id, account: account.selector }
        : { kind: "connect", app: app.id },
    ),
    leave:
      account.selector !== null &&
      (account.manage === null || composioDisconnects)
        ? {
            kind: "disconnect",
            href: stepHref({
              kind: "leave",
              app: app.id,
              path: account.path,
              account: account.selector,
            }),
          }
        : account.manage === null
          ? null
          : { kind: "manage", href: account.manage },
  };
}

function appEntry(
  app: IntegrationApp,
  overview: IntegrationsOverview,
  locale: "cs" | "en",
  checking: boolean,
): AppEntry {
  const entry = catalogOf(app.id);
  const { path } = app;
  const accounts = app.accounts.map((account, index) =>
    accountShown(app, account, index, overview.composio.disconnect),
  );
  const connects = path.path === "direct" || path.path === "composio";
  return {
    kind: "app",
    key: `app:${app.id}`,
    id: app.id,
    name: entry?.name[locale] ?? app.name,
    about: entry?.description[locale] ?? null,
    icon: entry?.icon ?? null,
    field: entry?.category ?? "other",
    standing:
      app.connected === null
        ? "unknown"
        : app.connected
          ? "connected"
          : accounts.some((account) => account.state !== "spare")
            ? "attention"
            : "none",
    checking,
    accounts,
    path,
    harness: app.harness !== undefined,
    unknown: app.unknown ?? null,
    // The Launchpad's own rule (`cardView`): no sign-in is asked for where
    // there is one.
    step:
      path.path === "composio" &&
      path.signIn &&
      overview.sources.composio === "off"
        ? "tools"
        : connects || (path.path === null && path.missing === "tool")
          ? "connect"
          : path.path === null &&
              (path.missing === "company-app" || path.missing === "composio")
            ? "ask"
            : "none",
    more: connects && accounts.some((account) => account.state === "connected"),
    words: [
      app.id,
      app.name,
      ...(entry === undefined
        ? []
        : [
            entry.tool ?? "",
            entry.name.cs,
            entry.name.en,
            entry.description.cs,
            entry.description.en,
          ]),
    ],
  };
}

/** An Application as the screen knows it: without the handle of a sign-in
 * that waits, which only its step page needs. */
export type Application = Omit<ApplicationCard, "session">;

export function readApplications(
  value: unknown,
): readonly Application[] | null {
  return (
    parseApplications(value)?.map(({ id, name, module, state, accounts }) => ({
      id,
      name,
      module,
      state,
      accounts,
    })) ?? null
  );
}

function applicationEntry(
  app: Application,
  checking: boolean,
): ApplicationEntry {
  const standings: Readonly<Record<ApplicationCard["state"], Standing>> = {
    active: "connected",
    expired: "attention",
    pending: "attention",
    unknown: "unknown",
    off: "none",
    unsupported: app.accounts.length > 0 ? "attention" : "none",
  };
  // What the Launchpad takes (`createApplicationIntegrations`): nothing while
  // a sign-in waits, and no sign-in where the Application takes no agents or
  // did not answer whether it does, which it is asked once all have expired.
  const signsIn =
    app.state !== "pending" &&
    app.state !== "unsupported" &&
    (app.state !== "unknown" ||
      app.accounts.some((account) => account.state === "unknown"));
  return {
    kind: "application",
    key: `application:${app.id}`,
    id: app.id,
    name: app.name,
    field: "applications",
    standing: standings[app.state],
    checking,
    accounts: app.accounts.map((account) => ({
      key: account.id,
      label: account.name,
      state: account.state === "active" ? "connected" : account.state,
      again: signsIn && account.state === "expired" ? "sign-in" : null,
      href: stepHref({
        kind: "application",
        id: app.id,
        account: account.id,
      }),
      leave:
        app.state === "pending"
          ? null
          : {
              kind: "disconnect",
              href: stepHref({
                kind: "application-leave",
                id: app.id,
                account: account.id,
              }),
            },
    })),
    state: app.state,
    words: [app.name, app.module],
  };
}

/** Whether a server is signed in again: as the rule of the old page has it,
 * and one whose sign-in expired or never finished too. */
const signsInAgain = (server: CustomServer): boolean =>
  serverReconnects(server) ||
  (server.kind === "remote" &&
    !applicationServerId(server.id) &&
    (server.state === "expired" || server.state === "unconnected"));

function serverEntry(server: CustomServer, checking: boolean): ServerEntry {
  return {
    kind: "server",
    key: `server:${server.id}`,
    id: server.id,
    name: server.name,
    field: "custom",
    standing:
      server.state === "connected" || server.state === "ready"
        ? "connected"
        : "attention",
    checking,
    accounts: [],
    server,
    reconnect: signsInAgain(server),
    words: [server.name, server.id, server.target ?? "", "MCP"],
  };
}

function composioEntry(
  overview: IntegrationsOverview,
  checking: boolean,
): ComposioEntry {
  const { composio, sources } = overview;
  const target = composio.organization?.state;
  const state: ComposioEntry["state"] = !composio.allowed
    ? "not-allowed"
    : sources.composio === "ok"
      ? target === undefined || target === "matches"
        ? "ready"
        : "organization"
      : sources.composio === "organization" ||
          sources.composio === "off" ||
          sources.composio === "unreadable" ||
          sources.composio === "not-allowed"
        ? sources.composio
        : composio.signIn === undefined
          ? "signed-out"
          : "lapsed";
  const standings: Readonly<Record<ComposioEntry["state"], Standing>> = {
    ready: "connected",
    organization: "attention",
    off: "attention",
    unreadable: "unknown",
    "signed-out": "none",
    lapsed: "attention",
    "not-allowed": "none",
  };
  return {
    kind: "composio",
    key: "composio",
    id: "composio",
    name: "Composio",
    field: "other",
    standing: standings[state],
    checking,
    accounts: [],
    state,
    update: composio.update,
    words: ["Composio"],
  };
}

export type ConnectionsList = Readonly<{
  /** What is connected here or waits for the person, that first. */
  mine: readonly Entry[];
  /** What could not be told now, whichever way it is. */
  unverified: readonly Entry[];
  /** Composio where it is not connected: it stands before the apps. */
  composio: ComposioEntry | null;
  /** What can be added, by field; none empty. */
  more: readonly Readonly<{ field: Field; entries: readonly Entry[] }>[];
  /** Everything, also what nothing connects here: only the search and a link
   * find that. */
  all: readonly Entry[];
}>;

/** The Launchpad's two readings: the apps with the servers, and the
 * Organization's Applications. */
export type Readings<A> = Readonly<{ overview: A; applications: A }>;

/** Whether what was read at `readAt` (null: nothing yet) is older than the
 * person's return from a page that may have changed it. */
export const outdated = (
  returned: number | null,
  readAt: number | null,
): boolean => returned !== null && (readAt === null || readAt <= returned);

/** The list. `applications` is null while they are not read. */
export function connectionsList(
  overview: IntegrationsOverview,
  applications: readonly Application[] | null,
  locale: "cs" | "en",
  checking: Readings<boolean> = { overview: false, applications: false },
): ConnectionsList {
  const composio = composioEntry(overview, checking.overview);
  const apps = overview.apps.map((app) =>
    appEntry(app, overview, locale, checking.overview),
  );
  const hidden = new Set(
    overview.apps.filter((app) => !offered(app)).map((app) => `app:${app.id}`),
  );
  const all: readonly Entry[] = [
    composio,
    ...(applications ?? []).map((app) =>
      applicationEntry(app, checking.applications),
    ),
    ...apps,
    ...overview.custom.map((server) => serverEntry(server, checking.overview)),
  ];
  // An app whose accounts are known is the person's, whatever is not.
  const isMine = (entry: Entry) =>
    entry.standing === "connected" ||
    entry.standing === "attention" ||
    (entry.standing === "unknown" && entry.accounts.length > 0);
  // One account that works does not hide another that waits.
  const waits = (entry: Entry) =>
    entry.standing === "attention" ||
    entry.accounts.some(({ state }) => steps[state] !== null)
      ? 0
      : 1;
  const more = all.filter(
    (entry) =>
      entry.standing === "none" && entry !== composio && !hidden.has(entry.key),
  );
  return {
    mine: all.filter(isMine).sort((a, b) => waits(a) - waits(b)),
    unverified: all.filter(
      (entry) => entry.standing === "unknown" && !isMine(entry),
    ),
    composio: composio.standing === "none" ? composio : null,
    more: fields
      .map((field) => ({
        field,
        entries: more.filter((entry) => entry.field === field),
      }))
      .filter(({ entries }) => entries.length > 0),
    all,
  };
}

/** What a search finds, each word of it anywhere: the person's own first,
 * then what connects here, then what does not. */
export function found(
  list: ConnectionsList,
  search: string,
  fieldNames: Readonly<Record<Field, string>>,
): readonly Entry[] {
  const wanted = normalize(search).split(/\s+/).filter(Boolean);
  const rank = (entry: Entry): number =>
    entry.standing === "connected" || entry.standing === "attention"
      ? 0
      : entry.kind === "app" && (entry.step === "ask" || entry.step === "none")
        ? 2
        : 1;
  return list.all
    .filter((entry) => {
      const text = normalize(
        [
          entry.name,
          ...entry.words,
          fieldNames[entry.field],
          ...entry.accounts.map((account) => account.label ?? ""),
        ].join("\n"),
      );
      return wanted.every((word) => text.includes(word));
    })
    .sort((a, b) => rank(a) - rank(b));
}

/** The app or the Application a place names. */
export const entryOf = (
  list: ConnectionsList,
  id: string,
): AppEntry | ApplicationEntry | null =>
  list.all.find(
    (entry): entry is AppEntry | ApplicationEntry =>
      (entry.kind === "app" || entry.kind === "application") && entry.id === id,
  ) ?? null;

/** Whether the entry's own line stands beside its accounts: where it says
 * what none of them does. */
export const saysItself = (entry: Entry): boolean =>
  entry.accounts.length === 0 ||
  (entry.standing === "unknown" &&
    !entry.accounts.some((account) => account.state === "unknown")) ||
  (entry.kind === "application" &&
    (entry.state === "pending" || entry.state === "unsupported"));

/** How far a reading is: without an answer yet, its last one failed, or it
 * answered. */
export type Reading = "waits" | "failed" | "read";

/** Why a place's app is not in the list (null: there is no list yet). An
 * Application has a reading of its own, and only a reading that succeeded can
 * say that there is none. */
export function missing(
  id: string,
  list: ConnectionsList | null,
  readings: Readings<Reading>,
): "waits" | "absent" | "overview-failed" | "applications-failed" {
  if (list === null || !isApplicationKey(id))
    return readings.overview === "waits"
      ? "waits"
      : readings.overview === "failed"
        ? "overview-failed"
        : "absent";
  return readings.applications === "waits"
    ? "waits"
    : readings.applications === "failed"
      ? "applications-failed"
      : "absent";
}

/** A part of the reading that failed, so what it holds is missing. */
export type Trouble = "tools" | "executor" | "composio";

export function troubles(overview: IntegrationsOverview): readonly Trouble[] {
  const { tools, executor, composio } = overview.sources;
  return [
    ...(tools === "ok" ? [] : (["tools"] as const)),
    ...(executor === "unavailable" || executor === "unreadable"
      ? (["executor"] as const)
      : []),
    ...(composio === "unreadable" ? (["composio"] as const) : []),
  ];
}
