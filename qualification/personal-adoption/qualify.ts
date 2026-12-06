// The trial adoption of a Marketplace template into a personal space (root
// decision 0261, F36's addendum of 2026-12-05): before an offer is listed in
// `personalAdoptionSince` (src/launchpad/marketplace.ts), one of its releases
// is adopted here exactly as its own docs/adoption.md says for the personal
// space, through the product's own code: `lazurio module create
// personalspace/<slug> --data` (dry run, then the confirmed plan), the merge
// of the release's commit, its data repository, the start of its App by this
// account's own service manager, a draft written through its HTTP API, and
// the restoration of its data at a start from a clean checkout (#1442).
//
// Nothing here is a person's: the Folder, the Personalspace and every GitHub
// repository live in a temporary directory, GitHub is the test suite's stand-in
// (`stubGitHub`) over local bare repositories that git reaches through its own
// `insteadOf`, and the holder is the fixture account `privateowner`. The
// release comes from a local checkout of the template at the commit to
// qualify. Everything is removed at the end, the unit stopped.
//
//   bun qualification/personal-adoption/qualify.ts <template checkout> [evidence.json]
//
// The template is named by its own `lazurio.module.json` `id`; what differs
// between templates (the personal slug its guide names, how its data
// repository starts, one write through its API) is its profile below.
//
// Linux with a user service manager only. It needs the network for `bun
// install` of the template's App, never GitHub.

import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { processContentGit } from "../../src/content/git";
import { personalspaceHolder } from "../../src/content/status";
import { runModuleCommand } from "../../src/modules/module-cli";
import {
  processDataInit,
  processModuleInstall,
  runModuleCreateCommand,
} from "../../src/modules/module-create-cli";
import { processModuleHost } from "../../src/modules/module-operations";
import type { PersonalspaceHolderRead } from "../../src/organizations/personalspace";
import { runTool } from "../../src/tools/status";
import {
  contentHost,
  createWorld,
  presetFolder,
  stubGitHub,
} from "../../tests/fixtures/content-world";
import { compilePlatform } from "../../tests/fixtures/module-host";
import {
  addTaskWorktree,
  writePersonalspaceCheckout,
} from "../../tests/fixtures/personalspace-template";

const [templateArg, evidenceArg] = process.argv.slice(2);
if (templateArg === undefined) {
  console.error("usage: qualify.ts <template checkout> [evidence.json]");
  process.exit(2);
}
const template = resolve(templateArg);

/** What differs between templates, each as its docs/adoption.md says for
 * the personal space. */
