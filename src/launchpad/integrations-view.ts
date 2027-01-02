import type { ApplicationCard } from "../integrations/applications";
import type { CatalogApp } from "../integrations/catalog-schema";
import { composioOrganizationName } from "../integrations/composio-organization-name";
import { composioDashboard } from "../integrations/composio-source";
import type {
  CustomServer,
  IntegrationAccount,
  IntegrationApp,
  IntegrationsOverview,
  SourceState,
} from "../integrations/model";
import {
  applicationServerId,
  forAdmin,
  unknownReasons,
} from "../integrations/model";
import {
  type AppTool,
  appTools,
  integrationIdPattern,
  type PathChoice,
} from "../integrations/path";
import { lastingRefusal } from "../integrations/provider-refusal";
import { pluralKey } from "./apps-view";
import type { MessageKey } from "./messages";
import type { IntegrationsTab } from "./routes";
import { organizationChoices, organizationRule } from "./tools-view";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;

// Apps → Integrace (decision F42), what the page shows: pure, so it is tested
// without a DOM; integrations-panel.ts draws it. The approved wireframe
// (prototypes-lazurio `screens/Integrations.tsx`): the tabs Vše · Připojené
// (N) · Vlastní, cards with the app's mark, one line about it, the action and
// its accounts; a connected card says quietly which way it goes; where
// nothing connects an app, one line says why and one action follows.

/** Without a search, Vše shows this many cards before "Zobrazit všech". */
export const appsPreview = 24;

/** The documentation behind "Jak to funguje". */
export function integrationsHelp(locale: "cs" | "en"): string {
  return `https://documentation.lazurio.ai/${locale}/environment-app-connections/?utm_source=launchpad&utm_medium=product&utm_campaign=app-connections`;
}

const states = new Set(["connected", "expired", "pending", "failed"]);
const sourceStates = new Set([
  "ok",
  "unavailable",
  "absent",
  "unreadable",
  "signed-out",
  "off",
  "not-allowed",
  "organization",
]);
const organizationStates = new Set([
  "matches",
  "missing",
  "ambiguous",
  "elsewhere",
]);

/** The Composio organization of the reading: null, or its name and state;
 * the name null only where the Organization's name cannot be read. The
 * account's default one (`default`) is only current or not made current. */
function isTarget(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== "object") return false;
  const target = value as Record<string, unknown>;
  if (target.default !== undefined)
    return (
      target.default === true &&
      typeof target.name === "string" &&
      target.name !== "" &&
      (target.state === "matches" || target.state === "elsewhere")
    );
  if (target.state === "unverified") return target.name === null;
  return (
    typeof target.name === "string" &&
    target.name !== "" &&
    organizationStates.has(target.state as string)
  );
}

function isChoice(value: unknown): value is PathChoice {
  if (typeof value !== "object" || value === null) return false;
  const choice = value as Record<string, unknown>;
  if (choice.path === "direct") return true;
  if (choice.path === "composio") return typeof choice.signIn === "boolean";
  if (choice.path === "tool")
    return (appTools as readonly unknown[]).includes(choice.tool);
  if (choice.path !== null) return false;
  if (choice.missing === "path") return true;
  if (choice.missing === "tool")
    return (appTools as readonly unknown[]).includes(choice.tool);
  if (choice.missing === "company-app")
    return (
      typeof choice.provider === "string" &&
      (choice.action === "set-up" || choice.action === "ask-admin")
    );
  if (choice.missing === "composio")
    return choice.action === "allow" || choice.action === "ask-admin";
  return false;
}

/** A link the page opens in Composio's dashboard, and no other. */
const dashboardLink = (value: unknown): boolean =>
  typeof value === "string" && value.startsWith(`${composioDashboard}/`);

function isAccount(value: unknown): value is IntegrationAccount {
  if (typeof value !== "object" || value === null) return false;
  const account = value as Record<string, unknown>;
  return (
    (account.path === "direct" || account.path === "composio") &&
    (account.selector === null || typeof account.selector === "string") &&
    (account.label === null || typeof account.label === "string") &&
    states.has(account.state as string) &&
    typeof account.spare === "boolean" &&
    (account.manage === null || dashboardLink(account.manage))
  );
}

function isApp(value: unknown): value is IntegrationApp {
  if (typeof value !== "object" || value === null) return false;
  const app = value as Record<string, unknown>;
  return (
    typeof app.id === "string" &&
    integrationIdPattern.test(app.id) &&
    typeof app.name === "string" &&
    isChoice(app.path) &&
    // Connected or not, or unknown with its reason (decision F42, addendum
    // of 2026-10-27).
    (typeof app.connected === "boolean"
      ? app.unknown === undefined
      : app.connected === null &&
        (unknownReasons as readonly unknown[]).includes(app.unknown)) &&
    Array.isArray(app.accounts) &&
    app.accounts.every(isAccount) &&
    typeof app.catalog === "boolean" &&
    (app.link === null || typeof app.link === "string")
  );
}

function isServer(value: unknown): value is CustomServer {
  if (typeof value !== "object" || value === null) return false;
  const server = value as Record<string, unknown>;
  return (
    typeof server.id === "string" &&
    typeof server.name === "string" &&
    (server.kind === "remote" || server.kind === "command") &&
    (server.target === null || typeof server.target === "string") &&
    (server.state === "ready" ||
      server.state === "unconnected" ||
      states.has(server.state as string)) &&
    (server.tools === null ||
      (typeof server.tools === "number" &&
        Number.isSafeInteger(server.tools))) &&
    (server.lasting === null || typeof server.lasting === "boolean")
  );
}

function isChatgptApps(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const reading = value as Record<string, unknown>;
  return (
    typeof reading.allowed === "boolean" &&
    (reading.source === "organization" || reading.source === "person") &&
    typeof reading.set === "boolean" &&
    (reading.codex === null ||
      ["on", "off", "unreadable", "absent"].includes(
        reading.codex as string,
      )) &&
    typeof reading.exceptions === "number" &&
    Number.isSafeInteger(reading.exceptions) &&
    reading.exceptions >= 0
  );
}

/** A Composio sign-in that no longer works, where the reading has one. */
function isLapsed(value: unknown): boolean {
  if (value === undefined) return true;
  const { state, renew } = (value ?? {}) as Record<string, unknown>;
  return state === "lapsed" && (renew === null || typeof renew === "string");
}

/** `GET /api/integrations` as the page takes it, or null for any other
 * answer (a refusal, a shape of another version). */
