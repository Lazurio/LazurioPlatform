import { afterEach, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { declaredChildren } from "../src/content/install";
import { dataMountOf } from "../src/content/provide";
import { moduleDataMounts } from "../src/modules/data-mounts";
import { declareOrganizationSlots } from "../src/modules/organization-declaration";
import type { ModuleSlot } from "../src/modules/scaffold";
import { inspectCanonicalInventory } from "../src/organizations/canonical-inventory";
import {
  CheckUsageError,
  runOrganizationCheckCommand,
} from "../src/organizations/check-cli";
import { rootGeneration } from "../src/organizations/root-generation";
import type { RootFinding } from "../src/organizations/root-standard";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// `lazurio organization check` on a GEN4 root and on the template
// (docs/organization-root-standard.md, LZD-0101). The fixture is the shape of
// OrganizationTemplate_GEN4 and the Organization founded from it. Every rule
// has a root that breaks it alone, so each case expects its one finding and
// nothing else. Synthetic names only.

// biome-ignore lint/suspicious/noExplicitAny: the cases replace typed fields with invalid ones.
type Json = Record<string, any>;
type Root = {
  manifest: Json;
  inventory: Json;
  /** Every other file by its path; null leaves a required one out. */
  files: Record<string, string | null>;
};

const slot = (path: string, slug: string, more: Json = {}): Json => ({
  path,
  slug,
  category: "planning",
  default_access: "expected",
  required_roles: ["*"],
  source_of_truth: "git-native",
  status: "planned_slot",
  ...more,
});

/** The template as it ships: placeholders, unverified, five planned slots. */
function template(): Root {
  const login = "vyplnit-github-login";
  return {
    manifest: {
      schema_version: "lazurio.organization.v1",
      kind: "template",
      organization: {
        slug: login,
        display_name: "<VYPLNIT_NAZEV_ORGANIZACE>",
        forge_binding: {
          forge: "github",
          locator: login,
          binding_state: "unverified",
        },
        metadata: {},
      },
      root_repository: {
        forge: "github",
        locator: `${login}/${login}_GEN4`,
        default_branch: "main",
        binding_state: "unverified",
      },
      manifests: { modules: "modules.manifest.json" },
      teams: [
        {
          slug: "workspace",
          display_name: "<VYPLNIT_DEFAULT_TEAM_NAME>",
          default: true,
        },
      ],
      extensions: { legacy: {} },
    },
    inventory: {
      company: login,
      github_org: login,
      module_slots: [
        slot("workspace/knowledgebase", "knowledgebase"),
        slot("infra", "infra", { default_access: "restricted" }),
        slot("mission-control", "mission-control"),
        slot("mission-control/db", "mission-control-data"),
        slot("design-system", "design-system"),
      ],
    },
    files: {
      "AGENTS.md": "# Organization\n",
      "CLAUDE.md": "@AGENTS.md\n",
    },
  };
}

/** An Organization founded from it: verified, one own module, one shared
 * Module of another Organization with its data, one skill, no `extensions`. */
function organization(): Root {
  const root = template();
  const { manifest, inventory } = root;
  manifest.kind = "organization";
  manifest.organization.slug = "hostorg";
  manifest.organization.display_name = "Host";
  manifest.organization.forge_binding = {
    forge: "github",
    locator: "HostOrg",
    binding_state: "verified",
    organization_id: "123",
  };
  manifest.root_repository = {
    forge: "github",
    locator: "HostOrg/HostOrg_GEN4",
    default_branch: "main",
    binding_state: "verified",
    repository_id: "456",
  };
  delete manifest.extensions;
  inventory.company = "hostorg";
  inventory.github_org = "HostOrg";
  inventory.module_slots.push(
    slot("workspace/notes", "notes", {
      status: "active",
      git: { url: "git@github.com:HostOrg/notes.git", branch: "main" },
    }),
    slot("workspace/HomeOrg_GEN4/deals", "deals", {
      status: "active",
      home_organization: "HomeOrg",
      git: { url: "git@github.com:HomeOrg/deals.git", branch: "main" },
    }),
    slot("workspace/HomeOrg_GEN4/deals/db", "deals-data", {
      status: "active",
      home_organization: "HomeOrg",
      materialization: "repository_db_mount",
      git: { url: "git@github.com:HomeOrg/deals-data.git", branch: "v3" },
    }),
    // A repository whose own name ends in _GEN3 is no GEN3 root.
    slot("productionspace/Template_GEN3", "template-gen3", {
      status: "active",
      git: { url: "git@github.com:HostOrg/Template_GEN3.git", branch: "main" },
    }),
  );
  root.files[".agents/skills/offers/SKILL.md"] = skill("offers", "Any offer.");
  root.files[".agents/skills/README.md"] = "A file is no skill directory.\n";
  return root;
}

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# Steps\n`;

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function written(root: Root): Promise<string> {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "organization-root-standard-")),
  );
  directories.push(directory);
  const files = {
    "lazurio.organization.json": `${JSON.stringify(root.manifest, null, 2)}\n`,
    "modules.manifest.json": `${JSON.stringify(root.inventory, null, 2)}\n`,
    ...root.files,
  };
  for (const [path, content] of Object.entries(files)) {
    if (content === null) continue;
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }
  return directory;
}

