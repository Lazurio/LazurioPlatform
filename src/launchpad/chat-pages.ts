import { parseUrlPath, placeOfPath, placePrefix } from "../files/rules";
import { type SettingsSectionName, stepUrl } from "../shell/screen-protocol";
import { pageRoute, routePath, type SettingsSection } from "./routes";

// Where the Launchpad's own pages are in Lazurio Chat (F36's addendum of
// 2026-12-29): a saved, sent or agent-written address of a page that Chat
// has too opens it there. Pure; server.ts asks it only where the handover
// permits Chat's left panel, and only while Chat answers.

/** The section of Chat's Settings that does what the Launchpad's does; null
 * for one that is elsewhere: Nástroje are in Connections, and Recovery stays
 * here, for when Chat does not run. */
const sections: Readonly<Record<SettingsSection, SettingsSectionName | null>> =
  {
    start: "start",
    general: "agents",
    communication: "agents",
    machine: "environment",
    buddy: "environment",
    connections: "devices",
    ssh: "devices",
    tools: null,
    recovery: null,
  };

const screen = (name: "apps" | "files" | "connections", at = "") =>
  `/lazurio/${name}${at === "" ? "" : `?at=${encodeURIComponent(at)}`}`;
const settings = (section: SettingsSectionName) =>
  `/settings/lazurio/${section}`;

/** Where what the Launchpad shows at `pathname` is with Chat at the origin
 * `chat`: an address of Chat, or the step page that does the one thing the
 * old page is for. Null where the Launchpad's page stays: Chat has nothing as
 * exact, or the address is unknown. */
export function chatPageOf(pathname: string, chat: string): string | null {
  const page = pageOf(pathname);
  return page === null || page.startsWith("/step/") ? page : chat + page;
}

function pageOf(pathname: string): string | null {
  const files = placeOfPath(pathname);
  if (files !== null) {
    const parsed = parseUrlPath(files.rest);
    if (!("segments" in parsed)) return null;
    // A place of Files begins as the address of the Downloads does; in the
    // Documents it is the path alone (`spotOf`, apps/web).
    const root = files.place === "downloads" ? [placePrefix.downloads] : [];
    return screen("files", [...root, ...parsed.segments].join("/"));
  }
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/settings") return settings("environment");
  const route = pageRoute(path);
  switch (route.view) {
    case "home":
      return path === "/" ? screen("apps") : null;
    case "organization":
      return screen("apps");
    case "module":
    case "repository":
    case "guest":
      return screen("apps", `app/${routePath(route).slice("/o/".length)}`);
    case "marketplace":
      // One offer has a place there only with whom it is for.
      return route.offer === undefined ? screen("apps", "templates") : null;
    case "integrations":
      if (route.form !== undefined)
        return stepUrl(
          "connections",
          route.form.server === null ? "server" : `server/${route.form.server}`,
        );
      return screen(
        "connections",
        route.app === undefined ? "" : `app/${route.app}`,
      );
    case "vault":
      return route.request === undefined
        ? settings("vault")
        : stepUrl("settings", `vault/request/${route.request}`);
    case "settings": {
      if (path !== routePath(route)) return null;
      if (route.section === "tools") return screen("connections", "tools");
      const section = sections[route.section];
      return section === null ? null : settings(section);
    }
    default:
      return null;
  }
}

/** Whether the request opens the page a whole tab asks for: a browser's
 * navigation, not a frame's. An address with a query
 * asks the page for something (`ownPage`) and stays. So does Lazurio App,
 * which knows an Environment by its Launchpad's page. Where the navigation
 * came from decides nothing: through the offline guide's worker every one
 * is the Launchpad's own (`same-origin`). */
export function opensPage(
  request: Pick<Request, "method" | "headers">,
  search: string,
): boolean {
  const { headers } = request;
  return (
    request.method === "GET" &&
    search === "" &&
    headers.get("sec-fetch-mode") === "navigate" &&
    ["document", "empty"].includes(headers.get("sec-fetch-dest") ?? "") &&
    !/\bLazurioApp\//.test(headers.get("user-agent") ?? "")
  );
}