export function parseIntegrations(value: unknown): IntegrationsOverview | null {
  if (typeof value !== "object" || value === null) return null;
  const answer = value as Record<string, unknown>;
  const composio = answer.composio as Record<string, unknown> | null;
  const sources = answer.sources as Record<string, unknown> | null;
  if (
    answer.kind !== "integrations" ||
    (answer.locale !== "cs" && answer.locale !== "en") ||
    (answer.scope !== "organization" && answer.scope !== "personal") ||
    (answer.page !== null && typeof answer.page !== "string") ||
    typeof composio !== "object" ||
    composio === null ||
    typeof composio.allowed !== "boolean" ||
    (composio.source !== "organization" && composio.source !== "environment") ||
    typeof composio.ready !== "boolean" ||
    !isLapsed(composio.signIn) ||
    typeof composio.disconnect !== "boolean" ||
    typeof composio.update !== "boolean" ||
    (composio.apps !== null && !dashboardLink(composio.apps)) ||
    !isTarget(composio.organization) ||
    typeof sources !== "object" ||
    sources === null ||
    !["tools", "executor", "composio"].every((name) =>
      sourceStates.has(sources[name] as string),
    ) ||
    !Array.isArray(answer.tools) ||
    !answer.tools.every((tool) =>
      (appTools as readonly unknown[]).includes(tool),
    ) ||
    !Array.isArray(answer.apps) ||
    !answer.apps.every(isApp) ||
    !Array.isArray(answer.custom) ||
    !answer.custom.every(isServer) ||
    !(answer.chatgptApps === undefined || isChatgptApps(answer.chatgptApps)) ||
    typeof answer.readAt !== "string"
  )
    return null;
  return answer as IntegrationsOverview;
}

/** Search without case and diacritics: "kalendar" finds Google Kalendář. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export const isApplicationKey = (key: unknown) =>
  typeof key === "string" && /^[a-f0-9]{64}$/.test(key);

export function parseApplications(value: unknown): ApplicationCard[] | null {
  const apps = (value as { applications?: unknown } | null)?.applications;
  if (
    !Array.isArray(apps) ||
    !apps.every(
      (app) =>
        app &&
        isApplicationKey(app.id) &&
        (app.session === undefined ||
          (app.state === "pending" &&
            typeof app.session === "string" &&
            /^[0-9a-f]{32}$/.test(app.session))) &&
        typeof app.name === "string" &&
        typeof app.module === "string" &&
        [
          "off",
          "pending",
          "active",
          "expired",
          "unknown",
          "unsupported",
        ].includes(app.state) &&
        Array.isArray(app.accounts) &&
        app.accounts.every(
          (a: ApplicationCard["accounts"][number]) =>
            a &&
            isApplicationKey(a.id) &&
            typeof a.name === "string" &&
            ["active", "expired", "unknown"].includes(a.state),
        ),
    )
  )
    return null;
  return apps;
}
/** The labels of the tabs: Připojené and Vlastní with their counts. */
export function tabLabels(
  overview: IntegrationsOverview | null,
  copy: Copy,
  applications: readonly ApplicationCard[] = [],
): Readonly<Record<IntegrationsTab, string>> {
  const connected =
    (overview?.apps.filter((app) => app.connected === true).length ?? 0) +
    applications.filter((app) => app.state === "active").length;
  const custom = overview?.custom.length ?? 0;
  const count = (label: string, n: number) => (n > 0 ? `${label} ${n}` : label);
  return {
    all: copy.integrationsTabAll,
    connected: count(copy.integrationsTabConnected, connected),
    custom: count(copy.integrationsTabCustom, custom),
  };
}

/** What Připojené says when it lists nothing: that no app is connected
 * only where every app was verified; else that the connections could not be
 * verified now, never that there are none (decision F42, addendum of
 * 2026-10-27). */
export function noneConnectedText(
  overview: IntegrationsOverview,
  copy: Copy,
): string {
  return overview.apps.some((app) => app.connected === null)
    ? copy.integrationsNoneVerified
    : copy.integrationsNoneConnected;
}

/** Accounts that need the person: expired sign-ins on an app's path. */
export function attentionCount(overview: IntegrationsOverview | null): number {
  return (
    overview?.apps.reduce(
      (sum, app) =>
        sum +
        app.accounts.filter(
          (account) => !account.spare && account.state === "expired",
        ).length,
      0,
    ) ?? 0
  );
}

/** What the catalog lists without a search (the wireframe's
 * `offeredApps`): every app where Composio is allowed, otherwise the apps
 * with a direct path here (on a personal Environment the one-click ones);
 * always the apps a connected tool connects and the apps connected here. */
export function offered(app: IntegrationApp): boolean {
  if (app.connected === true || app.accounts.length > 0) return true;
  // An Organization's company app is offered for an Organization Admin to
  // set up.
  return app.path.path !== null || app.path.missing === "company-app";
}

/** The apps of a tab, in the order the page shows them: connected first,
 * then what connects here, then what cannot yet; each group in catalog
 * order. A search finds every app; Vše without one lists what is offered,
 * and always the app a card link names (`linked`), even one nothing
 * connects here, so the link opens its card with what is missing.
 * Připojené lists what is verified connected and the apps with accounts; an
 * app not verified now (`connected` null) is not counted there, and the
 * page's line about its source says why (decision F42, addendum of
 * 2026-10-27). */
export function visibleApps(
  overview: IntegrationsOverview,
  catalog: readonly CatalogApp[],
  tab: IntegrationsTab,
  search: string,
  linked: string | null = null,
): IntegrationApp[] {
  const wanted = normalize(search.trim());
  const describe = (app: IntegrationApp) => {
    const entry = catalog.find((item) => item.id === app.id);
    return [
      app.name,
      app.id,
      entry?.name.cs,
      entry?.name.en,
      entry?.description.cs,
      entry?.description.en,
    ];
  };
  const pool =
    tab === "connected"
      ? overview.apps.filter(
          (app) => app.connected === true || app.accounts.length > 0,
        )
      : wanted === ""
        ? overview.apps.filter((app) => offered(app) || app.id === linked)
        : overview.apps;
  const matching =
    wanted === ""
      ? pool
      : pool.filter((app) =>
          describe(app).some(
            (text) => text !== undefined && normalize(text).includes(wanted),
          ),
        );
  const rank = (app: IntegrationApp) =>
    app.connected === true ? 0 : app.path.path !== null ? 1 : 2;
  return matching
    .map((app, index) => ({ app, index }))
    .sort((a, b) => rank(a.app) - rank(b.app) || a.index - b.index)
    .map(({ app }) => app);
}