const actions = (repository?: string) => ({
  GITHUB_ACTIONS: "true",
  ...(repository === undefined ? {} : { GITHUB_REPOSITORY: repository }),
});

async function check(
  directory: string,
  env: Record<string, string> = {},
  ...args: string[]
) {
  const { code, text } = await runOrganizationCheckCommand(
    ["organization", "check", "--json", ...args],
    directory,
    env,
  );
  const answer = JSON.parse(text) as {
    state: string | null;
    executable: boolean;
    issues: string[];
    findings?: RootFinding[];
  };
  return { code, answer, findings: answer.findings ?? [] };
}

test("the template passes and never runs, in GitHub Actions too, where its placeholder names are not compared", async () => {
  const directory = await written(template());
  for (const env of [{}, actions("Templates/OrganizationTemplate_GEN4")]) {
    const { code, answer } = await check(directory, env);
    expect(answer).toEqual({
      kind: "organization-check",
      directory,
      state: "current",
      executable: false,
      issues: [],
      findings: [],
    } as never);
    expect(code).toBe(0);
  }
  const { text } = await runOrganizationCheckCommand(
    ["organization", "check", directory],
    "/",
    {},
  );
  expect(text).toBe(
    `${directory}: current (a template, never runs)\n  Checked as a template (kind: template), which Lazurio never runs. The root of an Organization needs kind: organization.\n  0 errors, 0 warnings`,
  );
});

test("a filled-in root left at kind template passes, and only the text says it was checked as one", async () => {
  const root = organization();
  root.manifest.kind = "template";
  const directory = await written(root);
  const { code, answer } = await check(directory);
  expect(answer).toMatchObject({ executable: false, findings: [] });
  expect(code).toBe(0);
  const text = async (at: string) =>
    (await runOrganizationCheckCommand(["organization", "check", at], "/", {}))
      .text;
  expect(await text(directory)).toContain("Checked as a template");
  expect(await text(await written(organization()))).not.toContain("template");
});

test("an Organization founded from the template passes and runs, with extensions left out, empty or with an empty legacy", async () => {
  for (const extensions of [undefined, {}, { legacy: {} }]) {
    const root = organization();
    if (extensions !== undefined) root.manifest.extensions = extensions;
    const directory = await written(root);
    // GitHub's names compare without letter case.
    for (const env of [{}, actions("hostorg/HOSTORG_gen4")]) {
      const { code, answer } = await check(directory, env);
      expect(answer).toMatchObject({
        state: "current",
        executable: true,
        issues: [],
        findings: [],
      });
      expect(code).toBe(0);
    }
  }
});

