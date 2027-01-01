import { afterEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ReadAnswer } from "../src/content/github";
import type { MembershipAnswer } from "../src/content/role";
import type { MarketplaceCatalog } from "../src/launchpad/marketplace";
import { canonicalJson } from "../src/modules/scaffold";
import { runOrganizationCheck } from "../src/organizations/check-cli";
import {
  CreateUsageError,
  runOrganizationCreateCommand,
} from "../src/organizations/create-cli";
import type { FoundingApplyHost } from "../src/organizations/founding-apply";
import {
  type FoundingAnswer,
  type FoundingHost,
  type FoundingRequest,
  FoundingStop,
  planOrganizationFounding,
} from "../src/organizations/founding-plan";
import type { CliContext } from "../src/update/cli";
import {
  type Answers,
  commitOf,
  registry,
  release,
  releases,
  unavailable,
} from "./fixtures/founding-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// `lazurio organization create --plan` (LZD-0045 Z1): the plan from GitHub's
// live state, this Lazurio's root template and the Marketplace, against a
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

/** An existing GitHub Organization without a repository or a Team. */
const empty = (plan = "free"): Answers => ({
  "orgs/Acme-Example": {
    login: "Acme-Example",
    id: 4242,
    public_repos: 0,
    total_private_repos: 0,
    plan: { name: plan },
  },
  "orgs/Acme-Example/repos?per_page=20&type=all": [],
  "orgs/Acme-Example/teams?per_page=30": [],
});

type Scenario = {
  answers?: Answers;
  catalog?: MarketplaceCatalog;
  membership?: MembershipAnswer;
  owners?: readonly string[] | "unavailable";
  viewer?: "signed-out" | "unavailable";
  request?: Partial<FoundingRequest>;
};

function host(scenario: Scenario, asked: string[] = []): FoundingHost {
  const answers: Answers = {
    ...releases(),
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
  expect(answer.plan.rootRules.enforced).toBeNull();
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
    ["Acme-Example/Acme-Example_GEN4", ".", "main", null, undefined],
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

  expect(file(answer, "README.md")).toStartWith("# Acme Example\n");
  expect(file(answer, ".github/CODEOWNERS")).toBe(
    "* @Acme-Example/vyroba-a-servis @Acme-Example/steward\n",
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
    ...["", ...Array(3).fill(", Kde co najdeš"), ", Posudek a sloučení"].map(
      (section) => expect.stringContaining(`Write in AGENTS.md${section}: `),
    ),
    ...["Kdy připravit plán", "Hranice práce", "Skilly a postupy"].map(
      (section) => expect.stringContaining(`Write in AGENTS.md, ${section}: `),
    ),
    ...["knowledgebase", "mission-control", "design-system"].map((module) =>
      expect.stringContaining(
        `Finish Acme-Example/${module} by docs/adoption.md of ExampleTemplates/${module} v1.2.3`,
      ),
    ),
  ]);
});

