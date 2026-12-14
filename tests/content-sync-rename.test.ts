import { afterEach, expect, spyOn, test } from "bun:test";
import * as fsPromises from "node:fs/promises";
import { mkdtemp, readFile, rename, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { processContentGit, rewrittenOrigin } from "../src/content/git";
import type { ContentGitHub, RepositoryAnswer } from "../src/content/github";
import { contentLockFile, tryContentLock } from "../src/content/lock";
import { contentStatus } from "../src/content/status";
import {
  type SyncEntry,
  type SyncHost,
  syncContent,
} from "../src/content/sync";
import { syncRecordFile } from "../src/content/sync-record";
import {
  type MachineBinding,
  machineIdentity,
  ownerOrganizationCorrection,
} from "../src/folder/machine-binding";
import { readFolderCatalog } from "../src/organizations/catalog";
import {
  runOrganizationRoute,
  workInstructions,
} from "../src/organizations/route";
import { runTool } from "../src/tools/status";
import { type Slot, writeModule } from "./fixtures/catalog-folder";
import {
  contentHost,
  createWorld,
  presetFolder,
  remoteRepository,
  stubGitHub,
  type World,
  writeOrganizationRoot,
} from "./fixtures/content-world";
import { bindings } from "./fixtures/machine-bindings";
import { writeOwnedFixture as writeFile } from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// A GitHub Organization renamed from `Old` to `New` (#1281): the Work
// Environment's synchronization converges on its own, in each order the
// root and the handover change, and never follows a namesake who took the
// old login. Real git over bare remotes; GitHub's redirect is a symlink of
// the old owner's directory to the new one, GitHub's API answers are the
// test's. Synthetic names only.
const posixTest = test.skipIf(!["darwin", "linux"].includes(process.platform));

let world: World | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

/** The Organization's immutable GitHub id; a namesake's is another. */
const organizationId = 7001;
const namesakeId = 9009;
const repositoryIds: Record<string, number> = {
  example_GEN3: 1,
  web: 2,
};

async function git(
  cwd: string,
  env: Record<string, string>,
  ...args: string[]
) {
  const result = await runChild(
    [
      "git",
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "init.defaultBranch=main",
      ...args,
    ],
    {
      cwd,
      env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: cwd, ...env },
    },
  );
  if (result.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** The Work Environment's binding: its Owner Organization by `login` (in
 * lower case, as the handover names it) and, where given, by its id. */
function machine(login: string, id?: number): MachineBinding {
  const base = bindings.organization;
  if (base?.owner.kind !== "organization") throw new Error("fixture");
  return Object.freeze({
    ...base,
    owner: Object.freeze({
      ...base.owner,
      organization: login,
      ...(id === undefined ? {} : { organizationId: id }),
    }),
  });
}

const slots = (owner: string): Slot[] => [
  {
    path: "workspace/web",
    slug: "web",
    git: { url: `git@github.com:${owner}/web.git`, branch: "main" },
  },
];

const writeRoot =
  (owner: string, converted = false) =>
  async (directory: string) => {
    await writeOrganizationRoot(directory, {
      slug: "example",
      forge: owner,
      slots: slots(owner),
      root: `${owner}/example_GEN3`,
    });
    if (converted) {
      await writeFile(join(directory, "AGENTS.md"), "Use the local guide.");
      const path = join(directory, "lazurio.organization.json");
      const document = JSON.parse(await readFile(path, "utf8"));
      delete document.compatibility;
      Object.assign(document.organization.forge_binding, {
        binding_state: "verified",
        organization_id: String(organizationId),
      });
      Object.assign(document.root_repository, {
        binding_state: "verified",
        repository_id: "1",
      });
      await writeFile(path, JSON.stringify(document));
    }
    await writeFile(join(directory, ".gitignore"), "workspace/\n.worktrees/\n");
  };

type GitHubState = "before" | "renamed" | "namesake" | "unavailable";

/** GitHub as the test has it: before the rename `Old` owns both
 * repositories; after it `New` does and `Old/<name>` redirects to it (same
 * repository id); with a namesake, `Old` is another Organization whose
 * repositories of the same names are its own. */
function github(world: World, state: () => GitHubState): ContentGitHub {
  const answer = (
    owner: string,
    id: number,
    name: string,
    repositoryId: number,
  ): RepositoryAnswer => ({
    kind: "observed",
    repository: {
      fullName: `${owner}/${name}`,
      databaseId: repositoryId,
      owner: { login: owner, databaseId: id, kind: "Organization" },
      private: true,
      archived: false,
      readable: true,
      permission: "admin",
    },
  });
  return {
    ...stubGitHub(world).github,
    async repository(owner, name) {
      const known = repositoryIds[name];
      if (known === undefined) return { kind: "missing" };
      const now = state();
      if (now === "unavailable") return { kind: "unavailable" };
      const lower = owner.toLowerCase();
      if (now === "before")
        return lower === "old"
          ? answer("Old", organizationId, name, known)
          : { kind: "missing" };
      if (lower === "new") return answer("New", organizationId, name, known);
      if (lower !== "old") return { kind: "missing" };
      return now === "renamed"
        ? answer("New", organizationId, name, known)
        : answer("Old", namesakeId, name, known + 100);
    },
  };
}

type Fixture = Readonly<{
  world: World;
  /** Where the root and its module are now. */
  root: () => string;
  web: () => string;
  state: { now: GitHubState };
  /** One synchronization of the Environment with its handover `binding`. */
  run: (
    binding: MachineBinding,
    request?: Parameters<typeof syncContent>[2],
    options?: Readonly<{
      failFirstInspect?: boolean;
      /** Runs before the second reading of a checkout (after the owner
       * check's first). */
      betweenInspections?: () => Promise<void>;
      github?: ContentGitHub;
    }>,
  ) => Promise<readonly SyncEntry[]>;
  origin: (directory: string) => Promise<string>;
  /** GitHub renames `Old` to `New`; `Old/…` then redirects. */
  renameOnGitHub: () => Promise<void>;
  /** The root's next commit on GitHub declares `owner`. */
  declareRoot: (owner: string) => Promise<string>;
}>;

/** A Work Environment of `Old` with its root and the module `web`,
 * installed before the rename. One Folder per handover binding, the same
 * checkouts moved into the one that runs: one Environment whose handover
 * changes. */
async function environment(converted = false): Promise<Fixture> {
  const current = await createWorld();
  world = current;
  await remoteRepository(
    current,
    "Old/example_GEN3",
    writeRoot("Old", converted),
  );
  await remoteRepository(current, "Old/web", async (directory) => {
    await writeModule(directory, "example", { id: "web" });
    await writeFile(join(directory, ".gitignore"), ".worktrees/\n");
  });
  const state = { now: "before" as GitHubState };
  const folders = new Map<string, string>();
  const checkouts = await mkdtemp(join(current.root, "checkouts-"));
  let root = join(checkouts, "example_GEN3");
  const env = current.gitEnv;
  await git(
    checkouts,
    env,
    "clone",
    "--quiet",
    "git@github.com:Old/example_GEN3.git",
    root,
  );
  await git(
    checkouts,
    env,
    "clone",
    "--quiet",
    "git@github.com:Old/web.git",
    join(root, "workspace", "web"),
  );
  const gitHost = processContentGit({
    path: Bun.env.PATH,
    home: current.home,
    platform: process.platform,
    run: runTool,
    env,
  });
  // Converted roots carry their own verified IDs. Supply the Organization
  // ID separately for the older unverified fixtures.
  const readCatalog: SyncHost["readCatalog"] = async (folder) => {
    const catalog = await readFolderCatalog(folder);
    if (converted) return catalog;
    return {
      ...catalog,
      organizations: catalog.organizations.map((entry) =>
        entry.forgeLogin === undefined
          ? entry
          : { ...entry, forgeOrganizationId: organizationId },
      ),
    };
  };
  const folderFor = async (binding: MachineBinding) => {
    const key = JSON.stringify(binding.owner);
    const known = folders.get(key);
    if (known !== undefined) return known;
    const folder = await presetFolder(
      current,
      "hosted-organization-personal",
      binding,
    );
    folders.set(key, folder);
    return folder;
  };
  return {
    world: current,
    root: () => root,
    web: () => join(root, "workspace", "web"),
    state,
    async run(binding, request = {}, options = {}) {
      const folder = await folderFor(binding);
      const here = join(folder, "organizations", "example_GEN3");
      if (here !== root) {
        await rename(root, here);
        root = here;
      }
      // A first reading of a checkout that fails once, as a transient
      // error would; every later one reads it.
      let failing = options.failFirstInspect === true;
      let readings = 0;
      const host: SyncHost["git"] = {
        ...gitHost,
        inspect: async (directory) => {
          readings += 1;
          if (failing) {
            failing = false;
            throw new Error("transient");
          }
          if (readings === 2) await options.betweenInspections?.();
          return gitHost.inspect(directory);
        },
      };
      const run = await syncContent(
        folder,
        {
          git: host,
          github: options.github ?? github(current, () => state.now),
          lockDirectory: current.lockDirectory,
          readCatalog,
        },
        request,
      );
      if (run.kind !== "content-sync") throw new Error(JSON.stringify(run));
      return run.entries;
    },
    origin: (directory) =>
      git(directory, env, "config", "--get", "remote.origin.url"),
    async renameOnGitHub() {
      await rename(join(current.remotes, "Old"), join(current.remotes, "New"));
      await symlink(join(current.remotes, "New"), join(current.remotes, "Old"));
      state.now = "renamed";
    },
    async declareRoot(owner) {
      const work = await mkdtemp(join(current.root, "advance-"));
      await git(
        current.root,
        env,
        "clone",
        "--quiet",
        "git@github.com:New/example_GEN3.git",
        work,
      );
      await writeRoot(owner, converted)(work);
      await git(work, env, "add", "--all");
      await git(work, env, "commit", "--quiet", "-m", `declare ${owner}`);
      await git(work, env, "push", "--quiet", "origin", "HEAD:refs/heads/main");
      const commit = await git(work, env, "rev-parse", "HEAD");
      await rm(work, { recursive: true, force: true });
      return commit;
    },
  };
}

const byPath = (entries: readonly SyncEntry[]) =>
  Object.fromEntries(
    entries.map((entry) => [
      entry.path,
      entry.reason === undefined
        ? entry.result
        : `${entry.result}:${entry.reason}`,
    ]),
  );
const entryAt = (entries: readonly SyncEntry[], path: string) =>
  entries.find((entry) => entry.path === path);
const head = (fixture: Fixture, directory: string) =>
  git(directory, fixture.world.gitEnv, "rev-parse", "HEAD");

posixTest(
  "order 1, the root first: without the Organization id in the handover it is a finding and nothing changes; with it the Environment converges",
  async () => {
    const fixture = await environment();
    expect(byPath(await fixture.run(machine("old")))).toEqual({
      ".": "current",
      "workspace/web": "current",
    });
    await fixture.renameOnGitHub();
    const declared = await fixture.declareRoot("New");
    // The next hourly run before the handover changes still has the old
    // root here: it keeps syncing through GitHub's redirect, and the module
    // the new declaration names under `New` is pointed there by its id.
    const pulled = await fixture.run(machine("old"));
    expect(byPath(pulled)).toEqual({
      ".": "fast-forwarded",
      "workspace/web": "current",
    });
    expect(entryAt(pulled, "workspace/web")?.origin).toEqual({
      from: "Old/web",
      to: "New/web",
    });
    expect(await head(fixture, fixture.root())).toBe(declared);
    // Now the root declares `New` and the handover still `old`, with no id:
    // a finding, never a silent skip, and nothing is touched.
    const before = await head(fixture, fixture.web());
    const waiting = await fixture.run(machine("old"));
    expect(byPath(waiting)).toEqual({ ".": "blocked:organization-renamed" });
    expect(entryAt(waiting, ".")?.organization).toBe("old");
    expect(await fixture.origin(fixture.root())).toBe(
      "git@github.com:Old/example_GEN3.git",
    );
    expect(await head(fixture, fixture.web())).toBe(before);
    // The handover names the Organization id: the Organization is kept under
    // its new login, and every origin is pointed to it by repository id.
    const converged = await fixture.run(machine("old", organizationId));
    expect(byPath(converged)).toEqual({
      ".": "current",
      "workspace/web": "current",
    });
    expect(entryAt(converged, ".")).toMatchObject({
      organization: "New",
      origin: { from: "Old/example_GEN3", to: "New/example_GEN3" },
    });
    expect(entryAt(converged, "workspace/web")?.origin).toBeUndefined();
    expect(await fixture.origin(fixture.root())).toBe(
      "git@github.com:New/example_GEN3.git",
    );
    expect(await fixture.origin(fixture.web())).toBe(
      "git@github.com:New/web.git",
    );
    // From then on nothing is rewritten again.
    const again = await fixture.run(machine("old", organizationId));
    expect(again.every((entry) => entry.origin === undefined)).toBe(true);
  },
  60_000,
);

posixTest(
  "order 2, the handover first: the Organization is kept by its id, the root's origin follows, and the modules follow the root's new declaration",
  async () => {
    const fixture = await environment();
    await fixture.run(machine("old", organizationId));
    await fixture.renameOnGitHub();
    // The handover names `new` (refresh by id), the root still `Old`.
    const first = await fixture.run(machine("new", organizationId));
    expect(byPath(first)).toEqual({
      ".": "current",
      "workspace/web": "current",
    });
    expect(entryAt(first, ".")?.origin).toEqual({
      from: "Old/example_GEN3",
      to: "New/example_GEN3",
    });
    // The root still declares `Old/web`: kept through the redirect as
    // declared, not rewritten yet.
    expect(entryAt(first, "workspace/web")?.origin).toBeUndefined();
    const declared = await fixture.declareRoot("New");
    const second = await fixture.run(machine("new", organizationId));
    expect(byPath(second)).toEqual({
      ".": "fast-forwarded",
      "workspace/web": "current",
    });
    expect(await head(fixture, fixture.root())).toBe(declared);
    expect(entryAt(second, "workspace/web")?.origin).toEqual({
      from: "Old/web",
      to: "New/web",
    });
    expect(await fixture.origin(fixture.web())).toBe(
      "git@github.com:New/web.git",
    );
  },
  60_000,
);

posixTest(
  "order 3, both changed: every origin is pointed to the new login in the same run",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    const declared = await fixture.declareRoot("New");
    const run = await fixture.run(machine("new", organizationId));
    expect(byPath(run)).toEqual({
      ".": "fast-forwarded",
      "workspace/web": "current",
    });
    expect(entryAt(run, ".")?.origin).toEqual({
      from: "Old/example_GEN3",
      to: "New/example_GEN3",
    });
    expect(entryAt(run, "workspace/web")?.origin).toEqual({
      from: "Old/web",
      to: "New/web",
    });
    expect(await head(fixture, fixture.root())).toBe(declared);
    expect(await fixture.origin(fixture.web())).toBe(
      "git@github.com:New/web.git",
    );
  },
  60_000,
);