type Case = readonly [
  name: string,
  change: (root: Root) => void,
  finding: Partial<RootFinding>,
  env?: Record<string, string>,
];
const manifest = "lazurio.organization.json";
const inventory = "modules.manifest.json";
const offers = ".agents/skills/offers/SKILL.md";
const own = 5;
const shared = 6;

const cases: readonly Case[] = [
  // Both manifests.
  [
    "no Organization manifest",
    (root) => {
      root.files[manifest] = null;
    },
    { code: "organization_manifest_missing", path: manifest },
  ],
  [
    "an Organization manifest that is not JSON",
    (root) => {
      root.files[manifest] = "{";
    },
    { code: "organization_manifest_unreadable", path: manifest },
  ],
  [
    "an Organization manifest outside its contract",
    (root) => {
      root.manifest.unknown = true;
    },
    { code: "organization_manifest_invalid", path: manifest },
  ],
  [
    "an invalid settings section",
    (root) => {
      root.manifest.settings = {
        integrations: { composio: { allowed: "yes" } },
      };
    },
    {
      code: "settings_type_invalid",
      path: manifest,
      pointer: "/settings/integrations/composio/allowed",
    },
  ],
  [
    "no inventory",
    (root) => {
      root.files[inventory] = null;
    },
    { code: "modules_manifest_missing", path: inventory },
  ],
  [
    "an inventory that is not JSON",
    (root) => {
      root.files[inventory] = "[]";
    },
    { code: "modules_manifest_unreadable", path: inventory },
  ],
  [
    "an inventory of an unknown schema",
    (root) => {
      root.inventory.schema_version = "other";
    },
    { code: "modules_manifest_schema_unsupported", path: inventory },
  ],
  [
    "an inventory without slots",
    (root) => {
      delete root.inventory.module_slots;
    },
    { code: "modules_manifest_slots_invalid", pointer: "/module_slots" },
  ],
  [
    "an inventory without its Organization",
    (root) => {
      delete root.inventory.company;
    },
    { code: "modules_manifest_company_missing", pointer: "/company" },
  ],
  [
    "an inventory without its GitHub login",
    (root) => {
      delete root.inventory.github_org;
    },
    { code: "modules_manifest_forge_locator_missing", pointer: "/github_org" },
  ],
  [
    "an inventory of another Organization",
    (root) => {
      root.inventory.company = "other";
    },
    { code: "modules_manifest_invalid", path: inventory },
  ],
  [
    "a slot outside the root's places",
    (root) => {
      root.inventory.module_slots[own].path = "elsewhere/notes";
    },
    {
      code: "modules_manifest_slot_path_invalid",
      path: inventory,
      pointer: `/module_slots/${own}/path`,
    },
  ],
  [
    "a slot the inventory reader leaves out",
    (root) => {
      root.inventory.module_slots[own].slug = "knowledgebase";
    },
    {
      code: "slot_repository_id_collision",
      path: inventory,
      pointer: `/module_slots/${own}`,
    },
  ],
  // A verified binding without its ID (#1896).
  ...(
    [
      ["organization_id", "organization.forge_binding"],
      ["repository_id", "root_repository"],
    ] as const
  ).flatMap(([id, place]) =>
    (
      [
        [undefined, "is missing"],
        [123, "is not GitHub's numeric ID written as a string"],
        ["<ID>", "is not GitHub's numeric ID written as a string"],
      ] as const
    ).map(
      ([value, reason]): Case => [
        `verified with ${id} ${value}`,
        ({ manifest: { organization, root_repository } }) => {
          const binding =
            id === "organization_id"
              ? organization.forge_binding
              : root_repository;
          if (value === undefined) delete binding[id];
          else binding[id] = value;
        },
        {
          code: "organization_manifest_invalid",
          path: manifest,
          message: `The manifest does not follow lazurio.organization.v1: ${place}.binding_state is "verified" but ${place}.${id} ${reason}.`,
        },
      ],
    ),
  ),
  // The repository GitHub Actions runs in.
  [
    "no repository in GitHub Actions",
    () => {},
    { code: "github_repository_invalid", path: "." },
    actions(),
  ],
  [
    "a malformed repository in GitHub Actions",
    () => {},
    { code: "github_repository_invalid", path: "." },
    actions("HostOrg_GEN4"),
  ],
  [
    "another owner in GitHub Actions",
    () => {},
    {
      code: "github_owner_mismatch",
      path: manifest,
      pointer: "/organization/forge_binding/locator",
    },
    actions("OtherOrg/HostOrg_GEN4"),
  ],
  [
    "another repository in GitHub Actions",
    () => {},
    {
      code: "github_repository_mismatch",
      path: manifest,
      pointer: "/root_repository/locator",
    },
    actions("HostOrg/other"),
  ],
  // GEN3 residue.
  [
    "company.gen3.json",
    (root) => {
      root.files["company.gen3.json"] = "{}";
    },
    { code: "gen3_projection_file", path: "company.gen3.json" },
  ],
  [
    "company.gen3.json that is not even JSON",
    (root) => {
      root.files["company.gen3.json"] = "";
    },
    { code: "gen3_projection_file", path: "company.gen3.json" },
  ],
  [
    "the projection's digest",
    (root) => {
      root.manifest.compatibility = {
        legacy_projection: {
          path: "company.gen3.json",
          algorithm: "sha256-canonical-json-v1",
          sha256: `sha256:${"0".repeat(64)}`,
        },
      };
    },
    {
      code: "gen3_compatibility",
      path: manifest,
      pointer: "/compatibility",
    },
  ],
  [
    "extensions.legacy with a field",
    (root) => {
      root.manifest.extensions = { legacy: { access_governance: {} } };
    },
    {
      code: "gen3_extensions_legacy",
      path: manifest,
      pointer: "/extensions/legacy",
    },
  ],
  [
    "a template of a GEN3 root",
    (root) => {
      root.manifest.kind = "template";
      root.manifest.root_repository.locator = "HostOrg/HostOrg_GEN3";
    },
    {
      code: "gen3_root_repository",
      path: manifest,
      pointer: "/root_repository/locator",
    },
  ],
  [
    "the inventory's GEN3 generation",
    (root) => {
      root.inventory.organization_generation = "gen3";
    },
    {
      code: "gen3_inventory_generation",
      path: inventory,
      pointer: "/organization_generation",
    },
  ],
  [
    "the inventory's GEN3 schema",
    (root) => {
      root.inventory.schema_version = "modules.manifest.v3";
    },
    {
      code: "gen3_inventory_schema",
      path: inventory,
      pointer: "/schema_version",
    },
  ],
  [
    "a shared Module in a _GEN3 folder",
    (root) => {
      // Alone: its data child would be a second such slot.
      root.inventory.module_slots.splice(shared + 1, 1);
      root.inventory.module_slots[shared].path = "workspace/HomeOrg_GEN3/deals";
    },
    {
      code: "gen3_slot_path",
      path: inventory,
      pointer: `/module_slots/${shared}/path`,
    },
  ],
  [
    "a slot of an Organization's GEN3 root",
    (root) => {
      root.inventory.module_slots[own].git.url =
        "https://github.com/OldOrg/oldorg_GEN3.git";
    },
    {
      code: "gen3_slot_repository",
      path: inventory,
      pointer: `/module_slots/${own}/git/url`,
    },
  ],
  // CLAUDE.md.
  [
    "no CLAUDE.md",
    (root) => {
      root.files["CLAUDE.md"] = null;
    },
    { code: "claude_guide_missing", path: "CLAUDE.md" },
  ],
  ...(
    [
      ["more text", "@AGENTS.md\n\nMore.\n"],
      ["two line feeds", "@AGENTS.md\n\n"],
      ["CRLF", "@AGENTS.md\r\n"],
      ["a byte order mark", "\u{feff}@AGENTS.md\n"],
      ["nothing", ""],
    ] as const
  ).map(
    ([name, content]): Case => [
      `CLAUDE.md with ${name}`,
      (root) => {
        root.files["CLAUDE.md"] = content;
      },
      { code: "claude_guide_content", path: "CLAUDE.md" },
    ],
  ),
  // Skills.
  [
    "a skill directory without SKILL.md",
    (root) => {
      root.files[offers] = null;
      root.files[".agents/skills/offers/notes.md"] = "Notes.\n";
    },
    { code: "skill_document_missing", path: offers },
  ],
  [
    "a skill that is not UTF-8 text of a readable size",
    (root) => {
      root.files[offers] =
        `${skill("offers", "Any offer.")}${"x".repeat(256 * 1024)}`;
    },
    { code: "skill_document_unreadable", path: offers },
  ],
  [
    "a skill without a head",
    (root) => {
      root.files[offers] = "# Offers\n";
    },
    { code: "skill_head_invalid", path: offers },
  ],
  [
    "a skill whose head is after its text",
    (root) => {
      root.files[offers] = `\n${skill("offers", "Any offer.")}`;
    },
    { code: "skill_head_invalid", path: offers },
  ],
  [
    "a skill without its own name",
    (root) => {
      root.files[offers] = "---\ndescription: Any offer.\n---\n";
    },
    { code: "skill_name_missing", path: offers },
  ],
  [
    "a skill whose name is no text",
    (root) => {
      root.files[offers] = skill("2026", "Any offer.");
    },
    { code: "skill_name_missing", path: offers },
  ],
  [
    "a skill with a blank description",
    (root) => {
      root.files[offers] = skill("offers", '"  "');
    },
    { code: "skill_description_missing", path: offers },
  ],
  [
    "more skills than are read",
    (root) => {
      for (let index = 0; index < 200; index++)
        root.files[`.agents/skills/s${index}/SKILL.md`] = skill("s", "One.");
    },
    { code: "skill_over_limit", path: ".agents/skills" },
  ],
  // AGENTS.md.
  [
    "no AGENTS.md",
    (root) => {
      root.files["AGENTS.md"] = null;
    },
    { code: "agents_guide_missing", path: "AGENTS.md" },
  ],
  [
    "AGENTS.md over the limit, in bytes and not in characters",
    (root) => {
      root.files["AGENTS.md"] = `${"ž".repeat(16_384)}\n`;
    },
    { code: "agents_guide_too_large", path: "AGENTS.md", bytes: 32_769 },
  ],
];