/** The quiet label of a connected card: přímo, přes Composio, přes <tool>. */
export function pathLabel(choice: PathChoice, copy: Copy): string | null {
  if (choice.path === "direct") return copy.integrationsPathDirect;
  if (choice.path === "composio") return copy.integrationsPathComposio;
  if (choice.path === "tool")
    return fill(copy.integrationsPathTool, { tool: choice.tool });
  return null;
}

/** The company apps by the names a card says. */
const providerNames: Readonly<Record<string, string>> = {
  google: "Google",
  microsoft: "Microsoft",
};

/** What a card offers: connect (or another account), what is missing with
 * its one action, or nothing (through its tool it is just there). */
export type CardAction =
  | Readonly<{ kind: "connect"; label: string; path: "direct" | "composio" }>
  /** The app's tool in Settings → Tools (Matěj 2026-10-28): its sign-in
   * opens over Integrace where it has one, otherwise Settings → Tools opens
   * at its row, with the control to act on next. */
  | Readonly<{ kind: "open-tools"; label: string; tool: string }>
  | Readonly<{ kind: "set-up"; label: string }>
  | Readonly<{ kind: "allow"; label: string }>
  | Readonly<{ kind: "ask-admin"; label: string }>
  /** The Organization Admin's step where the Organization's Dashboard link
   * is not
   * known here: one sentence saying where to find it, never a dead button. */
  | Readonly<{ kind: "where"; text: string }>
  | Readonly<{ kind: "none" }>;

export type CardView = Readonly<{
  /** The line under the name: the app's sentence, why nothing connects it,
   * or that a connection waits for the browser. */
  line: string;
  /** Connected, not, or null where it cannot be verified now: the card
   * then says "Nelze teď ověřit", never that it is not connected, and keeps
   * its action (decision F42, addendum of 2026-10-27). */
  connected: boolean | null;
  pathLabel: string | null;
  action: CardAction;
  /** Whether connecting goes through Composio, a third party: the form
   * says so in one sentence. */
  composio: boolean;
}>;

type CardOptions = Readonly<{
  locale: "cs" | "en";
  scope: IntegrationsOverview["scope"];
  admin: boolean;
  /** Whether the Organization's Dashboard link is known here, which the
   * Organization Admin's "Nastavit v Dashboardu" and "Povolit Composio"
   * open. */
  dashboard: boolean;
  copy: Copy;
  /** Composio is signed in here but off for agents (the reading's
   * `sources.composio` is `off`, decision F42's note of 2026-10-19). */
  composioOff?: boolean;
}>;

export function cardView(
  app: IntegrationApp,
  entry: CatalogApp | undefined,
  options: CardOptions,
): CardView {
  const view = knownCardView(app, entry, options);
  // Unknown is never "not connected" (decision F42, addendum of
  // 2026-10-27): the state says so; what the card offers stays.
  return app.connected === null
    ? { ...view, connected: null, pathLabel: null }
    : view;
}

function knownCardView(
  app: IntegrationApp,
  entry: CatalogApp | undefined,
  options: CardOptions,
): CardView {
  const { copy } = options;
  const choice = forAdmin(app.path, options.admin);
  // An app the catalog does not know has no sentence of its own: it says
  // where it comes from (decision F42, addendum of 2026-10-14).
  const about =
    entry?.description[options.locale] ??
    (app.catalog ? app.name : copy.integrationsOutsideCatalog);
  const own = app.accounts.filter((account) => !account.spare);
  const waiting =
    app.connected === false &&
    own.length > 0 &&
    own.every((account) => account.state === "pending");
  const label = pathLabel(choice, copy);
  // An app only an agent's harness connects (decision 0162's amendment of
  // 2026-12-05): its card says so in place of its sentence, where it would
  // otherwise show that sentence or say that nothing connects it.
  const harness = app.harness !== undefined;
  // Composio signed in, but its "Používají agenti" off: the card says so in
  // the switch's words and opens Settings → Tools at Composio's switch,
  // instead of asking for a sign-in that is there (decision F42, note of
  // 2026-10-19).
  if (
    choice.path === "composio" &&
    choice.signIn &&
    options.composioOff === true
  )
    return {
      // An app only a harness connects says that first: Composio would
      // only read it (F42's addendum of 2026-12-05).
      line: harness
        ? copy.integrationsHarnessOnly
        : copy.integrationsComposioOff,
      connected: false,
      pathLabel: null,
      action: {
        kind: "open-tools",
        label: copy.integrationsOpenTools,
        tool: "composio",
      },
      composio: false,
    };
  if (choice.path === "tool")
    return {
      line: about,
      connected: true,
      pathLabel: label,
      action: { kind: "none" },
      composio: false,
    };
  if (choice.path === "direct" || choice.path === "composio")
    return {
      line: waiting
        ? copy.integrationsFinishInBrowser
        : harness
          ? copy.integrationsHarnessWrite
          : about,
      connected: app.connected === true,
      pathLabel: app.connected === true ? label : null,
      action: {
        kind: "connect",
        label: own.some(
          (account) =>
            account.state === "connected" || account.state === "expired",
        )
          ? copy.integrationsAddAccount
          : copy.integrationsConnect,
        path: choice.path,
      },
      composio: choice.path === "composio",
    };
  if (choice.missing === "path")
    return {
      line: harness
        ? copy.integrationsHarnessOnly
        : copy.integrationsMissingPath,
      connected: false,
      pathLabel: null,
      action: { kind: "none" },
      composio: false,
    };
  // Its tool connects it: "Připojit" starts that, here where the tool
  // signs in (WhatsApp's QR code), otherwise at its row in Settings → Tools
  // (Matěj 2026-10-28).
  if (choice.missing === "tool")
    return {
      line: fill(copy.integrationsMissingTool, { tool: choice.tool }),
      connected: false,
      pathLabel: null,
      action: {
        kind: "open-tools",
        label: copy.integrationsConnect,
        tool: choice.tool,
      },
      composio: false,
    };
  // An app only an agent's harness connects says so here too: Composio,
  // which the action asks for, would only read it (F42's addendum of
  // 2026-12-05).
  const line = harness
    ? copy.integrationsHarnessOnly
    : choice.missing === "company-app"
      ? fill(copy.integrationsMissingCompanyApp, {
          provider: providerNames[choice.provider] ?? app.name,
        })
      : options.scope === "organization"
        ? copy.integrationsComposioOffOrganization
        : copy.integrationsComposioOffHere;
  const action: CardAction =
    choice.action === "ask-admin"
      ? { kind: "ask-admin", label: copy.integrationsAskAdmin }
      : !options.dashboard
        ? { kind: "where", text: copy.integrationsAdminWhere }
        : choice.missing === "company-app"
          ? { kind: "set-up", label: copy.integrationsSetUpInDashboard }
          : { kind: "allow", label: copy.integrationsAllowComposio };
  return { line, connected: false, pathLabel: null, action, composio: false };
}

