import { oauthReturnParameters } from "./executor-client";

/** Created and retained by the authenticated host, never deserialized from a
 * page. Each attempt owns a listener. The host invalidates it on loss of the
 * originating account, Environment, document or admission session. */
export type DesktopAttempt = Readonly<{
  port: number;
  signal: AbortSignal;
}>;

export function desktopCallback(attempt: DesktopAttempt): string | null {
  const { port } = attempt;
  return Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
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
