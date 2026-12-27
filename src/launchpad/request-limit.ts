// How long the page waits for an answer (#1610). A connection that dies
// without an error (a network change, a sleeping laptop) leaves a request
// waiting for as long as the system keeps it, often many minutes, and the
// page with it. The bounds only end such a wait; none may end a request the
// Launchpad still works on.

/** The reads that recover the page. The server never extends their idle
 * deadline (Bun's ten seconds), so an answer that has not begun within it
 * never comes; the rest is for a slow line. */
export const quickReadMs = 15_000;

/** Every other request. The longest the server lets one work in silence is
 * eleven minutes (`server.timeout`: installing or updating a tool, preparing
 * an app); after it the server has ended it too. */
export const longestRequestMs = 12 * 60_000;

const quickReads: ReadonlySet<string> = new Set([
  "/.lazurio/shell.json",
  "/api/catalog",
  "/api/entry",
  "/api/profile",
  "/api/update/status",
]);

export const requestLimitMs = (path: string): number =>
  quickReads.has(path) ? quickReadMs : longestRequestMs;

/** Ends the request to `path`, its body included, once its bound is over. */
export const requestLimit = (path: string): AbortSignal =>
  AbortSignal.timeout(requestLimitMs(path));
