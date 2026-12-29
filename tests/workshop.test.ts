import { afterEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { recordOrganizationSettings } from "../src/folder/update-profile";
import { workshopCleanUpOf } from "../src/organization-settings/governance";
import { runTool, type ToolRunner } from "../src/tools/status";
import {
  type Chat,
  type ChatTask,
  openChat,
  chatTasks as parseChatTasks,
  type ThreadState,
  threadState,
} from "../src/workshop/chat";
import { runWorkshopCommand, type WorkshopContext } from "../src/workshop/cli";
import {
  githubRepository,
  isDocument,
  isTaskName,
  type TaskFacts,
  verdictOf,
} from "../src/workshop/model";
import { bindings } from "./fixtures/machine-bindings";
import { commitOf, target } from "./fixtures/update-world";

// The workshop of decision 0242 (F77). Real Git repositories in a temporary
// home, a stand-in for gh and for the crontab; the tests also prove that the
// status leaves every byte where it was.

const day = 86_400_000;
const roots: string[] = [];
const children: ReturnType<typeof spawn>[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});

const gitEnv = (home: string) => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
});

async function world(settings?: Readonly<Record<string, unknown>>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "workshop-")));
  roots.push(root);
  const home = join(root, "home");
  await mkdir(home, { mode: 0o700 });
  await writeFile(
    join(home, ".gitconfig"),
    "[user]\n\tname = Alena\n\temail = alena@example.com\n[init]\n\tdefaultBranch = main\n",
  );
  const folder = join(home, "Lazurio");
  const os = executionOs(process.platform);
  if (settings === undefined)
    await initializeFolder(
      folder,
      presetProfile("local", os, { locale: "en" }),
    );
  else {
    // An Organization's Environment that recorded its settings.
    const preset = "hosted-organization-personal";
    await mkdir(folder, { mode: 0o700 });
    await mkdir(join(folder, "organizations"), { mode: 0o700 });
    await initializeHandoverFolder(folder, {
      preset,
      machine: bindings.organization,
      profile: presetProfile(preset, os, { locale: "en" }),
    });
    await recordOrganizationSettings(folder, settings);
  }
  const git = async (cwd: string, ...args: string[]) => {
    const result = await runTool(
      ["git", "-C", cwd, ...args],
      30_000,
      gitEnv(home),
    );
    if (result === "timeout" || result.exitCode !== 0)
      throw new Error(`git ${args.join(" ")}: ${JSON.stringify(result)}`);
    return result.stdout.trim();
  };
  const remote = join(root, "remote.git");
  await mkdir(remote);
  await git(remote, "init", "--bare", "--quiet", "--initial-branch=v3");
  const organization = join(folder, "organizations", "Contoso_GEN4");
  await mkdir(organization, { recursive: true });
  const seed = join(root, "seed");
  await mkdir(seed);
  await git(seed, "init", "--quiet", "--initial-branch=v3");
  await writeFile(join(seed, "README.md"), "one\n");
  await git(seed, "add", ".");
  await git(seed, "commit", "--quiet", "-m", "one");
  await git(seed, "remote", "add", "origin", remote);
  await git(seed, "push", "--quiet", "origin", "v3");
  await git(organization, "clone", "--quiet", remote, "forecast");
  const checkout = join(organization, "forecast");

  const merged = new Map<string, number>();
  let crontab: Exclude<Awaited<ReturnType<ToolRunner>>, "timeout"> | undefined;
  let gh: "answers" | "fails" = "answers";
  const run: ToolRunner = async (command, timeoutMs, env, options) => {
    if (command[0] === "gh")
      return gh === "fails"
        ? { exitCode: 1, stdout: "", stderr: "offline" }
        : {
            exitCode: 0,
            stdout: JSON.stringify(
              [...merged].map(([headRefOid, number]) => ({
                number,
                headRefOid,
              })),
            ),
            stderr: "",
          };
    if (command[0] === "crontab")
      return (
        crontab ?? { exitCode: 1, stdout: "", stderr: "no crontab for alena\n" }
      );
    return runTool(command, timeoutMs, env, options);
  };
  // The Chat rests unless a test says otherwise.
  const threads = new Map<string, ThreadState>();
  let askThread: Chat["thread"] | undefined;
  let chatTasks: readonly ChatTask[] | null = [];
  const chat: Chat = {
    thread: async (id) =>
      askThread?.(id) ?? threads.get(id) ?? { kind: "resting", lastChange: 0 },
    tasks: async () => chatTasks,
  };
  const context: WorkshopContext = {
    identity: { version: "1.0.0", commit: commitOf("1.0.0"), target },
    platform: process.platform,
    env: { ...gitEnv(home), T3CODE_THREAD_ID: "thread-1" },
    executable: join(root, "unused"),
    hostedFolder: undefined,
    cwd: folder,
  };
  const command = (args: string[], now?: number) =>
    runWorkshopCommand(
      [...args, "--folder", folder],
      context,
      now === undefined ? { run, chat } : { run, chat, now },
    );
  const create = async (task: string, ...more: string[]) => {
    const answer = await command([
      "create",
      checkout,
      "--task",
      task,
      ...more,
      "--json",
    ]);
    return JSON.parse(answer.stdout ?? "null");
  };
  const status = async (now: number, ...more: string[]) => {
    const answer = await command(["status", ...more, "--json"], now);
    expect(answer.code).toBe(0);
    const { tasks } = JSON.parse(answer.stdout ?? "null") as {
      tasks: { name: string; facts: TaskFacts; verdict: unknown }[];
    };
    return new Map(tasks.map((one) => [one.name, one]));
  };
  /** The checkout's origin named as on GitHub, so that gh is asked. */
  const onGitHub = () =>
    git(
      checkout,
      "remote",
      "set-url",
      "origin",
      "git@github.com:contoso/forecast.git",
    );
  const commit = async (path: string, file: string) => {
    await writeFile(join(path, file), file);
    await git(path, "add", file);
    await git(path, "commit", "--quiet", "-m", file);
    return git(path, "rev-parse", "HEAD");
  };
  return {
    home,
    folder,
    workshop: join(folder, "workshop"),
    checkout,
    remote,
    merged,
    git,
    command,
    create,
    status,
    commit,
    onGitHub,
    threads,
    setChatTasks: (tasks: readonly ChatTask[] | null) => {
      chatTasks = tasks;
    },
    setThread: (ask: Chat["thread"] | undefined) => {
      askThread = ask;
    },
    setCrontab: (stdout: string, exitCode = 0, stderr = "") => {
      crontab = { exitCode, stdout, stderr };
    },
    failGh: () => {
      gh = "fails";
    },
  };
}

