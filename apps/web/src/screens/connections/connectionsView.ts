import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import { integrationsCatalog } from "@lazurio/platform/integrations/catalog";
import {
  type CatalogApp,
  type CatalogIcon,
  type Category,
  categories,
} from "@lazurio/platform/integrations/catalog-schema";
import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import type {
  AccountState,
  CustomServer,
  IntegrationAccount,
  IntegrationApp,
  IntegrationsOverview,
  UnknownReason,
} from "@lazurio/platform/integrations/model";
import type { PathChoice } from "@lazurio/platform/integrations/path";
import {
  isApplicationKey,
  normalize,
  offered,
  serverReconnects,
} from "@lazurio/platform/launchpad/integrations-view";
import {
  customServerPath,
  integrationsPath,
  settingsPath,
} from "@lazurio/platform/launchpad/routes";

// Pure rules of the Connections screen: what the Launchpad's reading
// (`GET /api/integrations`, its rules in src/integrations/model.ts) comes to
// as rows of one list. The words are the components', so that they go through
// the catalogs; a link is where the Launchpad's own page takes the step.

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
  /** Where it is disconnected or managed; null where nothing here can. */
  leave: Readonly<{ kind: "disconnect" | "manage"; href: string }> | null;
}>;

/** What an app without an account offers. */
export type NextStep =
  | "connect"
  /** Lazurio may connect it once somebody allows or sets it up. */
  | "ask"
  | "none";

type Common = Readonly<{
  /** Unique in the list, and the row's name for the way back to it. */
  key: string;
  id: string;
  name: string;
  field: Field;
  standing: Standing;
  accounts: readonly AccountShown[];
  /** The Launchpad's own page of it. */
  page: string;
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
      | "unreadable"
      | "not-allowed";
    /** The Launchpad offers an update that lets it disconnect accounts. */
    update: boolean;
  }>;

export type Entry = AppEntry | ApplicationEntry | ServerEntry | ComposioEntry;

/** The place of one app: `app/<id>`, the id of the catalog or of an
 * Application of the Organization. */
export const placeOf = (id: string): string => `app/${id}`;

/** What a place names: the whole list, one app, or nothing there is. */
export function connectionsPlace(
  at: string,
): Readonly<{ kind: "list" } | { kind: "app"; id: string }> | null {
  if (at === "") return { kind: "list" };
  const id = /^app\/([^/]+)$/.exec(at)?.[1];
  return id === undefined ? null : { kind: "app", id };
}

const catalogOf = (id: string): CatalogApp | undefined =>
  id === microsoft365Card.id
    ? microsoft365Card
    : integrationsCatalog.apps.find((app) => app.id === id);

function accountShown(
  app: IntegrationApp,
  account: IntegrationAccount,
  index: number,
  composioDisconnects: boolean,
): AccountShown {
  return {
    key: `${account.path}:${account.selector ?? index}`,
    label: account.label,
    state: account.spare ? "spare" : account.state,
    leave:
      account.selector !== null &&
      (account.manage === null || composioDisconnects)
        ? { kind: "disconnect", href: integrationsPath("all", app.id) }
        : account.manage === null
          ? null
          : { kind: "manage", href: account.manage },
  };
}

function appEntry(
  app: IntegrationApp,
  overview: IntegrationsOverview,
  locale: "cs" | "en",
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
    accounts,
    page: integrationsPath("all", app.id),
    path,
    harness: app.harness !== undefined,
    unknown: app.unknown ?? null,
    step:
      connects || (path.path === null && path.missing === "tool")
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
            entry.name.cs,
            entry.name.en,
            entry.description.cs,
            entry.description.en,
          ]),
    ],
  };
}

function applicationEntry(app: ApplicationCard): ApplicationEntry {
  const page = integrationsPath("all", app.id);
  const standings: Readonly<Record<ApplicationCard["state"], Standing>> = {
    active: "connected",
    expired: "attention",
    pending: "attention",
    unknown: "unknown",
    off: "none",
    unsupported: app.accounts.length > 0 ? "attention" : "none",
  };
  return {
    kind: "application",
    key: `application:${app.id}`,
    id: app.id,
    name: app.name,
    field: "applications",
    standing: standings[app.state],
    accounts: app.accounts.map((account) => ({
      key: account.id,
      label: account.name,
      state: account.state === "active" ? "connected" : account.state,
      leave: { kind: "disconnect", href: page },
    })),
    page,
    state: app.state,
    words: [app.name, app.module],
  };
}

function serverEntry(server: CustomServer): ServerEntry {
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
    accounts: [],
    page: customServerPath(server.id),
    server,
    reconnect: serverReconnects(server),
    words: [server.name, server.id, server.target ?? "", "MCP"],
  };
}

function composioEntry(overview: IntegrationsOverview): ComposioEntry {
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
        : "signed-out";
  const standings: Readonly<Record<ComposioEntry["state"], Standing>> = {
    ready: "connected",
    organization: "attention",
    off: "attention",
    unreadable: "unknown",
    "signed-out": "none",
    "not-allowed": "none",
  };
  return {
    kind: "composio",
    key: "composio",
    id: "composio",
    name: "Composio",
    field: "other",
    standing: standings[state],
    accounts: [],
    // Its account, its switch for agents and its sign-in are in the tools; the
    // organization and the update are explained on the page of Connections.
    page: state === "organization" ? integrationsPath() : settingsPath("tools"),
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

/** The list. `applications` is null while they are not read. */
export function connectionsList(
  overview: IntegrationsOverview,
  applications: readonly ApplicationCard[] | null,
  locale: "cs" | "en",
): ConnectionsList {
  const composio = composioEntry(overview);
  const apps = overview.apps.map((app) => appEntry(app, overview, locale));
  const hidden = new Set(
    overview.apps.filter((app) => !offered(app)).map((app) => `app:${app.id}`),
  );
  const all: readonly Entry[] = [
    composio,
    ...(applications ?? []).map(applicationEntry),
    ...apps,
    ...overview.custom.map(serverEntry),
  ];
  // An app whose accounts are known is the person's, whatever is not.
  const isMine = (entry: Entry) =>
    entry.standing === "connected" ||
    entry.standing === "attention" ||
    (entry.standing === "unknown" && entry.accounts.length > 0);
  const waits = (entry: Entry) => (entry.standing === "attention" ? 0 : 1);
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
      : entry.kind === "app" && entry.step !== "connect"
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

/** Whether a place names an Application, which has a reading of its own. */
export const namesApplication = (id: string): boolean => isApplicationKey(id);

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
