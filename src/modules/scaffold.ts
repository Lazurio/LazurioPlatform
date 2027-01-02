import { createHash } from "node:crypto";
import { posix } from "node:path";
import { personalspaceName } from "../organizations/personalspace";
import { rootApplicationPaths } from "../organizations/repository-slots";
import readinessJobTemplate from "./readiness-job.yml.tmpl" with {
  type: "text",
};

// The single generator of a new Lazurio Module (decision F52; root decision
// 0171, addendum of 2026-10-13, point 3): a pure plan of the module's files,
// its slot in `modules.manifest.json` and its port lease. `lazurio module
// create` writes it; nothing here reads or writes anything. The caller reads
// the templates, the manifest and the leases it can see, and decides where
// the plan goes.
//
// Ported from HumanAndMachines/Lazurio `lazurio/module-scaffold-lib.mjs` at
// a5615be0: the same stacks, slug rules, placeholder engine, tree hash, port
// choice and slot insert, with the same refusal codes. What differs: the
// personal form (`owner.kind: "personal"`: `company` is the person's login,
// the slot is private to its owner, the `_personal` layer replaces the
// module's AGENTS.md), the gateway's labels among the reserved slugs, English
// messages, and the taken ports given as numbers. Provenance of the templates
// and every change to them: `src/modules/templates/README.md`.

export const scaffoldLeaseId = "main";
export const scaffoldListenerId = "app";

/** The App directory a new module is born in. The App generation names the
 * data layer for every module (Matěj, 2026-11-03; decision F69, point 8):
 * `app/v1` has no data of its own, `app/v3` keeps its records in
 * repository-db (`--data`). The templates are written under `app/v1/`; the
 * plan writes them to this directory. */
export const scaffoldAppDirectory = (data: boolean): "app/v1" | "app/v3" =>
  data ? "app/v3" : "app/v1";

/** Where the templates keep the App's files. */
const templateAppDirectory = "app/v1";

/** The release of the stack profiles a new module is born in
 * (`docs/stack-profiles.md`, decision F69). The templates' exact pins are this
 * release's; changing one is a new release of the profiles, never a quiet
 * bump. */
export const stackProfilesRelease = "2027.06";

/** The versions a new module pins besides Bun, which is the one this Lazurio
 * carries (`carriedBun`, root decision 0267; `@types/bun` follows it): the
 * module kit, uv, and the
 * one released repository-db a module with data depends on (`--data`; the
 * Module Standard: one released tag, `MS-10`), all from the stack profiles. */
export const defaultScaffoldVersions = Object.freeze({
  moduleKit: "0.10.0",
  uv: "0.11.6",
  repositoryDb: "3.4.0",
});

/** The released `lazurio` whose `module readiness` a new module's CI runs as
 * the check run `lazurio-readiness`, which the application host requires on
 * the commit it deploys (docs/module-readiness.md, "The check run
 * lazurio-readiness"). The SHA-256 is of that release's `lazurio-linux-x64`
 * (its `manifest.json`), so the job runs only the binary reviewed here. Move
 * both together, in a pull request of their own, when the readiness rules
 * change. */
export const scaffoldReadinessLazurio = Object.freeze({
  version: "0.1.37",
  linuxX64Sha256:
    "7f5dfbd454b1ef2f8cb858661253481bdf7b8996403eb062fad615c9e8e0736e",
});

/** The stacks whose freshly generated Module is ready-for-live, and only
 * these get the job lazurio-readiness in their check.yml: in any other the
 * job would fail every pull request until its template is fixed (#1481).
 * Add a stack here in the same pull request that makes it ready-for-live;
 * tests/module-readiness-check.test.ts checks both lists against the
 * readiness of a generated Module. */
export const scaffoldReadinessStacks: readonly string[] = Object.freeze([
  "vite-react",
  "vite-react --data",
  "astro",
  "astro-starlight",
]);

/** The job lazurio-readiness of a Module's check.yml with the pinned
 * release (`src/modules/readiness-job.yml.tmpl`); docs/module-readiness.md shows
 * the same job for an existing Module. */
export function scaffoldReadinessJob(): string {
  return readinessJobTemplate
    .replaceAll("{{lazurio_version}}", scaffoldReadinessLazurio.version)
    .replaceAll(
      "{{lazurio_linux_x64_sha256}}",
      scaffoldReadinessLazurio.linuxX64Sha256,
    );
}

/** The schema library of a module with data (`--data`): Zod is the one
 * source of the shape of its records (profile `app-data`,
 * `docs/stack-profiles.md`). */
export const scaffoldZodVersion = "4.6.7";

/** The data generation a new module's data repository starts on: its branch
 * (repository-db: a major generation is a Git branch). */
export const dataBranch = "v3";

/** The schema version a new module's data starts with, `<slug>-data`. */
export const dataSchemaVersion = "0.1.0";

export type PortPool = Readonly<{ start: number; end: number }>;

/** The reserved range of personal leases (root decision 0171, addendum of
 * 2026-10-13, point 2; decision F52): the `module_port_pool` a
 * Personalspace's `modules.manifest.json` declares, and no Organization's
 * pool ever uses. 100 ports, the size of an Organization's pool; below every
 * Organization pool on record (they start at 24000 and grow upward), clear of
 * the Environment's own ports (`environmentPorts`) and below every operating
 * system's ephemeral range (Linux from 32768, macOS and Windows from 49152),
 * so an outgoing connection never holds one. */
export const personalModulePortPool: PortPool = Object.freeze({
  start: 23_000,
  end: 23_099,
});

/** The Environment's own ports, never a module's lease: the gateway's TLS and
 * sign-in proxy (443, 4180), the Launchpad (20000), T3 Code (3773), Lazurio
 * MausBot and its webhook receiver (4102, 4103), the Environment browser's
 * view and its DevTools port (4848, 9222), Executor (4789) and a
 * workstation's resident Launchpad (4174). */
export const environmentPorts: readonly number[] = Object.freeze([
  443, 3773, 4102, 4103, 4174, 4180, 4789, 4848, 9222, 20_000,
]);

/** The stack profiles (`docs/stack-profiles.md`): which exact tools a
 * module of a kind is built with. A stack without TypeScript has none. */
export type StackProfile = "content" | "app" | "app-data" | "app-database";

type StackSpec = Readonly<{
  layers: readonly string[];
  toolchain: "bun" | "uv" | null;
  category: string;
  profile: StackProfile | null;
}>;