test("an origin keeps its form when it is pointed to the new owner", () => {
  expect(
    rewrittenOrigin("git@github.com:Old/web.git", "old/web", "New/web"),
  ).toBe("git@github.com:New/web.git");
  expect(
    rewrittenOrigin("https://github.com/Old/web", "Old/web", "New/web"),
  ).toBe("https://github.com/New/web");
  expect(
    rewrittenOrigin("ssh://git@github.com/Old/web.git", "Old/web", "New/web"),
  ).toBe("ssh://git@github.com/New/web.git");
  // Never another repository's URL, credentials or another host.
  expect(
    rewrittenOrigin("git@github.com:Old/other.git", "Old/web", "New/web"),
  ).toBeNull();
  expect(
    rewrittenOrigin("https://token@github.com/Old/web", "Old/web", "New/web"),
  ).toBeNull();
  expect(
    rewrittenOrigin("git@example.invalid:Old/web.git", "Old/web", "New/web"),
  ).toBeNull();
});

posixTest(
  "a namesake who took the old login is never followed: an origin is rewritten only to the same repository id",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    fixture.state.now = "namesake";
    // GitHub answers the root's origin under the namesake's id: never read
    // from there, by a handover with the id or without it.
    for (const binding of [machine("new", organizationId), machine("old")]) {
      const run = await fixture.run(binding);
      expect(byPath(run)).toEqual({ ".": "blocked:unexpected-checkout" });
      expect(await fixture.origin(fixture.root())).toBe(
        "git@github.com:Old/example_GEN3.git",
      );
    }
  },
  60_000,
);