test("every rule fails a root that breaks it alone, with that one finding", async () => {
  await Promise.all(
    cases.map(async ([name, change, finding, env]) => {
      const root = organization();
      change(root);
      const { code, findings } = await check(await written(root), env);
      expect(findings, name).toHaveLength(1);
      expect(findings[0], name).toMatchObject({
        severity: "error",
        ...finding,
      });
      expect(findings[0]?.message, name).not.toBe("");
      expect(Object.hasOwn(findings[0] ?? {}, "pointer"), name).toBe(
        findings[0]?.pointer !== undefined,
      );
      expect(code, name).toBe(1);
    }),
  );
});

// LazurioPlatform#1896: slots switched on before they were filled in.
test("an active slot without a repository and a slot of an undeclared Team are warnings that pass", async () => {
  const missing = {
    severity: "warning",
    code: "slot_repository_missing",
    path: inventory,
    pointer: `/module_slots/${own}`,
  };
  const unknown = (place: number) => ({
    severity: "warning",
    code: "slot_team_unknown",
    path: inventory,
    pointer: `/module_slots/${own}/teams/${place}`,
  });
  const url = "git@github.com:HostOrg/notes.git";
  for (const [name, change, expected] of [
    ["no git", { git: undefined }, [missing]],
    ["git without url", { git: { branch: "main" } }, [missing]],
    ["a placeholder", { git: { url: "<VYPLNIT>" } }, [missing]],
    ["no status", { git: undefined, status: undefined }, [missing]],
    ["the older repo", { git: undefined, repo: url }, []],
    ["the older repository", { git: undefined, repository: url }, []],
    ["planned", { git: undefined, status: "planned_slot" }, []],
    ["a declared Team", { teams: ["workspace"] }, []],
    ["no Team", { teams: [] }, []],
    ["an unknown Team", { teams: ["workspace", "sales"] }, [unknown(1)]],
    [
      "a planned slot of an unknown Team",
      { git: undefined, status: "planned_slot", teams: ["sales"] },
      [unknown(0)],
    ],
    ["both", { git: undefined, teams: ["sales"] }, [missing, unknown(0)]],
  ] as const) {
    const root = organization();
    Object.assign(root.inventory.module_slots[own], change);
    const { code, answer, findings } = await check(await written(root));
    expect(findings, name).toHaveLength(expected.length);
    expect(findings, name).toMatchObject(expected as never);
    expect([code, answer.executable], name).toEqual([0, true]);
  }
  // Without `teams` the Organization has the default Team alone.
  const root = organization();
  delete root.manifest.teams;
  root.inventory.module_slots[own].teams = ["workspace", "sales"];
  expect((await check(await written(root))).findings).toMatchObject([
    unknown(1),
  ]);
});