test("the root is the released template v0.2.1 filled in, byte for byte", async () => {
  // SHA-256 of the files a founding made for these inputs when it still read
  // that release from GitHub. A change of the template changes them here.
  const same = {
    ".editorconfig":
      "a6b98ea7cb6d61ed8d430dd0dffa46c87012b5cf859d4ce7207898954951fdcd",
    ".gitattributes":
      "d60f352d0db1404c70afb4bb8b2ca3fd1c610572aa40720e8a0b7baa7885418c",
    ".github/workflows/check.yml":
      "ff235f2e9c6277c89a9bc044ab1af24166e6743c25104e943239501487c1dbfb",
    ".gitignore":
      "f20df9de5bf43eb2e35ae7d77bfe331e665f5d785627ee8de55655b24859b0a1",
    "CLAUDE.md":
      "336cc4fbf19beaada7ccf9986414fa91851a8d7a07dfb3ccbe800a69eed0ab49",
  };
  for (const [request, filled] of [
    [
      {},
      {
        ".github/CODEOWNERS":
          "85c231cf58dd086a19d0233301f972fe803feb4089fe3fc48e7207e917f76e62",
        "AGENTS.md":
          "8f9618efa4ea3386f03a4fa3c0afa3b83c72e1d5020aa0d3ebd7bff919e9eb49",
        "README.md":
          "c1b5bdda2df857455173ebf20687bd769096408007cb165e1f65c71f217cf7a0",
        "lazurio.organization.json":
          "e9d3c8945eb93993f9fb109a7029c41d8254549b501ced2d6a9ee5bec87fabff",
        "modules.manifest.json":
          "08859894dd9f532a56c691be0acc3e4feca0aeb3f1a269316306573a27a905d6",
      },
    ],
    [
      {
        login: "firma-7",
        name: 'Výroba "Č & Š", s.r.o.',
        team: "Výroba a servis",
        firstPort: 25_000,
      },
      {
        ".github/CODEOWNERS":
          "f7c032d416e7ab1855e8e2255bdac2e49941922e7256ab2804e2e23a3efe94bd",
        "AGENTS.md":
          "ecee7dab790a62bd6d9d9adc17319b99446d676fff7f2b29322b4edfc454e261",
        "README.md":
          "434feb5a4feedeb993393dd5cab55d5b41892a82c6fa99970f36543b4d57b4da",
        "lazurio.organization.json":
          "9457727b5c5cfec59e0b9846b77ad7ce0aaf66a72e5a3e86ae0f97c6936f94bf",
        "modules.manifest.json":
          "aef3b70ce8cd8b2a2bf1e18b1fa89f09555701e514acccc8cc8060bef60c9eda",
      },
    ],
  ] as [Partial<FoundingRequest>, Record<string, string>][])
    expect(
      Object.fromEntries(
        (await plan({ request })).plan.files.map(({ path, content }) => [
          path,
          new Bun.CryptoHasher("sha256").update(content).digest("hex"),
        ]),
      ),
    ).toEqual({ ...same, ...filled });
});

test("nothing of the root's template is read from GitHub", async () => {
  const asked: string[] = [];
  await planOrganizationFounding(
    {
      login: "Acme-Example",
      name: "Acme Example",
      team: "Workspace",
      folder: await emptyFolder(),
    },
    host({}, asked),
  );
  expect(
    asked.filter(
      (path) => !/^(orgs|users)\/|^repos\/ExampleTemplates\//.test(path),
    ),
  ).toEqual([]);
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
  expect(free.plan.rootRules.enforced).toBe(false);
  const paid = await plan({ answers: empty("team") });
  expect(paid.plan.rootRules.enforced).toBe(true);
  expect(paid.digest).not.toBe(free.digest);
});

test("the digest is that of the plan alone, not of the steps people take", async () => {
  const { digest, plan: planned, ...rest } = await plan({ answers: empty() });
  expect(digest).toBe(
    `sha256:${new Bun.CryptoHasher("sha256").update(canonicalJson(planned)).digest("hex")}`,
  );
  const text = JSON.stringify(planned);
  for (const step of [...rest.ownerSteps, ...rest.personSteps])
    expect(text).not.toContain(step);
});

