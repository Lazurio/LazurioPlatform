import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseCanonicalOrganization } from "../src/organizations/canonical-manifest";
import {
  CreateUsageError,
  type OrganizationCreateAnswer,
  runOrganizationCreateCommand,
  runOrganizationCreatePlan,
} from "../src/organizations/create-cli";
import {
  compareFoundingPlan,
  type FoundingPlan,
  parseFoundingSource,
  parseObservedState,
} from "../src/organizations/founding-plan";

// LZD-0045 Z1, first round: `lazurio organization create --plan` plans the
// founding of a new Organization from a founding source and a released root
// template, writes nothing, and names every deviation from GitHub's observed
// state. Fictional Organizations, logins and template only: no live data.

const temporary: string[] = [];
afterEach(async () => {
  for (const path of temporary.splice(0))
    await rm(path, { recursive: true, force: true });
});
async function directory(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "lazurio-create-"));
  temporary.push(path);
  return path;
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const placeholder = "vyplnit-github-login";

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, {
    cwd,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
    },
  });
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.toString().trim();
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** A fictional Organization root template shaped as the released one: a
 * template manifest with placeholders, the standard planned slots, managed
 * files with their digests and a template-only file. */
function templateFiles(change?: (files: Record<string, string>) => void) {
  const team = {
    slug: "workspace",
    display_name: "<FILL_IN_TEAM>",
    default: true,
  };
  const files: Record<string, string> = {
    "AGENTS.md": "# Fixture root\n",
    "CHANGELOG.template.md": "# Template changelog\n",
    "scripts/check-root.ts": "export const check = true;\n",
    ".github/workflows/check.yml": "name: check\n",
    "workspace/README.md": "Modules live here.\n",
    "lazurio.organization.json": json({
      schema_version: "lazurio.organization.v1",
      kind: "template",
      organization: {
        slug: placeholder,
        display_name: "<FILL_IN_NAME>",
        forge_binding: {
          forge: "github",
          locator: placeholder,
          binding_state: "unverified",
        },
        metadata: {},
      },
      root_repository: {
        forge: "github",
        locator: `${placeholder}/${placeholder}_GEN4`,
        default_branch: "main",
        binding_state: "unverified",
      },
      manifests: { modules: "modules.manifest.json" },
      governance: { default_branch: "main", access_authority: "github" },
      teams: [team],
      extensions: { legacy: {} },
      settings: {},
    }),
    "modules.manifest.json": json({
      company: placeholder,
      github_org: placeholder,
      teams: [team],
      module_slots: [
        {
          path: "workspace/knowledgebase",
          slug: "knowledgebase",
          default_access: "expected",
          teams: ["workspace"],
          status: "planned_slot",
        },
        {
          path: "infra",
          slug: "infra",
          default_access: "restricted",
          space: "root",
          status: "planned_slot",
        },
        {
          path: "mission-control",
          slug: "mission-control",
          default_access: "expected",
          space: "root",
          status: "planned_slot",
        },
        {
          path: "mission-control/db",
          slug: "mission-control-data",
          default_access: "expected",
          space: "root",
          status: "planned_slot",
        },
        {
          path: "design-system",
          slug: "design-system",
          default_access: "expected",
          space: "root",
          status: "planned_slot",
        },
      ],
    }),
  };
  const managed = [
    "scripts/check-root.ts",
    ".github/workflows/check.yml",
    "workspace/README.md",
  ];
  files["lazurio.template.json"] = json({
    schema_version: "lazurio.template.v1",
    template: "RootTemplate_GEN4",
    release: "0.1.0",
    managed_files: Object.fromEntries(
      managed.map((path) => [path, sha(files[path] as string)]),
    ),
    template_only: ["CHANGELOG.template.md"],
  });
  change?.(files);
  return files;
}

/** A checkout of the fictional template's release: tagged v0.1.0 and with
 * its origin on GitHub, unless the case says otherwise. */
