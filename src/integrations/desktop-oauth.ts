import { exactServer } from "./application-executor";
import {
  type ExecutorEndpoint,
  executorCall,
  oauthReturnParameters,
} from "./executor-client";

/** Created and retained by the authenticated host, never deserialized from a
 * page. Each attempt owns a listener. The host invalidates it on loss of the
 * originating account, Environment, document or admission session. */
export type DesktopAttempt = Readonly<{
  port: number;
  signal: AbortSignal;
  /** Bound by the host at start. The check receives only request metadata
   * from this delivery and never retains the request. */
  verifyAdmission: (
    request: Pick<Request, "method" | "headers" | "url">,
  ) => Promise<boolean>;
}>;

export function desktopCallback(attempt: DesktopAttempt): string | null {
  const { port } = attempt;
  return Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    typeof attempt.verifyAdmission === "function" &&
    !attempt.signal.aborted
    ? `http://localhost:${port}/api/oauth/callback`
    : null;
}

function parameter(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 8192 &&
    /\S/u.test(value) &&
    !/\p{Cc}/u.test(value)
  );
}

/** Check the URL Executor actually built. Rewriting it would leave the
 * redirect URI stored for redemption different from the one sent out. */
export function desktopAuthorization(
  url: string,
  state: string,
  callback: string,
  endpoint: string,
  clientId: string,
  resource?: string,
): boolean {
  const target = URL.parse(url);
  const registered = URL.parse(endpoint);
  if (
    url.length > 16384 ||
    /[\p{Cc}\s]/u.test(url) ||
    !target ||
    !registered ||
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    url.includes("#") ||
    target.origin !== registered.origin ||
    target.pathname !== registered.pathname ||
    !parameter(state) ||
    !parameter(clientId)
  )
    return false;
  const query = target.searchParams;
  const one = (key: string) => {
    const values = query.getAll(key);
    return values.length === 1 ? values[0] : undefined;
  };
  return (
    one("state") === state &&
    (resource === undefined || one("resource") === resource) &&
    one("client_id") === clientId &&
    one("response_type") === "code" &&
    one("redirect_uri") === callback &&
    (!query.has("response_mode") || one("response_mode") === "query") &&
    one("code_challenge_method") === "S256" &&
    /^[A-Za-z0-9_-]{43}$/.test(one("code_challenge") ?? "")
  );
}

export function desktopAnswer(
  values: Readonly<
    Partial<Record<(typeof oauthReturnParameters)[number], string>>
  >,
): boolean {
  return (
    parameter(values.state) &&
    Object.keys(values).every((key) =>
      oauthReturnParameters.some(
        (field) => field === key && parameter(values[field]),
      ),
    ) &&
    (values.code === undefined) !== (values.error === undefined) &&
    (values.code === undefined || values.error_description === undefined)
  );
}

/** No query or credentials from a private server address may become part
 * of the public authorization URL (including its resource parameter). */
export function desktopMcpAddress(value: string) {
  const url = URL.parse(value);
  return (
    !!url &&
    /^https:\/\/[^/]/.test(value) &&
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !/[?#\\\s\p{Cc}]/u.test(value)
  );
}

/** Executor can reuse a registered client. Read its public metadata by the
 * returned slug, which may differ from the requested one. */
export async function desktopMcpClient(
  executor: ExecutorEndpoint,
  integration: string,
  endpoint: string,
  slug: string,
  authorizationUrl: string,
  tokenUrl: string,
  resource: string,
): Promise<string | null> {
  if (!(await exactServer(executor, integration, endpoint))) return null;
  const result = await executorCall(executor, "GET", "/oauth/clients");
  if (
    result.kind !== "answer" ||
    result.status !== 200 ||
    !Array.isArray(result.body)
  )
    return null;
  const clients = result.body.filter(
    (client) => client?.owner === "org" && client.slug === slug,
  );
  const client = clients[0];
  return clients.length === 1 &&
    client.grant === "authorization_code" &&
    client.origin?.kind === "dynamic_client_registration" &&
    client.authorizationUrl === authorizationUrl &&
    client.tokenUrl === tokenUrl &&
    client.resource === resource &&
    parameter(client.clientId)
    ? client.clientId
    : null;
}
