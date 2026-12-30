import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ReadAnswer } from "../src/content/github";
import type { MembershipAnswer } from "../src/content/role";
import {
  builtInMarketplace,
  type MarketplaceCatalog,
  type MarketplaceOffer,
} from "../src/launchpad/marketplace";
import { runOrganizationCheck } from "../src/organizations/check-cli";
import {
  CreateUsageError,
  runOrganizationCreateCommand,
} from "../src/organizations/create-cli";
import {
  type FoundingAnswer,
  type FoundingHost,
  type FoundingRequest,
  FoundingStop,
  planOrganizationFounding,
  rootTemplate,
} from "../src/organizations/founding-plan";
import type { CliContext } from "../src/update/cli";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// `lazurio organization create --plan` (LZD-0045 Z1): the plan from GitHub's
// live state, the published root template and the Marketplace, against a
// GitHub that is a table of GET answers. What the table does not have is a
// 404. Fictional Organizations, people and templates only.

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});
async function temporary() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "founding-")));
  directories.push(directory);
  return directory;
}

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
const blobId = (text: string) =>
  sha1(`blob ${Buffer.byteLength(text)}\0${text}`);
const commitOf = (name: string) => sha1(`commit of ${name}`);

const slot = (path: string, slug: string, more = {}) => ({
  path,
  slug,
  category: "planning",
  default_access: "expected",
  required_roles: ["*"],
  source_of_truth: "git-native",
  status: "planned_slot",
  ...more,
});