export type AccountView = Readonly<{
  /** Its name (Executor's name, Composio's alias or the provider's
   * identity its list gives), else "Účet bez názvu" (#1425). */
  name: string;
  /** Why it is not active, or that it is on another way; "Odpojuji…" while
   * it is being disconnected, why that failed, or that it still shows after
   * it was disconnected; none when ok. */
  line: string | null;
  /** Being disconnected: the row is dimmed with a spinner, and its
   * actions wait (`Removal`). */
  busy: boolean;
  /** `line` says why disconnecting it failed. */
  failed: boolean;
  /** "Přihlásit znovu" or "Zkusit znovu"; none when ok, spare or waiting. */
  retry: string | null;
  /** "Odpojit" in the row: an account in Executor that can be named. */
  disconnect: boolean;
  /** The "⋯" menu of a Composio account (#312): the label of its button,
   * "Spravovat v Composiu" to `manage`, and whether "Odpojit" is in it:
   * only where the CLI removes an account without a prompt. */
  menu: Readonly<{
    label: string;
    manage: string;
    disconnect: boolean;
  }> | null;
}>;

export function accountView(
  app: IntegrationApp,
  account: IntegrationAccount,
  copy: Copy,
  /** Composio's CLI removes an account here (`overview.composio.disconnect`). */
  composioDisconnect: boolean,
  /** Where "Odpojit" of this account stands (`removalKey`), if anywhere. */
  removal?: Removal,
): AccountView {
  const view = accountState(app, account, copy, composioDisconnect);
  if (removal === undefined) return view;
  if (removal.state === "failed")
    return { ...view, line: removal.text, failed: true };
  if (removal.state === "listed")
    return { ...view, line: copy.integrationsDisconnectStillListed };
  return {
    ...view,
    line: copy.integrationsDisconnecting,
    busy: true,
    retry: null,
  };
}

function accountState(
  app: IntegrationApp,
  account: IntegrationAccount,
  copy: Copy,
  composioDisconnect: boolean,
): AccountView {
  // Without a name the row says so, and a sentence names it the same way
  // (#1425): "účet" alone did not tell the person which account it is.
  const name = account.label ?? copy.integrationsAccountUnnamedTitle;
  const named = account.selector !== null;
  // A Composio account has its menu, with "Odpojit" in it; an account in
  // Executor keeps "Odpojit" in the row.
  const menu =
    account.manage === null
      ? null
      : {
          label: fill(copy.integrationsAccountMore, {
            account: account.label ?? copy.integrationsAccountUnnamed,
            app: app.name,
          }),
          manage: account.manage,
          disconnect: named && composioDisconnect,
        };
  const disconnect = menu === null && named;
  if (account.spare)
    return {
      name,
      line:
        account.path === "direct"
          ? copy.integrationsAccountSpareDirect
          : copy.integrationsAccountSpareComposio,
      retry: null,
      disconnect,
      menu,
      busy: false,
      failed: false,
    };
  // A working Composio account without a name: Lazurio cannot rename it
  // (Composio's CLI has no rename, decision F42 addendum of 2026-10-11 point
  // 3), so the row says where it is named (#1425).
  const line =
    account.state === "expired"
      ? copy.integrationsAccountExpired
      : account.state === "pending"
        ? copy.integrationsAccountPending
        : account.state === "failed"
          ? copy.integrationsAccountFailed
          : account.label === null && menu !== null
            ? copy.integrationsAccountUnnamedHint
            : null;
  const retry =
    account.state === "expired"
      ? copy.integrationsSignInAgain
      : account.state === "failed"
        ? copy.integrationsRetry
        : null;
  return { name, line, retry, disconnect, menu, busy: false, failed: false };
}

/** "Odpojit" of one account, from the person's confirmation until a reading
 * that no longer lists it (decision F42, addendum (b) of 2026-10-14):
 * Composio may take a few seconds to remove an account and the page as long
 * to read again, so the row says "Odpojuji…" all that time. `removing`: the
 * removal runs; `removed`: it answered that the account is disconnected, and
 * no successful reading without the account has come in yet (`checks`: the
 * readings since that did not show it gone); `failed`: it did not
 * disconnect, and the row says why until the next successful reading or a new
 * attempt; `listed`: it was disconnected, but successful readings still list
 * the account after the re-reads (`removalRechecks`), so the row is drawn as
 * it is with one plain line, until a reading without it. */
export type Removal =
  | Readonly<{ state: "removing" }>
  | Readonly<{ state: "removed"; checks: number }>
  | Readonly<{ state: "failed"; text: string }>
  | Readonly<{ state: "listed" }>;

export type Removals = ReadonlyMap<string, Removal>;

/** How long a sign-in may still finish once its window was closed (#1424):
 * an authorization server may redirect and the window close before the
 * provider's account is active, and Composio's check of it lags a few
 * seconds. After that, nothing is left to finish it. */
export const signInClosedSettleMs = 10_000;

/** Follows a sign-in until it ends (#1424): asks the server every round
 * (`wait`) whether it still waits, while the page still follows it
 * (`following`). A window of the person's own that is closed (`closed`;
 * always false where the sign-in has none, as in the Environment browser)
 * gives it `signInClosedSettleMs` more to finish; after that, while the
 * server still says it waits, the sign-in is cancelled (`cancel`, the
 * route's answer) and `abandoned` only once the server confirms it
 * cancelled it, instead of "Čekám na přihlášení…" until the session expires
 * ten minutes later. A sign-in that ended before the cancel (connected just
 * then, say) is answered as it ended; a cancel that failed or answered
 * nothing known leaves the sign-in followed and tries again the next round
 * (Pablo's review of #1562). A poll that fails is asked again. Null where
 * the page stopped following it. */
export async function followSignIn(
  options: Readonly<{
    wait: () => Promise<void>;
    following: () => boolean;
    closed: () => boolean;
    now: () => number;
    poll: () => Promise<unknown>;
    /** The cancel route's answer; throws where it could not be asked or
     * did not answer OK. */
    cancel: () => Promise<unknown>;
  }>,
): Promise<
  | Readonly<{ kind: "answered"; value: Record<string, unknown> }>
  | Readonly<{ kind: "abandoned" }>
  | null