test("a refresh takes a renamed Owner Organization only by the same recorded id", () => {
  const recorded = machine("old", organizationId);
  expect(
    ownerOrganizationCorrection(
      recorded,
      machine("new", organizationId),
      undefined,
    ),
  ).toBe("owner-renamed");
  // No recorded id, another id, or no live id: another Owner.
  expect(
    ownerOrganizationCorrection(
      machine("old"),
      machine("new", organizationId),
      undefined,
    ),
  ).toBeNull();
  expect(
    ownerOrganizationCorrection(
      recorded,
      machine("new", namesakeId),
      undefined,
    ),
  ).toBeNull();
  expect(
    ownerOrganizationCorrection(recorded, machine("new"), undefined),
  ).toBeNull();
  // The id is not part of the identity: recording it is no other Machine.
  expect(JSON.stringify(machineIdentity(machine("old")))).toBe(
    JSON.stringify(machineIdentity(recorded)),
  );
  // The retired correction by `organization_key` alone takes nothing.
  expect(
    ownerOrganizationCorrection(machine("label"), machine("old"), "Old"),
  ).toBe(null);
});

posixTest(
  "a root whose declared id contradicts the handover's id is never synchronized, even under the same login",
  async () => {
    const fixture = await environment();
    const before = await head(fixture, fixture.web());
    const run = await fixture.run(machine("old", namesakeId));
    expect(byPath(run)).toEqual({ ".": "blocked:unexpected-checkout" });
    expect(await head(fixture, fixture.web())).toBe(before);
  },
  60_000,
);

