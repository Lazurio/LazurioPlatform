import { readFile, stat, statfs } from "node:fs/promises";
import { readBootClock } from "../browser/contract/node";
import type { TabFacts, TabOpener } from "../browser/contract/platform";
import {
  type BootTime,
  browserViewUrl,
  environmentIdOf,
  isStrip,
  launchpadStrip,
  navigableAddress,
  newTabFrameAncestors,
  stripAppOf,
  targetIdOf,
} from "../browser/contract/pure";
import type { BrowserEntry } from "../browser/units";
import type { MachineEntry } from "../folder/machine-binding";
import { ownDataValue, stateFields } from "../folder/state-fields";
import {
  createServiceManagerProcess,
  type ServiceManagerProcess,
} from "../modules/service-manager-process";
import type { Catalog } from "../organizations/catalog";
import { isHttpsOrigin, moduleOrigin } from "./hosted-entry";
import { BodyTooLarge, readJsonBody } from "./json-body";
import {
  HolderFull,
  type LaunchpadHolder,
  launchpadLabel,
  readHolderLabel,
} from "./new-tab/holder";
import {
  closeTab,
  type HubRefusal,
  listTabs,
  openTab,
  restoreTab,
} from "./new-tab/hub-client";
import {
  type EnvironmentCpu,
  type EnvironmentDisk,
  readEnvironmentCpu,
  readEnvironmentDisk,
  type SystemSeams,
} from "./new-tab/machine";
import {
  type EnvironmentMemory,
  readEnvironmentMemory,
} from "./new-tab/memory";
import type { ModuleUnit } from "./new-tab/modules";

// Nová karta's reads and writes on the Launchpad (decision F47 points 4 and
// 6-8), behind the admission of every `/api/*` route (the local token, or the
// gateway's session and same origin for a write):
//
//   GET  /api/new-tab/overview   {hub, tabs, memory, disk, cpu, modules}
//   POST /api/new-tab/open       {url, strip?}   201 {tab, view}
//   POST /api/new-tab/hold       {tab}           200 {held: true}
//   POST /api/new-tab/release    {tab}           200 {released: true}
//   POST /api/new-tab/close      {tab}           202 {closing, left}
//   POST /api/new-tab/restore    {tab}           200 {restored: true}
//
// Only where the entry routes the Environment browser's view (`entry.browser`);
// elsewhere, a workstation among them, every path answers 404 `no-browser`.
// The tabs, their opening, closing and Vrátit are the view's hub's (F47 point
// 6), which the Launchpad asks on loopback; the memory and the running Modules
// are the Launchpad's own reading; the holds of the Launchpad are its holder
// file, which the overview reports as the Launchpad last wrote it, never as
// the hub last read it. Zastavit is the Module's existing stop.

/** Where the overview and the actions read and write: this account's runtime
 * directory (the holder files and the hub's list of live tabs), its service
 * manager, `/proc` and the boot clock. Trusted composition, never HTTP input;
 * tests supply their own. */
export type NewTabHost = Readonly<{
  runtimeDirectory: string | undefined;
  /** Null off Linux or without the runtime directory. */
  run: ServiceManagerProcess | null;
  readFile: (path: string) => Promise<string>;
  bootClock: () => Promise<BootTime | null>;
  /** One line of the Launchpad's journal: what happened, never a value. */
  log: (event: string) => void;
  /** The disk and the processor (machine.ts); absent or null off Linux. */
  system?: SystemSeams | null;
}>;