/** The root template as its release ships it. */
const template = (): Record<string, string> => ({
  ".github/CODEOWNERS": "# Nahraďte příklad týmem.\n# * @organizace/tym\n",
  ".gitignore": "/workspace/\n/mission-control/\n",
  "AGENTS.md":
    "# [Název Organizace]\n\n[Co děláme\na pro koho.]\n\n## Hranice práce\n\n- [Které údaje kam patří.]\n",
  "CLAUDE.md": "@AGENTS.md\n",
  "README.md":
    "# [Název Organizace]\n\nViz [pravidla](AGENTS.md).\n\n## Po založení\n\nTento oddíl smažte.\n\n1. **Název.** Nahraďte.\n",
  "lazurio.organization.json": JSON.stringify({
    schema_version: "lazurio.organization.v1",
    kind: "template",
    organization: {
      slug: "vyplnit-github-login",
      display_name: "<VYPLNIT_NAZEV_ORGANIZACE>",
      forge_binding: {
        forge: "github",
        locator: "vyplnit-github-login",
        binding_state: "unverified",
      },
      metadata: {},
    },
    root_repository: {
      forge: "github",
      locator: "vyplnit-github-login/vyplnit-github-login_GEN4",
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
  }),
  "modules.manifest.json": JSON.stringify({
    company: "vyplnit-github-login",
    github_org: "vyplnit-github-login",
    module_slots: [
      slot("workspace/knowledgebase", "knowledgebase", {
        teams: ["workspace"],
      }),
      slot("infra", "infra", { default_access: "restricted" }),
      slot("mission-control", "mission-control"),
      slot("mission-control/db", "mission-control-data", {
        source_of_truth: "repository-db:v3",
      }),
      slot("design-system", "design-system"),
    ],
  }),
});

const offer = (
  module: string,
  generation: string,
  stack: string,
): MarketplaceOffer => {
  const [base] = builtInMarketplace.offers as [MarketplaceOffer];
  const release = {
    ...base.release,
    version: "1.2.3",
    tag: "v1.2.3",
    generation,
    stack,
    commit: commitOf(module),
  };
  return {
    ...base,
    id: module,
    module,
    title: { cs: module, en: module },
    repository: `ExampleTemplates/${module}`,
    release,
    releases: [release],
  };
};
const registry = (): MarketplaceCatalog => ({
  source: "registry",
  commit: commitOf("registry"),
  offers: [
    offer("knowledgebase", "app/v2", "astro-starlight"),
    offer("mission-control", "app/v3", "vite-react"),
    offer("design-system", "app/v1", "astro"),
  ],
});

type Answers = Record<string, unknown>;
const unavailable = Symbol("unavailable");

/** A published release whose annotated tag names `commit`. */
const release = (base: string, tag: string, commit: string): Answers => ({
  [`${base}/releases/tags/${tag}`]: {
    tag_name: tag,
    draft: false,
    prerelease: false,
  },
  [`${base}/git/ref/tags/${tag}`]: {
    object: { type: "tag", sha: sha1(commit) },
  },
  [`${base}/git/tags/${sha1(commit)}`]: {
    object: { type: "commit", sha: commit },
  },
});
const root = `repositories/${rootTemplate.id}`;
const rootCommit = commitOf("root");

function templates(files = template()): Answers {
  const published = release(root, "v0.9.0", rootCommit);
  return {
    ...published,
    [`${root}/releases/latest`]: published[`${root}/releases/tags/v0.9.0`],
    [`${root}/git/trees/${rootCommit}?recursive=1`]: {
      truncated: false,
      tree: [
        { path: ".github", mode: "040000", type: "tree", sha: sha1("tree") },
        ...Object.entries(files).map(([path, text]) => ({
          path,
          mode: "100644",
          type: "blob",
          sha: blobId(text),
        })),
      ],
    },
    ...Object.fromEntries(
      Object.values(files).map((text) => [
        `${root}/git/blobs/${blobId(text)}`,
        { encoding: "base64", content: Buffer.from(text).toString("base64") },
      ]),
    ),
    ...Object.assign(
      {},
      ...registry().offers.map(({ module, repository }) =>
        release(`repos/${repository}`, "v1.2.3", commitOf(module)),
      ),
    ),
  };
}

/** An existing GitHub Organization without a repository or a Team. */
const empty = (plan = "free"): Answers => ({
  "orgs/Acme-Example": {
    login: "Acme-Example",
    id: 4242,
    public_repos: 0,
    total_private_repos: 0,
    plan: { name: plan },
  },
  "orgs/Acme-Example/repos?per_page=30&type=all": [],
  "orgs/Acme-Example/teams?per_page=30": [],
});

type Scenario = {
  answers?: Answers;
  files?: Record<string, string>;
  catalog?: MarketplaceCatalog;
  membership?: MembershipAnswer;
  owners?: readonly string[] | "unavailable";
  viewer?: "signed-out" | "unavailable";
  request?: Partial<FoundingRequest>;
};

function host(scenario: Scenario, asked: string[] = []): FoundingHost {
  const answers: Answers = {
    ...templates(scenario.files),
    ...scenario.answers,
  };
  return {
    github: {
      async read(path): Promise<ReadAnswer> {
        asked.push(path);
        const key = path.replace(/^orgs\/acme-example/i, "orgs/Acme-Example");
        if (answers[key] === undefined) return { kind: "missing" };
        return answers[key] === unavailable
          ? { kind: "unavailable" }
          : { kind: "read", value: answers[key] };
      },
      viewer: async () =>
        scenario.viewer === undefined
          ? { kind: "signed-in", viewer: { login: "ada-ex", databaseId: 7 } }
          : { kind: scenario.viewer },
      membership: async () =>
        scenario.membership ?? {
          kind: "member",
          state: "active",
          role: "admin",
        },
      owners: async () => scenario.owners ?? ["bob-ex", "ada-ex"],
    },
    offers: async () => scenario.catalog ?? registry(),
  };
}

/** A Folder without an Organization. */
async function emptyFolder() {
  const folder = await temporary();
  await mkdir(join(folder, "organizations"));
  return folder;
}

async function plan(scenario: Scenario = {}, folder?: string) {
  return planOrganizationFounding(
    {
      login: "Acme-Example",
      name: "Acme Example",
      team: "Workspace",
      folder: folder ?? (await emptyFolder()),
      ...scenario.request,
    },
    host(scenario),
  );
}
const stop = (scenario: Scenario, folder?: string) =>
  plan(scenario, folder).then(
    () => "planned",
    (error) => {
      if (!(error instanceof FoundingStop)) throw error;
      return `${error.status} ${error.code}`;
    },
  );
const file = (answer: FoundingAnswer, path: string) =>
  answer.plan.files.find((entry) => entry.path === path)?.content ?? "";

test("a login nobody has gets the whole plan and waits for an Owner", async () => {
  const answer = await plan({ request: { team: "Výroba a servis" } });
  expect(answer.status).toBe("waiting");
  expect(answer.ownerSteps[0]).toContain("Create the GitHub Organization");
  expect(answer.plan.organization).toMatchObject({
    id: null,
    githubPlan: null,
    owners: null,
  });
  expect(answer.plan.rootBranch.enforced).toBeNull();
  expect(answer.plan.ports).toEqual({ start: 24_000, end: 24_099 });
  expect(
    answer.plan.repositories.map(
      ({ repository, path, branch, stack, template: source }) => [
        repository,
        path,
        branch,
        stack,
        source?.commit,
      ],
    ),
  ).toEqual([
    ["Acme-Example/Acme-Example_GEN4", ".", "main", null, rootCommit],
    [
      "Acme-Example/knowledgebase",
      "workspace/knowledgebase",
      "main",
      "astro-starlight",
      commitOf("knowledgebase"),
    ],
    [
      "Acme-Example/mission-control",
      "mission-control",
      "main",
      "vite-react",
      commitOf("mission-control"),
    ],
    [
      "Acme-Example/mission-control-data",
      "mission-control/db",
      "v3",
      null,
      undefined,
    ],
    [
      "Acme-Example/design-system",
      "design-system",
      "main",
      "astro",
      commitOf("design-system"),
    ],
  ]);
  const ports = answer.plan.repositories.flatMap(({ port }) => port ?? []);
  expect(new Set(ports).size).toBe(3);
  expect(ports.every((port) => port >= 24_000 && port <= 24_099)).toBe(true);

  // Everything "Po založení" asks for is filled in and the list is gone.
  expect(file(answer, "README.md")).toBe(
    "# Acme Example\n\nViz [pravidla](AGENTS.md).\n",
  );
  expect(file(answer, ".github/CODEOWNERS")).toBe(
    "* @Acme-Example/vyroba-a-servis\n",
  );
  const manifest = JSON.parse(file(answer, "lazurio.organization.json"));
  expect(manifest).toMatchObject({
    kind: "organization",
    organization: { slug: "Acme-Example", display_name: "Acme Example" },
    root_repository: { locator: "Acme-Example/Acme-Example_GEN4" },
    teams: [{ slug: "vyroba-a-servis", display_name: "Výroba a servis" }],
    module_port_pool: { start: 24_000, end: 24_099 },
  });
  const { module_slots } = JSON.parse(file(answer, "modules.manifest.json"));
  expect(
    module_slots.map((entry: Record<string, unknown>) => [
      entry.path,
      entry.status,
      entry.teams,
    ]),
  ).toEqual([
    ["workspace/knowledgebase", "active", ["vyroba-a-servis"]],
    ["infra", "planned_slot", undefined],
    ["mission-control", "active", ["vyroba-a-servis"]],
    ["mission-control/db", "active", ["vyroba-a-servis"]],
    ["design-system", "active", ["vyroba-a-servis"]],
  ]);
  // Only a person knows the rest.
  expect(answer.personSteps).toEqual([
    "AGENTS.md: Co děláme a pro koho.",
    "AGENTS.md, Hranice práce: Které údaje kam patří.",
  ]);
});

test("the planned root passes the check of its own CI, also with GitHub's ids", async () => {
  const answer = await plan();
  const directory = await temporary();
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  };
  for (const { path, content } of answer.plan.files) await write(path, content);
  const manifest = JSON.parse(file(answer, "lazurio.organization.json"));
  Object.assign(manifest.organization.forge_binding, {
    binding_state: "verified",
    organization_id: "4242",
  });
  Object.assign(manifest.root_repository, {
    binding_state: "verified",
    repository_id: "4343",
  });
  await write("lazurio.organization.json", JSON.stringify(manifest));
  expect(
    await runOrganizationCheck(directory, false, {
      GITHUB_ACTIONS: "true",
      GITHUB_REPOSITORY: "Acme-Example/Acme-Example_GEN4",
    }),
  ).toMatchObject({ state: "current", executable: true, findings: [] });
});

