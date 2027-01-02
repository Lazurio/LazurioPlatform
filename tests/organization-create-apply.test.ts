import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { runOrganizationCreateCommand } from "../src/organizations/create-cli";
import {
  applyOrganizationFounding,
  checkOrganizationFounding,
  type FoundingApplied,
} from "../src/organizations/founding-apply";
import {
  type FoundingRequest,
  FoundingStop,
  foundingMark,
  planOrganizationFounding,
} from "../src/organizations/founding-plan";
import type { CliContext } from "../src/update/cli";
import {
  createWorld,
  remoteRepository,
  type World,
} from "./fixtures/content-world";
import {
  appTemplates,
  foundingGitHub,
  Killed,
} from "./fixtures/founding-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// `lazurio organization create --apply` (LZD-0045 Z1): the founding of the
// confirmed plan against a GitHub that keeps what is written to it, with real
// git and bare repositories, and what becomes of a run that ends on the way.
// Fictional Organizations and people only.

// A founding here runs some hundred git processes.
setDefaultTimeout(60_000);

let world: World;
let folder = "";
let apps: Awaited<ReturnType<typeof appTemplates>>;
beforeAll(async () => {
  world = await createWorld();
  apps = await appTemplates(world);
  folder = await mkdtemp(join(world.root, "folder-"));
  await mkdir(join(folder, "organizations"));
});
afterAll(async () => {
  await world.close();
});

let organizations = 0;
/** A new empty Organization, its confirmed plan and how to found it. */
async function begin(githubPlan: "free" | "team" = "free") {
  const login = `Acme-${++organizations}`;
  const { host, state } = foundingGitHub(world, apps, login, githubPlan);
  const request: FoundingRequest = {
    login,
    name: "Acme Example",
    team: "Workspace",
    folder,
  };
  const { digest } = await planOrganizationFounding(request, host);
  const apply = (confirmed = digest) =>
    applyOrganizationFounding(request, confirmed, host);
  const refusal = (confirmed?: string) =>
    apply(confirmed).then(
      ({ status }) => status,
      (error) => {
        if (!(error instanceof FoundingStop)) throw error;
        return `${error.status} ${error.code}`;
      },
    );
  return { login, host, state, request, digest, apply, refusal };
}
type Founding = Awaited<ReturnType<typeof begin>>;

const names = [
  "knowledgebase",
  "mission-control",
  "mission-control-data",
  "design-system",
];
const show = async (login: string, name: string, ...args: string[]) =>
  (
    await runChild(
      ["git", "--git-dir", join(world.remotes, login, `${name}.git`), ...args],
      { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
    )
  ).stdout.trim();

/** Pushes what is in `work` as somebody else's first `main`. */
async function pushAs(work: string, fullName: string) {
  const bare = join(world.remotes, `${fullName}.git`);
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["add", "-A"],
    ["commit", "-qm", "Theirs"],
    ["push", "-q", bare, "main"],
  ])
    await runChild(
      [
        "git",
        "-c",
        "user.name=E",
        "-c",
        "user.email=e@example.invalid",
        ...args,
      ],
      { cwd: work, env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: work } },
    );
}

