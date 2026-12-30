import { createHash } from "node:crypto";
import { accountDocumentPath, accountDocumentReadMs } from "../shell/account";
import { isAccountSubject, isLazurioUsername } from "../shell/account-identity";
import { environmentIdOf, parseShellAccount } from "../shell/contract";
import {
  isAuthCheckUrl,
  isEntryCookieName,
  isEntryPort,
  isHttpsOrigin,
} from "./hosted-entry";

/** Hosted entry of a Machine (docs/hosted-entry.md, decision F16): the values
 * the Launchpad needs to serve behind the Organization's gateway, recorded in
 * the Folder next to the Machine binding, never derived from a request. The
 * gateway may stand on the Machine (a hosted VM) or on the Conglomerate Host
 * (a work laptop); the Launchpad cannot tell and must not care.
 */
export type HostedEntry = Readonly<{
  /** `https://launchpad.<machine>.<org>.lazurio.io`, no path. */
  externalOrigin: string;
  /** The gateway's auth endpoint answering 2xx for a valid session cookie. */
  authCheckUrl: string;
  /** The one session cookie the gateway sets; exactly this name (or its
   * oauth2-proxy chunks `<name>_0…_n`) is forwarded. */
  authCookieName: string;
  /** The loopback port the gateway proxies to. */
  listenPort: number;
}>;

const maxCookieHeaderBytes = 16 * 1024;

/** A page never waits longer for Chat's answer. */
const chatAnswerMs = 1500;

/** The Launchpad part of the handover's `entry.launchpad`, by the rules of
 * the vendored schema (Machines 0.12.93) and kept exactly as written. */
export function parseHostedEntry(input: unknown): HostedEntry {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    throw new Error("Invalid hosted entry");
  const value = input as Record<string, unknown>;
  const known = [
    "externalOrigin",
    "authCheckUrl",
    "authCookieName",
    "listenPort",
  ];
  for (const key of Object.keys(value))
    if (!known.includes(key)) throw new Error("Invalid hosted entry");
  if (!isHttpsOrigin(value.externalOrigin))
    throw new Error("Invalid hosted entry origin");
  if (!isAuthCheckUrl(value.authCheckUrl))
    throw new Error("Invalid hosted entry auth endpoint");
  if (!isEntryCookieName(value.authCookieName))
    throw new Error("Invalid hosted entry cookie name");
  if (!isEntryPort(value.listenPort))
    throw new Error("Invalid hosted entry port");
  return Object.freeze({
    externalOrigin: value.externalOrigin,
    authCheckUrl: value.authCheckUrl,
    authCookieName: value.authCookieName,
    listenPort: value.listenPort,
  });
}

export type Denial =
  | "host-mismatch"
  | "origin-mismatch"
  | "cookie-missing"
  | "cookie-invalid"
  | "auth-denied"
  | "auth-redirect"
  | "auth-unavailable";
/** Whom the gateway's own answer named for an admitted session: the
 * Lazurio account's subject and its Lazurio username, each exact or null.
 * Nothing the request carries ever names anyone: see `admit`. */
export type AdmittedPerson = Readonly<{
  subject: string | null;
  username: string | null;
}>;

/** Nobody named: a workstation, or a gateway whose answer names nobody. */
export const nobody: AdmittedPerson = Object.freeze({
  subject: null,
  username: null,
});

/** An admitted request names its person only by the gateway's own answer,
 * never by anything the request carries: see `admit`. */
export type Admission =
  | Readonly<{ ok: true } & AdmittedPerson>
  | Readonly<{ ok: false; reason: Denial }>;

export { isAccountSubject, isLazurioUsername };

/** Where the gateway's answer names the admitted session's person: its
 * oauth2-proxy runs with `set_xauthrequest = true` and its user claim is
 * `sub` (Machines `workloads/workspace-vm/gateway.ts`). */