test("an empty Organization is ready, in GitHub's own spelling, with what its plan allows", async () => {
  const free = await plan({
    answers: empty(),
    request: { login: "acme-example" },
  });
  expect(free.status).toBe("ready");
  expect(free.plan.organization).toMatchObject({
    login: "Acme-Example",
    id: 4242,
    githubPlan: "free",
    owners: ["ada-ex", "bob-ex"],
  });
  expect(free.plan.rootBranch.enforced).toBe(false);
  const paid = await plan({ answers: empty("team") });
  expect(paid.plan.rootBranch.enforced).toBe(true);
  expect(paid.digest).not.toBe(free.digest);
});

test("the same input and state give the same digest, a change another", async () => {
  const first = await plan({ answers: empty() });
  expect((await plan({ answers: empty() })).digest).toBe(first.digest);
  for (const change of [
    { request: { name: "Acme Other" } },
    { request: { team: "Core" } },
    { request: { firstPort: 25_000 } },
    { owners: ["ada-ex"] },
    { files: { ...template(), ".gitignore": "/workspace/\n" } },
  ])
    expect((await plan({ answers: empty(), ...change })).digest).not.toBe(
      first.digest,
    );
});

test("an Organization that holds anything is refused, whoever asks", async () => {
  const organization = empty();
  const base = organization["orgs/Acme-Example"] as object;
  const stranger = { kind: "none" } as const;
  // A planned name proves nothing about whose the repository is.
  for (const name of ["old-code", "infra", "Acme-Example_GEN4"])
    for (const membership of [undefined, stranger])
      expect(
        await stop({
          answers: {
            ...organization,
            "orgs/Acme-Example/repos?per_page=30&type=all": [{ name }],
          },
          ...(membership === undefined ? {} : { membership }),
        }),
      ).toBe("refused organization-not-empty");
  // A repository GitHub lists without a readable name is still one.
  expect(
    await stop({
      answers: {
        ...organization,
        "orgs/Acme-Example/repos?per_page=30&type=all": [{}],
      },
    }),
  ).toBe("refused organization-not-empty");
  // GitHub counts repositories this account does not see.
  expect(
    await stop({
      answers: {
        ...organization,
        "orgs/Acme-Example": { ...base, total_private_repos: 3 },
      },
      membership: stranger,
    }),
  ).toBe("refused organization-not-empty");
  expect(
    await stop({
      answers: {
        ...organization,
        "orgs/Acme-Example/teams?per_page=30": [{ slug: "workspace" }],
      },
    }),
  ).toBe("refused teams-exist");
  expect(
    await stop({ answers: { "users/Acme-Example": { type: "User" } } }),
  ).toBe("refused login-taken");
});