/** GitHub holds exactly the founded Organization. */
async function expectFounded(
  { login, state }: Founding,
  answer: FoundingApplied,
  ruled = false,
) {
  expect(answer).toMatchObject({ status: "founded" });
  expect(state.basePermission).toBe("none");
  expect([...state.teams.keys()]).toEqual(["workspace", "steward"]);
  const all = [`${login}_GEN4`, ...names];
  expect([...state.repositories.keys()]).toEqual(all);
  for (const [slug, permission] of [
    ["workspace", "push"],
    ["steward", "maintain"],
  ] as const)
    expect(state.teams.get(slug)?.grants).toEqual(
      new Map(all.map((name) => [`${login}/${name}`, permission])),
    );
  for (const [name, repository] of state.repositories) {
    expect(repository).toMatchObject({
      private: true,
      description: foundingMark,
      allow_merge_commit: true,
      delete_branch_on_merge: true,
      workflow: {
        default_workflow_permissions: "read",
        can_approve_pull_request_reviews: false,
      },
    });
    expect(repository.rulesets).toHaveLength(
      ruled && name === `${login}_GEN4` ? 1 : 0,
    );
  }
  const root = `${login}_GEN4`;
  expect(await show(login, root, "rev-list", "--count", "main")).toBe("1");
  expect(
    JSON.parse(
      await show(login, root, "show", "main:lazurio.organization.json"),
    ),
  ).toMatchObject({
    kind: "organization",
    organization: {
      forge_binding: { binding_state: "verified", organization_id: "4242" },
    },
    root_repository: {
      binding_state: "verified",
      repository_id: String(state.repositories.get(root)?.id),
    },
  });
  for (const { module, release } of apps.catalog.offers) {
    // One commit of the Organization over the release's own history.
    expect(await show(login, module, "rev-parse", "main^")).toBe(
      release.commit,
    );
    const manifest = JSON.parse(
      await show(login, module, "show", "main:lazurio.module.json"),
    );
    expect(manifest).toMatchObject({ id: module, company: login });
    expect(manifest.port_leases[0].port).toBeLessThan(24_100);
    const app = await show(
      login,
      module,
      "show",
      `main:${manifest.default_app}`,
    );
    expect(app).toContain(`"id": "${login.toLowerCase()}-${module}-`);
    expect(app).toContain(`"company": "${login}"`);
    // Prose that tells of the placeholder stays as the template has it.
    expect(await show(login, module, "show", "main:AGENTS.md")).toContain(
      "REPLACE-WITH-ORG-NAME",
    );
  }
  // The start of the data that the release carries stays the template's.
  expect(
    await show(
      login,
      "mission-control",
      "show",
      "main:templates/data-repo/repository-db.yaml",
    ),
  ).toContain("REPLACE_WITH_ORGANIZATION");
  expect(
    await show(
      login,
      "mission-control-data",
      "ls-tree",
      "-r",
      "--name-only",
      "v3",
    ),
  ).toBe("data/plans/.gitkeep\nrepository-db.yaml");
  expect(
    await show(login, "mission-control-data", "show", "v3:repository-db.yaml"),
  ).toContain(`git@github.com:${login}/mission-control-data.git`);
}