type Profile = Readonly<{
  /** The slug of a new personal adoption. */
  slug: string;
  /** Fills the data checkout `db` from the release's templates. */
  data: (db: string) => Promise<void>;
  /** One read and one write a person makes in the App, as its HTTP API
   * takes them; the write's path is the read's collection. */
  write: Readonly<{ path: string; body: unknown }>;
}>;
const profiles: Readonly<Record<string, Profile>> = {
  "mission-control": {
    // `mission-control` is reserved for an Organization's root (#1436).
    slug: "planning",
    data: async (db) => {
      await cp(join(template, "templates", "data-repo"), db, {
        recursive: true,
        force: true,
      });
    },
    write: {
      path: "/api/plans",
      body: {
        title: "Qualification plan",
        owner: "alexmorgan",
        priority: "medium",
        context: "A trial adoption into a personal space.",
        current_problem: "Nothing proves the personal adoption yet.",
        target_state: "The App writes a draft into its own data.",
        acceptance_criteria: ["The draft is in the data checkout."],
        validation: ["git status of db/ shows it."],
      },
    },
  },
  deals: {
    slug: "deals",
    data: async (db) => {
      await cp(join(template, "templates", "data-repo"), db, {
        recursive: true,
        force: true,
      });
      // The `sample` start in English: the seed becomes `data/`.
      await cp(join(template, "app", "v3", "seed", "en", "sample"), join(db, "data"), {
        recursive: true,
        force: true,
      });
    },
    write: {
      path: "/api/companies",
      body: { record: { name: "Qualification Company" } },
    },
  },
};
const templateId = String(
  JSON.parse(await readFile(join(template, "lazurio.module.json"), "utf8")).id,
);
const profile = profiles[templateId];
if (profile === undefined) {
  console.error(`no profile for the template ${templateId}`);
  process.exit(2);
}
const { slug } = profile;
const login = "privateowner";
const owner = `${login}_GEN3`;
const loginId = 4242;
const steps: { step: string; ok: boolean; detail?: string }[] = [];
const record = (step: string, ok: boolean, detail?: string) => {
  steps.push(detail === undefined ? { step, ok } : { step, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${step}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`${step} failed`);
};

async function run(argv: string[], cwd: string, env: Record<string, string>) {
  const child = Bun.spawn(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

const world = await createWorld();
const folder = await presetFolder(world, "local");
const space = join(folder, "personalspace", owner);
const module = join(space, "workspace", slug);
const app = join(module, "app", "v3");
// Every git of this process and its children reaches GitHub's stand-in.
const gitEnv: Record<string, string> = {
  ...world.gitEnv,
  GIT_CONFIG_KEY_2: "user.name",
  GIT_CONFIG_VALUE_2: "Qualification",
  GIT_CONFIG_KEY_3: "user.email",
  GIT_CONFIG_VALUE_3: "qualification@example.invalid",
  GIT_CONFIG_COUNT: "4",
};
const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  ...gitEnv,
};
for (const [key, value] of Object.entries(gitEnv)) process.env[key] = value;
const commit = (
  await run(["git", "-C", template, "rev-parse", "HEAD"], template, env)
).stdout;
const evidence: Record<string, unknown> = {
  schema: "lazurio.personal-adoption-qualification.v1",
  template: (
    await run(
      ["git", "-C", template, "remote", "get-url", "origin"],
      template,
      env,
    )
  ).stdout.replace(/^.*[:/]([^/]+\/[^/]+?)(\.git)?$/, "$1"),
  commit,
  template_id: templateId,
  slug,
  started: new Date().toISOString(),
  steps,
};
let started = false;
// Stops the App with the same host and holder it was started with.
let stop: () => Promise<unknown> = async () => undefined;
const cliContext = {
  identity: { version: "0.0.0", commit: "0".repeat(40), target: "qualify" },
  platform: process.platform,
  env,
  executable: join(world.root, "platform"),
  hostedFolder: async () => undefined,
};

try {
  // The personal space, as an install leaves it, with a task worktree.
  await writePersonalspaceCheckout(space, `${login}/${owner}`);
  const worktree = join(folder, "personalspace", ".worktrees", "adopt");
  await addTaskWorktree(space, worktree, `agent/adopt-${slug}`);
  const { github } = stubGitHub(world, {
    viewer: { kind: "signed-in", viewer: { login, databaseId: loginId } },
    repositories: {
      [`${login}/${owner}`]: {
        owner: { login, databaseId: loginId, kind: "User" },
      },
    },
  });
  const holder: PersonalspaceHolderRead = (where) =>
    personalspaceHolder(where, contentHost(world, github));
  const git = processContentGit({
    path: env.PATH,
    home: world.home,
    platform: process.platform,
    run: runTool,
    env: gitEnv,
  });
  const createHost = {
    holder,
    github,
    git,
    lockDirectory: world.lockDirectory,
    install: processModuleInstall(cliContext),
    initData: processDataInit(cliContext),
  };

  // 1. The module as the guide creates it: dry run, then the confirmed plan.
  const said: string[] = [];
  const args = [
    "module",
    "create",
    `personalspace/${slug}`,
    "--stack",
    "vite-react",
    "--data",
    "--folder",
    folder,
    "--json",
  ];
  const dry = await runModuleCreateCommand(
    [...args, "--dry-run"],
    { ...cliContext, cwd: worktree },
    (line) => void said.push(line),
    () => createHost,
  );
  // The report is the last JSON line; the steps stream before it.
  const parsed = (lines: string[]) => {
    const last = lines.join("\n").trim().split("\n").at(-1) ?? "";
    try {
      return JSON.parse(last) as Record<string, unknown>;
    } catch {
      throw new Error(`not JSON: ${last.slice(0, 600)}`);
    }
  };
  const plan = parsed(said) as { plan?: string };
  record("create: dry run", dry === 0 && typeof plan.plan === "string");
  said.length = 0;
  const created = await runModuleCreateCommand(
    [...args, "--confirm", plan.plan as string],
    { ...cliContext, cwd: worktree },
    (line) => void said.push(line),
    () => createHost,
  );
  const report = parsed(said) as { status?: string };
  record(
    "create: personalspace module with data",
    created === 0 && report.status === "completed",
    report.status,
  );

  // The person merges the Personalspace's pull request: its slots (the
  // module and its data mount) reach the Personalspace's main.
  // As the command's steps say: commit modules.manifest.json in the task
  // worktree; the merge stands in for the person's.
  await run(["git", "add", "modules.manifest.json"], worktree, env);
  await run(
    ["git", "commit", "-q", "-m", `Declare personalspace/${slug}`],
    worktree,
    env,
  );
  const slotsMerged = await run(
    ["git", "merge", "-q", "--ff-only", `agent/adopt-${slug}`],
    space,
    env,
  );
  const manifest = await readFile(join(space, "modules.manifest.json"), "utf8");
  record(
    "create: the Personalspace's slots merged",
    slotsMerged.code === 0 && manifest.includes(`workspace/${slug}/db`),
    slotsMerged.stderr.slice(0, 300) || undefined,
  );

  // 2. The release merged as docs/adoption.md says: the template's tree
  // wins except the identity the scaffold wrote; the scaffold's App goes.
  const identity = async () => {
    const manifest = JSON.parse(
      await readFile(join(module, "lazurio.module.json"), "utf8"),
    );
    return manifest as Record<string, unknown>;
  };
  const scaffold = await identity();
  // The scaffold's own App (`app/v3` with `--data`), whose identity stays.
  const scaffoldAppPath = String(scaffold.default_app);
  const scaffoldApp = JSON.parse(
    await readFile(join(module, scaffoldAppPath), "utf8"),
  ) as { lazurio: { runtime: Record<string, unknown> } };
  const inModule = (...argv: string[]) => run(["git", ...argv], module, env);
  await inModule("checkout", "-b", `adopt-${commit.slice(0, 8)}`);
  await inModule("fetch", template, commit);
  await inModule(
    "merge",
    "--allow-unrelated-histories",
    "--no-ff",
    "--no-commit",
    commit,
  );
  await inModule("checkout", "--theirs", ".");
  // Every file only the scaffold had goes: its starter App (in `app/v3`
  // with `--data`) and anything else the release does not have.
  const listed = async (rev: string) =>
    new Set(
      (await inModule("ls-tree", "-r", "--name-only", rev)).stdout
        .split("\n")
        .filter((path) => path !== ""),
    );
  const released = await listed(commit);
  const onlyScaffold = [...(await listed("HEAD"))].filter(
    (path) => !released.has(path),
  );
  for (const path of onlyScaffold)
    await inModule("rm", "-q", "--ignore-unmatch", "--", path);
  evidence.scaffold_only_removed = onlyScaffold;
  const merged = await identity();
  await writeFile(
    join(module, "lazurio.module.json"),
    `${JSON.stringify(
      {
        ...merged,
        id: scaffold.id,
        company: scaffold.company,
        port_leases: scaffold.port_leases,
        apps: ["app/v3/package.json"],
        default_app: "app/v3/package.json",
      },
      null,
      2,
    )}\n`,
  );
  const appPackage = JSON.parse(
    await readFile(join(app, "package.json"), "utf8"),
  ) as { lazurio: { runtime: Record<string, unknown> } };
  appPackage.lazurio.runtime = {
    ...appPackage.lazurio.runtime,
    id: `personalspace-${slug}-v3`,
    company: scaffoldApp.lazurio.runtime.company,
    module: scaffoldApp.lazurio.runtime.module,
  };
  await writeFile(
    join(app, "package.json"),
    `${JSON.stringify(appPackage, null, 2)}\n`,
  );
  const dataRemote = `git@github.com:${login}/${slug}-data.git`;
  await writeFile(
    join(app, "config", "data-repository.json"),
    `${JSON.stringify({ remote: dataRemote, branch: "v3" }, null, 2)}\n`,
  );
  await inModule("add", "-A");
  const mergedCommit = await inModule(
    "commit",
    "-q",
    "-m",
    `Adopt template release ${commit}`,
  );
  const ancestor = await inModule("merge-base", "--is-ancestor", commit, "HEAD");
  record(
    "merge: the release stays an ancestor",
    mergedCommit.code === 0 && ancestor.code === 0,
  );
  const bun = join(env.HOME as string, ".local", "bin", "bun");
  for (const script of [
    ["install", "--frozen-lockfile"],
    ["run", "check"],
    ["run", "build"],
  ]) {
    const result = await run([bun, ...script], app, env);
    record(
      `app: bun ${script.join(" ")}`,
      result.code === 0,
      result.code === 0 ? undefined : result.stderr.slice(-400),
    );
  }

  // 3. The data repository from the release's template, validated.
  const db = join(module, "db");
  const inDb = (...argv: string[]) => run(["git", ...argv], db, env);
  const kept = await readFile(join(db, "repository-db.yaml"), "utf8");
  await profile.data(db);
  // `data_repo` (a block: remote and branch) stays as `lazurio module
  // create` wrote it; everything else of the file comes from the release.
  const block = (text: string) => {
    const lines = text.split("\n");
    const at = lines.findIndex((line) => line.startsWith("data_repo:"));
    if (at < 0) return null;
    let after = at + 1;
    while (after < lines.length && /^\s+\S/.test(lines[after] ?? ""))
      after += 1;
    return { lines, at, after };
  };
  const ours = block(kept);
  const theirs = block(await readFile(join(db, "repository-db.yaml"), "utf8"));
  if (ours === null || theirs === null)
    record("data: repository-db.yaml has data_repo", false);
  else
    await writeFile(
      join(db, "repository-db.yaml"),
      [
        ...theirs.lines.slice(0, theirs.at),
        ...ours.lines.slice(ours.at, ours.after),
        ...theirs.lines.slice(theirs.after),
      ].join("\n"),
    );
  const validated = await run([bun, "scripts/validate.ts"], db, env);
  record(
    "data: the release's validator passes",
    validated.code === 0,
    validated.code === 0 ? undefined : validated.stdout.slice(-400),
  );
  await inDb("add", "-A");
  await inDb("commit", "-q", "-m", "Mission data from the template");
  const pushed = await inDb("push", "-q", "origin", "HEAD:v3");
  record("data: pushed to the data repository", pushed.code === 0);

  // 4. Started by this account's own service manager, as `lazurio module
  // start personalspace/<slug>` does, with GitHub's stand-in.
  await compilePlatform(cliContext.executable);
  const host = {
    ...processModuleHost(env, process.platform, cliContext.executable),
    dataMounts: Object.freeze({
      github,
      git,
      lockDirectory: world.lockDirectory,
    }),
  };
  const module_ = async (...verb: string[]) => {
    const result = await runModuleCommand(
      ["module", ...verb, `personalspace/${slug}`, "--folder", folder, "--json"],
      cliContext,
      host,
      holder,
    );
    return result.result as Record<string, unknown>;
  };
  // Healthy within a minute: its health answers 200 once its data are open.
  const healthy = async (url: string) => {
    for (let tries = 0; tries < 60; tries += 1) {
      const answer = await fetch(new URL("/healthz", url)).catch(() => null);
      if (answer?.ok) return true;
      await Bun.sleep(1000);
    }
    return false;
  };
  stop = () => module_("stop");
  // Lazurio answers a start before the App's health does: the status names
  // its address once it is healthy, within a minute.
  const running = async () => {
    for (let tries = 0; tries < 60; tries += 1) {
      const status = await module_("status");
      const url = (status.runtime as { url?: string } | null)?.url;
      if (status.healthy === true && typeof url === "string") return url;
      await Bun.sleep(1000);
    }
    return null;
  };
  const start = await module_("start");
  started = start.outcome === "started";
  record("start: started by the user service manager", started, String(start.outcome));
  const url = await running();
  record("start: healthy, with its address", url !== null);
  const origin = new URL(url as string).origin;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(new URL(path, origin), {
      ...init,
      headers: {
        origin,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });

  // 5. A draft written through the App, into the data checkout.
  const before = await api(profile.write.path);
  record(`app: GET ${profile.write.path}`, before.ok, String(before.status));
  const draft = await api(profile.write.path, {
    method: "POST",
    body: JSON.stringify(profile.write.body),
  });
  const draftFiles = (await run(["git", "status", "--porcelain"], db, env)).stdout;
  record(
    `app: a draft written into db/ (POST ${profile.write.path})`,
    draft.ok && draftFiles !== "",
    `${draft.status} ${draft.ok ? "" : (await draft.text()).slice(0, 300)}`,
  );
  evidence.draft_files = draftFiles.split("\n").map((line) => line.slice(3));

  // 6. Restoration: a clean checkout without db/ gets its data at start.
  await module_("stop");
  started = false;
  await rm(db, { recursive: true, force: true });
  const again = await module_("start");
  started = again.outcome === "started";
  const restored = await Bun.file(join(db, "repository-db.yaml")).exists();
  const againUrl = await running();
  record(
    "restore: the data are cloned at start and the App runs healthy",
    started && restored && againUrl !== null,
    JSON.stringify({ outcome: again.outcome, reason: again.reason }),
  );
  await module_("stop");
  started = false;
  evidence.result = "qualified";
} catch (error) {
  evidence.result = "failed";
  evidence.error = String(error);
  process.exitCode = 1;
} finally {
  if (started) await stop().catch(() => undefined);
  evidence.finished = new Date().toISOString();
  if (evidenceArg !== undefined)
    await writeFile(evidenceArg, `${JSON.stringify(evidence, null, 2)}\n`);
  await world.close();
}
