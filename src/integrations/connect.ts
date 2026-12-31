import { createHash, randomBytes } from "node:crypto";
import { exactServer } from "./application-executor";
import { createApplicationWrites } from "./applications";
import { integrationsCatalog } from "./catalog";
import type { CatalogApp, IntegrationsCatalog } from "./catalog-schema";
import {
  type ComposioOrganizationRule,
  convergeComposioOrganization,
} from "./composio-organization";
import {
  activeComposioAccounts,
  type ComposioEnvironment,
  composioSelector,
  linkComposio,
  readComposioAccounts,
  removeComposioAccount,
} from "./composio-source";
import {
  type CustomServerInput,
  type CustomServerSettings,
  customProblems,
  envValues,
  keyHeaders,
  keysChange,
  keysMethod,
  keysTemplate,
  plainLine,
  remoteAuthOf,
  settingsOf,
  storedOf,
} from "./custom-server";
import {
  type DesktopAttempt,
  desktopAnswer,
  desktopAuthorization,
  desktopCallback,
  desktopMcpAddress,
  desktopMcpClient,
} from "./desktop-oauth";
import {
  type ExecutorEndpoint,
  type ExecutorResult,
  executorCall,
  executorOAuthReturn,
  executorPort,
  type oauthReturnParameters,
} from "./executor-client";
import { healthState, readExecutor } from "./executor-source";
import {
  type Microsoft365Here,
  microsoft365Card,
  microsoft365CardId,
  microsoft365Client,
  microsoft365Endpoints,
  microsoft365Registered,
  microsoft365Slug,
  microsoft365Template,
} from "./microsoft365";
import {
  applyMicrosoft365,
  microsoft365ClientMatches,
} from "./microsoft365-executor";
import {
  type AccountState,
  applicationServerId,
  type ComposioSignIn,
  catalogAppOf,
  composioToolkitOf,
  isOrganizationApplicationMcp,
  shownEndpoint,
} from "./model";
import { type ProviderRefusal, refusalOfAll } from "./provider-refusal";

// Connecting and disconnecting an Integrace from the Launchpad (decision
// F42): the server drives the Environment's Executor or the person's
// Composio; the page only opens what the person signs in to. Executor's
// typed API is the one its own console uses (Executor 1.6.10, read from its
// source; docs/integrations.md "Executor API"):
// - an official MCP server is added once (`POST /api/mcp/servers`, the
//   catalog's integration slug), probed first (`POST /api/mcp/probe`);
// - without sign-in its connection is created at once (`POST
//   /api/connections`, template `none`) and read back (`GET
//   /api/connections/<owner>/<integration>/<name>`); signing such an account
//   in again re-syncs its tools (`POST …/refresh`) and checks its health
//   (`POST …/health`), and answers connected only when Executor then reads
//   it as working;
// - with OAuth, Executor's client for the authorization server is created
//   from its client ID metadata document (`POST /api/oauth/clients`) or
//   registered dynamically (`POST /api/oauth/clients/register-dynamic`),
//   then `POST /api/oauth/start` answers the authorization URL and
//   `GET /api/oauth/await/<state>` tells the outcome. On a Remote
//   Environment a client registered with the Launchpad's own address lets
//   the person sign in in their own browser: the authorization server
//   returns there and the Launchpad hands the return to Executor's callback
//   (`GET /api/oauth/callback`). Where the server registers no such client,
//   the person signs in where Executor's callback on localhost is reachable:
//   the Environment browser on a Remote Environment, their own browser on
//   their computer (decision F42, addendum of 2026-10-13);
// - a key (a custom server's header or variable) goes only from this server
//   to Executor (`POST /api/connections` with the value, or the command's
//   environment), never back, never logged.
// Composio links with `composio link <toolkit> --no-wait`; its link URL is
// answered only to the request that started it. Every session lives ten
// minutes and is kept in this process only.

export const connectSessionMs = 10 * 60_000;
/** Executor's OAuth callback, as its daemon registers it (`executor
 * install`: http://localhost:4789). */
export const executorCallback = `http://localhost:${executorPort}/api/oauth/callback`;
/** Executor's client ID metadata document for a local daemon (served by
 * executor.sh, loopback redirect URIs on any port). */
export const executorClientMetadata =
  "https://executor.sh/api/oauth/client-id-metadata/local.json";
/** The client name an authorization server shows on its consent screen. */
const clientName = "Lazurio";
const oauthAwaitMs = 30_000;
/** How long the page waits to learn whether Lazurio App can carry a sign-in. */
const appProbeMs = 15_000;
/** Executor's callback exchanges the code with the authorization server. */
const oauthReturnMs = 60_000;
/** How long a return waits for the outcome Executor then tells the long
 * poll, which it wakes as it answers. */
const oauthSettleMs = 5_000;

export type ConnectHost = Readonly<{
  executor: ExecutorEndpoint | null;
  /** Composio's CLI (`~/.local/bin/composio` or wherever PATH has it) and
   * the environment it runs in; null where it is not installed. */
  composio: () => Promise<Readonly<{
    env: ComposioEnvironment;
    command: string;
  }> | null>;
  /** Opens a URL in the Environment browser and answers the address of its
   * view, or null where this Environment has none (a workstation). */
  environmentBrowser:
    | ((url: string) => Promise<Readonly<{ view: string }> | null>)
    | null;
  /** The Launchpad's own address an authorization server returns a direct
   * sign-in to, the person's own browser passing the gateway as it does to
   * the Launchpad (a Remote Environment); null or absent where Executor's
   * callback on localhost is the person's own (a workstation). */
  oauthCallback?: string | null;
  /** The rule of this Environment's Composio organization (decision F42,
   * addendum (2) of 2026-10-13), asked before every link and removal;
   * absent, the person chooses it. */
  composioOrganization?: () => Promise<ComposioOrganizationRule>;
  /** The Organization's Microsoft 365 company app on this Environment, as
   * the Folder records it (decision F42 addendum (c) of 2026-10-14); absent
   * or null where none is set up. */
  microsoft365?: () => Promise<Microsoft365Here | null>;
  /** Trusted registration evidence for this tenant and public client.
   * Hosted callback settings alone do not attest a loopback registration. */
  microsoft365LoopbackRegistered?: (
    tenant: string,
    client: string,
    uri: string,
  ) => Promise<boolean>;
  /** Clears Microsoft's sign-in session (cookies and storage of its sign-in
   * origins) from the Environment browser once a company app's sign-in
   * there ended; true when it did. Absent where there is none. */
  forgetMicrosoftSignIn?: () => Promise<boolean>;
  catalog?: IntegrationsCatalog;
  now?: () => number;
  /** The journal: the operation, the app and the outcome; never a value. */
  journal?: (entry: Readonly<Record<string, string>>) => void;
}>;

export type ConnectStart =
  /** The person signs in at `url` in a window of their own browser. */
  | Readonly<{ kind: "authorize"; session: string; url: string }>
  /** The person signs in in the Environment browser, shown at `view`. */
  | Readonly<{ kind: "authorize"; session: string; view: string }>
  | Readonly<{ kind: "connected"; app: string }>
  | Readonly<{
      kind: "blocked";
      reason: ConnectRefusal;
      /** `registration-refused`: what the provider answered, where Executor
       * said it (#1092). */
      provider?: ProviderRefusal;
    }>;

/** A server saved for a sign-in that Lazurio App carries: it begins once the
 * app takes it over (`reconnectCustom` with its attempt). */
export type ConnectDeferred = Readonly<{ kind: "deferred"; app: string }>;

export type ConnectRefusal =
  | "app-unknown"
  | "account-unknown"
  | "path-unavailable"
  | "composio-signed-out"
  /** Composio works in no organization of this Environment's
   * Organization's name (decision F42, addendum of 2026-10-13). */
  | "composio-organization"
  | "name-required"
  | "name-taken"
  | "name-invalid"
  | "executor-unavailable"
  | "browser-unavailable"
  /** Executor holds the app's slug for another server: never reused under
   * the app's card; the person removes it in Vlastní first. */
  | "integration-conflict"
  /** A retried account that Executor still cannot use. */
  | "still-failing"
  /** The server's authorization server refused to register Lazurio's
   * client (Executor's OAuthRegisterDynamicError) for every address it was
   * offered: nobody can sign in there until it allows the registration. */
  | "registration-refused"
  /** A custom server whose save failed after Executor wrote it, and that
   * could not be removed again: it stays, without an account, until the
   * person removes it (Lazurio/LazurioPlatform#1345). */
  | "added-unconnected"
  /** A custom server whose outcome is not known: an answer to its write,
   * to its account's creation or to its removal was lost, or Executor
   * stopped answering. It may be there, connected or not, or gone; the
   * person checks the list once Executor answers (#1345). */
  | "added-uncertain"
  | "connect-failed";

export type ConnectProgress =
  | Readonly<{ kind: "pending" }>
  | Readonly<{ kind: "connected"; app: string }>
  | Readonly<{
      kind: "ended";
      reason: "failed" | "expired" | "cancelled";
      /** `failed`: the person did not allow the access at the service. */
      denied?: true;
    }>
  /** Microsoft refused the company app's code because the sign-in did not
   * complete the multi-factor authentication it wants (#596). `retry` names the browser a
   * new sign-in should run in: the Environment browser, where the sign-in
   * comes from the address the code is redeemed at, so Microsoft asks for
   * the step (or a method's registration) there; null where this
   * Environment has none. */
  | Readonly<{
      kind: "ended";
      reason: "mfa-required";
      retry: "environment-browser" | null;
    }>;

/** Microsoft's answers that ask for multi-factor authentication: required
 * (50076), strong authentication required (50074), a method to register
 * first (50079, 50072). The copy says Microsoft wants MFA and guides it, or
 * the registration of a method, in the Environment browser; it never
 * promises a code. Executor carries them only in its failure's text
 * (1.6.10). */
const mfaRequiredCodes = /\bAADSTS(?:50072|50074|50076|50079)\b/;

/** Whether an OAuth result of Executor failed because Microsoft wants MFA. */
export function mfaRequired(
  result: Readonly<Record<string, unknown>>,
): boolean {
  return [result.error, result.errorDetails].some(
    (text) => typeof text === "string" && mfaRequiredCodes.test(text),
  );
}

/** Why a custom server cannot be read or saved as one. */
export type CustomRefusal =
  /** No such server, or a catalog app's (edited only through its card). */
  | "account-unknown"
  | "executor-unavailable"
  /** Executor stopped answering in the middle of a change: the server may
   * be changed in part, or without its account (#1345). */
  | "changed-executor-unavailable"
  | "connect-failed";

/** Equal as JSON, whatever the order of an object's keys. */
function sameJson(a: unknown, b: unknown): boolean {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : typeof value === "object" && value !== null
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [
                key,
                canonical((value as Record<string, unknown>)[key]),
              ]),
          )
        : value;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