> {
  let closedAt: number | null = null;
  for (;;) {
    await options.wait();
    if (!options.following()) return null;
    if (closedAt === null && options.closed()) closedAt = options.now();
    let value: unknown;
    try {
      value = await options.poll();
    } catch {
      continue;
    }
    if (!options.following()) return null;
    const answer = (value ?? {}) as Record<string, unknown>;
    if (answer.kind !== "pending") return { kind: "answered", value: answer };
    if (closedAt !== null && options.now() - closedAt >= signInClosedSettleMs) {
      let cancelled: unknown;
      try {
        cancelled = await options.cancel();
      } catch {
        continue;
      }
      if (!options.following()) return null;
      const outcome = (cancelled ?? {}) as Record<string, unknown>;
      if (outcome.kind === "cancelled") return { kind: "abandoned" };
      if (outcome.kind === "connected" || outcome.kind === "ended")
        return { kind: "answered", value: outcome };
    }
  }
}

/** Which account a removal is: its app, path and selector. */
export function removalKey(
  app: Pick<IntegrationApp, "id">,
  account: Pick<IntegrationAccount, "path" | "selector">,
): string {
  return JSON.stringify([app.id, account.path, account.selector]);
}

/** The removals after the person confirmed one (`confirmed`) or it
 * answered (`answered`: null where the account was disconnected, else why
 * not, `disconnectFailure`). */
export function removalStep(
  removals: Removals,
  key: string,
  event:
    | Readonly<{ kind: "confirmed" }>
    | Readonly<{ kind: "answered"; failure: string | null }>,
): Removals {
  const next = new Map(removals);
  if (event.kind === "confirmed") next.set(key, { state: "removing" });
  else
    next.set(
      key,
      event.failure === null
        ? { state: "removed", checks: 0 }
        : { state: "failed", text: event.failure },
    );
  return next;
}

/** How many readings after a removal answered may still show the account
 * (or fail) before the page stops reading again by itself: Composio's list
 * may lag behind a removal for a moment. */
export const removalRechecks = 2;

/** How long the page waits before it reads again for a removal. */
export const removalRecheckMs = 1_500;

/** The removals once a reading completed: `reading` is the overview it
 * answered, or null where it failed or answered something the page does not
 * take. Only a successful reading that no longer lists an account ends its
 * removal; a running removal waits for its answer whatever is read; a failed
 * or stale reading keeps "Odpojuji…" and asks for another reading (`again`)
 * at most `removalRechecks` times; a reading whose source of the account's
 * path was not read (`sources.composio` or `sources.executor` other than
 * `ok`) counts as stale. After them, a successful reading that
 * still lists the account draws it as it is (`listed`); a failing one keeps
 * the row waiting, and the page says the Integrace could not be read. */
export function removalsRead(
  removals: Removals,
  reading: IntegrationsOverview | null,
): Readonly<{ removals: Removals; again: boolean }> {
  const shown =
    reading === null
      ? null
      : new Set(
          reading.apps.flatMap((app) =>
            app.accounts.map((account) => removalKey(app, account)),
          ),
        );
  // An account counts as gone only where its own path's source was read:
  // a reading may answer with one source unreadable and leave that source's
  // accounts out, which is never "nothing connected" (Pablo's review of #417).
  const read = (key: string): boolean => {
    if (reading === null) return false;
    const path: unknown = (JSON.parse(key) as unknown[])[1];
    const source =
      path === "composio"
        ? reading.sources.composio
        : path === "direct"
          ? reading.sources.executor
          : null;
    return source === "ok";
  };
  const next = new Map<string, Removal>();
  let again = false;
  for (const [key, removal] of removals) {
    const gone = shown !== null && read(key) && !shown.has(key);
    if (removal.state === "removing") next.set(key, removal);
    else if (removal.state === "removed") {
      if (gone) continue;
      if (removal.checks < removalRechecks) {
        next.set(key, { state: "removed", checks: removal.checks + 1 });
        again = true;
      } else
        next.set(
          key,
          shown === null || !read(key) ? removal : { state: "listed" },
        );
    } else if (removal.state === "failed") {
      if (shown === null) next.set(key, removal);
    } else if (!gone) next.set(key, removal);
  }
  return { removals: next, again };
}

/** Why "Odpojit" did not disconnect the account, from the route's answer;
 * null where it did. `team` as `composioOrganizationLine`'s. */
export function disconnectFailure(
  answer: unknown,
  overview: IntegrationsOverview | null,
  copy: Copy,
  team = false,
): string | null {
  const value =
    typeof answer === "object" && answer !== null
      ? (answer as Record<string, unknown>)
      : {};
  if (value.kind === "disconnected") return null;
  if (value.reason === "composio-organization")
    return (
      (overview === null
        ? null
        : composioOrganizationLine(overview, copy, team)) ??
      copy.integrationsComposioOrganizationChanged
    );
  return value.reason === "disconnect-unsupported"
    ? copy.integrationsDisconnectUnsupported
    : copy.integrationsDisconnectFailed;
}

/** Composio's update on this page (decision F42, addendum (b) of
 * 2026-10-14): `idle`, `updating` from the click until the reading after a
 * finished update, `failed` until the next click. */
export type ComposioUpdate = "idle" | "updating" | "failed";

/** The one line that asks the person to update Composio, where the reading
 * says Composio is on here but not the build Lazurio pins and its update
 * can work (`composio.update`); null elsewhere. The button runs the update
 * of Settings → Tools; the person's click is the consent. */
export function composioUpdateLine(
  overview: IntegrationsOverview,
  update: ComposioUpdate,
  copy: Copy,
): Readonly<{ text: string; action: string; busy: boolean }> | null {
  if (!overview.composio.update) return null;
  return {
    text:
      update === "updating"
        ? copy.integrationsComposioUpdating
        : update === "failed"
          ? copy.integrationsComposioUpdateFailed
          : copy.integrationsComposioUpdate,
    action: copy.toolsUpdateAction,
    busy: update === "updating",
  };
}

/** Whether `/api/tools/upgrade` installed the pinned build (`lazurio tools
 * update`'s `tool-updated`); anything else, a refusal or a failure, did
 * not. */
export function composioUpdated(answer: unknown): boolean {
  return (
    typeof answer === "object" &&
    answer !== null &&
    (answer as Record<string, unknown>).kind === "tool-updated"
  );
}

/** The one consequence the disconnect dialog names. A Composio connection
 * lives in one organization of the person's Composio account (root decision
 * 0162, addenda of 2026-10-13 and 2026-10-17), so the dialog speaks of that
 * organization, never the whole account (#484). It does not name it: the
 * removal re-reads the organization when confirmed, so a name from the
 * page's earlier reading could promise a different one. */