test("a slot that is left out gets no second finding for being unfinished", async () => {
  const root = organization();
  delete root.inventory.module_slots[own].git;
  root.inventory.module_slots[own].slug = "knowledgebase";
  const { code, findings } = await check(await written(root));
  expect(findings.map((finding) => finding.code)).toEqual([
    "slot_repository_id_collision",
  ]);
  expect(code).toBe(1);
});

test("a root that breaks several rules has every finding, in text as in JSON", async () => {
  const root = organization();
  root.files["company.gen3.json"] = "{}";
  root.files["CLAUDE.md"] = "# Rules\n";
  root.files["AGENTS.md"] = "x".repeat(8_001);
  root.inventory.organization_generation = "gen3";
  const directory = await written(root);
  const { code, answer, findings } = await check(directory);
  expect(code).toBe(1);
  // Today's fields stay what the resolver says of these documents.
  expect(answer.state).toBe("conflict");
  expect(answer.issues).toContain("legacy_manifest_schema_unsupported");
  expect(findings.map((finding) => finding.code)).toEqual([
    "gen3_projection_file",
    "gen3_inventory_generation",
    "claude_guide_content",
    "agents_guide_large",
  ]);
  const { text } = await runOrganizationCheckCommand(
    ["organization", "check", directory],
    "/",
    {},
  );
  for (const { severity, code, path, pointer, message } of findings)
    expect(text).toContain(
      `  ${severity} ${code} ${path}${pointer === undefined ? "" : `#${pointer}`}: ${message}`,
    );
  expect(text).toEndWith("  3 errors, 1 warning");
});