const soon = () => Date.now() + day;
const later = () => Date.now() + 8 * day;

test("a new task starts from the default branch, and is continued from GitHub after its copy is gone", async () => {
  const w = await world();
  const first = await w.create("cenik-x");
  const path = join(w.workshop, "cenik-x", "forecast");
  expect(first).toEqual({
    kind: "workshop-copy",
    path,
    branch: "agent/cenik-x",
    from: "new",
  });
  expect(await w.git(path, "rev-parse", "HEAD")).toBe(
    await w.git(w.checkout, "rev-parse", "origin/v3"),
  );
  expect((await stat(w.workshop)).mode & 0o777).toBe(0o700);
  expect((await w.create("cenik-x")).from).toBe("present");
  expect(
    JSON.parse(
      await readFile(join(w.workshop, "cenik-x", ".lazurio-task.json"), "utf8"),
    ).threads,
  ).toEqual(["thread-1"]);

  const head = await w.commit(path, "work.txt");
  await w.git(path, "push", "--quiet", "-u", "origin", "agent/cenik-x");
  // Deleted by hand: Git still has the copy registered. The branch is gone
  // here too, as on another Environment.
  await rm(join(w.workshop, "cenik-x"), { recursive: true });
  await w.git(w.checkout, "worktree", "prune");
  await w.git(w.checkout, "branch", "-D", "agent/cenik-x");
  expect((await w.create("cenik-x")).from).toBe("github");
  expect(await w.git(path, "rev-parse", "HEAD")).toBe(head);
  await rm(join(w.workshop, "cenik-x"), { recursive: true });
  expect((await w.create("cenik-x")).from).toBe("github");
  expect(await w.git(path, "rev-parse", "HEAD")).toBe(head);
});

