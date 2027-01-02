import { join } from "node:path";
import type { ExecutorContext } from "../executor/flow";
import { withFolderReadLock } from "../folder/lock";
import { readFolderState } from "../folder/read-state";
import { folderOrganizationSettings } from "../folder/state";
import { ownDataValue, stateFields } from "../folder/state-fields";
import {
  applicationContext,
  exactServer,
} from "../integrations/application-executor";
import {
  type applicationOffers,
  createApplicationIntegrations,
} from "../integrations/applications";
import { integrationsCatalog } from "../integrations/catalog";
import type { IntegrationsCatalog } from "../integrations/catalog-schema";
import { setChatgptApps } from "../integrations/chatgpt-apps";
import {
  type ComposioOrganizationRule,
  folderComposioOrganizationRule,
} from "../integrations/composio-organization";
import {
  accountName,
  type ConnectHost,
  type ConnectProgress,
  type ConnectStart,
  connectSessionMs,
  createConnectSessions,
} from "../integrations/connect";
import {
  type CustomKey,
  type CustomServerInput,
  customProblems,
  resolveCwd,
} from "../integrations/custom-server";
import {
  type ExecutorEndpoint,
  oauthReturnParameters,
} from "../integrations/executor-client";
import { readExecutor } from "../integrations/executor-source";
import {
  microsoft365Card,
  microsoft365Here,
  microsoft365RegistersAddress,
} from "../integrations/microsoft365";
import { composioToolkitOf } from "../integrations/model";
import type { ComposioPolicySource } from "../integrations/policy";
import { createIntegrationsReader } from "../integrations/read";
import { escapeHtml } from "../shell/offline-page";
import { stepUrl } from "../shell/screen-protocol";
import type { CodexAppsInput } from "../tools/codex-apps";
import type { ToolsEnvironment } from "../tools/overview";
import { resolveOnPath } from "../tools/status";
import {
  appReturnPath,
  type BindAdmission,
  createAppReturns,
} from "./app-return";
import { BodyTooLarge, readJsonBody } from "./json-body";
import { messages } from "./messages";
import { integrationsPath } from "./routes";
import { fill } from "./update-view";

// Apps → Integrace in the Launchpad (decision F42), behind the admission of
// every `/api/*` route (the local token and same origin, or the gateway's
// session and same origin for a write), over the same core as `lazurio
// integrations list`:
//
//   GET  /api/integrations[?refresh=1]      the Integrace of this Environment
//   POST /api/integrations/applications   list, start or remove by current selection
//   GET  /api/integrations/app-return     where a page hands a sign-in to
//                                         Lazurio App (app-return.ts, #1633)
//   POST /api/integrations/app-return/start   {session, port, subject}, from
//                                         the app: the address it opens
//   POST /api/integrations/app-return/finish  {session, answer}, from the app
//   POST /api/integrations/connect          {app, name?, account?, browser?,
//                                           return?}
//   POST /api/integrations/poll             {session}
//   POST /api/integrations/cancel           {session}
//   POST /api/integrations/disconnect       {app, path, account, confirm: true}
//   GET  /api/integrations/oauth/callback?state=…&code=…  an authorization
//                                           server's return in the person's
//                                           own browser (a Remote
//                                           Environment): handed to
//                                           Executor's callback, answered
//                                           with a page saying how it went
//   POST /api/integrations/custom/add       a custom server (custom-server.ts)
//   GET  /api/integrations/custom/server?id=<slug>  its edit form, no value
//   POST /api/integrations/custom/update    {id, …the same fields}, 400
//                                           keys-required for a kept key that
//                                           must come again
//   POST /api/integrations/custom/remove    {id, confirm: true}
//   POST /api/integrations/custom/reconnect {id}: its account signed in
//                                           again, answered as a connect
//   POST /api/integrations/chatgpt-apps     {allowed}: the person's own
//                                           choice of ChatGPT's apps where
//                                           no Organization governs (409
//                                           organization-governed elsewhere)
//
// The reading answers 200 with each source's own state, so an Executor that
// is down or a Composio that is signed out never makes the page fail; only a
// Folder that cannot be read is a 500. A connect takes the app's path from
// the reading, never from the page. A link URL is answered only to the
// request that started it; a key goes to Executor and is never answered,
// logged or journaled.