test("AGENTS.md is silent up to 8,000 bytes, a warning that passes up to 32,768, an error above", async () => {
  for (const [bytes, severity] of [
    [8_000, undefined],
    [8_001, "warning"],
    [32_768, "warning"],
    [32_769, "error"],
  ] as const) {
    const root = organization();
    root.files["AGENTS.md"] = "x".repeat(bytes);
    const { code, findings } = await check(await written(root));
    expect(findings.map((finding) => finding.severity)).toEqual(
      severity === undefined ? [] : [severity],
    );
    if (severity !== undefined) expect(findings[0]?.bytes).toBe(bytes);
    expect(code).toBe(severity === "error" ? 1 : 0);
  }
});

test("a link is never followed: a linked guide, skill and skills directory are findings", async () => {
  for (const [path, target, expected] of [
    ["CLAUDE.md", "AGENTS.md", "claude_guide_unreadable"],
    ["AGENTS.md", "README.md", "agents_guide_unreadable"],
    [".agents/skills/linked", "offers", "skill_document_unreadable"],
    [".agents/skills", "../elsewhere", "skill_directory_unreadable"],
  ] as const) {
    const root = organization();
    root.files["README.md"] = "@AGENTS.md\n";
    root.files["elsewhere/offers/SKILL.md"] = skill("offers", "Any offer.");
    const directory = await written(root);
    await rm(join(directory, path), { recursive: true, force: true });
    await symlink(target, join(directory, path));
    const { code, findings } = await check(directory);
    expect(findings.map((finding) => finding.code)).toEqual([expected]);
    expect(code).toBe(1);
  }
});