test("a confirmed plan is founded whole, and a second run writes nothing", async () => {
  const founding = await begin();
  const { TMPDIR } = process.env;
  const own = await mkdtemp(join(world.root, "tmp-"));
  let answer: FoundingApplied;
  try {
    process.env.TMPDIR = own;
    answer = await founding.apply();
    // The root was prepared there and is gone.
    expect(await readdir(own)).toEqual([]);
  } finally {
    if (TMPDIR === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = TMPDIR;
  }
  await expectFounded(founding, answer);
  expect(answer.kept).toEqual([]);
  // The creator GitHub puts into a Team is out of it again.
  for (const team of founding.state.teams.values())
    expect(team.members.size).toBe(0);
  expect(answer.without).toEqual([
    expect.stringContaining("GitHub has no branch rules"),
  ]);
  expect(answer.left.join("\n")).toContain(
    `Install the GitHub App Lazurio for GitHub in ${founding.login} for all repositories, so that it also reaches infra`,
  );

  const writes = founding.state.writes.length;
  const again = await founding.apply();
  expect(founding.state.writes.length).toBe(writes);
  expect(again.created).toEqual([]);
  expect(again.kept).toEqual(answer.created);
  await expectFounded(founding, again);
});

test("a GitHub plan with branch rules gets those of the root's main, after its content", async () => {
  const founding = await begin("team");
  const answer = await founding.apply();
  await expectFounded(founding, answer, true);
  expect(answer.without).toEqual([]);
  const root = `${founding.login}_GEN4`;
  expect(founding.state.repositories.get(root)?.rulesets[0]).toMatchObject({
    enforcement: "active",
    target: "branch",
  });
  const { writes } = founding.state;
  expect(writes.at(-1)).toBe(`POST repos/${founding.login}/${root}/rulesets`);
  expect(writes.filter((line) => line.startsWith("push"))).toHaveLength(5);
});

test("a run that dies after any write is finished by the next one", async () => {
  const whole = await begin("team");
  await whole.apply();
  const { writes } = whole.state;
  // One death after the first write of each kind and one after the last push.
  const kind = (line: string) =>
    line.startsWith("push") ? "push" : line.split(/[ /]/).slice(0, 2).join(" ");
  const kinds = writes.map(kind);
  const deaths = kinds.flatMap((each, at) =>
    kinds.indexOf(each) === at || at === kinds.lastIndexOf("push") ? [at] : [],
  );
  expect(deaths.length).toBeGreaterThan(8);
  for (const at of deaths) {
    const founding = await begin("team");
    let count = 0;
    founding.state.mishap = () => (count++ === at ? "killed" : undefined);
    await expect(founding.apply()).rejects.toBeInstanceOf(Killed);
    founding.state.mishap = () => undefined;
    const answer = await founding.apply();
    await expectFounded(founding, answer, true);
    expect(answer.kept.length).toBeGreaterThan(0);
    // Whom GitHub put into a Team before the death is named, not removed.
    const inside = [...founding.state.teams.values()].filter(
      (team) => team.members.size > 0,
    );
    expect(
      answer.left.filter((step) => step.startsWith("Check who is in")),
    ).toHaveLength(inside.length);
    // Nothing was written twice but what the death left undone.
    expect(founding.state.writes.length).toBeLessThanOrEqual(writes.length);
  }
});

test("a refused or unanswered write stops the run or is told by reading", async () => {
  for (const line of [
    "PATCH orgs/",
    "POST orgs/",
    "create mission-control",
    "grant steward",
    "push ",
    "PUT repos/",
    "POST repos/",
  ]) {
    const founding = await begin("team");
    founding.state.mishap = (write) =>
      write.startsWith(line) ? "refused" : undefined;
    const answer = await founding.apply();
    expect(answer.status).toBe("stopped");
    // Nothing went on past it.
    expect(founding.state.writes.at(-1)).toStartWith(line);
    founding.state.mishap = () => undefined;
    await expectFounded(founding, await founding.apply(), true);
  }
  const lost = await begin("team");
  lost.state.mishap = (write) =>
    write.startsWith("push") ? undefined : "answer-lost";
  await expectFounded(lost, await lost.apply(), true);
});

test("nothing is written without the confirmed plan, the Owner's role and the sign-in's scopes", async () => {
  const founding = await begin();
  const { state, refusal } = founding;
  expect(await refusal(`sha256:${"0".repeat(64)}`)).toBe(
    "refused plan-changed",
  );
  state.scopes = ["read:org", "repo"];
  expect(await refusal()).toBe("refused github-scopes-missing");
  state.scopes = ["admin:org", "repo", "workflow"];
  // The role is lost after the plan was read again, right before the writes.
  const { membership } = founding.host.github;
  let asked = 0;
  Object.assign(founding.host.github, {
    membership: async (organization: string) => {
      state.owner = asked++ === 0;
      return membership(organization);
    },
  });
  expect(await refusal()).toBe("refused organization-owner-required");
  expect(state.writes).toEqual([]);
  // A fine-grained token names no scopes: its writes tell.
  Object.assign(founding.host.github, { membership });
  state.owner = true;
  state.scopes = null;
  await expectFounded(founding, await founding.apply());
});

test("what no founding created is never taken over", async () => {
  // A repository and a Team of the planned names, before anything is there.
  const taken = await begin();
  const add = (founding: Founding, name: string, description: string) =>
    founding.state.repositories.set(name, {
      id: 1,
      name,
      description,
      private: true,
      archived: false,
      allow_merge_commit: true,
      delete_branch_on_merge: false,
      workflow: {},
      rulesets: [],
    });
  add(taken, "knowledgebase", "Our notes");
  expect(await taken.refusal()).toBe("refused organization-not-empty");
  // A repository of the founding's description and no planned name.
  const odd = await begin();
  add(odd, "old-code", foundingMark);
  expect(await odd.refusal()).toBe("refused organization-not-empty");
  const team = await begin();
  team.state.teams.set("steward", {
    id: 1,
    name: "Steward",
    description: "People",
    members: new Set(["eve-ex"]),
    grants: new Map(),
  });
  expect(await team.refusal()).toBe("refused teams-exist");
  for (const { state } of [taken, odd, team]) expect(state.writes).toEqual([]);

  // Another root under the planned name and even the description: its
  // manifest does not name this repository by GitHub's id.
  const root = await begin();
  add(root, `${root.login}_GEN4`, foundingMark);
  await remoteRepository(world, `${root.login}/${root.login}_GEN4`, (at) =>
    writeFile(join(at, "lazurio.organization.json"), "{}"),
  );
  const answer = await root.apply();
  expect(answer.stopped).toEqual({
    part: `Content of ${root.login}/${root.login}_GEN4`,
    reason: expect.stringContaining("does not name this Organization"),
  });
  expect(root.state.writes.some((line) => line.startsWith("push"))).toBe(false);

  // Another Module under a planned name, with that description.
  const module = await begin();
  module.state.mishap = (line) =>
    line.startsWith("push") ? "refused" : undefined;
  await module.apply();
  module.state.mishap = () => undefined;
  // Even its identity is right, only its history is not the release's.
  const { plan } = await planOrganizationFounding(module.request, module.host);
  const port = plan.repositories.find(
    ({ path }) => path === "design-system",
  )?.port;
  const work = await mkdtemp(join(world.root, "foreign-"));
  await writeFile(
    join(work, "lazurio.module.json"),
    JSON.stringify({
      id: "design-system",
      company: module.login,
      port_leases: [{ port }],
      default_app: "package.json",
    }),
  );
  await writeFile(
    join(work, "package.json"),
    JSON.stringify({
      lazurio: {
        runtime: {
          id: `${module.login.toLowerCase()}-design-system-v1`,
          company: module.login,
          module: "design-system",
        },
      },
    }),
  );
  await pushAs(work, `${module.login}/design-system`);
  const stopped = await module.apply();
  expect(stopped.stopped).toEqual({
    part: expect.stringContaining(`Content of ${module.login}/design-system`),
    reason: expect.stringContaining("is in its history"),
  });
  expect(
    await show(module.login, "design-system", "rev-list", "--count", "main"),
  ).toBe("1");
});

test("what appears under a planned name while the founding runs stops it", async () => {
  for (const [what, appear] of [
    [
      "Team Steward",
      ({ state }: Founding) =>
        state.teams.set("steward", {
          id: 1,
          name: "Steward",
          description: "People",
          members: new Set(["eve-ex"]),
          grants: new Map(),
        }),
    ],
    [
      "Repository ",
      ({ state, login }: Founding) =>
        state.repositories.set(`${login}_GEN4`, {
          id: 1,
          name: `${login}_GEN4`,
          description: "Our notes",
          private: true,
          archived: false,
          allow_merge_commit: true,
          delete_branch_on_merge: false,
          workflow: {},
          rulesets: [],
        }),
    ],
  ] as const) {
    const founding = await begin();
    founding.state.mishap = (line) => {
      if (line.startsWith("PATCH orgs/")) appear(founding);
      return undefined;
    };
    const { status, stopped } = await founding.apply();
    expect(status).toBe("stopped");
    expect(stopped?.part).toStartWith(what);
    expect(stopped?.reason).toContain("no founding created");
  }
});

test("content an earlier run could not compare is compared before it counts", async () => {
  // What is pushed lacks a file, and the run learns it or dies before it can.
  for (const [end, name, lost] of [
    ["told", "_GEN4", "AGENTS.md"],
    ["killed", "_GEN4", "AGENTS.md"],
    ["killed", "/knowledgebase", "AGENTS.md"],
    ["killed", "/mission-control-data", "data/plans/.gitkeep"],
  ] as const) {
    const founding = await begin("team");
    const { git } = founding.host;
    const push: typeof git.push = async (directory, remote, branch) => {
      if (!remote.url.endsWith(`${name}.git`))
        return git.push(directory, remote, branch);
      const run = (...args: string[]) =>
        runChild(
          [
            "git",
            "-c",
            "user.name=P",
            "-c",
            "user.email=p@example.invalid",
            ...args,
          ],
          {
            cwd: directory,
            env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: directory },
          },
        );
      const whole = (await run("rev-parse", "HEAD")).stdout.trim();
      await run("rm", "-q", lost);
      await run("commit", "-q", "--amend", "-m", "Incomplete");
      const answer = await git.push(directory, remote, branch);
      await run("reset", "-q", "--hard", whole);
      if (end === "killed") throw new Killed("before the comparison");
      return answer;
    };
    Object.assign(founding.host, { git: { ...git, push } });
    if (end === "killed")
      await expect(founding.apply()).rejects.toBeInstanceOf(Killed);
    else
      expect((await founding.apply()).stopped?.reason).toContain(
        "does not show the commit that was pushed",
      );
    Object.assign(founding.host, { git });
    const writes = founding.state.writes.length;
    // However often it runs, it does not go on over that content.
    for (const _ of [1, 2])
      expect((await founding.apply()).stopped).toEqual({
        part: expect.stringMatching(new RegExp(`^Content of .*${name}\\b`)),
        reason: expect.stringContaining(
          'does not start with the content of this plan but with "Incomplete"',
        ),
      });
    expect(founding.state.writes.length).toBe(writes);
  }
});