test("what GitHub does not say is unknown, never empty", async () => {
  const organization = empty();
  const base = organization["orgs/Acme-Example"] as object;
  const cases: [Scenario, string][] = [
    [{ viewer: "signed-out" }, "github-signed-out"],
    [{ viewer: "unavailable" }, "github-unavailable"],
    [{ answers: { "orgs/Acme-Example": unavailable } }, "github-unavailable"],
    [{ answers: { "users/Acme-Example": unavailable } }, "github-unavailable"],
    [
      { answers: organization, membership: { kind: "none" } },
      "organization-owner-required",
    ],
    [
      {
        answers: organization,
        membership: { kind: "member", state: "active", role: "member" },
      },
      "organization-owner-required",
    ],
    [
      { answers: organization, membership: { kind: "unavailable" } },
      "github-unavailable",
    ],
    [{ answers: organization, owners: "unavailable" }, "github-unavailable"],
    [{ answers: organization, owners: [] }, "github-unavailable"],
    ...[undefined, unavailable].flatMap((answer) =>
      [
        "orgs/Acme-Example/repos?per_page=30&type=all",
        "orgs/Acme-Example/teams?per_page=30",
      ].map((path): [Scenario, string] => [
        { answers: { ...organization, [path]: answer } },
        "github-unavailable",
      ]),
    ),
    // GitHub gives the private total only to those who may see it.
    [
      {
        answers: {
          ...organization,
          "orgs/Acme-Example": { ...base, total_private_repos: undefined },
        },
      },
      "github-unavailable",
    ],
  ];
  for (const [scenario, code] of cases)
    expect(await stop(scenario)).toBe(`unknown ${code}`);
});

