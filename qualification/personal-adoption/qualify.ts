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
// It qualifies exactly one commit: the checkout's HEAD, which must be clean
// (no change, no untracked file). Every input is read from that commit's own
// tree (`git archive`), never from the working directory. The steps the guide
// states as commands are taken from the guide itself: the personal creation
// command (its stack and data) and the removal of the scaffold's files after
// the merge, run as written; a guide without them does not qualify.
//
// Linux with a user service manager only. It needs the network for `bun
// install` of the template's App, never GitHub.

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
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

async function run(argv: string[], cwd: string, env: Record<string, string>) {
  const child = Bun.spawn(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

// The one commit qualified: HEAD of a clean checkout.
const processEnv = process.env as Record<string, string>;
const commit = (
  await run(["git", "-C", template, "rev-parse", "HEAD"], template, processEnv)
).stdout;
const dirty = (
  await run(
    ["git", "-C", template, "status", "--porcelain", "--untracked-files=all"],
    template,
    processEnv,
  )
).stdout;
if (!/^[0-9a-f]{40}$/.test(commit) || dirty !== "") {
  console.error(
    `refused: ${template} must be a clean checkout of the commit to qualify${dirty === "" ? "" : `; changed or untracked:\n${dirty}`}`,
  );
  process.exit(2);
}
/** A file of the qualified commit's tree, as text. */
const committed = async (path: string) => {
  const shown = await run(
    ["git", "-C", template, "show", `${commit}:${path}`],
    template,
    processEnv,
  );
  if (shown.code !== 0) throw new Error(`${path} is not in ${commit}`);
  return shown.stdout;
};

/** What differs between templates, each as its docs/adoption.md says for
 * the personal space. */
type Profile = Readonly<{
  /** The slug of a new personal adoption. */
  slug: string;
  /** The App's own steps after the merge, in its directory (each `bun …`). */
  steps: readonly (readonly string[])[];
  /** What a person first reads in the App. */
  read: string;
  /** A template with data of its own (`--data`): fills the data checkout
   * `db` from the release's tree `release`, and one write a person makes in
   * the App, as its HTTP API takes it, into the collection `read` names. A
   * template without (a static App) has neither. */
  data?: Readonly<{
    fill: (db: string, release: string) => Promise<void>;
    write: unknown;
  }>;
}>;
const appSteps = [
  ["install", "--frozen-lockfile"],
  ["run", "check"],
  ["run", "build"],
] as const;
const profiles: Readonly<Record<string, Profile>> = {
  "mission-control": {
    // `mission-control` is reserved for an Organization's root (#1436).
    slug: "planning",
    steps: appSteps,
    read: "/api/plans",
    data: {
      fill: async (db, release) => {
        await cp(join(release, "templates", "data-repo"), db, {
          recursive: true,
          force: true,
        });
      },
      write: {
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
    steps: appSteps,
    read: "/api/companies",
    data: {
      fill: async (db, release) => {
        await cp(join(release, "templates", "data-repo"), db, {
          recursive: true,
          force: true,
        });
        // The `sample` start in English: the seed becomes `data/`.
        await cp(join(release, "app", "v3", "seed", "en", "sample"), join(db, "data"), {
          recursive: true,
          force: true,
        });
      },
      write: { record: { name: "Qualification Company" } },
    },
  },
  "design-system": {
    // `design-system` is reserved for an Organization's root (#1436).
    slug: "brand",
    // The guide's own verification: the tokens before the check.
    steps: [
      ["install", "--frozen-lockfile"],
      ["run", "tokens"],
      ["run", "check"],
      ["run", "build"],
    ],
    read: "/",
  },
};
const templateId = String(JSON.parse(await committed("lazurio.module.json")).id);
const profile = profiles[templateId];
if (profile === undefined) {
  console.error(`no profile for the template ${templateId}`);
  process.exit(2);
}
const { slug } = profile;
/** The release's App, as its own `lazurio.module.json` names it. */
const appPackagePath = String(
  JSON.parse(await committed("lazurio.module.json")).default_app,
);
const appGeneration = appPackagePath.split("/")[1] ?? "v1";
const login = "privateowner";
const owner = `${login}_GEN3`;
const loginId = 4242;
const steps: { step: string; ok: boolean; detail?: string }[] = [];
const record = (step: string, ok: boolean, detail?: string) => {
  steps.push(detail === undefined ? { step, ok } : { step, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${step}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`${step} failed`);
};

/** The guide's shell blocks (```bash … ```), as written. */
const guide = await committed("docs/adoption.md");
const shellBlocks = [...guide.matchAll(/```(?:bash|sh)\n([\s\S]*?)```/g)].map(
  (match) => match[1] as string,
);
/** The personal creation command the guide gives: its stack and `--data`. */
const creation = shellBlocks
  .flatMap((block) => block.split("\n"))
  .map((line) =>
    /^lazurio module create personalspace\/(\S+) --stack (\S+)((?: --data)?) --dry-run(?: --json)?$/.exec(
      line.trim(),
    ),
  )
  .find((match) => match !== null);
/** The guide's removal of the scaffold's files after the merge: the block
 * that removes (`git rm`) what the release `<commit>` does not have. */
const removal = shellBlocks.find(
  (block) => block.includes("<commit>") && /git rm\b/.test(block),
);

const world = await createWorld();
const folder = await presetFolder(world, "local");
const space = join(folder, "personalspace", owner);
const module = join(space, "workspace", slug);
const app = join(module, dirname(appPackagePath));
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
const release = join(world.root, "release");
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
// Whether a start was ever attempted and no stop confirmed since: a start
// that did not answer `started` may still have left a unit running.
let started = false;
// Test seam of this trial only, never set by a person: provokes one failure
// path to show how the trial reports it.
//   stop-incomplete         the first stop answers as Lazurio does when the
//                           unit's control group did not empty;
//   stop-never              every stop does, cleanup included: the unit is
//                           left running and the world kept for a person;
//   start-cleanup-required  the first start answers as Lazurio does when its
//                           withdrawal could not stop a running unit.
const fault = process.env.QUALIFY_FAULT ?? "";
// Stops the App with the same host and holder it was started with, and says
// whether its status confirms it stopped.
let stop: () => Promise<boolean> = async () => true;
/** Every unit a start or status named: each must be confirmed inactive. */
const units = new Set<string>();
/** Each stop attempt, its answer or its exception, in order. */
const stops: unknown[] = [];
const cliContext = {
  identity: { version: "0.0.0", commit: "0".repeat(40), target: "qualify" },
  platform: process.platform,
  env,
  executable: join(world.root, "platform"),
  hostedFolder: async () => undefined,
};

try {
  // The release's own tree, from the commit, never the working directory.
  await mkdir(release);
  const archived = await run(
    ["bash", "-c", `git -C "$1" archive "$2" | tar -x -C "$3"`, "-", template, commit, release],
    world.root,
    env,
  );
  record("release: the commit's tree", archived.code === 0, archived.stderr || undefined);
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

  // 0. The guide states the personal creation and the scaffold's removal.
  record(
    "guide: names `lazurio module create personalspace/<slug> --stack … --dry-run`",
    creation !== undefined,
  );
  record(
    "guide: removes, as a command, every file the release <commit> lacks",
    removal !== undefined,
  );
  const [, guideSlug, stack, data] = creation as RegExpExecArray;
  evidence.guide = { slug: guideSlug, stack, data: data !== "", removal };
  record(
    `guide: its personal command names this module (${slug}, or <slug>)${profile.data ? " with --data" : " without data"}`,
    (guideSlug === slug || guideSlug === "<slug>") &&
      (data !== "") === (profile.data !== undefined),
    `${guideSlug}${data}`,
  );

  // 1. The module as the guide creates it: dry run, then the confirmed plan.
  const said: string[] = [];
  const args = [
    "module",
    "create",
    `personalspace/${slug}`,
    "--stack",
    stack as string,
    ...(data === "" ? [] : ["--data"]),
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
    `create: personalspace module${profile.data ? " with data" : ""}`,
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
    slotsMerged.code === 0 &&
      manifest.includes(`"workspace/${slug}"`) &&
      manifest.includes(`workspace/${slug}/db`) === (profile.data !== undefined),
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
  // The scaffold's own files, as its commit tracks them, before the merge.
  const scaffoldTree = await inModule("ls-tree", "-r", "--name-only", "HEAD");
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
  // The guide's own removal of the scaffold's files, run as written with the
  // release's commit for `<commit>`.
  // The guide's block is a third party's code: it runs in a sandbox with no
  // network, no IPC, no PID or user namespace of the host, a cleared
  // environment and only the system's read-only directories, so it reaches
  // no socket of the host (no service manager, no session bus, nothing in
  // /run or a home) and writes only in the module. A probe in the very same
  // sandbox proves that before the block runs.
  const sandboxed = (script: string) =>
    run(
      [
        "bwrap",
        "--unshare-all",
        "--die-with-parent",
        "--new-session",
        "--clearenv",
        "--setenv", "PATH", "/usr/bin",
        "--setenv", "HOME", "/tmp",
        "--setenv", "LANG", "C.UTF-8",
        "--ro-bind", "/usr", "/usr",
        "--symlink", "usr/bin", "/bin",
        "--symlink", "usr/lib", "/lib",
        "--symlink", "usr/lib64", "/lib64",
        "--symlink", "usr/sbin", "/sbin",
        "--ro-bind", "/etc", "/etc",
        "--proc", "/proc",
        "--dev", "/dev",
        "--tmpfs", "/tmp",
        "--bind", module, module,
        "--chdir", module,
        "bash", "-c", script,
      ],
      module,
      env,
    );
  const probe = await sandboxed(
    [
      `systemctl --user show-environment >/dev/null 2>&1 && echo bus || echo no-bus`,
      `(exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo net || echo no-net`,
      `test -e /run/user && echo run || echo no-run`,
      `touch ${JSON.stringify(join(template, "sandbox-probe"))} 2>/dev/null && echo outside || echo no-outside`,
      `touch .sandbox-probe && rm .sandbox-probe && echo module || echo no-module`,
    ].join("; "),
  );
  evidence.sandbox_probe = probe.stdout.split("\n");
  record(
    "sandbox: the guide's block reaches no service manager, no network, no /run, writes nothing outside the module and does write in it",
    probe.stdout === "no-bus\nno-net\nno-run\nno-outside\nmodule",
    probe.stdout.replaceAll("\n", " "),
  );
  const removed = await sandboxed(
    (removal as string).replaceAll("<commit>", commit),
  );
  record(
    "merge: the guide's removal of the scaffold's files runs",
    removed.code === 0,
    removed.code === 0 ? undefined : removed.stderr.slice(-300),
  );
  // What the module holds now, on disk as well as in the index: a file the
  // guide only unstaged is staged again here and counts.
  const staged = await inModule("add", "-A");
  const tree = await inModule("ls-tree", "-r", "--name-only", commit);
  const index = await inModule("ls-files");
  record(
    "merge: the release's and the module's files can be listed",
    staged.code === 0 && tree.code === 0 && index.code === 0,
  );
  const lines = (text: string) =>
    text.split("\n").filter((path) => path !== "");
  const released = new Set(lines(tree.stdout));
  const held = new Set(lines(index.stdout));
  const left = [...held].filter((path) => !released.has(path));
  const lost = [...released].filter((path) => !held.has(path));
  evidence.scaffold_only_left = left;
  evidence.release_files_lost = lost;
  record(
    "merge: after the guide's removal no file the release lacks is left",
    left.length === 0,
    left.length === 0 ? undefined : left.slice(0, 10).join(", "),
  );
  record(
    "merge: and no file of the release is gone",
    lost.length === 0,
    lost.length === 0 ? undefined : lost.slice(0, 10).join(", "),
  );
  // On disk too, whatever the release ignores: no file the scaffold tracked
  // and the release lacks may be left (one the guide only unstaged under an
  // ignored path included), and every file of the release must be there.
  // What an install made (`node_modules`) is no file of the scaffold.
  const onDisk = async (path: string) =>
    (await run(["test", "-e", path], module, env)).code === 0 ||
    (await run(["test", "-L", path], module, env)).code === 0;
  const scaffoldFiles = lines(scaffoldTree.stdout).filter(
    (path) => !released.has(path),
  );
  const leftOnDisk: string[] = [];
  for (const path of scaffoldFiles)
    if (await onDisk(path)) leftOnDisk.push(path);
  const lostOnDisk: string[] = [];
  for (const path of released) if (!(await onDisk(path))) lostOnDisk.push(path);
  evidence.scaffold_only_left_on_disk = leftOnDisk;
  record(
    "merge: on disk, ignored or not, no file of the scaffold the release lacks is left and none of the release's is gone",
    scaffoldTree.code === 0 &&
      leftOnDisk.length === 0 &&
      lostOnDisk.length === 0,
    [...leftOnDisk, ...lostOnDisk.map((path) => `-${path}`)]
      .slice(0, 10)
      .join(", ") || undefined,
  );
  const merged = await identity();
  await writeFile(
    join(module, "lazurio.module.json"),
    `${JSON.stringify(
      {
        ...merged,
        id: scaffold.id,
        company: scaffold.company,
        port_leases: scaffold.port_leases,
        apps: [appPackagePath],
        default_app: appPackagePath,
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
    id: `personalspace-${slug}-${appGeneration}`,
    company: scaffoldApp.lazurio.runtime.company,
    module: scaffoldApp.lazurio.runtime.module,
  };
  await writeFile(
    join(app, "package.json"),
    `${JSON.stringify(appPackage, null, 2)}\n`,
  );
  if (profile.data !== undefined)
    await writeFile(
      join(app, "config", "data-repository.json"),
      `${JSON.stringify({ remote: `git@github.com:${login}/${slug}-data.git`, branch: "v3" }, null, 2)}\n`,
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
  for (const script of profile.steps) {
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
  let pushedHead = "";
  if (profile.data !== undefined) {
  const kept = await readFile(join(db, "repository-db.yaml"), "utf8");
  await profile.data.fill(db, release);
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
  pushedHead = (await inDb("rev-parse", "HEAD")).stdout;
  record("data: pushed to the data repository", pushed.code === 0);
  }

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
  // Every call names the one app, so no other app of the module is chosen
  // between a start and its stop.
  const module_ = async (...verb: string[]) => {
    const result = await runModuleCommand(
      [
        "module",
        ...verb,
        `personalspace/${slug}`,
        "--app",
        appPackagePath,
        "--folder",
        folder,
        "--json",
      ],
      cliContext,
      host,
      holder,
    );
    const answer = result.result as Record<string, unknown>;
    const unit = (answer.service as { unit?: unknown } | null | undefined)?.unit;
    if (typeof unit === "string") units.add(unit);
    return answer;
  };
  /** Whether the service manager says the unit runs nothing: inactive or
   * failed, or unknown to it. */
  const unitStopped = async (unit: string) => {
    const shown = await run(
      ["systemctl", "--user", "show", "--property=ActiveState", "--value", unit],
      world.root,
      env,
    );
    return shown.code === 0 && ["inactive", "failed", ""].includes(shown.stdout);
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
  // A stop counts only by Lazurio's own answer that the control group is
  // empty (`group-stopped`), or that nothing of it is managed here
  // (`not-managed`); `incomplete` and every other answer do not.
  let faultedStop = fault === "stop-incomplete" || fault === "stop-never";
  // It counts only with the service manager agreeing that every unit seen
  // runs nothing. Each attempt is recorded, its exception too.
  stop = async () => {
    let answer: Record<string, unknown>;
    try {
      answer = faultedStop
        ? { kind: "blocked", operation: "stop", reason: "incomplete" }
        : await module_("stop");
    } catch (error) {
      stops.push({ error: String(error) });
      return false;
    } finally {
      faultedStop = fault === "stop-never";
    }
    const quiet = await Promise.all([...units].map(unitStopped));
    stops.push({
      outcome: answer.outcome,
      reason: answer.reason,
      units: [...units],
      inactive: quiet,
    });
    return (
      answer.kind === "module" &&
      (answer.outcome === "group-stopped" ||
        answer.outcome === "not-managed") &&
      quiet.every(Boolean)
    );
  };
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
  started = true;
  const answered = await module_("start");
  const start =
    fault === "start-cleanup-required"
      ? { kind: "blocked", reason: "application-cleanup-required" }
      : answered;
  record(
    "start: started by the user service manager",
    start.outcome === "started",
    String(start.outcome ?? start.reason),
  );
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
  const before = await api(profile.read);
  record(`app: GET ${profile.read}`, before.ok, String(before.status));
  if (profile.data !== undefined) {
  const clean = await run(["git", "status", "--porcelain"], db, env);
  record(
    "app: db/ has no change before the write",
    clean.code === 0 && clean.stdout === "",
  );
  const draft = await api(profile.read, {
    method: "POST",
    body: JSON.stringify(profile.data.write),
  });
  const after = await run(["git", "status", "--porcelain"], db, env);
  const draftFiles = after.stdout;
  record(
    `app: a draft written into db/ (POST ${profile.read})`,
    draft.ok && after.code === 0 && draftFiles !== "",
    `${draft.status} ${draft.ok ? "" : (await draft.text()).slice(0, 300)}`,
  );
  evidence.draft_files = draftFiles.split("\n").map((line) => line.slice(3));

  // 6. Restoration: a clean checkout without db/ gets its data at start,
  // only after the App is confirmed stopped.
  record("restore: the App stopped first", await stop());
  started = false;
  await rm(db, { recursive: true, force: true });
  record("restore: db/ is gone before the start", !(await Bun.file(join(db, ".git", "HEAD")).exists()) && (await run(["test", "-e", db], world.root, env)).code !== 0);
  started = true;
  const again = await module_("start");
  const againUrl = await running();
  // The start's own clone: the data repository's origin, its branch and the
  // commit pushed above, nothing else.
  const origin2 = await inDb("remote", "get-url", "origin");
  const branch = await inDb("rev-parse", "--abbrev-ref", "HEAD");
  const head = await inDb("rev-parse", "HEAD");
  record(
    "restore: the start cloned the data repository at the pushed commit and the App runs healthy",
    again.outcome === "started" &&
      againUrl !== null &&
      origin2.code === 0 &&
      origin2.stdout.endsWith(`/${login}/${slug}-data.git`) &&
      branch.stdout === "v3" &&
      head.stdout === pushedHead,
    JSON.stringify({
      outcome: again.outcome,
      reason: again.reason,
      branch: branch.stdout,
      head: head.stdout === pushedHead,
    }),
  );
  }
  record("stop: the App stopped", await stop());
  started = false;
  evidence.result = "qualified";
} catch (error) {
  evidence.result = "failed";
  evidence.error = String(error);
  process.exitCode = 1;
} finally {
  // A unit still running keeps its files: the temporary world is removed only
  // once its stop is confirmed, otherwise it is named for a person. The
  // evidence is written last, with the cleanup's own result.
  let stopped = true;
  if (started) stopped = await stop().catch(() => false);
  evidence.stops = stops;
  if (!stopped)
    evidence.cleanup = `the App's stop is not confirmed; ${world.root} is left for a person`;
  else
    try {
      await world.close();
      evidence.cleanup = "stopped and removed";
    } catch (error) {
      evidence.cleanup = `stopped; removing ${world.root} failed: ${String(error)}`;
      stopped = false;
    }
  if (!stopped) {
    evidence.result = "failed";
    process.exitCode = 1;
    console.error(evidence.cleanup);
  }
  evidence.finished = new Date().toISOString();
  try {
    if (evidenceArg !== undefined)
      await writeFile(evidenceArg, `${JSON.stringify(evidence, null, 2)}\n`);
  } catch (error) {
    console.error(`the evidence could not be written: ${String(error)}`);
    process.exitCode = 1;
  }
}