posixTest(
  "the handover first without the id: the root that still declares the earlier login is a finding, not a silent skip",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    const run = await fixture.run(machine("new"));
    expect(byPath(run)).toEqual({ ".": "blocked:organization-renamed" });
    expect(entryAt(run, ".")?.organization).toBe("new");
    expect(await fixture.origin(fixture.root())).toBe(
      "git@github.com:Old/example_GEN3.git",
    );
  },
  60_000,
);

posixTest(
  "a synchronization named by the new login (Apps' access check, a module's Open) runs once the id proves it is the handover's",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    const handover = machine("old", organizationId);
    await fixture.run(handover);
    // The Organization as the catalog now names it.
    expect(
      byPath(await fixture.run(handover, { organization: "New" })),
    ).toEqual({
      ".": "current",
      "workspace/web": "current",
    });
    expect(
      byPath(
        await fixture.run(handover, {
          organization: "New",
          repository: "workspace/web",
        }),
      ),
    ).toEqual({ ".": "current", "workspace/web": "current" });
    // Another login stays another Organization.
    await expect(
      fixture.run(handover, { organization: "Other" }),
    ).rejects.toThrow(/not-for-this-environment/);
  },
  60_000,
);

test("a Folder that records an id takes no label correction: a contradicting or a missing live id is another Owner", () => {
  const recorded = machine("old", organizationId);
  expect(
    ownerOrganizationCorrection(recorded, machine("new", namesakeId), "New"),
  ).toBeNull();
  expect(
    ownerOrganizationCorrection(recorded, machine("new"), "New"),
  ).toBeNull();
  // A handover with an id proves a changed login only by a recorded one:
  // no label correction stands in for it, key or not.
  expect(
    ownerOrganizationCorrection(
      machine("old"),
      machine("new", organizationId),
      "New",
    ),
  ).toBeNull();
  // Without any id nothing proves the Owner: the key alone takes nothing.
  expect(
    ownerOrganizationCorrection(machine("label"), machine("new"), "New"),
  ).toBe(null);
  // The first refresh with an id under the unchanged login records it.
  expect(JSON.stringify(machineIdentity(machine("old", organizationId)))).toBe(
    JSON.stringify(machineIdentity(machine("old"))),
  );
});