test("a root from another Lazurio's template is the same to --check, and only that Lazurio finishes its founding", async () => {
  const founding = await begin("team");
  const { login, host, state } = founding;
  const { git } = host;
  const other = "Found the Organization with Lazurio 0.1.99";
  const commitAll: typeof git.commitAll = async (
    directory,
    message,
    ...more
  ) => {
    if (!message.startsWith("Found the Organization"))
      return git.commitAll(directory, message, ...more);
    await writeFile(join(directory, "README.md"), "# Another template\n");
    return git.commitAll(directory, other, ...more);
  };
  Object.assign(host, { git: { ...git, commitAll } });
  expect((await founding.apply()).status).toBe("founded");
  Object.assign(host, { git });
  expect(await checkOrganizationFounding(login, host)).toMatchObject({
    status: "same",
    differs: [],
  });
  const writes = state.writes.length;
  const { stopped } = await founding.apply();
  expect(stopped?.reason).toContain(
    `but with "${other}". If another version of Lazurio began this founding, finish it with that one`,
  );
  expect(state.writes.length).toBe(writes);
});

test("a root people already write in stays theirs when the founding goes on", async () => {
  const founding = await begin("team");
  founding.state.mishap = (line) =>
    line.endsWith("/rulesets") ? "refused" : undefined;
  await founding.apply();
  const name = `${founding.login}/${founding.login}_GEN4`;
  const work = await mkdtemp(join(world.root, "people-"));
  const git = (...args: string[]) =>
    runChild(
      [
        "git",
        "-c",
        "user.name=P",
        "-c",
        "user.email=p@example.invalid",
        ...args,
      ],
      { cwd: work, env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: work } },
    );
  await git(
    "clone",
    "-q",
    "-b",
    "main",
    join(world.remotes, `${name}.git`),
    ".",
  );
  await writeFile(join(work, "AGENTS.md"), "# Acme\n\nWritten by people.\n");
  await git("commit", "-qam", "Fill in");
  await git("push", "-q", "origin", "main");
  founding.state.mishap = () => undefined;
  const answer = await founding.apply();
  expect(answer.created).toEqual([`Rules of main in ${name}`]);
  expect(answer.status).toBe("founded");
  expect((await git("ls-remote", "origin", "main")).stdout.slice(0, 40)).toBe(
    (await git("rev-parse", "HEAD")).stdout.trim(),
  );
});