test("a directory that cannot be read as a root says so", async () => {
  const directory = await written(organization());
  const link = `${directory}-link`;
  directories.push(link);
  await symlink(directory, link);
  const { code, answer, findings } = await check(link);
  expect(code).toBe(1);
  expect(answer.state).toBe(null);
  expect(findings.map((finding) => finding.code)).toEqual([
    "organization_root_unreadable",
  ]);
});

test("the check writes nothing, runs none of the root's scripts and refuses --write as invalid usage", async () => {
  const root = organization();
  root.files["scripts/check.sh"] = "#!/bin/sh\ntouch ran\n";
  root.files["package.json"] = '{ "scripts": { "check": "touch ran" } }';
  const directory = await written(root);
  await chmod(join(directory, "scripts/check.sh"), 0o700);
  const state = async () => {
    const names = (await readdir(directory, { recursive: true })).sort();
    return [names, await readFile(join(directory, manifest), "utf8")];
  };
  const before = await state();
  expect((await check(directory)).code).toBe(0);
  await expect(check(directory, {}, "--write")).rejects.toBeInstanceOf(
    CheckUsageError,
  );
  const templateDirectory = await written(template());
  await expect(check(templateDirectory, {}, "--write")).rejects.toBeInstanceOf(
    CheckUsageError,
  );
  expect(await state()).toEqual(before);
});

test("a GEN3 root keeps its answer: none of the new rules, no findings and no GitHub comparison", async () => {
  const root = organization();
  root.manifest.root_repository.locator = "HostOrg/HostOrg_GEN3";
  root.manifest.extensions = { legacy: { kept: true } };
  root.inventory.organization_generation = "gen3";
  root.files["CLAUDE.md"] = null;
  root.files["AGENTS.md"] = "x".repeat(40_000);
  root.files[offers] = "no head";
  const directory = await written(root);
  const { code, answer } = await check(directory, actions("Other/Other"));
  expect(answer).toEqual({
    kind: "organization-check",
    directory,
    state: "current",
    executable: true,
    issues: [],
  } as never);
  expect(code).toBe(0);
  // Without extensions.legacy it is still no GEN3 root.
  for (const extensions of [undefined, {}]) {
    const without = organization();
    without.manifest.root_repository.locator = "HostOrg/HostOrg_GEN3";
    if (extensions !== undefined) without.manifest.extensions = extensions;
    const refused = await check(await written(without));
    expect(refused.answer.issues).toEqual(["canonical_manifest_invalid"]);
    expect(refused.answer.findings).toBeUndefined();
    expect(refused.code).toBe(1);
  }
  // Its unreadable manifest does not make it GEN4: it has the projection.
  root.files[manifest] = "{";
  root.files["company.gen3.json"] = "{}";
  const unreadable = await check(await written(root));
  expect(unreadable.answer.findings).toBeUndefined();
  expect(unreadable.code).toBe(1);
});

