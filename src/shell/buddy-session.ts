import type { Store } from "./account";
import { environmentIdOf, isShellBuddyOrigin } from "./contract";

// Buddy's session from any page (F60's addendum of 2026-12-10, A10, variant
// d of its opposing review): a person signed in to Lazurio who opens a
// Module's page straight from a link has no session yet at their Osobní
// Prostředí's gateway, which lives only on `.<login>.lazurio.io` and is made
// only by a top-level redirect through the issuer. Buddy's picture then
// answers 401 and the bubble stays away (the addendum of 2026-12-09).
// Opening the Osobní Prostředí's Launchpad makes that session; this does the
// same, once:
// - When his picture failed, the page asks only whether his origin is
//   reachable at all: a `no-cors` request without cookies to the gateway's
//   own `/signed-in`, answered before its admission. Any answer is opaque and
//   says nothing about a session; a network error means no tailnet, and then
//   nothing happens, so no page is lost to a browser error.
// - Reachable, the page goes top-level to his Osobní Prostředí's sign-in
//   start with `rd` this page; with the person's Lazurio session the issuer
//   answers at once and the person is back here, with Buddy.
// - Only right after the page loaded, before the person typed or clicked,
//   never in a frame, only on `lazurio.io`, never before Buddy's meeting, and
//   at most once in `buddySessionBounceMs` per site (`localStorage` of the
//   page's origin), so nothing typed is lost, no loop comes of a sign-in that
//   does not hold, and a Buddy whose own service is down costs one reload.

/** The gateway's page answered before its admission (Machines). */
export const buddyReachPath = "/signed-in";

/** The site's memory of the last bounce (`localStorage`). */
export const buddySessionBounceKey = "lazurio.buddy.session-bounce";

/** At most one bounce per site in this time. */
export const buddySessionBounceMs = 10 * 60 * 1000;

/** How long the page waits for his origin to answer. */
export const buddySessionAnswerMs = 3_000;

/** The sign-in start of Buddy's own Osobní Prostředí, on its bare hostname,
 * or null for anything but Buddy's origin. */
export function buddySignInOf(buddyOrigin: string): string | null {
  if (!isShellBuddyOrigin(buddyOrigin)) return null;
  const environment = environmentIdOf(buddyOrigin);
  return environment === null
    ? null
    : `https://${environment}.lazurio.io/oauth2/start`;
}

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
  /** The browser's `fetch`. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** This site's memory, or null. */
  memory: Store | null;
  now: () => number;
  /** A top-level navigation. */
  go: (url: string) => void;
  /** At most `buddySessionAnswerMs` for the answer. */
  timeout?: number;
}>;

/** What became of the check, for the tests and the page's debug line. */
export type BuddySessionOutcome = "bounced" | "unreachable" | "not-now";

/** Whether `href` is an https page on `lazurio.io`, Buddy's own site. */
const sameSiteAsBuddy = (href: string): boolean => {
  try {
    const url = new URL(href);
    return url.protocol === "https:" && url.hostname.endsWith(".lazurio.io");
  } catch {
    return false;
  }
};

/** Asks whether Buddy's origin is reachable and, if so, sends the page
 * top-level through his sign-in and back, if now is the moment for it. */
export async function checkBuddySession(
  seams: BuddySessionSeams,
): Promise<BuddySessionOutcome> {
  const signIn = buddySignInOf(seams.origin);
  // Without the site's memory there is no guard against a loop: no bounce.
  // Only from a page on `lazurio.io`, same-site with Buddy's origin: from
  // another site (an Application on `lazurio.app`, B5) the browser sends no
  // cookie of his gateway, so the bounce would not bring him.
  if (
    signIn === null ||
    !seams.topLevel ||
    !sameSiteAsBuddy(seams.href) ||
    seams.memory === null
  )
    return "not-now";
  const last = (() => {
    try {
      return Number(seams.memory?.getItem(buddySessionBounceKey) ?? "0");
    } catch {
      return 0;
    }
  })();
  if (Number.isFinite(last) && seams.now() - last < buddySessionBounceMs)
    return "not-now";
  try {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      seams.timeout ?? buddySessionAnswerMs,
    );
    try {
      // Opaque whatever the gateway answers; only a network error tells.
      await seams.fetch(`${seams.origin}${buddyReachPath}`, {
        mode: "no-cors",
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return "unreachable";
  }
  if (seams.interacted()) return "not-now";
  try {
    seams.memory.setItem(buddySessionBounceKey, String(seams.now()));
  } catch {
    return "not-now";
  }
  seams.go(buddySessionBounce(signIn, seams.href));
  return "bounced";
}