test("the command confirms by the digest the plan printed", async () => {
  const { login, host, state, digest } = await begin();
  const run = (...args: string[]) =>
    runOrganizationCreateCommand(
      [login, "--name", "Acme Example", "--folder", folder, ...args],
      {} as CliContext,
      host,
    );
  const planned = await run("--plan");
  expect(planned.text).toContain("Only an Owner decides to create this.");
  // The printed command founds that plan, every choice of it named.
  expect(planned.text).toContain(
    `lazurio organization create ${login} --apply --confirm ${digest} --name 'Acme Example' --team Workspace --ports 24000 --folder ${folder}`,
  );
  const wrong = await run("--apply", "--confirm", `sha256:${"0".repeat(64)}`);
  expect(wrong.code).toBe(2);
  expect(wrong.text).toContain("Nothing done, refused (plan-changed)");
  expect(state.writes).toEqual([]);
  const applied = await run(
    ...["--apply", "--confirm", digest, "--team", "Workspace"],
    ...["--ports", "24000"],
  );
  expect(applied.code).toBe(0);
  expect(applied.text).toContain("Founded. Everything was read back");
  expect(applied.text).not.toContain("earlier run");
  expect(applied.text).toContain("docs/adoption.md of ExampleTemplates");
  expect(applied.text).toContain(`Repository ${login}/${login}_GEN4`);
  // A founding under way is the same plan.
  const again = await run("--plan");
  expect(again.text).toContain("with a founding under way");
  expect(again.text).toContain(digest);
});

