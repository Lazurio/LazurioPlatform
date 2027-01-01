// How Lazurio App names itself to the pages it shows: the token
// `LazurioApp/<version>` in its User-Agent. Only what a page looks like may
// depend on it, never what a person may do: any client can send it.

/** Every token of a User-Agent that names Lazurio App; none in a browser. */
export const lazurioAppTokens = (userAgent: string): string[] =>
  userAgent.split(/\s+/).filter((part) => /\bLazurioApp\b/i.test(part));

/** Whether the Lazurio App that shows this page carries a direct sign-in of an
 * Integration to the computer's own browser and back (app-return.ts). Only
 * what the page offers depends on it: the app proves itself by taking the
 * sign-in over, and one nobody takes over ends. */
export const appCarriesSignIns = (userAgent: string): boolean =>
  /(?:^|\s)LazurioIntegrationReturn\/1(?:\s|$)/.test(userAgent);

/** Whether a request comes from Lazurio App, of any version. */
export const fromLazurioApp = (request: Pick<Request, "headers">): boolean =>
  lazurioAppTokens(request.headers.get("user-agent") ?? "").length > 0;
