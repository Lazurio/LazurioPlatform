import { parseShellAccount, type Shell, type ShellAccount } from "./contract";

// The person's account as the shell reads it (F37 and its addendum of
// 2026-10-04): `GET /.lazurio/account/environments` on the page's own
// origin, which the Environment's gateway relays to the Dashboard with the
// person's own token (`lazurio.account.v1`). The shell sends no token and
// follows no redirect: an expired session is a refusal, never a sign-in page
// to follow. Read in one bounded cycle per page load, alongside
// `/.lazurio/shell.json`, never polled. Transient failures retry within that
// shared cycle. On refusal, an invalid answer or exhaustion, the result is
// null and the rail keeps its local/remembered fallback with one debug line.
// A `401` first re-enters the Environment: one reload of the top-level page,
// at most once per tab within `reentryGuardMs`, so that the gateway signs the
// person in again (F37's addendum of 2026-10-12, `pageReentry`). Apps shares
// the same answer (`src/launchpad/account.ts`).

export const accountDocumentPath = "/.lazurio/account/environments";

/** The narrowed read (the coordinator's decision of 2026-11-25 08:31Z, root
 * decision 0210's addendum of 2026-11-25): who is signed in, their Buddy
 * and their own Osobní Prostředí, nothing of their Organizations. Read on a
 * page that runs an Organization's code, a Module app's page in an
 * Environment (STAGING or not) or an Application on a host, whose gateway relays this path only; the whole
 * document stays on Lazurio's own origins. */
export const accountViewerPath = "/.lazurio/account/viewer";

/** Which account read this page makes: the narrowed one where a deliverer
 * named the page a Module's in STAGING or an Application
 * (`<lazurio-buddy version="staging|production">`), or delivered a Module
 * app's page in an Environment without a version (`<lazurio-buddy
 * delivered>`, 0249's addendum of 2026-12-06: the app itself, writing to
 * the real data); the whole document on every other page. */