type Session = {
  readonly application?: Readonly<{ id: string; url: string; name: string }>;
  delivering?: true;
  detachAbort?: () => void;
  readonly id: string;
  readonly app: string;
  readonly expires: number;
  outcome: ConnectProgress;
  /** Composio: the toolkit and the pending account, or the active count
   * before a dashboard link; and the word ids of the toolkit's pending
   * accounts before the link (sign-ins left unfinished earlier, never the
   * one this link creates), null where they could not be read. */
  readonly composio?: Readonly<{
    toolkit: string;
    account: string | null;
    before: number;
    stale: readonly string[] | null;
  }>;
  readonly oauth?: Readonly<{
    state: string;
    target:
      | "launchpad"
      | "executor"
      | Readonly<{
          attempt: DesktopAttempt;
          verifyClient: () => Promise<boolean>;
          executor: ExecutorEndpoint;
        }>;
  }>;
  /** The authorization server's return was handed to Executor once. */
  returned?: true;
  /** That return said the person did not allow the access. */
  denied?: true;
  /** A step page started it (F36's addendum of 2026-12-29): the return leads
   * back there, which says how it went, instead of the page of its own. */
  step?: true;
  /** A company app's sign-in (Microsoft 365): where it ran in the
   * Environment browser, Microsoft's session there is cleared once it
   * ends. */
  readonly company?: true;
};

/** What a Composio connect needs of an app: its id and its toolkit, a
 * catalog app's or one the catalog does not know (#534). */
type ComposioApp = Pick<CatalogApp, "id" | "composio">;

/** An account name: plain text, one line, at most 64 characters. */
export function accountName(value: unknown): string | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "invalid";
  if (value.trim() === "") return null;
  return plainLine(value, 64) ?? "invalid";
}

/** Executor's connection name for an account name: a camelCase identifier
 * (Executor rewrites any other to one), `default` without a name. */
export function connectionName(name: string | null): string {
  if (name === null) return "default";
  const words = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const [first = "", ...rest] = words;
  const identifier = [
    first.toLowerCase(),
    ...rest.map(
      (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    ),
  ].join("");
  return /^[a-z]/.test(identifier)
    ? identifier.slice(0, 64)
    : `account${identifier}`.slice(0, 64);
}

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const hostOf = (url: string): string => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
};

function answerOf(result: ExecutorResult, ...ok: number[]): unknown {
  if (result.kind === "unavailable")
    throw new ConnectBlocked("executor-unavailable");
  if (result.kind !== "answer" || !ok.includes(result.status))
    throw new ConnectBlocked(
      "connect-failed",
      result.kind === "answer"
        ? { status: result.status, tag: errorTagOf(result.body) }
        : { tag: result.reason, lost: true },
    );
  return result.body;
}

/** Executor's tagged error's name (`OAuthProbeError`), safe to journal: a
 * bare identifier, never its message, which may carry an address. */
function errorTagOf(body: unknown): string | null {
  const tag =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)._tag
      : undefined;
  return typeof tag === "string" && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(tag)
    ? tag
    : null;
}

/** The provider's refusal in Executor's OAuthRegisterDynamicError (1.6.11):
 * "… endpoint returned status 403 — Forbidden" where the provider answered
 * no OAuth error, "… failed: registration_not_supported — …" where it did.
 * Empty where the message says neither. */
export function providerRefusalOf(body: unknown): ProviderRefusal {
  const message = record(body).message;
  if (typeof message !== "string") return {};
  const status = /\breturned status ([1-5]\d\d)\b/.exec(message)?.[1];
  const error =
    /Dynamic Client Registration failed: ([a-z][a-z0-9_]{0,63})(?=\s|$)/.exec(
      message,
    )?.[1];
  return {
    ...(status === undefined ? {} : { status: Number(status) }),
    ...(error === undefined ? {} : { error }),
  };
}

/** What failed, for the journal: the answer's status and Executor's error
 * tag, never a value of the request or the answer. */
type BlockedDetail = Readonly<{
  status?: number;
  tag?: string | null;
  /** The request went out and no answer came back: what it did is not
   * known (#1345). */
  lost?: boolean;
  /** A registration the provider refused: what it answered (#1092). */
  provider?: ProviderRefusal;
}>;

/** A refusal's provider answer for the page and the journal, where it is
 * known (#1092). */
function providerOf(error: unknown): ProviderRefusal | null {
  const provider =
    error instanceof ConnectBlocked ? error.detail.provider : undefined;
  return provider === undefined ||
    (provider.status === undefined && provider.error === undefined)
    ? null
    : provider;
}

/** The journal's fields of a provider's answer (#1092). */
function providerFields(
  provider: ProviderRefusal | null,
): Record<string, string> {
  return {
    ...(provider?.status === undefined
      ? {}
      : { providerStatus: String(provider.status) }),
    ...(provider?.error === undefined ? {} : { providerError: provider.error }),
  };
}

class ConnectBlocked extends Error {
  constructor(
    readonly reason: ConnectRefusal,
    readonly detail: BlockedDetail = {},
  ) {
    super(reason);
  }
}

/** The journal's fields of a failed step: the step, and what the error
 * says of it (#1345). */