export function disconnectText(
  app: IntegrationApp,
  account: IntegrationAccount,
  copy: Copy,
): string {
  if (account.state === "pending")
    return fill(copy.integrationsDisconnectPending, { app: app.name });
  if (account.path === "direct") return copy.integrationsDisconnectDirect;
  return copy.integrationsDisconnectComposio;
}

/** The way to Composio's Apps and back (decision F42, addendum of
 * 2026-10-14): "Aplikace v Composiu" opened (`opened`), the page lost the
 * person to it (`left`: the tab hidden or the window blurred), and their
 * return (`back`) reads the connections once, so what they connected in
 * Composio shows without "Zkontrolovat připojení". A link opened in the
 * background never took the person away: its page reads again only once
 * they did leave and came back. Focus and visibility both report a return;
 * the second reads nothing. No polling. */
export type ComposioTrip = "idle" | "opened" | "away";

export function composioTrip(
  trip: ComposioTrip,
  event: "opened" | "left" | "back",
): Readonly<{ trip: ComposioTrip; refresh: boolean }> {
  if (event === "opened") return { trip: "opened", refresh: false };
  if (event === "left")
    return { trip: trip === "idle" ? "idle" : "away", refresh: false };
  return trip === "away"
    ? { trip: "idle", refresh: true }
    : { trip, refresh: false };
}

/** What of the tools' reading the Integrace depend on: which tool is
 * signed in, as whom and, for Composio, in which organization. When it
 * changes, the page reads the Integrace again: a tool's sign-in changes
 * which apps it connects, and Composio's organization which accounts count
 * (the end-to-end test of 2026-10-19: the sign-in dialog made the
 * Organization's organization current, and Integrace kept saying it was
 * missing). */
export function toolSignInsKey(
  overview: Readonly<{
    tools: readonly Readonly<{
      name: string;
      signIn?: Readonly<{
        state: string;
        account?: string;
        organization?: string;
      }>;
    }>[];
  }> | null,
): string {
  return JSON.stringify(
    overview?.tools.map((tool) => [
      tool.name,
      tool.signIn?.state ?? null,
      tool.signIn?.account ?? null,
      tool.signIn?.organization ?? null,
    ]) ?? null,
  );
}

/** Whether the page waits for the person in Composio (decision F42, note of
 * 2026-10-19): the organization of this Environment's Organization's name is
 * missing or there more than once, which only the person changes, in
 * Composio's dashboard. Meanwhile the page reads the organizations' verdict
 * again by itself, at the sign-in dialog's pace (`composioPollDelay`,
 * `composioPollNext`), as the dialog's waiting line says. */
export function composioOrganizationWaits(
  overview: IntegrationsOverview | null,
): boolean {
  const state = overview?.composio.organization?.state;
  return state === "missing" || state === "ambiguous";
}

/** Whether an answer of `/api/tools/composio/organizations` says another
 * verdict than the page's reading, so the page reads the Integrace again;
 * an answer that failed or cannot be read changes nothing. */
export function composioOrganizationChanged(
  overview: IntegrationsOverview | null,
  answer: unknown,
): boolean {
  const shown = overview?.composio.organization ?? null;
  if (shown === null || organizationChoices(answer) === null) return false;
  const rule = organizationRule(answer);
  return (
    (rule.kind !== "named" && rule.kind !== "default") ||
    rule.state !== shown.state
  );
}

/** "Aplikace z ChatGPT" at the foot of Vše (decision F42's addendum of
 * 2026-10-27): whether they are on here and who decides. Where the
 * Organization decides it is said, never changed; on the person's own
 * Environment its switch (`allowed`: what the switch asks for). Null where
 * the reading does not say. */
export function chatgptAppsFoot(
  overview: IntegrationsOverview,
  copy: Copy,
): Readonly<{
  text: string;
  action: Readonly<{ label: string; allowed: boolean }> | null;
}> | null {
  const reading = overview.chatgptApps;
  if (reading === undefined) return null;
  if (reading.source === "organization")
    return {
      text: reading.allowed
        ? copy.integrationsChatgptAppsOnOrganization
        : copy.integrationsChatgptAppsOffOrganization,
      action: null,
    };
  return reading.allowed
    ? {
        text: copy.integrationsChatgptAppsOnPerson,
        action: { label: copy.integrationsChatgptAppsTurnOff, allowed: false },
      }
    : {
        text: copy.integrationsChatgptAppsOffPerson,
        action: { label: copy.integrationsChatgptAppsTurnOn, allowed: true },
      };
}

/** Where they are not allowed and Codex still has them: still on, or on
 * for apps its own settings turn on by name. */
export function chatgptAppsLines(
  overview: IntegrationsOverview,
  copy: Copy,
): string[] {
  const reading = overview.chatgptApps;
  if (reading === undefined || reading.allowed) return [];
  if (reading.codex === "on" || reading.codex === "unreadable")
    return [copy.integrationsChatgptAppsStillOn];
  return reading.codex === "off" && reading.exceptions > 0
    ? [copy.integrationsChatgptAppsExceptions]
    : [];
}

/** One line per source that could not be read, so a missing source is
 * never taken for "nothing connected". An Environment without Executor
 * (`absent`) says nothing about it: its cards take the next way (F36's
 * addendum of 2026-10-16). */
export function sourceLines(
  overview: IntegrationsOverview,
  copy: Copy,
): string[] {
  const lines: string[] = [];
  const executor: SourceState = overview.sources.executor;
  if (executor === "unavailable")
    lines.push(copy.integrationsExecutorUnavailable);
  if (executor === "unreadable")
    lines.push(copy.integrationsExecutorUnreadable);
  if (overview.sources.composio === "unreadable" && overview.composio.ready)
    lines.push(copy.integrationsComposioUnreadable);
  if (overview.sources.tools !== "ok")
    lines.push(copy.integrationsToolsUnreadable);
  return lines;
}

/** What the page says where Composio does not work in the organization of
 * this Environment's Organization's name (decision F42, addendum (2) of
 * 2026-10-13): missing or there more than once, while Composio works in the
 * person's current organization; not made current, or the Organization's
 * name unreadable, while nothing of it counts. Null where nothing is to
 * say. The organization is named as Composio accepts the name (note of
 * 2026-10-17), the Organization as it names itself. Missing or there twice,
 * the page waits for it by itself (`composioOrganizationWaits`), so the line
 * ends with the sign-in dialog's own waiting line. In a Team Environment
 * (`team`) the account is the Team's Composio account, not the person's
 * (notes of 2026-10-19). On a person's own Environment the account's default
 * organization is named as Composio names it (addendum of 2026-10-26). */