test("the printed command keeps a named Folder and names no other", async () => {
  const { login, host } = await begin();
  const run = async (args: string[], context: Partial<CliContext> = {}) =>
    runOrganizationCreateCommand(args, context as CliContext, host);
  const plan = [login, "--name", "Acme\\Example's $HOME", "--plan"];
  const line = ({ text }: { text: string }) =>
    text.split("\n").find((each) => each.includes("--apply --confirm")) ?? "";
  // Everything a shell or the terminal's own escapes could read otherwise.
  for (const name of [
    "Folder of Acme's people",
    "Acme\\Ops\\\\new\\n",
    '"$(id)" `id` $HOME * ; & | # ~ %s',
    "Výroba – 会社",
  ]) {
    const own = join(world.root, name);
    await mkdir(join(own, "organizations"), { recursive: true });
    const printed = line(await run([...plan, "--folder", own]));
    // As a shell reads the line, without its first three words.
    const shell = await runChild(["sh", "-c", `printf '%s\\n' ${printed}`], {
      env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: "/nobody" },
    });
    const words = shell.stdout.trimEnd().split("\n").slice(3);
    expect(words.slice(-2)).toEqual(["--folder", own]);
    expect(words[words.indexOf("--name") + 1]).toBe(plan[2] as string);
    // No default Folder is known here, so only the named one lets it run.
    expect((await run(words)).code).toBe(0);
  }
  // What a terminal would act on is no Folder, so no command names it.
  for (const character of ["\n", "\u001b[2J", "\u007f", "\u202e", "\u2028"])
    await expect(
      run([...plan, "--folder", join(world.root, `a${character}b`)]),
    ).rejects.toThrow("--folder is an absolute path without control");
  // A Folder nobody named is not in it.
  const standard = line(
    await run(plan, {
      env: { HOME: world.home },
      platform: "linux",
      hostedFolder: async () => folder,
    }),
  );
  expect(standard).toContain("--ports 24000");
  expect(standard).not.toContain("--folder");
});

test("a first run names what GitHub set up right as there, not as an earlier run's", async () => {
  const { login, host, state } = await begin();
  state.basePermission = "none";
  const plan = [login, "--name", "Acme Example", "--folder", folder];
  const run = (...args: string[]) =>
    runOrganizationCreateCommand([...plan, ...args], {} as CliContext, host);
  const { digest } = JSON.parse((await run("--plan", "--json")).text);
  const { text } = await run("--apply", "--confirm", digest);
  expect(text).toContain(
    `There already:\n  ${login}: membership alone gives access to no repository`,
  );
  expect(text).not.toContain("earlier run");
});

test("the access of a missing Team is missing, and unknown only where GitHub does not answer", async () => {
  const founding = await begin();
  const { login, host, state } = founding;
  await founding.apply();
  state.teams.delete("steward");
  const { read } = host.github;
  const answers = async (kind?: "unavailable") => {
    Object.assign(host.github, {
      read: async (path: string) =>
        kind !== undefined && path.includes("/teams/steward/repos")
          ? { kind }
          : read(path),
    });
    const { differs, unknown } = await checkOrganizationFounding(login, host);
    const access = (lines: readonly string[]) =>
      lines.filter((line) => line.startsWith("Team steward: maintain on"));
    return [access(differs).length, access(unknown).length];
  };
  expect(await answers()).toEqual([5, 0]);
  expect(await answers("unavailable")).toEqual([0, 5]);
  // The next founding puts back exactly that.
  Object.assign(host.github, { read });
  const again = await founding.apply();
  expect(again.status).toBe("founded");
  expect(again.created).toEqual([
    "Team Steward (steward)",
    ...[`${login}_GEN4`, ...names].map((name) =>
      expect.stringContaining(`Team steward: maintain on ${login}/${name}`),
    ),
  ]);
});