function failedStep(step: string, error: unknown): Record<string, string> {
  const detail = error instanceof ConnectBlocked ? error.detail : {};
  return {
    step,
    ...(detail.status === undefined ? {} : { status: String(detail.status) }),
    ...(detail.tag === undefined || detail.tag === null
      ? {}
      : { error: detail.tag }),
    ...(error instanceof ConnectBlocked ? {} : { error: "exception" }),
    ...providerFields(providerOf(error)),
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The Integrace connect sessions of one Launchpad. */
export function createConnectSessions(host: () => ConnectHost) {
  const sessions = new Map<string, Session>();
  const desktopAttempts = new WeakSet<DesktopAttempt>();
  function claimDesktop(attempt: DesktopAttempt) {
    if (!attempt || !desktopCallback(attempt) || desktopAttempts.has(attempt))
      return false;
    desktopAttempts.add(attempt);
    return true;
  }
  // Serialize Custom reconnect with Application starts and removals, from
  // selecting an endpoint until a pending session takes over.
  const applicationWrites = createApplicationWrites();
  const now = () => (host().now ?? Date.now)();
  const catalog = () => host().catalog ?? integrationsCatalog;
  const journal = (entry: Record<string, string>) =>
    host().journal?.({ scope: "integrations", ...entry });

  // A session is forgotten a minute after it expired, whatever its outcome.
  function sweep() {
    for (const [id, session] of sessions)
      if (session.expires < now() - 60_000) sessions.delete(id);
  }

  function open(app: string, extra: Partial<Session>): Session {
    sweep();
    const session: Session = {
      id: randomBytes(16).toString("hex"),
      app,
      expires: now() + connectSessionMs,
      outcome: { kind: "pending" },
      ...extra,
    };
    if (session.oauth) applicationWrites.changed();
    sessions.set(session.id, session);
    return session;
  }

  /** The integration of a catalog app in Executor, added once: the remote
   * MCP server at the catalog's endpoint, whatever its slug. Another server
   * that holds the app's slug is never reused, and while it holds it the
   * connect refuses, even where the app's server is also there under
   * another slug: agents find Executor's integrations by slug, so the
   * squatter is removed first (decision F42). */
  async function ensureIntegration(
    executor: ExecutorEndpoint,
    app: CatalogApp,
    desktop?: DesktopAttempt,
    again?: string,
  ): Promise<Readonly<{ slug: string; oauth: boolean }>> {
    const direct = app.direct;
    if (direct?.kind !== "mcp" || direct.endpoint === undefined)
      throw new ConnectBlocked("path-unavailable");
    const listed = answerOf(
      await executorCall(executor, "GET", "/integrations"),
      200,
    );
    const items = (Array.isArray(listed) ? listed : []).map(record);
    const apps = (item: Record<string, unknown>): boolean => {
      if (item.kind !== "mcp" || typeof item.slug !== "string") return false;
      // Executor shows a remote server's endpoint; a command server none.
      const target =
        typeof item.displayUrl === "string"
          ? shownEndpoint(item.displayUrl)
          : null;
      return (
        catalogAppOf(catalog(), {
          kind: target === null ? "command" : "remote",
          target,
        })?.id === app.id
      );
    };
    // Checked before anything else and on its own: nothing is probed,
    // added or connected while the app's slug is another server's.
    if (items.some((item) => item.slug === direct.integration && !apps(item)))
      throw new ConnectBlocked("integration-conflict");
    const present = items.find(apps);
    if (desktop && again !== undefined) {
      const [, slug, connection] = again.split("/");
      if (
        !slug ||
        !connection ||
        present?.slug !== slug ||
        (await connectionState(executor, slug, connection)) === null
      )
        throw new ConnectBlocked("account-unknown");
    }
    const probe = record(
      answerOf(
        await executorCall(
          executor,
          "POST",
          "/mcp/probe",
          { endpoint: direct.endpoint },
          60_000,
        ),
        200,
      ),
    );
    const oauth = probe.requiresOAuth === true;
    if (desktop && (!oauth || desktop.signal.aborted))
      throw new ConnectBlocked("path-unavailable");
    if (present !== undefined) return { slug: present.slug as string, oauth };
    const added = record(
      answerOf(
        await executorCall(executor, "POST", "/mcp/servers", {
          transport: "remote",
          name: app.name.en,
          endpoint: direct.endpoint,
          slug: direct.integration,
          remoteTransport: "auto",
          auth: oauth ? { kind: "oauth2" } : { kind: "none" },
        }),
        200,
      ),
    );
    if (typeof added.slug !== "string")
      throw new ConnectBlocked("connect-failed");
    return { slug: added.slug, oauth };
  }

  /** Starts Executor's OAuth for one integration: the authorization URL
   * and the flow. A client registered dynamically with the Launchpad's own
   * address comes first, so that the person signs in in their own browser;
   * where the authorization server refuses that address or registers no
   * client dynamically, Executor's client for its callback on localhost
   * (decision F42, addendum of 2026-10-13). */
  async function startOAuth(
    executor: ExecutorEndpoint,
    integration: string,
    endpoint: string,
    name: string | null,
    /** Signing an existing connection in again: its name in Executor. */
    again?: string,
    target?: "user" | "org" | DesktopAttempt,
  ): Promise<Readonly<{ url: string; oauth: NonNullable<Session["oauth"]> }>> {
    const application = typeof target === "string" ? target : undefined;
    const desktop = typeof target === "object" ? target : undefined;
    if (
      desktop &&
      (desktop.signal.aborted ||
        applicationServerId(integration) ||
        !desktopMcpAddress(endpoint) ||
        isOrganizationApplicationMcp(endpoint) ||
        !(await exactServer(executor, integration, endpoint)))
    )
      throw new ConnectBlocked("path-unavailable");
    const described = record(
      answerOf(
        await executorCall(
          executor,
          "GET",
          `/integrations/${encodeURIComponent(integration)}`,
        ),
        200,
      ),
    );
    const method = (
      Array.isArray(described.authMethods) ? described.authMethods : []
    )
      .map(record)
      .find((item) => item.kind === "oauth");
    const template =
      typeof method?.template === "string" ? method.template : "oauth2";
    if ((application || desktop) && !method)
      throw new ConnectBlocked("path-unavailable");
    const declared = record(method?.oauth);
    const discovery =
      typeof declared.discoveryUrl === "string"
        ? declared.discoveryUrl
        : endpoint;
    if ((application || desktop) && discovery !== endpoint)
      throw new ConnectBlocked("path-unavailable");
    const probe = record(
      answerOf(
        await executorCall(
          executor,
          "POST",
          "/oauth/probe",
          { url: discovery },
          60_000,
        ),
        200,
      ),
    );
    const authorizationUrl = probe.authorizationUrl;
    const tokenUrl = probe.tokenUrl;
    if (typeof authorizationUrl !== "string" || typeof tokenUrl !== "string")
      throw new ConnectBlocked("connect-failed", {
        tag: "OAuthMetadataMissing",
      });
    const resource =
      typeof probe.resource === "string" ? probe.resource : endpoint;
    const scopes =
      Array.isArray(declared.scopes) && declared.scopes.length > 0
        ? declared.scopes
        : Array.isArray(probe.scopesSupported)
          ? probe.scopesSupported
          : [];
    const registration =
      typeof probe.registrationEndpoint === "string"
        ? probe.registrationEndpoint
        : null;
    /** What the provider answered to each refused registration, in the
     * order of the addresses tried. */
    const refusals: ProviderRefusal[] = [];
    /** A client registered dynamically for `redirectUri`: its slug, or
     * null where the authorization server refused the registration. */
    const register = async (
      registrationEndpoint: string,
      redirectUri: string,
    ): Promise<string | null> => {
      const issuer = typeof probe.issuer === "string" ? probe.issuer : null;
      const answer = await executorCall(
        executor,
        "POST",
        "/oauth/clients/register-dynamic",
        {
          owner: "org",
          slug: `dcr-${slugify(hostOf(issuer ?? registrationEndpoint)) || "authorization-server"}`,
          issuer,
          registrationEndpoint,
          authorizationUrl,
          tokenUrl,
          resource,
          scopes,
          ...(Array.isArray(probe.tokenEndpointAuthMethodsSupported)
            ? {
                tokenEndpointAuthMethodsSupported:
                  probe.tokenEndpointAuthMethodsSupported,
              }
            : {}),
          clientName,
          redirectUri,
          originIntegration: integration,
        },
      );
      // Executor's OAuthRegisterDynamicError: the server said no, often
      // to an address that is not loopback (RFC 8252).
      if (answer.kind === "answer" && answer.status === 400) {
        refusals.push(providerRefusalOf(answer.body));
        return null;
      }
      const registered = record(answerOf(answer, 200));
      if (typeof registered.client !== "string")
        throw new ConnectBlocked("connect-failed", {
          tag: "RegistrationAnswerInvalid",
        });
      return registered.client;
    };
    /** Executor's client for its callback on localhost: from its client ID
     * metadata document where the server reads one, else registered. */
    const localClient = async (): Promise<string> => {
      if (probe.clientIdMetadataDocumentSupported === true) {
        // A public client: the metadata document is its identity.
        const slug = `cimd-${slugify(hostOf(authorizationUrl)) || "authorization-server"}`;
        answerOf(
          await executorCall(executor, "POST", "/oauth/clients", {
            owner: "org",
            slug,
            authorizationUrl,
            tokenUrl,
            resource,
            grant: "authorization_code",
            clientId: executorClientMetadata,
            clientSecret: "",
          }),
          200,
        );
        return slug;
      }
      if (registration === null) throw new ConnectBlocked("path-unavailable");
      const registered = await register(registration, executorCallback);
      if (registered === null)
        throw new ConnectBlocked("registration-refused", {
          status: 400,
          tag: "OAuthRegisterDynamicError",
          provider: refusalOfAll(refusals),
        });
      return registered;
    };
    const callback = desktop
      ? desktopCallback(desktop)
      : (host().oauthCallback ?? null);
    // A desktop sign-in registers only the listener the app already owns.
    if (
      desktop &&
      (!callback ||
        !registration ||
        ![authorizationUrl, tokenUrl, registration, resource].every(
          desktopMcpAddress,
        ))
    )
      throw new ConnectBlocked("path-unavailable");
    const own =
      callback !== null && registration !== null
        ? await register(registration, callback)
        : null;
    // Applications require the hosted return. Desktop requires its own
    // listener. Neither can fall back to another browser.
    if ((application || desktop) && own === null)
      throw new ConnectBlocked("registration-refused", {
        provider: refusalOfAll(refusals),
      });
    const client = own ?? (await localClient());
    const readClient = () =>
      desktopMcpClient(
        executor,
        integration,
        endpoint,
        client,
        authorizationUrl,
        tokenUrl,
        resource,
      );
    const clientId = desktop ? await readClient() : null;
    if (desktop && (!clientId || desktop.signal.aborted))
      throw new ConnectBlocked("connect-failed");
    const verifyClient = async () =>
      !!clientId && (await readClient()) === clientId;
    const started = record(
      answerOf(
        await executorCall(executor, "POST", "/oauth/start", {
          client,
          clientOwner: "org",
          owner: application ?? "org",
          name: again ?? connectionName(name),
          integration,
          template,
          // A new account gets a free name; signing in again keeps its own.
          ...(again === undefined ? { newConnection: true } : {}),
          ...(name === null ? {} : { identityLabel: name }),
          // The address the client was registered with; Executor's own
          // callback otherwise.
          ...(own === null ? {} : { redirectUri: callback }),
        }),
        200,
      ),
    );
    const url = started.authorizationUrl;
    const state = started.state;
    if (
      started.status !== "redirect" ||
      typeof url !== "string" ||
      typeof state !== "string" ||
      !/^https:\/\//.test(url) ||
      (desktop &&
        (!callback ||
          !clientId ||
          !desktopAuthorization(
            url,
            state,
            callback,
            authorizationUrl,
            clientId,
            resource,
          ) ||
          !(await verifyClient().catch(() => false)) ||
          desktop.signal.aborted))
    ) {
      if (desktop && typeof state === "string")
        await executorCall(executor, "POST", "/oauth/cancel", { state });
      throw new ConnectBlocked("connect-failed", {
        tag: "OAuthStartAnswerInvalid",
      });
    }
    return {
      url,
      oauth: {
        state,
        target: desktop
          ? { attempt: desktop, executor, verifyClient }
          : own !== null
            ? "launchpad"
            : "executor",
      },
    };
  }

  /** Whether Lazurio App can carry this server's sign-in: its authorization
   * server registers a client for the app's own port, over plain HTTPS
   * addresses (`startOAuth` checks each again). Anything else, a server that
   * does not answer in time included, signs in the way it did before. */
  async function returnsToApp(
    executor: ExecutorEndpoint,
    endpoint: string,
  ): Promise<boolean> {
    if (!desktopMcpAddress(endpoint) || isOrganizationApplicationMcp(endpoint))
      return false;
    const answer = await executorCall(
      executor,
      "POST",
      "/oauth/probe",
      { url: endpoint },
      appProbeMs,
    );
    if (answer.kind !== "answer" || answer.status !== 200) return false;
    const probe = record(answer.body);
    return [
      probe.authorizationUrl,
      probe.tokenUrl,
      probe.registrationEndpoint,
      probe.resource ?? endpoint,
    ].every((value) => typeof value === "string" && desktopMcpAddress(value));
  }

  /** Waits for Executor's OAuth outcome in the background, one long poll
   * after another, until it is known or the session ends. */
  function awaitOAuth(
    executor: ExecutorEndpoint,
    session: Session,
    state: string,
  ) {
    const target = session.oauth?.target;
    if (typeof target === "object") {
      const desktop = target.attempt;
      const abort = () => {
        if (session.outcome.kind !== "pending" || session.delivering) return;
        session.outcome = { kind: "ended", reason: "cancelled" };
        void cancelFlow(session);
      };
      if (desktop.signal.aborted) return abort();
      desktop.signal.addEventListener("abort", abort, { once: true });
      session.detachAbort = () =>
        desktop.signal.removeEventListener("abort", abort);
    }
    void (async () => {
      while (session.outcome.kind === "pending" && now() < session.expires) {
        const result = await executorCall(
          executor,
          "GET",
          `/oauth/await/${encodeURIComponent(state)}`,
          undefined,
          oauthAwaitMs,
        );
        if (session.outcome.kind !== "pending") return;
        if (
          result.kind === "answer" &&
          result.status === 200 &&
          result.body !== null
        ) {
          const answer = record(result.body);
          const ok = answer.ok === true;
          // Only the company app's own-browser sign-in can be retried in the
          // Environment browser; one that already ran there is not (#596).
          const mfa = !ok && session.company === true && mfaRequired(answer);
          session.outcome = ok
            ? { kind: "connected", app: session.app }
            : mfa
              ? {
                  kind: "ended",
                  reason: "mfa-required",
                  retry:
                    session.oauth?.target === "launchpad" &&
                    host().environmentBrowser !== null
                      ? "environment-browser"
                      : null,
                }
              : refused(session);
          journal({
            event: "connect",
            app: session.app,
            outcome: ok ? "connected" : "failed",
            ...(mfa ? { reason: "mfa-required" } : {}),
          });
          ended(session);
          return;
        }
        if (result.kind === "unavailable") {
          await new Promise((resolve) => setTimeout(resolve, 2_000));
        }
        if (result.kind === "failed" && result.reason !== "timeout")
          await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
      if (session.outcome.kind === "pending") {
        session.outcome = { kind: "ended", reason: "expired" };
        ended(session);
      }
    })();
  }

  const refused = (session: Session): ConnectProgress => ({
    kind: "ended",
    reason: "failed",
    ...(session.denied === true ? { denied: true } : {}),
  });

  async function cancelFlow(session: Session) {
    const target = session.oauth?.target;
    const executor =
      typeof target === "object" ? target.executor : host().executor;
    if (session.oauth && executor)
      await executorCall(executor, "POST", "/oauth/cancel", {
        state: session.oauth.state,
      }).catch(() => undefined);
  }

  /** A company app's sign-in in the Environment browser ended (connected or
   * not): Microsoft's sign-in session left there goes, since agents use
   * that browser too, and Outlook on the web could send mail with it. */
  function ended(session: Session) {
    if (session.oauth) applicationWrites.changed();
    session.detachAbort?.();
    if (
      typeof session.oauth?.target === "object" &&
      !session.delivering &&
      session.outcome.kind === "ended" &&
      session.outcome.reason === "expired"
    )
      void cancelFlow(session);
    if (session.company !== true || session.oauth?.target !== "executor")
      return;
    const forget = host().forgetMicrosoftSignIn;
    if (forget === undefined) return;
    void forget()
      .catch(() => false)
      .then((cleared) =>
        journal({
          event: "company-app-browser-session",
          app: session.app,
          outcome: cleared ? "cleared" : "not-cleared",
          ...(cleared
            ? {}
            : { level: "error", error: "microsoft-sign-in-cleanup-failed" }),
        }),
      );
  }

  /** Connects an account of the Organization's Microsoft 365 company app
   * (decision F42 addendum (c) of 2026-10-14): its one integration and
   * client applied as the Organization set them up, then one sign-in with
   * the manual public client, which grants every enabled app's scopes at
   * once. Another account is another connection beside it; "Přihlásit
   * znovu" signs an account in again under its name. Microsoft returns the
   * person's own browser to the Launchpad only where the Organization
   * registered this Launchpad's callback; elsewhere the sign-in runs in the
   * Environment browser, returning to Executor's callback on localhost. */
  async function connectCompany(
    app: CatalogApp,
    name: string | null,
    again: string | undefined,
    inEnvironment: boolean,
    desktop?: DesktopAttempt,
  ): Promise<ConnectStart> {
    const executor = host().executor;
    if (executor === null)
      return { kind: "blocked", reason: "executor-unavailable" };
    if (inEnvironment && host().environmentBrowser === null)
      return { kind: "blocked", reason: "browser-unavailable" };
    const here = (await host().microsoft365?.()) ?? null;
    if (here === null || here.parts.length === 0)
      return { kind: "blocked", reason: "path-unavailable" };
    const registered = async () =>
      (await host().microsoft365LoopbackRegistered?.(
        here.setting.tenant_id,
        here.setting.client_id,
        "http://localhost/api/oauth/callback",
      )) === true;
    const reserved = desktop ? desktopCallback(desktop) : null;
    if (desktop && (!reserved || !(await registered())))
      return { kind: "blocked", reason: "registration-refused" };
    const verifyClient = async () => {
      const live = await host().microsoft365?.();
      return (
        !!live &&
        sameJson(live.setting, here.setting) &&
        (await registered()) &&
        (await microsoft365ClientMatches(executor, here.setting))
      );
    };
    const applied = await applyMicrosoft365(executor, here.setting);
    if (applied.outcome === "failed")
      return {
        kind: "blocked",
        reason:
          applied.detail === "executor-unavailable" ||
          applied.detail === "integration-conflict"
            ? applied.detail
            : "connect-failed",
      };
    let againName: string | undefined;
    if (again !== undefined) {
      const [owner, integration, connection] = again.split("/");
      if (
        owner !== "org" ||
        integration !== microsoft365Slug ||
        connection === undefined
      )
        return { kind: "blocked", reason: "account-unknown" };
      againName = connection;
    }
    // Asked for again in the Environment browser (#596), the sign-in
    // returns to Executor there even where the Launchpad's callback is
    // registered.
    const callback = host().oauthCallback ?? null;
    const redirectUri =
      reserved ??
      (!inEnvironment && microsoft365Registered(here.setting, callback)
        ? callback
        : null);
    const started = record(
      answerOf(
        await executorCall(executor, "POST", "/oauth/start", {
          client: microsoft365Client,
          clientOwner: "org",
          owner: "org",
          name: againName ?? connectionName(name),
          integration: microsoft365Slug,
          template: microsoft365Template,
          // Another account gets a free name; signing in again keeps its
          // own. No label of ours: Executor names the account by the ID
          // token (its email, else its user name).
          ...(againName === undefined ? { newConnection: true } : {}),
          ...(redirectUri === null ? {} : { redirectUri }),
        }),
        200,
      ),
    );
    const url = started.authorizationUrl;
    const state = started.state;
    if (
      started.status !== "redirect" ||
      typeof url !== "string" ||
      typeof state !== "string" ||
      !url.startsWith("https://") ||
      (desktop &&
        (!reserved ||
          !desktopAuthorization(
            url,
            state,
            reserved,
            microsoft365Endpoints(here.setting.tenant_id).authorizationUrl,
            here.setting.client_id,
          ) ||
          !(await verifyClient().catch(() => false)) ||
          desktop.signal.aborted))
    ) {
      if (desktop && typeof state === "string")
        await executorCall(executor, "POST", "/oauth/cancel", { state });
      throw new ConnectBlocked("connect-failed");
    }
    const session = open(app.id, {
      oauth: {
        state,
        target: desktop
          ? {
              attempt: desktop,
              executor,
              verifyClient,
            }
          : redirectUri !== null
            ? "launchpad"
            : "executor",
      },
      company: true,
    });
    awaitOAuth(executor, session, state);
    return authorize(session, url);
  }

  /** Where the person signs in: their own browser where the authorization
   * server returns to the Launchpad or to Executor on their own computer;
   * the Environment browser where it returns to Executor on a Remote
   * Environment. */
  async function authorize(
    session: Session,
    url: string,
  ): Promise<ConnectStart> {
    if (session.outcome.kind !== "pending")
      return { kind: "blocked", reason: "connect-failed" };
    const browser = host().environmentBrowser;
    if (session.oauth?.target !== "executor" || browser === null)
      return { kind: "authorize", session: session.id, url };
    const opened = await browser(url).catch(() => null);
    if (opened === null) {
      session.outcome = { kind: "ended", reason: "failed" };
      return { kind: "blocked", reason: "browser-unavailable" };
    }
    return { kind: "authorize", session: session.id, view: opened.view };
  }

  async function connectDirect(
    app: CatalogApp,
    name: string | null,
    again: string | undefined,
    inEnvironment: boolean,
    desktop?: DesktopAttempt,
  ): Promise<ConnectStart> {
    if (app.id === microsoft365CardId)
      return connectCompany(app, name, again, inEnvironment, desktop);
    const executor = host().executor;
    if (executor === null)
      return { kind: "blocked", reason: "executor-unavailable" };
    const { slug, oauth } = await ensureIntegration(
      executor,
      app,
      desktop,
      again,
    );
    // Signing an account in again: only one of this app's integration.
    let againName: string | undefined;
    if (again !== undefined) {
      const [owner, integration, connection] = again.split("/");
      if (owner !== "org" || integration !== slug || connection === undefined)
        return { kind: "blocked", reason: "account-unknown" };
      againName = connection;
    }
    if (!oauth) {
      // Without sign-in "again" is a retry of that account itself.
      if (againName !== undefined)
        return retryDirect(executor, app, slug, againName);
      const created = await executorCall(executor, "POST", "/connections", {
        owner: "org",
        name: connectionName(name),
        integration: slug,
        template: "none",
        values: {},
      });
      if (created.kind === "answer" && created.status === 409)
        // The default account is there already: retried, never taken for
        // working as it is; a named one is another account's name.
        return name === null
          ? retryDirect(executor, app, slug, connectionName(null))
          : { kind: "blocked", reason: "name-taken" };
      answerOf(created, 200);
      const state = await connectionState(executor, slug, connectionName(name));
      const working = state === "connected";
      journal({
        event: "connect",
        app: app.id,
        outcome: working ? "connected" : "failed",
      });
      return working
        ? { kind: "connected", app: app.id }
        : { kind: "blocked", reason: "still-failing" };
    }
    const endpoint = app.direct?.endpoint as string;
    const started = await startOAuth(
      executor,
      slug,
      endpoint,
      name,
      againName,
      desktop,
    );
    const session = open(app.id, { oauth: started.oauth });
    awaitOAuth(executor, session, started.oauth.state);
    return authorize(session, started.url);
  }

  /** One account of an integration as Executor reads it now; null where it
   * is gone or cannot be read. */
  async function connectionState(
    executor: ExecutorEndpoint,
    slug: string,
    name: string,
  ): Promise<AccountState | null> {
    const answer = await executorCall(
      executor,
      "GET",
      `/connections/org/${encodeURIComponent(slug)}/${encodeURIComponent(name)}`,
    );
    if (answer.kind !== "answer" || answer.status !== 200) return null;
    try {
      return healthState(record(answer.body).lastHealth);
    } catch {
      return null;
    }
  }

  /** Signs an account without sign-in in again, for real: Executor re-syncs
   * its tools and checks its health, and only an account it then reads as
   * working answers connected; anything else is said, never a success. */
  async function retryDirect(
    executor: ExecutorEndpoint,
    app: CatalogApp,
    slug: string,
    name: string,
  ): Promise<ConnectStart> {
    const at = `/connections/org/${encodeURIComponent(slug)}/${encodeURIComponent(name)}`;
    // Both dial the server: bounded so that the probe before them and both
    // stay within the connect route's time.
    const refreshed = await executorCall(
      executor,
      "POST",
      `${at}/refresh`,
      undefined,
      45_000,
    );
    if (refreshed.kind === "unavailable")
      return { kind: "blocked", reason: "executor-unavailable" };
    if (refreshed.kind === "answer" && refreshed.status === 404)
      return { kind: "blocked", reason: "account-unknown" };
    // A fresh verdict for the card; the read below decides.
    await executorCall(executor, "POST", `${at}/health`, undefined, 45_000);
    const state = await connectionState(executor, slug, name);
    const working =
      refreshed.kind === "answer" &&
      refreshed.status === 200 &&
      state === "connected";
    journal({
      event: "connect",
      app: app.id,
      outcome: working ? "connected" : "failed",
    });
    return working
      ? { kind: "connected", app: app.id }
      : { kind: "blocked", reason: "still-failing" };
  }

  /** A custom server of Executor: its edit form, its config and the
   * template its account binds. Never a catalog app's integration, which
   * its card owns (decision F42). */
  async function customServerOf(
    executor: ExecutorEndpoint,
    id: string,
  ): Promise<
    | Readonly<{
        settings: CustomServerSettings;
        config: Record<string, unknown>;
        template: string | null;
      }>
    | Readonly<{ reason: CustomRefusal }>
  > {
    const slug = encodeURIComponent(id);
    const integration = await executorCall(
      executor,
      "GET",
      `/integrations/${slug}`,
    );
    if (integration.kind === "unavailable")
      return { reason: "executor-unavailable" };
    if (integration.kind === "answer" && integration.status === 404)
      return { reason: "account-unknown" };
    if (integration.kind !== "answer" || integration.status !== 200)
      return { reason: "connect-failed" };
    const described = record(integration.body);
    if (described.kind !== "mcp" || typeof described.name !== "string")
      return { reason: "account-unknown" };
    const server = await executorCall(executor, "GET", `/mcp/servers/${slug}`);
    if (server.kind === "unavailable")
      return { reason: "executor-unavailable" };
    if (server.kind !== "answer" || server.status !== 200)
      return { reason: "connect-failed" };
    if (server.body === null) return { reason: "account-unknown" };
    const config = record(record(server.body).config);
    if (
      config.transport === "remote" &&
      typeof config.endpoint === "string" &&
      catalogAppOf(catalog(), {
        kind: "remote",
        target: shownEndpoint(config.endpoint),
      }) !== undefined
    )
      return { reason: "account-unknown" };
    const account = await executorCall(
      executor,
      "GET",
      `/connections/org/${slug}/default`,
    );
    if (account.kind === "unavailable")
      return { reason: "executor-unavailable" };
    const template =
      account.kind === "answer" &&
      account.status === 200 &&
      typeof record(account.body).template === "string"
        ? (record(account.body).template as string)
        : null;
    const settings = settingsOf(
      id,
      described.name.trim() || id,
      config,
      template,
    );
    return settings === null
      ? { reason: "connect-failed" }
      : { settings, config, template };
  }

  // One Composio sign-in of a toolkit starts at a time: its check of the
  // names, its snapshot of the pending accounts, its link and its session, in
  // that order. So the sessions' order is the order of the links, by which
  // the reading weighs a pending account (`pendingOfSignIns`, decision F42,
  // addendum of 2026-10-12), also where two start at once.
  const composioStarts = new Map<string, Promise<void>>();
  async function oneAtATime<T>(
    toolkit: string,
    start: () => Promise<T>,
  ): Promise<T> {
    const mine = (composioStarts.get(toolkit) ?? Promise.resolve()).then(start);
    const done = mine.then(
      () => undefined,
      () => undefined,
    );
    composioStarts.set(toolkit, done);
    try {
      return await mine;
    } finally {
      if (composioStarts.get(toolkit) === done) composioStarts.delete(toolkit);
    }
  }

  /** Whether Composio may write here, asked live before every link and
   * removal: the page's reading may be a minute old, and the CLI's choice
   * may have changed since (Pablo's review of #372). In the organization of
   * this Environment's Organization's name, made current where another one
   * is; in the person's current one where the account has none of that name
   * or more than one (the Operator's decision of 2026-10-13: a notice,
   * nothing breaks); never elsewhere while it exists, and never where the
   * Organization's name cannot be read. On a person's own Environment in the
   * account's default organization, made current likewise, and in the
   * person's current one where the CLI does not date the organizations
   * (addendum of 2026-10-26). Where the person chooses, always. */
  async function inOwnOrganization(
    composio: NonNullable<Awaited<ReturnType<ConnectHost["composio"]>>>,
  ): Promise<boolean> {
    const rule = (await host().composioOrganization?.()) ?? {
      kind: "chosen",
    };
    if (rule.kind === "chosen") return true;
    if (rule.kind === "unverified") return false;
    const converged = await convergeComposioOrganization(
      composio.env,
      composio.command,
      rule,
      (entry) => host().journal?.(entry),
    );
    return converged !== null && converged.verdict.kind !== "elsewhere";
  }

  async function connectComposio(
    app: ComposioApp,
    name: string | null,
  ): Promise<ConnectStart> {
    const composio = await host().composio();
    const toolkit = app.composio;
    if (composio === null || toolkit === undefined)
      return { kind: "blocked", reason: "composio-signed-out" };
    return oneAtATime(toolkit, () =>
      startComposio(app, name, composio, toolkit),
    );
  }

  async function startComposio(
    app: ComposioApp,
    name: string | null,
    composio: NonNullable<Awaited<ReturnType<ConnectHost["composio"]>>>,
    toolkit: string,
  ): Promise<ConnectStart> {
    // Its accounts and its link are an organization's: this Environment's.
    if (!(await inOwnOrganization(composio)))
      return { kind: "blocked", reason: "composio-organization" };
    // The CLI asks for a name only after it created a link: the Launchpad
    // asks first (a second account needs one, and a name in use is refused).
    const own = await activeComposioAccounts(
      composio.env,
      composio.command,
      toolkit,
    );
    if (own === null) {
      const accounts = await readComposioAccounts(
        composio.env,
        composio.command,
      );
      return {
        kind: "blocked",
        reason:
          accounts.state === "signed-out"
            ? "composio-signed-out"
            : "connect-failed",
      };
    }
    if (own.length > 0 && name === null)
      return { kind: "blocked", reason: "name-required" };
    if (
      name !== null &&
      own.some((account) => account.alias?.toLowerCase() === name.toLowerCase())
    )
      return { kind: "blocked", reason: "name-taken" };
    // The toolkit's pending accounts before the link are sign-ins left
    // unfinished earlier: while this one waits, the reading lists only a
    // pending account that is none of them (decision F42, addendum of
    // 2026-10-12); unknown, it lists none.
    const earlier = await readComposioAccounts(composio.env, composio.command);
    const stale =
      earlier.state === "ok" &&
      earlier.accounts.every(
        (account) =>
          account.toolkit !== toolkit ||
          account.state !== "pending" ||
          account.wordId !== null,
      )
        ? earlier.accounts.flatMap((account) =>
            account.toolkit === toolkit &&
            account.state === "pending" &&
            account.wordId !== null
              ? [account.wordId]
              : [],
          )
        : null;
    const link = await linkComposio(
      composio.env,
      composio.command,
      toolkit,
      name,
    );
    if (link.kind === "refused")
      return {
        kind: "blocked",
        reason:
          link.reason === "signed-out"
            ? "composio-signed-out"
            : link.reason === "link-failed"
              ? "connect-failed"
              : link.reason,
      };
    const session = open(app.id, {
      composio: { toolkit, account: link.account, before: own.length, stale },
    });
    journal({ event: "link", app: app.id, outcome: "pending" });
    // A Composio link opens in the person's own browser: it is Composio's page.
    return { kind: "authorize", session: session.id, url: link.url };
  }

  /** How a session goes now: a Composio sign-in still waiting is checked
   * against its toolkit's active accounts. `read` is false where that check
   * could not be made (Composio not there, or its accounts unreadable): the
   * session may have connected without the Launchpad knowing (Pablo's second
   * review of #1562). */
  async function progress(
    id: string,
  ): Promise<Readonly<{ outcome: ConnectProgress; read: boolean }> | null> {
    const session = sessions.get(id);
    if (session === undefined) return null;
    if (session.outcome.kind === "pending" && now() >= session.expires) {
      session.outcome = { kind: "ended", reason: "expired" };
      if (typeof session.oauth?.target === "object") ended(session);
    }
    if (session.outcome.kind !== "pending" || session.composio === undefined)
      return { outcome: session.outcome, read: true };
    const composio = await host().composio();
    if (composio === null) return { outcome: session.outcome, read: false };
    const { toolkit, account, before } = session.composio;
    const active = await activeComposioAccounts(
      composio.env,
      composio.command,
      toolkit,
    );
    if (active === null) return { outcome: session.outcome, read: false };
    if (
      session.outcome.kind === "pending" &&
      (account === null
        ? active.length > before
        : active.some((item) => item.id === account))
    ) {
      session.outcome = { kind: "connected", app: session.app };
      journal({ event: "link", app: session.app, outcome: "connected" });
    }
    return { outcome: session.outcome, read: true };
  }

  const api = {
    applicationWrites,
    applicationPending(
      app: { id: string; url: string },
      slugs: readonly string[],
    ) {
      sweep();
      const session = [...sessions.values()].find(
        (session) =>
          (session.application?.url === app.url ||
            slugs.includes(session.app)) &&
          session.outcome.kind === "pending" &&
          session.expires > now(),
      );
      // After a reload, only the initiating viewer may resume this handle.
      if (!session) return null;
      return session.application?.id === app.id ? { session: session.id } : {};
    },

    /** Reuse a matching custom server, including one whose previous sign-in
     * was cancelled. A stable slug makes an interrupted registration
     * discoverable again without deleting any shared configuration. */
    async connectApplication(
      app: { id: string; name: string; url: string },
      existing?: string,
      again?: string,
    ): Promise<ConnectStart> {
      const executor = host().executor;
      if (!executor) return { kind: "blocked", reason: "executor-unavailable" };
      const endpoint = app.url + "/mcp";
      try {
        const slug =
          existing ??
          "app_" +
            createHash("sha256").update(endpoint).digest("hex").slice(0, 20);
        if (existing === undefined) {
          const added = record(
            answerOf(
              await executorCall(executor, "POST", "/mcp/servers", {
                transport: "remote",
                name: app.name,
                endpoint,
                slug,
                remoteTransport: "auto",
                auth: { kind: "oauth2" },
              }),
              200,
            ),
          );
          if (added.slug !== slug)
            return { kind: "blocked", reason: "integration-conflict" };
        }
        if (!(await exactServer(executor, slug, endpoint)))
          return { kind: "blocked", reason: "integration-conflict" };
        const { url, oauth } = await startOAuth(
          executor,
          slug,
          endpoint,
          null,
          again?.split("/")[2],
          again?.startsWith("user/") ? "user" : "org",
        );
        const session = open(slug, {
          oauth,
          application: { id: app.id, url: app.url, name: app.name },
        });
        awaitOAuth(executor, session, oauth.state);
        journal({
          event: "application-connect",
          app: slug,
          outcome: "pending",
        });
        return authorize(session, url);
      } catch (error) {
        const provider = providerOf(error);
        return {
          kind: "blocked",
          reason:
            error instanceof ConnectBlocked ? error.reason : "connect-failed",
          ...(provider ? { provider } : {}),
        };
      }
    },
    /** Internal entry for an already admitted desktop attempt. No page route
     * supplies this object or receives the authorization URL. */
    async startDesktopMicrosoft365(
      attempt: DesktopAttempt,
      again?: string,
    ): Promise<ConnectStart> {
      if (!claimDesktop(attempt))
        return { kind: "blocked", reason: "path-unavailable" };
      if (
        again !== undefined &&
        !/^org\/m365\/[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(again)
      )
        return { kind: "blocked", reason: "account-unknown" };
      try {
        return await connectCompany(
          microsoft365Card,
          null,
          again,
          false,
          attempt,
        );
      } catch {
        return { kind: "blocked", reason: "connect-failed" };
      }
    },
    /** Only direct catalog MCP. A desktop attempt cannot select a browser
     * fallback, a toolkit, or an Organization Application. */
    async startDesktopCatalog(
      attempt: DesktopAttempt,
      appId: string,
      name: string | null,
      again?: string,
    ): Promise<ConnectStart> {
      const app = catalog().apps.find((item) => item.id === appId);
      if (
        !claimDesktop(attempt) ||
        app?.direct?.kind !== "mcp" ||
        !app.direct.endpoint ||
        !desktopMcpAddress(app.direct.endpoint) ||
        isOrganizationApplicationMcp(app.direct.endpoint)
      )
        return { kind: "blocked", reason: "path-unavailable" };
      if (accountName(name) === "invalid" || accountName(name) !== name)
        return { kind: "blocked", reason: "name-invalid" };
      if (
        again !== undefined &&
        !/^org\/[A-Za-z0-9._-]{1,256}\/[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(
          again,
        )
      )
        return { kind: "blocked", reason: "account-unknown" };
      try {
        return await connectDirect(app, name, again, false, attempt);
      } catch (error) {
        return {
          kind: "blocked",
          reason:
            error instanceof ConnectBlocked ? error.reason : "connect-failed",
        };
      }
    },
    /** How Lazurio App starts a catalog app's direct sign-in, or null where
     * it cannot carry it and the app connects as in any browser. */
    async appCatalog(
      appId: string,
      name: string | null,
      again?: string,
    ): Promise<((attempt: DesktopAttempt) => Promise<ConnectStart>) | null> {
      const executor = host().executor;
      if (executor === null) return null;
      if (appId === microsoft365CardId) {
        const here = (await host().microsoft365?.()) ?? null;
        const registered =
          here !== null &&
          here.parts.length > 0 &&
          (await host().microsoft365LoopbackRegistered?.(
            here.setting.tenant_id,
            here.setting.client_id,
            "http://localhost/api/oauth/callback",
          )) === true;
        return registered
          ? (attempt) => this.startDesktopMicrosoft365(attempt, again)
          : null;
      }
      const direct = catalog().apps.find((item) => item.id === appId)?.direct;
      return direct?.kind === "mcp" &&
        direct.endpoint !== undefined &&
        (await returnsToApp(executor, direct.endpoint))
        ? (attempt) => this.startDesktopCatalog(attempt, appId, name, again)
        : null;
    },
    /** The same for signing a custom server's account in again. */
    async appServer(
      id: string,
    ): Promise<((attempt: DesktopAttempt) => Promise<ConnectStart>) | null> {
      const executor = host().executor;
      if (executor === null || applicationServerId(id)) return null;
      const found = await customServerOf(executor, id);
      return !("reason" in found) &&
        found.config.transport === "remote" &&
        typeof found.config.endpoint === "string" &&
        remoteAuthOf(found.config, found.template).kind === "oauth2" &&
        (await returnsToApp(executor, found.config.endpoint))
        ? (attempt) => this.reconnectCustom(id, attempt)
        : null;
    },
    /** Starts connecting `appId` the way `path` says (the page's card). */
    async start(
      appId: string,
      path: "direct" | "composio",
      name: string | null,
      /** Signs this account in again (an expired or failed one). */
      again?: string,
      /** The company app's sign-in runs in the Environment browser, asked
       * for after Microsoft wanted MFA there (#596). */
      inEnvironment = false,
    ): Promise<ConnectStart> {
      // The company app's card is no catalog entry: it stands for Outlook,
      // OneDrive and SharePoint where the Organization set it up.
      const app =
        appId === microsoft365CardId
          ? microsoft365Card
          : catalog().apps.find((item) => item.id === appId);
      // A toolkit the catalog does not know is listed from Composio's
      // accounts under its slug (decision F42, addendum of 2026-10-14), and
      // another account of it links that toolkit, as `composioToolkitOf`
      // names it for every other step (#534).
      const viaComposio: ComposioApp | undefined =
        app ??
        (path === "composio"
          ? { id: appId, composio: composioToolkitOf(catalog(), appId) }
          : undefined);
      if (viaComposio === undefined) {
        journal({
          event: "connect",
          app: appId,
          outcome: "blocked",
          reason: "app-unknown",
        });
        return { kind: "blocked", reason: "app-unknown" };
      }
      try {
        return path === "direct" && app !== undefined
          ? await connectDirect(app, name, again, inEnvironment)
          : await connectComposio(viaComposio, name);
      } catch (error) {
        const reason =
          error instanceof ConnectBlocked ? error.reason : "connect-failed";
        const provider = providerOf(error);
        const detail = error instanceof ConnectBlocked ? error.detail : {};
        journal({
          event: "connect",
          app: appId,
          outcome: "blocked",
          reason,
          // What failed, where it is known (#1092): Executor's answer and
          // the provider's.
          ...(detail.status === undefined
            ? {}
            : { status: String(detail.status) }),
          ...(typeof detail.tag === "string" ? { error: detail.tag } : {}),
          ...providerFields(provider),
        });
        return provider === null
          ? { kind: "blocked", reason }
          : { kind: "blocked", reason, provider };
      }
    },

    /** The Composio sign-ins started here, by toolkit, in the order they
     * started (the sessions' own order), ended and cancelled ones too while
     * the sessions keep them: the reading weighs a pending account by them
     * (`pendingOfSignIns`, decision F42, addendum of 2026-10-12). A session
     * is kept a minute beyond its expiry, and every one lasts as long, so a
     * later sign-in outlives every earlier one. */
    signIns(): ReadonlyMap<string, readonly ComposioSignIn[]> {
      const byToolkit = new Map<string, ComposioSignIn[]>();
      for (const session of sessions.values()) {
        if (session.composio === undefined) continue;
        const { toolkit, stale } = session.composio;
        byToolkit.set(toolkit, [
          ...(byToolkit.get(toolkit) ?? []),
          Object.freeze({
            earlier: stale,
            waiting:
              session.outcome.kind === "pending" && now() < session.expires,
          }),
        ]);
      }
      return byToolkit;
    },

    /** How a session goes. */
    async poll(id: string): Promise<ConnectProgress | null> {
      return (await progress(id))?.outcome ?? null;
    },

    /** Ends a session that still waits; an OAuth flow is cancelled in
     * Executor too. `cancelled` only where this call ended it; a session
     * that had already ended answers how (#1424: a sign-in that connected
     * just before is never told it did not finish), and an unknown one
     * null. A Composio sign-in is checked first, as a poll does, so an
     * account that turned active by now counts as connected; where that
     * check cannot be made, nothing is cancelled and the answer is
     * `unverified` (Pablo's second review of #1562). */
    async cancel(
      id: string,
    ): Promise<ConnectProgress | "cancelled" | "unverified" | null> {
      const session = sessions.get(id);
      if (session === undefined) return null;
      if (
        session.outcome.kind === "pending" &&
        session.composio !== undefined
      ) {
        const checked = await progress(id);
        if (
          checked !== null &&
          !checked.read &&
          session.outcome.kind === "pending"
        )
          return "unverified";
      }
      // After the code was sent, Executor may already have connected.
      // Let the caller keep polling for the real result.
      if (session.outcome.kind !== "pending" || session.delivering)
        return session.outcome;
      session.outcome = { kind: "ended", reason: "cancelled" };
      ended(session);
      await cancelFlow(session);
      return "cancelled";
    },

    /** The hosted GET can match only hosted sessions. A desktop return
     * also needs the same host-owned attempt and session. Reserve delivery
     * before the first await so concurrent returns cannot both proceed. */
    async returned(
      parameters: Readonly<
        Partial<Record<(typeof oauthReturnParameters)[number], string>>
      >,
      stillOffered?: (id: string) => Promise<boolean>,
      desktop?: Readonly<{
        session: string;
        attempt: DesktopAttempt;
        request: Pick<Request, "method" | "headers" | "url">;
      }>,
    ): Promise<Readonly<{
      app: string;
      application?: string;
      step?: true;
      progress: ConnectProgress;
    }> | null> {
      const session = desktop
        ? sessions.get(desktop.session)
        : [...sessions.values()].find(
            (item) =>
              item.oauth?.target === "launchpad" &&
              item.oauth.state === parameters.state,
          );
      if (!session) return null;
      const target = session.oauth?.target;
      if (desktop) {
        if (
          typeof target !== "object" ||
          target.attempt !== desktop.attempt ||
          session.oauth?.state !== parameters.state ||
          !desktopAnswer(parameters) ||
          session.returned ||
          session.outcome.kind !== "pending"
        )
          return null;
        if (now() >= session.expires) {
          session.outcome = { kind: "ended", reason: "expired" };
          ended(session);
          return null;
        }
        parameters = { ...parameters };
      }
      if (session.outcome.kind === "pending" && now() >= session.expires)
        session.outcome = { kind: "ended", reason: "expired" };
      // A second return of the same sign-in (a reload) is never handed on.
      if (session.outcome.kind === "pending" && session.returned !== true) {
        session.returned = true;
        if (parameters.error === "access_denied") session.denied = true;
        if (
          session.application &&
          !(await stillOffered?.(session.application.id).catch(() => false))
        ) {
          await this.cancel(session.id);
          return null;
        }
        if (
          typeof target === "object" &&
          (!desktop ||
            target.attempt.signal.aborted ||
            !(await target.attempt
              .verifyAdmission(desktop.request)
              .catch(() => false)) ||
            !(await target.verifyClient().catch(() => false)))
        ) {
          await this.cancel(session.id);
          return null;
        }
        const executor =
          typeof target === "object" ? target.executor : host().executor;
        // Still waiting when the request goes out: a sign-in cancelled or
        // expired while Executor's listener and token are proven is never
        // handed on (Pablo's review of #368).
        const waiting = () => {
          if (session.outcome.kind !== "pending" || now() >= session.expires)
            return false;
          if (typeof target === "object" && target.attempt.signal.aborted)
            return false;
          if (session.application || desktop) session.delivering = true;
          return true;
        };
        const delivered =
          executor === null
            ? "unavailable"
            : await executorOAuthReturn(
                executor,
                parameters,
                oauthReturnMs,
                waiting,
              );
        if (desktop && delivered === "withheld") {
          await this.cancel(session.id);
          return null;
        }
        if (delivered !== "delivered" && session.outcome.kind === "pending") {
          session.outcome =
            delivered === "withheld"
              ? { kind: "ended", reason: "expired" }
              : refused(session);
          if (desktop) ended(session);
          journal({
            event: "connect",
            app: session.app,
            outcome: delivered === "withheld" ? "expired" : "failed",
          });
        }
      }
      for (
        let waited = 0;
        session.outcome.kind === "pending" && waited < oauthSettleMs;
        waited += 50
      )
        await new Promise((resolve) => setTimeout(resolve, 50));
      return {
        app: session.app,
        progress: session.outcome,
        ...(session.application
          ? { application: session.application.name }
          : {}),
        ...(session.step === true ? { step: true } : {}),
      };
    },

    /** The step page follows this sign-in: its return leads there, under
     * the app this answers. */
    returnToStep(id: string): string | null {
      const session = sessions.get(id);
      if (session === undefined) return null;
      session.step = true;
      return session.app;
    },

    /** Disconnects one account of an app, named as the reading names it. */
    async disconnect(
      appId: string,
      path: "direct" | "composio",
      selector: string,
      expectedEndpoint?: string,
    ): Promise<
      | Readonly<{ kind: "disconnected" }>
      | Readonly<{
          kind: "blocked";
          reason:
            | "account-unknown"
            | "disconnect-unsupported"
            | "executor-unavailable"
            | "disconnect-failed"
            | "composio-organization";
        }>
    > {
      if (path === "direct") {
        const executor = host().executor;
        if (executor === null)
          return { kind: "blocked", reason: "executor-unavailable" };
        const reading = await readExecutor(executor, catalog());
        if (reading.state === "unavailable")
          return { kind: "blocked", reason: "executor-unavailable" };
        if (reading.state !== "ok")
          return { kind: "blocked", reason: "disconnect-failed" };
        const connection = reading.connections.find(
          (item) => item.id === selector,
        );
        const integration = reading.integrations.find(
          (item) => item.slug === connection?.integration,
        );
        const owner =
          integration === undefined
            ? undefined
            : integration.kind === "api"
              ? undefined
              : catalogAppOf(catalog(), integration);
        // An app's account, a custom server's (its slug is its id), or the
        // company app's (its one integration).
        const company =
          appId === microsoft365CardId &&
          integration?.kind === "api" &&
          integration.slug === microsoft365Slug;
        if (
          connection === undefined ||
          (!company && owner?.id !== appId && integration?.slug !== appId)
        )
          return { kind: "blocked", reason: "account-unknown" };
        if (
          expectedEndpoint !== undefined &&
          !(await exactServer(
            executor,
            connection.integration,
            expectedEndpoint,
          ))
        )
          return { kind: "blocked", reason: "account-unknown" };
        const [ownerName, slug, name] = selector.split("/") as [
          string,
          string,
          string,
        ];
        const removed = await executorCall(
          executor,
          "DELETE",
          `/connections/${encodeURIComponent(ownerName)}/${encodeURIComponent(slug)}/${encodeURIComponent(name)}`,
        );
        const ok =
          removed.kind === "answer" &&
          removed.status === 200 &&
          record(removed.body).removed === true;
        journal({
          event: "disconnect",
          app: appId,
          outcome: ok ? "disconnected" : "failed",
        });
        return ok
          ? { kind: "disconnected" }
          : { kind: "blocked", reason: "disconnect-failed" };
      }
      const composio = await host().composio();
      const toolkit = composioToolkitOf(catalog(), appId);
      if (composio === null)
        return { kind: "blocked", reason: "disconnect-failed" };
      // An account is removed in this Environment's organization only.
      if (!(await inOwnOrganization(composio)))
        return { kind: "blocked", reason: "composio-organization" };
      // The account as the reading names it: by Composio's id where the
      // list prints one (Lazurio's build), else by its word id.
      const before = await readComposioAccounts(composio.env, composio.command);
      if (
        before.state !== "ok" ||
        !before.accounts.some(
          (account) =>
            account.toolkit === toolkit &&
            composioSelector(account) === selector,
        )
      )
        return { kind: "blocked", reason: "account-unknown" };
      if (
        !(await removeComposioAccount(composio.env, composio.command, selector))
      )
        return { kind: "blocked", reason: "disconnect-unsupported" };
      const after = await readComposioAccounts(composio.env, composio.command);
      const gone =
        after.state === "ok" &&
        !after.accounts.some(
          (account) => composioSelector(account) === selector,
        );
      journal({
        event: "disconnect",
        app: appId,
        outcome: gone ? "disconnected" : "failed",
      });
      return gone
        ? { kind: "disconnected" }
        : { kind: "blocked", reason: "disconnect-failed" };
    },

    /** Adds a custom MCP server to Executor (Vlastní), as the form has it
     * (decision F42, addendum of 2026-10-11). Its keys go only to Executor,
     * as the server's account: a command's environment variables, a remote
     * server's Bearer token and headers. */
    async addCustom(
      server: CustomServerInput,
      desktop?: DesktopAttempt,
      /** Lazurio App carries the sign-in where it can: the server is saved
       * and the sign-in waits for the app. */
      inApp = false,
    ): Promise<
      | ConnectStart
      | ConnectDeferred
      | Readonly<{ kind: "blocked"; reason: "name-taken" }>
    > {
      const executor = host().executor;
      if (executor === null)
        return { kind: "blocked", reason: "executor-unavailable" };
      if (
        desktop &&
        (!claimDesktop(desktop) ||
          server.type !== "http" ||
          customProblems(server, null).length > 0 ||
          keysMethod(server) !== null ||
          !desktopMcpAddress(server.url) ||
          isOrganizationApplicationMcp(server.url) ||
          catalogAppOf(catalog(), {
            kind: "remote",
            target: shownEndpoint(server.url),
          }))
      )
        return { kind: "blocked", reason: "path-unavailable" };
      // The server Executor holds once it is written: a step after it that
      // fails removes it again, so a save that did not go through leaves no
      // half-saved server (Lazurio/LazurioPlatform#1345).
      const desktopEndpoint =
        desktop && server.type === "http" ? server.url.trim() : null;
      let written: string | null = null;
      let step = "write";
      // A write whose answer was lost, or that named no server, may have
      // written one: it is never removed by a guess at its slug.
      let uncertain = false;
      const writtenSlug = (added: ExecutorResult): string => {
        if (added.kind === "failed") {
          uncertain = true;
          throw new ConnectBlocked("connect-failed", {
            tag: added.reason,
            lost: true,
          });
        }
        const slug = record(answerOf(added, 200)).slug;
        if (typeof slug !== "string") {
          uncertain = true;
          throw new ConnectBlocked("connect-failed", {
            tag: "WriteAnswerInvalid",
          });
        }
        return slug;
      };
      try {
        if (server.type === "stdio") {
          const env = envValues(server);
          if (env === null)
            return { kind: "blocked", reason: "connect-failed" };
          // Executor creates the command's account at once: its variables
          // in its secret store, or none.
          const added = await executorCall(
            executor,
            "POST",
            "/mcp/servers",
            {
              transport: "stdio",
              name: server.name.trim(),
              command: server.command.trim(),
              args: [...server.args],
              ...(server.cwd === null ? {} : { cwd: server.cwd }),
              ...(Object.keys(env).length === 0 ? {} : { env }),
            },
            60_000,
          );
          if (added.kind === "answer" && added.status === 409)
            return { kind: "blocked", reason: "name-taken" };
          const slug = writtenSlug(added);
          journal({ event: "custom-add", app: slug, outcome: "connected" });
          return { kind: "connected", app: slug };
        }
        const keys = keysMethod(server);
        const endpoint = server.url.trim();
        const headers = keyHeaders(server) ?? {};
        step = "probe";
        const probe = record(
          answerOf(
            await executorCall(
              executor,
              "POST",
              "/mcp/probe",
              {
                endpoint,
                ...(Object.keys(headers).length === 0 ? {} : { headers }),
              },
              60_000,
            ),
            200,
          ),
        );
        const oauth = keys === null && probe.requiresOAuth === true;
        if (desktop && (!oauth || desktop.signal.aborted))
          return { kind: "blocked", reason: "path-unavailable" };
        step = "write";
        const added = await executorCall(executor, "POST", "/mcp/servers", {
          transport: "remote",
          name: server.name.trim(),
          endpoint,
          remoteTransport: "auto",
          ...(keys !== null
            ? { authenticationTemplate: [keys.input] }
            : { auth: oauth ? { kind: "oauth2" } : { kind: "none" } }),
        });
        if (added.kind === "answer" && added.status === 409)
          return { kind: "blocked", reason: "name-taken" };
        const slug = writtenSlug(added);
        written = slug;
        if (oauth && inApp && (await returnsToApp(executor, endpoint))) {
          journal({ event: "custom-add", app: slug, outcome: "pending" });
          return { kind: "deferred", app: slug };
        }
        if (oauth) {
          step = "sign-in";
          const { url, oauth } = await startOAuth(
            executor,
            slug,
            endpoint,
            null,
            undefined,
            desktop,
          );
          const session = open(slug, { oauth });
          awaitOAuth(executor, session, oauth.state);
          return authorize(session, url);
        }
        step = "connection";
        answerOf(
          await executorCall(executor, "POST", "/connections", {
            owner: "org",
            name: "default",
            integration: slug,
            ...(keys === null
              ? { template: "none", values: {} }
              : { template: keysTemplate, values: keys.values }),
          }),
          200,
        );
        journal({ event: "custom-add", app: slug, outcome: "connected" });
        return { kind: "connected", app: slug };
      } catch (error) {
        const reason =
          error instanceof ConnectBlocked ? error.reason : "connect-failed";
        // What the failed step did is known only from an answer: a lost one
        // (or an exception) may have written the server or created its
        // account, so nothing is removed after it (#1345).
        const lost =
          !(error instanceof ConnectBlocked) || error.detail.lost === true;
        let server = uncertain ? "unknown" : "none";
        if (written !== null && !uncertain) {
          if (
            (lost && step === "connection") ||
            (desktopEndpoint &&
              !(await exactServer(executor, written, desktopEndpoint).catch(
                () => false,
              )))
          )
            server = "unknown";
          else {
            const removed = await executorCall(
              executor,
              "DELETE",
              `/mcp/servers/${encodeURIComponent(written)}`,
            ).catch(() => null);
            // Removed, or not there: gone. A refusal: there. Anything else
            // (no answer, no Executor): not known.
            server =
              removed?.kind === "answer"
                ? (removed.status === 200 &&
                    record(removed.body).removed === true) ||
                  removed.status === 404
                  ? "removed"
                  : "kept"
                : "unknown";
          }
        }
        journal({
          event: "custom-add",
          app: written ?? "(not written)",
          outcome: "blocked",
          reason,
          ...failedStep(step, error),
          server,
        });
        // A server that may be there is said for what it is: certainly there
        // without an account (`added-unconnected`: the failed step answered
        // and the removal was refused), or not known (`added-uncertain`: an
        // answer was lost, so the server may be there, connected or not);
        // never "not added" unless it is gone.
        const said: ConnectRefusal =
          server === "unknown"
            ? "added-uncertain"
            : server === "kept"
              ? lost || reason === "executor-unavailable"
                ? "added-uncertain"
                : "added-unconnected"
              : reason;
        const provider = providerOf(error);
        return said === "registration-refused" && provider !== null
          ? { kind: "blocked", reason: said, provider }
          : { kind: "blocked", reason: said };
      }
    },

    /** Signs a custom remote server's account in again (Vlastní): one that
     * expired, or an Organization's Application's that was signed in before
     * it offered a lasting sign-in (Lazurio/LazurioPlatform#1076). The same
     * account (`default`) is signed in anew, so its tools stay where agents
     * find them; the new sign-in asks for what the server now offers. */
    async reconnectCustom(
      id: string,
      desktop?: DesktopAttempt,
    ): Promise<ConnectStart> {
      if (desktop && !claimDesktop(desktop))
        return { kind: "blocked", reason: "path-unavailable" };
      const executor = host().executor;
      if (executor === null)
        return { kind: "blocked", reason: "executor-unavailable" };
      if (applicationServerId(id))
        return { kind: "blocked", reason: "path-unavailable" };
      let locked: string | undefined;
      try {
        const found = await customServerOf(executor, id);
        if ("reason" in found)
          return {
            kind: "blocked",
            reason:
              found.reason === "account-unknown"
                ? "account-unknown"
                : found.reason === "executor-unavailable"
                  ? "executor-unavailable"
                  : "connect-failed",
          };
        const { config, template } = found;
        // Only a server that signs in, also one whose first sign-in did not
        // finish: a command server or one with keys has nothing to sign in.
        if (
          config.transport !== "remote" ||
          typeof config.endpoint !== "string" ||
          remoteAuthOf(config, template).kind !== "oauth2"
        )
          return { kind: "blocked", reason: "account-unknown" };
        const origin = config.endpoint.replace(/\/mcp$/, "");
        if (
          applicationWrites.has(origin) ||
          [...sessions.values()].some(
            (session) =>
              (session.app === id || session.application?.url === origin) &&
              session.outcome.kind === "pending" &&
              session.expires > now(),
          )
        )
          return { kind: "blocked", reason: "path-unavailable" };
        locked = origin;
        applicationWrites.add(locked);
        const { url, oauth } = await startOAuth(
          executor,
          id,
          config.endpoint,
          null,
          connectionName(null),
          desktop,
        );
        const session = open(id, { oauth });
        awaitOAuth(executor, session, oauth.state);
        journal({ event: "custom-reconnect", app: id, outcome: "pending" });
        return authorize(session, url);
      } catch (error) {
        const reason =
          error instanceof ConnectBlocked ? error.reason : "connect-failed";
        journal({
          event: "custom-reconnect",
          app: id,
          outcome: "blocked",
          reason,
        });
        return { kind: "blocked", reason };
      } finally {
        if (locked !== undefined) applicationWrites.delete(locked);
      }
    },

    /** A custom server as its edit form opens: its configuration and the
     * names of its keys; never a value, never a catalog app's server. */
    async customSettings(
      id: string,
    ): Promise<
      | CustomServerSettings
      | Readonly<{ kind: "blocked"; reason: CustomRefusal }>
    > {
      const executor = host().executor;
      if (executor === null)
        return { kind: "blocked", reason: "executor-unavailable" };
      const found = await customServerOf(executor, id);
      return "reason" in found
        ? { kind: "blocked", reason: found.reason }
        : found.settings;
    },

    /** Saves a custom server's form in Executor, in place: its name, its
     * configuration and, where its keys change, its account anew, with
     * every key again (Executor keeps them together and never returns
     * them). A remote server that now needs a sign-in starts it. */
    async updateCustom(
      id: string,
      server: CustomServerInput,
      /** As `addCustom`'s. */
      inApp = false,
    ): Promise<
      | ConnectStart
      | ConnectDeferred
      | Readonly<{ kind: "saved"; app: string }>
      | Readonly<{
          kind: "blocked";
          reason:
            | CustomRefusal
            | "type-fixed"
            | "invalid-server"
            | "keys-required";
        }>
    > {
      const executor = host().executor;
      if (executor === null)
        return { kind: "blocked", reason: "executor-unavailable" };
      const found = await customServerOf(executor, id);
      if ("reason" in found) return { kind: "blocked", reason: found.reason };
      const { settings, config, template } = found;
      if (settings.type !== server.type)
        return { kind: "blocked", reason: "type-fixed" };
      const stored = storedOf(settings);
      // Refused before Executor is asked anything more: a stored key that
      // must come again (another key changed, or the address did) and did
      // not is `keys-required`; the server is never probed without it.
      const problems = customProblems(server, stored);
      if (problems.length > 0)
        return {
          kind: "blocked",
          reason: problems.some((item) => item.problem === "again")
            ? "keys-required"
            : "invalid-server",
        };
      const changed = keysChange(server, stored);
      const at = `/connections/org/${encodeURIComponent(id)}/default`;
      let step = "probe";
      try {
        // A remote address is probed before anything changes: one that does
        // not answer keeps the server as it was. Its account is created anew
        // last, after the old one is removed (Executor's account name
        // `default` is the agents' address); should that fail, the server is
        // left without an account and the next save creates it.
        let next: Record<string, unknown>;
        let account:
          | Readonly<{ template: string; values: Record<string, string> }>
          | "oauth2"
          | null = null;
        let endpoint = "";
        if (server.type === "stdio") {
          const { args: _args, cwd: _cwd, ...rest } = config;
          const names = server.env.map((key) => key.name.trim());
          next = {
            ...rest,
            transport: "stdio",
            command: server.command.trim(),
            ...(server.args.length === 0 ? {} : { args: [...server.args] }),
            ...(server.cwd === null ? {} : { cwd: server.cwd }),
          };
          if (changed) {
            next.authenticationTemplate =
              names.length === 0
                ? [{ slug: "none", kind: "none" }]
                : [{ slug: "env", kind: "stdio_env", vars: names }];
            account =
              names.length === 0
                ? { template: "none", values: {} }
                : { template: "env", values: { ...envValues(server) } };
          }
        } else {
          const kept =
            settings.type === "http" && server.url.trim() === settings.url;
          endpoint = kept ? String(config.endpoint) : server.url.trim();
          const keys = changed ? keysMethod(server) : null;
          const withKeys = server.bearer !== null || server.headers.length > 0;
          const current = remoteAuthOf(config, template);
          // Without keys and with the address as it was, a server keeps how
          // it signs in; otherwise the probe of its address decides.
          const decide = !withKeys && (current.kind === "keys" || !kept);
          let method: Record<string, unknown> | null = null;
          if (!kept || decide || (withKeys && changed)) {
            const headers = keys === null ? {} : (keyHeaders(server) ?? {});
            const probe = record(
              answerOf(
                await executorCall(
                  executor,
                  "POST",
                  "/mcp/probe",
                  {
                    endpoint,
                    ...(Object.keys(headers).length === 0 ? {} : { headers }),
                  },
                  60_000,
                ),
                200,
              ),
            );
            if (decide) {
              const oauth = probe.requiresOAuth === true;
              method = oauth
                ? { slug: "oauth2", kind: "oauth2" }
                : { slug: "none", kind: "none" };
              account = oauth ? "oauth2" : { template: "none", values: {} };
            }
          }
          if (withKeys && changed && keys !== null) {
            method = { ...keys.stored };
            account = { template: keysTemplate, values: { ...keys.values } };
          }
          next = {
            ...config,
            transport: "remote",
            endpoint,
            remoteTransport: config.remoteTransport ?? "auto",
            ...(method === null ? {} : { authenticationTemplate: [method] }),
          };
        }
        step = "rename";
        if (server.name.trim() !== settings.name)
          answerOf(
            await executorCall(
              executor,
              "PATCH",
              `/integrations/${encodeURIComponent(id)}`,
              { name: server.name.trim() },
            ),
            200,
          );
        step = "config";
        if (!sameJson(next, config))
          answerOf(
            await executorCall(
              executor,
              "POST",
              `/mcp/servers/${encodeURIComponent(id)}/config`,
              { config: next },
            ),
            200,
          );
        if (account !== null) {
          step = "account-remove";
          const removed = await executorCall(executor, "DELETE", at);
          if (
            removed.kind !== "answer" ||
            (removed.status !== 200 && removed.status !== 404)
          )
            throw new ConnectBlocked(
              removed.kind === "unavailable"
                ? "executor-unavailable"
                : "connect-failed",
              removed.kind === "answer"
                ? { status: removed.status, tag: errorTagOf(removed.body) }
                : {},
            );
          if (account === "oauth2") {
            step = "sign-in";
            if (inApp && (await returnsToApp(executor, endpoint))) {
              journal({ event: "custom-update", app: id, outcome: "pending" });
              return { kind: "deferred", app: id };
            }
            const { url, oauth } = await startOAuth(
              executor,
              id,
              endpoint,
              null,
            );
            const session = open(id, { oauth });
            awaitOAuth(executor, session, oauth.state);
            journal({ event: "custom-update", app: id, outcome: "pending" });
            return authorize(session, url);
          }
          step = "connection";
          answerOf(
            await executorCall(executor, "POST", "/connections", {
              owner: "org",
              name: "default",
              integration: id,
              template: account.template,
              values: account.values,
            }),
            200,
          );
        }
        journal({ event: "custom-update", app: id, outcome: "saved" });
        return { kind: "saved", app: id };
      } catch (error) {
        const reason =
          error instanceof ConnectBlocked ? error.reason : "connect-failed";
        journal({
          event: "custom-update",
          app: id,
          outcome: "blocked",
          reason,
          ...failedStep(step, error),
        });
        // Past the probe something may have changed already: an Executor
        // that stopped answering then is said so, not as "nothing changed".
        return {
          kind: "blocked",
          reason:
            reason !== "executor-unavailable"
              ? "connect-failed"
              : step === "probe"
                ? reason
                : "changed-executor-unavailable",
        };
      }
    },

    /** The ids of the custom servers of this name, never a catalog app's;
     * null when Executor cannot be read. */
    async customIdsNamed(name: string): Promise<readonly string[] | null> {
      const executor = host().executor;
      if (executor === null) return null;
      const reading = await readExecutor(executor, catalog());
      if (reading.state !== "ok") return null;
      return Object.freeze(
        reading.integrations
          .filter(
            (item) =>
              item.kind !== "api" &&
              item.name === name &&
              catalogAppOf(catalog(), item) === undefined,
          )
          .map((item) => item.slug),
      );
    },

    /** Removes a custom MCP server (never a catalog app's integration). */
    async removeCustom(id: string): Promise<
      | Readonly<{ kind: "removed" }>
      | Readonly<{
          kind: "blocked";
          reason: "account-unknown" | "executor-unavailable" | "remove-failed";
        }>
    > {
      const executor = host().executor;
      if (executor === null)
        return { kind: "blocked", reason: "executor-unavailable" };
      const reading = await readExecutor(executor, catalog());
      if (reading.state !== "ok")
        return {
          kind: "blocked",
          reason:
            reading.state === "unavailable"
              ? "executor-unavailable"
              : "remove-failed",
        };
      const integration = reading.integrations.find((item) => item.slug === id);
      if (
        integration === undefined ||
        integration.kind === "api" ||
        catalogAppOf(catalog(), integration) !== undefined
      )
        return { kind: "blocked", reason: "account-unknown" };
      const removed = await executorCall(
        executor,
        "DELETE",
        `/mcp/servers/${encodeURIComponent(id)}`,
      );
      const ok =
        removed.kind === "answer" &&
        removed.status === 200 &&
        record(removed.body).removed === true;
      journal({
        event: "custom-remove",
        app: id,
        outcome: ok ? "removed" : "failed",
      });
      return ok
        ? { kind: "removed" }
        : { kind: "blocked", reason: "remove-failed" };
    },
  };
  return Object.freeze({
    ...api,
    disconnect: applicationWrites.track(api.disconnect),
    addCustom: applicationWrites.track(api.addCustom),
    updateCustom: applicationWrites.track(api.updateCustom),
    removeCustom: applicationWrites.track(api.removeCustom),
  });
}