async function template(
  change?: (files: Record<string, string>) => void,
  provenance: { tag?: string | null; origin?: string | null } = {},
): Promise<{ path: string; commit: string }> {
  const path = await directory();
  git(path, "init", "-q", "-b", "main");
  for (const [name, text] of Object.entries(templateFiles(change))) {
    await mkdir(dirname(join(path, name)), { recursive: true });
    await writeFile(join(path, name), text);
  }
  git(path, "add", "-A");
  git(path, "commit", "-q", "-m", "Release 0.1.0");
  const tag = provenance.tag === undefined ? "v0.1.0" : provenance.tag;
  if (tag !== null) git(path, "tag", "-a", tag, "-m", tag);
  const origin =
    provenance.origin === undefined
      ? "https://github.com/ExampleTemplates/RootTemplate_GEN4.git"
      : provenance.origin;
  if (origin !== null) git(path, "remote", "add", "origin", origin);
  return { path, commit: git(path, "rev-parse", "HEAD") };
}

type Source = Record<string, unknown>;
const templateOf = (commit: string) => ({
  repository: "ExampleTemplates/RootTemplate_GEN4",
  release: "0.1.0",
  commit,
});
const bakery = (commit: string): Source => ({
  schema_version: "lazurio.organization-founding.v1",
  login: "Example-Bakery",
  display_name: "Example Bakery",
  owners: ["example-owner"],
  template: templateOf(commit),
});
const orchard = (commit: string): Source => ({
  schema_version: "lazurio.organization-founding.v1",
  login: "orchard-tools",
  display_name: "Orchard Tools",
  owners: ["fictional-founder", "fictional-partner"],
  teams: [
    { slug: "office", display_name: "Office", default: true },
    { slug: "field", display_name: "Field crew", description: "Outside." },
  ],
  template: templateOf(commit),
});

async function file(value: unknown): Promise<string> {
  const path = join(await directory(), "input.json");
  await writeFile(path, JSON.stringify(value));
  return path;
}

async function plan(
  source: Source,
  templatePath: string,
  extra: { expect?: string; login?: string } = {},
): Promise<OrganizationCreateAnswer> {
  return runOrganizationCreatePlan({
    login: extra.login ?? (source.login as string),
    source: await file(source),
    template: templatePath,
    ...(extra.expect === undefined ? {} : { expect: extra.expect }),
  });
}

function planned(answer: OrganizationCreateAnswer) {
  if (answer.kind !== "organization-create-plan")
    throw new Error(`refused: ${answer.code} ${answer.message}`);
  return answer;
}
function refusal(answer: OrganizationCreateAnswer) {
  if (answer.kind !== "organization-create-refused")
    throw new Error("expected a refusal");
  return answer.code;
}
const command = (...args: string[]) =>
  runOrganizationCreateCommand(["organization", "create", ...args]);