export function composioOrganizationLine(
  overview: IntegrationsOverview,
  copy: Copy,
  team = false,
): string | null {
  const target = overview.composio.organization;
  if (target === null || target.state === "matches") return null;
  const composio =
    target.name === null
      ? null
      : target.default === true
        ? target.name
        : composioOrganizationName(target.name);
  if (
    target.state === "unverified" ||
    target.name === null ||
    composio === null
  )
    return copy.integrationsComposioOrganizationUnverified;
  const names = { name: target.name, composio };
  if (target.state === "missing")
    return `${fill(
      copy[
        team
          ? "integrationsComposioOrganizationMissingTeam"
          : "integrationsComposioOrganizationMissing"
      ],
      names,
    )} ${copy.toolsComposioCreateWait}`;
  if (target.state === "ambiguous")
    return `${fill(
      copy[
        team
          ? "integrationsComposioOrganizationAmbiguousTeam"
          : "integrationsComposioOrganizationAmbiguous"
      ],
      names,
    )} ${copy.toolsComposioRenameWait}`;
  return fill(copy.integrationsComposioOrganizationElsewhere, names);
}

/** The tone of a notice on the page, as the callout draws it: `info`
 * guides or reports progress, `success` says an action is done, `warning`
 * names a state that needs the person, `danger` an action that failed. */
export type NoticeTone = "info" | "success" | "warning" | "danger";

/** The line about the person's last action, above the apps. */
export type Note = Readonly<{
  text: string;
  tone: NoticeTone;
  /** One button beside the text: the next step the line asks for. */
  action?: Readonly<{ label: string; run: () => void }>;
  /** Another way to the same thing, on a page of its own. */
  link?: Readonly<{ label: string; href: string }>;
}>;

/** What a page Lazurio App shows says while a person signs in in the
 * computer's browser. A sign-in the app does not carry returns to the
 * Launchpad's own address, which that browser reaches only with a connection
 * of its own to the Organization's network: then the page says so before the
 * person gets lost there, with the way that works (#1633). `composio`: where
 * the person connects the same app through Composio, null where they cannot. */
export function browserSignInText(
  options: Readonly<{
    /** Composio's own sign-in returns to Composio, so it always works. */
    direct: boolean;
    /** This app carries sign-ins (`appCarriesSignIns`), but not this one. */
    carries: boolean;
    /** The answer's `setup`. */
    setup?: unknown;
    composio: string | null;
  }>,
  copy: Copy,
): string {
  if (!options.direct) return copy.integrationsWaitingInBrowser;
  const text =
    options.setup === "microsoft-localhost"
      ? copy.integrationsAppReturnMicrosoft
      : options.carries
        ? copy.integrationsAppReturnNetwork
        : copy.integrationsAppReturnOld;
  return options.composio === null
    ? text
    : `${text} ${copy.integrationsAppReturnComposio}`;
}

/** The icon a notice of each tone shows before its text. */
export function noticeIcon(tone: NoticeTone): string {
  return tone === "success"
    ? "i-check"
    : tone === "info"
      ? "i-info"
      : "i-warning";
}

/** What the page's one live region says (`#integrations-live`, always
 * mounted and never hidden, so a screen reader hears a change wherever the
 * notices are drawn): a custom server page's line; else a reading that
 * failed, first or again; else the line about the last action; else
 * Composio's update running or failed; else that a reading runs (the first,
 * or again after Zkusit znovu or Zkontrolovat připojení); else nothing. A failure is said
 * only once the reading ended, so a retry is heard as a reading again and
 * its failure as a failure again. */
export function liveAnnouncement(
  state: Readonly<{
    /** A reading was shown before (the page reads again). */
    read: boolean;
    loading: boolean;
    /** The last reading failed (and the page shows the apps, not a custom
     * server's form). */
    failed: boolean;
    note: Note | null;
    /** Composio's update from this page (`ComposioUpdate`). */
    update: ComposioUpdate;
    /** The line of a custom server's page while it is shown: why its
     * settings could not be read or why Save failed; "" for none. */
    form: string;
  }>,
  copy: Copy,
): string {
  if (state.form !== "") return state.form;
  if (state.failed && !state.loading) return copy.integrationsLoadFailed;
  if (state.note !== null) return state.note.text;
  // Its success is the line about the last action ("Composio je
  // aktualizované"); running and failed are said here.
  if (state.update === "updating") return copy.integrationsComposioUpdating;
  if (state.update === "failed") return copy.integrationsComposioUpdateFailed;
  if (state.loading)
    return state.read ? copy.integrationsChecking : copy.integrationsLoading;
  return "";
}

/** The text to write into the live region, or null to leave it: writing
 * the same text again would make a screen reader say it again on every
 * drawing of the page. */
export function liveText(current: string, said: string): string | null {
  return current === said ? null : said;
}

/** What a provider answered when it refused to register Lazurio's client,
 * from a route's `provider`: "HTTP 403", "registration_not_supported", or
 * both; null where the answer says neither (#1092). */
