import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { parseModuleManifest } from "../src/modules/manifest";
import { parsePreparationDeclaration } from "../src/modules/preparation-declaration";
import { readModuleApplication } from "../src/modules/read-application";
import { parseAppRuntime } from "../src/modules/runtime";
import {
  defaultScaffoldVersions,
  environmentPorts,
  insertModulePortPoolText,
  insertModuleSlotText,
  ModuleScaffoldError,
  type ModuleScaffoldInput,
  type ModuleScaffoldPlan,
  type ModuleSlot,
  moduleScaffoldDefaultPort,
  moduleScaffoldLayers,
  moduleScaffoldStacks,
  moduleScaffoldTreeHash,
  moduleStackProfile,
  personalModulePortPool,
  planModuleScaffold,
  replaceModuleSlotText,
  reservedModuleSlugs,
  scaffoldZodVersion,
  stackProfilesRelease,
  stackProfileUrl,
  templateTargetPath,
} from "../src/modules/scaffold";
import { moduleTemplates } from "../src/modules/scaffold-templates";
import { readFolderCatalog } from "../src/organizations/catalog";
import { heldBy } from "./fixtures/catalog-folder";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import {
  personalspaceTemplateManifest,
  personalspaceTemplateSlots,
} from "./fixtures/personalspace-template";

// The single module generator (decision F52), ported from the root's
// `lazurio/module-scaffold.test.mjs` at HumanAndMachines/Lazurio a5615be0:
// the same plans, ports, refusals and slot insert, the Organization form
// byte for byte equal to the root's, and the personal form. Where the root
// measured a generated module with `lazurio module setup`, which the Platform
// does not have yet (#423), these tests check what the Platform itself reads:
// the module manifest, each app's runtime and preparation, and the catalog.
// Synthetic names only.

// A fixed Bun, so the plans below stay the same when Lazurio carries another.
const versions = { bun: "1.4.4", ...defaultScaffoldVersions };
const pool = { start: 24_000, end: 24_099 };
const organization = {
  kind: "organization",
  slug: "Acme",
  githubOrg: "AcmeHQ",
  teams: ["core", "web"],
} as const;

function plan(overrides: Partial<ModuleScaffoldInput> = {}) {
  return planModuleScaffold({
    owner: organization,
    slug: "portal",
    stack: "vite-react",
    pool,
    existingSlots: [{ path: "workspace/Billing", slug: "billing" }],
    takenPorts: [24_000],
    templates: moduleTemplates,
    versions,
    ...overrides,
  });
}

// A person's module in their Personalspace, which still declares the
// template's example slot (as `lazurio personalspace install` leaves it, #377).
function personal(overrides: Partial<ModuleScaffoldInput> = {}) {
  return planModuleScaffold({
    owner: { kind: "personal", login: "example" },
    slug: "notes",
    stack: "vite-react",
    pool: personalModulePortPool,
    existingSlots: personalspaceTemplateSlots,
    takenPorts: [],
    templates: moduleTemplates,
    versions,
    ...overrides,
  });
}