describe("two fictional Organizations", () => {
  test("a bakery with the default Team: the root, its manifests and the slots", async () => {
    const { path, commit } = await template();
    const { plan: result } = planned(await plan(bakery(commit), path));
    expect(result.root.repository).toBe("Example-Bakery/Example-Bakery_GEN4");
    expect(parseCanonicalOrganization(result.manifests.canonical).kind).toBe(
      "organization",
    );
    expect(result.manifests.canonical).toMatchObject({
      organization: {
        slug: "Example-Bakery",
        display_name: "Example Bakery",
        forge_binding: { locator: "Example-Bakery" },
      },
      root_repository: { locator: "Example-Bakery/Example-Bakery_GEN4" },
      teams: [{ slug: "workspace", display_name: "Example Bakery" }],
    });
    expect(result.manifests.modules).toMatchObject({
      company: "Example-Bakery",
      github_org: "Example-Bakery",
    });
    // Nothing of the template's placeholders survives.
    expect(JSON.stringify(result.manifests)).not.toContain(placeholder);
    expect(JSON.stringify(result.manifests)).not.toContain("FILL_IN");
    const source = (path: string) =>
      result.root.files.find((item) => item.path === path)?.source;
    expect(source("CHANGELOG.template.md")).toBeUndefined();
    expect(source("lazurio.organization.json")).toBe("generated");
    expect(source("scripts/check-root.ts")).toBe("managed");
    expect(source("AGENTS.md")).toBe("template");
    expect(
      result.slots.map((slot) => [slot.path, slot.by, slot.dry_run ?? null]),
    ).toEqual([
      [
        "design-system",
        "module",
        "lazurio module create Example-Bakery/design-system --stack <stack> --teams workspace --dry-run",
      ],
      ["infra", "owner", null],
      [
        "mission-control",
        "module",
        "lazurio module create Example-Bakery/mission-control --stack <stack> --teams workspace --data --dry-run",
      ],
      ["mission-control/db", "data", null],
      [
        "workspace/knowledgebase",
        "module",
        "lazurio module create Example-Bakery/knowledgebase --stack <stack> --teams workspace --dry-run",
      ],
    ]);
    // The dry run is complete but for its stack, which the plan says it does
    // not know yet; it never confirms anything.
    for (const slot of result.slots.filter((item) => item.by === "module")) {
      expect(slot.dry_run).toContain("--stack <stack>");
      expect(slot.dry_run).toEndWith("--dry-run");
      expect(slot.dry_run).not.toContain("--confirm");
    }
    expect(result.not_yet_planned.join("\n")).toContain(
      "the stack of each standard slot's module",
    );
    expect(result.owner_steps.map((step) => step.id)).toEqual([
      "github-organization",
      "owners-active",
      "confirm-plan",
      "github-app",
      "restricted-infra",
    ]);
  });

  test("an orchard with two Teams and two Owners", async () => {
    const { path, commit } = await template();
    const { plan: result } = planned(await plan(orchard(commit), path));
    expect(result.root.repository).toBe("orchard-tools/orchard-tools_GEN4");
    expect(result.teams.map((team) => [team.slug, team.default])).toEqual([
      ["office", true],
      ["field", false],
    ]);
    // A template slot's default Team becomes the Organization's default.
    const slots = result.manifests.modules.module_slots as {
      path: string;
      teams?: string[];
    }[];
    expect(
      slots.find((slot) => slot.path === "workspace/knowledgebase")?.teams,
    ).toEqual(["office"]);
    expect(
      result.slots.find((slot) => slot.path === "mission-control"),
    ).toMatchObject({
      teams: ["office"],
      data: true,
      dry_run:
        "lazurio module create orchard-tools/mission-control --stack <stack> --teams office --data --dry-run",
    });
    // Only the Owners' GitHub accounts appear: Chat needs no GitHub (0254).
    expect(result.owners).toEqual(["fictional-founder", "fictional-partner"]);
    expect(
      [...new Set(JSON.stringify(result).match(/fictional-[a-z]+/g))].sort(),
    ).toEqual(["fictional-founder", "fictional-partner"]);
  });
});

test("a non-default Team named like the template's default Team does not take the default's slots", async () => {
  const { path, commit } = await template();
  const source = {
    ...bakery(commit),
    teams: [
      { slug: "core", display_name: "Core", default: true },
      { slug: "workspace", display_name: "Workspace" },
    ],
  };
  const { plan: result } = planned(await plan(source, path));
  const slots = result.manifests.modules.module_slots as {
    path: string;
    teams?: string[];
  }[];
  expect(
    slots.find((slot) => slot.path === "workspace/knowledgebase")?.teams,
  ).toEqual(["core"]);
  for (const slot of result.slots.filter((item) => item.by === "module"))
    expect(slot.teams).toEqual(["core"]);
});