posixTest(
  "GitHub not answering who owns the root's origin: the root is not read, even when git still reaches a repository there",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    // Git still reaches `Old/…`, with a commit that descends from the
    // root's: a namesake's copy would look exactly like this.
    await fixture.declareRoot("New");
    const before = await head(fixture, fixture.root());
    fixture.state.now = "unavailable";
    for (const binding of [machine("old", organizationId), machine("old")]) {
      const run = await fixture.run(binding);
      expect(byPath(run)).toEqual({ ".": "unavailable:owner-unverified" });
      expect(await head(fixture, fixture.root())).toBe(before);
    }
  },
  60_000,
);

posixTest(
  "a root whose checkout could not be read at the owner check is not read either, though a later reading and git would succeed",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    const before = await head(fixture, fixture.root());
    fixture.state.now = "unavailable";
    const run = await fixture.run(
      machine("old", organizationId),
      {},
      {
        failFirstInspect: true,
      },
    );
    expect(byPath(run)).toEqual({ ".": "unavailable:owner-unverified" });
    expect(await head(fixture, fixture.root())).toBe(before);
  },
  60_000,
);

posixTest(
  "an origin changed between the owner check and the checkout's reading is taken only with the repository id the check verified",
  async () => {
    const fixture = await environment();
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    const before = await head(fixture, fixture.root());
    // GitHub answers the checked origin as another repository of the right
    // Organization (id 1); the origin it is changed to is repository 999.
    const answer = (fullName: string, id: number): RepositoryAnswer => ({
      kind: "observed",
      repository: {
        fullName,
        databaseId: id,
        owner: {
          login: fullName.split("/")[0] as string,
          databaseId: organizationId,
          kind: "Organization",
        },
        private: true,
        archived: false,
        readable: true,
        permission: "admin",
      },
    });
    const swapped: ContentGitHub = {
      ...stubGitHub(fixture.world).github,
      async repository(owner, name) {
        const path = `${owner}/${name}`.toLowerCase();
        if (path === "old/example_gen3") return answer("New/other", 1);
        if (path === "new/other") return answer("New/other", 1);
        if (path === "new/example_gen3") return answer("New/example_GEN3", 999);
        return { kind: "missing" };
      },
    };
    const run = await fixture.run(
      machine("new", organizationId),
      {},
      {
        github: swapped,
        betweenInspections: () =>
          git(
            fixture.root(),
            fixture.world.gitEnv,
            "remote",
            "set-url",
            "origin",
            "git@github.com:New/example_GEN3.git",
          ).then(() => {}),
      },
    );
    expect(byPath(run)).toEqual({ ".": "blocked:unexpected-checkout" });
    expect(await head(fixture, fixture.root())).toBe(before);
  },
  60_000,
);

// No generation is inferred from this fixture's repository name.
function convertedMachine(login: string): MachineBinding {
  const base = machine(login, organizationId);
  if (base?.owner.kind !== "organization") throw new Error("fixture");
  return {
    ...base,
    owner: {
      ...base.owner,
      rootRepository: { locator: `${login}/example_GEN3`, repositoryId: 1 },
    },
  };
}

async function rootStatus(fixture: Fixture) {
  const folder = dirname(dirname(fixture.root()));
  const host = contentHost(
    fixture.world,
    github(fixture.world, () => fixture.state.now),
  );
  return (await contentStatus(folder, host)).items[0]?.state;
}