export type IntegrationsSeams = Readonly<{
  /** The account's Executor; null where it has none. */
  executor: ExecutorEndpoint | null;
  /** Opens a URL in the Environment browser (a Remote Environment); null
   * on a workstation, where the person's own browser opens it. */
  environmentBrowser:
    | ((url: string) => Promise<Readonly<{ view: string }> | null>)
    | null;
  /** The address of `GET /api/integrations/oauth/callback` as the person's
   * browser reaches it (a Remote Environment's entry); null on a
   * workstation, where Executor's own callback is the person's. */
  oauthCallback?: string | null | undefined;
  /** Whether Lazurio sets Executor up for this Environment (decision F44's
   * context); the Launchpad's Executor host answers it. */
  executorContext?: (() => Promise<ExecutorContext>) | undefined;
  /** Test and preview seam: whether Executor is part of this Environment,
   * instead of F44's context and its row in Settings → Tools. */
  executorPresent?: boolean | undefined;
  policy?: ComposioPolicySource | undefined;
  /** Test and preview seam: the rule of the Composio organization, instead
   * of the one the Machine binding gives. */
  composioOrganization?: ComposioOrganizationRule | undefined;
  catalog?: IntegrationsCatalog | undefined;
  now?: (() => Date) | undefined;
  /** Clears Microsoft's sign-in session from the Environment browser after a
   * company app's sign-in there (decision F42 addendum (c) of 2026-10-14);
   * null or absent where there is none. */
  forgetMicrosoftSignIn?: (() => Promise<boolean>) | null | undefined;
  /** The operator's Codex where this Launchpad keeps it in line with ChatGPT's
   * apps (decision F42's addendum of 2026-10-27): a Remote Environment's
   * supervised Launchpad; null or absent where it does not (a development
   * run, the person's own computer). */
  codexApps?: CodexAppsInput | null | undefined;
  /** Ties a sign-in that Lazurio App carries to the session, account and
   * Environment it began in (`app-return.ts`); null or absent where the
   * Launchpad has no gateway, and then the app carries none. */
  bindAppReturn?: BindAdmission | null | undefined;
  /** Whether Microsoft has the company app's return address registered;
   * Microsoft itself is asked by default. */
  microsoft365RegistersAddress?:
    | typeof microsoft365RegistersAddress
    | undefined;
  /** Called after the person's choice of ChatGPT's apps changed the Folder. */
  chatgptAppsChanged?: (() => void) | undefined;
}>;

const sessionPattern = /^[0-9a-f]{32}$/;
const appPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const selectorPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,383}$/;
/** The longest parameter of an authorization server's return handed on. */
const returnParameterMax = 8 * 1024;

/** The page an authorization server's return lands on in the person's own
 * browser: how the sign-in went, in words, and nothing else (no script, no
 * link, nothing of the return). */