test("commits GitHub does not have are kept, and a branch behind GitHub catches up", async () => {
  const w = await world();
  const { path } = await w.create("a");
  await w.commit(path, "pushed.txt");
  await w.git(path, "push", "--quiet", "-u", "origin", "agent/a");
  const own = await w.commit(path, "own.txt");
  await rm(join(w.workshop, "a"), { recursive: true });
  expect((await w.create("a")).from).toBe("local");
  expect(await w.git(path, "rev-parse", "HEAD")).toBe(own);
  await w.git(path, "push", "--quiet");
  await w.git(path, "reset", "--quiet", "--hard", "HEAD~1");
  await rm(join(w.workshop, "a"), { recursive: true });
  expect((await w.create("a")).from).toBe("github");
  expect(await w.git(path, "rev-parse", "HEAD")).toBe(own);
});

test("create refuses what is not a repository's primary checkout, a taken place and somebody's own workshop", async () => {
  const w = await world();
  const reason = async (checkout: string, task: string, ...more: string[]) =>
    JSON.parse(
      (await w.command(["create", checkout, "--task", task, ...more, "--json"]))
        .stdout ?? "null",
    ).reason;
  await mkdir(join(w.checkout, "inside"));
  expect(await reason(join(w.checkout, "inside"), "a")).toBe(
    "not-primary-checkout",
  );
  expect(await reason(w.remote, "a")).toBe("outside-folder");
  expect(await reason(w.checkout, "../a")).toBe("task-invalid");
  expect(await reason(w.checkout, "a", "--branch", "a..b")).toBe(
    "branch-invalid",
  );
  await mkdir(w.workshop);
  await writeFile(join(w.workshop, "own.txt"), "mine");
  expect(await reason(w.checkout, "a")).toBe("workshop-not-ours");
  expect(await readdir(w.workshop)).toEqual(["own.txt"]);
  expect((await w.status(later())).size).toBe(0);
  await rm(w.workshop, { recursive: true });
  const { path } = await w.create("a");
  expect(await reason(path, "b")).toBe("not-primary-checkout");
  expect(await reason(w.checkout, "a", "--branch", "other")).toBe(
    "place-taken",
  );
  await w.git(w.checkout, "remote", "set-url", "origin", join(w.home, "gone"));
  expect(await reason(w.checkout, "c")).toBe("remote-unavailable");
  expect(await readdir(w.workshop)).not.toContain("c");
});

test("idle work would go and what would be lost is counted; recent work stays", async () => {
  const w = await world();
  const { path } = await w.create("a");
  expect((await w.status(soon())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["recent"],
  });
  await w.commit(path, "own.txt");
  await writeFile(join(path, "changed.txt"), "x");
  await writeFile(join(w.workshop, "a", "try.sh"), "echo");
  const before = (await readdir(w.folder, { recursive: true })).sort();
  expect((await w.status(later())).get("a")?.verdict).toEqual({
    kind: "would-delete",
    why: "idle",
    lost: { changed: 1, ignored: 0, unpushed: 1, looseFiles: 1 },
  });
  expect((await w.status(later(), "--days", "9")).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["recent"],
  });
  const human = await w.command(["status"], later());
  expect(human.stdout).toContain("changed=1 unpushed=1 files=1");
  expect(human.stdout).toContain("nothing was deleted");
  expect((await readdir(w.folder, { recursive: true })).sort()).toEqual(before);
});

test("looking at a copy is not work in it", async () => {
  const w = await world();
  await w.create("a");
  const first = (await w.status(soon())).get("a")?.facts.lastChange;
  await Bun.sleep(20);
  expect((await w.status(soon())).get("a")?.facts.lastChange).toBe(
    first as number,
  );
});

test("a merged pull request frees its copy at once, only at that commit, clean and when GitHub answers", async () => {
  const w = await world();
  const { path } = await w.create("a");
  const head = await w.commit(path, "work.txt");
  await w.onGitHub();
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    kind: "keep",
  });
  w.merged.set(head, 12);
  expect((await w.status(soon())).get("a")?.verdict).toEqual({
    kind: "would-delete",
    why: "merged",
    lost: { changed: 0, ignored: 0, unpushed: 0, looseFiles: 0 },
  });
  await writeFile(join(path, "after.txt"), "x");
  expect((await w.status(soon())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["recent"],
  });
  await rm(join(path, "after.txt"));
  await w.commit(path, "next.txt");
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    kind: "keep",
  });
  await w.git(path, "reset", "--quiet", "--hard", head);
  w.failGh();
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    kind: "keep",
  });
});