export function processNewTabHost(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
): NewTabHost {
  const runtimeDirectory = env.XDG_RUNTIME_DIR;
  return Object.freeze({
    runtimeDirectory,
    run:
      platform === "linux" && runtimeDirectory?.startsWith("/") === true
        ? createServiceManagerProcess(runtimeDirectory)
        : null,
    readFile: (path: string) => readFile(path, "utf8"),
    bootClock: () => readBootClock(),
    log: (event: string) =>
      console.log(JSON.stringify({ scope: "new-tab", event })),
    system:
      platform === "linux"
        ? Object.freeze({
            volume: async (path: string) => {
              const [space, node] = await Promise.all([
                statfs(path),
                stat(path),
              ]);
              return {
                device: Number(node.dev),
                total: Number(space.blocks) * Number(space.bsize),
                free: Number(space.bavail) * Number(space.bsize),
              };
            },
            home: env.HOME?.startsWith("/") === true ? env.HOME : null,
          })
        : null,
  });
}

/** Who opened a tab, as Přehled names them: an agent by its app, from its
 * agent-browser session, with a T3 Code thread's title from its holder file;
 * a person never by name (F11, admission is not identity); a page by its
 * tab; nothing for an opener nobody knows, an agent's session of another
 * app included. */
export type TabOpenerName =
  | Readonly<{ app: "t3code"; thread: string | null }>
  | Readonly<{ app: "codex" | "claude" }>
  | Readonly<{ person: true }>
  | Readonly<{ page: string }>
  | Readonly<Record<string, never>>;

export type OverviewTab = TabFacts & Readonly<{ who: TabOpenerName }>;

/** A running Module: its memory, and what it runs (decision F58): its
 * development server, or a static app's build of `commit`. */
export type OverviewModule = ModuleUnit &
  Readonly<{
    memory: number | null;
    mode: "dev" | "built";
    commit?: string;
    source: "main";
  }>;

export type NewTabOverview = Readonly<{
  /** The hub answered; while it does not, `tabs` is null and Nová karta
   * says so and asks again. */
  hub: "connected" | "unreachable";
  tabs: readonly OverviewTab[] | null;
  memory: EnvironmentMemory;
  /** The root's space (and the home folder's on another file system);
   * null off Linux or when it cannot be read. */
  disk: EnvironmentDisk | null;
  /** The processor's 5-minute load in percent of its cores, the cores and
   * the load; null off Linux. */
  cpu: EnvironmentCpu | null;
  /** Null when which Modules run is not known. */
  modules: readonly OverviewModule[] | null;
}>;

/** The origins of this Environment's Module apps, each exactly as the
 * gateway serves it (`moduleOrigin` of the entry's module origin rule), for
 * every Module of `catalog` with a default app, the Personalspace's
 * included; only origins of the Launchpad's own base host, each once. An
 * id the gateway serves nothing for is left out. Never a wildcard: CSP's
 * `https://*.<base>.lazurio.io` admits names at any depth below `<base>`,
 * an Organization's Environment whose label equals a personal slug
 * included. */
export function moduleAppOrigins(
  catalog: Catalog,
  entry: Pick<MachineEntry, "externalOrigin" | "moduleOriginTemplate">,
): readonly string[] {
  const own = environmentIdOf(entry.externalOrigin);
  if (own === null) return [];
  const origins = new Set<string>();
  for (const group of [
    ...catalog.organizations,
    ...(catalog.personalspace === undefined ? [] : [catalog.personalspace]),
  ])
    for (const module of group.modules) {
      if (module.defaultApp === null) continue;
      try {
        const origin = moduleOrigin(entry.moduleOriginTemplate, module.module);
        if (environmentIdOf(origin) === own) origins.add(origin);
      } catch {}
    }
  return Object.freeze([...origins].sort());
}

/** The headers the page `/new-tab` adds behind the gateway (F47 point 1):
 * only the Environment's own apps may frame Nová karta, `apps` (the
 * Launchpad itself, also `'self'`), `chat` and `automate`, from the recorded
 * entry, as present, and Buddy GEN4's window, whose shared T3 Code places
 * Nová karta in its right panel there (Lazurio/LazurioPlatform#1128); and
 * its type is not sniffed. With Buddy GEN4, also this Environment's Module
 * apps (`modules`, from `moduleAppOrigins`): they host Buddy's bubble too,
 * and `frame-ancestors` checks every ancestor, the Module's page at the top
 * of Buddy's window included. No other page of the Launchpad changes its
 * headers. */