const stacks = {
  "vite-react": {
    layers: ["_common", "_bun", "vite-react"],
    toolchain: "bun",
    category: "application",
    profile: "app",
  },
  astro: {
    layers: ["_common", "_bun", "astro"],
    toolchain: "bun",
    category: "publishing",
    profile: "content",
  },
  "astro-starlight": {
    layers: ["_common", "_bun", "astro-starlight"],
    toolchain: "bun",
    category: "knowledge",
    profile: "content",
  },
  "bun-service": {
    layers: ["_common", "_bun", "bun-service"],
    toolchain: "bun",
    category: "engineering",
    profile: "app",
  },
  "python-uv": {
    layers: ["_common", "python-uv"],
    toolchain: "uv",
    category: "engineering",
    profile: null,
  },
  none: {
    layers: ["_common", "none"],
    toolchain: null,
    category: "workspace",
    profile: null,
  },
} as const satisfies Record<string, StackSpec>;

export type ModuleStack = keyof typeof stacks;

export const moduleScaffoldStacks = Object.freeze(
  Object.keys(stacks),
) as readonly ModuleStack[];

/** The stack profile a new module of `stack` is born in: with data
 * (`--data`), an app's profile is `app-data`, and a content stack keeps
 * `content` with the data layer of `app-data` (repository-db and Zod). */
export function moduleStackProfile(
  stack: ModuleStack,
  data = false,
): StackProfile | null {
  const profile: StackProfile | null = stacks[stack].profile;
  return data && profile === "app" ? "app-data" : profile;
}

/** Where a stack profile is published: its section of
 * `docs/stack-profiles.md` in this public repository. */
export function stackProfileUrl(profile: StackProfile): string {
  return `https://github.com/Lazurio/LazurioPlatform/blob/main/docs/stack-profiles.md#${profile}`;
}

/** The layer a personal module gets last, over its stack's layers. */
export const personalLayer = "_personal";

/** The layer a module with data (`--data`) gets over its stack's: the Zod
 * schemas of its collections, the validation of its data that `check` runs
 * (`validate:data`) and its test, and the empty `seed/`. */
export const dataLayer = "_data";

/** The layer a module with data gets over a stack whose app is otherwise a
 * static build: its own server, so the data, the tools for agents and the
 * built interface run in one process (profile `app-data`; Module Standard,
 * Applications of an Organization). Only `vite-react` for now: an Astro
 * stack's development run is `astro dev`, which cannot hold the data in the
 * same process; until that is solved its readiness says
 * `data-without-server`. */
export const dataServerLayer = "_data_server";

/** Static stacks that get their own server with data. */
const staticBuildStacks: readonly string[] = ["vite-react"];

/** Every template layer directory under `src/modules/templates/`. */
export const moduleScaffoldLayers: readonly string[] = Object.freeze([
  ...new Set([
    ...Object.values(stacks).flatMap(
      (stack): readonly string[] => stack.layers,
    ),
    dataLayer,
    dataServerLayer,
    personalLayer,
  ]),
]);

/** Slugs a workspace module never takes: the boundaries of an Organization
 * and of the Folder (the root's list), and the labels the gateway of a
 * Remote Environment keeps for itself (`M:workloads/workspace-vm/gateway.ts`
 * and `gateway-catalog.py`: its roster applications and `RESERVED`), since a
 * module's hostname is its slug. */
export const reservedModuleSlugs: readonly string[] = Object.freeze([
  "productionspace",
  "personalspace",
  "mission-control",
  "mission-control-data",
  "launchpad",
  "design-system",
  "infra",
  "workspace",
  "modules",
  "organizations",
  "t3code",
  "mausbot",
  "mausbot-webhook",
  "browser",
  "oauth2",
  "api",
  "well-known",
]);

const slugPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const slugMaxLength = 50;
const teamPattern = /^(?!productionspace$)[a-z0-9][a-z0-9-]*$/;
const organizationPattern = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
// GitHub's own rule: 1–39 characters, letters, digits and hyphens, never a
// hyphen first or last (the Personalspace template's `isValidGitHubLogin`).
const githubLoginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const runtimeIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const versionPattern = /^\d+\.\d+\.\d+$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: a display name refuses control characters.
const displayNameForbidden = /["\\<>{}`\u0000-\u001f\u007f]/;
const displayNameMaxLength = 80;
const placeholder = /\{\{([A-Za-z0-9_]*)\}\}/g;

export type ModuleScaffoldCode =
  | "unknown_stack"
  | "invalid_slug"
  | "reserved_slug"
  | "invalid_display_name"
  | "invalid_team"
  | "unknown_team"
  | "teams_not_allowed"
  | "data_needs_bun_app"
  | "invalid_organization"
  | "invalid_owner"
  | "invalid_versions"
  | "slot_exists"
  | "pool_missing"
  | "pool_invalid"
  | "port_not_allowed"
  | "port_outside_pool"
  | "port_taken"
  | "pool_exhausted"
  | "template_invalid"
  | "manifest_invalid"
  | "manifest_insert_failed";

/** A refusal of the generator with a stable `code`. */
export class ModuleScaffoldError extends Error {
  readonly code: ModuleScaffoldCode;
  readonly action: string | undefined;
  constructor(code: ModuleScaffoldCode, message: string, action?: string) {
    super(message);
    this.name = "ModuleScaffoldError";
    this.code = code;
    this.action = action;
  }
}

/** Whose module it is: an Organization's (its slug, GitHub login and, when
 * known, its Teams), or a person's in their Personalspace (their login). */
export type ScaffoldOwner =
  | Readonly<{
      kind: "organization";
      slug: string;
      githubOrg: string;
      teams?: readonly string[] | null | undefined;
    }>
  | Readonly<{ kind: "personal"; login: string }>;

export type TemplateFile = Readonly<{
  path: string;
  content: string;
  mode?: string | undefined;
}>;

export type ScaffoldTemplates = Readonly<{
  layers: Readonly<Record<string, readonly TemplateFile[]>>;
}>;

export type ScaffoldVersions = Readonly<{
  bun: string;
  moduleKit: string;
  uv: string;
  /** Defaults to `defaultScaffoldVersions.repositoryDb`. */
  repositoryDb?: string;
}>;

export type ScaffoldLease = Readonly<{
  id: string;
  host: "127.0.0.1";
  port: number;
}>;

/** Where a new module is placed: an Organization's (or a Personalspace's)
 * `workspace/<slug>`, or one of an Organization's root-level application
 * slots (`rootApplicationPaths`: `mission-control`, `design-system`) at
 * `<slug>`, which only the Organization's root declares
 * (Lazurio/LazurioPlatform#1436). */
export type ModulePlacement = "workspace" | "root";

/** The slot of a new module in `modules.manifest.json`, in the order its
 * members are written. */
export type ModuleSlot = Readonly<{
  path: string;
  slug: string;
  space: ModulePlacement;
  teams?: readonly string[];
  category: string;
  default_access: "expected" | "private";
  required_roles: readonly string[];
  source_of_truth: "git-native";
  status: "active";
  notes: string;
  git: Readonly<{ url: string; branch: "main" }>;
}>;

/** The slot of a new module's data repository, `workspace/<slug>/db`, as an
 * Organization declares a repository-db mount (`repository_db_mount`), in the
 * order its members are written. */
export type DataSlot = Readonly<{
  path: string;
  slug: string;
  teams?: readonly string[];
  category: string;
  default_access: "expected" | "private";
  required_roles: readonly string[];
  source_of_truth: "repository-db:v3";
  status: "active";
  notes: string;
  materialization: "repository_db_mount";
  repository_db: Readonly<{
    repo: string;
    url: string;
    branch: typeof dataBranch;
    config: "repository-db.yaml";
    data_root: "data";
    profile: "repository-db-v3";
    app_writable_path_policy: "repository_db_publish_only";
  }>;
  git: Readonly<{ url: string; branch: typeof dataBranch }>;
}>;

/** A slot as `modules.manifest.json` declares it: a new module's
 * (`ModuleSlot`, `DataSlot`), or a declared root-level slot that a new
 * module founds, its own members kept. */
export type SlotDeclaration = Readonly<Record<string, unknown>> &
  Readonly<{ path: string }>;

/** A new module's data: its repository `<owner>/<slug>-data`, mounted as the
 * module's `db/` on `v3`, and the engine its app depends on. */
export type ScaffoldData = Readonly<{
  /** The repository's name, `<slug>-data`, of the module's owner. */
  repository: string;
  slot: DataSlot;
  /** The mount, relative to the module. */
  mount: "db";
  branch: typeof dataBranch;
  schemaName: string;
  schemaVersion: string;
  /** The app's dependency on repository-db. */
  engine: string;
}>;

export type ModuleScaffoldInput = Readonly<{
  owner: ScaffoldOwner;
  /** Lowercase kebab slug of the module and of its repository. */
  slug: unknown;
  stack: unknown;
  /** Defaults to the slug in sentence case. */
  displayName?: string | null | undefined;
  /** Team slugs for `module_slots[].teams`, an Organization's only. */
  teams?: readonly unknown[] | undefined;
  /** An explicit port of the pool; default `moduleScaffoldDefaultPort`. */
  port?: number | null | undefined;
  /** A data repository for the module (`--data`): a stack with a Bun app
   * only. */
  data?: boolean | undefined;
  /** Default `workspace`. `root`: an Organization's root-level application
   * slot, whose slug is one of `rootApplicationPaths`; its declared slots
   * are the caller's, which leaves them out of `existingSlots`. */
  placement?: ModulePlacement | undefined;
  pool: PortPool | null;
  /** The slots already declared, by the manifests the caller reads. */
  existingSlots: readonly unknown[];
  /** Every port the caller sees held: every lease it can read, and the
   * Environment's own ports. */
  takenPorts: Iterable<number>;
  templates: ScaffoldTemplates;
  versions: ScaffoldVersions;
}>;

export type ScaffoldFile = Readonly<{
  path: string;
  content: string;
  mode?: string;
}>;

export type ModuleScaffoldPlan = Readonly<{
  scope: "organization" | "personal";
  /** The Organization's slug, or the person's login. */
  owner: string;
  module: string;
  stack: ModuleStack;
  displayName: string;
  modulePath: string;
  files: readonly ScaffoldFile[];
  /** The App's directory (`app/v1`, or `app/v3` with data); null for a
   * module without an App. */
  appDirectory: string | null;
  /** The lockfile the install writes (`bun install`, `uv lock`), which a
   * pure plan cannot. */
  generatedByInstall: readonly string[];
  toolchain: "bun" | "uv" | null;
  slot: ModuleSlot;
  lease: ScaffoldLease | null;
  /** The module's data repository, with `data`; null otherwise. */
  data: ScaffoldData | null;
  treeHash: string;
  warnings: readonly string[];
}>;

/**
 * Plans a new module. Deterministic: the same input gives the same plan and
 * the same `treeHash`. Throws `ModuleScaffoldError` (see its codes);
 * `directory_exists` and the Git and branch refusals belong to the caller
 * that writes.
 */
export function planModuleScaffold(
  input: ModuleScaffoldInput,
): ModuleScaffoldPlan {
  const stack = assertStack(input.stack);
  const spec: StackSpec = stacks[stack];
  const placement = input.placement ?? "workspace";
  const slug = assertSlug(input.slug, placement);
  const displayName = normalizeDisplayName(input.displayName, slug);
  const owner = normalizeOwner(input.owner);
  if (placement === "root" && owner.kind !== "organization")
    throw new ModuleScaffoldError(
      "invalid_owner",
      "Only an Organization has root-level application slots.",
    );
  const modulePath = placement === "root" ? slug : `workspace/${slug}`;
  const teams = normalizeTeams(input.teams ?? [], owner);
  const pinned = normalizeVersions(input.versions);
  const data = input.data === true;
  if (data && spec.toolchain !== "bun")
    throw new ModuleScaffoldError(
      "data_needs_bun_app",
      `The stack ${stack} has no Bun app; a module's data in repository-db is read by a TypeScript app.`,
      "Choose vite-react, astro, astro-starlight or bun-service for a module with data, or leave out --data.",
    );
  assertSlotFree(slug, input.existingSlots);
  if (data) assertSlotFree(`${slug}-data`, input.existingSlots);
  const pool = normalizePool(input.pool);
  // A person's module leases only from the reserved personal range, whatever
  // pool its caller read (decision F52, root 0171's addendum of 2026-10-13).
  if (
    owner.kind === "personal" &&
    pool !== null &&
    (pool.start < personalModulePortPool.start ||
      pool.end > personalModulePortPool.end)
  )
    throw new ModuleScaffoldError(
      "pool_invalid",
      `A personal module's module_port_pool lies within ${personalModulePortPool.start}-${personalModulePortPool.end}, the range no Organization uses.`,
    );
  const lease: ScaffoldLease | null =
    spec.toolchain === null
      ? assertNoPort(input.port)
      : {
          id: scaffoldLeaseId,
          host: "127.0.0.1",
          port: choosePort(
            input.port,
            pool,
            new Set(input.takenPorts),
            slug,
            owner,
          ),
        };

  const personal = owner.kind === "personal";
  const profile = moduleStackProfile(stack, data);
  const appDirectory = scaffoldAppDirectory(data);
  const appPackage = `${appDirectory}/package.json`;
  const generation = appDirectory.slice("app/".length);
  const values: Record<string, string> = {
    slug,
    display_name: displayName,
    organization: owner.name,
    github_org: owner.githubLogin,
    stack,
    listener_id: scaffoldListenerId,
    listener_env_prefix: `LAZURIO_RUNTIME_LISTENER_${scaffoldListenerId.toUpperCase().replaceAll("-", "_")}`,
    // A personal app's runtime id names no person: the catalog shows it
    // (`display.id`), and no output names a personal module's owner.
    runtime_id: runtimeId(
      personal ? personalspaceName : owner.name,
      slug,
      generation,
    ),
    app_directory: appDirectory,
    app_generation: generation,
    python_package: slug.replaceAll("-", "_"),
    port: lease ? String(lease.port) : "",
    bun_version: pinned.bun,
    module_kit_version: pinned.moduleKit,
    // The own server of a static stack with data answers client routes with
    // index.html only for a single-page app.
    static_spa: stack === "vite-react" ? "true" : "false",
    uv_version: pinned.uv,
    lazurio_readiness_job: scaffoldReadinessStacks.includes(
      `${stack}${data ? " --data" : ""}`,
    )
      ? `\n${scaffoldReadinessJob()}`
      : "",
    stack_profile: profile ?? "",
    stack_profile_release: stackProfilesRelease,
    stack_profile_url: profile === null ? "" : stackProfileUrl(profile),
    // Wording of a module's own files that names whose it is (decision F52).
    owner_label: personal ? "osobního prostoru" : "Organizace",
    pool_label: personal ? "osobního poolu" : "poolu Organizace",
    module_name: personal
      ? `${personalspaceName}/${slug}`
      : `${owner.name}/${slug}`,
    verify_command: personal
      ? `lazurio module list ${personalspaceName} --json`
      : "lazurio module setup <cesta k Modulu> --root <Lazurio root> --json",
  };

  const files = new Map<string, ScaffoldFile>();
  const layers = [
    ...spec.layers,
    ...(data ? [dataLayer] : []),
    ...(data && staticBuildStacks.includes(stack) ? [dataServerLayer] : []),
    ...(personal ? [personalLayer] : []),
  ];
  for (const layer of layers) {
    const entries = input.templates.layers[layer];
    if (!Array.isArray(entries))
      throw new ModuleScaffoldError(
        "template_invalid",
        `The templates have no layer ${layer}.`,
      );
    for (const entry of entries as readonly TemplateFile[]) {
      const source = String(entry?.path ?? "");
      const target = templateTargetPath(
        substitute(source, values, `${layer}: path ${source}`),
      );
      const path = target.startsWith(`${templateAppDirectory}/`)
        ? `${appDirectory}${target.slice(templateAppDirectory.length)}`
        : target;
      assertRelativePath(path, `${layer}/${source}`);
      const content = substitute(
        String(entry?.content ?? ""),
        values,
        `${layer}/${source}`,
      );
      files.set(path, {
        path,
        content,
        ...(entry.mode === undefined ? {} : { mode: entry.mode }),
      });
    }
  }
  files.set("lazurio.module.json", {
    path: "lazurio.module.json",
    content: `${JSON.stringify(moduleManifest(owner.name, slug, lease, appPackage), null, 2)}\n`,
  });
  const engine = `github:Lazurio/repository-db#v${pinned.repositoryDb ?? defaultScaffoldVersions.repositoryDb}`;
  if (data)
    withData(
      files,
      slug,
      engine,
      appDirectory,
      staticBuildStacks.includes(stack),
    );
  const sorted = [...files.values()].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
  for (const file of sorted) {
    if (!file.path.endsWith(".json")) continue;
    try {
      JSON.parse(file.content);
    } catch (error) {
      throw new ModuleScaffoldError(
        "template_invalid",
        `${file.path} is not valid JSON after substitution: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (lease !== null && !files.has(appPackage))
    throw new ModuleScaffoldError(
      "template_invalid",
      `The stack ${stack} has no ${appPackage}.`,
    );

  const warnings: string[] = [];
  if (spec.toolchain === "uv")
    warnings.push(
      `Python app: this Platform does not read the uv preparation yet (DEV-6634 W0-5), so the module is listed with default-app-invalid and does not start from the Launchpad; until then check it by hand with uv run --no-sync ${slug}.`,
    );

  return Object.freeze({
    scope: owner.kind,
    owner: owner.name,
    module: slug,
    stack,
    displayName,
    modulePath,
    files: Object.freeze(sorted),
    appDirectory: lease === null ? null : appDirectory,
    generatedByInstall: Object.freeze(
      spec.toolchain === "bun"
        ? [`${appDirectory}/bun.lock`]
        : spec.toolchain === "uv"
          ? [`${appDirectory}/uv.lock`]
          : [],
    ),
    toolchain: spec.toolchain,
    slot: moduleSlot({
      slug,
      modulePath,
      placement,
      displayName,
      stack,
      category: spec.category,
      teams,
      owner,
    }),
    lease,
    data: data
      ? Object.freeze({
          repository: `${slug}-data`,
          slot: dataSlot({
            slug,
            modulePath,
            displayName,
            category: spec.category,
            teams,
            owner,
          }),
          mount: "db" as const,
          branch: dataBranch,
          schemaName: `${slug}-data`,
          schemaVersion: dataSchemaVersion,
          engine,
        })
      : null,
    treeHash: moduleScaffoldTreeHash(sorted),
    warnings: Object.freeze(warnings),
  });
}

/** What `--data` changes in a module's files besides the layer `_data`: its
 * app depends on the one released repository-db and on Zod (profile
 * `app-data`), its `check` validates the data (`validate:data`), its Git
 * ignores the data mount `db/` (a repository of its own), and its AGENTS.md
 * says where the data lives, how it is published, that Zod is the one source
 * of its shape and how the data is validated. */
function withData(
  files: Map<string, ScaffoldFile>,
  slug: string,
  engine: string,
  appDirectory: string,
  ownServer: boolean,
) {
  const appPackage = `${appDirectory}/package.json`;
  const app = files.get(appPackage);
  if (app === undefined)
    throw new ModuleScaffoldError(
      "template_invalid",
      `The stack has no ${appPackage} to depend on repository-db.`,
    );
  const pkg = JSON.parse(app.content) as {
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    lazurio?: {
      runtime?: {
        start_script?: string;
        static_fallback?: string;
        listeners?: { health?: { kind: string; path?: string } }[];
      };
    };
  };
  const scripts = pkg.scripts ?? {};
  if (scripts.check === undefined)
    throw new ModuleScaffoldError(
      "template_invalid",
      `The stack's ${appPackage} has no check script to validate the data.`,
    );
  // The records this repository carries are checked in CI; db/ is a
  // repository of its own that CI does not check out.
  // A static stack with data gets its own server (layer `_data_server`): the
  // built version runs `start`, which serves the build it is handed, and the
  // health is the server's deep one.
  const runtime = pkg.lazurio?.runtime;
  if (ownServer && runtime) {
    runtime.start_script = "start";
    delete runtime.static_fallback;
    for (const listener of runtime.listeners ?? [])
      if (listener.health?.kind === "http") listener.health.path = "/healthz";
  }
  pkg.scripts = {
    ...scripts,
    // The development run is the same server, bundling the interface itself.
    ...(ownServer
      ? {
          dev: "bun --no-env-file run src/server.ts",
          start: "bun --no-env-file run src/server.ts",
        }
      : {}),
    check: `${scripts.check} && bun run validate:data`,
    "validate:data": "bun run src/validate-data.ts seed",
    "validate:db": "bun run src/validate-data.ts ../../db/data",
  };
  const dependencies = { ...(pkg.dependencies ?? {}) };
  dependencies["@lazurio/repository-db"] = engine;
  dependencies.zod = scaffoldZodVersion;
  pkg.dependencies = Object.fromEntries(
    Object.entries(dependencies).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  );
  files.set(appPackage, {
    ...app,
    content: `${JSON.stringify(pkg, null, 2)}\n`,
  });
  const ignore = files.get(".gitignore");
  files.set(".gitignore", {
    path: ".gitignore",
    content: `${ignore?.content ?? ""}/db/\n`,
  });
  const agents = files.get("AGENTS.md");
  if (agents !== undefined)
    files.set("AGENTS.md", {
      ...agents,
      content: `${agents.content}
## Data

Data Modulu žijí v repository-db: složka \`db/\` je samostatný repozitář
\`${slug}-data\` (větev \`v3\`, kanonické YAML v \`db/data/\`), který Git tohoto
Modulu ignoruje. App k nim přistupuje přes \`@lazurio/repository-db\` (jedna
vydaná verze v \`${appPackage}\`), nikdy přímo přes Git. Commit a push
dat do \`v3\` je Publikace: dělá ji tlačítko „Publikovat změny“ nebo
\`repository-db publish\` na pokyn uživatele.

Tvar záznamů popisují jen schémata Zodu: typy se z nich odvozují
(\`z.infer\`) a JSON Schema se z nich generuje, ručně psané typy dat ani
druhé schéma se nepíšou (profil \`app-data\`,
${stackProfileUrl("app-data")}).

Každá kolekce má schéma v \`${appDirectory}/src/domain/collections.ts\` dřív
než první záznam a App předává stejná schémata repository-db jako parsery.
\`bun run check\` ověří záznamy, které nese tento repozitář
(\`${appDirectory}/seed/\`, rozložené jako \`db/data/\`); záznamy v \`db/\`
CI nevidí, proto je před Publikací ověř \`bun run validate:db\`.
`,
    });
}

/**
 * The default port lease of a new module: the first port not in `taken`,
 * walking forward with wrap-around from `pool.start + (h mod poolSize)`,
 * where `h` is the first 4 bytes (big-endian uint32) of sha256 over the
 * UTF-8 slug; null when the whole pool is taken.
 *
 * Why not the lowest free port: a work branch cannot see a module created in
 * a sibling branch before it is merged, so "lowest free" gave two concurrent
 * creations the same port every time. Starting at a slug-derived offset
 * keeps the choice pure and deterministic while making such collisions
 * coincidental. There is deliberately no registry or cross-branch scan (the
 * exact port is the module's own).
 */
export function moduleScaffoldDefaultPort(
  slug: string,
  pool: PortPool,
  taken: ReadonlySet<number> = new Set(),
): number | null {
  const size = pool.end - pool.start + 1;
  const offset =
    createHash("sha256").update(slug, "utf8").digest().readUInt32BE(0) % size;
  for (let step = 0; step < size; step += 1) {
    const candidate = pool.start + ((offset + step) % size);
    if (!taken.has(candidate)) return candidate;
  }
  return null;
}

/** sha256 over the files sorted by path (path, mode and content of each). */
export function moduleScaffoldTreeHash(
  files: readonly Readonly<{ path: string; content: string; mode?: string }>[],
): string {
  const hash = createHash("sha256");
  const sorted = [...files].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
  for (const file of sorted) {
    hash.update(file.path);
    hash.update("\u0000");
    hash.update(file.mode ?? "");
    hash.update("\u0000");
    hash.update(file.content);
    hash.update("\u0000");
  }
  return `sha256:${hash.digest("hex")}`;
}

/** Template file name → module file name: `dot-x` segments become `.x`, a
 * trailing `.tmpl` is dropped. */
export function templateTargetPath(path: string): string {
  const segments = String(path)
    .split("/")
    .map((segment) =>
      segment.startsWith("dot-") ? `.${segment.slice(4)}` : segment,
    );
  const last = segments.length - 1;
  const name = segments[last] ?? "";
  if (name.endsWith(".tmpl")) segments[last] = name.slice(0, -".tmpl".length);
  return segments.join("/");
}

/**
 * Inserts `slot` into the text of a `modules.manifest.json` without touching
 * any other byte: the new entry goes after the last `workspace/` slot (or at
 * the end), indented like its neighbours. The result is parsed back and must
 * equal the original document with exactly this slot added.
 */
export function insertModuleSlotText(
  manifestText: string,
  slot: SlotDeclaration,
): string {
  let document: unknown;
  try {
    document = JSON.parse(manifestText);
  } catch (error) {
    throw new ModuleScaffoldError(
      "manifest_invalid",
      `modules.manifest.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const slots = (document as { module_slots?: unknown } | null)?.module_slots;
  if (!Array.isArray(slots))
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has no module_slots array.",
    );
  const scanner = jsonScanner(manifestText);
  const root = scanner.object(scanner.skipWhitespace(0));
  const entry = root.entries.find((item) => item.key === "module_slots");
  if (entry === undefined)
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has no module_slots array.",
    );
  const elements = scanner.array(entry.valueStart);
  let lastWorkspace = -1;
  slots.forEach((item: unknown, position: number) => {
    const path = (item as { path?: unknown } | null)?.path;
    if (typeof path === "string" && path.startsWith("workspace/"))
      lastWorkspace = position;
  });
  const index = lastWorkspace >= 0 ? lastWorkspace : slots.length - 1;
  let next: string;
  const first = elements[0];
  const anchor = elements[index];
  if (first === undefined || anchor === undefined) {
    const keyIndent = lineIndent(manifestText, entry.keyStart);
    const indent = `${keyIndent}  `;
    next = `${manifestText.slice(0, entry.valueStart)}[\n${indent}${indentJson(slot, indent)}\n${keyIndent}]${manifestText.slice(entry.valueEnd)}`;
  } else {
    const indent = lineIndent(manifestText, first.start);
    next = `${manifestText.slice(0, anchor.end)},\n${indent}${indentJson(slot, indent)}${manifestText.slice(anchor.end)}`;
  }
  const expected = structuredClone(document) as { module_slots: unknown[] };
  expected.module_slots.splice(elements.length === 0 ? 0 : index + 1, 0, slot);
  if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(expected))
    throw new ModuleScaffoldError(
      "manifest_insert_failed",
      "The slot could not be inserted into modules.manifest.json verifiably; the file was left unchanged.",
    );
  return next;
}

/**
 * Replaces the one slot of a `modules.manifest.json` whose `path` is
 * `slot.path` with `slot`, without touching any other byte: the entry is
 * written in place, indented like the one it replaces. The result is parsed
 * back and must equal the original document with exactly that slot replaced
 * (a declared root-level slot a new module founds, #1436).
 */
export function replaceModuleSlotText(
  manifestText: string,
  slot: SlotDeclaration,
): string {
  let document: unknown;
  try {
    document = JSON.parse(manifestText);
  } catch (error) {
    throw new ModuleScaffoldError(
      "manifest_invalid",
      `modules.manifest.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const slots = (document as { module_slots?: unknown } | null)?.module_slots;
  if (!Array.isArray(slots))
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has no module_slots array.",
    );
  const indices = slots.flatMap((item: unknown, position: number) =>
    (item as { path?: unknown } | null)?.path === slot.path ? [position] : [],
  );
  const [index] = indices;
  if (index === undefined || indices.length > 1)
    throw new ModuleScaffoldError(
      "manifest_insert_failed",
      `modules.manifest.json does not declare exactly one slot ${slot.path}; the file was left unchanged.`,
    );
  const scanner = jsonScanner(manifestText);
  const root = scanner.object(scanner.skipWhitespace(0));
  const entry = root.entries.find((item) => item.key === "module_slots");
  const element =
    entry === undefined ? undefined : scanner.array(entry.valueStart)[index];
  if (element === undefined)
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has no module_slots array.",
    );
  const indent = lineIndent(manifestText, element.start);
  const next = `${manifestText.slice(0, element.start)}${indentJson(slot, indent)}${manifestText.slice(element.end)}`;
  const expected = structuredClone(document) as { module_slots: unknown[] };
  expected.module_slots[index] = slot;
  if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(expected))
    throw new ModuleScaffoldError(
      "manifest_insert_failed",
      "The slot could not be replaced in modules.manifest.json verifiably; the file was left unchanged.",
    );
  return next;
}

/**
 * Declares `pool` as the `module_port_pool` of a `modules.manifest.json`
 * that has none, without touching any other byte: the member goes right
 * before `module_slots`, indented like it. The result is parsed back and must
 * equal the original document with exactly this member added (the personal
 * pool a Personalspace declares with its first module, decision F52).
 */
export function insertModulePortPoolText(
  manifestText: string,
  pool: PortPool,
): string {
  let document: unknown;
  try {
    document = JSON.parse(manifestText);
  } catch (error) {
    throw new ModuleScaffoldError(
      "manifest_invalid",
      `modules.manifest.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (
    document === null ||
    typeof document !== "object" ||
    Array.isArray(document) ||
    Object.hasOwn(document, "module_port_pool")
  )
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json is no object without a module_port_pool.",
    );
  const scanner = jsonScanner(manifestText);
  const root = scanner.object(scanner.skipWhitespace(0));
  const slots = root.entries.find((item) => item.key === "module_slots");
  if (slots === undefined)
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has no module_slots array.",
    );
  const indent = lineIndent(manifestText, slots.keyStart);
  const member = { start: pool.start, end: pool.end };
  const next = `${manifestText.slice(0, slots.keyStart)}"module_port_pool": ${indentJson(member, indent)},\n${indent}${manifestText.slice(slots.keyStart)}`;
  if (
    canonicalJson(JSON.parse(next)) !==
    canonicalJson({ ...(document as object), module_port_pool: member })
  )
    throw new ModuleScaffoldError(
      "manifest_insert_failed",
      "The module_port_pool could not be declared in modules.manifest.json verifiably; the file was left unchanged.",
    );
  return next;
}

/** JSON with every object's keys sorted: equal documents give equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

// ---- inputs ----------------------------------------------------------------

/** The stack of a new module, or `unknown_stack`. */
export function assertStack(value: unknown): ModuleStack {
  if (typeof value === "string" && Object.hasOwn(stacks, value))
    return value as ModuleStack;
  throw new ModuleScaffoldError(
    "unknown_stack",
    `The stack ${JSON.stringify(value)} does not exist; the stacks are ${moduleScaffoldStacks.join(", ")}.`,
    "Choose a stack of the Lazurio Module Standard (chapter 6); another stack is the user's decision.",
  );
}

/** The slug of a new module, or `invalid_slug` / `reserved_slug`. With
 * `placement` `root`, the slug is one of an Organization's root-level
 * application slots (`rootApplicationPaths`), which a workspace module never
 * takes. */
export function assertSlug(
  value: unknown,
  placement: ModulePlacement = "workspace",
): string {
  if (
    typeof value !== "string" ||
    !slugPattern.test(value) ||
    value.length > slugMaxLength
  )
    throw new ModuleScaffoldError(
      "invalid_slug",
      `The slug ${JSON.stringify(value)} is not lowercase kebab-case (${slugPattern.source}, at most ${slugMaxLength} characters).`,
      "Use lowercase letters, digits and hyphens, starting with a letter, for example customer-portal.",
    );
  if (placement === "root") {
    if (rootApplicationPaths.has(value)) return value;
    throw new ModuleScaffoldError(
      "reserved_slug",
      `${value} is not a root-level application slot of an Organization (${[...rootApplicationPaths].join(", ")}).`,
      "Create the module in workspace/ instead.",
    );
  }
  if (reservedModuleSlugs.includes(value))
    throw new ModuleScaffoldError(
      "reserved_slug",
      `The slug ${value} is reserved for a boundary of an Organization, of the Folder or of the Environment's gateway.`,
      "Choose another slug for the module.",
    );
  return value;
}

function normalizeDisplayName(value: unknown, slug: string): string {
  const name =
    value === undefined || value === null
      ? `${slug.charAt(0).toUpperCase()}${slug.slice(1).replaceAll("-", " ")}`
      : String(value).trim();
  if (
    name === "" ||
    name.length > displayNameMaxLength ||
    displayNameForbidden.test(name) ||
    name.includes("{{")
  )
    throw new ModuleScaffoldError(
      "invalid_display_name",
      `The name ${JSON.stringify(value)} cannot be used (1–${displayNameMaxLength} characters, without " \\ < > { } \` or control characters).`,
      "Give a plain name, for example Customer portal.",
    );
  return name;
}

type Owner = Readonly<{
  kind: "organization" | "personal";
  /** The Organization's slug or the person's login: `company`. */
  name: string;
  /** Where its repositories live on GitHub. */
  githubLogin: string;
  roster: readonly string[] | null;
}>;

function normalizeOwner(owner: ScaffoldOwner): Owner {
  if (owner?.kind === "personal") {
    if (
      typeof owner.login !== "string" ||
      !githubLoginPattern.test(owner.login)
    )
      throw new ModuleScaffoldError(
        "invalid_owner",
        `The user's GitHub login ${JSON.stringify(owner.login)} is not valid.`,
      );
    return {
      kind: "personal",
      name: owner.login,
      githubLogin: owner.login,
      roster: null,
    };
  }
  const slug = owner?.slug;
  const githubOrg = owner?.githubOrg;
  if (typeof slug !== "string" || !organizationPattern.test(slug))
    throw new ModuleScaffoldError(
      "invalid_organization",
      `The Organization has no valid slug (${JSON.stringify(slug)}).`,
    );
  if (typeof githubOrg !== "string" || !githubLoginPattern.test(githubOrg))
    throw new ModuleScaffoldError(
      "invalid_organization",
      `The Organization ${slug} has no valid GitHub login (${JSON.stringify(githubOrg)}).`,
    );
  return {
    kind: "organization",
    name: slug,
    githubLogin: githubOrg,
    roster: Array.isArray(owner.teams) ? owner.teams : null,
  };
}

function normalizeTeams(teams: readonly unknown[], owner: Owner): string[] {
  if (!Array.isArray(teams))
    throw new ModuleScaffoldError(
      "invalid_team",
      "teams must be an array of Team slugs.",
    );
  if (owner.kind === "personal") {
    if (teams.length > 0)
      throw new ModuleScaffoldError(
        "teams_not_allowed",
        "A personal module has no Teams: it is the user's own.",
        "Leave out the Teams.",
      );
    return [];
  }
  const seen = new Set<string>();
  for (const team of teams) {
    if (typeof team !== "string" || !teamPattern.test(team) || seen.has(team))
      throw new ModuleScaffoldError(
        "invalid_team",
        `The Team ${JSON.stringify(team)} is not valid or is named twice.`,
      );
    seen.add(team);
  }
  if (owner.roster !== null) {
    const roster = owner.roster;
    const unknown = [...seen].filter((team) => !roster.includes(team));
    if (unknown.length > 0)
      throw new ModuleScaffoldError(
        "unknown_team",
        `The Organization declares no Team ${unknown.join(", ")}.`,
        `Use a Team of lazurio.organization.json#teams (${roster.join(", ") || "none"}); a new Team is the Organization Admin's.`,
      );
  }
  return [...seen];
}

function normalizeVersions(versions: ScaffoldVersions): ScaffoldVersions {
  const pinned = {
    bun: versions?.bun,
    moduleKit: versions?.moduleKit ?? defaultScaffoldVersions.moduleKit,
    uv: versions?.uv ?? defaultScaffoldVersions.uv,
    repositoryDb:
      versions?.repositoryDb ?? defaultScaffoldVersions.repositoryDb,
  };
  for (const [name, value] of Object.entries(pinned))
    if (typeof value !== "string" || !versionPattern.test(value))
      throw new ModuleScaffoldError(
        "invalid_versions",
        `The ${name} version ${JSON.stringify(value)} is not an exact semver version.`,
      );
  return pinned as ScaffoldVersions;
}

function normalizePool(pool: PortPool | null): PortPool | null {
  if (pool === null || pool === undefined) return null;
  if (
    !(
      Number.isInteger(pool.start) &&
      Number.isInteger(pool.end) &&
      pool.start >= 1024 &&
      pool.end <= 65_535 &&
      pool.start <= pool.end
    )
  )
    throw new ModuleScaffoldError(
      "pool_invalid",
      "The module_port_pool is not a valid range of ports.",
    );
  return { start: pool.start, end: pool.end };
}

// A guest Module of another Organization (DEV-6694) is named in its home
// Organization: its slug never takes one of the host's own, and its path
// (`workspace/<Home>_GEN3/…`, `_GEN4` in a GEN4 root) is never a new module's.
function assertSlotFree(slug: string, slots: readonly unknown[]) {
  const wanted = slug.toLowerCase();
  for (const item of Array.isArray(slots) ? slots : []) {
    const slot = item as {
      path?: unknown;
      slug?: unknown;
      home_organization?: unknown;
    } | null;
    if (
      typeof slot === "object" &&
      slot !== null &&
      Object.hasOwn(slot, "home_organization")
    )
      continue;
    const path = typeof slot?.path === "string" ? slot.path : "";
    const names = [slot?.slug, posix.basename(path), path === "" ? null : path]
      .filter((name): name is string => typeof name === "string" && name !== "")
      .map((name) => name.toLowerCase());
    if (names.includes(wanted) || names.includes(`workspace/${wanted}`))
      throw new ModuleScaffoldError(
        "slot_exists",
        `A slot ${path || String(slot?.slug)} already matches the slug ${slug} (letter case ignored).`,
        "Choose another slug, or work in the existing module.",
      );
  }
}

function assertNoPort(port: number | null | undefined): null {
  if (port !== null && port !== undefined)
    throw new ModuleScaffoldError(
      "port_not_allowed",
      "The stack none has no app and no port lease; --port does not belong to it.",
    );
  return null;
}

function choosePort(
  port: number | null | undefined,
  pool: PortPool | null,
  taken: ReadonlySet<number>,
  slug: string,
  owner: Owner,
): number {
  if (pool === null)
    throw new ModuleScaffoldError(
      "pool_missing",
      owner.kind === "organization"
        ? `The Organization ${owner.name} has no module_port_pool; a module with an app has nowhere to take its lease from.`
        : "There is no module_port_pool; a module with an app has nowhere to take its lease from.",
      owner.kind === "organization"
        ? "The Organization Admin adds a module_port_pool (100 ports disjoint from every other Organization's)."
        : undefined,
    );
  if (port !== null && port !== undefined) {
    if (!Number.isInteger(port) || port < pool.start || port > pool.end)
      throw new ModuleScaffoldError(
        "port_outside_pool",
        `Port ${port} is not in the module_port_pool ${pool.start}-${pool.end}.`,
        "Leave out --port (the scaffold picks a free port of the pool derived from the slug) or choose a port of the pool.",
      );
    if (taken.has(port))
      throw new ModuleScaffoldError(
        "port_taken",
        `Port ${port} is already held by another module or by the Environment itself.`,
        "Leave out --port or choose a free port of the pool.",
      );
    return port;
  }
  const chosen = moduleScaffoldDefaultPort(slug, pool, taken);
  if (chosen !== null) return chosen;
  throw new ModuleScaffoldError(
    "pool_exhausted",
    `The module_port_pool ${pool.start}-${pool.end} has no free port.`,
    owner.kind === "organization"
      ? "The Organization Admin decides on a wider pool or on removing unused leases."
      : "Remove a personal module that is no longer used; its lease frees its port.",
  );
}

/** An Organization's part of its Apps' runtime ids. */
export const runtimeOwner = (owner: string): string =>
  owner.toLowerCase().replace(/-+/g, "-").replace(/^-|-$/g, "");

function runtimeId(owner: string, slug: string, generation: string): string {
  const id = `${runtimeOwner(owner)}-${slug}-${generation}`;
  if (!runtimeIdPattern.test(id))
    throw new ModuleScaffoldError(
      "invalid_owner",
      `No runtime id can be derived from ${owner} (${id}).`,
    );
  return id;
}

function moduleManifest(
  owner: string,
  slug: string,
  lease: ScaffoldLease | null,
  appPackage: string,
) {
  return lease
    ? {
        schema_version: "lazurio.module.v1",
        id: slug,
        company: owner,
        tcp_port_policy: { mode: "single" },
        port_leases: [lease],
        apps: [appPackage],
        default_app: appPackage,
      }
    : {
        schema_version: "lazurio.module.v1",
        id: slug,
        company: owner,
        tcp_port_policy: { mode: "none" },
        port_leases: [],
        apps: [],
      };
}

function dataSlot(input: {
  slug: string;
  modulePath: string;
  displayName: string;
  category: string;
  teams: readonly string[];
  owner: Owner;
}): DataSlot {
  const personal = input.owner.kind === "personal";
  const repository = `${input.owner.githubLogin}/${input.slug}-data`;
  const url = `git@github.com:${repository}.git`;
  return Object.freeze({
    path: `${input.modulePath}/db`,
    slug: `${input.slug}-data`,
    ...(input.teams.length > 0
      ? { teams: Object.freeze([...input.teams]) }
      : {}),
    category: input.category,
    default_access: personal ? ("private" as const) : ("expected" as const),
    required_roles: Object.freeze(personal ? ["owner"] : ["*"]),
    source_of_truth: "repository-db:v3" as const,
    status: "active" as const,
    notes: `${input.displayName}: data Modulu v repository-db (${repository}, větev ${dataBranch}), připojená jako db/ Modulu ${input.modulePath}. Publikace dat je repository-db publish do ${dataBranch}, oddělená od PR kódu Modulu.`,
    materialization: "repository_db_mount" as const,
    repository_db: Object.freeze({
      repo: repository,
      url,
      branch: dataBranch,
      config: "repository-db.yaml" as const,
      data_root: "data" as const,
      profile: "repository-db-v3" as const,
      app_writable_path_policy: "repository_db_publish_only" as const,
    }),
    git: Object.freeze({ url, branch: dataBranch }),
  });
}

function moduleSlot(input: {
  slug: string;
  modulePath: string;
  placement: ModulePlacement;
  displayName: string;
  stack: ModuleStack;
  category: string;
  teams: readonly string[];
  owner: Owner;
}): ModuleSlot {
  const personal = input.owner.kind === "personal";
  return Object.freeze({
    path: input.modulePath,
    slug: input.slug,
    space: input.placement,
    ...(input.teams.length > 0
      ? { teams: Object.freeze([...input.teams]) }
      : {}),
    category: input.category,
    // A personal module is its owner's alone (template slots, root 0091).
    default_access: personal ? ("private" as const) : ("expected" as const),
    required_roles: Object.freeze(personal ? ["owner"] : ["*"]),
    source_of_truth: "git-native" as const,
    status: "active" as const,
    notes: personal
      ? `${input.displayName}: osobní Modul založený příkazem lazurio module create (stack ${input.stack}).`
      : `${input.displayName}: Modul založený příkazem lazurio module create (stack ${input.stack}).`,
    git: Object.freeze({
      url: `git@github.com:${input.owner.githubLogin}/${input.slug}.git`,
      branch: "main" as const,
    }),
  });
}

/** A template's text with its placeholders filled in. */
export function substitute(
  text: string,
  values: Readonly<Record<string, string>>,
  label: string,
): string {
  return text.replace(placeholder, (match, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined)
      throw new ModuleScaffoldError(
        "template_invalid",
        `${label}: unknown placeholder ${match}.`,
      );
    return value;
  });
}

function assertRelativePath(path: string, label: string) {
  const segments = path.split("/");
  if (
    path === "" ||
    path.startsWith("/") ||
    path.includes("\\") ||
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  )
    throw new ModuleScaffoldError(
      "template_invalid",
      `${label}: the path ${JSON.stringify(path)} is not a safe relative path.`,
    );
}

// ---- JSON text -------------------------------------------------------------

function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  const prefix = text.slice(lineStart, offset);
  return /^[ \t]*$/.test(prefix) ? prefix : "";
}

function indentJson(value: unknown, indent: string): string {
  return JSON.stringify(value, null, 2).split("\n").join(`\n${indent}`);
}

type ObjectEntry = {
  key: string;
  keyStart: number;
  valueStart: number;
  valueEnd: number;
};

// A minimal JSON scanner: the offsets of object entries and array elements,
// so a member can be inserted without re-serializing (and reformatting) the
// file. Only ever given text that `JSON.parse` accepted.
function jsonScanner(text: string) {
  const at = (index: number) => text.charAt(index);
  const skipWhitespace = (index: number) => {
    let cursor = index;
    while (cursor < text.length && /\s/.test(at(cursor))) cursor += 1;
    return cursor;
  };
  const stringEnd = (index: number) => {
    for (let cursor = index + 1; cursor < text.length; cursor += 1) {
      if (at(cursor) === "\\") cursor += 1;
      else if (at(cursor) === '"') return cursor + 1;
    }
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has an unterminated string.",
    );
  };
  const valueEnd = (index: number): number => {
    const character = at(index);
    if (character === '"') return stringEnd(index);
    if (character === "{") return object(index).end;
    if (character === "[") return array(index).end;
    let cursor = index;
    while (cursor < text.length && !/[\s,\]}]/.test(at(cursor))) cursor += 1;
    return cursor;
  };
  function object(start: number): { entries: ObjectEntry[]; end: number } {
    const entries: ObjectEntry[] = [];
    let cursor = skipWhitespace(start + 1);
    if (at(cursor) === "}") return { entries, end: cursor + 1 };
    while (cursor < text.length) {
      const keyStart = cursor;
      const keyEnd = stringEnd(cursor);
      cursor = skipWhitespace(keyEnd);
      cursor = skipWhitespace(cursor + 1);
      const valueStart = cursor;
      const end = valueEnd(cursor);
      entries.push({
        key: JSON.parse(text.slice(keyStart, keyEnd)) as string,
        keyStart,
        valueStart,
        valueEnd: end,
      });
      cursor = skipWhitespace(end);
      if (at(cursor) === "}") return { entries, end: cursor + 1 };
      cursor = skipWhitespace(cursor + 1);
    }
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has an unterminated object.",
    );
  }
  function array(start: number): { start: number; end: number }[] & {
    end: number;
  } {
    const elements: { start: number; end: number }[] = [];
    let cursor = skipWhitespace(start + 1);
    if (at(cursor) === "]") return Object.assign(elements, { end: cursor + 1 });
    while (cursor < text.length) {
      const end = valueEnd(cursor);
      elements.push({ start: cursor, end });
      cursor = skipWhitespace(end);
      if (at(cursor) === "]")
        return Object.assign(elements, { end: cursor + 1 });
      cursor = skipWhitespace(cursor + 1);
    }
    throw new ModuleScaffoldError(
      "manifest_invalid",
      "modules.manifest.json has an unterminated array.",
    );
  }
  return { skipWhitespace, object, array };
}