test("documents, a process, a unit, the crontab, a lock and a broken checkout keep a task", async () => {
  const w = await world();
  for (const task of [
    "doc",
    "proc",
    "unit",
    "unit-2",
    "cron",
    "lock",
    "broken",
  ])
    await w.create(task);
  const at = (task: string) => join(w.workshop, task);
  await writeFile(join(at("doc"), "Nabídka.DOCX"), "x");
  const child = spawn("sleep", ["60"], { cwd: join(at("proc"), "forecast") });
  children.push(child);
  await new Promise((resolve) => child.once("spawn", resolve));
  const units = join(w.home, ".config", "systemd", "user", "x.service.d");
  await mkdir(units, { recursive: true });
  await writeFile(
    join(units, "local.conf"),
    "[Service]\nExecStart=%h/Lazurio/workshop/unit/run.sh\n",
  );
  w.setCrontab(`0 * * * * $HOME/Lazurio/workshop/cron/run.sh\n`);
  await w.git(w.checkout, "worktree", "lock", join(at("lock"), "forecast"));
  await writeFile(join(at("broken"), "forecast", ".git"), "gitdir: /nowhere\n");
  const tasks = await w.status(later());
  const reasons = Object.fromEntries(
    [...tasks].map(([name, { verdict }]) => [
      name,
      (verdict as { reasons?: string[] }).reasons ?? "would-delete",
    ]),
  );
  expect(reasons).toEqual({
    doc: ["documents"],
    proc: ["process"],
    unit: ["reference"],
    // Its name only begins like the one a unit refers to.
    "unit-2": "would-delete",
    cron: ["reference"],
    lock: ["locked"],
    broken: ["git-unknown"],
  });
});

test("a link out of the workshop is not followed, and a file linked elsewhere frees nothing", async () => {
  const w = await world();
  await w.create("a");
  const outside = join(w.home, "Documents");
  await mkdir(outside);
  await writeFile(join(outside, "smlouva.docx"), "x".repeat(100_000));
  await symlink(outside, join(w.workshop, "a", "out"));
  await symlink(outside, join(w.workshop, "linked-task"));
  const before = (await w.status(later())).get("a")?.facts;
  await writeFile(join(w.home, "cache.bin"), "x".repeat(100_000));
  await link(join(w.home, "cache.bin"), join(w.workshop, "a", "cache.bin"));
  const tasks = await w.status(later());
  expect(tasks.has("linked-task")).toBe(false);
  expect(tasks.get("a")?.facts.documents).toBe(0);
  expect(tasks.get("a")?.facts.bytes).toBe(before?.bytes as number);
});

test("a clone of its own counts all its branches and stashes", async () => {
  const w = await world();
  await w.create("a");
  const clone = join(w.workshop, "a", "clone");
  await w.git(join(w.workshop, "a"), "clone", "--quiet", w.remote, "clone");
  await w.git(clone, "switch", "--quiet", "-c", "side");
  await w.commit(clone, "side.txt");
  await w.git(clone, "switch", "--quiet", "v3");
  await writeFile(join(clone, "README.md"), "two\n");
  await w.git(clone, "stash", "--quiet");
  expect(
    (await w.status(later()))
      .get("a")
      ?.facts.checkouts.find((one) => one.path === clone)?.unpushed,
  ).toBe(2);
});

test("a merged HEAD does not hide a clone's other branch and stash", async () => {
  const w = await world();
  await w.create("a");
  const task = join(w.workshop, "a");
  // Only the clone is left, so that the task stands or falls with it.
  await w.git(w.checkout, "worktree", "remove", join(task, "forecast"));
  await w.git(task, "clone", "--quiet", w.remote, "clone");
  const clone = join(task, "clone");
  await w.git(
    clone,
    "remote",
    "set-url",
    "origin",
    "git@github.com:contoso/forecast.git",
  );
  const head = await w.commit(clone, "work.txt");
  w.merged.set(head, 12);
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    why: "merged",
    lost: { unpushed: 0 },
  });
  await w.git(clone, "switch", "--quiet", "-c", "side");
  await w.commit(clone, "side.txt");
  await w.git(clone, "switch", "--quiet", "v3");
  expect((await w.status(soon())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["recent"],
  });
  await writeFile(join(clone, "README.md"), "two\n");
  await w.git(clone, "stash", "--quiet");
  expect((await w.status(later())).get("a")?.verdict).toMatchObject({
    why: "idle",
    lost: { unpushed: 2 },
  });
  await w.git(clone, "branch", "--quiet", "-D", "side");
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    kind: "keep",
  });
});

