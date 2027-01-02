import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { lstat, readdir, readFile, realpath, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { processContentGit } from "../src/content/git";
import type { ContentGitHub } from "../src/content/github";
import type { MembershipAnswer } from "../src/content/role";
import type { PresetName } from "../src/folder/presets";
import {
  adoptionPromptId,
  builtInMarketplace,
  type MarketplaceOffer,
  offerById,
} from "../src/launchpad/marketplace";
import { messages } from "../src/launchpad/messages";
import {
  adoptionDocument,
  type BoundOrganization,
  promptOrganization,
} from "../src/launchpad/prompts";
import {
  type ModuleCreateHost,
  type ModuleCreateReport,
  type ModuleCreateRequest,
  planModuleCreate,
} from "../src/modules/module-create";
import { runModuleCreateCommand } from "../src/modules/module-create-cli";
import {
  createModule,
  type DataInitRequest,
  type ModuleCreateRunHost,
  type ModuleCreateStep,
} from "../src/modules/module-create-run";
import {
  type FoundingClock,
  foundingClock,
  foundingPage,
  uptimeStopwatch,
} from "../src/modules/module-create-service";
import {
  insertModuleSlotText,
  type ModuleSlot,
  replaceModuleSlotText,
  type SlotDeclaration,
} from "../src/modules/scaffold";
import { readFolderCatalog } from "../src/organizations/catalog";
import { expectedLegacyProjection } from "../src/organizations/legacy-projection";
import { resolveOrganizationRoot } from "../src/organizations/root-resolution";
import { runTool } from "../src/tools/status";
import { canonicalDocument, writeModule } from "./fixtures/catalog-folder";
import {
  contentHost,
  createWorld,
  presetFolder,
  stubGitHub,
  type World,
} from "./fixtures/content-world";
import { bindings } from "./fixtures/machine-bindings";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// `lazurio module create <Organization>/<slug>` (decision F52's addendum of
// 2026-10-14, #267): the plan, every refusal before anything is written, and
// the real run only for the plan the person confirmed. A world without a
// network (tests/fixtures/content-world.ts): a stub GitHub that logs every
// call and creates bare repositories, the product's git for real, and an
// Organization root checkout `organizations/Acme_GEN3` in `transition` (its
// projection `company.gen3.json` beside the canonical manifest) with one
// module and a task worktree in `.worktrees/root/<task>`. Synthetic names
// only.

let world: World | undefined;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(async () => {
  await world?.close();
});

const viewer = { login: "owner", databaseId: 777 };
const webPort = 24_510;

type Scenario = {
  preset?: PresetName;
  membership?: MembershipAnswer;
  /** The Teams GitHub knows, `<org>/<slug>` with their id. */
  githubTeams?: Record<string, number | "unavailable">;
  refuseGrants?: readonly string[];
  create?: NonNullable<Parameters<typeof stubGitHub>[1]>["create"];
  repositories?: NonNullable<Parameters<typeof stubGitHub>[1]>["repositories"];
  /** Changes to the canonical manifest before it is written. */
  canonical?: (document: Record<string, unknown>) => void;
  /** No `company.gen3.json`: the root is `current`. */
  current?: boolean;
  gitignore?: string;
  worktree?: boolean;
  /** Slots the root declares after its workspace slots (the root-level
   * slots of the Organization template, #1436). */
  rootSlots?: Record<string, unknown>[];
  /** Answers of GitHub the stub does not have (a private module's reads). */
  answers?: Partial<ContentGitHub>;
};

const git = async (cwd: string, ...args: string[]) => {
  const child = Bun.spawn(
    [
      "git",
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "init.defaultBranch=main",
      ...args,
    ],
    {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        PATH: Bun.env.PATH ?? "/usr/bin:/bin",
        HOME: cwd,
        // git@github.com: reaches the world's bare repositories.
        ...(world?.gitEnv ?? {}),
      },
    },
  );
  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${error}`);
  return out.trim();
};

/** The Organization's documents, formatted as people write them. */
function organizationDocuments(options: Scenario) {
  const canonical: Record<string, unknown> & {
    compatibility: { legacy_projection: { sha256: string } };
  } = canonicalDocument(
    "acme",
    "organization",
    [
      {
        slug: "core",
        display_name: "Core",
        // Bound: GitHub calls this Team core-builders.
        forge_binding: {
          schema_version: "lazurio.team-forge-binding.github.v0",
          provider: "github",
          team: { id: "501", asserted_slug: "core-builders" },
        },
      } as { slug: string; display_name: string },
      { slug: "sales", display_name: "Sales" },
    ],
    "Acme",
  );
  canonical.root_repository = {
    forge: "github",
    locator: "Acme/Acme_GEN3",
    default_branch: "main",
    binding_state: "unverified",
  };
  canonical.module_port_pool = { start: 24_500, end: 24_599 };
  options.canonical?.(canonical);
  const modules = {
    organization_generation: "gen3",
    company: "acme",
    github_org: (
      canonical.organization as { forge_binding: { locator: string } }
    ).forge_binding.locator,
    module_slots: [
      {
        path: "workspace/web",
        slug: "web",
        teams: ["core"],
        category: "application",
        default_access: "expected",
        required_roles: ["*"],
        source_of_truth: "git-native",
        notes: "Web.",
        git: { url: "git@github.com:Acme/web.git", branch: "main" },
      },
      // Declared, not created yet: no repository, no directory.
      { path: "workspace/later", slug: "later", status: "planned_slot" },
      ...(options.rootSlots ?? []),
    ],
  };
  const projection = expectedLegacyProjection(canonical, modules);
  canonical.compatibility.legacy_projection.sha256 = projection.hash;
  return {
    canonical: `${JSON.stringify(canonical, null, 2)}\n`,
    modules: `${JSON.stringify(modules, null, 2)}\n`,
    legacy: `${JSON.stringify(projection.projection, null, 2)}\n`,
  };
}

/** A Folder of `preset` with the Organization root checkout, its module
 * `web` (holding a lease), its task worktree when asked, and a stub GitHub
 * on which the viewer is an active Owner of Acme with the Teams core-builders
 * and sales. */
async function scenario(options: Scenario = {}) {
  const current = world as World;
  const preset = options.preset ?? "local";
  const folder = await presetFolder(
    current,
    preset,
    preset === "local"
      ? null
      : preset === "hosted-organization-team"
        ? bindings.team
        : bindings.organization,
  );
  await mkdir(join(folder, "organizations"), { recursive: true });
  const root = join(folder, "organizations", "Acme_GEN3");
  await mkdir(root);
  const documents = organizationDocuments(options);
  await writeFile(join(root, "lazurio.organization.json"), documents.canonical);
  await writeFile(join(root, "modules.manifest.json"), documents.modules);
  if (!options.current)
    await writeFile(join(root, "company.gen3.json"), documents.legacy);
  await writeFile(
    join(root, ".gitignore"),
    options.gitignore ??
      "/workspace/*/\n/.worktrees/\n/infra/\n/mission-control/\n/design-system/\n",
  );
  await git(root, "init", "--quiet");
  await git(root, "add", "--all");
  await git(root, "commit", "--quiet", "-m", "Organization root");
  await writeModule(join(root, "workspace", "web"), "acme", { id: "web" });
  // The module's lease, at a port of the pool the plan must avoid.
  const webManifest = join(root, "workspace", "web", "lazurio.module.json");
  const web = JSON.parse(await readFile(webManifest, "utf8"));
  web.port_leases[0].port = webPort;
  await writeFile(webManifest, JSON.stringify(web));
  const worktree = join(root, ".worktrees", "root", "portal-task");
  if (options.worktree) {
    await mkdir(join(root, ".worktrees", "root"), { recursive: true });
    await git(
      root,
      "worktree",
      "add",
      "--quiet",
      "-b",
      "agent/portal",
      worktree,
    );
  }
  const {
    github: stub,
    calls,
    grants,
  } = stubGitHub(current, {
    viewer: { kind: "signed-in", viewer },
    membership: options.membership ?? {
      kind: "member",
      state: "active",
      role: "admin",
    },
    teams: options.githubTeams ?? {
      "Acme/core-builders": 501,
      "Acme/sales": 502,
    },
    ...(options.refuseGrants === undefined
      ? {}
      : { refuseGrants: options.refuseGrants }),
    ...(options.create === undefined ? {} : { create: options.create }),
    ...(options.repositories === undefined
      ? {}
      : { repositories: options.repositories }),
  });
  const github: ContentGitHub = { ...stub, ...options.answers };
  const content = contentHost(current, github);
  const host: ModuleCreateHost = {
    holder: async () => ({ kind: "absent" }),
    github,
    git: content.git,
  };
  return {
    folder,
    root,
    worktree,
    documents,
    host,
    github,
    calls,
    grants,
  };
}

type Setup = Awaited<ReturnType<typeof scenario>>;

const request = (
  setup: Setup,
  overrides: Partial<ModuleCreateRequest> = {},
): ModuleCreateRequest => ({
  folder: setup.folder,
  cwd: setup.worktree,
  selector: "acme/portal",
  stack: "vite-react",
  teams: ["core", "sales"],
  ...overrides,
});

const dryRun = (setup: Setup, overrides: Partial<ModuleCreateRequest> = {}) =>
  planModuleCreate(request(setup, overrides), setup.host);

/** Every entry below `root` with its size and change time. */
async function snapshot(root: string): Promise<string[]> {
  const entries: string[] = [];
  const walk = async (directory: string) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const stat = await lstat(path);
      entries.push(
        `${relative(root, path)} ${stat.isDirectory() ? "d" : stat.size} ${stat.mtimeMs} ${stat.ctimeMs}`,
      );
      if (entry.isDirectory()) await walk(path);
    }
  };
  await walk(root);
  return entries.sort();
}

describe("the dry run", () => {
  test("from the task worktree: the exact plan, nothing written, only GitHub reads", async () => {
    const setup = await scenario({ worktree: true });
    const before = await snapshot(setup.folder);
    const report = await dryRun(setup, { name: "Zákaznický portál" });
    expect(await snapshot(setup.folder)).toEqual(before);
    expect(setup.calls).toEqual([
      { kind: "viewer", args: [] },
      { kind: "membership", args: ["Acme"] },
      { kind: "team", args: ["Acme", "core-builders"] },
      { kind: "team", args: ["Acme", "sales"] },
      { kind: "repository", args: ["Acme", "portal"] },
    ]);
    const worktree = await realpath(setup.worktree);
    expect(report).toMatchObject({
      schema_version: "lazurio.module_create.report.v1",
      status: "actionable",
      reason: "scaffold_planned",
      dry_run: true,
      scope: "organization",
      module: {
        name: "acme/portal",
        slug: "portal",
        stack: "vite-react",
        display_name: "Zákaznický portál",
      },
      organization: { slug: "acme", github: "Acme", directory: "Acme_GEN3" },
      repository: { full_name: "Acme/portal", private: true, create: true },
      teams: [
        { slug: "core", github_slug: "core-builders", permission: "push" },
        { slug: "sales", github_slug: "sales", permission: "push" },
      ],
      slot: {
        path: "workspace/portal",
        slug: "portal",
        space: "workspace",
        teams: ["core", "sales"],
        category: "application",
        default_access: "expected",
        required_roles: ["*"],
        source_of_truth: "git-native",
        status: "active",
        git: { url: "git@github.com:Acme/portal.git", branch: "main" },
      },
      manifest: {
        path: join(worktree, "modules.manifest.json"),
        module_port_pool: { start: 24_500, end: 24_599 },
        adds_pool: false,
      },
      worktree: { path: worktree, branch: "agent/portal" },
      module_root: join(setup.root, "workspace", "portal"),
      issues: [],
    });
    expect(report.lease?.port).toBeGreaterThanOrEqual(24_500);
    expect(report.lease?.port).toBeLessThanOrEqual(24_599);
    expect(report.plan).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(report.next_steps.join("\n")).toContain(
      `--teams core,sales --name 'Zákaznický portál' --confirm ${report.plan} --json`,
    );
    expect(report.next_steps.join("\n")).not.toContain("worktree add");
    // The same state gives the same plan; other Teams another.
    expect((await dryRun(setup, { name: "Zákaznický portál" })).plan).toBe(
      report.plan,
    );
    expect(
      (await dryRun(setup, { name: "Zákaznický portál", teams: ["core"] }))
        .plan,
    ).not.toBe(report.plan);
  });

  test("the lease avoids every module's port; outside a task worktree it says where the worktree goes", async () => {
    const setup = await scenario();
    // A port of the pool another module holds is refused by name.
    expect(
      (await dryRun(setup, { cwd: setup.folder, port: webPort })).reason,
    ).toBe("port_taken");
    const report = await dryRun(setup, { cwd: setup.folder });
    expect(report.status).toBe("actionable");
    expect(report.lease?.port).not.toBe(webPort);
    expect(report.worktree).toBeNull();
    expect(report.manifest?.path).toBe(
      join(setup.root, "modules.manifest.json"),
    );
    expect(report.next_steps[0]).toContain(
      `worktree add -b <branch> '${join(setup.root, ".worktrees", "root", "<task>")}' main`,
    );
  });
});

describe("refusals, before anything is written", () => {
  const refusal = async (
    options: Scenario,
    reason: string,
    overrides: Partial<ModuleCreateRequest> = {},
  ) => {
    const setup = await scenario({ worktree: true, ...options });
    const before = await snapshot(setup.folder);
    const report = await dryRun(setup, overrides);
    expect({ status: report.status, reason: report.reason }).toEqual({
      status: "blocked",
      reason,
    });
    expect(report.issues[0]?.code).toBe(reason);
    expect(await snapshot(setup.folder)).toEqual(before);
    expect(
      setup.calls.every((call) =>
        ["viewer", "membership", "team", "repository"].includes(call.kind),
      ),
    ).toBe(true);
    return { report, setup };
  };

  test("the Teams, the Organization and the Environment", async () => {
    const teamless = await refusal({}, "teams-required", { teams: [] });
    expect(teamless.setup.calls).toEqual([]);
    const team = await refusal(
      { preset: "hosted-organization-team" },
      "team-environment",
    );
    expect(team.setup.calls).toEqual([]);
    expect(team.report.scope).toBe("organization");
    // A Folder whose preset cannot be read might be a Team Environment.
    const unreadable = await scenario({ worktree: true });
    await writeFile(
      join(unreadable.folder, ".lazurio", "preferences.json"),
      "{not json",
    );
    const blind = await dryRun(unreadable);
    expect(blind.reason).toBe("folder-unavailable");
    expect(unreadable.calls).toEqual([]);
    const blindRun = await createModule(
      { ...request(unreadable), confirm: `sha256:${"0".repeat(64)}` },
      runHost(unreadable),
    );
    expect(blindRun.reason).toBe("folder-unavailable");
    expect(unreadable.calls.map((call) => call.kind)).not.toContain(
      "createRepository",
    );
    const missing = await refusal({}, "organization_not_found", {
      selector: "Globex/portal",
    });
    expect(missing.setup.calls).toEqual([]);
    // By the directory's name too, as the Launchpad selects it, and by the
    // GitHub login the "+ Nový modul" prompt names.
    const other = await scenario({
      worktree: true,
      githubTeams: { "AcmeHQ/core-builders": 501, "AcmeHQ/sales": 502 },
      canonical: (document) => {
        (
          document.organization as { forge_binding: { locator: string } }
        ).forge_binding.locator = "AcmeHQ";
        (document.root_repository as { locator: string }).locator =
          "AcmeHQ/Acme_GEN3";
      },
    });
    for (const selector of ["Acme_GEN3/portal", "acmehq/portal"])
      expect((await dryRun(other, { selector })).status, selector).toBe(
        "actionable",
      );
    // A pool overlapping the personal range (HumanAndMachines/Lazurio#545).
    await refusal(
      {
        canonical: (document) => {
          document.module_port_pool = { start: 23_050, end: 23_149 };
        },
      },
      "organization-pool-invalid",
    );
    // A module with an app needs the Organization's pool.
    await refusal(
      {
        canonical: (document) => {
          delete document.module_port_pool;
        },
      },
      "pool_missing",
    );
  });

  test("who asks: an active Owner, by GitHub's answer", async () => {
    for (const membership of [
      { kind: "member", state: "active", role: "member" },
      { kind: "member", state: "pending", role: "admin" },
      { kind: "none" },
    ] as const) {
      const { report, setup } = await refusal(
        { membership },
        "organization-owner-required",
      );
      // A person without the role gets a way on that can be taken: whom to
      // ask, never an appointment nobody can verify (#1863).
      const next = report.next_steps.join("\n");
      expect(next).toContain("lazurio organization role Acme lists them");
      expect(next).not.toContain("appointment");
      expect(setup.calls.map((call) => call.kind)).toEqual([
        "viewer",
        "membership",
      ]);
    }
    await refusal(
      { membership: { kind: "unavailable" } },
      "github-unavailable",
    );
  });

  test("the Teams of the manifest, as GitHub knows them", async () => {
    await refusal({}, "unknown_team", { teams: ["core", "marketing"] });
    await refusal({}, "invalid_team", { teams: ["core", "core"] });
    await refusal(
      { githubTeams: { "Acme/core-builders": 501 } },
      "team-not-on-github",
    );
    await refusal(
      { githubTeams: { "Acme/core-builders": 999, "Acme/sales": 502 } },
      "team-binding-mismatch",
    );
    await refusal(
      {
        githubTeams: {
          "Acme/core-builders": "unavailable",
          "Acme/sales": 502,
        },
      },
      "github-unavailable",
    );
  });

  test("the name, the directory and the repository", async () => {
    await refusal({}, "reserved_slug", { selector: "acme/infra" });
    await refusal({}, "directory_exists", { selector: "acme/web" });
    // GitHub has it already (letter case ignored).
    const taken = await scenario({
      worktree: true,
      repositories: { "Acme/Portal": {} },
    });
    expect((await dryRun(taken)).reason).toBe("repository-exists");
    const occupied = await scenario({ worktree: true });
    await mkdir(join(occupied.root, "workspace", "Portal"));
    expect((await dryRun(occupied)).reason).toBe("directory_exists");
    await refusal(
      { gitignore: "/.worktrees/\n" },
      "organization-workspace-tracked",
    );
  });

  test("a task branch whose documents do not resolve cleanly", async () => {
    const setup = await scenario({ worktree: true });
    // The slot added by hand, without the projection: `conflict`.
    const path = join(setup.worktree, "modules.manifest.json");
    const document = JSON.parse(await readFile(path, "utf8"));
    document.module_slots.push({
      path: "workspace/hand",
      slug: "hand",
      git: { url: "git@github.com:Acme/hand.git", branch: "main" },
    });
    await writeFile(path, JSON.stringify(document, null, 2));
    expect((await dryRun(setup)).reason).toBe(
      "organization_manifest_not_mutation_safe",
    );
  });
});

// ---- the real run ------------------------------------------------------------

function operatorGit() {
  const current = world as World;
  const env: Record<string, string> = { ...current.gitEnv };
  const base = Number(env.GIT_CONFIG_COUNT ?? "0");
  [
    ["user.name", "Fixture"],
    ["user.email", "fixture@example.invalid"],
  ].forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${base + index}`] = key as string;
    env[`GIT_CONFIG_VALUE_${base + index}`] = value as string;
  });
  env.GIT_CONFIG_COUNT = String(base + 2);
  return processContentGit({
    path: Bun.env.PATH,
    home: current.home,
    run: runTool,
    env,
  });
}