export function providerAnswer(provider: unknown): string | null {
  if (typeof provider !== "object" || provider === null) return null;
  const { status, error } = provider as Record<string, unknown>;
  const parts = [
    typeof status === "number" &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
      ? `HTTP ${status}`
      : null,
    typeof error === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(error)
      ? error
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

/** A refusal's line with the provider's answer after it, where known. */
export function withProviderAnswer(
  text: string,
  provider: unknown,
  copy: Copy,
): string {
  const answer = providerAnswer(provider);
  return answer === null
    ? text
    : `${text} ${fill(copy.integrationsProviderAnswer, { answer })}`;
}

/** Why a connect did not start, from the route's `reason`: the line it
 * says, in its tone. `composio-signed-out` also opens Composio's sign-in
 * (the panel's part). `team` as `composioOrganizationLine`'s. */
export function refusalNote(
  reason: unknown,
  overview: IntegrationsOverview | null,
  copy: Copy,
  team = false,
  /** The app the connect was for, and the route's `provider` (#1092). */
  refused: Readonly<{ app?: string; name?: string; provider?: unknown }> = {},
): Note {
  const danger = (text: string): Note => ({ text, tone: "danger" });
  if (reason === "registration-refused") {
    const app =
      refused.name ??
      (refused.app === undefined
        ? undefined
        : (overview?.apps.find((item) => item.id === refused.app)?.name ??
          overview?.custom.find((server) => server.id === refused.app)?.name ??
          refused.app));
    // Only an established refusal says that retrying will not help; any
    // other answer may clear, so the person is told to try again.
    const lasting = lastingRefusal(refused.provider);
    return danger(
      withProviderAnswer(
        app === undefined
          ? lasting
            ? copy.integrationsRegistrationRefusedApp
            : copy.integrationsRegistrationFailedApp
          : fill(
              lasting
                ? copy.integrationsRegistrationRefused
                : copy.integrationsRegistrationFailed,
              { app },
            ),
        refused.provider,
        copy,
      ),
    );
  }
  if (reason === "name-required")
    return { text: copy.integrationsAccountNameHint, tone: "info" };
  if (reason === "composio-signed-out")
    return { text: copy.integrationsComposioSignIn, tone: "info" };
  if (reason === "composio-organization")
    return {
      text:
        (overview === null
          ? null
          : composioOrganizationLine(overview, copy, team)) ??
        copy.integrationsComposioOrganizationChanged,
      tone: "warning",
    };
  if (reason === "name-taken") return danger(copy.integrationsNameTaken);
  if (reason === "browser-unavailable")
    return danger(copy.integrationsBrowserMissing);
  if (reason === "executor-unavailable")
    return danger(copy.integrationsExecutorUnavailable);
  if (reason === "integration-conflict")
    return danger(copy.integrationsIntegrationConflict);
  if (reason === "still-failing") return danger(copy.integrationsStillFailing);
  return danger(copy.integrationsConnectFailed);
}

/** "Připojeno · 5 nástrojů", "Nepodařilo se spustit", "Spouštím…". */
export function serverLine(server: CustomServer, copy: Copy): string {
  // An Application's sign-in that expired says so; another server's
  // expired account (a key refused, too) stays "could not start".
  if (server.state === "expired" && server.lasting !== null)
    return copy.integrationsMcpExpired;
  if (server.state === "failed" || server.state === "expired")
    return copy.integrationsMcpFailed;
  if (server.state === "pending") return copy.integrationsMcpPending;
  if (server.state === "unconnected") return copy.integrationsMcpNotConnected;
  if (server.tools === null) return copy.integrationsMcpReady;
  return fill(copy.integrationsMcpTools, {
    tools: fill(
      copy[
        pluralKey(server.tools, {
          one: "integrationsToolsOne",
          few: "integrationsToolsFew",
          many: "integrationsToolsMany",
        })
      ],
      { count: String(server.tools) },
    ),
  });
}

/** Whether a custom server offers "Připojit znovu": an Organization's
 * Application's connection (its sign-in is known, `lasting` not null) whose
 * sign-in expired, or that does not last (Lazurio/LazurioPlatform#1076). */
export function serverReconnects(server: CustomServer): boolean {
  return (
    !applicationServerId(server.id) &&
    server.lasting !== null &&
    (server.state === "expired" ||
      (server.state === "connected" && server.lasting === false))
  );
}

/** The monogram of an app without a bundled icon: its first letter. */
export function monogram(name: string): string {
  return (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

/** The tools a person can open for an app only its tool connects. */
export function toolOf(choice: PathChoice): AppTool | null {
  return choice.path === null && choice.missing === "tool" ? choice.tool : null;
}

/** Which tools are installed and on for agents, as the tools' reading says
 * (decision F42, note of 2026-10-19). Composio connects apps only installed,
 * signed in and on for agents, so when this changes the page reads the
 * Integrace again, as it does when a sign-in changes: after a sign-in,
 * "Používají agenti" goes on only after the reading the sign-in caused. */
export function toolStatesKey(
  overview: Readonly<{
    tools: readonly Readonly<{
      name: string;
      installed: boolean;
      enabled: boolean;
    }>[];
  }> | null,
): string {
  return JSON.stringify(
    overview?.tools.map((tool) => [tool.name, tool.installed, tool.enabled]) ??
      null,
  );
}

/** The tools' reading as Composio's sign-in asks it (`ToolsOverview`). */
export type ComposioToolsReading = Readonly<{
  tools: readonly Readonly<{
    name: string;
    installed: boolean;
    signIn?: Readonly<{ state: string }>;
  }>[];
}>;

/** What Composio's sign-in asked for by a card did (`composioSignIn`). */
export type ComposioSignInAnswer =
  | "signed-in"
  | "opened"
  | "settings"
  | "unreadable";

/** Composio's sign-in asked for by a card (decision F42, note of
 * 2026-10-19): `read` reads the tools live and answers that reading, or null
 * where it failed, was not one or a later read superseded it. Only a reading
 * that proves Composio signed out, or not installed, calls `openSignIn`,
 * which goes to Settings → Tools and opens its sign-in there (`opened`,
 * else `settings`). Signed in, nobody goes anywhere (`signed-in`); with no
 * reading, or one that does not know Composio's sign-in, the person stays on
 * Integrace (`unreadable`), since a sign-out was never established. */
export async function composioSignIn(
  read: () => Promise<ComposioToolsReading | null>,
  openSignIn: () => boolean,
): Promise<ComposioSignInAnswer> {
  const reading = await read();
  const composio = reading?.tools.find((tool) => tool.name === "composio");
  if (composio === undefined) return "unreadable";
  if (composio.installed) {
    const state = composio.signIn?.state;
    if (state === "signed-in") return "signed-in";
    if (state !== "signed-out") return "unreadable";
  }
  return openSignIn() ? "opened" : "settings";
}

/** The page's note after a reading of the Integrace (#545): the line that
 * asks for Composio's sign-in goes once a reading shows no Composio card
 * waiting for it, since the cards then connect in place; every other note,
 * and a reading that failed, leave the note as it is. */
export function noteAfterReading(
  note: Note | null,
  reading: IntegrationsOverview | null,
  copy: Copy,
): Note | null {
  if (
    note === null ||
    reading === null ||
    note.text !== copy.integrationsComposioSignIn
  )
    return note;
  return reading.apps.some(
    (app) => app.path.path === "composio" && app.path.signIn,
  )
    ? note
    : null;
}

/** What the card says after Composio's sign-in (`composioSignIn`): where it
 * is, in Settings → Tools; to try again where Composio could not be read;
 * nothing where it is signed in, since the card then connects. */
export function composioSignInNote(
  answer: ComposioSignInAnswer,
  copy: Copy,
): Note | null {
  if (answer === "signed-in") return null;
  if (answer === "unreadable")
    return { text: copy.integrationsComposioStateUnreadable, tone: "warning" };
  return { text: copy.integrationsComposioSignIn, tone: "info" };
}