describe("repetition", () => {
  test("the same source and release give the same plan and digest, from any clean checkout", async () => {
    const first = await template();
    const second = await template();
    expect(second.commit).toBe(first.commit);
    const a = planned(await plan(bakery(first.commit), first.path));
    const b = planned(await plan(bakery(first.commit), first.path));
    const c = planned(await plan(bakery(first.commit), second.path));
    expect(b.digest).toBe(a.digest);
    expect(c.digest).toBe(a.digest);
    expect(JSON.stringify(c.plan)).toBe(JSON.stringify(a.plan));
    const confirmed = planned(
      await plan(bakery(first.commit), first.path, { expect: a.digest }),
    );
    expect(confirmed.expected).toEqual({ digest: a.digest, matches: true });
  });

  test("an origin spelled with other capitals gives the same plan and digest", async () => {
    const upper = await template();
    const lower = await template(undefined, {
      origin: "https://github.com/exampletemplates/roottemplate_gen4.git",
    });
    expect(lower.commit).toBe(upper.commit);
    const a = planned(await plan(bakery(upper.commit), upper.path));
    const b = planned(
      await plan(bakery(upper.commit), lower.path, { expect: a.digest }),
    );
    expect(b.digest).toBe(a.digest);
    expect(b.expected?.matches).toBe(true);
    expect(b.plan.template.provenance.local_origin).toBe(
      "ExampleTemplates/RootTemplate_GEN4",
    );
  });

  test("a changed source gives another digest, and --expect names the mismatch", async () => {
    const { path, commit } = await template();
    const a = planned(await plan(bakery(commit), path));
    const renamed = { ...bakery(commit), display_name: "Example Bakery Ltd" };
    const b = planned(await plan(renamed, path, { expect: a.digest }));
    expect(b.digest).not.toBe(a.digest);
    expect(b.expected?.matches).toBe(false);
    const run = await command(
      "Example-Bakery",
      "--plan",
      "--source",
      await file(renamed),
      "--template",
      path,
      "--expect",
      a.digest,
    );
    expect(run.code).toBe(1);
    expect(run.text).toContain("differs from --expect");
  });

  test("planning writes nothing: the template checkout and the source stay as they were", async () => {
    const { path, commit } = await template();
    const sourcePath = await file(bakery(commit));
    const before = await readFile(sourcePath, "utf8");
    const run = await command(
      "Example-Bakery",
      "--plan",
      "--source",
      sourcePath,
      "--template",
      path,
      "--json",
    );
    expect(run.code).toBe(0);
    expect(JSON.parse(run.text).kind).toBe("organization-create-plan");
    expect(git(path, "status", "--porcelain", "--untracked-files=all")).toBe(
      "",
    );
    expect(await readFile(sourcePath, "utf8")).toBe(before);
  });
});