test("an ignored file counts as lost and is not merged; what an installation makes again does not", async () => {
  const w = await world();
  const { path } = await w.create("a");
  await writeFile(join(path, ".gitignore"), "node_modules\n.env\ndata/\n");
  await w.git(path, "add", ".gitignore");
  await w.git(path, "commit", "--quiet", "-m", "ignore");
  const head = await w.git(path, "rev-parse", "HEAD");
  await w.onGitHub();
  w.merged.set(head, 12);
  await mkdir(join(path, "node_modules", "x"), { recursive: true });
  await writeFile(join(path, "node_modules", "x", "index.js"), "x");
  expect((await w.status(soon())).get("a")?.verdict).toMatchObject({
    why: "merged",
    lost: { ignored: 0 },
  });
  await writeFile(join(path, ".env"), "x");
  await mkdir(join(path, "data"));
  await writeFile(join(path, "data", "own.json"), "{}");
  expect((await w.status(soon())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["recent"],
  });
  expect((await w.status(later())).get("a")?.verdict).toEqual({
    kind: "would-delete",
    why: "idle",
    lost: { changed: 0, ignored: 2, unpushed: 0, looseFiles: 0 },
  });
});

test("a linked drop-in folder and a unit linked from a task are references", async () => {
  const w = await world();
  for (const task of ["dropin", "unit", "free"]) await w.create(task);
  const units = join(w.home, ".config", "systemd", "user");
  const elsewhere = join(w.home, "dotfiles", "x.service.d");
  await mkdir(units, { recursive: true });
  await mkdir(elsewhere, { recursive: true });
  await writeFile(
    join(elsewhere, "local.conf"),
    "[Service]\nWorkingDirectory=%h/Lazurio/workshop/dropin\n",
  );
  await symlink(elsewhere, join(units, "x.service.d"));
  // Its text says nothing about where it lies.
  await writeFile(join(w.workshop, "unit", "y.service"), "[Service]\n");
  await symlink(
    join(w.workshop, "unit", "y.service"),
    join(units, "y.service"),
  );
  // Round in a circle, and a folder systemd does not load.
  await symlink(units, join(units, "loop.service.d"));
  await symlink(w.home, join(units, "home"));
  const tasks = await w.status(later());
  const reference = { kind: "keep", reasons: ["reference"] };
  expect(tasks.get("dropin")?.verdict).toEqual(reference);
  expect(tasks.get("dropin")?.facts.references).toContain(
    "x.service.d/local.conf",
  );
  expect(tasks.get("unit")?.verdict).toEqual(reference);
  expect(tasks.get("free")?.verdict).toMatchObject({ kind: "would-delete" });
  if (process.getuid?.() === 0) return;
  await chmod(elsewhere, 0o000);
  const unread = await w.status(later());
  await chmod(elsewhere, 0o700);
  expect(unread.get("free")?.verdict).toEqual({
    kind: "keep",
    reasons: ["reference-unknown"],
  });
});

test("units or a crontab that cannot be read keep every task; none at all is an answer", async () => {
  const w = await world();
  await w.create("a");
  const verdict = async () => (await w.status(later())).get("a")?.verdict;
  const unknown = { kind: "keep", reasons: ["reference-unknown"] };
  expect(await verdict()).toMatchObject({ kind: "would-delete" });
  w.setCrontab("", 1, "crontab: you are not allowed to use this program");
  expect(await verdict()).toEqual(unknown);
  w.setCrontab("");
  const units = join(w.home, ".config", "systemd", "user");
  await mkdir(join(units, "x.service.d"), { recursive: true });
  await writeFile(join(units, "x.service"), "[Service]\n");
  await symlink("/nowhere/gone.service", join(units, "gone.service"));
  expect(await verdict()).toMatchObject({ kind: "would-delete" });
  // Root reads everything, so there is nothing to refuse.
  if (process.getuid?.() === 0) return;
  for (const [path, mode] of [
    [join(units, "x.service"), 0o600],
    [join(units, "x.service.d"), 0o700],
    [units, 0o700],
  ] as const) {
    await chmod(path, 0o000);
    expect(await verdict()).toEqual(unknown);
    await chmod(path, mode);
  }
  expect(await verdict()).toMatchObject({ kind: "would-delete" });
});