test("the same input and state give the same digest, a change another", async () => {
  const first = await plan({ answers: empty() });
  expect((await plan({ answers: empty() })).digest).toBe(first.digest);
  for (const change of [
    { request: { name: "Acme Other" } },
    { request: { team: "Core" } },
    { request: { firstPort: 25_000 } },
    { owners: ["ada-ex"] },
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
            "orgs/Acme-Example/repos?per_page=20&type=all": [{ name }],
          },
          ...(membership === undefined ? {} : { membership }),
        }),
      ).toBe("refused organization-not-empty");
  // A repository GitHub lists without a readable name is still one.
  expect(
    await stop({
      answers: {
        ...organization,
        "orgs/Acme-Example/repos?per_page=20&type=all": [{}],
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
        "orgs/Acme-Example/repos?per_page=20&type=all",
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

test("only a published release of an app template counts, at the commit GitHub has now", async () => {
  const base = "repos/ExampleTemplates/design-system";
  const published = { tag_name: "v1.2.3", draft: false, prerelease: false };
  const released = (answer: unknown): Scenario => ({
    answers: { [`${base}/releases/tags/v1.2.3`]: answer },
  });
  const cases: [Scenario, string][] = [
    [released(undefined), "unknown template-unknown"],
    [released(unavailable), "unknown template-unknown"],
    [released({ ...published, draft: true }), "refused template-not-published"],
    [
      released({ ...published, prerelease: true }),
      "refused template-not-published",
    ],
    // A tag without an object of its own names the commit itself.
    [
      {
        answers: {
          [`${base}/git/ref/tags/v1.2.3`]: {
            object: { type: "commit", sha: commitOf("design-system") },
          },
        },
      },
      "planned",
    ],
    [
      { catalog: { ...registry(), source: "built-in" } },
      "unknown offers-unknown",
    ],
    [
      { catalog: { ...registry(), offers: registry().offers.slice(1) } },
      "refused template-not-offered",
    ],
    // A release that keeps no data any more, where the root has a place for it.
    [
      {
        catalog: {
          ...registry(),
          offers: registry().offers.map((offer) => ({
            ...offer,
            release: { ...offer.release, generation: "app/v2" },
          })),
        },
      },
      "refused template-unsupported",
    ],
    [
      {
        answers: release(base, "v1.2.3", commitOf("moved")),
      },
      "refused template-commit-differs",
    ],
  ];
  for (const [scenario, expected] of cases)
    expect(await stop(scenario)).toBe(expected);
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
    file(await plan(), "lazurio.organization.json").replaceAll(
      "Acme-Example",
      "Other-Example",
    ),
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

test("the founded Organization's own root here does not take its ports", async () => {
  const folder = await emptyFolder();
  const first = await plan({}, folder);
  const directory = join(folder, "organizations", "Acme-Example_GEN4");
  await mkdir(join(directory, "mission-control"), { recursive: true });
  await writeFile(
    join(directory, "lazurio.organization.json"),
    file(first, "lazurio.organization.json"),
  );
  const { port } = first.plan.repositories.find(
    (entry) => entry.path === "mission-control",
  ) ?? { port: null };
  await writeFile(
    join(directory, "mission-control", "lazurio.module.json"),
    JSON.stringify(moduleManifest(port as number)),
  );
  expect((await plan({}, folder)).digest).toBe(first.digest);
  expect(
    await stop(
      { request: { login: "Other-Example", firstPort: 24_000 } },
      folder,
    ),
  ).toBe("refused ports-taken");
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
    host(scenario) as FoundingApplyHost,
  );

test("the command prints the plan or why there is none, and writes nothing", async () => {
  const args = ["Acme-Example", "--plan", "--name", "Acme Example"];
  const planned = await run(args, { answers: empty() });
  expect(planned.code).toBe(0);
  for (const text of [
    "nothing was created",
    "_GEN4 (root, main): from the template of this Lazurio",
    `v1.2.3 ${commitOf("knowledgebase")}, release verified on GitHub`,
    "Workspace (workspace): push",
    "GitHub Free has no branch rules",
    "infra is not among them",
    "Digest: sha256:",
  ])
    expect(planned.text).toContain(text);
  const json = JSON.parse(
    (await run([...args, "--json"], { answers: empty() })).text,
  );
  expect(planned.text).toContain(json.digest);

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
  expect(taken.text).toContain("Nothing done, refused (login-taken)");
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
    ["Acme-Example", "--plan", "--name", "A\u2028B"],
    ["Acme-Example", "--plan", "--name", "A", "--ports", "x"],
    ["Acme-Example", "--plan", "--name", "A", "--template-version", "0.2.1"],
    ["Acme-Example", "--plan", "--name", "A", "--folder", "here"],
  ])
    await expect(
      runOrganizationCreateCommand(
        args,
        {} as CliContext,
        host({}, asked) as FoundingApplyHost,
      ),
    ).rejects.toBeInstanceOf(CreateUsageError);
  expect(asked).toEqual([]);
  expect(await stop({ request: { team: "A/B" } })).toBe(
    "refused team-name-invalid",
  );
});