export function newTabPageHeaders(
  entry: Pick<
    MachineEntry,
    | "externalOrigin"
    | "t3codeOrigin"
    | "mausbotOrigin"
    | "buddyOrigin"
    | "buddyFolder"
  >,
  modules: readonly string[] = [],
): Readonly<Record<string, string>> {
  // Buddy GEN4 records his folder (`buddyGeneration`).
  const buddy =
    entry.buddyFolder !== undefined && entry.buddyOrigin !== undefined
      ? entry.buddyOrigin
      : null;
  const own = environmentIdOf(entry.externalOrigin);
  const origins = [
    entry.externalOrigin,
    entry.t3codeOrigin,
    ...(entry.mausbotOrigin === undefined ? [] : [entry.mausbotOrigin]),
    ...(buddy === null ? [] : [buddy]),
    // Only exact origins of this Environment, whatever a caller passes.
    ...(buddy === null || own === null
      ? []
      : modules.filter(
          (origin) => isHttpsOrigin(origin) && environmentIdOf(origin) === own,
        )),
  ];
  return Object.freeze({
    "Content-Security-Policy": `frame-ancestors ${newTabFrameAncestors(origins)}`,
    "X-Content-Type-Options": "nosniff",
  });
}

function nameOpener(
  opener: TabOpener,
  thread: (session: string) => string | null,
): TabOpenerName {
  switch (opener.kind) {
    case "view":
    case "new-tab":
      return { person: true };
    case "page":
      return { page: opener.openerId };
    case "agent":
      // By the registry of prefixes (decision F50 point 2); a session of
      // another app, or one named by hand, names nobody.
      switch (stripAppOf(opener.session)) {
        case "t3code":
          return { app: "t3code", thread: thread(opener.session) };
        case "codex":
          return { app: "codex" };
        case "claude":
          return { app: "claude" };
        default:
          return {};
      }
    default:
      return {};
  }
}

const refusalStatus: Readonly<Record<HubRefusal["reason"], number>> = {
  "hub-unreachable": 503,
  "not-found": 404,
  "nothing-to-restore": 409,
  "invalid-request": 400,
};