test("the Organization changes the period or turns the clean-up off; a person's own Environment does not follow it", async () => {
  const own = { on: true, idleDays: 7, source: "lazurio" } as const;
  for (const preset of ["local", "hosted-personal"] as const)
    expect(
      workshopCleanUpOf(preset, { workshop: { clean_up: false } }),
    ).toEqual(own);
  const preset = "hosted-organization-personal";
  expect(workshopCleanUpOf(preset, {})).toEqual(own);
  expect(workshopCleanUpOf(preset, { workshop: { idle_days: 3 } })).toEqual({
    on: true,
    idleDays: 3,
    source: "organization",
  });

  const longer = await world({ workshop: { idle_days: 30 } });
  await longer.create("a");
  const days = (count: number) => Date.now() + count * day;
  const kind = async (now: number, ...more: string[]) => {
    const task = (await longer.status(now, ...more)).get("a");
    return (task?.verdict as { kind: string } | undefined)?.kind;
  };
  expect(await kind(days(29))).toBe("keep");
  expect(await kind(days(31))).toBe("would-delete");
  // Only for this look: what somebody asks for goes before what is set.
  expect(await kind(days(29), "--days", "7")).toBe("would-delete");
  expect((await longer.command(["status"])).stdout).toContain("30 days");

  const off = await world({ workshop: { clean_up: false } });
  await off.create("a");
  const answer = await off.command(["status", "--json"], days(8));
  expect(JSON.parse(answer.stdout ?? "null").cleanUp).toEqual({
    on: false,
    idleDays: 7,
    source: "organization",
  });
  expect((await off.command(["status"], days(8))).stdout).toContain(
    "turned the clean-up off",
  );
});

test("a running Chat keeps its task, a turn counts as activity, and silence is not rest", async () => {
  const w = await world();
  const { path } = await w.create("a");
  const head = await w.commit(path, "work.txt");
  await w.onGitHub();
  w.merged.set(head, 12);
  const at = async (now: number) => (await w.status(now)).get("a")?.verdict;
  w.threads.set("thread-1", { kind: "running", lastChange: 0 });
  // Even merged and idle.
  expect(await at(later())).toEqual({ kind: "keep", reasons: ["chat"] });
  w.threads.set("thread-1", { kind: "unknown", lastChange: 0 });
  expect(await at(later())).toEqual({
    kind: "keep",
    reasons: ["chat-unknown"],
  });
  w.merged.clear();
  w.threads.set("thread-1", { kind: "resting", lastChange: later() - day });
  expect(await at(later())).toEqual({ kind: "keep", reasons: ["recent"] });
  w.threads.set("thread-1", { kind: "gone", lastChange: 0 });
  expect(await at(later())).toMatchObject({ kind: "would-delete" });
  // A record nobody can read names nobody to ask.
  await writeFile(join(w.workshop, "a", ".lazurio-task.json"), "{");
  expect(await at(later())).toEqual({
    kind: "keep",
    reasons: ["chat-unknown"],
  });
});

test("a task without its record keeps, also after an interrupted create or a later one", async () => {
  const w = await world();
  const { path } = await w.create("a");
  const head = await w.commit(path, "work.txt");
  await w.onGitHub();
  w.merged.set(head, 12);
  const record = join(w.workshop, "a", ".lazurio-task.json");
  const verdict = async () => (await w.status(later())).get("a")?.verdict;
  const unknown = { kind: "keep", reasons: ["chat-unknown"] };
  expect(await verdict()).toMatchObject({ kind: "would-delete" });
  for (const damage of [
    () => rm(record),
    () => writeFile(record, "{"),
    () => writeFile(record, '{"threads":[7]}'),
  ]) {
    await damage();
    expect(await verdict()).toEqual(unknown);
    // Another Chat that asks for the copy does not know the first one.
    expect((await w.create("a")).from).toBe("present");
    expect(await verdict()).toEqual(unknown);
    // Nor is it known where there is no Chat to ask at all.
    w.setThread(async () => ({ kind: "gone", lastChange: 0 }));
    expect(await verdict()).toEqual(unknown);
    w.setThread(undefined);
  }
});

