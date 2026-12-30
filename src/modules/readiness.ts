import { dirname, join } from "node:path";
import { inspectCheckoutDirectory } from "../folder/owned-directory";
import { readCheckoutJson } from "../providers/owned-json";
import { parseModuleManifest } from "./manifest";
import {
  planDeclaredApplication,
  readModuleApplication,
} from "./read-application";
import {
  committedTree,
  declaration,
  declarationText,
  sourceReader,
  type TreeEntry,
} from "./readiness-git";
import { hostRuntimeRefusals } from "./readiness-host";

/** Whether a Module is ready as an Application (decision 0249, issue #423):
 * the static half of the check, read from the checkout without running
 * anything or using the network. The runtime half is the Module's own
 * contract tests in its CI over `@lazurio/module-kit` testing helpers, which
 * this check asks for; the live probe of a deployed Application's gateway and
 * the release evidence of the Organization's release mode belong to the
 * rollout. It measures and reports and changes nothing (decision 0173): an
 * agent fixes the findings in the Module. */

export type Generation = "V0" | "V1" | "V2" | "V3" | "V4";
export type Verdict =
  | "no-application"
  | "not-ready"
  | "ready-for-trial"
  | "ready-for-live";

/** `blocker`: the Application cannot run from this Module. `live`: it may run
 * as a trial, not for people's real work, or the evidence for live use could
 * not be read. */
export type FindingLevel = "blocker" | "live";

export type Finding = Readonly<{
  id: string;
  level: FindingLevel;
  message: string;
  /** With `source-incomplete`: every place the check could not read or
   * decide. The message names the first five. */
  places?: readonly string[];
}>;

/** What the application host must support before this Module can run there.
 * Not a defect of the Module: it does not lower the Module's own verdict, and
 * a rollout checks it against the host it deploys to. */
export type HostCondition = Readonly<{
  id: "static-app" | "data-sibling" | "api-sibling";
  detail: string;
}>;

/** What the Module would have to change to move to another space unchanged:
 * from a Personalspace into an Organization, or between Organizations (root
 * decision 0261; Module Standard, Portability between spaces, MS-20). Not a
 * defect where the Module runs now: it does not lower the verdict. Only
 * markers found in the code that runs count; none found is no proof. */
export type PortabilityNote = Readonly<{
  id: "portability-owner" | "portability-address" | "portability-sibling";
  detail: string;
}>;

/** The Bun the app pins is not the one it runs on in this Environment (root
 * decision 0267). Not a defect: it lowers no verdict. The pin names the Bun
 * its production version is built and run with, so what was tried here was
 * not that one. */
export type BunWarning = Readonly<{ id: "bun-differs"; detail: string }>;

export type Readiness = Readonly<{
  schema_version: "lazurio.module-readiness.v1";
  module: string | null;
  app: string | null;
  generation: Generation | null;
  verdict: Verdict;
  findings: readonly Finding[];
  hostConditions: readonly HostCondition[];
  portability: readonly PortabilityNote[];
  /** Only where an Environment's own Bun is there to compare with. */
  warnings: readonly BunWarning[];
}>;

/** Everything the assessment needs, read once from the checkout. */
export type ReadinessInput = Readonly<{
  manifest: unknown;
  /** Null when the Module declares no app or its manifest does not parse. */
  app: Readonly<{
    package: string;
    /** Why the selected app could not be read as the start path reads it;
     * nothing else of the app is read then. */
    declarationError: string | null;
    pkg: Readonly<Record<string, unknown>> | null;
    /** Concatenated source text of the app (bounded), for markers only. */
    source: string;
    /** The same, without tests, fixtures, scripts, skills and docs: only what
     * runs, for markers whose presence in a test would be no evidence. */
    runtimeSource: string;
    environment: readonly { kind: string; location: string }[];
    /** Files of the code that runs that were not read: over the limits, or
     * Git could not read them. */
    runtimeSkipped: readonly string[];
    /** Committed source files that were not read (over a limit, or Git
     * failed); a marker missing from `source` is then unknown, not absent. */
    sourceSkipped: readonly string[];
    server: boolean;
    staticBuild: boolean;
    healthPaths: readonly string[];
    slots: readonly string[];
  }> | null;
  /** Regular files committed at HEAD in the Module (never the index or the
   * working directory), relative to its root; null when Git
   * could not say (no repository, Git missing). */
  tracked: readonly string[] | null;
  workflows: readonly string[];
}>;

const MODULE_KIT_FLOOR = [0, 3, 0] as const;

function dependencies(pkg: Readonly<Record<string, unknown>> | null) {
  const all: Record<string, string> = {};
  for (const key of ["dependencies", "devDependencies"]) {
    const value = pkg?.[key];
    if (value && typeof value === "object" && !Array.isArray(value))
      for (const [name, spec] of Object.entries(value))
        if (typeof spec === "string") all[name] = spec;
  }
  return all;
}