/** An install that writes the lockfile Bun would (no network in tests). */
const install =
  (during?: () => Promise<void>) =>
  async (app: string, toolchain: "bun" | "uv") => {
    await during?.();
    await writeFile(
      join(app, toolchain === "uv" ? "uv.lock" : "bun.lock"),
      "lockfile\n",
    );
    return { ok: true as const };
  };

function runHost(
  setup: Setup,
  overrides: Partial<ModuleCreateRunHost> = {},
): ModuleCreateRunHost {
  return {
    ...setup.host,
    github: setup.github,
    git: operatorGit(),
    lockDirectory: (world as World).lockDirectory,
    install: install(),
    initData: async () => ({ ok: false, detail: "no data in this test" }),
    ...overrides,
  };
}

async function created(
  setup: Setup,
  overrides: Partial<ModuleCreateRequest> & { confirm?: string } = {},
  host: ModuleCreateRunHost = runHost(setup),
) {
  const plan = await dryRun(setup, { ...overrides, cwd: setup.worktree });
  const steps: ModuleCreateStep[] = [];
  const report = await createModule(
    {
      ...request(setup, overrides),
      confirm: overrides.confirm ?? (plan.plan as string),
    },
    host,
    (step) => steps.push(step),
  );
  return {
    plan,
    report,
    steps: steps
      .filter((step) => step.state !== "running")
      .map(
        (step) =>
          `${step.key} ${step.state}${step.code === undefined ? "" : ` ${step.code}`}`,
      ),
  };
}

/** The files `git status` names as changed in `checkout`. */
const changedFiles = async (checkout: string) =>
  (await git(checkout, "status", "--porcelain"))
    .split("\n")
    .map((line) => line.trim().replace(/^\S+\s+/, ""))
    .sort();

const bareLog = (bare: string) =>
  git(bare, "--git-dir", bare, "log", "--format=%s", "main");

