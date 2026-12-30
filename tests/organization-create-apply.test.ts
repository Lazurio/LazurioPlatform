import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { runOrganizationCreateCommand } from "../src/organizations/create-cli";
import {
  applyOrganizationFounding,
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
import { foundingGitHub, Killed } from "./fixtures/founding-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// `lazurio organization create --apply` (LZD-0045 Z1): the founding of the
// confirmed plan against a GitHub that keeps what is written to it, with real
// git and bare repositories, and what becomes of a run that ends on the way.
// Fictional Organizations and people only.

let world: World;
let folder = "";
beforeAll(async () => {
  world = await createWorld();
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
  const { host, state } = foundingGitHub(world, login, githubPlan);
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
/** The Applications' content is the next part of the command. */
const applications = "Content of the Applications";

/** GitHub holds exactly the founded Organization. */
async function expectFounded(
  { login, state }: Founding,
  answer: FoundingApplied,
  ruled = false,
) {
  expect(answer.stopped?.part).toBe(applications);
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
  const show = async (...args: string[]) =>
    (
      await runChild(
        [
          "git",
          "--git-dir",
          join(world.remotes, login, `${login}_GEN4.git`),
          ...args,
        ],
        { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
      )
    ).stdout;
  expect((await show("rev-list", "main")).trim().split("\n")).toHaveLength(1);
  expect(
    JSON.parse(await show("show", "main:lazurio.organization.json")),
  ).toMatchObject({
    kind: "organization",
    organization: {
      forge_binding: { binding_state: "verified", organization_id: "4242" },
    },
    root_repository: {
      binding_state: "verified",
      repository_id: String(state.repositories.get(`${login}_GEN4`)?.id),
    },
  });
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
  expect(answer.left.join("\n")).toContain("install the GitHub App");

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
  expect(writes.filter((line) => line.startsWith("push"))).toHaveLength(1);
});

test("a run that dies after any write is finished by the next one", async () => {
  const whole = await begin("team");
  await whole.apply();
  const { writes } = whole.state;
  // One death after the first write of each kind and one after the last.
  const kind = (line: string) =>
    line.replaceAll(whole.login, "").split(/[ /]/).slice(0, 2).join(" ");
  const kinds = writes.map(kind);
  const deaths = kinds.flatMap((each, at) =>
    kinds.indexOf(each) === at || kinds.lastIndexOf(each) === at ? [at] : [],
  );
  expect(deaths.length).toBeGreaterThan(12);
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
}, 60_000);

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
    expect(answer.stopped?.part).not.toBe(applications);
    // Nothing went on past it.
    expect(founding.state.writes.at(-1)).toStartWith(line);
    founding.state.mishap = () => undefined;
    await expectFounded(founding, await founding.apply(), true);
  }
  const lost = await begin("team");
  lost.state.mishap = (write) =>
    write.startsWith("push") ? undefined : "answer-lost";
  await expectFounded(lost, await lost.apply(), true);
}, 60_000);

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
    reason: expect.stringContaining("no founding wrote"),
  });
  expect(root.state.writes.some((line) => line.startsWith("push"))).toBe(false);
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

test("a root an earlier run could not compare is compared before it counts", async () => {
  // What is pushed lacks a file, and the run learns it or dies before it can.
  for (const end of ["told", "killed"] as const) {
    const founding = await begin("team");
    const { git } = founding.host;
    const push: typeof git.push = async (directory, remote) => {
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
      await run("rm", "-q", "README.md");
      await run("commit", "-q", "--amend", "-m", "Incomplete");
      const answer = await git.push(directory, remote);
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
        part: `Content of ${founding.login}/${founding.login}_GEN4`,
        reason: expect.stringContaining("does not start with the content"),
      });
    expect(founding.state.writes.length).toBe(writes);
  }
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
    `lazurio organization create ${login} --apply --confirm ${digest} --name 'Acme Example' --team Workspace --ports 24000 --template-version 0.9.0`,
  );
  const wrong = await run("--apply", "--confirm", `sha256:${"0".repeat(64)}`);
  expect(wrong.code).toBe(2);
  expect(wrong.text).toContain("Nothing founded, refused (plan-changed)");
  expect(state.writes).toEqual([]);
  const applied = await run(
    ...["--apply", "--confirm", digest, "--team", "Workspace"],
    ...["--ports", "24000", "--template-version", "0.9.0"],
  );
  expect(applied.code).toBe(1);
  expect(applied.text).toContain(`Stopped at: ${applications}`);
  expect(applied.text).toContain(`Repository ${login}/${login}_GEN4`);
  // A founding under way is the same plan.
  const again = await run("--plan");
  expect(again.text).toContain("with a founding under way");
  expect(again.text).toContain(digest);
});
