import type { Store } from "./account";
import { environmentIdOf } from "./contract";

// Buddy's session from any page (F60's addendum of 2026-12-10, A10): a
// person signed in to Lazurio who opens a Module's page straight from a link
// has no session yet at their Osobní Prostředí's gateway, which lives only
// on `.<login>.lazurio.io` and is made only by a top-level redirect through
// the issuer. Buddy's picture then answers 401 and the bubble stays away
// (the addendum of 2026-12-09). Opening the Osobní Prostředí's Launchpad
// makes that session; this does the same, silently and once:
// - Buddy's gateway says, before its admission and only to the pages that
//   may frame Buddy, whether this browser has a session there
//   (`/.lazurio/buddy-session`, Machines). A network error means no tailnet:
//   nothing happens, and no page is lost to a browser error.
// - Without a session, the page goes top-level to the gateway's own sign-in
//   start with `rd` this page; with the person's Lazurio session the issuer
//   answers at once and the person is back here, with Buddy.
// - Only right after the page loaded, before the person typed or clicked,
//   never in a frame, never before Buddy's meeting, and at most once in
//   `buddySessionBounceMs` per tab, so nothing typed is lost and no loop
//   comes of a sign-in that does not hold.

/** Where Buddy's gateway says whether this browser has a session there. */
export const buddySessionPath = "/.lazurio/buddy-session";

/** The tab's memory of the last bounce (`sessionStorage`). */
export const buddySessionBounceKey = "lazurio.buddy.session-bounce";

/** At most one bounce per tab in this time. */
export const buddySessionBounceMs = 10 * 60 * 1000;

/** How long the page waits for the gateway's answer. */
export const buddySessionAnswerMs = 3_000;

/** What the gateway answers. */
export type BuddySession =
  | Readonly<{ signedIn: true }>
  | Readonly<{ signedIn: false; signIn: string }>;

/** The gateway's answer as data, or null for anything else. `signIn` must be
 * the sign-in start of Buddy's own Osobní Prostředí, on its bare hostname:
 * `https://<login>.lazurio.io/oauth2/start` or `/oauth2/sign_in`, exactly. */
export function parseBuddySession(
  data: unknown,
  buddyOrigin: string,
): BuddySession | null {
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return null;
  const record = data as Record<string, unknown>;
  if (record.signedIn === true) return Object.freeze({ signedIn: true });
  if (record.signedIn !== false || typeof record.signIn !== "string")
    return null;
  const environment = environmentIdOf(buddyOrigin);
  if (environment === null) return null;
  const allowed = [
    `https://${environment}.lazurio.io/oauth2/start`,
    `https://${environment}.lazurio.io/oauth2/sign_in`,
  ];
  return allowed.includes(record.signIn)
    ? Object.freeze({ signedIn: false, signIn: record.signIn })
    : null;
}

/** Whether `href` is an https page on `lazurio.io`, Buddy's own site. */
const sameSiteAsBuddy = (href: string): boolean => {
  try {
    const url = new URL(href);
    return url.protocol === "https:" && url.hostname.endsWith(".lazurio.io");
  } catch {
    return false;
  }
};

/** The top-level address that makes the session and returns to `href`. */
export const buddySessionBounce = (signIn: string, href: string): string =>
  `${signIn}?rd=${encodeURIComponent(href)}`;

export type BuddySessionSeams = Readonly<{
  /** Buddy's origin, `https://buddy.<login>.lazurio.io`. */
  origin: string;
  /** This page's address. */
  href: string;
  /** Whether the page stands alone (not in a frame). */
  topLevel: boolean;
  /** Whether the person typed or clicked on this page yet. */
  interacted: () => boolean;
  /** `fetch` with this browser's cookies. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** This tab's memory, or null. */
  session: Store | null;
  now: () => number;
  /** A top-level navigation. */
  go: (url: string) => void;
  /** At most `buddySessionAnswerMs` for the answer. */
  timeout?: number;
}>;

/** What became of the check, for the tests and the page's debug line. */
export type BuddySessionOutcome =
  | "signed-in"
  | "bounced"
  | "unreachable"
  | "invalid"
  | "not-now";

/** Asks Buddy's gateway once and, without a session there, sends the page
 * top-level through its sign-in and back, if now is the moment for it. */
export async function checkBuddySession(
  seams: BuddySessionSeams,
): Promise<BuddySessionOutcome> {
  // Without the tab's memory there is no guard against a loop: no bounce.
  // Only from a page on `lazurio.io`, same-site with Buddy's origin: from
  // another site (an Application on `lazurio.app`, B5) the browser sends no
  // cookie of his gateway, so it would always say no session.
  if (!seams.topLevel || !sameSiteAsBuddy(seams.href) || seams.session === null)
    return "not-now";
  const last = (() => {
    try {
      return Number(seams.session?.getItem(buddySessionBounceKey) ?? "0");
    } catch {
      return 0;
    }
  })();
  if (Number.isFinite(last) && seams.now() - last < buddySessionBounceMs)
    return "not-now";
  let answer: unknown;
  try {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      seams.timeout ?? buddySessionAnswerMs,
    );
    try {
      const response = await seams.fetch(`${seams.origin}${buddySessionPath}`, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) return "unreachable";
      answer = await response.json();
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return "unreachable";
  }
  const session = parseBuddySession(answer, seams.origin);
  if (session === null) return "invalid";
  if (session.signedIn) return "signed-in";
  if (seams.interacted()) return "not-now";
  try {
    seams.session.setItem(buddySessionBounceKey, String(seams.now()));
  } catch {
    return "not-now";
  }
  seams.go(buddySessionBounce(session.signIn, seams.href));
  return "bounced";
}