describe("identities and releases that do not match", () => {
  test("the command's login against the source's", async () => {
    const { path, commit } = await template();
    expect(
      refusal(await plan(bakery(commit), path, { login: "example-bakery" })),
    ).toBe("login_mismatch");
  });

  test("the template checkout against the release the source names", async () => {
    const { path, commit } = await template();
    expect(refusal(await plan(bakery("a".repeat(40)), path))).toBe(
      "template_commit_mismatch",
    );
    const release = bakery(commit);
    release.template = { ...templateOf(commit), release: "0.2.0" };
    expect(refusal(await plan(release, path))).toBe(
      "template_release_mismatch",
    );
    // A checkout of another repository whose manifest still names this
    // template: the origin matches the source, the manifest does not.
    const renamed = await template(undefined, {
      origin: "https://github.com/ExampleTemplates/OtherTemplate.git",
    });
    const name = bakery(renamed.commit);
    name.template = {
      ...templateOf(renamed.commit),
      repository: "ExampleTemplates/OtherTemplate",
    };
    expect(refusal(await plan(name, renamed.path))).toBe(
      "template_name_mismatch",
    );
  });

  test("a checkout that does not agree with the source locally, and what agreeing does not prove", async () => {
    const untagged = await template(undefined, { tag: null });
    expect(refusal(await plan(bakery(untagged.commit), untagged.path))).toBe(
      "template_release_untagged",
    );
    const otherTag = await template(undefined, { tag: "v0.2.0" });
    expect(refusal(await plan(bakery(otherTag.commit), otherTag.path))).toBe(
      "template_release_untagged",
    );
    const elsewhere = await template(undefined, {
      origin: "git@github.com:SomeoneElse/RootTemplate_GEN4.git",
    });
    expect(refusal(await plan(bakery(elsewhere.commit), elsewhere.path))).toBe(
      "template_repository_mismatch",
    );
    const local = await template(undefined, { origin: null });
    expect(refusal(await plan(bakery(local.commit), local.path))).toBe(
      "template_origin_unknown",
    );
    // A checkout that agrees with the source locally: an unrelated
    // repository with the tag and origin set by hand passes these checks,
    // so the plan claims no provenance from them.
    const released = await template();
    const { plan: result } = planned(
      await plan(bakery(released.commit), released.path),
    );
    expect(result.template.provenance).toEqual({
      local_tag: "v0.1.0",
      local_origin: "ExampleTemplates/RootTemplate_GEN4",
      repository_association: "not-verified",
      published_release: "not-verified",
    });
    const missing = result.not_yet_planned.join("\n");
    expect(missing).toContain(
      "belong to ExampleTemplates/RootTemplate_GEN4 on GitHub",
    );
    expect(missing).toContain("published GitHub Release");
    const text = await command(
      "Example-Bakery",
      "--plan",
      "--source",
      await file(bakery(released.commit)),
      "--template",
      released.path,
    );
    expect(text.text).toContain("is NOT verified");
    expect(text.text).not.toContain("comes from");
  });

  test("only files ignored by the template's own committed .gitignore pass; local ignore rules and untracked .gitignore do not", async () => {
    const untracked = await template();
    await writeFile(join(untracked.path, "notes.txt"), "local\n");
    expect(refusal(await plan(bakery(untracked.commit), untracked.path))).toBe(
      "template_checkout_modified",
    );

    const committed = await template((files) => {
      files[".gitignore"] = "*.tmp\nnode_modules/\n";
    });
    await writeFile(join(committed.path, "cache.tmp"), "local\n");
    await mkdir(join(committed.path, "node_modules", "pkg"), {
      recursive: true,
    });
    await writeFile(
      join(committed.path, "node_modules", "pkg", ".gitignore"),
      "*\n",
    );
    await writeFile(
      join(committed.path, "node_modules", "pkg", "index.js"),
      "export {};\n",
    );
    const clean = planned(await plan(bakery(committed.commit), committed.path));
    expect(clean.plan.root.files.map((item) => item.path)).not.toContain(
      "cache.tmp",
    );

    const infoExclude = await template();
    await writeFile(
      join(infoExclude.path, ".git", "info", "exclude"),
      "notes.txt\n",
    );
    await writeFile(join(infoExclude.path, "notes.txt"), "local\n");
    expect(
      refusal(await plan(bakery(infoExclude.commit), infoExclude.path)),
    ).toBe("template_checkout_modified");

    const coreExcludes = await template();
    const excludeFile = join(coreExcludes.path, ".git", "local-excludes");
    await writeFile(excludeFile, "notes.txt\n");
    git(coreExcludes.path, "config", "core.excludesFile", excludeFile);
    await writeFile(join(coreExcludes.path, "notes.txt"), "local\n");
    expect(
      refusal(await plan(bakery(coreExcludes.commit), coreExcludes.path)),
    ).toBe("template_checkout_modified");

    const selfIgnoringRoot = await template();
    await writeFile(
      join(selfIgnoringRoot.path, ".gitignore"),
      ".gitignore\nnotes.txt\n",
    );
    await writeFile(join(selfIgnoringRoot.path, "notes.txt"), "local\n");
    expect(
      refusal(
        await plan(bakery(selfIgnoringRoot.commit), selfIgnoringRoot.path),
      ),
    ).toBe("template_checkout_modified");

    const selfIgnoringSub = await template((files) => {
      files[".gitignore"] = "*.tmp\n";
    });
    await mkdir(join(selfIgnoringSub.path, "sub"), { recursive: true });
    await writeFile(join(selfIgnoringSub.path, "sub", ".gitignore"), "*\n");
    await writeFile(join(selfIgnoringSub.path, "sub", "notes.txt"), "local\n");
    expect(
      refusal(await plan(bakery(selfIgnoringSub.commit), selfIgnoringSub.path)),
    ).toBe("template_checkout_modified");
  });

  test("planning does not write the template checkout's index, even where Git would refresh it", async () => {
    const { path, commit } = await template();
    // A newer time on a tracked file with the same content: a plain
    // `git status` would refresh the index and rewrite it.
    const later = new Date("2026-06-01T00:00:00Z");
    await utimes(join(path, "AGENTS.md"), later, later);
    const index = join(path, ".git", "index");
    const before = await readFile(index);
    planned(await plan(bakery(commit), path));
    planned(await plan(bakery(commit), path));
    expect(Buffer.compare(await readFile(index), before)).toBe(0);
    await expect(readFile(join(path, ".git", "index.lock"))).rejects.toThrow();
  });

  test("a managed file that is not the release's, and a modified checkout", async () => {
    const changed = await template((files) => {
      files["scripts/check-root.ts"] = "export const check = false;\n";
    });
    expect(refusal(await plan(bakery(changed.commit), changed.path))).toBe(
      "template_managed_file_changed",
    );
    const clean = await template();
    await writeFile(join(clean.path, "AGENTS.md"), "# Edited\n");
    expect(refusal(await plan(bakery(clean.commit), clean.path))).toBe(
      "template_checkout_modified",
    );
  });

  test("a template whose manifest is not a template, and a directory that is no checkout", async () => {
    const running = await template((files) => {
      files["lazurio.organization.json"] = (
        files["lazurio.organization.json"] as string
      ).replace('"kind": "template"', '"kind": "organization"');
    });
    expect(refusal(await plan(bakery(running.commit), running.path))).toBe(
      "template_not_template",
    );
    expect(refusal(await plan(bakery("b".repeat(40)), await directory()))).toBe(
      "template_not_checkout",
    );
  });

  test("GitHub's login against the plan's: another Organization stops at login_mismatch, letter case still compares", async () => {
    const { path, commit } = await template();
    const { plan: result } = planned(await plan(bakery(commit), path));
    const observed = (login: string, extra: Record<string, unknown> = {}) =>
      parseObservedState({
        schema_version: "lazurio.organization-observed.v1",
        login,
        exists: true,
        owners: ["example-owner"],
        pending_owners: [],
        repositories: [],
        teams: [],
        ...extra,
      });

    const otherExisting = compareFoundingPlan(
      result,
      observed("Other-Bakery", {
        owners: ["other-owner"],
        pending_owners: ["other-guest"],
        repositories: ["other-repo"],
        teams: ["other-team"],
      }),
    );
    expect(otherExisting.status).toBe("refused");
    expect(otherExisting.deviations.map((item) => item.code)).toEqual([
      "login_mismatch",
    ]);

    const otherMissing = compareFoundingPlan(
      result,
      parseObservedState({
        schema_version: "lazurio.organization-observed.v1",
        login: "Other-Bakery",
        exists: false,
      }),
    );
    expect(otherMissing.status).toBe("refused");
    expect(otherMissing.deviations.map((item) => item.code)).toEqual([
      "login_mismatch",
    ]);

    const cased = compareFoundingPlan(result, observed("example-bakery"));
    expect(cased.status).toBe("refused");
    expect(cased.deviations.map((item) => item.code)).toEqual([
      "login_case_mismatch",
    ]);

    const casedPending = compareFoundingPlan(
      result,
      observed("example-bakery", { pending_owners: ["extra-guest"] }),
    );
    expect(casedPending.status).toBe("refused");
    expect(casedPending.deviations.map((item) => item.code)).toEqual([
      "login_case_mismatch",
      "pending_owner_not_in_source",
    ]);
  });
});