test("a founded Organization is compared by the same reads, whatever its people did since", async () => {
  const founding = await begin("team");
  const { login, host, state } = founding;
  await founding.apply();
  const check = async () => {
    const { code, text } = await runOrganizationCreateCommand(
      [login, "--check", "--json"],
      {} as CliContext,
      host,
    );
    return { code, ...JSON.parse(text) };
  };
  const writes = state.writes.length;
  expect(await check()).toMatchObject({
    code: 0,
    status: "same",
    differs: [],
    unknown: [],
  });
  // Descriptions, further repositories and Teams are the Organization's own.
  for (const repository of state.repositories.values())
    repository.description = "Ours";
  for (const team of state.teams.values()) team.description = "Ours";
  const add = state.repositories.get("knowledgebase");
  if (add === undefined) throw new Error("Not founded");
  state.repositories.set("infra", { ...add, id: 1, name: "infra" });
  expect(await check()).toMatchObject({ code: 0, status: "same" });

  add.delete_branch_on_merge = false;
  state.teams.get("steward")?.grants.set(`${login}/design-system`, "pull");
  state.basePermission = "read";
  const changed = await check();
  expect(changed).toMatchObject({ code: 1, status: "differs" });
  expect(changed.differs).toEqual([
    expect.stringContaining("membership alone gives access"),
    expect.stringContaining("Team steward: maintain on"),
    expect.stringContaining(`Settings of merges in ${login}/knowledgebase`),
  ]);
  expect(state.writes.length).toBe(writes);

  // What GitHub does not answer, or leaves out for this sign-in, is not
  // known. It is neither the same nor different.
  state.basePermission = undefined;
  const { read } = host.github;
  Object.assign(host.github, {
    read: async (path: string) =>
      /\/rulesets\/\d+$/.test(path) ? { kind: "unavailable" } : read(path),
  });
  const unread = await check();
  expect(unread.unknown).toEqual([
    expect.stringContaining("membership alone gives access"),
    expect.stringContaining("Rules of main"),
  ]);
  expect(unread.differs).toHaveLength(2);
});

test("an Application of another identity or port differs, whatever release it holds", async () => {
  const { login, host, apply } = await begin();
  await apply();
  const work = await mkdtemp(join(world.root, "people-"));
  const git = (...args: string[]) =>
    runChild(
      [
        "git",
        "-c",
        "user.name=P",
        "-c",
        "user.email=p@example.invalid",
        ...args,
      ],
      { cwd: work, env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: work } },
    );
  await git(
    "clone",
    "-q",
    join(world.remotes, login, "knowledgebase.git"),
    ".",
  );
  const change = async (file: string, from: RegExp, to: string) => {
    const path = join(work, file);
    const before = await Bun.file(path).text();
    expect(before).toMatch(from);
    await writeFile(path, before.replace(from, to));
    await git("commit", "-qam", "Change");
    await git("push", "-q", "origin", "main");
    const { differs } = await checkOrganizationFounding(login, host);
    await git("revert", "--no-edit", "HEAD");
    await git("push", "-q", "origin", "main");
    return differs;
  };
  const manifest = "lazurio.module.json";
  const app = "app/v2/package.json";
  for (const [file, from, to, found] of [
    [
      manifest,
      /"company": "[^"]+"/,
      '"company": "Other"',
      "company in lazurio",
    ],
    [
      manifest,
      /"port": \d+/,
      '"port": 24999',
      "port in lazurio.module.json is 24999",
    ],
    [manifest, /"id": "knowledgebase"/, '"id": "notes"', "id in lazurio"],
    [app, /"company": "[^"]+"/, '"company": "Other"', "company in app/v2"],
    [app, /"id": "[^"]+"/, '"id": "other-knowledgebase-v2"', "id in app/v2"],
    [app, /"module": "[^"]+"/, '"module": "notes"', "module in app/v2"],
  ] as const)
    expect(await change(file, from, to), found).toEqual([
      expect.stringContaining(found),
    ]);
  // Reverted, it is the same again. A later App generation is no difference.
  expect((await checkOrganizationFounding(login, host)).differs).toEqual([]);
  expect(await change(app, /-v2"/, '-v3"')).toEqual([]);
});

test("a root its own check does not pass clean differs", async () => {
  const { login, host, apply } = await begin();
  await apply();
  const work = await mkdtemp(join(world.root, "people-"));
  const git = (...args: string[]) =>
    runChild(
      [
        "git",
        "-c",
        "user.name=P",
        "-c",
        "user.email=p@example.invalid",
        ...args,
      ],
      { cwd: work, env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: work } },
    );
  await git(
    "clone",
    "-q",
    join(world.remotes, login, `${login}_GEN4.git`),
    ".",
  );
  const inventory = join(work, "modules.manifest.json");
  await writeFile(
    inventory,
    (await Bun.file(inventory).text()).replace(
      `git@github.com:${login}/knowledgebase.git`,
      `git@github.com:${login}/notes.git`,
    ),
  );
  await writeFile(join(work, "CLAUDE.md"), "Something else\n");
  await git("commit", "-qam", "Change the guide");
  await git("push", "-q", "origin", "main");
  const { differs } = await checkOrganizationFounding(login, host);
  expect(differs).toEqual([
    expect.stringContaining(
      `claude_guide_content CLAUDE.md, the slot workspace/knowledgebase does not declare ${login}/knowledgebase as active`,
    ),
  ]);
});
