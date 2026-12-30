import { type PageRoute, pageRoute } from "@lazurio/platform/launchpad/routes";

// Where one application's page is in the screen Apps: the Launchpad's own
// name of it, so what is there is decided in one place (`catalogSelection`).

const launchpads = "/o/";
const ours = "app/";

/** The place of what a page of the Launchpad is about; null for a page that
 * is not one of an application: a repository's on GitHub, or none. */
export const appAt = (page: string | null): string | null =>
  page?.startsWith(launchpads)
    ? `${ours}${page.slice(launchpads.length)}`
    : null;

export type AppRoute = Extract<
  PageRoute,
  { view: "module" } | { view: "repository" } | { view: "guest" }
>;

/** What a place asks for; null for none of them. */
export function appRoute(at: string): AppRoute | null {
  if (!at.startsWith(ours)) return null;
  const route = pageRoute(`${launchpads}${at.slice(ours.length)}`);
  return route.view === "module" ||
    route.view === "repository" ||
    route.view === "guest"
    ? route
    : null;
}
