import { afterEach, expect, test } from "bun:test";
import { lstat, readFile, realpath, rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import { processContentGit } from "../src/content/git";
import type { ContentGitHub } from "../src/content/github";
import { applicationEnvironment } from "../src/modules/application-environment";
import {
  moduleDataMounts,
  provideDataMounts,
  stagingDataRepository,
  stagingPageVersion,
} from "../src/modules/data-mounts";
import { RequiredSlotRefused } from "../src/modules/sibling-origins";
import {
  dataRepositoryVariable,
  environmentBranch,
  pointConfiguration,
  prepareStagingData,
  readStagingRecord,
  resetStagingData,
  type StagingDataHost,
  type StagingDataStatus,
  stagingDataStatus,
  stagingGit,
} from "../src/modules/staging-data";
import { runTool } from "../src/tools/status";
import { type Slot, writeOrganization } from "./fixtures/catalog-folder";
import {
  createWorld,
  remoteRepository,
  stubGitHub,
  type World,
} from "./fixtures/content-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// STAGING over the Environment's own branch of a module's data, switched on
// by one explicit step (`lazurio module staging-data prepare`) for one
// module in one Environment. The consumer is an `orders` module of
// `example-org` whose data live in `example-org/orders-data` on `v3`, as a
// repository-db v3 data repository with its `repository-db.yaml`. Real git
// over local bare repositories, no GitHub, synthetic names only.
const posixTest = test.skipIf(!["darwin", "linux"].includes(process.platform));

let world: World | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

const configuration = `schema_version: repository-db.config.v1
app: orders
data_repo:
  remote: git@github.com:example-org/orders-data.git
  branch: v3
schema:
  name: orders-data
  version: 1.0.0
layout:
  data: data
`;

const dataSlot: Slot = {
  path: "workspace/orders/db",
  slug: "orders-data",
  source_of_truth: "repository-db:v3",
  status: "active",
  materialization: "repository_db_mount",
  git: { url: "git@github.com:example-org/orders-data.git", branch: "v3" },
};

const childEnv = () => ({ PATH: Bun.env.PATH ?? "/usr/bin:/bin" });

async function git(directory: string, ...args: string[]) {
  const result = await runChild(
    [
      "git",
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-C",
      directory,
      ...args,
    ],
    { env: { ...childEnv(), HOME: directory } },
  );
  if (result.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** The Folder with `example-org/orders`, its declared data mount checked
 * out at `workspace/orders/db` on `v3` from the bare production repository
 * (its `origin` the GitHub address, as a clone leaves it). */
async function setup() {
  world = await createWorld();
  const folder = join(await realpath(world.root), "Lazurio");
  await mkdir(join(folder, "organizations"), { recursive: true });
  const organization = await writeOrganization(folder, "example-org", {
    slug: "example-org",
    state: "current",
    modules: [{ id: "orders" }],
    slots: [dataSlot],
  });
  const production = await remoteRepository(
    world,
    "example-org/orders-data",
    async (directory) => {
      await writeFile(join(directory, "repository-db.yaml"), configuration);
      await mkdir(join(directory, "data"));
      await writeFile(join(directory, "data", "orders.json"), "[]\n");
    },
    "v3",
  );
  const module = join(organization, "workspace", "orders");
  const db = join(module, "db");
  await git(world.root, "clone", "--quiet", "--branch", "v3", production, db);
  await git(
    db,
    "remote",
    "set-url",
    "origin",
    "git@github.com:example-org/orders-data.git",
  );
  const staging: StagingDataHost = {
    directory: join(world.home, "state", "lazurio", "staging-data"),
    git: stagingGit(async () => "/usr/bin/git"),
  };
  const [mount] = await moduleDataMounts(organization, module);
  if (mount === null || mount === undefined) throw new Error("no mount");
  return {
    world,
    folder,
    organization,
    module,
    db,
    production,
    staging,
    mount,
  };
}

type Context = Awaited<ReturnType<typeof setup>>;

const target = (context: Context) => ({
  folder: context.folder,
  organizationDirectory: context.organization,
  mount: context.mount,
  host: context.staging,
});

const prepare = (context: Context, branch = "env/example-workspace") =>
  prepareStagingData({
    ...target(context),
    branch,
    now: () => new Date("2026-12-06T10:00:00.000Z"),
  });

function provide(context: Context, github: ContentGitHub) {
  return provideDataMounts({
    folder: context.folder,
    organizationDirectory: context.organization,
    moduleDirectory: context.module,
    host: {
      github,
      git: processContentGit({
        path: Bun.env.PATH,
        home: context.world.home,
        platform: process.platform,
        run: runTool,
        env: context.world.gitEnv,
      }),
      lockDirectory: context.world.lockDirectory,
      staging: context.staging,
    },
    anonymous: async () => false,
  });
}

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) =>
      error instanceof RequiredSlotRefused
        ? { reason: error.reason, slot: error.slot, detail: error.detail }
        : Promise.reject(error),
  );

const copyOf = (context: Context) =>
  join(context.staging.directory, "example-org", "orders.git");

/** What a check must never change: `db/`'s origin, branch, HEAD and files. */
async function snapshot(db: string) {
  return {
    origin: await git(db, "remote", "get-url", "origin"),
    branch: await git(db, "rev-parse", "--abbrev-ref", "HEAD"),
    head: await git(db, "rev-parse", "HEAD"),
    status: await git(db, "status", "--porcelain"),
  };
}

posixTest(
  "prepare: a clean db/ gets its own branch in a local copy, a start tag and a record, and is switched to them; production stays as it was",
  async () => {
    const context = await setup();
    const productionTip = await git(context.production, "rev-parse", "v3");
    const prepared = (await prepare(context)) as StagingDataStatus;
    const copy = copyOf(context);
    expect(prepared).toMatchObject({
      kind: "staging-data",
      outcome: "prepared",
      enabled: true,
      slot: "workspace/orders/db",
      branch: "env/example-workspace",
      copy,
      production: {
        repository: "example-org/orders-data",
        branch: "v3",
        remote: "git@github.com:example-org/orders-data.git",
        commit: productionTip,
      },
      preparedAt: "2026-12-06T10:00:00.000Z",
      uncommitted: 0,
      unpublished: 0,
      verification: { verified: true },
    });
    // db/ now works on the Environment's branch of the copy.
    expect(await git(context.db, "remote", "get-url", "origin")).toBe(copy);
    expect(await git(context.db, "symbolic-ref", "--short", "HEAD")).toBe(
      "env/example-workspace",
    );
    expect(
      Bun.YAML.parse(
        await readFile(join(context.db, "repository-db.yaml"), "utf8"),
      ),
    ).toMatchObject({
      app: "orders",
      data_repo: { remote: copy, branch: "env/example-workspace" },
      schema: { name: "orders-data", version: "1.0.0" },
    });
    // One commit on top of production, tagged as the start state.
    expect(await git(copy, "rev-parse", "env/example-workspace^")).toBe(
      productionTip,
    );
    expect(
      await git(copy, "rev-parse", "start/env-example-workspace^{commit}"),
    ).toBe(prepared.startCommit as string);
    // The production branch stays, here and in the production repository.
    expect(await git(context.db, "rev-parse", "v3")).toBe(productionTip);
    expect(await git(context.production, "rev-parse", "v3")).toBe(
      productionTip,
    );
    expect(await git(context.production, "branch", "--list", "env/*")).toBe("");
    expect(
      await readStagingRecord({
        directory: context.staging.directory,
        folder: context.folder,
        organization: "example-org",
        module: "orders",
      }),
    ).toMatchObject({ copy, branch: "env/example-workspace" });
    // A second prepare changes nothing.
    expect(await prepare(context)).toMatchObject({
      kind: "blocked",
      reason: "staging-data-already-prepared",
    });
  },
  60_000,
);

posixTest(
  "prepare refuses uncommitted changes and unpublished commits with their counts, and changes nothing",
  async () => {
    const context = await setup();
    await writeFile(join(context.db, "data", "draft.json"), "{}");
    await writeFile(join(context.db, "data", "orders.json"), "[1]\n");
    const before = await snapshot(context.db);
    expect(await prepare(context)).toEqual({
      kind: "blocked",
      reason: "staging-data-unsaved-work",
      slot: "workspace/orders/db",
      uncommitted: 2,
      unpublished: 0,
    });
    expect(await snapshot(context.db)).toEqual(before);
    expect(await exists(copyOf(context))).toBe(false);
    // A local commit not on production.
    await git(context.db, "add", "--all");
    await git(context.db, "commit", "--quiet", "-m", "local");
    expect(await prepare(context)).toMatchObject({
      reason: "staging-data-unsaved-work",
      uncommitted: 0,
      unpublished: 1,
    });
    expect(await exists(copyOf(context))).toBe(false);
    expect(await exists(context.staging.directory)).toBe(false);
  },
  60_000,
);

posixTest(
  "prepare refuses a db/ whose origin is not the declared repository",
  async () => {
    const context = await setup();
    await git(
      context.db,
      "remote",
      "set-url",
      "origin",
      "git@github.com:example-org/other-data.git",
    );
    expect(await prepare(context)).toMatchObject({
      reason: "staging-data-origin-mismatch",
    });
    expect(await exists(copyOf(context))).toBe(false);
  },
  60_000,
);

posixTest(
  "start: a prepared and verified db/ starts without the clone or GitHub, and only then names the data repository for the app",
  async () => {
    const context = await setup();
    await prepare(context);
    const { github, calls } = stubGitHub(context.world);
    const before = await snapshot(context.db);
    expect(await refusal(provide(context, github))).toBeNull();
    expect(calls).toEqual([]);
    expect(await snapshot(context.db)).toEqual(before);
    const repository = await stagingDataRepository({
      folder: context.folder,
      organizationDirectory: context.organization,
      moduleDirectory: context.module,
      staging: context.staging,
    });
    expect(repository).toEqual({
      remote: copyOf(context),
      branch: "env/example-workspace",
    });
    // The same module of a Personalspace is never prepared.
    expect(
      await stagingDataRepository({
        folder: context.folder,
        organizationDirectory: context.organization,
        moduleDirectory: context.module,
        staging: context.staging,
        personalspace: true,
      }),
    ).toBeNull();
  },
  60_000,
);

posixTest(
  "start: each of the four checks that fails refuses with staging-data-unverified and its check, and changes nothing",
  async () => {
    const context = await setup();
    await prepare(context);
    const { github, calls } = stubGitHub(context.world);
    const copy = copyOf(context);
    const unverified = (check: string) => ({
      reason: "staging-data-unverified" as const,
      slot: "workspace/orders/db",
      detail: check,
    });
    const expectRefused = async (check: string) => {
      const before = await snapshot(context.db);
      expect(await refusal(provide(context, github))).toEqual(
        unverified(check),
      );
      expect(
        await refusal(
          stagingDataRepository({
            folder: context.folder,
            organizationDirectory: context.organization,
            moduleDirectory: context.module,
            staging: context.staging,
          }),
        ),
      ).toEqual(unverified(check));
      expect(await snapshot(context.db)).toEqual(before);
    };
    // 1. origin: back at production.
    await git(
      context.db,
      "remote",
      "set-url",
      "origin",
      "git@github.com:example-org/orders-data.git",
    );
    await expectRefused("origin");
    await git(context.db, "remote", "set-url", "origin", copy);
    // 2. branch: the production branch checked out.
    await git(context.db, "checkout", "--quiet", "v3");
    await expectRefused("branch");
    await git(context.db, "checkout", "--quiet", "env/example-workspace");
    // 3. configuration: HEAD's repository-db.yaml names production again.
    await writeFile(join(context.db, "repository-db.yaml"), configuration);
    await git(context.db, "commit", "--quiet", "-am", "back to production");
    await expectRefused("configuration");
    await git(context.db, "reset", "--quiet", "--hard", "HEAD^");
    // 4. the checkout's path: db/ is now a link to another place.
    const moved = join(context.module, "db-moved");
    await rename(context.db, moved);
    await symlink(moved, context.db);
    await expectRefused("checkout-path");
    // Nothing of this ever asked GitHub or cloned anything.
    expect(calls).toEqual([]);
  },
  60_000,
);

posixTest(
  "without a record nothing changes: a present checkout starts as before and the app is told no data repository",
  async () => {
    const context = await setup();
    const { github, calls } = stubGitHub(context.world);
    const before = await snapshot(context.db);
    expect(await refusal(provide(context, github))).toBeNull();
    expect(calls).toEqual([]);
    expect(await snapshot(context.db)).toEqual(before);
    expect(
      await stagingDataRepository({
        folder: context.folder,
        organizationDirectory: context.organization,
        moduleDirectory: context.module,
        staging: context.staging,
      }),
    ).toBeNull();
    expect(await stagingDataStatus(target(context))).toEqual({
      kind: "staging-data",
      outcome: "status",
      enabled: false,
      slot: "workspace/orders/db",
    });
    // A db/ switched by hand to a local copy without a record is not
    // trusted: it is no checkout of the declared repository, as before.
    await git(context.db, "remote", "set-url", "origin", context.production);
    expect(await refusal(provide(context, github))).toMatchObject({
      reason: "data-mount-occupied",
    });
  },
  60_000,
);

// The label STAGING over the app's page (0249's addendum of 2026-12-06):
// only over a verified copy, by the same check as every start. Failure
// means: a page that writes to the real data, or whose start would be
// refused, claims STAGING.
posixTest(
  "the app's page names STAGING only over a prepared and verified db/: none without a record, none on a failed check",
  async () => {
    const context = await setup();
    const version = (personalspace = false) =>
      stagingPageVersion({
        folder: context.folder,
        organizationDirectory: context.organization,
        moduleDirectory: context.module,
        staging: context.staging,
        personalspace,
      });
    // Nobody prepared it: the page is the app itself.
    expect(await version()).toBeNull();
    await prepare(context);
    expect(await version()).toBe("staging");
    // A Personalspace's module is never prepared.
    expect(await version(true)).toBeNull();
    // A failed check (the production branch checked out): the start is
    // refused, and the page does not claim STAGING either.
    const before = await snapshot(context.db);
    await git(context.db, "checkout", "--quiet", "v3");
    expect(await version()).toBeNull();
    await git(context.db, "checkout", "--quiet", "env/example-workspace");
    expect(await snapshot(context.db)).toEqual(before);
    expect(await version()).toBe("staging");
    // A record that cannot be read: no STAGING.
    await writeFile(
      join(context.staging.directory, "example-org", "orders.json"),
      "{",
    );
    expect(await version()).toBeNull();
  },
  60_000,
);

posixTest(
  "reset: refused while an app runs or with drafts, then with --discard-drafts back to the start tag",
  async () => {
    const context = await setup();
    const prepared = (await prepare(context)) as StagingDataStatus;
    const copy = copyOf(context);
    // A published trial write and a draft on top of it.
    await writeFile(join(context.db, "data", "orders.json"), "[1]\n");
    await git(context.db, "commit", "--quiet", "-am", "trial");
    await git(context.db, "push", "--quiet", "origin", "env/example-workspace");
    await writeFile(join(context.db, "data", "draft.json"), "{}");
    const reset = (
      discardDrafts: boolean,
      running: "stopped" | "running" | "unknown" = "stopped",
    ) =>
      resetStagingData({
        ...target(context),
        discardDrafts,
        running: async () =>
          running === "stopped"
            ? { kind: "stopped" }
            : { kind: running, apps: ["app/package.json"] },
      });
    expect(await reset(true, "running")).toMatchObject({
      reason: "staging-data-running",
      apps: ["app/package.json"],
    });
    expect(await reset(true, "unknown")).toMatchObject({
      reason: "staging-data-running-unknown",
    });
    expect(await reset(false)).toMatchObject({
      reason: "staging-data-unsaved-work",
      uncommitted: 1,
      unpublished: 0,
    });
    expect(await exists(join(context.db, "data", "draft.json"))).toBe(true);
    // An unpublished commit refuses it as well.
    await git(context.db, "add", "--all");
    await git(context.db, "commit", "--quiet", "-m", "draft");
    expect(await reset(false)).toMatchObject({
      reason: "staging-data-unsaved-work",
      uncommitted: 0,
      unpublished: 1,
    });
    expect(await reset(true)).toMatchObject({
      kind: "staging-data",
      outcome: "reset",
      uncommitted: 0,
      unpublished: 0,
      verification: { verified: true },
    });
    expect(await git(context.db, "rev-parse", "HEAD")).toBe(
      prepared.startCommit as string,
    );
    expect(await git(copy, "rev-parse", "env/example-workspace")).toBe(
      prepared.startCommit as string,
    );
    expect(await exists(join(context.db, "data", "draft.json"))).toBe(false);
    expect(
      await readFile(join(context.db, "data", "orders.json"), "utf8"),
    ).toBe("[]\n");
  },
  60_000,
);

posixTest(
  "reset of a module never prepared, or whose db/ fails the check, changes nothing",
  async () => {
    const context = await setup();
    const running = async () => ({ kind: "stopped" as const });
    expect(
      await resetStagingData({
        ...target(context),
        discardDrafts: true,
        running,
      }),
    ).toMatchObject({ reason: "staging-data-not-prepared" });
    await prepare(context);
    await git(context.db, "checkout", "--quiet", "v3");
    const before = await snapshot(context.db);
    expect(
      await resetStagingData({
        ...target(context),
        discardDrafts: true,
        running,
      }),
    ).toMatchObject({ reason: "staging-data-unverified", check: "branch" });
    expect(await snapshot(context.db)).toEqual(before);
  },
  60_000,
);

test("the Environment's branch is a safe branch name from its name, env/local without one", () => {
  expect(environmentBranch("station-01")).toBe("env/station-01");
  expect(environmentBranch("Example-Workspace")).toBe("env/example-workspace");
  expect(environmentBranch(null)).toBe("env/local");
  expect(environmentBranch("../main")).toBeNull();
  expect(environmentBranch("a b")).toBeNull();
  expect(environmentBranch("")).toBeNull();
});

test("repository-db.yaml is pointed at the copy with every other line kept, or not at all", () => {
  const target = { remote: "/state/orders.git", branch: "env/example" };
  const pointed = pointConfiguration(configuration, target) as string;
  expect(Bun.YAML.parse(pointed)).toEqual({
    ...(Bun.YAML.parse(configuration) as object),
    data_repo: target,
  });
  expect(pointed.split("\n").length).toBe(configuration.split("\n").length);
  // No data_repo block, or one without both keys: refused.
  expect(pointConfiguration("app: orders\n", target)).toBeNull();
  expect(
    pointConfiguration("data_repo:\n  remote: x\napp: orders\n", target),
  ).toBeNull();
  // A flow mapping is not rewritten.
  expect(
    pointConfiguration("data_repo: { remote: x, branch: v3 }\n", target),
  ).toBeNull();
});

test("the app is told its data repository only from a verified start, never from what its base carries", () => {
  const plan = {
    runtime: { id: "orders", schema_version: "lazurio.runtime.v1" },
    listeners: [
      {
        id: "web",
        role: "entrypoint",
        host: "127.0.0.1",
        port: 4310,
        protocol: "http",
        health: { kind: "tcp" },
      },
    ],
  } as unknown as Parameters<typeof applicationEnvironment>[0]["plan"];
  const base = {
    HOME: "/home/someone",
    PATH: "/usr/bin",
    [dataRepositoryVariable]: '{"remote":"/elsewhere.git","branch":"v3"}',
  };
  expect(
    applicationEnvironment({ base, plan, cwd: "/tmp/app" })[
      dataRepositoryVariable
    ],
  ).toBeUndefined();
  expect(
    applicationEnvironment({
      base,
      plan,
      cwd: "/tmp/app",
      dataRepository: null,
    })[dataRepositoryVariable],
  ).toBeUndefined();
  const environment = applicationEnvironment({
    base,
    plan,
    cwd: "/tmp/app",
    dataRepository: {
      remote: "/state/example-org/orders.git",
      branch: "env/example-workspace",
    },
  });
  expect(JSON.parse(environment[dataRepositoryVariable] as string)).toEqual({
    remote: "/state/example-org/orders.git",
    branch: "env/example-workspace",
  });
});