test("only a published release of a template counts, at the commit GitHub has now", async () => {
  const latest = `${root}/releases/latest`;
  const published = { tag_name: "v0.9.0", draft: false, prerelease: false };
  const agents = template()["AGENTS.md"] as string;
  const cases: [Scenario, string][] = [
    [{ request: { templateVersion: "0.9.0" } }, "planned"],
    [{ request: { templateVersion: "0.8.0" } }, "unknown template-unknown"],
    [{ answers: { [latest]: unavailable } }, "unknown template-unknown"],
    [
      { answers: { [latest]: { ...published, draft: true } } },
      "refused template-not-published",
    ],
    [
      { answers: { [latest]: { ...published, prerelease: true } } },
      "refused template-not-published",
    ],
    // A tag without an object of its own names the commit itself.
    [
      {
        answers: {
          [`${root}/git/ref/tags/v0.9.0`]: {
            object: { type: "commit", sha: rootCommit },
          },
        },
      },
      "planned",
    ],
    // Content that is not what the commit names, or an incomplete list.
    [
      {
        answers: {
          [`${root}/git/blobs/${blobId(agents)}`]: {
            encoding: "base64",
            content: Buffer.from("# Other\n").toString("base64"),
          },
        },
      },
      "unknown template-unknown",
    ],
    [
      {
        answers: {
          [`${root}/git/trees/${rootCommit}?recursive=1`]: {
            truncated: true,
            tree: [],
          },
        },
      },
      "unknown template-unknown",
    ],
    [
      { catalog: { ...registry(), source: "built-in" } },
      "unknown offers-unknown",
    ],
    [
      { catalog: { ...registry(), offers: registry().offers.slice(1) } },
      "refused template-not-offered",
    ],
    [
      {
        answers: release(
          "repos/ExampleTemplates/design-system",
          "v1.2.3",
          commitOf("moved"),
        ),
      },
      "refused template-commit-differs",
    ],
  ];
  for (const [scenario, expected] of cases)
    expect(await stop(scenario)).toBe(expected);
});

test("a root template this Lazurio cannot fill in whole is refused", async () => {
  const files = template();
  for (const change of [
    { "README.md": "# [Název Organizace]\n" },
    { "AGENTS.md": "# Organizace\n" },
    { ".github/CODEOWNERS": "* @someone\n" },
    { "docs/new.md": "Nahraďte vyplnit-github-login.\n" },
    { "CLAUDE.md": "Other\n" },
    { "lazurio.organization.json": "{" },
    { "modules.manifest.json": "[" },
  ])
    expect(await stop({ files: { ...files, ...change } })).toBe(
      "refused template-unsupported",
    );
});

test("a root with an unfinished slot is refused, though the check only warns", async () => {
  const planned = async (change: Record<string, unknown>) => {
    const files = template();
    const inventory = JSON.parse(files["modules.manifest.json"] as string);
    Object.assign(
      inventory.module_slots.find(
        (entry: { path: string }) => entry.path === "infra",
      ),
      change,
    );
    return plan({
      files: { ...files, "modules.manifest.json": JSON.stringify(inventory) },
    });
  };
  await expect(planned({ status: "active" })).rejects.toThrow(
    "slot_repository_missing modules.manifest.json/module_slots/1",
  );
  await expect(planned({ teams: ["nobody"] })).rejects.toThrow(
    "slot_team_unknown modules.manifest.json/module_slots/1/teams/0",
  );
});