describe("an invalid or incomplete founding source", () => {
  const team = (slug: string, isDefault?: boolean) => ({
    slug,
    display_name: slug.toUpperCase(),
    ...(isDefault === undefined ? {} : { default: isDefault }),
  });
  const cases: [string, (source: Source) => void, string][] = [
    ["no Owners", (source) => delete source.owners, "source_invalid"],
    [
      "an empty Owner list",
      (source) => {
        source.owners = [];
      },
      "source_owners_missing",
    ],
    [
      "an Owner twice",
      (source) => {
        source.owners = ["Ann-Example", "ann-example"];
      },
      "source_owner_duplicate",
    ],
    [
      "the Organization as Owner",
      (source) => {
        source.owners = ["example-bakery"];
      },
      "source_owner_is_organization",
    ],
    [
      "an invalid login",
      (source) => {
        source.login = "-bakery";
      },
      "source_login_invalid",
    ],
    [
      "an unknown field",
      (source) => {
        source.repositories = [];
      },
      "source_invalid",
    ],
    [
      "another schema",
      (source) => {
        source.schema_version = "lazurio.organization-founding.v0";
      },
      "source_schema_unsupported",
    ],
    [
      "no template commit",
      (source) => {
        source.template = { repository: "A/B", release: "0.1.0" };
      },
      "source_template_invalid",
    ],
    [
      "two default Teams",
      (source) => {
        source.teams = [team("a", true), team("b", true)];
      },
      "source_default_team",
    ],
    [
      "no default Team",
      (source) => {
        source.teams = [team("a")];
      },
      "source_default_team",
    ],
    [
      "a Team twice",
      (source) => {
        source.teams = [team("a", true), team("a")];
      },
      "source_team_duplicate",
    ],
    [
      "an invalid Team slug",
      (source) => {
        source.teams = [
          { slug: "Office", display_name: "Office", default: true },
        ];
      },
      "source_teams_invalid",
    ],
  ];
  for (const [name, change, code] of cases)
    test(name, () => {
      const source = bakery("c".repeat(40));
      change(source);
      let caught: unknown;
      try {
        parseFoundingSource(source);
      } catch (error) {
        caught = error;
      }
      expect((caught as { code?: string } | undefined)?.code).toBe(code);
    });

  test("a source that is not JSON or cannot be read", async () => {
    const { path } = await template();
    const broken = join(await directory(), "source.json");
    await writeFile(broken, "{ not json");
    expect(
      refusal(
        await runOrganizationCreatePlan({
          login: "Example-Bakery",
          source: broken,
          template: path,
        }),
      ),
    ).toBe("source_invalid");
    expect(
      refusal(
        await runOrganizationCreatePlan({
          login: "Example-Bakery",
          source: join(await directory(), "missing.json"),
          template: path,
        }),
      ),
    ).toBe("source_unreadable");
  });
});

