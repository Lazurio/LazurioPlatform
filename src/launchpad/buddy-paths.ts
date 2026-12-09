// The paths of Buddy's routes (decisions F63 and F65; Buddy GEN3's sign-in routes left with him): one list for the
// server's routes (buddy-routes.ts) and the page (buddy-client.ts), which
// imports nothing of the server.

export const buddyRoutePaths = Object.freeze({
  read: "/api/buddy",
  persona: "/api/buddy/persona",
});