test("the generation is the root repository's name or the template kind, and GEN3 where neither says it", () => {
  const { manifest: gen4 } = organization();
  expect(rootGeneration(gen4)).toBe("gen4");
  expect(rootGeneration(template().manifest)).toBe("gen4");
  expect(
    rootGeneration({ ...gen4, root_repository: { locator: "A/A_GEN3" } }),
  ).toBe("gen3");
  for (const other of [
    null,
    [],
    {},
    { root_repository: null },
    { root_repository: { locator: 4 } },
    { root_repository: { locator: "A/A_GEN4_old" } },
  ])
    expect(rootGeneration(other)).toBe("gen3");
});

// A shared Module's folder follows the root that declares the slot, in every
// reader and in what the content installation and a start clone.
test("a GEN4 root has its shared Modules in workspace/<home>_GEN4, a GEN3 root in _GEN3, never the other", async () => {
  for (const [host, other] of [
    ["GEN4", "GEN3"],
    ["GEN3", "GEN4"],
  ] as const) {
    const root = organization();
    root.manifest.root_repository.locator = `HostOrg/HostOrg_${host}`;
    root.manifest.extensions = { legacy: {} };
    const move = (generation: string) => {
      for (const each of root.inventory.module_slots)
        each.path = each.path.replace(
          /^workspace\/HomeOrg_GEN\d/,
          `workspace/HomeOrg_${generation}`,
        );
    };
    move(host);
    const observed = inspectCanonicalInventory(root.manifest, root.inventory);
    expect(observed.inventory.issues).toEqual([]);
    expect(
      declaredChildren(observed, "exclude")
        .filter((child) => child.path.startsWith("workspace/HomeOrg_"))
        .map((child) => [child.path, child.repository, child.data]),
    ).toEqual([
      [`workspace/HomeOrg_${host}/deals`, "HomeOrg/deals", undefined],
      [
        `workspace/HomeOrg_${host}/deals/db`,
        "HomeOrg/deals-data",
        { parent: `workspace/HomeOrg_${host}/deals`, branch: "v3" },
      ],
    ]);
    const directory = await written(root);
    const mounts = await moduleDataMounts(
      directory,
      join(directory, `workspace/HomeOrg_${host}/deals`),
    );
    expect(mounts.map((mount) => mount?.path)).toEqual([
      `workspace/HomeOrg_${host}/deals/db`,
    ]);
    move(other);
    const crossed = inspectCanonicalInventory(root.manifest, root.inventory);
    expect(crossed.inventory.issues.map((issue) => issue.code)).toEqual([
      "guest-path-invalid",
      "guest-path-invalid",
    ]);
    expect(
      dataMountOf(
        root.inventory.module_slots[shared + 1],
        host === "GEN4" ? "gen4" : "gen3",
      ),
    ).toBe(null);
  }
});

test("module create declares a slot in a GEN4 root without extensions and brings back no projection", async () => {
  const root = organization();
  const canonical = `${JSON.stringify(root.manifest, null, 2)}\n`;
  const added: ModuleSlot = {
    path: "workspace/tasks",
    slug: "tasks",
    space: "workspace",
    category: "tools",
    default_access: "expected",
    required_roles: [],
    source_of_truth: "git-native",
    status: "active",
    notes: "",
    git: { url: "git@github.com:HostOrg/tasks.git", branch: "main" },
  };
  const after = declareOrganizationSlots(
    {
      canonical,
      modules: `${JSON.stringify(root.inventory, null, 2)}\n`,
      legacy: null,
    },
    [added],
  );
  expect(after.canonical).toBe(canonical);
  expect(after.legacy).toBe(null);
  root.inventory = JSON.parse(after.modules);
  expect(root.inventory.module_slots).toContainEqual(added);
  expect(root.inventory.module_slots).toHaveLength(10);
  expect((await check(await written(root))).findings).toEqual([]);
});