export function createNewTabRoutes(
  input: Readonly<{
    /** The view's entry; undefined where the Environment has no browser. */
    browser: BrowserEntry | undefined;
    /** The Launchpad's holder file; null without a runtime directory. */
    holder: LaunchpadHolder | null;
    host: NewTabHost;
    /** The running Modules (`runningModules`); null when not known. */
    modules: () => Promise<readonly ModuleUnit[] | null>;
    /** What a running Module was started as (decision F58): its build, or
     * its development script. None: every Module is shown as `dev`. */
    served?:
      | ((module: ModuleUnit) => Promise<Readonly<{
          mode: "built" | "dev";
          commit: string | null;
        }> | null>)
      | undefined;
    headers: Readonly<Record<string, string>>;
    /** This Environment's wall clock, the one the hub's deadline is on;
     * tests supply their own. */
    now?: () => number;
  }>,
) {
  const now = input.now ?? Date.now;
  const response = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: input.headers });
  const refusal = (refused: HubRefusal) =>
    response({ error: refused.reason }, refusalStatus[refused.reason]);

  /** One POST body with exactly these keys (and these optional ones). */
  async function body(
    request: Request,
    required: readonly string[],
    optional: readonly string[] = [],
  ): Promise<Record<string, unknown> | Response> {
    if (request.method !== "POST")
      return response({ error: "method-not-allowed" }, 405);
    if (request.headers.get("content-type") !== "application/json")
      return response({ error: "invalid-content-type" }, 415);
    try {
      const value = await readJsonBody(request);
      const present = optional.filter(
        (key) => ownDataValue(value, key) !== undefined,
      );
      return stateFields(value, [...required, ...present]);
    } catch (error) {
      if (error instanceof BodyTooLarge)
        return response({ error: "body-too-large" }, 413);
      return response({ error: "invalid-request" }, 400);
    }
  }

  /** `{tab}`: one target id, upper case. */
  async function tabBody(request: Request): Promise<string | Response> {
    const value = await body(request, ["tab"]);
    if (value instanceof Response) return value;
    return targetIdOf(value.tab) ?? response({ error: "invalid-tab" }, 400);
  }

  /** The Launchpad's hold, recorded before the answer. */
  async function hold(tab: string): Promise<Response | null> {
    try {
      await input.holder?.hold(tab);
      return null;
    } catch (error) {
      if (error instanceof HolderFull)
        return response({ error: "too-many-tabs" }, 409);
      input.host.log("hold-failed");
      return response({ error: "hold-failed" }, 500);
    }
  }

  async function overview(browser: BrowserEntry): Promise<NewTabOverview> {
    const system = input.host.system ?? null;
    const [listed, measured, disk, cpu] = await Promise.all([
      listTabs(browser, { heap: true }),
      (async () => {
        const running = await input.modules().catch(() => null);
        const reading = await readEnvironmentMemory(
          input.host,
          running?.map((module) => module.unit) ?? null,
        );
        return { running, reading };
      })(),
      readEnvironmentDisk(system).catch(() => null),
      readEnvironmentCpu(input.host.readFile, system).catch(() => null),
    ]);
    let tabs: OverviewTab[] | null = null;
    if (listed.kind === "tabs") {
      // A T3 Code thread is named by the title its server writes as its
      // holder file's label, whether or not that file holds the tab.
      const sessions = [
        ...new Set(
          listed.tabs.flatMap((tab) =>
            tab.opener.kind === "agent" &&
            stripAppOf(tab.opener.session) === "t3code"
              ? [tab.opener.session]
              : [],
          ),
        ),
      ];
      const titles = new Map(
        await Promise.all(
          sessions.map(
            async (session) =>
              [
                session,
                await readHolderLabel(
                  input.host.runtimeDirectory,
                  session,
                  input.host.readFile,
                ),
              ] as const,
          ),
        ),
      );
      // The Launchpad's hold as its holder last wrote it: the hub reads the
      // file again only once it sees it change, so its holders may lag a
      // hold or a release this route just answered (F47 point 9's addendum
      // of 2026-10-12: the Launchpad's strip shows the tabs it holds).
      const own = input.holder === null ? null : new Set(input.holder.tabs());
      tabs = listed.tabs.map((tab) => ({
        ...tab,
        holders:
          own === null
            ? tab.holders
            : [
                ...tab.holders.filter((hold) => hold.strip !== launchpadStrip),
                ...(own.has(tab.id)
                  ? [{ strip: launchpadStrip, label: launchpadLabel }]
                  : []),
              ],
        who: nameOpener(tab.opener, (session) => titles.get(session) ?? null),
      }));
    }
    const { running, reading } = measured;
    return {
      hub: listed.kind === "tabs" ? "connected" : "unreachable",
      tabs,
      memory: reading.memory,
      disk,
      cpu,
      modules:
        running === null
          ? null
          : await Promise.all(
              running.map(async (module) => {
                // A static app runs its build of a commit (decision F58);
                // every other Module its development script. Every Module
                // runs from its own checkout (`main`): a worktree's run comes
                // later (DEV-6656 task 918).
                const served = await input.served?.(module).catch(() => null);
                return {
                  ...module,
                  memory: reading.units.get(module.unit) ?? null,
                  mode: served?.mode ?? ("dev" as const),
                  ...(served?.mode === "built" && served.commit !== null
                    ? { commit: served.commit }
                    : {}),
                  source: "main" as const,
                };
              }),
            ),
    };
  }

  return Object.freeze({
    handles: (path: string) =>
      path === "/api/new-tab" || path.startsWith("/api/new-tab/"),
    async handle(
      request: Request,
      url: URL,
      extend: (seconds: number) => void,
    ): Promise<Response> {
      const browser = input.browser;
      if (browser === undefined) return response({ error: "no-browser" }, 404);
      switch (url.pathname) {
        case "/api/new-tab/overview": {
          if (request.method !== "GET")
            return response({ error: "method-not-allowed" }, 405);
          if ([...url.searchParams.keys()].length > 0)
            return response({ error: "invalid-query" }, 400);
          extend(30);
          return response(await overview(browser));
        }
        case "/api/new-tab/open": {
          const value = await body(request, ["url"], ["strip"]);
          if (value instanceof Response) return value;
          const strip = value.strip ?? null;
          const address =
            typeof value.url === "string" ? navigableAddress(value.url) : null;
          if (address === null || (strip !== null && !isStrip(strip)))
            return response({ error: "invalid-request" }, 400);
          if (strip === launchpadStrip && input.holder === null)
            return response({ error: "holder-unavailable" }, 503);
          extend(30);
          const opened = await openTab(browser, address, strip);
          if (opened.kind !== "opened") return refusal(opened);
          // The Launchpad's hold first (F47 point 8). Should it fail, the
          // new tab is one nobody has held yet, which the hub ends unless
          // it is viewed (F47 point 5).
          if (strip === launchpadStrip) {
            const failed = await hold(opened.tab);
            if (failed !== null) return failed;
          }
          return response(
            {
              tab: opened.tab,
              view: browserViewUrl(browser.origin, opened.tab),
            },
            201,
          );
        }
        case "/api/new-tab/hold": {
          // A page's new tab the person viewed in the Launchpad (F47 point
          // 4): held only while the hub lists it.
          const tab = await tabBody(request);
          if (tab instanceof Response) return tab;
          if (input.holder === null)
            return response({ error: "holder-unavailable" }, 503);
          extend(30);
          const listed = await listTabs(browser, { heap: false });
          if (listed.kind !== "tabs") return refusal(listed);
          if (!listed.tabs.some((known) => known.id === tab))
            return response({ error: "not-found" }, 404);
          return (await hold(tab)) ?? response({ held: true });
        }
        case "/api/new-tab/release": {
          // × in the Launchpad's strip lets go of the Launchpad's hold only
          // (F47 point 9's addendum of 2026-10-12); the hub ends the tab once
          // nothing else holds or views it and no agent works in it. Without
          // the hub: a tab it no longer lists is released all the same.
          const tab = await tabBody(request);
          if (tab instanceof Response) return tab;
          if (input.holder === null)
            return response({ error: "holder-unavailable" }, 503);
          extend(30);
          try {
            await input.holder.release(tab);
          } catch {
            input.host.log("release-failed");
            return response({ error: "release-failed" }, 500);
          }
          return response({ released: true });
        }
        case "/api/new-tab/close": {
          const tab = await tabBody(request);
          if (tab instanceof Response) return tab;
          extend(30);
          const closed = await closeTab(browser, tab);
          // The deadline is on this Environment's clock, the page's
          // browser may keep another: `left` is what the grace has left
          // now, which the page counts on its own clock (F47 point 6).
          return closed.kind === "closing"
            ? response(
                {
                  closing: closed.closing,
                  left: Math.max(0, Date.parse(closed.closing) - now()),
                },
                202,
              )
            : refusal(closed);
        }
        case "/api/new-tab/restore": {
          const tab = await tabBody(request);
          if (tab instanceof Response) return tab;
          extend(30);
          const restored = await restoreTab(browser, tab);
          return restored.kind === "restored"
            ? response({ restored: true })
            : refusal(restored);
        }
        default:
          return response({ error: "not-found" }, 404);
      }
    },
  });
}