describe("an existing GitHub Organization stays separate", () => {
  async function bakeryPlan(): Promise<FoundingPlan> {
    const { path, commit } = await template();
    return planned(await plan(bakery(commit), path)).plan;
  }
  const state = (change: Record<string, unknown>) =>
    parseObservedState({
      schema_version: "lazurio.organization-observed.v1",
      login: "Example-Bakery",
      exists: true,
      owners: ["example-owner"],
      pending_owners: [],
      repositories: [],
      teams: [],
      ...change,
    });

  test("an Organization with its own source code is refused, never adopted", async () => {
    const result = compareFoundingPlan(
      await bakeryPlan(),
      state({ repositories: ["old-website", "invoices"] }),
    );
    expect(result.status).toBe("refused");
    expect(result.deviations.map((item) => item.code)).toEqual([
      "existing_organization",
    ]);
  });

  test("an Organization that already has its root is founded: check it instead", async () => {
    const result = compareFoundingPlan(
      await bakeryPlan(),
      state({ repositories: ["Example-Bakery_GEN4"] }),
    );
    expect(result.status).toBe("refused");
    expect(result.deviations[0]?.code).toBe("root_exists");
    expect(result.deviations[0]?.text).toContain("lazurio organization check");
  });

  test("a new, empty Organization with its Owner active is ready", async () => {
    expect(compareFoundingPlan(await bakeryPlan(), state({}))).toEqual({
      status: "ready",
      deviations: [],
    });
  });

  test("an invitation for a person the source does not name is the Owner's, never ready", async () => {
    const result = compareFoundingPlan(
      await bakeryPlan(),
      state({ pending_owners: ["qa-guest"] }),
    );
    expect(result.status).toBe("waiting-for-owner");
    expect(result.deviations.map((item) => [item.code, item.severity])).toEqual(
      [["pending_owner_not_in_source", "owner"]],
    );
  });

  test("what is still the Owner's: the Organization itself, a pending invitation, an Owner the source does not know", async () => {
    const plan = await bakeryPlan();
    const missing = compareFoundingPlan(
      plan,
      parseObservedState({
        schema_version: "lazurio.organization-observed.v1",
        login: "Example-Bakery",
        exists: false,
      }),
    );
    expect(missing.status).toBe("waiting-for-owner");
    expect(missing.deviations.map((item) => item.code)).toEqual([
      "organization_missing",
    ]);
    const pending = compareFoundingPlan(
      plan,
      state({
        owners: ["operator-example"],
        pending_owners: ["example-owner"],
      }),
    );
    expect(pending.status).toBe("waiting-for-owner");
    expect(pending.deviations.map((item) => item.code).sort()).toEqual([
      "owner_invitation_pending",
      "owner_not_in_source",
    ]);
  });

  test("a repository named like a planned slot is no proof: an old infra is refused", async () => {
    const result = compareFoundingPlan(
      await bakeryPlan(),
      state({ repositories: ["infra"] }),
    );
    expect(result.status).toBe("refused");
    expect(result.deviations.map((item) => item.code)).toEqual([
      "existing_organization",
    ]);
    expect(result.deviations[0]?.text).toContain("even where a name matches");
  });

  test("any Team that already exists is refused, also one the source declares", async () => {
    const result = compareFoundingPlan(
      await bakeryPlan(),
      state({ teams: ["workspace", "legacy-team"] }),
    );
    expect(result.deviations.map((item) => [item.code, item.severity])).toEqual(
      [["existing_teams", "refused"]],
    );
    expect(result.status).toBe("refused");
  });

  test("an existing Organization observed only in part is refused, never ready", () => {
    for (const missing of [
      "owners",
      "pending_owners",
      "repositories",
      "teams",
    ]) {
      const partial: Record<string, unknown> = {
        schema_version: "lazurio.organization-observed.v1",
        login: "Example-Bakery",
        exists: true,
        owners: ["example-owner"],
        pending_owners: [],
        repositories: [],
        teams: [],
      };
      delete partial[missing];
      let caught: unknown;
      try {
        parseObservedState(partial);
      } catch (error) {
        caught = error;
      }
      expect((caught as { code?: string } | undefined)?.code).toBe(
        "observed_incomplete",
      );
      expect((caught as Error).message).toContain(missing);
    }
  });

  test("an observed state that contradicts itself is refused", () => {
    expect(() =>
      parseObservedState({
        schema_version: "lazurio.organization-observed.v1",
        login: "Example-Bakery",
        exists: false,
        repositories: ["website"],
      }),
    ).toThrow("does not exist");
  });
});