describe("the Marketplace's brief (#905)", () => {
  test("plans the Organization the person chose, named by its slug, where its GitHub login is another Organization's slug", async () => {
    // Acme is bound to the GitHub login AcmeHQ, and another Organization
    // of the Folder has the slug acmehq (catalog-selection.ts).
    const setup = await scenario({
      worktree: true,
      githubTeams: { "AcmeHQ/core-builders": 501, "AcmeHQ/sales": 502 },
      canonical: (document) => {
        (
          document.organization as { forge_binding: { locator: string } }
        ).forge_binding.locator = "AcmeHQ";
        (document.root_repository as { locator: string }).locator =
          "AcmeHQ/Acme_GEN3";
      },
    });
    const other = join(setup.folder, "organizations", "Other_GEN3");
    await mkdir(other);
    const canonical = canonicalDocument(
      "acmehq",
      "organization",
      [{ slug: "core", display_name: "Core" }],
      "Other",
    );
    const modules = {
      organization_generation: "gen3",
      company: "acmehq",
      github_org: "Other",
      module_slots: [],
    };
    const projection = expectedLegacyProjection(canonical, modules);
    canonical.compatibility.legacy_projection.sha256 = projection.hash;
    const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
    await writeFile(join(other, "lazurio.organization.json"), json(canonical));
    await writeFile(join(other, "modules.manifest.json"), json(modules));
    await writeFile(
      join(other, "company.gen3.json"),
      json(projection.projection),
    );
    const catalog = await readFolderCatalog(setup.folder);
    // The Organization the page offers and the prompt route serves, by
    // its login; the brief's command, as Chat gets it.
    const chosen = promptOrganization(catalog, "AcmeHQ") as BoundOrganization;
    expect([chosen.organization, chosen.directory]).toEqual([
      "acme",
      "Acme_GEN3",
    ]);
    const offer = offerById(
      builtInMarketplace,
      "presentations",
    ) as MarketplaceOffer;
    const brief = adoptionDocument(
      [builtInMarketplace],
      adoptionPromptId(builtInMarketplace, offer, "empty"),
      setup.folder,
      chosen,
      messages("en"),
      "en",
    );
    const command = /`(lazurio module create [^`]+)`/.exec(
      brief?.text ?? "",
    )?.[1];
    const selector = command?.split(" ")[3] as string;
    expect(selector).toBe("acme/presentations");
    const report = await dryRun(setup, { selector });
    expect(report).toMatchObject({
      status: "actionable",
      organization: {
        slug: "acme",
        github: "AcmeHQ",
        directory: "Acme_GEN3",
      },
      repository: { full_name: "AcmeHQ/presentations" },
    });
    // By the login, as the brief named it before, the command selects
    // the other Organization (here refused, for its missing workspace).
    const byLogin = await dryRun(setup, {
      selector: "AcmeHQ/presentations",
    });
    expect(byLogin.organization).toEqual({
      slug: "acmehq",
      github: "Other",
      directory: "Other_GEN3",
    });
  });
});

describe("the real run", () => {
  test("creates the confirmed plan: the Organization's private repository, main pushed, the Teams granted, the module placed, the slot and the projection declared in the task worktree only", async () => {
    const setup = await scenario({ worktree: true });
    const { plan, report, steps } = await created(setup);
    expect(steps).toEqual([
      "plan done",
      "write done",
      "prepare done",
      "commit done",
      "create done",
      "place done",
      "push done",
      "grant done",
      "declare done",
      "check done",
    ]);
    expect(report).toMatchObject({
      status: "completed",
      reason: "module_created",
      dry_run: false,
      scope: "organization",
      repository: { full_name: "Acme/portal", private: true, create: true },
      plan: plan.plan,
      issues: [],
    });
    // GitHub's writes: the creation in the Organization, then the grants.
    expect(
      setup.calls.filter((call) =>
        ["createRepository", "grantTeam"].includes(call.kind),
      ),
    ).toEqual([
      {
        kind: "createRepository",
        args: ["portal", "Modul Lazuria.", "Acme"],
      },
      {
        kind: "grantTeam",
        args: ["Acme", "core-builders", "Acme/portal", "push"],
      },
      { kind: "grantTeam", args: ["Acme", "sales", "Acme/portal", "push"] },
    ]);
    expect(setup.grants).toEqual([
      "Acme/core-builders Acme/portal push",
      "Acme/sales Acme/portal push",
    ]);
    const bare = join((world as World).remotes, "Acme", "portal.git");
    expect(await bareLog(bare)).toBe(
      "Create portal with lazurio module create (vite-react)",
    );
    // The module: a checkout in the Organization root's workspace/,
    // which the root's Git ignores.
    const module = join(setup.root, "workspace", "portal");
    expect(report.module_root).toBe(module);
    expect(await git(module, "config", "--get", "remote.origin.url")).toBe(
      "git@github.com:Acme/portal.git",
    );
    expect(await git(module, "status", "--porcelain")).toBe("");
    expect(
      JSON.parse(await readFile(join(module, "lazurio.module.json"), "utf8")),
    ).toMatchObject({ id: "portal", company: "acme" });
    expect(await git(setup.root, "status", "--porcelain")).toBe("");
    // The primary checkout's documents are untouched.
    expect(
      await readFile(join(setup.root, "modules.manifest.json"), "utf8"),
    ).toBe(setup.documents.modules);
    // The task worktree: the slot byte for byte, the projection after it.
    const slot = report.slot as ModuleSlot;
    expect(
      await readFile(join(setup.worktree, "modules.manifest.json"), "utf8"),
    ).toBe(insertModuleSlotText(setup.documents.modules, slot));
    const canonical = await readFile(
      join(setup.worktree, "lazurio.organization.json"),
      "utf8",
    );
    const changed = canonical
      .split("\n")
      .filter(
        (line, index) => line !== setup.documents.canonical.split("\n")[index],
      );
    expect(changed).toHaveLength(1);
    expect(changed[0]).toContain('"sha256": "sha256:');
    const resolved = await resolveOrganizationRoot(setup.worktree);
    expect(resolved).toMatchObject({
      kind: "root-resolved",
      state: "transition",
      issues: [],
    });
    expect(await changedFiles(setup.worktree)).toEqual([
      "company.gen3.json",
      "lazurio.organization.json",
      "modules.manifest.json",
    ]);
    expect(report.next_steps[0]).toContain(
      "open a pull request into Acme/Acme_GEN3",
    );
    // The merge: the catalog lists the module, executable.
    expect(
      (await readFolderCatalog(setup.folder)).organizations[0]?.modules.map(
        (entry) => entry.module,
      ),
    ).toEqual(["web", "later"]);
    await git(setup.worktree, "commit", "--quiet", "-am", "Declare portal");
    await git(setup.root, "merge", "--quiet", "--ff-only", "agent/portal");
    const merged = (await readFolderCatalog(setup.folder)).organizations[0];
    expect(merged).toMatchObject({ state: "transition", executable: true });
    expect(
      merged?.modules.find((entry) => entry.module === "portal"),
    ).toMatchObject({
      organization: "acme",
      teams: ["core", "sales"],
      executable: true,
    });
    expect(report.next_steps.join("\n")).toContain(
      "lazurio module start acme/portal --json",
    );
  });

  test("a root without the projection (current) gets only its slot and the digest", async () => {
    const setup = await scenario({ worktree: true, current: true });
    const { report } = await created(setup, {
      selector: "acme/current-notes",
      stack: "none",
    });
    expect(report.status).toBe("completed");
    expect(await changedFiles(setup.worktree)).toEqual([
      "lazurio.organization.json",
      "modules.manifest.json",
    ]);
    expect(await resolveOrganizationRoot(setup.worktree)).toMatchObject({
      state: "current",
      issues: [],
    });
  });

  test("a grant GitHub refuses leaves the module created and declared, with the exact command", async () => {
    const setup = await scenario({
      worktree: true,
      refuseGrants: ["Acme/sales"],
    });
    const { report, steps } = await created(setup, {
      selector: "acme/granted",
    });
    expect(steps).toContain("grant failed grant-failed");
    expect(steps.slice(-2)).toEqual(["declare done", "check done"]);
    expect(report).toMatchObject({
      status: "action_required",
      reason: "module_created_with_issues",
      issues: [{ code: "grant-failed" }],
    });
    expect(report.next_steps[0]).toBe(
      "Grant it as an Owner of Acme: gh api --method PUT orgs/Acme/teams/sales/repos/Acme/granted --raw-field permission=push",
    );
    expect(setup.grants).toEqual(["Acme/core-builders Acme/granted push"]);
  });

  test("a creation that fails or creates something GitHub should not have: nothing placed, nothing declared, nothing adopted", async () => {
    for (const [create, status, reason] of [
      ["failed", "blocked", "create-failed"],
      ["taken", "action_required", "create-uncertain"],
      ["public", "action_required", "not-private"],
      ["other-owner", "action_required", "create-failed"],
    ] as const) {
      const setup = await scenario({ worktree: true, create });
      const { report } = await created(setup, {
        selector: `acme/refused-${create}`,
        stack: "none",
      });
      expect({
        create,
        status: report.status,
        reason: report.reason,
      }).toEqual({ create, status, reason });
      expect(await readdir(join(setup.root, "workspace"))).toEqual(["web"]);
      expect(await git(setup.worktree, "status", "--porcelain")).toBe("");
      expect(setup.grants).toEqual([]);
    }
  });

  test("documents changed during the run: the module stays, nothing is written over them", async () => {
    const setup = await scenario({ worktree: true });
    const path = join(setup.worktree, "modules.manifest.json");
    const host = runHost(setup, {
      install: install(async () => {
        await writeFile(path, `${await readFile(path, "utf8")}\n`);
      }),
    });
    const { report, steps } = await created(
      setup,
      { selector: "acme/changed" },
      host,
    );
    expect(steps).toContain("declare failed manifest_changed");
    expect(steps).toContain("check failed check-failed");
    expect(report.status).toBe("action_required");
    expect(report.issues.map((issue) => issue.code)).toEqual([
      "manifest_changed",
      "check-failed",
    ]);
    expect(await readFile(path, "utf8")).toBe(`${setup.documents.modules}\n`);
    expect(
      await readFile(join(setup.worktree, "lazurio.organization.json"), "utf8"),
    ).toBe(setup.documents.canonical);
  });

  test("the run's own refusals: the confirmed plan, a task worktree in .worktrees/root on a branch of its own", async () => {
    const setup = await scenario({ worktree: true });
    const plan = (await dryRun(setup)).plan as string;
    const refused = async (
      overrides: Partial<ModuleCreateRequest> & { confirm?: string },
      reason: string,
    ) => {
      const report = await createModule(
        { ...request(setup, overrides), confirm: overrides.confirm ?? plan },
        runHost(setup),
      );
      expect({ reason: report.reason, status: report.status }).toEqual({
        reason,
        status: "blocked",
      });
    };
    await refused({ confirm: `sha256:${"0".repeat(64)}` }, "plan-changed");
    // From the primary checkout: its plan, then no worktree.
    const primaryPlan = (await dryRun(setup, { cwd: setup.root }))
      .plan as string;
    await refused(
      { cwd: setup.root, confirm: primaryPlan },
      "organization_root_not_task_worktree",
    );
    const elsewhere = join(setup.folder, "portal-elsewhere");
    await git(
      setup.root,
      "worktree",
      "add",
      "--quiet",
      "-b",
      "agent/elsewhere",
      elsewhere,
    );
    await refused({ cwd: elsewhere }, "organization_worktree_misplaced");
    const detached = join(setup.root, ".worktrees", "root", "detached");
    await git(setup.root, "worktree", "add", "--quiet", "--detach", detached);
    await refused({ cwd: detached }, "organization_root_on_main");
    expect(setup.calls.map((call) => call.kind)).not.toContain(
      "createRepository",
    );
  });

  test("through the CLI: --teams reaches the plan and the run", async () => {
    const setup = await scenario({ worktree: true });
    const cli = async (args: string[]) => {
      const lines: string[] = [];
      const code = await runModuleCreateCommand(
        ["module", "create", ...args, "--folder", setup.folder, "--json"],
        {
          identity: {
            version: "1.0.0",
            commit: "0".repeat(40),
            target: "fixture",
          },
          platform: process.platform,
          env: { HOME: (world as World).home },
          executable: join((world as World).home, "lazurio"),
          hostedFolder: async () => undefined,
          cwd: setup.worktree,
        },
        (line) => lines.push(line),
        () => runHost(setup),
      );
      return { code, lines: lines.map((line) => JSON.parse(line)) };
    };
    const dry = await cli([
      "Acme/handbook",
      "--stack",
      "none",
      "--teams",
      "sales",
      "--dry-run",
    ]);
    expect(dry.code).toBe(0);
    const report = dry.lines.at(-1) as ModuleCreateReport;
    expect(report.teams).toEqual([
      { slug: "sales", github_slug: "sales", permission: "push" },
    ]);
    expect(report.next_steps.join("\n")).toContain(
      `lazurio module create Acme/handbook --stack none --teams sales --confirm ${report.plan} --json`,
    );
    const run = await cli([
      "Acme/handbook",
      "--stack",
      "none",
      "--teams",
      "sales",
      "--confirm",
      report.plan as string,
    ]);
    expect(run.code).toBe(0);
    expect(run.lines.at(-1)).toMatchObject({ status: "completed" });
    expect(setup.grants).toEqual(["Acme/sales Acme/handbook push"]);
  });
});

// ---- a module with data (--data) ----------------------------------------------

/** `repository-db init` as the engine does it against an empty repository
 * (no network, no engine installed in tests): clone it into the mount,
 * bootstrap `v3` with the config, push it. */
function fakeInit(requests: DataInitRequest[], fail?: string) {
  return async (request: DataInitRequest) => {
    requests.push(request);
    if (fail !== undefined) return { ok: false as const, detail: fail };
    if (request.staging === undefined)
      await git(
        dirname(request.mount),
        "clone",
        "--quiet",
        request.remote,
        request.mount,
      );
    else {
      // Only here: nothing reaches the remote it names.
      await git(dirname(request.mount), "init", "--quiet", request.mount);
      await git(request.mount, "remote", "add", "origin", request.remote);
    }
    await git(request.mount, "checkout", "--quiet", "-B", request.branch);
    await writeFile(
      join(request.mount, "repository-db.yaml"),
      `schema_version: repository-db.config.v1\napp: ${request.name}\ndata_repo:\n  remote: ${request.remote}\n  branch: ${request.branch}\nschema:\n  name: ${request.schemaName}\n  version: ${request.schemaVersion}\n`,
    );
    await writeFile(join(request.mount, ".gitignore"), "/.repository-db/\n");
    await git(request.mount, "add", "--all");
    await git(request.mount, "commit", "--quiet", "-m", "bootstrap");
    if (request.staging === undefined)
      await git(
        request.mount,
        "push",
        "--quiet",
        "-u",
        "origin",
        request.branch,
      );
    return { ok: true as const };
  };
}

describe("a module with data (--data)", () => {
  test("the dry run plans the data repository and asks GitHub whether it exists", async () => {
    const setup = await scenario({ worktree: true });
    const report = await dryRun(setup, { data: true });
    expect(report.status).toBe("actionable");
    expect(setup.calls.at(-1)).toEqual({
      kind: "repository",
      args: ["Acme", "portal-data"],
    });
    expect(report.data).toMatchObject({
      repository: {
        full_name: "Acme/portal-data",
        private: true,
        create: true,
      },
      mount: join(setup.root, "workspace", "portal", "db"),
      branch: "v3",
      schema: { name: "portal-data", version: "0.1.0" },
      slot: {
        path: "workspace/portal/db",
        slug: "portal-data",
        teams: ["core", "sales"],
        materialization: "repository_db_mount",
      },
    });
    expect(report.plan).not.toBe((await dryRun(setup)).plan);
    expect(report.next_steps.join("\n")).toContain(
      "--teams core,sales --data --confirm",
    );
    // Its repository exists already: never taken over.
    const taken = await scenario({
      worktree: true,
      repositories: { "Acme/portal-data": {} },
    });
    expect((await dryRun(taken, { data: true })).reason).toBe(
      "data-repository-exists",
    );
    expect((await dryRun(taken, { data: true, stack: "none" })).reason).toBe(
      "data_needs_bun_app",
    );
  });

  test("the run creates the data repository, grants it, mounts it as db/ on v3 and declares both slots", async () => {
    const setup = await scenario({ worktree: true });
    const requests: DataInitRequest[] = [];
    const { report, steps } = await created(
      setup,
      { selector: "acme/ledger", data: true },
      runHost(setup, { initData: fakeInit(requests) }),
    );
    expect(steps).toEqual([
      "plan done",
      "write done",
      "prepare done",
      "commit done",
      "create done",
      "place done",
      "push done",
      "grant done",
      "data done",
      "declare done",
      "check done",
    ]);
    expect(report).toMatchObject({ status: "completed", issues: [] });
    expect(
      setup.calls.filter((call) =>
        ["createRepository", "grantTeam"].includes(call.kind),
      ),
    ).toEqual([
      {
        kind: "createRepository",
        args: ["ledger", "Modul Lazuria.", "Acme"],
      },
      {
        kind: "grantTeam",
        args: ["Acme", "core-builders", "Acme/ledger", "push"],
      },
      { kind: "grantTeam", args: ["Acme", "sales", "Acme/ledger", "push"] },
      {
        kind: "createRepository",
        args: ["ledger-data", "Data Modulu Lazuria (repository-db).", "Acme"],
      },
      {
        kind: "grantTeam",
        args: ["Acme", "core-builders", "Acme/ledger-data", "push"],
      },
      {
        kind: "grantTeam",
        args: ["Acme", "sales", "Acme/ledger-data", "push"],
      },
    ]);
    const module = join(setup.root, "workspace", "ledger");
    expect(requests).toEqual([
      {
        app: join(module, "app", "v3"),
        name: "ledger",
        remote: "git@github.com:Acme/ledger-data.git",
        branch: "v3",
        mount: join(module, "db"),
        schemaName: "ledger-data",
        schemaVersion: "0.1.0",
      },
    ]);
    // The mount: a checkout of the data repository on v3, which the
    // module's Git ignores.
    expect(await git(join(module, "db"), "branch", "--show-current")).toBe(
      "v3",
    );
    expect(await git(module, "status", "--porcelain")).toBe("");
    const bare = join((world as World).remotes, "Acme", "ledger-data.git");
    expect(await git(bare, "--git-dir", bare, "branch", "--list")).toContain(
      "v3",
    );
    // The app depends on the engine; both slots are declared, and the
    // root still resolves cleanly with them.
    const pkg = JSON.parse(
      await readFile(join(module, "app", "v3", "package.json"), "utf8"),
    );
    expect(pkg.dependencies["@lazurio/repository-db"]).toMatch(
      /^github:Lazurio\/repository-db#v\d+\.\d+\.\d+$/,
    );
    const declared = JSON.parse(
      await readFile(join(setup.worktree, "modules.manifest.json"), "utf8"),
    ).module_slots.map((slot: { path: string }) => slot.path);
    expect(declared.slice(-2)).toEqual([
      "workspace/ledger",
      "workspace/ledger/db",
    ]);
    expect(await resolveOrganizationRoot(setup.worktree)).toMatchObject({
      state: "transition",
      issues: [],
    });
    await git(setup.worktree, "commit", "--quiet", "-am", "Declare ledger");
    await git(setup.root, "merge", "--quiet", "--ff-only", "agent/portal");
    const merged = (await readFolderCatalog(setup.folder)).organizations[0];
    expect(merged).toMatchObject({ executable: true });
    expect(
      merged?.modules.find((entry) => entry.module === "ledger"),
    ).toMatchObject({ executable: true });
  });

  test("a mount that fails leaves the data repository created and declared, with the exact init command", async () => {
    const setup = await scenario({ worktree: true });
    const { report, steps } = await created(
      setup,
      { selector: "acme/archive", data: true },
      runHost(setup, {
        initData: fakeInit([], "it ended with exit code 1: clone_failed"),
      }),
    );
    expect(steps).toContain("data failed data-init-failed");
    expect(steps.slice(-2)).toEqual(["declare done", "check done"]);
    expect(report).toMatchObject({
      status: "action_required",
      issues: [{ code: "data-init-failed" }],
    });
    expect(report.next_steps[0]).toContain(
      "bun ./node_modules/@lazurio/repository-db/src/cli.ts init --app archive --remote git@github.com:Acme/archive-data.git --branch v3 --mount",
    );
    // In the App of generation app/v3, where the engine is installed.
    expect(report.next_steps[0]).toContain(
      `cd '${join(setup.root, "workspace", "archive", "app", "v3")}'`,
    );
    const declared = JSON.parse(
      await readFile(join(setup.worktree, "modules.manifest.json"), "utf8"),
    ).module_slots.map((slot: { path: string }) => slot.path);
    expect(declared).toContain("workspace/archive/db");
  });

  test("a data repository GitHub does not create: the module stays, its data slot is not declared", async () => {
    const setup = await scenario({ worktree: true });
    const host = runHost(setup, {
      initData: fakeInit([]),
      github: {
        ...setup.github,
        createRepository: async (name, description, organization) =>
          name.endsWith("-data")
            ? { kind: "failed" }
            : setup.github.createRepository(name, description, organization),
      },
    });
    const { report, steps } = await created(
      setup,
      { selector: "acme/notes", data: true },
      host,
    );
    expect(steps).toContain("data failed data-create-failed");
    expect(report.status).toBe("action_required");
    const declared = JSON.parse(
      await readFile(join(setup.worktree, "modules.manifest.json"), "utf8"),
    ).module_slots.map((slot: { path: string }) => slot.path);
    expect(declared).toContain("workspace/notes");
    expect(declared).not.toContain("workspace/notes/db");
  });
});

// ---- a declared root-level application slot (#1436) ----------------------------

/** The root-level slots as the Organization template declares them:
 * planned, without a remote, without Teams. */
const templateRootSlots = (): Record<string, unknown>[] => [
  {
    path: "mission-control",
    slug: "mission-control",
    category: "planning",
    default_access: "expected",
    required_roles: ["*"],
    source_of_truth: "git-native",
    space: "root",
    status: "planned_slot",
    notes: "Mission Control app slot.",
  },
  {
    path: "mission-control/db",
    slug: "mission-control-data",
    category: "planning-data",
    default_access: "expected",
    required_roles: ["*"],
    source_of_truth: "repository-db:v3",
    space: "root",
    status: "planned_slot",
    notes: "Mission Control data slot.",
  },
  {
    path: "design-system",
    slug: "design-system",
    category: "design",
    default_access: "expected",
    required_roles: ["*"],
    source_of_truth: "git-native",
    space: "root",
    status: "planned_slot",
    notes: "Design system slot.",
  },
];

const slotsAt = async (checkout: string) =>
  JSON.parse(await readFile(join(checkout, "modules.manifest.json"), "utf8"))
    .module_slots as Record<string, unknown>[];

describe("a declared root-level application slot (#1436)", () => {
  test("the dry run of mission-control --data plans the declared slots at the root, nothing written", async () => {
    const setup = await scenario({
      worktree: true,
      rootSlots: templateRootSlots(),
    });
    const before = await snapshot(setup.folder);
    const report = await dryRun(setup, {
      selector: "acme/mission-control",
      data: true,
    });
    expect(await snapshot(setup.folder)).toEqual(before);
    expect(setup.calls).toEqual([
      { kind: "viewer", args: [] },
      { kind: "membership", args: ["Acme"] },
      { kind: "team", args: ["Acme", "core-builders"] },
      { kind: "team", args: ["Acme", "sales"] },
      { kind: "repository", args: ["Acme", "mission-control"] },
      { kind: "repository", args: ["Acme", "mission-control-data"] },
    ]);
    expect(report).toMatchObject({
      status: "actionable",
      reason: "scaffold_planned",
      repository: {
        full_name: "Acme/mission-control",
        private: true,
        create: true,
      },
      module_root: join(setup.root, "mission-control"),
      // The declared slot, its own members kept, founded.
      slot: {
        path: "mission-control",
        slug: "mission-control",
        category: "planning",
        space: "root",
        status: "active",
        notes: "Mission Control app slot.",
        teams: ["core", "sales"],
        git: {
          url: "git@github.com:Acme/mission-control.git",
          branch: "main",
        },
      },
      data: {
        repository: { full_name: "Acme/mission-control-data" },
        mount: join(setup.root, "mission-control", "db"),
        branch: "v3",
        slot: {
          path: "mission-control/db",
          slug: "mission-control-data",
          category: "planning-data",
          status: "active",
          notes: "Mission Control data slot.",
          materialization: "repository_db_mount",
          repository_db: {
            repo: "Acme/mission-control-data",
            branch: "v3",
          },
          git: {
            url: "git@github.com:Acme/mission-control-data.git",
            branch: "v3",
          },
        },
      },
      issues: [],
    });
    expect(report.next_steps.join("\n")).toContain(
      "founding the Organization root's declared slot mission-control and mission-control/db",
    );
  });

  test("the run founds mission-control/ and mission-control/db, writing over the declared slots, never a second one", async () => {
    const setup = await scenario({
      worktree: true,
      rootSlots: templateRootSlots(),
    });
    const requests: DataInitRequest[] = [];
    const { report, steps } = await created(
      setup,
      { selector: "acme/mission-control", data: true },
      runHost(setup, { initData: fakeInit(requests) }),
    );
    expect(steps).toEqual([
      "plan done",
      "write done",
      "prepare done",
      "commit done",
      "create done",
      "place done",
      "push done",
      "grant done",
      "data done",
      "declare done",
      "check done",
    ]);
    expect(report).toMatchObject({ status: "completed", issues: [] });
    expect(
      setup.calls
        .filter((call) => call.kind === "createRepository")
        .map((call) => call.args[0]),
    ).toEqual(["mission-control", "mission-control-data"]);
    expect(setup.grants).toEqual([
      "Acme/core-builders Acme/mission-control push",
      "Acme/sales Acme/mission-control push",
      "Acme/core-builders Acme/mission-control-data push",
      "Acme/sales Acme/mission-control-data push",
    ]);
    // At the root, not in workspace/; the root's Git ignores it.
    const module = join(setup.root, "mission-control");
    expect(report.module_root).toBe(module);
    expect(await readdir(join(setup.root, "workspace"))).toEqual(["web"]);
    expect(
      JSON.parse(await readFile(join(module, "lazurio.module.json"), "utf8")),
    ).toMatchObject({ id: "mission-control", company: "acme" });
    expect(await git(setup.root, "status", "--porcelain")).toBe("");
    expect(requests[0]).toMatchObject({
      name: "mission-control",
      remote: "git@github.com:Acme/mission-control-data.git",
      branch: "v3",
      mount: join(module, "db"),
    });
    expect(await git(join(module, "db"), "branch", "--show-current")).toBe(
      "v3",
    );
    // The two declared slots written over, byte for byte; nothing added.
    const founded = report.slot as SlotDeclaration;
    const data = report.data?.slot as SlotDeclaration;
    expect(
      await readFile(join(setup.worktree, "modules.manifest.json"), "utf8"),
    ).toBe(
      replaceModuleSlotText(
        replaceModuleSlotText(setup.documents.modules, founded),
        data,
      ),
    );
    const slots = await slotsAt(setup.worktree);
    expect(slots.map((slot) => slot.path)).toEqual([
      "workspace/web",
      "workspace/later",
      "mission-control",
      "mission-control/db",
      "design-system",
    ]);
    expect(slots[4] as object).toEqual(templateRootSlots()[2] as object);
    expect(await resolveOrganizationRoot(setup.worktree)).toMatchObject({
      state: "transition",
      issues: [],
    });
    // The merge: the catalog lists Mission Control as the Organization's.
    await git(
      setup.worktree,
      "commit",
      "--quiet",
      "-am",
      "Found mission-control",
    );
    await git(setup.root, "merge", "--quiet", "--ff-only", "agent/portal");
    const merged = (await readFolderCatalog(setup.folder)).organizations[0];
    expect(merged).toMatchObject({ executable: true });
    expect(
      merged?.modules.find((entry) => entry.module === "mission-control"),
    ).toMatchObject({ organization: "acme", executable: true });
  });

  test("a planned workspace slot, the template's workspace/knowledgebase, is founded in place", async () => {
    const planned = {
      path: "workspace/knowledgebase",
      slug: "knowledgebase",
      category: "knowledge",
      default_access: "expected",
      required_roles: ["*"],
      source_of_truth: "git-native",
      status: "planned_slot",
    };
    const setup = await scenario({ worktree: true, rootSlots: [planned] });
    const { report } = await created(setup, {
      selector: "acme/knowledgebase",
      stack: "astro-starlight",
    });
    expect(report).toMatchObject({
      status: "completed",
      module_root: join(setup.root, "workspace", "knowledgebase"),
      slot: { ...planned, status: "active", space: "workspace" },
    });
    // Its own slot written over, never a second one.
    const slots = await slotsAt(setup.worktree);
    expect(slots.filter((slot) => slot.path === planned.path)).toEqual([
      report.slot as never,
    ]);
    expect(await resolveOrganizationRoot(setup.worktree)).toMatchObject({
      state: "transition",
      issues: [],
    });

    // Active, it is a module that is there: its slug stays taken.
    const active = await scenario({
      worktree: true,
      rootSlots: [{ ...planned, status: "active" }],
    });
    expect(
      await dryRun(active, {
        selector: "acme/knowledgebase",
        stack: "astro-starlight",
      }),
    ).toMatchObject({ status: "blocked", reason: "slot_exists" });
  });

  test("design-system without data: its slot alone, Mission Control's left planned", async () => {
    const setup = await scenario({
      worktree: true,
      rootSlots: templateRootSlots(),
    });
    const { report, steps } = await created(setup, {
      selector: "acme/design-system",
      stack: "astro",
      teams: ["core"],
    });
    expect(steps.at(-1)).toBe("check done");
    expect(report).toMatchObject({
      status: "completed",
      data: null,
      module_root: join(setup.root, "design-system"),
      slot: { path: "design-system", status: "active", teams: ["core"] },
    });
    const slots = await slotsAt(setup.worktree);
    expect(slots).toHaveLength(5);
    expect(slots.slice(2, 4)).toEqual(templateRootSlots().slice(0, 2));
    expect(slots[4] as object).toEqual(report.slot as object);
    expect(await git(setup.root, "status", "--porcelain")).toBe("");
  });

  test("refusals, before anything is written", async () => {
    const refused = async (
      options: Scenario,
      reason: string,
      overrides: Partial<ModuleCreateRequest> = {},
      setupHook?: (setup: Setup) => Promise<void>,
    ) => {
      const setup = await scenario({ worktree: true, ...options });
      await setupHook?.(setup);
      const before = await snapshot(setup.folder);
      const report = await dryRun(setup, {
        selector: "acme/mission-control",
        ...overrides,
      });
      expect({ reason: report.reason, status: report.status }).toEqual({
        reason,
        status: "blocked",
      });
      expect(await snapshot(setup.folder)).toEqual(before);
      expect(setup.calls.map((call) => call.kind)).not.toContain(
        "createRepository",
      );
      return report;
    };
    const rootSlots = templateRootSlots();
    // The root does not declare it: still reserved, with the way to declare.
    const undeclared = await refused({}, "reserved_slug");
    expect(undeclared.issues[0]?.action).toContain(
      "Declare the slot mission-control in the Organization root's modules.manifest.json",
    );
    await refused({}, "reserved_slug", { selector: "acme/design-system" });
    // infra is a root slot, never an application.
    await refused({ rootSlots }, "reserved_slug", { selector: "acme/infra" });
    // GitHub has the repository, or its data's, already.
    await refused(
      { rootSlots, repositories: { "Acme/Mission-Control": {} } },
      "repository-exists",
    );
    await refused(
      { rootSlots, repositories: { "Acme/mission-control-data": {} } },
      "data-repository-exists",
      { data: true },
    );
    // The directory is there already.
    await refused({ rootSlots }, "directory_exists", {}, async (setup) => {
      await mkdir(join(setup.root, "mission-control"));
    });
    // A root that does not ignore it.
    await refused(
      { rootSlots, gitignore: "/workspace/*/\n/.worktrees/\n" },
      "organization-root-slot-tracked",
    );
    // design-system has no data slot.
    await refused({ rootSlots }, "root-slot-data-undeclared", {
      selector: "acme/design-system",
      data: true,
    });
    // A declaration that says something else is refused, never rewritten.
    const declaring = (change: Record<string, unknown>) => {
      const slots = templateRootSlots();
      Object.assign(slots[0] as object, change);
      return slots;
    };
    await refused(
      {
        rootSlots: declaring({
          git: { url: "git@github.com:Acme/planning.git", branch: "main" },
        }),
      },
      "root-slot-mismatch",
    );
    await refused(
      { rootSlots: declaring({ status: "retired" }) },
      "reserved_slug",
    );
    // Its data slot names another repository (#1473 review): refused before
    // anything is created, never founded under the declared identity.
    const dataDeclaring = (change: Record<string, unknown>) => {
      const slots = templateRootSlots();
      const data = slots.find(
        (slot) => (slot as { path?: unknown }).path === "mission-control/db",
      );
      Object.assign(data as object, change);
      return slots;
    };
    const otherData = await refused(
      { rootSlots: dataDeclaring({ slug: "different-data" }) },
      "root-slot-mismatch",
      { data: true },
    );
    expect(otherData.issues[0]?.message).toContain("mission-control/db");
    // Teams the root declares: --teams names the same, else refused.
    const teamed = declaring({ teams: ["sales"] });
    const differ = await refused(
      { rootSlots: teamed },
      "root-slot-teams-differ",
    );
    expect(differ.issues[0]?.action).toContain("--teams sales");
    const same = await scenario({ worktree: true, rootSlots: teamed });
    expect(
      (
        await dryRun(same, {
          selector: "acme/mission-control",
          teams: ["sales"],
        })
      ).slot,
    ).toMatchObject({ path: "mission-control", teams: ["sales"] });
  });
});

// ---- a module of its creator alone (--private, #675) -----------------------------

describe("a private module (--private)", () => {
  // The world's remotes outlive a scenario; each test founds these anew.
  const forget = async () => {
    for (const name of ["portal", "portal-data"])
      await rm(join((world as World).remotes, "Acme", `${name}.git`), {
        recursive: true,
        force: true,
      });
  };
  beforeEach(forget);

  const member: MembershipAnswer = {
    kind: "member",
    state: "active",
    role: "member",
  };
  type Listed = readonly string[] | "unavailable";
  /** GitHub of an Organization with the Owner `boss`: what its root's
   * `main` says of its Members, and who reaches each repository (the creator
   * and the Owner unless named). `log` holds what was read of it. */
  const answers = (
    options: {
      governance?: unknown;
      declaration?: "unavailable" | "missing";
      /** The repositories that declare themselves the root, each with its
       * `governance`; by default the real one with `governance`. */
      roots?: Record<string, unknown>;
      /** The repository id each root records; null leaves it unbound. */
      recorded?: string | null;
      listing?: "unavailable";
      people?: Record<string, Listed>;
      teams?: Listed;
      owners?: Listed;
    } = {},
  ) => {
    const log: string[] = [];
    const list = (names: Listed, key: "login" | "slug") =>
      names === "unavailable"
        ? ({ kind: "unavailable" } as const)
        : ({
            kind: "read",
            value: names.map((name) => ({ [key]: name })),
          } as const);
    const roots = options.roots ?? {
      "Acme/Acme_GEN3": options.governance ?? {
        member_applications: "private",
      },
    };
    const github: Partial<ContentGitHub> = {
      async organizationRepositories() {
        return options.listing ?? [...Object.keys(roots), "Acme/web"];
      },
      async declaration(owner, name) {
        const repository = `${owner}/${name}`;
        log.push(`declaration ${repository}`);
        if (!Object.hasOwn(roots, repository)) return { kind: "missing" };
        if (options.declaration !== undefined)
          return { kind: options.declaration };
        const { canonical } = organizationDocuments({
          canonical: (document) => {
            const recorded =
              options.recorded === undefined ? "99" : options.recorded;
            const bound =
              recorded === null
                ? { binding_state: "unverified" }
                : { binding_state: "verified" };
            document.root_repository = {
              forge: "github",
              locator: repository,
              default_branch: "main",
              ...bound,
              ...(recorded === null ? {} : { repository_id: recorded }),
            };
            const organization = document.organization as {
              forge_binding: Record<string, unknown>;
            };
            organization.forge_binding = {
              forge: "github",
              locator: "Acme",
              ...bound,
              ...(recorded === null ? {} : { organization_id: "4242" }),
            };
          },
        });
        return {
          kind: "file",
          value: { ...JSON.parse(canonical), governance: roots[repository] },
        };
      },
      async read(path) {
        log.push(path);
        const people = /^repos\/([^?]+)\/collaborators\?/.exec(path);
        if (people !== null)
          return list(
            options.people?.[people[1] as string] ?? ["owner", "boss"],
            "login",
          );
        return list(options.teams ?? [], "slug");
      },
      async owners() {
        return options.owners ?? ["boss"];
      },
    };
    return { github, log };
  };
  const alone = { teams: undefined, private: true } as const;
  /** GitHub's own account of the root: the member reads it. */
  const rootAs = (permission: "read" | "admin" | null) => ({
    "Acme/Acme_GEN3": {
      permission,
      databaseId: 99,
      owner: { login: "Acme", databaseId: 4242, kind: "Organization" },
    },
  });
  const writes = (setup: Setup) =>
    setup.calls
      .filter((call) => ["createRepository", "grantTeam"].includes(call.kind))
      .map((call) => call.args[0]);
  const pushed = async (name: string) =>
    git(
      (world as World).remotes,
      "--git-dir",
      join((world as World).remotes, "Acme", `${name}.git`),
      "for-each-ref",
    );

  test("a Member founds one where the root's main turns it on: no Team, no slot, no worktree", async () => {
    const { github, log } = answers();
    const setup = await scenario({
      membership: member,
      repositories: rootAs("read"),
      answers: github,
    });
    const { plan, report, steps } = await created(setup, {
      ...alone,
      cwd: setup.root,
    });
    expect(plan).toMatchObject({
      status: "actionable",
      access: "creator",
      teams: [],
      worktree: null,
    });
    expect(plan.next_steps.join("\n")).toContain("--private --confirm");
    expect(plan.next_steps.join("\n")).not.toContain("worktree");
    expect(log).toContain("declaration Acme/Acme_GEN3");
    expect(steps).toEqual([
      "plan done",
      "write done",
      "prepare done",
      "commit done",
      "create done",
      "access done",
      "place done",
      "push done",
      "declare skipped",
      "check done",
    ]);
    expect(report).toMatchObject({
      status: "action_required",
      reason: "module_created_with_issues",
      repository: { full_name: "Acme/portal", private: true },
    });
    expect(report.issues.map((issue) => issue.code)).toEqual([
      "declaration-pending",
    ]);
    expect(writes(setup)).toEqual(["portal"]);
    expect(await pushed("portal")).toContain("refs/heads/main");
    // The Organization's documents and Git say nothing of it.
    expect(
      await readFile(join(setup.root, "modules.manifest.json"), "utf8"),
    ).toBe(setup.documents.modules);
    expect(await git(setup.root, "status", "--porcelain")).toBe("");
  });

  test("without the switch a Member is refused as before, and an unanswered switch is no refusal", async () => {
    const refused = async (
      github: Partial<ContentGitHub>,
      overrides: Partial<ModuleCreateRequest> = alone,
      membership: MembershipAnswer = member,
    ) => {
      const setup = await scenario({
        membership,
        repositories: rootAs("read"),
        answers: github,
      });
      const report = await dryRun(setup, overrides);
      expect(report.status).toBe("blocked");
      expect(writes(setup)).toEqual([]);
      return report;
    };
    const before = await refused(answers().github, { teams: ["core"] });
    expect(before.reason).toBe("organization-owner-required");
    for (const governance of [
      {},
      { member_applications: true },
      { member_applications: "team" },
      "private",
    ])
      expect((await refused(answers({ governance }).github)).issues).toEqual(
        before.issues,
      );
    expect(
      (await refused(answers({ declaration: "missing" }).github)).issues,
    ).toEqual(before.issues);
    expect(
      (await refused(answers({ declaration: "unavailable" }).github)).reason,
    ).toBe("github-unavailable");
    // An invited account is no Member yet.
    expect(
      (
        await refused(answers().github, alone, {
          kind: "member",
          state: "pending",
          role: "member",
        })
      ).reason,
    ).toBe("organization-owner-required");
  });

  test("which repository is the root is never the person's own word", async () => {
    const on = { member_applications: "private" };
    const reason = async (
      options: Parameters<typeof answers>[0],
      scenarioOptions: Scenario = {},
    ) => {
      const setup = await scenario({
        membership: member,
        repositories: rootAs("read"),
        answers: answers(options).github,
        ...scenarioOptions,
      });
      const report = await dryRun(setup, alone);
      expect(writes(setup)).toEqual([]);
      return report.reason;
    };
    const refused = "organization-owner-required";
    const locator =
      (repository: string) => (document: Record<string, unknown>) => {
        (document.root_repository as { locator: string }).locator = repository;
        document.governance = on;
      };
    // The checkout says so, the root does not.
    expect(
      await reason(
        { governance: {} },
        { canonical: locator("Acme/Acme_GEN3") },
      ),
    ).toBe(refused);
    // The checkout names another repository, which turns it on: as a second
    // root, and as one that does not declare itself the root.
    const other = { canonical: locator("Acme/mine") };
    expect(
      await reason({ roots: { "Acme/Acme_GEN3": {}, "Acme/mine": on } }, other),
    ).toBe(refused);
    expect(
      await reason(
        { roots: { "Acme/Acme_GEN3": {} } },
        {
          canonical: locator("Acme/web"),
        },
      ),
    ).toBe(refused);
    // Two roots prove neither, even when both turn it on.
    expect(
      await reason({ roots: { "Acme/Acme_GEN3": on, "Acme/mine": on } }),
    ).toBe(refused);
    // The only root, but the person's own.
    expect(await reason({}, { repositories: rootAs("admin") })).toBe(refused);
    // GitHub does not say what the person may do there.
    expect(await reason({}, { repositories: rootAs(null) })).toBe(refused);
    // No recorded id, or another repository's.
    expect(await reason({ recorded: null })).toBe(refused);
    expect(await reason({ recorded: "98" })).toBe(refused);
    // A list that is not whole is no refusal of the person.
    expect(await reason({ listing: "unavailable" })).toBe("github-unavailable");
    // The control: the same setup with the real root admits them.
    expect(await reason({})).toBe("scaffold_planned");
  });

  test("an Owner needs no switch; a Team Environment, Teams and a shared slot are refused", async () => {
    const { github, log } = answers({
      governance: {},
      owners: ["owner", "boss"],
    });
    const setup = await scenario({ answers: github });
    const { steps } = await created(setup, alone);
    expect(steps).toContain("access done");
    expect(log.some((entry) => entry.startsWith("declaration"))).toBe(false);
    const reason = async (
      options: Scenario,
      overrides: Partial<ModuleCreateRequest>,
    ) => {
      const other = await scenario({ answers: answers().github, ...options });
      const report = await dryRun(other, { ...alone, ...overrides });
      expect(writes(other)).toEqual([]);
      return report.reason;
    };
    expect(await reason({ preset: "hosted-organization-team" }, {})).toBe(
      "team-environment",
    );
    expect(await reason({}, { teams: ["core"] })).toBe("private-with-teams");
    expect(await reason({}, { selector: "acme/mission-control" })).toBe(
      "reserved_slug",
    );
    expect(await reason({}, { selector: "acme/later" })).toBe("slot_exists");
  });

  test("anyone else, or a list that is not whole, stops the run before anything is placed or pushed", async () => {
    const whole = Array.from({ length: 98 }, (_, index) => `person-${index}`);
    for (const [options, code] of [
      // The Organization's base permission: every member is listed.
      [
        { people: { "Acme/portal": ["owner", "boss", "colleague"] } },
        "access-too-wide",
      ],
      [{ teams: ["core-builders"] }, "access-too-wide"],
      [{ people: { "Acme/portal": "unavailable" } }, "access-unverified"],
      [{ teams: "unavailable" }, "access-unverified"],
      [{ owners: "unavailable" }, "access-unverified"],
      [{ owners: [] }, "access-unverified"],
      // An Owner always reaches it, so this is not the whole list.
      [{ people: { "Acme/portal": ["owner"] } }, "access-unverified"],
      // A full page may hide another.
      [
        { people: { "Acme/portal": ["owner", "boss", ...whole] } },
        "access-unverified",
      ],
    ] as const) {
      const setup = await scenario({
        membership: member,
        repositories: rootAs("read"),
        answers: answers(options).github,
      });
      const { report, steps } = await created(setup, alone);
      expect(steps.at(-1)).toBe(`access failed ${code}`);
      expect(report).toMatchObject({
        status: "action_required",
        reason: code,
        repository: { full_name: "Acme/portal" },
      });
      expect(report.next_steps[0]).toContain("Delete the empty Acme/portal");
      expect(await pushed("portal")).toBe("");
      expect(await readdir(join(setup.root, "workspace"))).toEqual(["web"]);
      await forget();
    }
  });

  test("its data repository is checked too before any data goes into it", async () => {
    const data = { ...alone, data: true };
    const good = await scenario({
      membership: member,
      repositories: rootAs("read"),
      answers: answers().github,
    });
    const requests: DataInitRequest[] = [];
    const run = await created(good, data, {
      ...runHost(good),
      initData: fakeInit(requests),
    });
    expect(run.report.issues.map((issue) => issue.code)).toEqual([
      "declaration-pending",
    ]);
    expect(run.report.issues[0]?.message).toContain("workspace/portal/db");
    expect(requests).toHaveLength(1);
    expect(writes(good)).toEqual(["portal", "portal-data"]);

    const wide = await scenario({
      membership: member,
      repositories: rootAs("read"),
      answers: answers({
        people: { "Acme/portal-data": ["owner", "boss", "colleague"] },
      }).github,
    });
    await forget();
    const none: DataInitRequest[] = [];
    const stopped = await created(wide, data, {
      ...runHost(wide),
      initData: fakeInit(none),
    });
    expect(stopped.report.issues.map((issue) => issue.code)).toEqual([
      "data-access-too-wide",
      "declaration-pending",
    ]);
    expect(none).toEqual([]);
  });

  test("a creation GitHub refuses or does not confirm places nothing and adopts nothing", async () => {
    for (const [create, reason] of [
      ["failed", "create-failed"],
      ["taken", "create-uncertain"],
    ] as const) {
      const { github, log } = answers();
      const setup = await scenario({
        membership: member,
        repositories: rootAs("read"),
        answers: github,
        create,
      });
      const { report } = await created(setup, alone);
      expect(report.reason).toBe(reason);
      expect(log.some((entry) => entry.startsWith("repos/"))).toBe(false);
      expect(await readdir(join(setup.root, "workspace"))).toEqual(["web"]);
    }
  });

  test("an existing repository is never taken over, by a second run either", async () => {
    const setup = await scenario({
      membership: member,
      repositories: rootAs("read"),
      answers: answers().github,
    });
    await created(setup, alone);
    const again = await dryRun(setup, alone);
    expect(["directory_exists", "repository-exists"]).toContain(again.reason);
    expect(writes(setup)).toEqual(["portal"]);
  });

  // ---- founded in the Organization's overview ("service") -----------------------

  /** The overview's page and GitHub around it: the person founds and allows
   * there as `act` says, at each moment the command looks again. */
  const overview = (
    options: {
      act?: (page: Overview, seconds: number) => unknown;
      people?: Record<string, Listed>;
      governance?: unknown;
    } = {},
  ) => {
    const base = answers({
      governance: options.governance ?? { member_applications: "service" },
      ...(options.people === undefined ? {} : { people: options.people }),
    });
    const founded = new Map<
      string,
      {
        permission: "maintain" | "read" | "admin";
        topics: string[];
        id: number;
      }
    >();
    let now = 0;
    let codes = 0;
    const bare = (name: string) =>
      join((world as World).remotes, "Acme", `${name}.git`);
    const page: Overview = {
      asked: [],
      skip: (ms) => {
        now += ms;
      },
      async found(name, permission = "maintain") {
        if (founded.has(name)) return;
        await mkdir(dirname(bare(name)), { recursive: true });
        await git(
          (world as World).remotes,
          "init",
          "--quiet",
          "--bare",
          bare(name),
        );
        founded.set(name, {
          permission,
          topics: ["design"],
          id: 1000 + founded.size,
        });
      },
      topics: (name) => founded.get(name)?.topics ?? [],
      allow(name, code) {
        const repository = founded.get(name);
        const question = code ?? this.question(name);
        if (repository === undefined || question === undefined) return;
        repository.topics = [
          ...repository.topics.filter(
            (topic) => topic !== `lazurio-ask-${question}`,
          ),
          `lazurio-checked-${question}`,
        ];
      },
      question: (name) =>
        /^lazurio-ask-(.*)$/.exec(
          founded
            .get(name)
            ?.topics.find((topic) => topic.startsWith("lazurio-ask-")) ?? "",
        )?.[1],
    };
    const github: Partial<ContentGitHub> = {
      ...base.github,
      async repository(owner, name) {
        const entry = founded.get(name);
        if (name !== "Acme_GEN3" && entry === undefined)
          return { kind: "missing" };
        return {
          kind: "observed",
          repository: {
            fullName: `${owner}/${name}`,
            databaseId: entry?.id ?? 99,
            owner: { login: "Acme", databaseId: 4242, kind: "Organization" },
            private: true,
            archived: false,
            readable: true,
            permission: entry?.permission ?? "read",
          },
        };
      },
      async read(path) {
        const [, name = "", what] =
          /^repos\/Acme\/([^/]+)\/(topics|branches|commits)/.exec(path) ?? [];
        if (what === undefined) {
          // GitHub names the Teams to an admin of the repository only.
          if (path.includes("/teams?")) return { kind: "missing" };
          return (base.github.read as NonNullable<ContentGitHub["read"]>)(path);
        }
        const entry = founded.get(name);
        if (entry === undefined) return { kind: "missing" };
        if (what === "topics")
          return { kind: "read", value: { names: entry.topics } };
        if (what === "commits") {
          const branch = /[?&]sha=([^&]+)/.exec(path)?.[1] as string;
          const log = await git(bare(name), "rev-list", "-2", branch);
          return { kind: "read", value: log.split("\n") };
        }
        const branches = await git(
          bare(name),
          "for-each-ref",
          "--format=%(refname:short)",
          "refs/heads",
        );
        return {
          kind: "read",
          value: branches
            .split("\n")
            .filter((branch) => branch !== "")
            .map((branch) => ({ name: branch })),
        };
      },
      async write(method, path, body) {
        const name = /^repos\/Acme\/([^/]+)\/topics$/.exec(path)?.[1] ?? "";
        const entry = founded.get(name);
        if (method !== "PUT" || entry === undefined)
          return { kind: "refused", detail: `${method} ${path}` };
        entry.topics = [...(body as { names: string[] }).names];
        const question = page.question(name);
        if (question !== undefined) page.asked.push(`${name} ${question}`);
        return { kind: "done" };
      },
    };
    const clock: FoundingClock = {
      stopwatch: () => {
        const from = now;
        return () => now - from;
      },
      async sleep(ms) {
        now += ms;
        await options.act?.(page, now / 1_000);
      },
      code: () => {
        codes += 1;
        return `code${String(codes).padStart(16, "0")}`;
      },
    };
    return { github, page, clock };
  };
  type Overview = {
    asked: string[];
    skip: (ms: number) => void;
    found: (
      name: string,
      permission?: "maintain" | "read" | "admin",
    ) => Promise<void>;
    topics: (name: string) => readonly string[];
    /** The service's answer to `code`, by default to the question there. */
    allow: (name: string, code?: string) => void;
    question: (name: string) => string | undefined;
  };
  const inOverview = async (
    options: Parameters<typeof overview>[0],
    run: {
      overrides?: Partial<ModuleCreateRequest>;
      host?: Partial<ModuleCreateRunHost>;
      before?: (page: Overview) => unknown;
    } = {},
  ) => {
    const world = overview(options);
    const setup = await scenario({ membership: member, answers: world.github });
    await run.before?.(world.page);
    const overrides = { ...alone, ...run.overrides };
    const host = { ...runHost(setup), clock: world.clock, ...run.host };
    const begin = () => created(setup, overrides, host);
    return { ...world, setup, begin, ...(await begin()) };
  };
  // A directory lists its entries in an order of the filesystem's own.
  const placed = async (setup: Setup) =>
    (await readdir(join(setup.root, "workspace"))).sort();
  const pageOf = (name: string, data = false) =>
    foundingPage("acme", {
      name,
      description: data
        ? "Data Modulu Lazuria (repository-db)."
        : "Modul Lazuria.",
      data,
    });

  test("where the overview founds them, the command creates nothing: it waits for the person and then puts the content in", async () => {
    expect(pageOf("portal")).toBe(
      "https://dashboard.lazurio.ai/orgs/acme/new-application?name=portal&description=Modul+Lazuria.&insert=true",
    );
    const seen: string[] = [];
    const run = await inOverview({
      act: async (page, seconds) => {
        if (seconds >= 6) await page.found("portal", "read");
        // Before the service let the founder in, nothing is asked.
        if (seconds === 8) seen.push(`${page.asked.length} asked`);
        if (seconds >= 60) page.allow("portal");
      },
    });
    // The base permission shows it, the founder is not in: no content.
    expect(run.report.reason).toBe("founding-not-finished");
    expect(seen).toEqual(["0 asked"]);
    await forget();

    const good = await inOverview({
      act: async (page, seconds) => {
        if (seconds >= 20) await page.found("portal");
        if (seconds >= 26) page.allow("portal");
      },
    });
    expect(good.plan).toMatchObject({
      status: "actionable",
      access: "creator",
      repository: { create: false },
      founding: [{ repository: "Acme/portal", page: pageOf("portal") }],
      warnings: [],
    });
    expect(good.plan.next_steps.join("\n")).toContain(pageOf("portal"));
    expect(good.steps).toEqual([
      "plan done",
      "write done",
      "prepare done",
      "commit done",
      "create done",
      "access done",
      "push done",
      "place done",
      "declare skipped",
      "check done",
    ]);
    expect(good.report.issues.map((issue) => issue.code)).toEqual([
      "declaration-pending",
    ]);
    expect(good.report.repository).toMatchObject({ create: false });
    expect(writes(good.setup)).toEqual([]);
    expect(await pushed("portal")).toContain("refs/heads/main");
    expect(await placed(good.setup)).toEqual(["portal", "web"]);
    expect(
      await git(
        join(good.setup.root, "workspace", "portal"),
        "rev-parse",
        "--abbrev-ref",
        "main@{upstream}",
      ),
    ).toBe("origin/main");
    // The repository's own topics stay, the question and the answer go.
    expect(good.page.topics("portal")).toEqual(["design"]);
  });

  test("an answer that is late, or a command that slept, puts nothing in; the next question does", async () => {
    // Answers the first question 32 seconds after it, and then the second.
    const before: string[] = [];
    const late = await inOverview(
      {
        act: async (page, seconds) => {
          const [, first = ""] = page.asked[0]?.split(" ") ?? [];
          if (seconds === 32) page.allow("portal", first);
          if (seconds === 36) before.push(await pushed("portal"));
          if (seconds >= 40) page.allow("portal");
        },
      },
      { before: (page) => page.found("portal") },
    );
    expect(before).toEqual([""]);
    expect(late.page.asked).toHaveLength(2);
    expect(late.steps).toContain("push done");
    await forget();

    // The answer is in time, but the Machine sleeps before the insertion.
    let slept = false;
    const held: string[] = [];
    const world = overview({
      act: async (page) => {
        if (slept) held.push(await pushed("portal"));
        page.allow("portal");
      },
    });
    await world.page.found("portal");
    const owners = world.github.owners as NonNullable<ContentGitHub["owners"]>;
    const setup = await scenario({
      membership: member,
      answers: {
        ...world.github,
        owners: async (organization) => {
          if (!slept) world.page.skip(40_000);
          slept = true;
          return owners(organization);
        },
      },
    });
    const { steps } = await created(setup, alone, {
      ...runHost(setup),
      clock: world.clock,
    });
    expect(held[0]).toBe("");
    expect(world.page.asked).toHaveLength(2);
    expect(steps).toContain("push done");
  });

  test("whatever is not the founder's own empty repository gets nothing", async () => {
    const allow = (page: Overview) => page.allow("portal");
    for (const [options, before, code] of [
      [{}, undefined, "founding-not-finished"],
      // The person never allows it, or something is in the way there.
      [{}, (page: Overview) => page.found("portal"), "insertion-not-allowed"],
      [
        {
          act: allow,
          people: { "Acme/portal": ["owner", "boss", "colleague"] },
        },
        (page: Overview) => page.found("portal"),
        "access-too-wide",
      ],
      // A list without an Owner is not the whole one.
      [
        { act: allow, people: { "Acme/portal": ["owner"] } },
        (page: Overview) => page.found("portal"),
        "insertion-not-allowed",
      ],
      // Somebody creates the name by hand while the command waits.
      [
        { act: (page: Overview) => page.found("portal", "admin") },
        undefined,
        "repository-exists",
      ],
    ] as const) {
      const run = await inOverview(
        options,
        before === undefined ? {} : { before },
      );
      expect(run.report.reason).toBe(code);
      expect(run.report.status).toBe(
        code === "founding-not-finished" || code === "repository-exists"
          ? "blocked"
          : "action_required",
      );
      expect(run.report.issues[0]?.message).toContain("othing");
      expect(await placed(run.setup)).toEqual(["web"]);
      expect(writes(run.setup)).toEqual([]);
      if (run.page.topics("portal").length > 0) {
        expect(await pushed("portal")).toBe("");
        expect(run.page.topics("portal")).toEqual(["design"]);
      }
      await forget();
    }
    // One there before the plan is refused by it.
    const taken = overview();
    await taken.page.found("portal", "admin");
    const setup = await scenario({ membership: member, answers: taken.github });
    expect((await dryRun(setup, alone)).reason).toBe("repository-exists");
  });

  test("content that came in while the command waited is never pushed over", async () => {
    const run = await inOverview(
      {
        act: async (page) => {
          const clone = join((world as World).home, "other-clone");
          await rm(clone, { recursive: true, force: true });
          await git(
            (world as World).home,
            "clone",
            "--quiet",
            "git@github.com:Acme/portal.git",
            clone,
          );
          await git(clone, "commit", "--quiet", "--allow-empty", "-m", "other");
          await git(
            clone,
            "push",
            "--quiet",
            "origin",
            "HEAD:refs/heads/other",
          );
          page.allow("portal");
        },
      },
      { before: (page) => page.found("portal") },
    );
    expect(run.report.reason).toBe("repository-exists");
    expect(await pushed("portal")).not.toContain("refs/heads/main");
  });

  /** The person founds both at once and allows whatever `allowed` names. */
  const both = (allowed: () => readonly string[]) => ({
    act: async (page: Overview) => {
      await page.found("portal");
      await page.found("portal-data");
      for (const name of allowed()) page.allow(name);
    },
  });

  test("its data go in first, and a run that stopped is finished by the next one, each time after a check", async () => {
    const requests: DataInitRequest[] = [];
    let allowed = ["portal-data"];
    const run = await inOverview(
      both(() => allowed),
      { overrides: { data: true }, host: { initData: fakeInit(requests) } },
    );
    expect(run.plan.founding).toEqual([
      { repository: "Acme/portal", page: pageOf("portal") },
      { repository: "Acme/portal-data", page: pageOf("portal-data", true) },
    ]);
    expect(run.report).toMatchObject({
      status: "action_required",
      reason: "insertion-not-allowed",
    });
    const data = await pushed("portal-data");
    expect(data).toContain("refs/heads/v3");
    expect(await pushed("portal")).toBe("");
    expect(await placed(run.setup)).toEqual(["web"]);
    // What goes in is complete here before anybody is asked.
    expect(requests[0]?.staging).toBeDefined();

    // The next one takes exactly those data, after a check of its own.
    allowed = ["portal"];
    const unchecked = await run.begin();
    expect(unchecked.report.reason).toBe("data-insertion-not-allowed");
    expect(await placed(run.setup)).toEqual(["web"]);
    allowed = ["portal", "portal-data"];
    const again = await run.begin();
    expect(again.plan.plan).toBe(run.plan.plan);
    expect(again.report.issues.map((issue) => issue.code)).toEqual([
      "declaration-pending",
    ]);
    expect(again.report.issues[0]?.message).toContain("workspace/portal/db");
    expect(await pushed("portal-data")).toBe(data);
    const mount = join(run.setup.root, "workspace", "portal", "db");
    expect(data).toContain(await git(mount, "rev-parse", "HEAD"));
    expect(await git(mount, "rev-parse", "--abbrev-ref", "v3@{upstream}")).toBe(
      "origin/v3",
    );
    expect(await git(mount, "status", "--porcelain")).toBe("");

    // So does one that lost only the placing: nothing is pushed again.
    const source = await pushed("portal");
    await rm(join(run.setup.root, "workspace", "portal"), { recursive: true });
    const last = await run.begin();
    expect(last.report.issues.map((issue) => issue.code)).toEqual([
      "declaration-pending",
    ]);
    expect(await pushed("portal")).toBe(source);
    expect(await placed(run.setup)).toEqual(["portal", "web"]);
  });

  test("content that is not this plan's own, or that others reach by now, is never mounted", async () => {
    const people: Record<string, Listed> = {};
    const requests: DataInitRequest[] = [];
    let allowed = ["portal-data"];
    const run = await inOverview(
      { ...both(() => allowed), people },
      { overrides: { data: true }, host: { initData: fakeInit(requests) } },
    );
    expect(run.report.reason).toBe("insertion-not-allowed");
    allowed = ["portal", "portal-data"];
    // Somebody was let in since.
    people["Acme/portal-data"] = ["owner", "boss", "colleague"];
    expect((await run.begin()).report.reason).toBe("data-access-too-wide");
    people["Acme/portal-data"] = ["owner", "boss"];
    // One commit on the same branch, of somebody else's content.
    const clone = join((world as World).home, "other-data");
    await rm(clone, { recursive: true, force: true });
    await git(
      (world as World).home,
      "init",
      "--quiet",
      "--initial-branch=v3",
      clone,
    );
    await writeFile(join(clone, "theirs"), "theirs\n");
    await git(clone, "add", "--all");
    await git(clone, "commit", "--quiet", "-m", "theirs");
    await git(
      clone,
      "push",
      "--quiet",
      "--force",
      "git@github.com:Acme/portal-data.git",
      "v3",
    );
    const theirs = await pushed("portal-data");
    const refused = await run.begin();
    expect(refused.report.reason).toBe("data-repository-exists");
    expect(await pushed("portal-data")).toBe(theirs);
    expect(await pushed("portal")).toBe("");
    expect(await placed(run.setup)).toEqual(["web"]);
    // With a second commit already the plan refuses it.
    await git(clone, "commit", "--quiet", "--allow-empty", "-m", "more");
    await git(
      clone,
      "push",
      "--quiet",
      "git@github.com:Acme/portal-data.git",
      "v3",
    );
    expect((await dryRun(run.setup, { ...alone, data: true })).reason).toBe(
      "data-repository-exists",
    );
  });

  test("a delay after the last check, right before either push starts, asks again", async () => {
    const setups = overview(both(() => ["portal", "portal-data"]));
    const setup = await scenario({
      membership: member,
      answers: setups.github,
    });
    const real = operatorGit();
    const refused: string[] = [];
    const empty: string[] = [];
    const { steps } = await created(
      setup,
      { ...alone, data: true },
      {
        ...runHost(setup),
        clock: setups.clock,
        initData: fakeInit([]),
        git: {
          ...real,
          async pushOrigin(directory, remote, branch, mayStart) {
            if (refused.includes(branch))
              return real.pushOrigin(directory, remote, branch, mayStart);
            refused.push(branch);
            setups.page.skip(40_000);
            const answer = await real.pushOrigin(
              directory,
              remote,
              branch,
              mayStart,
            );
            expect(answer).toBe("not-started");
            empty.push(
              await pushed(branch === "v3" ? "portal-data" : "portal"),
            );
            return answer;
          },
        },
      },
    );
    expect(refused).toEqual(["v3", "main"]);
    expect(empty).toEqual(["", ""]);
    expect(setups.page.asked).toHaveLength(4);
    expect(steps).toContain("push done");
  });

  test("data that cannot be prepared ask nobody and leave everything empty", async () => {
    const run = await inOverview(
      both(() => ["portal", "portal-data"]),
      {
        overrides: { data: true },
        host: { initData: fakeInit([], "no engine") },
      },
    );
    expect(run.report).toMatchObject({
      status: "blocked",
      reason: "data-init-failed",
    });
    expect(run.page.asked).toEqual([]);
    expect(await placed(run.setup)).toEqual(["web"]);
  });

  test("an Owner founds one as before, also where the overview does it for Members", async () => {
    const { github } = answers({
      governance: { member_applications: "service" },
      owners: ["owner", "boss"],
    });
    const setup = await scenario({ answers: github });
    const { plan, steps } = await created(setup, alone);
    expect(plan.founding).toBeUndefined();
    expect(steps).toContain("create done");
    expect(writes(setup)).toEqual(["portal"]);
  });

  test("the time since a question is the Machine's own, its sleep included, whatever the wall clock says", async () => {
    let uptime = "100.00 1.00\n";
    const wall = spyOn(Date, "now").mockReturnValue(1_000_000);
    const steady = spyOn(performance, "now").mockReturnValue(5_000);
    try {
      const since = uptimeStopwatch(() => uptime)();
      // It slept 40 seconds and woke with its wall clock set back: neither
      // of the other two clocks tells.
      wall.mockReturnValue(900_000);
      uptime = "140.00 1.00\n";
      expect(since()).toBe(40_000);
      // What does not say the time proves no time.
      uptime = "";
      expect(since()).toBe(Number.POSITIVE_INFINITY);
    } finally {
      wall.mockRestore();
      steady.mockRestore();
    }
    const unknown = uptimeStopwatch(() => {
      throw new Error("no /proc");
    });
    expect(unknown()()).toBe(Number.POSITIVE_INFINITY);
    const here = foundingClock.stopwatch();
    await foundingClock.sleep(50);
    expect(here()).toBeGreaterThan(20);
    expect(here()).toBeLessThan(10_000);
    expect(foundingClock.code()).toMatch(/^[0-9a-f]{24}$/);

    // Without it the command asks nobody and puts nothing in.
    const run = await inOverview(
      { act: (page) => page.found("portal") },
      {
        host: {
          clock: { ...foundingClock, stopwatch: unknown },
        },
      },
    );
    expect(run.report).toMatchObject({
      status: "blocked",
      reason: "clock-unavailable",
    });
  });

  test("through the CLI: --private or --teams, never both or neither", async () => {
    const setup = await scenario({
      membership: member,
      repositories: rootAs("read"),
      answers: answers().github,
    });
    const cli = async (args: string[], json = true) => {
      const lines: string[] = [];
      const code = await runModuleCreateCommand(
        [
          ...["module", "create", ...args, "--stack", "none"],
          ...["--dry-run", "--folder", setup.folder],
          ...(json ? ["--json"] : []),
        ],
        {
          identity: {
            version: "1.0.0",
            commit: "0".repeat(40),
            target: "fixture",
          },
          platform: process.platform,
          env: { HOME: (world as World).home },
          executable: join((world as World).home, "lazurio"),
          hostedFolder: async () => undefined,
          cwd: setup.root,
        },
        (line) => lines.push(line),
        () => runHost(setup),
      );
      return { code, lines };
    };
    const dry = await cli(["Acme/handbook", "--private"]);
    expect(dry.code).toBe(0);
    expect(JSON.parse(dry.lines.at(-1) as string)).toMatchObject({
      status: "actionable",
      access: "creator",
    });
    const text = (await cli(["Acme/handbook", "--private"], false)).lines.join(
      "\n",
    );
    expect(text).toContain("only its creator and the Organization's Owners");
    expect(text).not.toContain("Task worktree");
    for (const args of [
      ["Acme/handbook"],
      ["Acme/handbook", "--private", "--teams", "sales"],
      ["personalspace/handbook", "--private"],
    ])
      await expect(cli(args)).rejects.toThrow("--private");
  });
});