const subjectHeader = "x-auth-request-user";
/** Where the same answer carries the person's Lazurio username: oauth2-proxy
 * sets it from the ID token's `preferred_username`, which for the gateway's
 * client is the Keycloak username, the Lazurio username (root decision 0203
 * point 4). */
const usernameHeader = "x-auth-request-preferred-username";

/** The session cookie of the name in a bounded header, whole or in chunks:
 * its value, or why not.
 *
 * oauth2-proxy splits a session larger than one cookie into `<name>_0`,
 * `<name>_1`, … and reassembles it as `loadCookie` does
 * (oauth2-proxy `pkg/sessions/cookie/session_store.go`, v7.15.4): the cookie
 * of the exact name wins when present; otherwise the chunks `_0`, `_1`, … are
 * read in index order up to the first missing one and their values
 * concatenated. So the whole cookie, when present, is selected exactly as
 * before and any chunks beside it are ignored and not forwarded. Otherwise the
 * session is present when `_0` is; its chunks must be exactly `_0…_n`, each
 * once and non-empty — a gap or a repeated index, which oauth2-proxy would
 * silently cut or pick from, is refused. The chunks are returned as sent, for
 * the auth endpoint's oauth2-proxy to reassemble itself.
 */
export function selectCookie(
  header: string | null,
  name: string,
):
  | Readonly<{ value: string; chunks?: readonly string[] }>
  | Readonly<{ reason: "cookie-missing" | "cookie-invalid" }> {
  if (header === null || header === "") return { reason: "cookie-missing" };
  if (Buffer.byteLength(header, "utf8") > maxCookieHeaderBytes)
    return { reason: "cookie-invalid" };
  const values: string[] = [];
  const chunks = new Map<number, string>();
  let repeated = false;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === name) values.push(value);
    else if (key.startsWith(`${name}_`)) {
      // Only the names oauth2-proxy reads (`%s_%d`): a canonical index.
      const suffix = key.slice(name.length + 1);
      if (!/^(?:0|[1-9][0-9]*)$/.test(suffix)) continue;
      const index = Number(suffix);
      if (chunks.has(index)) repeated = true;
      chunks.set(index, value);
    }
  }
  if (values.length > 0) {
    if (values.length > 1 || values[0] === "")
      return { reason: "cookie-invalid" };
    return { value: values[0] as string };
  }
  if (!chunks.has(0)) return { reason: "cookie-missing" };
  const ordered: string[] = [];
  for (let index = 0; index < chunks.size; index++) {
    const chunk = chunks.get(index);
    if (chunk === undefined || chunk === "")
      return { reason: "cookie-invalid" };
    ordered.push(chunk);
  }
  if (repeated) return { reason: "cookie-invalid" };
  return { value: ordered.join(""), chunks: ordered };
}

/** What the admission needs of `fetch`: the configured URL and an init. */
export type AuthFetcher = (url: string, init: RequestInit) => Promise<Response>;

export type HostedTrustOptions = Readonly<{
  fetcher?: AuthFetcher;
  now?: () => number;
  /** Positive answers are remembered this long (upstream decision 0157). */
  cacheMs?: number;
  timeoutMs?: number;
}>;

/** The admission of docs/hosted-entry.md: `Host` is the configured origin's
 * host; a state-changing request (any method but GET and HEAD, and every
 * request under `/api/internal/`) is same-origin from the configured origin;
 * exactly the named cookie (or its chunks, see `selectCookie`), forwarded
 * alone, makes the configured auth endpoint answer 2xx within the timeout.
 * Nothing else is evidence — not a forwarded identity header, not another
 * cookie, not the request's own URL.
 *
 * The same answer names the admitted session's person: the subject in its
 * `X-Auth-Request-User`, a lowercase UUID or nobody (decision F11's
 * amendment of 2026-10-14), and the person's Lazurio username in its
 * `X-Auth-Request-Preferred-Username`, by `isLazurioUsername` or none (the
 * amendment of 2026-10-16, root decision 0203). Both come server to server
 * from the endpoint the Launchpad itself asked, with the session it
 * selected, so they are exactly as trustworthy as the admission; a header of
 * the request never names anyone. Their one use is the membership of the
 * Environment's own vault, whose access is access to the Environment (root
 * decision 0198 point 2): the username is the person's address there. They
 * are never a repository right, an operator or a role.
 */