const moduleManifest = (port: number) => ({
  schema_version: "lazurio.module.v1",
  id: "tool",
  company: "acme",
  tcp_port_policy: { mode: "single" },
  port_leases: [{ id: "main", host: "127.0.0.1", port }],
});

test("the ports are the first range no Organization of the Folder uses", async () => {
  const folder = await temporary();
  const organization = async (name: string, document: unknown) => {
    const directory = join(folder, "organizations", name);
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, "lazurio.organization.json"),
      typeof document === "string" ? document : JSON.stringify(document),
    );
    return directory;
  };
  const { module_port_pool: _, ...manifest } = JSON.parse(
    file(await plan(), "lazurio.organization.json"),
  );
  const first = await organization("First_GEN4", {
    ...manifest,
    module_port_pool: { start: 24_050, end: 24_149 },
  });
  await organization("Without_GEN4", manifest);
  // A Module that leases outside its Organization's range.
  await mkdir(join(first, "workspace", "tool"), { recursive: true });
  await writeFile(
    join(first, "workspace", "tool", "lazurio.module.json"),
    JSON.stringify(moduleManifest(24_210)),
  );
  expect((await plan({}, folder)).plan.ports.start).toBe(24_300);
  const chosen = (firstPort: number) =>
    stop({ request: { firstPort } }, folder);
  expect(await chosen(24_150)).toBe("refused ports-taken");
  expect(await chosen(24_149)).toBe("refused ports-taken");
  expect(await chosen(23_999)).toBe("refused ports-outside");
  expect(await chosen(32_669)).toBe("refused ports-outside");
  expect(await chosen(32_668)).toBe("planned");
  for (const broken of [
    "{",
    "[]",
    {},
    { ...manifest, module_port_pool: null },
    { ...manifest, module_port_pool: { start: 24_400, end: 24_300 } },
  ]) {
    await organization("Broken_GEN4", broken);
    expect(await stop({}, folder)).toBe("unknown ports-unknown");
  }
  await rm(join(folder, "organizations", "Broken_GEN4"), { recursive: true });
  // The document of a GEN3 root is read by its own reader.
  await mkdir(join(folder, "organizations", "Old_GEN3"));
  const legacy = (document: unknown) =>
    writeFile(
      join(folder, "organizations", "Old_GEN3", "company.gen3.json"),
      JSON.stringify(document),
    );
  await legacy({});
  expect(await stop({}, folder)).toBe("unknown ports-unknown");
  await legacy({
    organization_generation: "gen3",
    company: { slug: "old", display_name: "Old", github_org: "Old" },
    module_port_pool: { start: 24_300, end: 24_399 },
  });
  expect((await plan({}, folder)).plan.ports.start).toBe(24_400);
});