for (const first of ["handover", "root"] as const) {
  posixTest(
    `converted root follows a verified rename with the ${first} first`,
    async () => {
      const fixture = await environment(true);
      const old = convertedMachine("old");
      const renamed = convertedMachine("new");
      await fixture.run(old);
      await fixture.renameOnGitHub();
      if (first === "handover") {
        expect(byPath(await fixture.run(renamed))).toEqual({
          ".": "current",
          "workspace/web": "current",
        });
        expect(await rootStatus(fixture)).toBe("present");
      }
      const next = await fixture.declareRoot("New");
      const active = first === "root" ? old : renamed;
      expect(byPath(await fixture.run(active))).toEqual({
        ".": "fast-forwarded",
        "workspace/web": "current",
      });
      expect(await head(fixture, fixture.root())).toBe(next);
      expect(await fixture.origin(fixture.root())).toBe(
        "git@github.com:New/example_GEN3.git",
      );
      expect(await fixture.origin(fixture.web())).toBe(
        "git@github.com:New/web.git",
      );
      expect(await rootStatus(fixture)).toBe("present");
      if (first === "root") {
        expect(byPath(await fixture.run(old, { organization: "old" }))).toEqual(
          {
            ".": "current",
            "workspace/web": "current",
          },
        );
      }
      for (const binding of [active, renamed]) {
        expect(byPath(await fixture.run(binding))).toEqual({
          ".": "current",
          "workspace/web": "current",
        });
      }
    },
    60_000,
  );
}

posixTest(
  "converted root refuses a namesake and an unavailable redirect without touching either checkout",
  async () => {
    const fixture = await environment(true);
    await fixture.run(convertedMachine("old"));
    const before = await head(fixture, fixture.root());
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    for (const state of ["namesake", "unavailable"] as const) {
      fixture.state.now = state;
      expect(byPath(await fixture.run(convertedMachine("new")))).toEqual({
        ".":
          state === "namesake"
            ? "blocked:unexpected-checkout"
            : "unavailable:owner-unverified",
      });
      expect(await rootStatus(fixture)).toBe("blocked");
      expect(await head(fixture, fixture.root())).toBe(before);
      expect(await fixture.origin(fixture.root())).toBe(
        "git@github.com:Old/example_GEN3.git",
      );
      expect(await fixture.origin(fixture.web())).toBe(
        "git@github.com:Old/web.git",
      );
    }
  },
  60_000,
);

posixTest(
  "converted root rechecks each ID before rewriting an origin",
  async () => {
    const fixture = await environment(true);
    await fixture.renameOnGitHub();
    await fixture.declareRoot("New");
    const live = github(fixture.world, () => "renamed");
    for (const changed of ["owner", "repository"] as const) {
      let redirect = false;
      const run = await fixture.run(
        convertedMachine("new"),
        {},
        {
          betweenInspections: async () => {
            redirect = true;
          },
          github: {
            ...live,
            async repository(owner, name) {
              const result = await live.repository(owner, name);
              if (
                !redirect ||
                owner.toLowerCase() !== "old" ||
                result.kind !== "observed"
              )
                return result;
              const repo = result.repository;
              return {
                kind: "observed",
                repository: {
                  ...repo,
                  ...(changed === "owner"
                    ? { owner: { ...repo.owner, databaseId: namesakeId } }
                    : { databaseId: 999 }),
                },
              };
            },
          },
        },
      );
      expect(redirect).toBe(true);
      expect(byPath(run)).toEqual({ ".": "blocked:unexpected-checkout" });
      expect(await fixture.origin(fixture.root())).toBe(
        "git@github.com:Old/example_GEN3.git",
      );
    }
  },
  60_000,
);