/** The version a dependency spec names: `github:…#v0.3.0`, `^0.3.0`, `0.3.0`. */
export function specVersion(spec: string): [number, number, number] | null {
  const match = /(?:#v?|^[~^]?v?)(\d+)\.(\d+)\.(\d+)(?:$|[-+])/.exec(spec);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function atLeast(
  version: readonly number[],
  floor: readonly number[],
): boolean {
  for (let index = 0; index < floor.length; index++) {
    const a = version[index] ?? 0;
    const b = floor[index] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

/** Where the data are (decision 0249). The data layer wins over the
 * directory, because a Module created before the generation rule may keep an
 * app with data in `app/v1` or `app/v2` (Module Standard, App generations);
 * otherwise the directory `app/v<N>/` names it. A data layer reached through
 * a wrapper is still caught by its directory. */
export function generationOf(input: ReadinessInput): Generation {
  if (input.app === null) return "V0";
  const deps = dependencies(input.app.pkg);
  const directory = /^app\/v([1-4])\//.exec(input.app.package)?.[1];
  if ("mysql2" in deps || directory === "4") return "V4";
  if ("@lazurio/repository-db" in deps || directory === "3") return "V3";
  const tracked = input.tracked ?? [];
  if (directory === "2" || tracked.some((file) => file.startsWith("data/v2/")))
    return "V2";
  return "V1";
}

export function assessReadiness(input: ReadinessInput): Readiness {
  const findings: Finding[] = [];
  const hostConditions: HostCondition[] = [];
  const add = (
    id: string,
    level: FindingLevel,
    message: string,
    places?: readonly string[],
  ) =>
    findings.push(
      Object.freeze({
        id,
        level,
        message,
        ...(places ? { places: Object.freeze(places) } : {}),
      }),
    );
  let moduleId: string | null = null;
  let company: string | null = null;
  let ports: readonly number[] = [];
  let apps: readonly string[] | null = null;
  let application = true;
  let trial = false;
  try {
    const manifest = parseModuleManifest(input.manifest);
    moduleId = manifest.id;
    company = manifest.company;
    ports = manifest.port_leases.map((lease) => lease.port);
    apps = manifest.apps;
    application = manifest.application;
    trial = manifest.trial;
  } catch (error) {
    add(
      "manifest-invalid",
      "blocker",
      `lazurio.module.json does not parse: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (apps === null && findings.length === 0)
    add(
      "apps-undeclared",
      "blocker",
      "lazurio.module.json must declare apps explicitly (an empty list for a Module without an app).",
    );
  if (apps !== null && apps.length === 0)
    return finish(moduleId, null, "V0", [], [], "no-application");
  const app = input.app;
  // What ties the app to its space is noted for every app that is read, a
  // tool of the Environment included: MS-20 holds for every Module.
  const portability = () =>
    app === null || moduleId === null || company === null
      ? []
      : portabilityNotes({
          source: app.runtimeSource,
          module: moduleId,
          company,
          ports,
          slots: app.slots,
        });
  // A tool of the Environment says so itself and never becomes an
  // Application: its tile keeps opening STAGING (decision 0249, addendum of
  // 2026-11-22).
  if (findings.length === 0 && !application)
    return finish(
      moduleId,
      app?.package ?? null,
      app === null ? null : generationOf(input),
      [],
      [],
      "no-application",
      portability(),
    );
  if (findings.length > 0 || app === null)
    return finish(moduleId, null, null, findings, hostConditions);
  // Nothing else of an app the start path refuses is read or judged.
  if (app.declarationError !== null) {
    add(
      "declaration-invalid",
      "blocker",
      `The app's declaration is refused by the start path: ${app.declarationError}`,
    );
    return finish(moduleId, app.package, null, findings, hostConditions);
  }
  const generation = generationOf(input);
  // A trial is the time before the hand-over of the writing, which only a V3
  // Module has: in V4 no Environment writes production data (0249, addendum
  // of 2026-12-09), and V1 and V2 write nothing to hand over.
  if (trial && generation !== "V3")
    add(
      "trial-not-v3",
      "blocker",
      `application: "trial" holds only for a V3 Module (repository-db) before the hand-over of its writing; this app is ${generation}. Remove the field.`,
    );
  const appDir = dirname(app.package);
  const inApp = (name: string) => (appDir === "." ? name : `${appDir}/${name}`);
  // The built version (decision F58): an own server, or a static build.
  if (!app.server && !app.staticBuild)
    add(
      "built-version-missing",
      "blocker",
      "The app runs only its development script: declare start_script (own server) or build_output (static build) in lazurio.runtime.",
    );
  // Data behind a store need a server of the App's own: all access to the
  // data runs there (profile app-data), and so do /mcp and the page tools.
  if ((generation === "V3" || generation === "V4") && !app.server)
    add(
      "data-without-server",
      "blocker",
      "The app keeps records (V3 or V4) but has no server of its own: declare start_script with a Bun.serve server that holds the data port, /mcp and the page tools, and serves the built interface.",
    );
  // What the application host refuses in the declaration beyond the start
  // path (HumanAndMachine-ai/Machines apps-runtime.py `runtime()`, copied in
  // readiness-host.ts). An app with no built version is already refused
  // above, and a static build with records by data-without-server.
  if (app.server || app.staticBuild)
    for (const refusal of hostRuntimeRefusals(app.pkg, generation))
      if (
        refusal.code !== "apps-application-static-writer" ||
        !findings.some((item) => item.id === "data-without-server")
      )
        add(
          "host-refuses",
          "blocker",
          `The application host refuses this declaration (${refusal.code}): ${refusal.reason}.`,
        );
  if (app.staticBuild && !app.server)
    hostConditions.push(
      Object.freeze({
        id: "static-app",
        detail:
          "A static build: the application host must serve static Applications.",
      }),
    );
  // Deep health: a server's health answers whether it can serve, not just
  // that the process listens.
  if (app.server && app.healthPaths.some((path) => path === "/"))
    add(
      "health-shallow",
      "blocker",
      "The server's health path is /: give it its own path that returns 503 until the app's data are open.",
    );
  const pin = app.pkg?.packageManager;
  if (typeof pin !== "string" || !/^bun@\d+\.\d+\.\d+$/.test(pin))
    add(
      "bun-pin",
      "blocker",
      'package.json must pin Bun exactly in packageManager ("bun@x.y.z").',
    );
  // A marker found in the source counts; a missing one counts as absent only
  // when the whole committed source was read. Otherwise it is unknown.
  const sourceKnown = input.tracked !== null && app.sourceSkipped.length === 0;
  const unknownMarkers: { name: string; level: FindingLevel }[] = [];
  const lacks = (marker: RegExp, name: string, level: FindingLevel) => {
    if (marker.test(app.source)) return false;
    if (!sourceKnown) unknownMarkers.push({ name, level });
    return sourceKnown;
  };
  if (app.server) {
    const kit = dependencies(app.pkg)["@lazurio/module-kit"];
    const version = kit === undefined ? null : specVersion(kit);
    if (version === null || !atLeast(version, MODULE_KIT_FLOOR))
      add(
        "module-kit",
        "blocker",
        `The server needs @lazurio/module-kit ${MODULE_KIT_FLOOR.join(".")} or newer (found ${kit ?? "none"}).`,
      );
    if (lacks(/\bapp_?[Aa]ccess\s*\(/, "appAccess", "blocker"))
      add(
        "app-access",
        "blocker",
        "The server never calls appAccess of @lazurio/module-kit: it must check the application role on every request.",
      );
  }
  if (
    (generation === "V3" || generation === "V4") &&
    lacks(
      /LAZURIO_RUNTIME_DATA_WRITER|\bdataWriter\b/,
      "the writer rule",
      "blocker",
    )
  )
    add(
      "writer-guard",
      "blocker",
      "The app never reads LAZURIO_RUNTIME_DATA_WRITER: on the application host it writes only with true, and in a development version only for the entries local and environment.",
    );
  // What Git tracks: committed files, never the working directory.
  if (input.tracked === null)
    add(
      "git-unavailable",
      "live",
      "Git could not list the Module's committed files, so the lockfile, environment files and the markers in the source (appAccess, the writer rule, contract tests) were not checked.",
    );
  else {
    const tracked = input.tracked;
    if (
      !tracked.includes(inApp("bun.lock")) &&
      !tracked.includes(inApp("bun.lockb"))
    )
      add("lockfile", "blocker", "The app has no committed bun.lock.");
    const envFiles = tracked.filter(
      (file) =>
        /(^|\/)\.env[^/]*$/.test(file) && !/(^|\/)\.env\.example$/.test(file),
    );
    if (envFiles.length > 0)
      add(
        "env-file",
        "blocker",
        `Committed environment files (${envFiles.join(", ")}): secrets come from the vault, never from .env files.`,
      );
  }
  for (const slot of app.slots) {
    if (slot.endsWith("/db"))
      hostConditions.push(
        Object.freeze({
          id: "data-sibling",
          detail: `Reads the data of ${slot}: the application host must provide sibling data replicas.`,
        }),
      );
    else
      hostConditions.push(
        Object.freeze({
          id: "api-sibling",
          detail: `Calls the API of ${slot}: the application host must run API siblings.`,
        }),
      );
  }
  // What live use asks for beyond a trial. A release tag is not among them:
  // by default every checked merge to `main` is deployed (decision 0249), and
  // the rollout asks for an approved release where the Organization's mode
  // requires one.
  if (input.tracked !== null && input.workflows.length === 0)
    add(
      "ci-missing",
      "live",
      "The Module has no committed CI workflow in .github/workflows.",
    );
  if (
    app.server &&
    (generation === "V3" || generation === "V4") &&
    lacks(/@lazurio\/module-kit\/(?:tools\/)?testing/, "contract tests", "live")
  )
    add(
      "contract-tests",
      "live",
      "No contract tests over @lazurio/module-kit testing helpers (role list, refusal without a role or without the writer, deep health).",
    );
  // An app that stands on a person's Environment cannot run as an
  // Application until it is changed (decision 0249, addendum of 2026-11-22).
  // Found markers count; none found counts as none only when all of the
  // code that runs was read.
  const environment = app.environment.map((item) => item.kind);
  if (environment.length === 0 && input.tracked === null)
    // Without Git nothing of the source was read: the dependency is unknown,
    // and an unknown dependency keeps the app from PROD, a trial included.
    add(
      "source-incomplete",
      "blocker",
      "Git could not list the Module's committed files, so whether the app relies on a person's Environment is unknown.",
    );
  else if (app.runtimeSkipped.length > 0)
    unknownMarkers.push({
      name: "a dependency on a person's Environment",
      level: "blocker",
    });
  if (environment.length > 0)
    add(
      "environment-dependency",
      "blocker",
      `The app relies on a person's Environment (${environment.join(", ")}). Check ${app.environment.map((item) => `${item.kind} at ${displayPath(item.location)}`).join(", ")}. The application host has no such access, so PROD is blocked. Keep personal access with the agent, use a server secret for Organization access, a sibling for another Module or a read-only copy for files.`,
    );
  // Unknown evidence keeps the level of the requirement it stands for: an
  // unknown blocker-level marker blocks, an unknown live-only one does not.
  if (unknownMarkers.length > 0 && input.tracked !== null) {
    const level: FindingLevel = unknownMarkers.some(
      (item) => item.level === "blocker",
    )
      ? "blocker"
      : "live";
    const names = unknownMarkers.map((item) => item.name).join(", ");
    const unread = [...new Set([...app.runtimeSkipped, ...app.sourceSkipped])];
    const files = unread.slice(0, 5).map(displayPath).join(", ");
    add(
      "source-incomplete",
      level,
      `Cannot verify ${names}. Check ${files}${unread.length > 5 ? `, … (${unread.length} places, all of them under places in the --json output)` : ""}.`,
      unread,
    );
  }
  return finish(
    moduleId,
    app.package,
    generation,
    findings,
    hostConditions,
    undefined,
    portability(),
  );
}

// A committed name may contain a line break. Keep one line per CLI finding.
const displayPath = (value: string) => JSON.stringify(value).slice(1, -1);

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The slug a declared sibling slot names: `workspace/<slug>` or
 * `workspace/<slug>/db` in an Organization, `<slug>` or `<slug>/db` in a
 * Personalspace. Whether it is the data-only slot is the caller's. */
const siblingSlug = (slot: string) =>
  slot
    .split("/")
    .filter((part) => part !== "workspace" && part !== "db" && part !== "")
    .at(-1) ?? "";

/** What in the code that runs ties the Module to the space it lives in now
 * (Module Standard MS-20): its owner (`company`, a GitHub login or
 * Organization) in a repository path or a runtime id, an address or a port
 * written in, and a sibling read without a declaration. */
export function portabilityNotes(input: {
  source: string;
  module: string;
  company: string;
  ports: readonly number[];
  slots: readonly string[];
}): PortabilityNote[] {
  const notes: PortabilityNote[] = [];
  const found = (pattern: RegExp) => [
    ...new Set([...input.source.matchAll(pattern)].map((match) => match[0])),
  ];
  const owner = escaped(input.company);
  const module = escaped(input.module);
  const owners = found(
    new RegExp(
      `github\\.com[/:]${owner}/[A-Za-z0-9._-]+|["'\`]${owner}/${module}(?:-data)?(?=["'\`/#])|\\b(?:${owner}|personalspace)-${module}-v\\d+\\b`,
      "gi",
    ),
  );
  if (owners.length > 0)
    notes.push(
      Object.freeze({
        id: "portability-owner",
        detail: `The code that runs names the space it lives in (${owners.slice(0, 3).join(", ")}): moved into another space it would still point here. The owner stays only in the manifests and the data repository's settings, which a move rewrites.`,
      }),
    );
  const addresses = [
    ...found(
      /\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5}\b|\[::1\]:\d{2,5}\b/g,
    ),
    ...input.ports.flatMap((port) =>
      found(new RegExp(`(?<![\\d.])${port}(?![\\d.])`, "g")),
    ),
  ];
  if (addresses.length > 0)
    notes.push(
      Object.freeze({
        id: "portability-address",
        detail: `The code that runs writes an address or a port (${[...new Set(addresses)].slice(0, 3).join(", ")}): a move gives the Module another port. The App reads its host and port only from LAZURIO_RUNTIME_LISTENER_<ID>_* (module-kit endpoint and serveOptions), a sibling's only from LAZURIO_RUNTIME_SIBLING_<SLUG>_ORIGIN.`,
      }),
    );
  // A sibling's origin is passed only for its Module slot; its data are read
  // under either slot.
  const declared = new Set(input.slots.map(siblingSlug));
  const apis = new Set(
    input.slots.filter((slot) => !slot.endsWith("/db")).map(siblingSlug),
  );
  const undeclared = [
    ...found(/LAZURIO_RUNTIME_SIBLING_([A-Z0-9_]+)_ORIGIN/g).filter(
      (name) =>
        ![...apis].some(
          (slug) =>
            name ===
            `LAZURIO_RUNTIME_SIBLING_${slug.toUpperCase().replace(/-/g, "_")}_ORIGIN`,
        ),
    ),
    ...[
      ...input.source.matchAll(
        /["'`]\.\.\/([a-z0-9][a-z0-9-]*)\/(?:db|generated)\b/g,
      ),
    ]
      .filter((match) => !declared.has(match[1] ?? ""))
      .map((match) => match[0].slice(1)),
  ];
  if (undeclared.length > 0)
    notes.push(
      Object.freeze({
        id: "portability-sibling",
        detail: `The code that runs reads a sibling it does not declare (${[...new Set(undeclared)].slice(0, 3).join(", ")}): declare it in lazurio.runtime.required_module_slots, so that a move knows what the Module needs beside it.`,
      }),
    );
  return notes;
}

function finish(
  module: string | null,
  app: string | null,
  generation: Generation | null,
  findings: Finding[],
  hostConditions: HostCondition[],
  verdict?: Verdict,
  portability: PortabilityNote[] = [],
): Readiness {
  const judged: Verdict =
    verdict ??
    (findings.some((item) => item.level === "blocker")
      ? "not-ready"
      : findings.length > 0
        ? "ready-for-trial"
        : "ready-for-live");
  return Object.freeze({
    schema_version: "lazurio.module-readiness.v1",
    module,
    app,
    generation,
    verdict: judged,
    findings: Object.freeze(findings),
    hostConditions: Object.freeze(hostConditions),
    portability: Object.freeze(portability),
    warnings: Object.freeze([]),
  });
}

/** What to say when the app pins another Bun than the Environment's. */
export function bunWarnings(
  input: ReadinessInput,
  environmentBun: string | null,
): readonly BunWarning[] {
  const pin = input.app?.pkg?.packageManager;
  const pinned =
    typeof pin === "string"
      ? /^bun@(\d+\.\d+\.\d+)$/.exec(pin)?.[1]
      : undefined;
  if (pinned === undefined || environmentBun === null) return [];
  if (pinned === environmentBun) return [];
  return [
    Object.freeze({
      id: "bun-differs",
      detail: `package.json pins bun@${pinned}, which the production version runs on, while this Environment runs the app on ${environmentBun}. Set packageManager to "bun@${environmentBun}" (and @types/bun to ${environmentBun}), run bun install and commit both files.`,
    }),
  ];
}

// --- Reading the checkout -------------------------------------------------

const SOURCE = /\.(?:[cm]?[jt]sx?|py|astro)$/;
/** Files that do not run in the App: tests, fixtures, scripts, skills, docs. */
const NOT_RUNTIME =
  /(^|\/)(tests?|__tests__|__mocks__|e2e|fixtures?|test-support|testing|scripts|skills|docs?|seed|migrations)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.ts$/;

// Within an Astro pages tree, folders describe the public route. Keep
// applying the usual exclusions to the package containing that tree.
function sourceContext(path: string) {
  if (!path.endsWith(".astro")) return path;
  const pages = /(?:^|\/)src\/pages\//.exec(path);
  return pages ? path.slice(0, pages.index + pages[0].length) : path;
}

/** What only a person's Environment has, by kind, as markers in code that
 * runs: the person's GitHub sign-in, the Environment's Integrations, the
 * person's files and Folder, and the Organization's network. */
const ENVIRONMENT_MARKERS: ReadonlyArray<readonly [string, RegExp]> = [
  [
    "GitHub sign-in",
    /["'`]gh["'`]\s*[,\]]|\bgh\s+(?:api|pr|issue|repo|auth|release|run|search|workflow)\b|gh auth git-credential|\bhosts\.yml\b/,
  ],
  [
    "Integrations",
    /["'`](?:executor|composio|wacli|gogcli|neonctl)["'`]\s*[,\]]|\b(?:executor|composio|wacli|gogcli)\s+(?:call|execute|tools|send|auth|run|list|search)\b|\blazurio\s+integrations\b/,
  ],
  [
    "files",
    /\bos\.homedir\(|\bhomedir\(\)|process\.env\.HOME\b|Bun\.env\.HOME\b|["'`]~\/|\/organizations\/[A-Za-z]/,
  ],
  [
    "network",
    /\.tailnet\.|\b100\.64\.\d|\b[a-z0-9-]+\.[a-z0-9-]+\.[a-z0-9-]+\.lazurio\.io\b/,
  ],
];

/** The app's directory as a path prefix ("" for an app at the root). */
function appPrefix(appPackage: string): string {
  const appDir = dirname(appPackage);
  return appDir === "." ? "" : `${appDir}/`;
}

const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'`](\.{1,2}\/[^"'`]+)["'`]/g;
const EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
];

/** The file a relative import names among the Module's committed source
 * files; `ambiguous` for several inferred targets, `unknown` for a path
 * that leaves the Module or names a committed
 * symlink or submodule, which is never followed; null when it names no
 * source file (a stylesheet or other asset). */
function resolveImport(
  from: string,
  specifier: string,
  files: ReadonlySet<string>,
  irregular: ReadonlySet<string>,
): string | "unknown" | "ambiguous" | null {
  const parts = from.split("/").slice(0, -1);
  // A raw asset import still has to stay inside the Module and avoid links.
  const path = specifier.replace(/\?raw$/, "");
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length === 0) return "unknown";
      parts.pop();
    } else parts.push(segment);
    if (irregular.has(parts.join("/"))) return "unknown";
  }
  const base = parts.join("/");
  // An exact filename needs no inference. Otherwise more than one
  // possible source requires the bundler's resolution policy.
  if (files.has(base)) return base;
  let match: string | undefined;
  const stem = base.replace(/\.[cm]?[jt]sx?$/, "");
  for (const candidate of [
    ...EXTENSIONS.map((extension) => `${stem}${extension}`),
    ...EXTENSIONS.map((extension) => `${base}/index${extension}`),
  ]) {
    if (irregular.has(candidate)) return "unknown";
    if (!files.has(candidate)) continue;
    if (match) return "ambiguous";
    match = candidate;
  }
  if (match) return match;
  return /\.(?:css|scss|less|svg|png|jpe?g|gif|webp|ico|woff2?|json|md|txt|html)$/i.test(
    base,
  )
    ? null
    : "unknown";
}

/** Resolve what an Astro page imports by a name that the `paths` of the app's
 * own `tsconfig.json` define, as Astro does. Only the committed JSON is read:
 * no `extends`, no bundler configuration. Patterns that lead to different
 * files, or list fallbacks, stay unresolved, so no precedence is assumed. */
async function pathAliases(
  directory: string,
  tree: readonly TreeEntry[],
  prefix: string,
) {
  const path = `${prefix}tsconfig.json`;
  let options: { baseUrl?: unknown; paths?: unknown } | undefined;
  try {
    const text = await declarationText(directory, tree, path);
    const { parseConfigFileTextToJson } = (await import("typescript")).default;
    const { config, error } = parseConfigFileTextToJson(path, text);
    if (!error) options = config?.compilerOptions;
  } catch {
    // Without a readable file the import stays unresolved.
  }
  const base = options?.baseUrl ?? ".";
  const patterns = Object.entries(options?.paths ?? {});
  return (
    specifier: string,
    files: ReadonlySet<string>,
    irregular: ReadonlySet<string>,
  ) => {
    const found = new Set<string | null>();
    for (const [pattern, targets] of patterns) {
      const [head = "", tail] = pattern.split("*");
      if (
        tail === undefined
          ? specifier !== pattern
          : specifier.length < head.length + tail.length ||
            !specifier.startsWith(head) ||
            !specifier.endsWith(tail)
      )
        continue;
      const rest = specifier.slice(
        head.length,
        specifier.length - (tail?.length ?? 0),
      );
      const target =
        Array.isArray(targets) && targets.length === 1 && targets[0];
      if (
        typeof target !== "string" ||
        typeof base !== "string" ||
        [base, target].some((part) => /^(?:[\\/]|[a-z]:)/i.test(part))
      )
        return "unknown";
      found.add(
        resolveImport(
          path,
          `./${base}/${target.replace("*", () => rest)}`,
          files,
          irregular,
        ),
      );
    }
    const [target] = found;
    return found.size === 1 && target !== undefined ? target : "unknown";
  };
}

/** Read runtime roots and each wave of imports before spending the rest
 * of the same budget on optional evidence such as contract tests. */
async function readSources(
  directory: string,
  tree: readonly TreeEntry[],
  prefix: string,
) {
  const { inspectSyntax, isRegExp, sourceLine } = await import(
    "./readiness-syntax"
  );
  const { catalogReader } = await import("./readiness-catalog");
  const catalogs = catalogReader();
  const pageCode = new Map<string, string>();
  const reader = sourceReader(directory);
  const sources = new Map(
    tree
      .filter((e) => e.regular && SOURCE.test(e.path))
      .map((e) => [e.path, e]),
  );
  const irregular = new Set(tree.filter((e) => !e.regular).map((e) => e.path));
  const app = [...sources.values()].filter(
    (e) => e.path.startsWith(prefix) && !SKIPPED.test(sourceContext(e.path)),
  );
  const roots = app
    .filter(
      (e) => !NOT_RUNTIME.test(sourceContext(e.path.slice(prefix.length))),
    )
    .map((e) => e.path);
  // Preserve the existing runtime traversal, including imported helpers.
  // Additional page roots still take priority over supplementary files.
  const runtime = new Set(roots.filter((path) => !path.endsWith(".astro")));
  const pages = roots.filter((path) => path.endsWith(".astro"));
  // A page may reach an already scanned helper. Retain its local edges
  // so an unresolved alias there is independent of traversal order.
  const pageInputs = new Set<string>();
  const edges = new Map<string, string[]>();
  const aliases = new Map<string, number>();
  const paths = new Set(sources.keys());
  const unknown = new Set<string>();
  for (const path of irregular) {
    if (
      path.startsWith(prefix) &&
      SOURCE.test(path) &&
      !SKIPPED.test(sourceContext(path)) &&
      !NOT_RUNTIME.test(sourceContext(path.slice(prefix.length)))
    )
      unknown.add(`${path} (not a regular Git file)`);
  }
  const locations = new Map<string, string>();
  type Scan = ReturnType<typeof inspectSyntax>;
  const scans: { path: string; scan: Scan }[] = [];
  const scripts: {
    path: string;
    name: string;
    line: number;
    frontmatter: Scan | undefined;
  }[] = [];
  const named: { path: string; specifier: string; line: number; scan: Scan }[] =
    [];
  let aliasTarget: Awaited<ReturnType<typeof pathAliases>> | undefined;
  let queue = [...runtime];
  type ConstantValue = Parameters<typeof isRegExp>[0];
  async function readScript(value: ConstantValue, source: Scan) {
    const { constantScript } = await import("./readiness-page");
    const script = constantScript(value, source.isGlobal);
    if (!script) return false;
    const path = source.file.fileName;
    const line = sourceLine(source.file, value.getStart());
    const scan = inspectSyntax(path, script.code, ENVIRONMENT_MARKERS, line);
    for (const [kind, line] of scan.dependencies)
      if (!locations.has(kind)) locations.set(kind, `${path}:${line}`);
    for (const reason of scan.unknown) unknown.add(`${path} (${reason})`);
    for (const [site] of scan.importSites.values())
      if (site)
        unknown.add(
          `${path} (unresolved inline import at line ${sourceLine(scan.file, site.getStart())})`,
        );
    catalogs.add(`${path}\0${value.pos}`, scan);
    return script.complete(scan.file);
  }
  function reach(path: string, target: string, scan?: Scan, specifier = "") {
    const local = edges.get(path) ?? [];
    local.push(target);
    edges.set(path, local);
    if (scan) catalogs.connect(target, scan, specifier);
    if (runtime.has(target)) return;
    runtime.add(target);
    queue.push(target);
  }
  while (queue.length || pages.length) {
    if (!queue.length) {
      for (const page of pages) {
        if (runtime.has(page)) continue;
        runtime.add(page);
        queue.push(page);
      }
      pages.length = 0;
    }
    await reader.read(queue.map((path) => sources.get(path) as TreeEntry));
    const wave = queue;
    queue = [];
    for (const path of wave) {
      const text = reader.files.get(path);
      if (text === undefined) {
        unknown.add(`${path} (${reader.skipped.get(path)})`);
        continue;
      }
      if (path.endsWith(".astro")) pageInputs.add(path);
      function follow(
        imports: Iterable<string>,
        scan?: ReturnType<typeof inspectSyntax>,
        kind = "source",
        firstLine = 1,
      ) {
        for (const specifier of imports) {
          const site = scan?.importSites.get(specifier)?.[0];
          const line =
            site && scan ? sourceLine(scan.file, site.getStart()) : firstLine;
          if (kind === "inline") {
            // Unprocessed imports resolve against the browser URL, not this component.
            unknown.add(`${path} (unresolved inline import at line ${line})`);
            continue;
          }
          if (/^(?:\/|file:|[a-z]:[\\/]|\.{1,2}\\)/i.test(specifier)) {
            unknown.add(`${path} (import outside the Module)`);
            continue;
          }
          if (!/^\.{1,2}(?:\/|$)/.test(specifier)) {
            const alias = /^[@~#]\//.test(specifier);
            const page =
              kind === "processed" || (kind === "frontmatter" && alias);
            if (page && scan) named.push({ path, specifier, line, scan });
            else if (alias) aliases.set(path, line);
            continue;
          }
          const target = resolveImport(path, specifier, paths, irregular);
          if (target === "ambiguous")
            unknown.add(
              `${path} (ambiguous relative import at line ${line}: multiple source files match)`,
            );
          else if (target === "unknown" || (kind === "src" && target === null))
            unknown.add(
              `${path} → ${specifier.split(/[?#]/, 1)[0]} (unresolved or outside the Module)`,
            );
          else if (target !== null) reach(path, target, scan, specifier);
        }
      }
      if (path.endsWith(".py")) {
        for (const kind of environmentDependencies(text))
          locations.set(kind, path);
        follow(new Set([...text.matchAll(IMPORT)].map((m) => m[1] as string)));
        continue;
      }
      try {
        const page = path.endsWith(".astro");
        const blocks = page
          ? (await import("./readiness-page")).pageScripts(text, (reason) =>
              unknown.add(`${path} (${reason})`),
            )
          : [{ code: text, line: 1, kind: "source" }];
        if (page) pageCode.set(path, blocks.map((b) => b.code).join("\n"));
        let frontmatter: Scan | undefined;
        for (const [index, block] of blocks.entries()) {
          if (block.kind === "constant") {
            const { code: name, line } = block;
            scripts.push({ path, name, line, frontmatter });
            continue;
          }
          if (block.kind === "src") {
            follow([block.code], undefined, block.kind, block.line);
            continue;
          }
          const scan = inspectSyntax(
            path,
            block.code,
            ENVIRONMENT_MARKERS,
            block.line,
          );
          if (block.kind === "frontmatter") frontmatter = scan;
          scans.push({ path, scan });
          for (const [kind, line] of scan.dependencies)
            if (!locations.has(kind)) locations.set(kind, `${path}:${line}`);
          for (const reason of scan.unknown) unknown.add(`${path} (${reason})`);
          // Blocks have distinct scopes. A Git path cannot contain a NUL.
          catalogs.add(page ? `${path}\0${index}` : path, scan);
          follow(scan.importSites.keys(), scan, block.kind, block.line);
        }
      } catch {
        unknown.add(`${path} (cannot parse source)`);
      }
    }
    if (queue.length || pages.length || !named.length) continue;
    aliasTarget ??= await pathAliases(directory, tree, prefix);
    for (const { path, specifier, line, scan } of named.splice(0)) {
      const target = aliasTarget(specifier, paths, irregular);
      if (target === "unknown" || target === "ambiguous")
        unknown.add(`${path} (unresolved page import at line ${line})`);
      else if (target !== null) reach(path, target, scan, specifier);
    }
  }
  // Every file is read now, so an imported constant can be looked up.
  for (const { path, scan } of scans)
    for (const { name, reason } of scan.importedPatterns) {
      const found = catalogs.importedConstant(name);
      if (!found || !isRegExp(found.value, found.scan.isGlobal))
        unknown.add(`${path} (${reason})`);
    }
  // A script kept in a constant is inspected once, where it is written, like
  // the body of any other inline script.
  const read = new Map<ConstantValue, boolean>();
  for (const { path, name, line, frontmatter } of scripts) {
    const found = frontmatter && catalogs.pageConstant(frontmatter, name);
    if (found && !read.has(found.value))
      read.set(
        found.value,
        await readScript(found.value, found.scan).catch(() => false),
      );
    if (!found || !read.get(found.value))
      unknown.add(`${path} (cannot determine page script at line ${line})`);
  }
  if (aliases.size) {
    for (const path of pageInputs) {
      const line = aliases.get(path);
      if (line) unknown.add(`${path} (unresolved page import at line ${line})`);
      for (const target of edges.get(path) ?? []) pageInputs.add(target);
    }
  }
  catalogs.finish(locations, unknown);
  await reader.read(app.filter((e) => !runtime.has(e.path)));
  return {
    source: app
      .filter((e) => !e.path.endsWith(".astro"))
      .map((e) => reader.files.get(e.path) ?? "")
      .join("\n"),
    sourceSkipped: app
      .filter((e) => reader.skipped.has(e.path))
      .map((e) => `${e.path} (${reader.skipped.get(e.path)})`),
    runtimeSource: [...runtime]
      .map((path) => pageCode.get(path) ?? reader.files.get(path) ?? "")
      .join("\n"),
    runtimeSkipped: [...unknown],
    environment: ENVIRONMENT_MARKERS.map(([kind]) => kind)
      .filter((kind) => locations.has(kind))
      .map((kind) => ({ kind, location: locations.get(kind) as string })),
  };
}

/** The kinds of a person's Environment an app's running code relies on. */
export function environmentDependencies(source: string): string[] {
  return ENVIRONMENT_MARKERS.filter(([, pattern]) => pattern.test(source)).map(
    ([kind]) => kind,
  );
}
const SKIPPED =
  /(^|\/)(node_modules|dist|build|\.astro|\.next|\.turbo|coverage|\.venv|__pycache__)\//;
export async function readReadinessInput(
  moduleDirectory: string,
  requestedPackage?: string,
): Promise<ReadinessInput> {
  await inspectCheckoutDirectory(moduleDirectory);
  const tree = await committedTree(moduleDirectory);
  let manifest: unknown = null;
  try {
    manifest = tree
      ? await declaration(moduleDirectory, tree, "lazurio.module.json")
      : await readCheckoutJson(join(moduleDirectory, "lazurio.module.json"));
  } catch {
    // An unreadable manifest is reported as one that does not parse.
    manifest = null;
  }

  // Regular files only: a symlink or a submodule is no committed file.
  const tracked =
    tree?.filter((entry) => entry.regular).map((entry) => entry.path) ?? null;
  const workflows = (tracked ?? []).filter((file) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file),
  );
  let declared: readonly string[] = [];
  let selected: string | null = null;
  try {
    const parsed = parseModuleManifest(manifest);
    declared = parsed.apps ?? [];
    if (declared.length > 0) selected = requestedPackage ?? parsed.default_app;
  } catch {
    selected = null;
  }
  if (selected === null)
    return Object.freeze({ manifest, app: null, tracked, workflows });
  const refused = (reason: string) =>
    Object.freeze({
      manifest,
      app: Object.freeze({
        package: selected,
        declarationError: reason,
        pkg: null,
        source: "",
        runtimeSource: "",
        environment: [],
        runtimeSkipped: [],
        sourceSkipped: [],
        server: false,
        staticBuild: false,
        healthPaths: [],
        slots: [],
      }),
      tracked,
      workflows,
    });
  // Check selection before looking up any package. The committed and
  // working-tree readers share the start path's declaration validation.
  if (!declared.includes(selected)) return refused("app-not-declared");
  let plan: Awaited<ReturnType<typeof readModuleApplication>>;
  let pkg: Record<string, unknown>;
  try {
    if (tree) {
      const value = await declaration(moduleDirectory, tree, selected);
      if (!value || typeof value !== "object" || Array.isArray(value))
        return refused("Declaration object required");
      pkg = value as Record<string, unknown>;
      plan = planDeclaredApplication(manifest, selected, pkg);
    } else {
      // Preserve declaration diagnostics without Git. No runtime can pass.
      plan = await readModuleApplication(moduleDirectory, selected);
      pkg = (await readCheckoutJson(join(moduleDirectory, selected))) as Record<
        string,
        unknown
      >;
    }
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  }
  if (plan.kind !== "declared-runtime-plan") return refused("App not selected");
  const declaredSlots = plan.runtime.optional.required_module_slots;
  const evidence = await readSources(
    moduleDirectory,
    tree ?? [],
    appPrefix(selected),
  );
  return Object.freeze({
    manifest,
    app: Object.freeze({
      package: selected,
      declarationError: null,
      pkg,
      ...evidence,
      server: plan.runtime.server !== null,
      staticBuild: plan.runtime.static !== null,
      healthPaths: plan.listeners.flatMap((listener) =>
        listener.health.kind === "http" && "path" in listener.health
          ? [String(listener.health.path)]
          : [],
      ),
      slots: Array.isArray(declaredSlots) ? declaredSlots : [],
    }),
    tracked,
    workflows,
  });
}