export function createHostedTrust(
  entry: HostedEntry,
  options: HostedTrustOptions = {},
) {
  const fetcher: AuthFetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const cacheMs = options.cacheMs ?? 120_000;
  const timeoutMs = options.timeoutMs ?? 3_000;
  const host = new URL(entry.externalOrigin).host;
  // Each admitted session, until when it is admitted and whom the
  // gateway's answer named.
  const admitted = new Map<
    string,
    Readonly<{ until: number; person: AdmittedPerson }>
  >();

  type Selected = Readonly<{ value: string; chunks?: readonly string[] }>;
  type AdmissionRequest = Pick<Request, "method" | "headers" | "url">;

  function sessionHeader(cookie: Selected) {
    return cookie.chunks === undefined
      ? `${entry.authCookieName}=${cookie.value}`
      : cookie.chunks
          .map((chunk, index) => `${entry.authCookieName}_${index}=${chunk}`)
          .join("; ");
  }

  const sessionKey = (cookie: Selected) =>
    createHash("sha256").update(cookie.value).digest("hex");

  async function revalidate(
    cookie: Selected,
    fresh = false,
  ): Promise<Admission> {
    // Keyed by the reassembled value: the session the auth endpoint decodes.
    const key = sessionKey(cookie);
    const known = fresh ? undefined : admitted.get(key);
    if (fresh) admitted.delete(key);
    if (known !== undefined && known.until > now())
      return { ok: true, ...known.person };
    let response: Response;
    try {
      response = await fetcher(entry.authCheckUrl, {
        method: "GET",
        // The session exactly as selected: the whole cookie, or its chunks
        // in index order and never re-joined, since the gateway's
        // oauth2-proxy reassembles them itself.
        headers: {
          cookie: sessionHeader(cookie),
        },
        redirect: "manual",
        ...(fresh ? { cache: "no-store" as const } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, reason: "auth-unavailable" };
    }
    await response.body?.cancel().catch(() => undefined);
    if (response.status >= 300 && response.status < 400)
      return { ok: false, reason: "auth-redirect" };
    if (response.status < 200 || response.status >= 300)
      return { ok: false, reason: "auth-denied" };
    // Whom the gateway's own answer names: one exact subject or nobody, and
    // one Lazurio username or none (a repeated header reads as a list, which
    // is none).
    const named = response.headers.get(subjectHeader);
    const username = response.headers.get(usernameHeader);
    const person: AdmittedPerson = Object.freeze({
      subject: isAccountSubject(named) ? named : null,
      username: isLazurioUsername(username) ? username : null,
    });
    if (!fresh) admitted.set(key, { until: now() + cacheMs, person });
    // Bounded memory: forget expired entries when the map grows.
    if (admitted.size > 1024)
      for (const [k, entry] of admitted)
        if (entry.until <= now()) admitted.delete(k);
    return { ok: true, ...person };
  }

  async function readAccount(cookie: Selected): Promise<unknown> {
    const response = await fetcher(
      `${entry.externalOrigin}${accountDocumentPath}`,
      {
        method: "GET",
        headers: {
          cookie: sessionHeader(cookie),
          accept: "application/json",
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(accountDocumentReadMs),
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return response.json();
  }

  function selected(request: AdmissionRequest): Selected | { reason: Denial } {
    // One Host rule for every route, the gateway's `ensure` included: after
    // the switch the gateway keeps the browser's Host on the Launchpad
    // route and sends the Launchpad's own Host on its `ensure` subrequest
    // (launchpad-parity F22 point 3, B5 variant B). A loopback Host, which
    // the resident required, is not this entry and is refused.
    if (request.headers.get("host") !== host)
      return { reason: "host-mismatch" };
    // The internal namespace (`/api/internal/*`, the gateway's `ensure`) is
    // a lifecycle mutation even on GET: it may start an app, so it always
    // needs the same-origin rule, as in the resident
    // (`R:launchpad/src/request-trust-lib.mjs:72-83`).
    if (
      (request.method !== "GET" && request.method !== "HEAD") ||
      new URL(request.url).pathname.startsWith("/api/internal/")
    ) {
      if (
        request.headers.get("sec-fetch-site") !== "same-origin" ||
        request.headers.get("origin") !== entry.externalOrigin
      )
        return { reason: "origin-mismatch" };
    }
    return selectCookie(request.headers.get("cookie"), entry.authCookieName);
  }

  // F11 keeps admission separate from identity. Require a fresh answer
  // from the configured account relay using the very same cookie. The
  // gateway's vault membership headers never stand in for the account.
  async function integrationSession(
    request: AdmissionRequest,
    subject: string,
    expected?: string,
  ) {
    if (request.method !== "POST" || !subject) return null;
    const cookie = selected(request);
    if ("reason" in cookie) return null;
    const key = sessionKey(cookie);
    if (expected !== undefined && key !== expected) return null;
    if (!(await revalidate(cookie, true)).ok) return null;
    const account = parseShellAccount(await readAccount(cookie));
    const id = environmentIdOf(entry.externalOrigin);
    if (
      !id ||
      account?.identity?.subject !== subject ||
      !account.environments.some(
        (env) =>
          env.id === id &&
          (env.apps.apps === entry.externalOrigin ||
            env.apps.apps === `${entry.externalOrigin}/`),
      )
    )
      return null;
    return key;
  }

  // Close over the digest and the full issuer/subject only, never the
  // original request, cookie, account document or OAuth parameters.
  function sameSession(key: string, subject: string) {
    return async (next: AdmissionRequest) =>
      (await integrationSession(next, subject, key).catch(() => null)) === key;
  }

  return Object.freeze({
    entry,
    /** Only for an authenticated host that already knows the signed-in
     * account. This checks continuity, not permission to start an action. */
    async bindIntegration(request: Request, subject: string) {
      const key = await integrationSession(request, subject).catch(() => null);
      return key === null ? null : sameSession(key, subject);
    },
    // After admission, resolve the viewer's grants directly through this
    // Environment's fixed account relay. No redirect, cached rights,
    // forwarded identity or other cookies.
    async account(request: Request): Promise<unknown> {
      const cookie = selectCookie(
        request.headers.get("cookie"),
        entry.authCookieName,
      );
      if ("reason" in cookie) return null;
      return readAccount(cookie);
    },
    /** Whether the Environment's Chat answers this person now: its own
     * description, read through the gateway with the same session, so
     * anything between the person and Chat counts. */
    async chatAnswers(request: Request, chatOrigin: string): Promise<boolean> {
      const cookie = selected(request);
      if ("reason" in cookie) return false;
      try {
        const response = await fetcher(
          `${chatOrigin}/.well-known/t3/environment`,
          {
            method: "GET",
            headers: {
              cookie: sessionHeader(cookie),
              accept: "application/json",
            },
            redirect: "manual",
            cache: "no-store",
            signal: AbortSignal.timeout(chatAnswerMs),
          },
        );
        if (response.status !== 200) {
          await response.body?.cancel();
          return false;
        }
        const described = (await response.json()) as {
          environmentId?: unknown;
        } | null;
        return typeof described?.environmentId === "string";
      } catch {
        return false;
      }
    },
    async admit(request: Request): Promise<Admission> {
      const cookie = selected(request);
      if ("reason" in cookie) return { ok: false, reason: cookie.reason };
      return revalidate(cookie);
    },
  });
}