function expectCode(run: () => unknown, code: string) {
  let error: unknown;
  try {
    run();
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(ModuleScaffoldError);
  expect((error as ModuleScaffoldError).code).toBe(code as never);
  return error as ModuleScaffoldError;
}

/** A text of a module without data as it reads in generation app/v3. */
const atGeneration = (text: string): string =>
  text
    .replaceAll("app/v1", "app/v3")
    .replaceAll("-app-v1", "-app-v3")
    .replaceAll("-portal-v1", "-portal-v3");

function file(result: ModuleScaffoldPlan, path: string): string {
  const entry = result.files.find((item) => item.path === path);
  if (!entry) throw new Error(`${path} is not in the plan`);
  return entry.content;
}

// planModuleScaffold of HumanAndMachines/Lazurio a5615be0 over its own
// templates, for the same input as `plan()` (Acme, AcmeHQ, the pool
// 24000-24099, billing on 24000, the slug portal): the port keeps it. The
// three static stacks have since declared their build output (decision F58:
// `build_output`, for vite-react `static_fallback`, and a line of their
// README), so their hashes are the root's plus that change; the root's
// were 1fcd5e2d… (vite-react), 6050c38e… (astro) and a01509c8…
// (astro-starlight). Since the stack profiles' release 2026.11 (decision
// F69) every stack with a Bun app pins that release's tools, runs its tests
// in `check` and names its profile in its README, and Bun is 1.4.4, so only
// `none` keeps the root's hash; before it they were ddb885f1… (vite-react),
// ed2e5210… (astro), 43278ddd… (astro-starlight), ac73b3f7… (bun-service)
// and 4d7a1b23… (python-uv). Since the tools for agents (Module Standard,
// MS-16) a bun-service answers /mcp with its tool registry
// (`src/agent-tools.ts` and its test); before it bun-service was 7b725564….
// Since the stack profiles' release 2027.01 (module-kit v0.5.0) every stack
// with a Bun app or a Python app pins v0.5.0 and its README names 2027.01;
// before it they were 30ea162d… (vite-react), 19a02de5… (astro), 3af81980…
// (astro-starlight), 3b836cc9… (bun-service) and 805de1ea… (python-uv).
// Since the stack profiles' release 2027.02 (module-kit v0.6.0) they pin v0.6.0
// and name 2027.02; before it they were 68f06ccb… (vite-react), a7b32d90…
// (astro), 4b57e3cf… (astro-starlight), b1d07a62… (bun-service) and
// d79d8624… (python-uv).
// Since the stack profiles' release 2027.03 (repository-db v3.4.0 in app-data)
// every Bun stack names 2027.03; before it they were 7d9bac72… (vite-react),
// e4745a5d… (astro), b16be9b7… (astro-starlight) and 6c2386ba…
// (bun-service). python-uv names no profile release and keeps its hash.
// Since the stack profiles' release 2027.04 (module-kit v0.7.0, the DEV
// frame) every stack with an app pins v0.7.0 and every Bun stack names
// 2027.04, and vite-react registers viteDevFramePlugin; before it they were
// 232b011f… (vite-react), 23417bec… (astro), 07fa36e6… (astro-starlight),
// 0db66850… (bun-service) and 446af188… (python-uv).
// Since the stack profiles' release 2027.05 (module-kit v0.9.0, the unix
// socket of an Application host) every stack with an app pins v0.9.0, every
// Bun stack names 2027.05, and the servers of bun-service, vite-react --data
// and python-uv listen through endpoint and serveOptions; before it they were
// 23f90f7e… (vite-react), 4cc04fba… (astro), 31d558bf… (astro-starlight),
// 31f3b466… (bun-service) and 69047960… (python-uv). Its AGENTS.md names the
// Application host's socket beside host and port, so `none` changes too;
// before it `none` was 3b74e3ee…, the root's hash.
// Since the stack profiles' release 2027.06 (module-kit v0.10.0, the view
// preview of a Module version) every stack with an app pins v0.10.0 and every
// Bun stack names 2027.06; `none` does not change. Before it they were
// 4fef3745… (vite-react), a9424311… (astro), c6eda586… (astro-starlight),
// d03a9f04… (bun-service) and 422fc0c4… (python-uv).
// Since the stacks whose fresh Module is ready-for-live get the job
// lazurio-readiness (#1463) vite-react, astro and astro-starlight change;
// bun-service, python-uv and `none` do not. Before it they were 57fb9d48…
// (vite-react), ed478c65… (astro), 1c8200b9… (astro-starlight) and 3c90edf5…
// (the plan with a display name and a Team).
// Since the files that matched public starters are replaced (2027-01-02)
// vite-react, astro and astro-starlight change; before it they were cfe393e4…
// (vite-react), 84afef81… (astro), e731e756… (astro-starlight) and bf438419…
// (the plan with a display name and a Team).
const rootTreeHashes: Readonly<Record<string, string>> = {
  "vite-react":
    "sha256:ccd7784d03f11bbdac4e0397b678025db9c34067278806b170fc821349ecd4b8",
  astro:
    "sha256:973c4a70acc742c3199ad08f77a3869076ba57213174441832b3a8aa46d99d85",
  "astro-starlight":
    "sha256:59817584284dfb4d23b0acb1641279544be4dd3a81a3612e764e7460595c16df",
  "bun-service":
    "sha256:77fce594701ef55cd0ced17d16fcfd8fb5b24f80e698c548adfec9b2990002ff",
  "python-uv":
    "sha256:378c581446dbbc5738ab08bf3b303ee7ef9389ae1d856a903c8eb902e0bdced2",
  none: "sha256:d67ab2deff0ec7e285350db6b9bf929630b3a9b6ee5dd7f7f993f7649d24190d",
};

describe("planModuleScaffold, the Organization form", () => {
  test("an Organization's plan is the root's at a5615be0 with the stack profiles, file for file", () => {
    for (const stack of moduleScaffoldStacks)
      expect(plan({ stack }).treeHash, stack).toBe(
        rootTreeHashes[stack] as string,
      );
    expect(
      plan({ displayName: "Zákaznický portál", teams: ["web"] }).treeHash,
    ).toBe(
      "sha256:1cc25336ee1c5479f4a5abb3ca7a4d3188c01bb2215edd5d569329b039e21ed5",
    );
  });

  test("is deterministic and hashes the sorted tree", () => {
    const first = plan({ displayName: "Zákaznický portál", teams: ["web"] });
    const second = plan({ displayName: "Zákaznický portál", teams: ["web"] });
    expect(second).toEqual(first);
    expect(first.treeHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(moduleScaffoldTreeHash([...first.files].reverse())).toBe(
      first.treeHash,
    );
    expect(first.files.map((entry) => entry.path)).toEqual(
      [...first.files.map((entry) => entry.path)].sort(),
    );
    expect(
      plan({ displayName: "Jiný portál", teams: ["web"] }).treeHash,
    ).not.toBe(first.treeHash);
    expect(first.scope).toBe("organization");
    expect(first.owner).toBe("Acme");
    expect(first.generatedByInstall).toEqual(["app/v1/bun.lock"]);
  });

  test("allocates the slug-derived free pool port and writes the exact slot", () => {
    const result = plan({ displayName: "Zákaznický portál", teams: ["web"] });
    expect(result.lease).toEqual({
      id: "main",
      host: "127.0.0.1",
      port: 24_009,
    });
    expect(result.slot).toEqual({
      path: "workspace/portal",
      slug: "portal",
      space: "workspace",
      teams: ["web"],
      category: "application",
      default_access: "expected",
      required_roles: ["*"],
      source_of_truth: "git-native",
      status: "active",
      notes:
        "Zákaznický portál: Modul založený příkazem lazurio module create (stack vite-react).",
      git: { url: "git@github.com:AcmeHQ/portal.git", branch: "main" },
    });
    expect(JSON.parse(file(result, "lazurio.module.json"))).toEqual({
      schema_version: "lazurio.module.v1",
      id: "portal",
      company: "Acme",
      tcp_port_policy: { mode: "single" },
      port_leases: [{ id: "main", host: "127.0.0.1", port: 24_009 }],
      apps: ["app/v1/package.json"],
      default_app: "app/v1/package.json",
    });
    expect(plan({ port: 24_050 }).lease?.port).toBe(24_050);
    expect(plan().slot.teams).toBeUndefined();
  });

  test("two different slugs against the same state get different ports", () => {
    // Two work branches cannot see each other's unmerged module; the default
    // starts at pool.start + (sha256(slug)[0..4] mod pool size), so they do
    // not both take the lowest free port. Exact values pin the algorithm.
    expect(plan({ slug: "portal" }).lease?.port).toBe(24_009);
    expect(plan({ slug: "crm" }).lease?.port).toBe(24_003);
    expect(plan({ slug: "helpdesk" }).lease?.port).toBe(24_027);
    // The hashed start is taken: walk forward to the next free port.
    expect(
      plan({ slug: "portal", takenPorts: [24_000, 24_009, 24_010] }).lease
        ?.port,
    ).toBe(24_011);
  });

  test("the default port wraps around from the pool end to the pool start", () => {
    // "wiki" hashes to offset 96; 24096-24099 are taken, 24000 is billing's.
    expect(
      plan({
        slug: "wiki",
        takenPorts: [24_000, 24_096, 24_097, 24_098, 24_099],
      }).lease?.port,
    ).toBe(24_001);
    expect(moduleScaffoldDefaultPort("wiki", pool)).toBe(24_096);
    expect(
      moduleScaffoldDefaultPort(
        "wiki",
        pool,
        new Set([24_096, 24_097, 24_098, 24_099, 24_000]),
      ),
    ).toBe(24_001);
    expect(
      moduleScaffoldDefaultPort(
        "wiki",
        { start: 24_000, end: 24_000 },
        new Set([24_000]),
      ),
    ).toBeNull();
  });

  test("the same input gives the same port and tree hash; the port changes the hash", () => {
    for (const slug of ["portal", "crm", "wiki"]) {
      const first = plan({ slug });
      const second = plan({ slug });
      expect(second.lease).toEqual(first.lease);
      expect(second.treeHash).toBe(first.treeHash);
    }
    expect(plan({ slug: "portal" }).treeHash).not.toBe(
      plan({ slug: "portal", port: 24_050 }).treeHash,
    );
  });

  test("the none stack is the no-app module without a lease even without a pool", () => {
    const result = plan({ stack: "none", pool: null });
    expect(JSON.parse(file(result, "lazurio.module.json"))).toEqual({
      schema_version: "lazurio.module.v1",
      id: "portal",
      company: "Acme",
      tcp_port_policy: { mode: "none" },
      port_leases: [],
      apps: [],
    });
    expect(result.lease).toBeNull();
    expect(result.slot.category).toBe("workspace");
    expect(file(result, "README.md")).toContain(
      "lazurio module setup <cesta k Modulu> --root <Lazurio root> --json",
    );
  });

  test("a guest Module of another Organization never takes a slug of the host's own (DEV-6694)", () => {
    const guest = {
      path: "workspace/HomeOrg_GEN3/knowledgebase",
      slug: "knowledgebase",
      home_organization: "HomeOrg",
    };
    expect(
      plan({ slug: "knowledgebase", existingSlots: [guest] }).modulePath,
    ).toBe("workspace/knowledgebase");
    expectCode(
      () =>
        plan({
          slug: "knowledgebase",
          existingSlots: [
            guest,
            { path: "workspace/knowledgebase", slug: "knowledgebase" },
          ],
        }),
      "slot_exists",
    );
  });
});

describe("planModuleScaffold, every stack", () => {
  test("renders without leftover placeholders, with the runtime and preparation the Platform reads", () => {
    for (const owner of ["organization", "personal"] as const)
      for (const stack of moduleScaffoldStacks) {
        const result =
          owner === "organization"
            ? plan({ stack, slug: `x-${stack}` })
            : personal({ stack, slug: `x-${stack}` });
        const label = `${owner} ${stack}`;
        for (const entry of result.files) {
          expect(entry.content.includes("{{"), `${label}: ${entry.path}`).toBe(
            false,
          );
          expect(
            entry.path.includes("{{") ||
              entry.path.endsWith(".tmpl") ||
              /(^|\/)dot-/.test(entry.path),
            label,
          ).toBe(false);
        }
        const paths = result.files.map((entry) => entry.path);
        expect(paths, label).toEqual(
          expect.arrayContaining([
            "AGENTS.md",
            "README.md",
            ".gitignore",
            "lazurio.module.json",
          ]),
        );
        const manifest = parseModuleManifest(
          JSON.parse(file(result, "lazurio.module.json")),
        );
        expect(manifest.company, label).toBe(
          owner === "organization" ? "Acme" : "example",
        );
        if (stack === "none") {
          expect(paths, label).toEqual([
            ".gitignore",
            "AGENTS.md",
            "README.md",
            "lazurio.module.json",
          ]);
          expect(result.lease).toBeNull();
          expect(result.generatedByInstall).toEqual([]);
          continue;
        }
        expect(paths, label).toEqual(
          expect.arrayContaining([
            ".github/workflows/check.yml",
            "app/v1/package.json",
          ]),
        );
        const packageJson = JSON.parse(file(result, "app/v1/package.json"));
        expect(packageJson.packageManager).toBe(`bun@${versions.bun}`);
        const runtime = parseAppRuntime(packageJson.lazurio.runtime);
        expect(runtime.id, label).toBe(
          `${owner === "organization" ? "acme" : "personalspace"}-x-${stack}-v1`,
        );
        expect(runtime.company, label).toBe(manifest.company);
        expect(packageJson.scripts.check).toBeString();
        expect(packageJson.scripts.test).toBeString();
        if (stack === "python-uv") {
          expect(packageJson.lazurio.preparation).toMatchObject({
            runtime: "uv",
            uv_version: defaultScaffoldVersions.uv,
          });
          // What the plan's warning says: this Platform does not read the uv
          // preparation yet (DEV-6634 W0-5).
          expect(() =>
            parsePreparationDeclaration(packageJson.lazurio.preparation),
          ).toThrow();
          expect(result.generatedByInstall).toEqual(["app/v1/uv.lock"]);
          expect(result.warnings[0]).toContain("uv preparation");
        } else {
          parsePreparationDeclaration(packageJson.lazurio.preparation);
          expect(packageJson.lazurio.preparation.runtime).toBeUndefined();
          expect(packageJson.dependencies["@lazurio/module-kit"]).toBe(
            `github:Lazurio/module-kit#v${defaultScaffoldVersions.moduleKit}`,
          );
          expect(paths).toContain("app/v1/tests/start.test.ts");
          expect(file(result, ".github/workflows/check.yml")).toContain(
            "bun install --frozen-lockfile",
          );
          expect(result.warnings).toEqual([]);
        }
      }
  });

  test("the Python declaration in pyproject.toml equals the one in package.json", () => {
    const result = plan({ stack: "python-uv", slug: "data-sync" });
    const pyproject = Bun.TOML.parse(file(result, "app/v1/pyproject.toml")) as {
      tool: { lazurio: unknown };
      project: { scripts: unknown };
    };
    const packageJson = JSON.parse(file(result, "app/v1/package.json"));
    expect(pyproject.tool.lazurio).toEqual(packageJson.lazurio);
    expect(pyproject.project.scripts).toEqual({
      "data-sync": "data_sync.server:main",
    });
    expect(packageJson.scripts.dev).toBe("uv run --no-sync data-sync");
    expect(result.files.map((entry) => entry.path)).toContain(
      "app/v1/src/data_sync/server.py",
    );
  });

  test("refuses invalid input with stable codes", () => {
    expectCode(() => plan({ stack: "next" }), "unknown_stack");
    for (const slug of [
      "Portal",
      "portal-",
      "-portal",
      "por--tal",
      "9portal",
      "portal_x",
      "a".repeat(51),
      "",
    ])
      expectCode(() => plan({ slug }), "invalid_slug");
    for (const slug of [
      "productionspace",
      "personalspace",
      "mission-control",
      "launchpad",
      // The gateway's labels: a module's hostname is its slug.
      "t3code",
      "mausbot",
      "mausbot-webhook",
      "browser",
      "oauth2",
      "api",
      "well-known",
    ])
      expectCode(() => plan({ slug }), "reserved_slug");
    for (const displayName of [
      "",
      "   ",
      'Portál "x"',
      "<b>",
      "a{{slug}}",
      "x".repeat(81),
      "line\nbreak",
    ])
      expectCode(() => plan({ displayName }), "invalid_display_name");
    expectCode(() => plan({ teams: ["Web"] }), "invalid_team");
    expectCode(() => plan({ teams: ["web", "web"] }), "invalid_team");
    expectCode(() => plan({ teams: ["sales"] }), "unknown_team");
    expectCode(
      () =>
        plan({
          owner: { kind: "organization", slug: "Acme", githubOrg: "" },
        }),
      "invalid_organization",
    );
    expectCode(
      () => plan({ versions: { ...versions, bun: "latest" } }),
      "invalid_versions",
    );
    expectCode(() => plan({ slug: "billing" }), "slot_exists");
    expectCode(
      () => plan({ existingSlots: [{ path: "workspace/Portal" }] }),
      "slot_exists",
    );
    expectCode(() => plan({ pool: null }), "pool_missing");
    expectCode(
      () => plan({ pool: { start: 24_099, end: 24_000 } }),
      "pool_invalid",
    );
    expectCode(() => plan({ stack: "none", port: 24_010 }), "port_not_allowed");
    expectCode(() => plan({ port: 23_999 }), "port_outside_pool");
    expectCode(() => plan({ port: 24_000 }), "port_taken");
    expectCode(
      () =>
        plan({
          takenPorts: Array.from({ length: 100 }, (_, index) => 24_000 + index),
        }),
      "pool_exhausted",
    );
    const broken = {
      layers: {
        ...moduleTemplates.layers,
        none: [{ path: "README.md.tmpl", content: "{{unknown}}" }],
      },
    };
    expectCode(
      () => plan({ stack: "none", templates: broken }),
      "template_invalid",
    );
    const escaping = {
      layers: {
        ...moduleTemplates.layers,
        none: [{ path: "../README.md.tmpl", content: "x" }],
      },
    };
    expectCode(
      () => plan({ stack: "none", templates: escaping }),
      "template_invalid",
    );
    for (const slug of reservedModuleSlugs)
      expectCode(() => personal({ slug }), "reserved_slug");
  });

  test("template names map dot- segments and drop .tmpl", () => {
    expect(templateTargetPath("dot-github/workflows/check.yml.tmpl")).toBe(
      ".github/workflows/check.yml",
    );
    expect(templateTargetPath("dot-gitignore.tmpl")).toBe(".gitignore");
    expect(templateTargetPath("app/v1/tests/start.test.ts.tmpl")).toBe(
      "app/v1/tests/start.test.ts",
    );
    expect(templateTargetPath("app/v1/src/dotenv.ts")).toBe(
      "app/v1/src/dotenv.ts",
    );
  });
});

describe("planModuleScaffold, the personal form", () => {
  test("the module is the person's: company, runtime id, repository and a private slot", () => {
    const result = personal({ displayName: "Poznámky" });
    expect(result.scope).toBe("personal");
    expect(result.owner).toBe("example");
    const lease = { id: "main", host: "127.0.0.1" as const, port: 23_052 };
    expect(result.lease).toEqual(lease);
    expect(JSON.parse(file(result, "lazurio.module.json"))).toEqual({
      schema_version: "lazurio.module.v1",
      id: "notes",
      company: "example",
      tcp_port_policy: { mode: "single" },
      port_leases: [lease],
      apps: ["app/v1/package.json"],
      default_app: "app/v1/package.json",
    });
    const runtime = JSON.parse(file(result, "app/v1/package.json")).lazurio
      .runtime;
    expect(runtime).toMatchObject({
      id: "personalspace-notes-v1",
      company: "example",
      module: "notes",
      title: "Poznámky",
    });
    expect(result.slot).toEqual({
      path: "workspace/notes",
      slug: "notes",
      space: "workspace",
      category: "application",
      default_access: "private",
      required_roles: ["owner"],
      source_of_truth: "git-native",
      status: "active",
      notes:
        "Poznámky: osobní Modul založený příkazem lazurio module create (stack vite-react).",
      git: { url: "git@github.com:example/notes.git", branch: "main" },
    });
  });

  test("its own files name the person's space, the personal pool and personalspace/<module>", () => {
    for (const stack of moduleScaffoldStacks) {
      const result = personal({ stack });
      // No file says the module belongs to an Organization; only the rules
      // in AGENTS.md name one, to say it is none.
      for (const entry of result.files)
        if (entry.path !== "AGENTS.md")
          expect(entry.content, `${stack}: ${entry.path}`).not.toContain(
            "Organizace",
          );
      const readme = file(result, "README.md");
      expect(readme).toContain("Modul `notes` osobního prostoru `example`");
      if (stack !== "none" && stack !== "python-uv")
        expect(readme).toContain(
          "`lazurio module start personalspace/notes --json`",
        );
      if (stack === "none")
        expect(readme).toContain("lazurio module list personalspace --json");
      else expect(readme).toContain("lease `main` z osobního poolu");
      const agents = file(result, "AGENTS.md");
      expect(agents).toContain("Modul `notes` osobního prostoru `example`");
      expect(agents).toContain("`lazurio module create personalspace/notes`");
      expect(agents).toContain("soukromý repozitář `example/notes`");
      expect(agents).toContain("nemá Organizaci ani Teamy");
      expect(agents).not.toContain("root repa Organizace");
    }
    expect(file(personal(), "app/v1/src/App.tsx")).toContain(
      "Modul {MODULE} osobního prostoru {ORGANIZATION} běží",
    );
  });

  test("the template's example slot is a declared slot, not a conflict; its own name is", () => {
    // `workspace/personal-notes`, without a repository, stays as it is.
    expect(personal({ slug: "notes" }).slot.path).toBe("workspace/notes");
    expectCode(() => personal({ slug: "personal-notes" }), "slot_exists");
  });

  test("refuses Teams, an invalid login and a port outside the personal pool", () => {
    expectCode(() => personal({ teams: ["core"] }), "teams_not_allowed");
    expectCode(
      () => personal({ owner: { kind: "personal", login: "-x" } }),
      "invalid_owner",
    );
    for (const login of ["ab-", "a".repeat(40), ""])
      expectCode(
        () => personal({ owner: { kind: "personal", login } }),
        "invalid_owner",
      );
    expect(
      personal({ owner: { kind: "personal", login: "a-b" } }).slot.git?.url,
    ).toBe("git@github.com:a-b/notes.git");
    expectCode(() => personal({ port: 24_009 }), "port_outside_pool");
    expect(personal({ port: 23_000 }).lease?.port).toBe(23_000);
    // Whatever pool the caller read, a personal module never leases from an
    // Organization's range, its own port neither.
    for (const pool of [
      { start: 24_000, end: 24_099 },
      { start: 22_950, end: 23_050 },
      { start: 23_050, end: 23_150 },
    ]) {
      expectCode(() => personal({ pool }), "pool_invalid");
      expectCode(() => personal({ pool, port: pool.start }), "pool_invalid");
    }
    expect(
      personal({ pool: { start: 23_010, end: 23_019 } }).lease?.port,
    ).toBeGreaterThanOrEqual(23_010);
  });

  test("the reserved personal pool: 100 ports below every Organization pool, clear of the Environment's own and of every ephemeral range", () => {
    expect(personalModulePortPool).toEqual({ start: 23_000, end: 23_099 });
    expect(personalModulePortPool.end - personalModulePortPool.start + 1).toBe(
      100,
    );
    for (const port of environmentPorts)
      expect(
        port < personalModulePortPool.start ||
          port > personalModulePortPool.end,
        String(port),
      ).toBe(true);
    // Organization pools on record start at 24000; the Machines example's
    // is 20100-20199. Linux's ephemeral range starts at 32768.
    expect(personalModulePortPool.end).toBeLessThan(24_000);
    expect(personalModulePortPool.start).toBeGreaterThan(20_199);
    expect(personalModulePortPool.end).toBeLessThan(32_768);
  });
});

describe("insertModuleSlotText", () => {
  const slot = {
    path: "workspace/portal",
    slug: "portal",
    required_roles: ["*"],
  } as unknown as ModuleSlot;

  test("adds the slot after the last workspace slot and keeps every other byte", () => {
    const text = [
      "{",
      '  "company": "Acme",',
      '  "module_slots": [',
      '    { "path": "infra", "required_roles": ["admin"] },',
      "    {",
      '      "path": "workspace/billing",',
      '      "required_roles": ["*"]',
      "    },",
      '    {"path": "productionspace/firmware", "required_roles": []}',
      "  ],",
      '  "notes": "ž"',
      "}",
      "",
    ].join("\n");
    const next = insertModuleSlotText(text, slot);
    const inserted = [
      ",",
      "    {",
      '      "path": "workspace/portal",',
      '      "slug": "portal",',
      '      "required_roles": [',
      '        "*"',
      "      ]",
      "    }",
    ].join("\n");
    const anchor =
      text.indexOf('    },\n    {"path": "productionspace') + "    }".length;
    expect(next).toBe(
      `${text.slice(0, anchor)}${inserted}${text.slice(anchor)}`,
    );
    expect(
      JSON.parse(next).module_slots.map((item: { path: string }) => item.path),
    ).toEqual([
      "infra",
      "workspace/billing",
      "workspace/portal",
      "productionspace/firmware",
    ]);
  });

  test("appends without a workspace slot and fills an empty array", () => {
    const withoutWorkspace =
      '{\n  "module_slots": [\n    { "path": "infra" }\n  ]\n}\n';
    expect(
      JSON.parse(insertModuleSlotText(withoutWorkspace, slot)).module_slots.at(
        -1,
      ),
    ).toEqual(slot);
    const empty = '{\n  "company": "Acme",\n  "module_slots": []\n}\n';
    expect(insertModuleSlotText(empty, slot)).toBe(
      '{\n  "company": "Acme",\n  "module_slots": [\n    {\n      "path": "workspace/portal",\n      "slug": "portal",\n      "required_roles": [\n        "*"\n      ]\n    }\n  ]\n}\n',
    );
  });

  test("puts a personal module after the template's example slot, byte for byte", () => {
    const result = personal();
    const next = insertModuleSlotText(
      personalspaceTemplateManifest,
      result.slot,
    );
    const close = personalspaceTemplateManifest.lastIndexOf("\n  ]\n}");
    expect(next).toBe(
      `${personalspaceTemplateManifest.slice(0, close)},\n    ${JSON.stringify(result.slot, null, 2).split("\n").join("\n    ")}${personalspaceTemplateManifest.slice(close)}`,
    );
    expect(JSON.parse(next)).toEqual({
      ...JSON.parse(personalspaceTemplateManifest),
      module_slots: [...personalspaceTemplateSlots, result.slot],
    });
  });

  test("refuses a manifest without module_slots", () => {
    expectCode(
      () => insertModuleSlotText('{"company": "Acme"}', slot),
      "manifest_invalid",
    );
    expectCode(
      () => insertModuleSlotText("not json", slot),
      "manifest_invalid",
    );
  });
});

describe("an Organization's root-level application slot (#1436)", () => {
  test("placement root: the slot and its data at the root's own paths, never for a person", () => {
    const result = plan({
      slug: "mission-control",
      placement: "root",
      teams: ["core"],
      data: true,
    });
    expect(result.modulePath).toBe("mission-control");
    expect(result.slot).toMatchObject({
      path: "mission-control",
      slug: "mission-control",
      space: "root",
      git: {
        url: "git@github.com:AcmeHQ/mission-control.git",
        branch: "main",
      },
    });
    expect(result.data?.repository).toBe("mission-control-data");
    expect(result.data?.slot).toMatchObject({
      path: "mission-control/db",
      slug: "mission-control-data",
      materialization: "repository_db_mount",
      git: {
        url: "git@github.com:AcmeHQ/mission-control-data.git",
        branch: "v3",
      },
    });
    expect(
      plan({ slug: "design-system", placement: "root", stack: "none" }).slot
        .path,
    ).toBe("design-system");
    // Only the root-level applications, and only an Organization's.
    expectCode(
      () => plan({ slug: "infra", placement: "root" }),
      "reserved_slug",
    );
    expectCode(
      () => plan({ slug: "portal", placement: "root" }),
      "reserved_slug",
    );
    expectCode(
      () => personal({ slug: "mission-control", placement: "root" }),
      "invalid_owner",
    );
    // A workspace module still never takes one.
    expectCode(() => plan({ slug: "design-system" }), "reserved_slug");
  });

  test("replaceModuleSlotText writes the slot over the declared one and keeps every other byte", () => {
    const text = [
      "{",
      '  "module_slots": [',
      '    { "path": "workspace/billing" },',
      "    {",
      '      "path": "mission-control",',
      '      "status": "planned_slot"',
      "    },",
      '    { "path": "mission-control/db" }',
      "  ]",
      "}",
      "",
    ].join("\n");
    const slot = {
      path: "mission-control",
      status: "active",
      teams: ["core"],
    };
    const next = replaceModuleSlotText(text, slot);
    expect(next).toBe(
      text.replace(
        '{\n      "path": "mission-control",\n      "status": "planned_slot"\n    }',
        '{\n      "path": "mission-control",\n      "status": "active",\n      "teams": [\n        "core"\n      ]\n    }',
      ),
    );
    // Never a second slot of a path, never a slot that is not declared.
    expectCode(
      () =>
        replaceModuleSlotText(text, {
          path: "design-system",
          status: "active",
        }),
      "manifest_insert_failed",
    );
    const twice = text.replace(
      '{ "path": "workspace/billing" }',
      '{ "path": "mission-control" }',
    );
    expectCode(
      () => replaceModuleSlotText(twice, slot),
      "manifest_insert_failed",
    );
    expectCode(
      () => replaceModuleSlotText("not json", slot),
      "manifest_invalid",
    );
  });
});

describe("insertModulePortPoolText", () => {
  test("declares the pool right before module_slots and keeps every other byte", () => {
    const next = insertModulePortPoolText(
      personalspaceTemplateManifest,
      personalModulePortPool,
    );
    const at = personalspaceTemplateManifest.indexOf('  "module_slots"');
    expect(next).toBe(
      `${personalspaceTemplateManifest.slice(0, at)}  "module_port_pool": {\n    "start": 23000,\n    "end": 23099\n  },\n${personalspaceTemplateManifest.slice(at)}`,
    );
    expect(JSON.parse(next)).toEqual({
      ...JSON.parse(personalspaceTemplateManifest),
      module_port_pool: { start: 23_000, end: 23_099 },
    });
    // A manifest on one line: the member goes in front of module_slots, its
    // own value indented from the line's start.
    expect(
      insertModulePortPoolText('{"owner": "x", "module_slots": []}', {
        start: 23_000,
        end: 23_000,
      }),
    ).toBe(
      '{"owner": "x", "module_port_pool": {\n  "start": 23000,\n  "end": 23000\n},\n"module_slots": []}',
    );
  });

  test("refuses a manifest that declares one already, has no module_slots or is no JSON", () => {
    expectCode(
      () =>
        insertModulePortPoolText(
          '{"module_port_pool": {"start": 23000, "end": 23099}, "module_slots": []}',
          personalModulePortPool,
        ),
      "manifest_invalid",
    );
    expectCode(
      () => insertModulePortPoolText('{"owner": "x"}', personalModulePortPool),
      "manifest_invalid",
    );
    expectCode(
      () => insertModulePortPoolText("not json", personalModulePortPool),
      "manifest_invalid",
    );
  });
});

describe("the embedded templates", () => {
  // Owner decision on 2027-01-01: an Organization's Module comes without
  // conditions (docs/licensing.md), so nothing in it may need a notice. What
  // a personal Module's own layer needs is open (#1958).
  test("write no licence file and no one's notice into an Organization's Module", () => {
    for (const stack of moduleScaffoldStacks)
      for (const data of [false, true]) {
        if (data && moduleStackProfile(stack) === null) continue;
        for (const { path, content } of plan({ stack, data }).files) {
          expect(path).not.toMatch(/licen[cs]e|notice|copying/i);
          expect(content, path).not.toMatch(
            /copyright|permission is hereby granted/i,
          );
        }
      }
  });

  test("are the files of src/modules/templates, byte for byte, in the known layers", async () => {
    const root = join(import.meta.dir, "..", "src", "modules", "templates");
    const walk = async (directory: string): Promise<string[]> =>
      (
        await Promise.all(
          (
            await readdir(directory, { withFileTypes: true })
          ).map((entry) =>
            entry.isDirectory()
              ? walk(join(directory, entry.name))
              : [join(directory, entry.name)],
          ),
        )
      ).flat();
    const onDisk = new Map<string, string>();
    for (const path of await walk(root)) {
      const name = relative(root, path);
      // About the templates, for readers of this repository; never written.
      if (name === "README.md" || name === "LICENSE") continue;
      onDisk.set(name, (await readFile(path, "utf8")).replace(/\r\n/g, "\n"));
    }
    const embedded = new Map<string, string>();
    for (const [layer, files] of Object.entries(moduleTemplates.layers))
      for (const entry of files)
        embedded.set(`${layer}/${entry.path}`, entry.content);
    expect([...embedded.keys()].sort()).toEqual([...onDisk.keys()].sort());
    for (const [name, content] of onDisk)
      expect(embedded.get(name), name).toBe(content);
    expect(Object.keys(moduleTemplates.layers).sort()).toEqual(
      [...moduleScaffoldLayers].sort(),
    );
    for (const name of onDisk.keys())
      expect(name.endsWith(".tmpl"), name).toBe(true);
  });
});

// The stack profiles (docs/stack-profiles.md, decision F69): a new module is
// born in its profile's release, with exact pins only, and its check runs
// the tests too.
describe("a new module and its stack profile", () => {
  const profileTools: Readonly<Record<string, Record<string, string>>> = {
    app: { typescript: "7.0.2" },
    content: { typescript: "6.0.3" },
  };
  const stackTools: Readonly<Record<string, Record<string, string>>> = {
    "vite-react": {
      vite: "8.3.5",
      "@vitejs/plugin-react": "6.2.1",
      react: "19.3.1",
      "react-dom": "19.3.1",
      "@types/react": "19.3.0",
      "@types/react-dom": "19.3.0",
    },
    astro: { astro: "7.4.5", "@astrojs/check": "0.9.12" },
    "astro-starlight": {
      astro: "7.4.5",
      "@astrojs/check": "0.9.12",
      "@astrojs/starlight": "0.42.8",
    },
    "bun-service": {},
  };

  test("every stack with a Bun app pins its profile's exact tools and checks with its tests", () => {
    for (const stack of moduleScaffoldStacks) {
      const profile = moduleStackProfile(stack);
      const tools = stackTools[stack];
      if (tools === undefined) {
        expect(profile, stack).toBeNull();
        continue;
      }
      const result = plan({ stack, slug: `x-${stack}` });
      const pkg = JSON.parse(file(result, "app/v1/package.json"));
      const pins: Record<string, string> = {
        ...pkg.dependencies,
        ...pkg.devDependencies,
      };
      for (const [name, version] of Object.entries(pins))
        expect(
          /^\d+\.\d+\.\d+$/.test(version) ||
            /^github:Lazurio\/[a-z-]+#v\d+\.\d+\.\d+$/.test(version),
          `${stack}: ${name} ${version}`,
        ).toBe(true);
      expect(pkg.packageManager).toBe(`bun@${versions.bun}`);
      expect(pins["@types/bun"], stack).toBe(versions.bun);
      expect(pins["@biomejs/biome"], stack).toBe("2.6.4");
      expect(pins, stack).toMatchObject({
        ...profileTools[profile ?? ""],
        ...tools,
      });
      expect(pkg.scripts.check, stack).toBe(
        "bun run typecheck && bun run lint && bun run test",
      );
      expect(file(result, ".github/workflows/check.yml")).not.toContain(
        "bun test",
      );
      const biome = JSON.parse(file(result, "app/v1/biome.json"));
      expect(biome.$schema).toContain("/2.6.4/");
      expect(biome.markdown.formatter.enabled).toBe(false);
      expect(biome.yaml.formatter.enabled).toBe(false);
      expect(file(result, "README.md")).toContain(
        `[\`${profile}\` ${stackProfilesRelease}](${stackProfileUrl(profile ?? "app")})`,
      );
    }
  });

  test("a module with data is born in app-data: repository-db and Zod, its README and AGENTS.md name it", () => {
    expect(moduleStackProfile("vite-react", true)).toBe("app-data");
    expect(moduleStackProfile("bun-service", true)).toBe("app-data");
    expect(moduleStackProfile("astro", true)).toBe("content");
    const result = plan({ data: true });
    const pkg = JSON.parse(file(result, "app/v3/package.json"));
    expect(pkg.dependencies.zod).toBe(scaffoldZodVersion);
    expect(pkg.dependencies["@lazurio/repository-db"]).toBe(
      "github:Lazurio/repository-db#v3.4.0",
    );
    expect(file(result, "README.md")).toContain(stackProfileUrl("app-data"));
    expect(file(result, "AGENTS.md")).toContain(stackProfileUrl("app-data"));
  });
});

// A generated module as the Platform reads it: written into a workstation
// Folder's Personalspace with a lockfile that mirrors its package.json (no
// install, no network in tests), and read by the catalog and the module
// reader the lifecycle uses.
describe("the Platform reads a generated personal module", () => {
  let parent = "";
  let folder = "";
  beforeAll(async () => {
    parent = await realpath(await mkdtemp(join(tmpdir(), "module-scaffold-")));
    folder = join(parent, "Lazurio");
    await initializeFolder(
      folder,
      presetProfile("local", executionOs(process.platform)),
    );
  });
  afterAll(async () => {
    if (parent) await rm(parent, { recursive: true, force: true });
  });

  async function materialize(result: ModuleScaffoldPlan) {
    const moduleRoot = join(
      folder,
      "personalspace",
      "example_GEN3",
      "workspace",
      result.module,
    );
    for (const entry of result.files) {
      const path = join(moduleRoot, ...entry.path.split("/"));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, entry.content);
    }
    for (const lockfile of result.generatedByInstall) {
      if (!lockfile.endsWith("bun.lock")) continue;
      const packageJson = JSON.parse(
        await readFile(join(moduleRoot, "app", "v1", "package.json"), "utf8"),
      );
      await writeFile(
        join(moduleRoot, ...lockfile.split("/")),
        `${JSON.stringify(
          {
            lockfileVersion: 1,
            workspaces: {
              "": {
                name: packageJson.name,
                dependencies: packageJson.dependencies,
                devDependencies: packageJson.devDependencies,
              },
            },
            packages: {},
          },
          null,
          2,
        )}\n`,
      );
    }
    return moduleRoot;
  }

  test("every stack is listed as personalspace/<module>; a Bun app is executable and its default app is read", async () => {
    const roots = new Map<string, string>();
    for (const stack of moduleScaffoldStacks)
      roots.set(
        stack,
        await materialize(personal({ stack, slug: `notes-${stack}` })),
      );
    const catalog = await readFolderCatalog(folder, heldBy("example"));
    // No output names a personal module's owner: not its login (its
    // runtime id is `personalspace-<slug>-v1`), not its directory.
    expect(JSON.stringify(catalog.personalspace)).not.toContain("example");
    const listed = new Map(
      (catalog.personalspace?.modules ?? []).map((module) => [
        module.module,
        module,
      ]),
    );
    for (const stack of moduleScaffoldStacks) {
      const module = listed.get(`notes-${stack}`);
      expect(module?.organization, stack).toBe("personalspace");
      if (stack === "none") {
        expect(module?.reason).toBe("no-app");
        continue;
      }
      if (stack === "python-uv") {
        // The plan's warning: listed, not startable until the uv adapter.
        expect(module?.reason).toBe("default-app-invalid");
        continue;
      }
      expect({
        stack,
        executable: module?.executable,
        reason: module?.reason,
      }).toEqual({
        stack,
        executable: true,
        reason: undefined,
      });
      const application = await readModuleApplication(
        roots.get(stack) as string,
      );
      expect(application.kind, stack).toBe("declared-runtime-plan");
    }
  });
});

describe("planModuleScaffold with data (--data)", () => {
  test("the App is born in app/v3, the generation of repository-db data (#819); without data in app/v1", () => {
    for (const stack of [
      "vite-react",
      "astro",
      "astro-starlight",
      "bun-service",
    ]) {
      const without = plan({ stack });
      const result = plan({ stack, data: true });
      expect([without.appDirectory, result.appDirectory], stack).toEqual([
        "app/v1",
        "app/v3",
      ]);
      expect(
        result.files.filter((entry) => entry.path.startsWith("app/v1/")),
        stack,
      ).toEqual([]);
      expect(result.generatedByInstall).toEqual(["app/v3/bun.lock"]);
      expect(JSON.parse(file(result, "lazurio.module.json"))).toMatchObject({
        apps: ["app/v3/package.json"],
        default_app: "app/v3/package.json",
      });
      const pkg = JSON.parse(file(result, "app/v3/package.json"));
      expect(pkg.name).toBe("portal-app-v3");
      expect(pkg.lazurio.runtime.id).toBe("acme-portal-v3");
      expect(pkg.lazurio.preparation.owner_package).toBe("app/v3/package.json");
      expect(file(result, ".github/workflows/check.yml")).toContain(
        "working-directory: app/v3",
      );
      expect(file(result, "README.md")).toContain("cd app/v3");
      expect(file(result, "README.md")).not.toContain("app/v1");
      expect(file(result, "AGENTS.md")).toContain("`app/v3/package.json`");
      // The Module Standard reads it as any module.
      const manifest = parseModuleManifest(
        JSON.parse(file(result, "lazurio.module.json")),
      );
      expect(manifest.default_app, stack).toBe("app/v3/package.json");
      expect(parseAppRuntime(pkg.lazurio.runtime).id, stack).toBe(
        "acme-portal-v3",
      );
    }
    const personalData = personal({ data: true });
    expect(
      JSON.parse(file(personalData, "app/v3/package.json")).lazurio.runtime.id,
    ).toBe("personalspace-notes-v3");
  });

  test("the app depends on one released repository-db, Git ignores db/, and the data slot is a repository-db mount", () => {
    const without = plan({ teams: ["web"] });
    const result = plan({ teams: ["web"], data: true });
    expect(without.data).toBeNull();
    expect(result.treeHash).not.toBe(without.treeHash);
    const pkg = JSON.parse(file(result, "app/v3/package.json"));
    expect(pkg.dependencies["@lazurio/repository-db"]).toBe(
      `github:Lazurio/repository-db#v${defaultScaffoldVersions.repositoryDb}`,
    );
    // Sorted with the template's own dependencies; nothing else changes.
    expect(Object.keys(pkg.dependencies)).toEqual(
      Object.keys(pkg.dependencies).sort(),
    );
    expect(pkg.dependencies.zod).toBe(scaffoldZodVersion);
    // Beside the generation (directory, package name, runtime id) and the
    // dependencies, the App's package is the one without data.
    const before = JSON.parse(
      atGeneration(file(without, "app/v1/package.json")),
    );
    // check validates the data the repository carries (seed/); validate:db
    // checks db/, which CI does not check out.
    expect(pkg.scripts.check).toBe(
      `${before.scripts.check} && bun run validate:data`,
    );
    expect(pkg.scripts["validate:data"]).toBe(
      "bun run src/validate-data.ts seed",
    );
    expect(pkg.scripts["validate:db"]).toBe(
      "bun run src/validate-data.ts ../../db/data",
    );
    // A static stack with data gets its own server (layer `_data_server`):
    // the built version runs `start`, the health is the server's deep one and
    // the static fallback goes, since the server serves the build.
    expect(pkg.scripts.start).toBe("bun --no-env-file run src/server.ts");
    expect(pkg.scripts.dev).toBe("bun --no-env-file run src/server.ts");
    expect(pkg.lazurio.runtime.start_script).toBe("start");
    expect(pkg.lazurio.runtime.static_fallback).toBeUndefined();
    expect(pkg.lazurio.runtime.listeners[0].health.path).toBe("/healthz");
    expect(file(result, "app/v3/src/server.ts")).toContain("repositoryDbStore");
    expect(file(result, "app/v3/src/app-server.ts")).toContain("appAccess(");
    delete pkg.dependencies["@lazurio/repository-db"];
    delete pkg.dependencies.zod;
    delete pkg.scripts["validate:data"];
    delete pkg.scripts["validate:db"];
    delete pkg.scripts.start;
    pkg.scripts.dev = before.scripts.dev;
    delete pkg.lazurio.runtime.start_script;
    pkg.lazurio.runtime.static_fallback =
      before.lazurio.runtime.static_fallback;
    pkg.lazurio.runtime.listeners[0].health.path =
      before.lazurio.runtime.listeners[0].health.path;
    pkg.scripts.check = before.scripts.check;
    expect(pkg).toEqual(before);
    expect(file(result, ".gitignore")).toBe(
      `${file(without, ".gitignore")}/db/\n`,
    );
    expect(file(result, "AGENTS.md")).toStartWith(file(without, "AGENTS.md"));
    expect(file(result, "AGENTS.md")).toContain("`portal-data`");
    expect(file(result, "AGENTS.md")).toContain("bun run validate:db");
    // Beside the generation, the layer _data adds the schemas of the
    // collections, the validation of the data and its test, seed/, the data
    // port with its repository-db implementation and contract test, and the
    // registry of tools for agents with its test; of the other files only
    // those four differ: the README names the profile app-data.
    const moved = without.files.map((entry) => ({
      path: atGeneration(entry.path),
      content: atGeneration(entry.content),
    }));
    const added = [
      "app/v3/seed/.gitkeep",
      "app/v3/src/agent-tools.test.ts",
      "app/v3/src/agent-tools.ts",
      "app/v3/src/data/repository-db-store.ts",
      "app/v3/src/data/store.ts",
      "app/v3/src/domain/collections.ts",
      "app/v3/src/validate-data.ts",
      "app/v3/tests/data.test.ts",
      "app/v3/tests/store-contract.test.ts",
    ];
    // The own server of a static stack with data (layer `_data_server`).
    const ownServer = [
      "app/v3/src/app-server.test.ts",
      "app/v3/src/app-server.ts",
      "app/v3/src/server.ts",
    ];
    expect(result.files.map((entry) => entry.path)).toEqual(
      [...moved.map((entry) => entry.path), ...added, ...ownServer].sort(),
    );
    for (const path of added)
      expect(file(result, path)).toBe(
        moduleTemplates.layers._data
          ?.find(
            (entry) =>
              `app/v3/${entry.path
                .slice("app/v1/".length)
                .replace("dot-", ".")
                .replace(/\.tmpl$/, "")}` === path,
          )
          ?.content.replaceAll("{{slug}}", "portal")
          .replaceAll("{{app_generation}}", "v3")
          .replaceAll("{{listener_id}}", "app") ?? "",
      );
    const changed = result.files
      .filter(
        (entry) =>
          !added.includes(entry.path) && !ownServer.includes(entry.path),
      )
      .filter(
        (entry) =>
          moved.find((other) => other.path === entry.path)?.content !==
          entry.content,
      )
      .map((entry) => entry.path)
      .sort();
    expect(changed).toEqual([
      ".gitignore",
      "AGENTS.md",
      "README.md",
      "app/v3/package.json",
      // The own server's start contract: a deep health (503 without db/) and /mcp.
      "app/v3/tests/start.test.ts",
    ]);
    expect(result.data).toEqual({
      repository: "portal-data",
      mount: "db",
      branch: "v3",
      schemaName: "portal-data",
      schemaVersion: "0.1.0",
      engine: `github:Lazurio/repository-db#v${defaultScaffoldVersions.repositoryDb}`,
      slot: {
        path: "workspace/portal/db",
        slug: "portal-data",
        teams: ["web"],
        category: "application",
        default_access: "expected",
        required_roles: ["*"],
        source_of_truth: "repository-db:v3",
        status: "active",
        notes: expect.stringContaining("AcmeHQ/portal-data"),
        materialization: "repository_db_mount",
        repository_db: {
          repo: "AcmeHQ/portal-data",
          url: "git@github.com:AcmeHQ/portal-data.git",
          branch: "v3",
          config: "repository-db.yaml",
          data_root: "data",
          profile: "repository-db-v3",
          app_writable_path_policy: "repository_db_publish_only",
        },
        git: { url: "git@github.com:AcmeHQ/portal-data.git", branch: "v3" },
      },
    });
    // The slot's members in the order the Organization's manifests write them.
    expect(Object.keys(result.data?.slot ?? {})).toEqual([
      "path",
      "slug",
      "teams",
      "category",
      "default_access",
      "required_roles",
      "source_of_truth",
      "status",
      "notes",
      "materialization",
      "repository_db",
      "git",
    ]);
  });

  test("a personal module's data is private to its owner, without Teams", () => {
    const result = personal({ data: true });
    expect(result.data?.slot).toMatchObject({
      path: "workspace/notes/db",
      slug: "notes-data",
      default_access: "private",
      required_roles: ["owner"],
      repository_db: { repo: "example/notes-data" },
    });
    expect(result.data?.slot.teams).toBeUndefined();
  });

  test("refused for a stack without a Bun app, and for a taken data slot", () => {
    for (const stack of ["none", "python-uv"])
      expectCode(() => plan({ stack, data: true }), "data_needs_bun_app");
    expectCode(
      () =>
        plan({
          data: true,
          existingSlots: [
            { path: "workspace/portal-data", slug: "portal-data" },
          ],
        }),
      "slot_exists",
    );
  });
});