function returnPage(
  locale: "cs" | "en",
  outcome: Readonly<{
    app: string;
    application?: string;
    progress: ConnectProgress;
  }> | null,
): string {
  const copy = messages(locale);
  const app = escapeHtml(outcome?.application ?? outcome?.app ?? "");
  const text =
    outcome === null
      ? copy.integrationsReturnUnknown
      : outcome.progress.kind === "connected"
        ? outcome.application
          ? copy.integrationApplicationReturn
          : fill(copy.integrationsReturnConnected, { app })
        : outcome.progress.kind === "pending"
          ? fill(copy.integrationsReturnPending, { app })
          : outcome.progress.reason === "failed"
            ? fill(copy.integrationsReturnFailed, { app })
            : outcome.progress.reason === "mfa-required"
              ? fill(
                  outcome.progress.retry === "environment-browser"
                    ? copy.integrationsReturnMfaEnvironment
                    : copy.integrationsReturnMfa,
                  { app },
                )
              : copy.integrationsReturnUnknown;
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(copy.integrationsReturnTitle)}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f7f9;color:#1d2433}
main{max-width:28rem;padding:2rem}
@media (prefers-color-scheme:dark){body{background:#14171c;color:#e6e9ef}}
</style>
</head>
<body><main><p>${text}</p></main></body>
</html>
`;
}

export function createIntegrationsRoutes(
  input: Readonly<{
    folder: string;
    tools: ToolsEnvironment;
    seams: () => IntegrationsSeams;
    applications?: (
      request: Request,
      forChat?: boolean,
    ) => Promise<ReturnType<typeof applicationOffers>>;
    team?: boolean;
    admits?: (origin: string) => Promise<boolean | null>;
    headers: Readonly<Record<string, string>>;
    journal?: (entry: Readonly<Record<string, string>>) => void;
  }>,
) {
  const response = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: input.headers });
  const reader = createIntegrationsReader(() => {
    const seams = input.seams();
    return {
      folder: input.folder,
      tools: input.tools,
      executor: seams.executor,
      ...(seams.executorContext === undefined
        ? {}
        : { executorContext: seams.executorContext }),
      ...(seams.executorPresent === undefined
        ? {}
        : { executorPresent: seams.executorPresent }),
      ...(seams.policy === undefined ? {} : { policy: seams.policy }),
      ...(seams.composioOrganization === undefined
        ? {}
        : { composioOrganization: seams.composioOrganization }),
      ...(seams.catalog === undefined ? {} : { catalog: seams.catalog }),
      ...(seams.now === undefined ? {} : { now: seams.now }),
      ...(seams.codexApps == null ? {} : { codexApps: seams.codexApps }),
      // A pending Composio account is listed only while a sign-in started
      // here waits for it (decision F42, addendum of 2026-10-12).
      composioSignIns: () => sessions.signIns(),
      // The Composio organization the reading makes current.
      ...(input.journal === undefined ? {} : { journal: input.journal }),
    };
  });
  // Connecting, signing in again or disconnecting a Composio account here
  // reads its toolkit's names again (decision F42, addendum of 2026-10-11).
  const forgetNames = (app: string) =>
    reader.forgetNames(
      composioToolkitOf(input.seams().catalog ?? integrationsCatalog, app),
    );
  const sessions = createConnectSessions((): ConnectHost => {
    const seams = input.seams();
    return {
      executor: seams.executor,
      composio: async () => {
        const command = await resolveOnPath("composio", input.tools.path);
        return command === undefined ? null : { env: input.tools, command };
      },
      environmentBrowser: seams.environmentBrowser,
      oauthCallback: seams.oauthCallback ?? null,
      // Asked live before every Composio link and removal (decision F42,
      // addendum (2) of 2026-10-13).
      composioOrganization: async () =>
        seams.composioOrganization ??
        (await folderComposioOrganizationRule(input.folder)),
      // The company app as the Folder records it now (decision F42
      // addendum (c) of 2026-10-14).
      microsoft365: async () => {
        const state = join(input.folder, ".lazurio");
        const { preferences } = await withFolderReadLock(state, () =>
          readFolderState(state),
        );
        return microsoft365Here(
          preferences.preset.name,
          folderOrganizationSettings(preferences),
        );
      },
      microsoft365LoopbackRegistered,
      ...(seams.forgetMicrosoftSignIn == null
        ? {}
        : { forgetMicrosoftSignIn: seams.forgetMicrosoftSignIn }),
      ...(seams.catalog === undefined ? {} : { catalog: seams.catalog }),
      ...(input.journal === undefined ? {} : { journal: input.journal }),
    };
  });

  /** Microsoft's own answer for this tenant and client. Kept once it was yes,
   * for as long as a sign-in may last, since it is asked before the start and
   * again before the answer is delivered. */
  const loopbacks = new Map<string, number>();
  async function microsoft365LoopbackRegistered(
    tenant: string,
    client: string,
    uri: string,
  ): Promise<boolean> {
    const key = JSON.stringify([tenant, client, uri]);
    if ((loopbacks.get(key) ?? 0) > Date.now()) return true;
    loopbacks.delete(key);
    const ask =
      input.seams().microsoft365RegistersAddress ??
      microsoft365RegistersAddress;
    if (!(await ask(tenant, client, uri))) return false;
    loopbacks.set(key, Date.now() + connectSessionMs);
    return true;
  }
  const appReturns = createAppReturns(sessions);
  /** Whether the page asked for Lazurio App and this Launchpad can tie the
   * sign-in to the person's session. */
  const inApp = (browser: unknown) =>
    browser === "app" && input.seams().bindAppReturn != null;

  const applications = createApplicationIntegrations({
    read: () => {
      const { executor, catalog } = input.seams();
      return readExecutor(executor, catalog ?? integrationsCatalog);
    },
    probe: input.admits ?? (async () => false),
    context: (app, connection, refresh) =>
      applicationContext(input.seams().executor, app, connection, refresh),
    writing: sessions.applicationWrites,
    matches: async (slug, endpoint) => {
      const executor = input.seams().executor;
      return executor ? exactServer(executor, slug, endpoint) : null;
    },
    start: (app, slug, again) =>
      sessions.connectApplication(app, slug, again?.id),
    pending: sessions.applicationPending,
    remove: async (app, connection) => {
      await sessions.disconnect(
        connection.integration,
        "direct",
        connection.id,
        app.url + "/mcp",
      );
    },
  });

  /** The answer of a sign-in that starts. One a step page asked for
   * (`return: "step"`, F36's addendum of 2026-12-29) comes back to that page,
   * which learns here under which app. */
  function started(
    result: Readonly<{ kind: string; setup?: string }>,
    step: unknown,
  ) {
    const session = ownDataValue(result, "session");
    const app =
      step === "step" && typeof session === "string"
        ? sessions.returnToStep(session)
        : null;
    return response(
      app === null ? result : { ...result, app },
      result.kind === "blocked" ? 409 : 200,
    );
  }
  const returns = (value: unknown) => value === undefined || value === "step";
  /** A sign-in Lazurio App did not take over, back to its step page as one that
   * `started` answers. */
  async function elsewhere(starting: Promise<ConnectStart>, step: unknown) {
    const result = await starting;
    if (step === "step" && result.kind === "authorize")
      sessions.returnToStep(result.session);
    return result;
  }

  /** One POST body with exactly these keys (and these optional ones). */
  async function body(
    request: Request,
    required: readonly string[],
    optional: readonly string[] = [],
  ): Promise<Record<string, unknown> | Response> {
    if (request.method !== "POST")
      return response({ error: "method-not-allowed" }, 405);
    if (request.headers.get("content-type") !== "application/json")
      return response({ error: "invalid-content-type" }, 415);
    try {
      const value = await readJsonBody(request);
      const present = optional.filter(
        (key) => ownDataValue(value, key) !== undefined,
      );
      return stateFields(value, [...required, ...present]);
    } catch (error) {
      if (error instanceof BodyTooLarge)
        return response({ error: "body-too-large" }, 413);
      return response({ error: "invalid-request" }, 400);
    }
  }

  return Object.freeze({
    async guidance(
      request: Request,
      organization: string,
      module: string,
      origin: string,
    ) {
      const result = await applications.guidance(
        async () =>
          input.applications ? input.applications(request, true) : null,
        organization,
        module,
      );
      return result.state === "off" || result.state === "expired"
        ? {
            state: result.state,
            link: origin + integrationsPath("all", result.id),
          }
        : { state: result.state };
    },
    /** Something changed outside these routes (the Organization's settings,
     * decision F45): the next reading reads again. */
    forget: () => reader.forget(),
    /** Executor's custom servers, as the form adds and saves them, for the
     * Launchpad's own server Brain (plan LZD-0033 R11a). */
    customServers: Object.freeze({
      addCustom: (server: CustomServerInput) => sessions.addCustom(server),
      customSettings: (id: string) => sessions.customSettings(id),
      updateCustom: (id: string, server: CustomServerInput) =>
        sessions.updateCustom(id, server),
      customIdsNamed: (name: string) => sessions.customIdsNamed(name),
    }),
    handles: (path: string) =>
      path === "/api/integrations" || path.startsWith("/api/integrations/"),
    async handle(
      request: Request,
      url: URL,
      extend: (seconds: number) => void,
    ): Promise<Response> {
      if (url.pathname === "/api/integrations") {
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const keys = [...url.searchParams.keys()];
        const refresh = url.searchParams.get("refresh");
        if (
          keys.some((key) => key !== "refresh") ||
          keys.length > 1 ||
          (refresh !== null && refresh !== "1")
        )
          return response({ error: "invalid-query" }, 400);
        extend(120);
        try {
          return response(await reader.overview(refresh === "1"));
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (url.pathname === "/api/integrations/applications") {
        const value = await body(
          request,
          ["action"],
          ["id", "account", "confirm", "return"],
        );
        if (value instanceof Response) return value;
        if (!returns(value.return))
          return response({ error: "invalid-return" }, 400);
        const { action, id, account, confirm } = value;
        const valid = (key: unknown): key is string =>
          typeof key === "string" && /^[0-9a-f]{64}$/.test(key);
        if (
          !(
            (action === "list" &&
              id === undefined &&
              account === undefined &&
              confirm === undefined) ||
            (action === "start" &&
              valid(id) &&
              (account === undefined || valid(account)) &&
              confirm === undefined) ||
            (action === "remove" &&
              valid(id) &&
              valid(account) &&
              confirm === true)
          )
        )
          return response({ error: "invalid-request" }, 400);
        extend(180);
        try {
          const offers = input.applications
            ? await input.applications(request)
            : [];
          if (offers === null) return response({ error: "unverified" }, 503);
          if (action === "list")
            return response({
              applications: await applications.list(offers),
              team: input.team === true,
            });
          const app = offers.find((item) => item.id === id);
          if (!app) return response({ error: "unavailable" }, 409);
          if (action === "start") {
            const result = await applications.start(
              app,
              typeof account === "string" ? account : undefined,
            );
            return started(result, value.return);
          }
          if (
            typeof account === "string" &&
            (await applications.remove(app, account))
          )
            return response({ kind: "removed" });
          return response({ error: "unverified" }, 409);
        } catch {
          return response({ error: "unverified" }, 503);
        } finally {
          if (action !== "list") reader.forget();
        }
      }
      if (url.pathname === "/api/integrations/chatgpt-apps") {
        const value = await body(request, ["allowed"]);
        if (value instanceof Response) return value;
        if (typeof value.allowed !== "boolean")
          return response({ error: "invalid-allowed" }, 400);
        const seams = input.seams();
        try {
          const result = await setChatgptApps(
            input.folder,
            value.allowed,
            seams.codexApps ?? null,
          );
          if (result.kind === "blocked") return response(result, 409);
          reader.forget();
          seams.chatgptAppsChanged?.();
          return response({ ...result.status, change: result.kind });
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (url.pathname === "/api/integrations/connect") {
        const value = await body(
          request,
          ["app"],
          ["name", "account", "browser", "return"],
        );
        if (value instanceof Response) return value;
        const name = accountName(value.name);
        // "environment": the company app's sign-in again in the Environment
        // browser, after Microsoft wanted MFA (#596). "app": the page is
        // shown by Lazurio App, which carries the sign-in where it can.
        if (
          value.browser !== undefined &&
          value.browser !== "environment" &&
          value.browser !== "app"
        )
          return response({ error: "invalid-browser" }, 400);
        if (!returns(value.return))
          return response({ error: "invalid-return" }, 400);
        if (typeof value.app !== "string" || !appPattern.test(value.app))
          return response({ error: "invalid-app" }, 400);
        if (name === "invalid") return response({ error: "invalid-name" }, 400);
        if (
          value.account !== undefined &&
          (typeof value.account !== "string" ||
            !selectorPattern.test(value.account))
        )
          return response({ error: "invalid-account" }, 400);
        extend(180);
        let overview: Awaited<ReturnType<typeof reader.overview>>;
        try {
          overview = await reader.overview();
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
        const app = overview.apps.find((item) => item.id === value.app);
        if (app === undefined)
          return response({ kind: "blocked", reason: "app-unknown" }, 409);
        const path = app.path;
        if (path.path === "composio" && path.signIn)
          return response(
            { kind: "blocked", reason: "composio-signed-out" },
            409,
          );
        // Not in the Composio organization of this Environment's
        // Organization's name: an account would land in another one
        // (decision F42, addendum of 2026-10-13).
        if (
          path.path === "composio" &&
          overview.sources.composio === "organization"
        )
          return response(
            { kind: "blocked", reason: "composio-organization" },
            409,
          );
        if (path.path !== "direct" && path.path !== "composio")
          return response({ kind: "blocked", reason: "path-unavailable" }, 409);
        if (path.path === "direct" && inApp(value.browser)) {
          const start = await sessions.appCatalog(
            app.id,
            name,
            typeof value.account === "string" ? value.account : undefined,
          );
          if (start !== null)
            return response(
              appReturns.open(
                {
                  app: app.id,
                  start,
                  elsewhere: () =>
                    elsewhere(
                      sessions.start(
                        app.id,
                        "direct",
                        name,
                        typeof value.account === "string"
                          ? value.account
                          : undefined,
                      ),
                      value.return,
                    ),
                },
                value.return === "step",
              ),
            );
        }
        const result = await sessions.start(
          app.id,
          path.path,
          name,
          path.path === "direct" && typeof value.account === "string"
            ? value.account
            : undefined,
          value.browser === "environment",
        );
        if (path.path === "composio") forgetNames(app.id);
        // A Composio sign-in that now waits lists its pending account.
        if (result.kind === "connected" || path.path === "composio")
          reader.forget();
        // Microsoft does not return to Lazurio App for this company app: the
        // page says what its administrator adds there.
        return started(
          inApp(value.browser) && app.id === microsoft365Card.id
            ? { ...result, setup: "microsoft-localhost" }
            : result,
          value.return,
        );
      }
      if (url.pathname === "/api/integrations/oauth/callback") {
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const page = async (
          outcome: Parameters<typeof returnPage>[1],
          status: number,
        ) => {
          let locale: "cs" | "en" = "en";
          try {
            const state = join(input.folder, ".lazurio");
            const { preferences } = await withFolderReadLock(state, () =>
              readFolderState(state),
            );
            if (preferences.profile.locale === "cs") locale = "cs";
          } catch {
            // The page says it in English.
          }
          const named =
            outcome === null
              ? null
              : {
                  ...outcome,
                  app:
                    [
                      ...(input.seams().catalog ?? integrationsCatalog).apps,
                      microsoft365Card,
                    ].find((item) => item.id === outcome.app)?.name[locale] ??
                    outcome.app,
                };
          return new Response(returnPage(locale, named), {
            status,
            headers: {
              ...input.headers,
              "Content-Type": "text/html; charset=utf-8",
            },
          });
        };
        // Only what Executor's callback reads, each once and bounded; what
        // else a server adds (Google's `scope`, RFC 9207's `iss`) stays here.
        const parameters: Partial<
          Record<(typeof oauthReturnParameters)[number], string>
        > = {};
        for (const key of oauthReturnParameters) {
          const values = url.searchParams.getAll(key);
          const value = values[0];
          if (values.length > 1 || (value?.length ?? 0) > returnParameterMax)
            return page(null, 400);
          if (value !== undefined) parameters[key] = value;
        }
        if (parameters.state === undefined) return page(null, 400);
        extend(90);
        const outcome = await sessions.returned(parameters, async (id) => {
          const offers = await input.applications?.(request);
          return (
            offers?.some((offer) => offer.id === id && offer.mcp !== false) ===
            true
          );
        });
        if (outcome === null) return page(null, 400);
        // As a poll that sees it: a sign-in that ended no longer waits.
        if (outcome.progress.kind === "connected") forgetNames(outcome.app);
        if (outcome.progress.kind !== "pending") reader.forget();
        // The step page asks how it went; its address never says it, and the
        // redirect leaves no code in the tab's history.
        if (outcome.step === true)
          return new Response(null, {
            status: 303,
            headers: {
              ...input.headers,
              Location: stepUrl("connections", `done/${outcome.app}`),
            },
          });
        return page(outcome, 200);
      }
      if (url.pathname === appReturnPath) {
        // Nobody took the page's navigation over: no Lazurio App here, or one
        // without a signed-in account. The sign-in goes on as in any browser.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const id = url.searchParams.get("session") ?? "";
        extend(180);
        const back = sessionPattern.test(id)
          ? await appReturns.arrived(id)
          : null;
        return new Response(null, {
          status: 303,
          headers: {
            ...input.headers,
            Location:
              back?.url ??
              (back?.step
                ? stepUrl("connections", `done/${back.app}`)
                : "/integrations"),
          },
        });
      }
      if (url.pathname === `${appReturnPath}/start`) {
        const value = await body(request, ["session", "port", "subject"]);
        if (value instanceof Response) return value;
        const { session, port, subject } = value;
        if (
          typeof session !== "string" ||
          !sessionPattern.test(session) ||
          !Number.isInteger(port) ||
          typeof subject !== "string" ||
          subject.length > 512
        )
          return response({ error: "invalid-request" }, 400);
        extend(180);
        const bind = input.seams().bindAppReturn;
        const started = await appReturns.start(
          session,
          port as number,
          (await bind?.(request, subject)) ?? null,
        );
        reader.forget();
        return started === null
          ? response({ kind: "blocked", reason: "connect-failed" }, 409)
          : response(started);
      }
      if (url.pathname === `${appReturnPath}/finish`) {
        const value = await body(request, ["session", "answer"]);
        if (value instanceof Response) return value;
        const { session } = value;
        const answer: Partial<
          Record<(typeof oauthReturnParameters)[number], string>
        > = {};
        for (const key of oauthReturnParameters) {
          const field = ownDataValue(value.answer, key);
          if (field === undefined) continue;
          if (typeof field !== "string" || field.length > returnParameterMax)
            return response({ error: "invalid-request" }, 400);
          answer[key] = field;
        }
        if (typeof session !== "string" || !sessionPattern.test(session))
          return response({ error: "invalid-request" }, 400);
        extend(90);
        const progress = await appReturns.finish(session, answer, request);
        if (progress === null)
          return response({ kind: "blocked", reason: "connect-failed" }, 409);
        if (progress.kind !== "pending") reader.forget();
        return response(progress);
      }
      if (
        url.pathname === "/api/integrations/poll" ||
        url.pathname === "/api/integrations/cancel"
      ) {
        const value = await body(request, ["session"]);
        if (value instanceof Response) return value;
        if (
          typeof value.session !== "string" ||
          !sessionPattern.test(value.session)
        )
          return response({ error: "invalid-session" }, 400);
        extend(60);
        const following = appReturns.has(value.session) ? appReturns : sessions;
        if (url.pathname === "/api/integrations/cancel") {
          const outcome = await following.cancel(value.session);
          if (outcome === null)
            return response(
              { kind: "blocked", reason: "session-unknown" },
              404,
            );
          // Composio's accounts could not be read: the sign-in may have
          // connected, so nothing is cancelled and the page keeps following
          // it (Pablo's second review of #1562).
          if (outcome === "unverified")
            return response(
              { kind: "blocked", reason: "composio-unreadable" },
              503,
            );
          reader.forget();
          // Ended before this cancel (connected, failed or expired): how,
          // as a poll answers it, never "cancelled" (#1424).
          if (outcome !== "cancelled" && outcome.kind === "connected")
            forgetNames(outcome.app);
          return response(
            outcome === "cancelled" ? { kind: "cancelled" } : outcome,
          );
        }
        const progress = await following.poll(value.session);
        if (progress === null)
          return response({ kind: "blocked", reason: "session-unknown" }, 404);
        // A sign-in that ended no longer waits: its pending account goes.
        if (progress.kind === "connected") forgetNames(progress.app);
        if (progress.kind !== "pending") reader.forget();
        return response(progress);
      }
      if (url.pathname === "/api/integrations/disconnect") {
        const value = await body(request, [
          "app",
          "path",
          "account",
          "confirm",
        ]);
        if (value instanceof Response) return value;
        if (value.confirm !== true)
          return response({ error: "confirm-required" }, 400);
        if (
          typeof value.app !== "string" ||
          !appPattern.test(value.app) ||
          (value.path !== "direct" && value.path !== "composio") ||
          typeof value.account !== "string" ||
          !selectorPattern.test(value.account)
        )
          return response({ error: "invalid-account" }, 400);
        extend(120);
        const result = await sessions.disconnect(
          value.app,
          value.path,
          value.account,
        );
        if (value.path === "composio") forgetNames(value.app);
        reader.forget();
        return response(result, result.kind === "blocked" ? 409 : 200);
      }
      if (
        url.pathname === "/api/integrations/custom/add" ||
        url.pathname === "/api/integrations/custom/update"
      ) {
        const update = url.pathname === "/api/integrations/custom/update";
        if (request.method !== "POST")
          return response({ error: "method-not-allowed" }, 405);
        if (request.headers.get("content-type") !== "application/json")
          return response({ error: "invalid-content-type" }, 415);
        let parsed: ReturnType<typeof customServerBody>;
        try {
          parsed = customServerBody(await readJsonBody(request), update);
        } catch (error) {
          if (error instanceof BodyTooLarge)
            return response({ error: "body-too-large" }, 413);
          return response({ error: "invalid-request" }, 400);
        }
        if (parsed === null) return response({ error: "invalid-server" }, 400);
        // A new server is checked whole here; an edited one against what
        // it stores, in Executor's own answer.
        const problems = update ? [] : customProblems(parsed.server, null);
        const cwd =
          parsed.server.type === "stdio"
            ? resolveCwd(parsed.server.cwd, input.tools.home)
            : null;
        if (cwd === "unresolved")
          problems.push({ field: "cwd", problem: "invalid" });
        if (problems.length > 0)
          return response({ error: "invalid-server", problems }, 400);
        const server: CustomServerInput =
          parsed.server.type === "stdio"
            ? { ...parsed.server, cwd: cwd === "unresolved" ? null : cwd }
            : parsed.server;
        extend(180);
        const toApp = inApp(parsed.browser);
        const result =
          parsed.id === undefined
            ? await sessions.addCustom(server, undefined, toApp)
            : await sessions.updateCustom(parsed.id, server, toApp);
        reader.forget();
        if (result.kind === "deferred") {
          const { app } = result;
          return response(
            appReturns.open(
              {
                app,
                start: (attempt) => sessions.reconnectCustom(app, attempt),
                elsewhere: () =>
                  elsewhere(sessions.reconnectCustom(app), parsed.step),
                // A new server whose sign-in could not start is not left
                // half-saved (#1345).
                ...(update ? {} : { undo: () => sessions.removeCustom(app) }),
              },
              parsed.step !== undefined,
            ),
          );
        }
        if (
          result.kind === "blocked" &&
          (result.reason === "invalid-server" ||
            result.reason === "keys-required")
        )
          return response({ error: result.reason }, 400);
        return started(result, parsed.step);
      }
      if (url.pathname === "/api/integrations/custom/server") {
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const keys = [...url.searchParams.keys()];
        const id = url.searchParams.get("id");
        if (
          keys.length !== 1 ||
          keys[0] !== "id" ||
          id === null ||
          !appPattern.test(id)
        )
          return response({ error: "invalid-query" }, 400);
        extend(60);
        const settings = await sessions.customSettings(id);
        return response(settings, settings.kind === "blocked" ? 409 : 200);
      }
      if (url.pathname === "/api/integrations/custom/remove") {
        const value = await body(request, ["id", "confirm"]);
        if (value instanceof Response) return value;
        if (value.confirm !== true)
          return response({ error: "confirm-required" }, 400);
        if (typeof value.id !== "string" || !appPattern.test(value.id))
          return response({ error: "invalid-server" }, 400);
        extend(60);
        const result = await sessions.removeCustom(value.id);
        reader.forget();
        return response(result, result.kind === "blocked" ? 409 : 200);
      }
      if (url.pathname === "/api/integrations/custom/reconnect") {
        const value = await body(request, ["id"], ["return", "browser"]);
        if (value instanceof Response) return value;
        if (value.browser !== undefined && value.browser !== "app")
          return response({ error: "invalid-browser" }, 400);
        if (!returns(value.return))
          return response({ error: "invalid-return" }, 400);
        if (typeof value.id !== "string" || !appPattern.test(value.id))
          return response({ error: "invalid-server" }, 400);
        extend(180);
        const { id } = value;
        const start = inApp(value.browser)
          ? await sessions.appServer(id)
          : null;
        if (start !== null)
          return response(
            appReturns.open(
              {
                app: id,
                start,
                elsewhere: () =>
                  elsewhere(sessions.reconnectCustom(id), value.return),
              },
              value.return === "step",
            ),
          );
        const result = await sessions.reconnectCustom(value.id);
        reader.forget();
        return started(result, value.return);
      }
      return response({ error: "not-found" }, 404);
    },
  });
}

const exactly = (
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> =>
  stateFields(value, [
    ...required,
    ...optional.filter((key) => ownDataValue(value, key) !== undefined),
  ]);

/** A key row: exactly `{name, value}`, the value a string or (kept) null. */
function keyOf(value: unknown): CustomKey | null {
  const row = exactly(value, ["name", "value"]);
  return typeof row.name === "string" &&
    (typeof row.value === "string" || row.value === null)
    ? { name: row.name, value: row.value }
    : null;
}

/** The body of a custom server, its `type` choosing its fields, each with
 * exactly these keys (and `id` on an edit); null for any other shape. The
 * values are checked by `customProblems`. */
function customServerBody(
  input: unknown,
  update: boolean,
): Readonly<{
  id?: string;
  server: CustomServerInput;
  step?: "step";
  browser?: "app";
}> | null {
  const type = ownDataValue(input, "type");
  const id = update ? ["id"] : [];
  const value =
    type === "stdio"
      ? exactly(
          input,
          [...id, "type", "name", "command", "args", "env"],
          ["cwd", "return"],
        )
      : type === "http"
        ? exactly(
            input,
            [...id, "type", "name", "url", "headers"],
            ["bearer", "return", "browser"],
          )
        : null;
  if (value === null || typeof value.name !== "string") return null;
  if (update && (typeof value.id !== "string" || !appPattern.test(value.id)))
    return null;
  const keyed = (rows: unknown): CustomKey[] | null => {
    if (!Array.isArray(rows) || rows.length > 64) return null;
    const keys = rows.map(keyOf);
    return keys.every((key) => key !== null) ? (keys as CustomKey[]) : null;
  };
  if (value.return !== undefined && value.return !== "step") return null;
  if (value.browser !== undefined && value.browser !== "app") return null;
  const at = {
    ...(update ? { id: value.id as string } : {}),
    ...(value.return === "step" ? { step: "step" as const } : {}),
    ...(value.browser === "app" ? { browser: "app" as const } : {}),
  };
  if (value.type === "stdio") {
    const env = keyed(value.env);
    if (
      typeof value.command !== "string" ||
      !Array.isArray(value.args) ||
      value.args.length > 64 ||
      !value.args.every((arg) => typeof arg === "string") ||
      env === null ||
      (value.cwd !== undefined &&
        value.cwd !== null &&
        typeof value.cwd !== "string")
    )
      return null;
    return {
      ...at,
      server: {
        type: "stdio",
        name: value.name,
        command: value.command,
        args: value.args as string[],
        env,
        cwd: typeof value.cwd === "string" ? value.cwd : null,
      },
    };
  }
  const headers = keyed(value.headers);
  const bearer = value.bearer;
  if (
    typeof value.url !== "string" ||
    headers === null ||
    (bearer !== undefined && bearer !== null && typeof bearer !== "string")
  )
    return null;
  return {
    ...at,
    server: {
      type: "http",
      name: value.name,
      url: value.url,
      // Absent: no token; null: the stored one (an edit); else a new one.
      bearer:
        bearer === undefined
          ? null
          : { value: typeof bearer === "string" ? bearer : null },
      headers,
    },
  };
}