posixTest(
  "directory lookup uses the one verified checkout, even with another Organization present",
  async () => {
    const fixture = await environment(true);
    const base = convertedMachine("old");
    if (base.owner.kind !== "organization") throw new Error("fixture");
    const machine: MachineBinding = {
      ...base,
      owner: {
        ...base.owner,
        assignment: {
          kind: "operator",
          githubId: 12345,
          githubLogin: "example",
        },
      },
      accessService: { origin: "http://host.tailnet.example.invalid:8444" },
    };
    await fixture.run(machine);
    const root = fixture.root();
    const folder = dirname(dirname(root));
    const other = join(dirname(root), "elsewhere");
    await git(dirname(root), fixture.world.gitEnv, "init", "elsewhere");
    await writeOrganizationRoot(other, {
      slug: "unrelated",
      forge: "unrelated",
      slots: [],
      root: "unrelated/other",
    });
    await writeFile(join(other, "AGENTS.md"), "private sentinel");
    expect(byPath(await fixture.run(machine))["."]).toBe("current");

    const lockDirectory = fixture.world.lockDirectory;
    const receipt = await readFile(
      `${syncRecordFile(lockDirectory, folder)}.directory`,
      "utf8",
    ).catch(() => null);
    expect(receipt).not.toBeNull();
    expect(receipt).not.toContain("unrelated");

    const authority = {
      kind: "answered" as const,
      generatedAt: new Date().toISOString(),
      target: {
        machine: machine.name,
        organization: "old",
        kind: "work" as const,
        nodeId: "node",
        ipv4Cidr: "unused",
        assignmentGeneration: null,
      },
      sources: [
        {
          sourceKind: "personal" as const,
          sourceNodeId: "source",
          sourceNodeName: "personal",
          sourceEnvironment: "personal.example",
          sourceIpv4Cidr: "unused",
          sourceGithubId: 12345,
          assignmentGeneration: null,
          validUntil: "2099-01-01T00:00:00Z",
        },
      ],
    };
    const host = {
      context: async () => ({
        machine,
        folder,
        lockDirectory,
        generation: null,
      }),
      sources: async () => authority,
      github: {
        ...github(fixture.world, () => fixture.state.now),
        viewer: async () => ({
          kind: "signed-in" as const,
          viewer: { login: "example", databaseId: 12345 },
        }),
        membership: async () => ({
          kind: "member" as const,
          state: "active" as const,
          role: "member" as const,
        }),
      },
    };
    const args = ["organization", "directory", "Old", "--json"];
    const success = {
      code: 0,
      stdout: '{"directory":"example_GEN3"}',
      stderr: "",
    };
    // Observe real lookups, including failures. Do not count the authorized
    // synchronization that first built the location beside its own record.
    const observe = async (run: () => Promise<void>, readsRules: boolean) => {
      const opens = spyOn(fsPromises, "open");
      const stats = spyOn(fsPromises, "lstat");
      const lists = spyOn(fsPromises, "readdir");
      const reads = spyOn(fsPromises, "readFile");
      try {
        await run();
        expect(lists).not.toHaveBeenCalled();
        const opened = opens.mock.calls.map(([path]) => String(path));
        expect(opened.filter((path) => path.startsWith(`${folder}/`))).toEqual(
          readsRules ? [join(root, "AGENTS.md")] : [],
        );
        for (const [path] of [
          ...stats.mock.calls,
          ...reads.mock.calls,
          ...opens.mock.calls,
        ]) {
          expect(String(path)).not.toContain(other);
          expect(String(path)).not.toContain(join(folder, "personalspace"));
          expect(String(path)).not.toContain(join(root, "workspace"));
          expect(path).not.toBe(syncRecordFile(lockDirectory, folder));
        }
      } finally {
        for (const spy of [opens, stats, lists, reads]) spy.mockRestore();
      }
    };
    await observe(async () => {
      expect(await runOrganizationRoute(args, host)).toEqual(success);
    }, true);
    const file = `${syncRecordFile(lockDirectory, folder)}.directory`;
    if (!receipt) throw new Error("fixture");
    await writeFile(
      file,
      JSON.stringify({ ...JSON.parse(receipt), directory: "elsewhere" }),
    );
    await observe(async () => {
      expect((await runOrganizationRoute(args, host)).code).toBe(1);
    }, false);
    await writeFile(file, receipt);
    const refused = { code: 1, stdout: "", stderr: "access-unverified" };
    const repo = await host.github.repository("Old", "example_GEN3");
    if (repo.kind !== "observed") throw new Error("fixture");
    await observe(async () => {
      expect(
        await runOrganizationRoute(args, {
          ...host,
          github: {
            ...host.github,
            repository: async () => ({
              ...repo,
              repository: { ...repo.repository, readable: false },
            }),
          },
        }),
      ).toEqual(refused);
      expect(
        await runOrganizationRoute(args, {
          ...host,
          github: {
            ...host.github,
            membership: async () => ({ kind: "none" }),
          },
        }),
      ).toEqual(refused);
      expect(
        await runOrganizationRoute(args, {
          ...host,
          sources: async () => ({ kind: "unreachable" }),
        }),
      ).toEqual({ ...refused, stderr: "unavailable" });
      let identity = 12345;
      expect(
        await runOrganizationRoute(args, {
          ...host,
          github: {
            ...host.github,
            viewer: async () => ({
              kind: "signed-in",
              viewer: { login: "example", databaseId: identity++ },
            }),
          },
        }),
      ).toEqual(refused);
      let checks = 0;
      expect(
        await runOrganizationRoute(args, {
          ...host,
          sources: async () =>
            ++checks === 1 ? authority : { ...authority, sources: [] },
        }),
      ).toEqual({ ...refused, stderr: "unverified-assignment" });
    }, false);
    await expect(
      workInstructions("old", {
        ...host,
        sources: async () => {
          throw new Error("unrelated private sentinel");
        },
      }),
    ).rejects.toThrow(/^unavailable$/);
    const lock = await tryContentLock(lockDirectory, folder);
    if (!lock) throw new Error("fixture");
    try {
      await observe(async () => {
        expect(await runOrganizationRoute(args, host)).toEqual({
          code: 1,
          stdout: "",
          stderr: "rules-unavailable",
        });
      }, false);
    } finally {
      await lock.release();
    }
    const path = contentLockFile(lockDirectory, folder);
    await rm(path);
    expect((await runOrganizationRoute(args, host)).code).toBe(1);
    expect(await fsPromises.lstat(path).catch(() => null)).toBeNull();
    await fixture.run(machine);
    expect(await runOrganizationRoute(args, host)).toEqual(success);
    // Simulate the transport only. Resolve the destination on Personal,
    // pass the task without a path and obtain the rule bytes inside Work.
    const task = { organization: "old", action: "read the guide" };
    const peer = `${machine.name}.old`;
    const destination = await runOrganizationRoute(
      ["organization", "target", task.organization, "--json"],
      {
        context: async () => ({
          machine: {
            ...bindings.personal,
            accessService: {
              origin: "http://host.tailnet.example.invalid:8444",
            },
          },
          generation: null,
          folder: "unused",
          lockDirectory: "unused",
        }),
        targets: async () => ({
          kind: "answered",
          targets: [
            {
              environment: peer,
              host: "work.example.invalid",
              user: "example",
              hostKeys: [],
              validUntil: "2099-01-01T00:00:00Z",
            },
          ],
        }),
        linked: async (name) =>
          name === peer
            ? {
                peerEnvironmentId: "selected-work",
                expiresAt: "2099-01-01T00:00:00Z",
              }
            : null,
        probe: async () => "selected-work",
      },
    );
    expect(destination).toEqual({
      code: 0,
      stdout: '{"environmentId":"selected-work"}',
      stderr: "",
    });
    const receive = async (input: typeof task) => ({
      ...input,
      ...(await workInstructions(input.organization, host)),
    });
    expect(await receive(task)).toEqual({
      ...task,
      directory: "example_GEN3",
      rules: "Use the local guide.",
    });
    await expect(
      receive({ ...task, organization: "elsewhere" }),
    ).rejects.toThrow("unverified-assignment");
    for (const bad of [
      args.slice(0, 2),
      [...args, "unrelated"],
      [...args.slice(0, 2), "elsewhere"],
      [...args, "--folder", other],
    ]) {
      const answer = await runOrganizationRoute(bad, host);
      expect(answer.code).not.toBe(0);
      expect(answer.stdout).toBe("");
      expect(answer.stderr).not.toMatch(
        /unrelated|elsewhere|private sentinel|example_GEN3/,
      );
    }
    for (const refused of [
      bindings.organizationPublic,
      bindings.assignedTeam,
      bindings.organization,
      bindings.automated,
      bindings.personal,
      base,
    ]) {
      expect(
        (
          await runOrganizationRoute(args, {
            ...host,
            context: async () => ({
              ...(await host.context()),
              machine: refused,
            }),
          })
        ).code,
      ).not.toBe(0);
    }
    for (const target of [
      { ...authority.target, machine: "different" },
      { ...authority.target, organization: "elsewhere" },
      { ...authority.target, kind: "team" as const },
    ]) {
      expect(
        await runOrganizationRoute(args, {
          ...host,
          sources: async () => ({ ...authority, target }),
        }),
      ).toEqual({ code: 1, stdout: "", stderr: "unverified-assignment" });
    }
    const [active] = authority.sources;
    if (!active) throw new Error("fixture");
    for (const sources of [
      [],
      [...authority.sources, ...authority.sources],
      [{ ...active, sourceGithubId: 777 }],
      [{ ...active, validUntil: "2000-01-01T00:00:00Z" }],
    ]) {
      expect(
        (
          await runOrganizationRoute(args, {
            ...host,
            sources: async () => ({ ...authority, sources }),
          })
        ).code,
      ).not.toBe(0);
    }
    expect(
      (
        await runOrganizationRoute(args, {
          ...host,
          context: async () => ({ ...(await host.context()), generation: 9 }),
        })
      ).code,
    ).not.toBe(0);
    for (const viewer of [
      { kind: "signed-out" as const },
      { kind: "unavailable" as const },
      {
        kind: "signed-in" as const,
        viewer: { login: "example", databaseId: 42 },
      },
    ]) {
      expect(
        (
          await runOrganizationRoute(args, {
            ...host,
            github: { ...host.github, viewer: async () => viewer },
          })
        ).code,
      ).not.toBe(0);
    }
    for (const status of ["unavailable", "namesake"] as const) {
      fixture.state.now = status;
      expect((await runOrganizationRoute(args, host)).code).not.toBe(0);
    }
    fixture.state.now = "before";
    await rename(other, join(dirname(root), "old"));
    expect((await runOrganizationRoute(args, host)).code).not.toBe(0);
    await fixture.run(machine);
    expect((await runOrganizationRoute(args, host)).code).not.toBe(0);
    await rename(join(dirname(root), "old"), other);
    await fixture.run(machine);
    expect(await runOrganizationRoute(args, host)).toEqual(success);
    await rename(join(root, "AGENTS.md"), join(root, "saved"));
    expect((await runOrganizationRoute(args, host)).code).not.toBe(0);
    await symlink(join(other, "AGENTS.md"), join(root, "AGENTS.md"));
    await observe(async () => {
      expect((await runOrganizationRoute(args, host)).code).toBe(1);
    }, false);
    await rm(join(root, "AGENTS.md"));
    await rename(join(root, "saved"), join(root, "AGENTS.md"));
    await fixture.run(machine);
    expect(await runOrganizationRoute(args, host)).toEqual(success);
    await rename(root, `${root}-moved`);
    await rename(other, root);
    await observe(async () => {
      expect((await runOrganizationRoute(args, host)).code).toBe(1);
    }, false);
  },
  30000,
);