test("ports that cannot be read are unknown, also for a chosen range", async () => {
  const module = "organizations/Acme_GEN4/workspace/tool/lazurio.module.json";
  const manifest = moduleManifest(24_010);
  const lease = JSON.stringify(manifest);
  const cases: [string, (folder: string) => Promise<unknown>][] = [
    ["planned", (folder) => writeFile(join(folder, module), lease)],
    ...[
      "{",
      "null",
      "[]",
      "42",
      '"bad"',
      "{}",
      JSON.stringify({ ...manifest, port_leases: undefined }),
      JSON.stringify({ ...manifest, port_leases: {} }),
      JSON.stringify({ ...manifest, port_leases: [{ port: "24010" }] }),
      JSON.stringify({ ...manifest, port_leases: [] }),
    ].map((text): [string, (folder: string) => Promise<unknown>] => [
      "unknown",
      (folder) => writeFile(join(folder, module), text),
    ]),
    // A link is not followed, so what is behind it is not known.
    [
      "unknown",
      async (folder) => {
        await writeFile(join(folder, "elsewhere.json"), lease);
        await symlink(join(folder, "elsewhere.json"), join(folder, module));
      },
    ],
    [
      "unknown",
      (folder) => symlink(folder, join(folder, "organizations/Linked_GEN4")),
    ],
    [
      "unknown",
      (folder) =>
        symlink(
          folder,
          join(folder, "organizations/Acme_GEN4/workspace/linked"),
        ),
    ],
    [
      "unknown",
      async (folder) => {
        const workspace = join(folder, "organizations/Acme_GEN4/workspace");
        await rm(workspace, { recursive: true });
        await writeFile(workspace, "no directory");
      },
    ],
    [
      "unknown",
      (folder) => rm(join(folder, "organizations"), { recursive: true }),
    ],
  ];
  for (const [expected, change] of cases)
    for (const request of [{}, { firstPort: 25_000 }]) {
      const folder = await temporary();
      await mkdir(dirname(join(folder, module)), { recursive: true });
      await change(folder);
      expect(await stop({ request }, folder)).toBe(
        expected === "planned" ? expected : "unknown ports-unknown",
      );
    }
  expect(await stop({}, join(await temporary(), "nowhere"))).toBe(
    "unknown ports-unknown",
  );
});

const run = async (args: string[], scenario: Scenario = {}) =>
  runOrganizationCreateCommand(
    [...args, "--folder", await emptyFolder()],
    {} as CliContext,
    host(scenario),
  );

test("the command prints the plan or why there is none, and writes nothing", async () => {
  const before = (await readdir(tmpdir())).filter((name) =>
    name.startsWith("lazurio-founding-"),
  );
  const args = ["Acme-Example", "--plan", "--name", "Acme Example"];
  const planned = await run(args, { answers: empty() });
  expect(planned.code).toBe(0);
  for (const text of [
    "nothing was created",
    `v0.9.0 ${rootCommit}, release verified on GitHub`,
    "Workspace (workspace), push",
    "GitHub Free has no branch rules",
    "infra is not among them",
    "Digest: sha256:",
  ])
    expect(planned.text).toContain(text);
  const json = JSON.parse(
    (await run([...args, "--json"], { answers: empty() })).text,
  );
  expect(planned.text).toContain(json.digest);
  expect(
    (await readdir(tmpdir())).filter((name) =>
      name.startsWith("lazurio-founding-"),
    ),
  ).toEqual(before);

  const unread = await run([...args, "--json"], { viewer: "unavailable" });
  expect(unread.code).toBe(1);
  expect(JSON.parse(unread.text)).toMatchObject({
    kind: "organization-create-stopped",
    status: "unknown",
    code: "github-unavailable",
  });
  const taken = await run(args, {
    answers: { "users/Acme-Example": { type: "User" } },
  });
  expect(taken.code).toBe(2);
  expect(taken.text).toContain("No plan, refused (login-taken)");
});

test("the command takes only what it understands", async () => {
  const asked: string[] = [];
  for (const args of [
    [],
    ["-bad-", "--plan", "--name", "A"],
    ["Acme-Example", "--name", "A"],
    ["Acme-Example", "--apply", "--name", "A"],
    ["Acme-Example", "--plan"],
    ["Acme-Example", "--plan", "--name", "A\nB"],
    ["Acme-Example", "--plan", "--name", "[A]"],
    ["Acme-Example", "--plan", "--name", "A", "--ports", "x"],
    ["Acme-Example", "--plan", "--name", "A", "--template-version", "latest"],
    ["Acme-Example", "--plan", "--name", "A", "--folder", "here"],
  ])
    await expect(
      runOrganizationCreateCommand(args, {} as CliContext, host({}, asked)),
    ).rejects.toBeInstanceOf(CreateUsageError);
  expect(asked).toEqual([]);
  expect(await stop({ request: { team: "A/B" } })).toBe(
    "refused team-name-invalid",
  );
});