export function accountReadPath(
  target: Pick<Document, "querySelector"> | null,
): string {
  return target?.querySelector(
    'lazurio-buddy[version="staging"], lazurio-buddy[version="production"], lazurio-buddy[delivered]',
  )
    ? accountViewerPath
    : accountDocumentPath;
}
/** The unchanged deadline for account writes (favourites). */
export const accountReadMs = 4_000;
/** Account initialization and the gateway may take longer than an ordinary read. */
export const accountDocumentReadMs = 12_000;
const accountRetryDelaysMs = [250, 750] as const;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** How an account read cycle ended without an account: `transient` where a
 * later read may answer (a timeout, an unreachable gateway, a `408` or `5xx`
 * with the retries spent, or a `403` whose body says `environment_unknown`:
 * the Dashboard has no card for this Environment yet, which a release adds
 * while the page stays open, F37's addendum of 2026-12-13), `final` otherwise
 * (any other refusal, no relay, an answer that is no JSON, a re-entry that
 * reloads the page). */
export type AccountReadFailure = "transient" | "final";
type Debug = (message: string) => void;

const debug: Debug = (message) => console.debug(message);

/** The language the account is asked in: the Environment's (`locale` of its
 * shell document). */
export type AccountLanguage = Shell["locale"];

/** The headers of the account read: JSON, and the Environment's language
 * where it is known, so the Dashboard words `name` and `who` in the language
 * the elements speak; without it, the browser's own `Accept-Language`. */
export const accountReadHeaders = (
  language: AccountLanguage | null,
): Record<string, string> =>
  language === null
    ? { Accept: "application/json" }
    : { Accept: "application/json", "Accept-Language": language };

/** Where this origin keeps the last account document its operator read, so
 * the rail draws the person's spaces at once on the next page load and the
 * fresh answer replaces them when it arrives (Matěj 2026-10-05: the rail took
 * seconds to appear). Only an Environment that belongs to one person keeps
 * one: the account's operator must be this Environment's (the owner of a
 * personal Remote Environment, the assigned operator of a work one, the
 * responsible operator of an Automated one), when it is written and when it
 * is read. A Team Environment and a workstation name no operator, so they
 * neither keep nor use one: another person may open a shared origin, and
 * only the fresh answer is theirs. A final refusal (`401`, `403`) or no
 * relay (`404`) removes it; a slow or failed answer keeps it, and so does a
 * `401` that re-enters the Environment, for the page that signs in again.
 * It holds only the members `parseShellAccount` reads, never anything else
 * the answer carried, so never a token. It keeps the answer's `locale` with
 * them: an account remembered in another language than the document's (one
 * read before F37's addendum of 2026-11-03, or after the profile's language
 * changed) draws its structure at once, its Environments named as without
 * its words, until the fresh answer in the document's language names them
 * (merge.ts). */
export const accountCacheKey = "lazurio.account.v1";

export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** This origin's `localStorage`, where it can be reached; null otherwise. */
export const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

function forget(store: Store | null): void {
  try {
    store?.removeItem(accountCacheKey);
  } catch {}
}

/** Whether the account is `login`'s own (case aside). An unknown login on
 * either side is never a match. */
const ownAccount = (account: ShellAccount, login: string | null): boolean =>
  login !== null &&
  account.operator.login !== null &&
  account.operator.login.toLowerCase() === login.toLowerCase();

/** Keeps a fresh account as this origin's remembered one when it is the
 * account of `login`, this Environment's operator; otherwise removes what
 * this origin kept, which is no longer this person's to show. Writes only
 * the parsed members (`ShellAccount`), whatever else the answer carried. */
export function rememberAccount(
  account: ShellAccount,
  login: string | null,
  store: Store | null = browserStore(),
): void {
  if (!ownAccount(account, login)) {
    forget(store);
    return;
  }
  try {
    store?.setItem(accountCacheKey, JSON.stringify(account));
  } catch {}
}

/** The account this origin remembered, when it is `login`'s own (this
 * Environment's operator); otherwise, without a known `login`, or when
 * there is none or it no longer parses, null. */
export function cachedAccountFor(
  login: string | null,
  store: Store | null = browserStore(),
): ShellAccount | null {
  if (login === null) return null;
  let raw: string | null = null;
  try {
    raw = store?.getItem(accountCacheKey) ?? null;
  } catch {
    return null;
  }
  if (raw === null) return null;
  let account: ShellAccount | null = null;
  try {
    account = parseShellAccount(JSON.parse(raw));
  } catch {
    account = null;
  }
  if (account === null) {
    forget(store);
    return null;
  }
  return ownAccount(account, login) ? account : null;
}

/** Where a tab keeps when its page last re-entered the Environment on its
 * own (`sessionStorage`: per tab and origin, F37's addendum of 2026-10-12). */
export const reentryKey = "lazurio.account.reentry";
/** At most one automatic re-entry per tab and origin within five minutes:
 * longer than a sign-in round trip and the account's bounded read cycle
 * (37 s at most), so a re-entry that did not help is never repeated by the
 * page it led to; short enough that a later, separate expiry recovers. It is
 * a hard cap per tab: nothing clears it early, since the shell's account and
 * the Launchpad answer independently and one's success proves nothing about
 * the other. */
export const reentryGuardMs = 5 * 60_000;

/** Re-entering the Environment after its gateway refused this page's
 * session: `refused` navigates the top-level page once (the gateway then
 * signs the person in again) unless this tab already did within
 * `reentryGuardMs`, and says whether it did. */
export type Reentry = Readonly<{
  refused: () => boolean;
}>;

/** A re-entry guarded by a timestamp in `store`. Without a store, or when
 * it cannot be read or written, there is no guard against a loop, so there
 * is no re-entry: the refusal stays final. */
export function createReentry(
  store: Store | null,
  navigate: () => void,
  now: () => number = Date.now,
): Reentry {
  return {
    refused() {
      if (store === null) return false;
      try {
        const kept = store.getItem(reentryKey);
        const since = kept === null ? Number.NaN : now() - Number(kept);
        if (since >= 0 && since < reentryGuardMs) return false;
        store.setItem(reentryKey, String(now()));
      } catch {
        return false;
      }
      navigate();
      return true;
    },
  };
}

/** This page's re-entry: a reload, guarded in the tab's `sessionStorage`.
 * Only a top-level page re-enters; a framed one would take the sign-in into
 * its frame, so there its refusal stays final. */
export function pageReentry(): Reentry {
  let store: Store | null = null;
  try {
    if (typeof window !== "undefined" && window.top === window.self)
      store = window.sessionStorage;
  } catch {
    store = null;
  }
  return createReentry(store, () => window.location.reload());
}

/** Whether an answer to one of a page's own requests says the gateway no
 * longer admits its session: a `401`, or the redirect to the sign-in that a
 * request made with `redirect: "manual"` sees, since a background request
 * cannot follow it (the Launchpad's update poll). The account read follows
 * no redirect, so for it only a `401` is a refusal. */
export const sessionRefused = (
  answer: Pick<Response, "status" | "type">,
): boolean => answer.status === 401 || answer.type === "opaqueredirect";

/** One bounded account read cycle shared by the rail and Apps. Transient
 * failures retry; refusals and malformed answers stop immediately. The local
 * rail remains usable throughout. A terminal result logs the failure once.
 * A `401` re-enters the Environment through `reentry` and keeps the
 * remembered account for the page that signs in again; where the tab
 * already re-entered within the guard, it is final like a `403`. Asked in
 * `language` where it is given (`accountReadHeaders`). */
export async function readAccountJson(
  fetcher: Fetch = fetch,
  timeoutMs = accountDocumentReadMs,
  log: Debug = debug,
  store: Store | null = browserStore(),
  retryDelaysMs: readonly number[] = accountRetryDelaysMs,
  reentry: Reentry = pageReentry(),
  language: AccountLanguage | null = null,
  path: string = accountDocumentPath,
  failed: (failure: AccountReadFailure) => void = () => {},
): Promise<unknown> {
  let reason = "unreachable";
  let later = false;
  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let retry = false;
    try {
      const response = await fetcher(path, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: accountReadHeaders(language),
        signal: controller.signal,
      });
      if (response.ok) return (await response.json()) as unknown;
      // Only a 403's reason is read, to tell an Environment the Dashboard does
      // not know yet; every other error body is released unread.
      const unknownEnvironment =
        response.status === 403 && (await saysEnvironmentUnknown(response));
      if (!unknownEnvironment) void response.body?.cancel().catch(() => {});
      if (response.status === 401 && reentry.refused()) {
        log(
          "Lazurio shell: the account was refused (401); the page re-enters the Environment to sign in again.",
        );
        failed("final");
        return null;
      }
      if ([401, 403, 404].includes(response.status)) forget(store);
      reason = unknownEnvironment
        ? "403 environment_unknown"
        : String(response.status);
      retry = response.status === 408 || response.status >= 500;
      // Not retried within this cycle (the answer will not change in a
      // second), but a later cycle may answer: the page reads again when shown.
      if (unknownEnvironment) later = true;
    } catch (error) {
      reason = controller.signal.aborted
        ? "timeout"
        : error instanceof SyntaxError
          ? "not JSON"
          : "unreachable";
      retry = !(error instanceof SyntaxError);
    } finally {
      clearTimeout(timer);
    }
    const delay = retryDelaysMs[attempt];
    if (!retry || delay === undefined) {
      failed(retry || later ? "transient" : "final");
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  log(
    `Lazurio shell: no account (${reason}); the rail shows this Environment only.`,
  );
  return null;
}

/** The most of a refusal's body read for its reason, in bytes: the
 * Dashboard's `{ "error": "<reason>" }` is far shorter. Reading stops past it,
 * so a longer or endless body is never read to its end and stays final. */
const refusalBodyBytes = 1_024;

/** A refusal's body up to `refusalBodyBytes`, or null where it is longer,
 * cannot be read or has none. Reading stops as soon as the limit is passed. */
async function boundedRefusalText(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > refusalBodyBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    void reader.cancel().catch(() => {});
    return null;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Whether a refusal's body is the Dashboard's `{ "error":
 * "environment_unknown" }` (its account API names an unknown Environment so,
 * and the gateway's relay passes every answer but a `401` unchanged).
 * Anything else, unreadable or longer than `refusalBodyBytes`, is no. */
async function saysEnvironmentUnknown(response: Response): Promise<boolean> {
  const text = await boundedRefusalText(response);
  if (text === null) return false;
  try {
    const body = JSON.parse(text) as unknown;
    return (
      typeof body === "object" &&
      body !== null &&
      (body as { error?: unknown }).error === "environment_unknown"
    );
  } catch {
    return false;
  }
}

/** Reads the account document: the parsed `lazurio.account.v1`, or null. */
export async function readShellAccount(
  read: () => Promise<unknown> = () => readAccountJson(),
  log: Debug = debug,
): Promise<ShellAccount | null> {
  const value = await read();
  if (value === null) return null;
  const account = parseShellAccount(value);
  if (account === null)
    log(
      "Lazurio shell: the account document is not lazurio.account.v1; the rail shows this Environment only.",
    );
  return account;
}

/** Apps revalidates the visible viewer's grants on return without
 * invalidating other consumers' shared initial read or retry state. */
export function readPageAccount(
  language: AccountLanguage | null,
  failed?: (failure: AccountReadFailure) => void,
) {
  return readAccountJson(
    fetch,
    accountDocumentReadMs,
    debug,
    browserStore(),
    accountRetryDelaysMs,
    pageReentry(),
    language,
    accountReadPath(typeof document === "undefined" ? null : document),
    failed,
  );
}

/** The frame checks the viewer again on return. This read only informs
 * the frame: even a late refusal must not clear the rail's memory or
 * navigate the page. Keep the same language and delivery boundary. */
export function readFrameAccount(language: AccountLanguage | null) {
  return readAccountJson(
    fetch,
    accountDocumentReadMs,
    debug,
    null,
    accountRetryDelaysMs,
    { refused: () => false },
    language,
    accountReadPath(document),
  );
}

let pageRead: Promise<unknown> | null = null;
/** Whether this page's read ended without an account for a transient cause
 * (`AccountReadFailure`), so a later read may answer (`retryPageAccount`). */
let pageReadTransient = false;

/** The account document's JSON of this page: read on the first call, in
 * the `language` it names (the Environment's, `accountReadHeaders`), the
 * same answer for every later one whatever it names (one shared bounded
 * cycle per page load, until `retryPageAccount` starts another). The page's
 * readers pass the same language, the `locale` of its shell document: the
 * elements wait for that document before they read (state.ts), and the
 * Launchpad's Apps passes its boot document's, the same Folder's language. */
export function pageAccountJson(
  language: AccountLanguage | null = null,
): Promise<unknown> {
  if (pageRead === null) {
    pageReadTransient = false;
    pageRead = readPageAccount(language, (failure) => {
      pageReadTransient = failure === "transient";
    });
  }
  return pageRead;
}

/** Lets the next `pageAccountJson` read the account again, only where this
 * page's read ended without one for a transient cause (F37's addendum of
 * 2026-12-07): a page open for hours, like the one Lazurio App keeps, then
 * recovers its rail when it is shown again, instead of keeping "this
 * Environment only" until a reload. The same holds after a `403
 * environment_unknown` (F37's addendum of 2026-12-13): an Environment the
 * Dashboard learns of by a release appears on the next showing. True when it
 * did; any other refusal, no relay or an answer stays final for the page as
 * before. */
export function retryPageAccount(): boolean {
  if (!pageReadTransient) return false;
  pageReadTransient = false;
  pageRead = null;
  return true;
}