test("the record is there before the copy, and a refused copy leaves no task behind", async () => {
  const w = await world();
  // Git runs this while it makes the copy, before create goes on.
  const hook = join(w.checkout, ".git", "hooks", "post-checkout");
  await mkdir(join(w.checkout, ".git", "hooks"), { recursive: true });
  const seen = join(w.home, "seen");
  await writeFile(
    hook,
    `#!/bin/sh\ncat ../.lazurio-task.json > "${seen}"\nexit 0\n`,
    { mode: 0o755 },
  );
  expect((await w.create("a")).kind).toBe("workshop-copy");
  expect(JSON.parse(await readFile(seen, "utf8")).threads).toEqual([
    "thread-1",
  ]);
  await rm(hook);
  // The branch is checked out in `a`, so Git refuses it a second time.
  expect((await w.create("b", "--branch", "agent/a")).reason).toBe(
    "git-failed",
  );
  expect((await w.status(soon())).has("b")).toBe(false);
});

test("a refused copy keeps the record of an interrupted create", async () => {
  const w = await world();
  await w.create("a");
  // What an interrupted create of another Chat leaves: its record alone.
  const task = join(w.workshop, "b");
  const record = join(task, ".lazurio-task.json");
  await mkdir(task, { mode: 0o700 });
  await writeFile(record, '{"threads":["earlier"]}');
  const threads = async () =>
    JSON.parse(await readFile(record, "utf8")).threads;
  expect((await w.create("b", "--branch", "agent/a")).reason).toBe(
    "git-failed",
  );
  expect(await threads()).toContain("earlier");
  expect((await w.create("b")).kind).toBe("workshop-copy");
  expect(await threads()).toEqual(["earlier", "thread-1"]);
  w.threads.set("earlier", { kind: "running", lastChange: 0 });
  expect((await w.status(later())).get("b")?.verdict).toEqual({
    kind: "keep",
    reasons: ["chat"],
  });
});

test("a scheduled task of the Chat that names a task or goes on in its thread keeps it", async () => {
  const w = await world();
  for (const task of ["a", "a-2", "b"]) await w.create(task);
  const kept = async () =>
    [...(await w.status(later()))]
      .filter(([, one]) => (one.verdict as { kind: string }).kind === "keep")
      .map(([name]) => name)
      .sort();
  expect(await kept()).toEqual([]);
  w.setChatTasks([
    { id: "t1", text: "Run ~/Lazurio/workshop/a/run.sh", thread: null },
  ]);
  expect(await kept()).toEqual(["a"]);
  w.setChatTasks([{ id: "t1", text: "Look into workshop/b.", thread: null }]);
  expect(await kept()).toEqual(["b"]);
  w.setChatTasks([{ id: "t1", text: "Go on", thread: "thread-1" }]);
  expect(await kept()).toEqual(["a", "a-2", "b"]);
  w.setChatTasks(null);
  expect((await w.status(later())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["reference-unknown"],
  });
});

test("what the Chat says is read narrowly: anything unfamiliar is running or unknown", async () => {
  const thread = (more: object) =>
    threadState(
      JSON.stringify({
        thread: {
          status: "completed",
          updatedAt: "2026-12-29T20:31:10.365Z",
          pendingBackgroundTasks: [],
          blockedOnThreadWait: false,
          ...more,
        },
      }),
    ).kind;
  expect(thread({})).toBe("resting");
  for (const more of [
    { status: "running" },
    { status: "waiting" },
    { status: "a-later-state" },
    { pendingBackgroundTasks: [{}] },
    { blockedOnThreadWait: true },
  ])
    expect(thread(more)).toBe("running");
  for (const more of [
    { updatedAt: "x" },
    { status: 1 },
    { blockedOnThreadWait: undefined },
    { blockedOnThreadWait: null },
    { blockedOnThreadWait: "true" },
    { pendingBackgroundTasks: undefined },
    { pendingBackgroundTasks: null },
    { pendingBackgroundTasks: {} },
    { pendingBackgroundTasks: 1 },
  ])
    expect(thread(more)).toBe("unknown");
  expect(threadState('{"error":{"code":"thread_not_found"}}').kind).toBe(
    "gone",
  );
  expect(threadState('{"error":{"code":"server_not_running"}}').kind).toBe(
    "unknown",
  );
  expect(threadState("").kind).toBe("unknown");
  const task = {
    id: "1",
    title: "T",
    prompt: "P",
    enabled: true,
    threadId: null,
  };
  expect(
    parseChatTasks({
      tasks: [
        { ...task, threadId: "x" },
        { ...task, enabled: false },
      ],
    }),
  ).toEqual([{ id: "1", text: "T\nP", thread: "x" }]);
  expect(parseChatTasks({ tasks: [task] })?.[0]?.thread).toBeNull();
  for (const more of [
    { threadId: undefined },
    { threadId: 7 },
    { threadId: "" },
    { threadId: {} },
    { title: null },
    { prompt: undefined },
    { enabled: "yes" },
  ])
    expect(parseChatTasks({ tasks: [task, { ...task, ...more }] })).toBeNull();
  expect(parseChatTasks({})).toBeNull();
});