describe("the command line", () => {
  test("--apply is not available, and --plan, one login, --source and --template are required", async () => {
    await expect(
      command("Example-Bakery", "--apply", "--source", "s", "--template", "t"),
    ).rejects.toBeInstanceOf(CreateUsageError);
    await expect(
      command("Example-Bakery", "--source", "s", "--template", "t"),
    ).rejects.toThrow("--plan");
    await expect(
      command("--plan", "--source", "s", "--template", "t"),
    ).rejects.toThrow("one GitHub login");
    await expect(
      command("Example-Bakery", "--plan", "--template", "t"),
    ).rejects.toThrow("--source");
    await expect(
      command(
        "Example-Bakery",
        "--plan",
        "--source",
        "s",
        "--template",
        "t",
        "--expect",
        "abc",
      ),
    ).rejects.toThrow("--expect");
  });

  test("the text names what Lazurio would do, what only an Owner can do and that Chat needs no GitHub", async () => {
    const { path, commit } = await template();
    const run = await command(
      "Example-Bakery",
      "--plan",
      "--source",
      await file(bakery(commit)),
      "--template",
      path,
      "--observed",
      await file({
        schema_version: "lazurio.organization-observed.v1",
        login: "Example-Bakery",
        exists: false,
      }),
    );
    expect(run.code).toBe(0);
    expect(run.text).toContain("nothing written");
    expect(run.text).toContain("What only an Owner can do:");
    expect(run.text).toContain("need no GitHub account");
    expect(run.text).toContain("waiting-for-owner");
  });
});