test("without T3 Code there is no Chat; its data without its program is no answer", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "workshop-chat-")));
  roots.push(home);
  const host = { run: runTool, env: { HOME: home, PATH: home } };
  const none = await openChat(host, home);
  expect((await none.thread("x")).kind).toBe("gone");
  expect(await none.tasks()).toEqual([]);
  await mkdir(join(home, ".t3"));
  const silent = await openChat(host, home);
  expect((await silent.thread("x")).kind).toBe("unknown");
  expect(await silent.tasks()).toBeNull();
});

test("--existing measures worktrees made before the workshop", async () => {
  const w = await world();
  const old = join(
    w.folder,
    "organizations/Contoso_GEN4/.worktrees/forecast/OLD-1",
  );
  await w.git(w.checkout, "worktree", "add", "--quiet", "-b", "old", old);
  const past = new Date(Date.now() - 30 * day);
  await utimes(join(old, "README.md"), past, past);
  // Two in one deeper folder are two, and an empty folder is none.
  const deeper = join(old, "..", "..", "area", "forecast");
  for (const name of ["OLD-2", "OLD-3"])
    await w.git(
      w.checkout,
      "worktree",
      "add",
      "--quiet",
      "-b",
      name,
      join(deeper, name),
    );
  await mkdir(join(deeper, "empty"));
  const tasks = await w.status(later(), "--existing");
  expect([...tasks.keys()].sort()).toEqual([
    "Contoso_GEN4/area/forecast/OLD-2",
    "Contoso_GEN4/area/forecast/OLD-3",
    "Contoso_GEN4/forecast/OLD-1",
  ]);
  expect((await w.status(later())).size).toBe(0);
});

test("the rules: every reason is named, a clock that moved keeps, names and documents", () => {
  const facts: TaskFacts = {
    lastChange: 100 * day,
    bytes: 0,
    checkouts: [],
    documents: 0,
    looseFiles: 1,
    processes: [],
    references: [],
    referencesUnread: false,
    chat: "none",
    mounted: false,
    unread: false,
  };
  expect(verdictOf(facts, 107 * day).kind).toBe("would-delete");
  expect(verdictOf(facts, 107 * day - 1).kind).toBe("keep");
  expect(verdictOf(facts, 50 * day).kind).toBe("keep");
  expect(
    verdictOf(
      { ...facts, mounted: true, unread: true, documents: 2 },
      107 * day,
    ),
  ).toEqual({ kind: "keep", reasons: ["mounted", "unread", "documents"] });
  expect(["a", "LZD-0106-x", "a.b"].every(isTaskName)).toBe(true);
  expect(["", ".a", "a/b", "..", "a b"].some(isTaskName)).toBe(false);
  expect(isDocument("a.PDF")).toBe(true);
  expect(isDocument(".pdf")).toBe(false);
  expect(isDocument("a.ts")).toBe(false);
  expect(githubRepository("git@github.com:Contoso/Forecast.git")).toBe(
    "contoso/forecast",
  );
  expect(githubRepository("https://example.com/a/b")).toBeNull();
});

test("a wrong invocation is usage", async () => {
  const w = await world();
  for (const args of [
    [],
    ["clean"],
    ["status", "--days", "0"],
    ["status", "--task", "a"],
    ["create", w.checkout],
  ])
    expect((await w.command(args)).code).toBe(2);
});
