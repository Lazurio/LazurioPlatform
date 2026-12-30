import { afterEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type CleanStep, cleaned } from "../src/workshop/clean";
import { lockClean, lockWorkshop } from "../src/workshop/lock";
import { isAbandoned, mountPoints } from "../src/workshop/scan";
import {
  later,
  removeLater,
  removeWorlds,
  soon,
  world,
} from "./fixtures/workshop-world";

// The clean-up of the workshop (decision 0242, F77) on real Git repositories:
// what goes, that nothing else is touched, and that anything happening
// between its steps keeps the task.

const children: ReturnType<typeof spawn>[] = [];
afterEach(async () => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
  await removeWorlds();
});

const tasksOf = async (workshop: string) =>
  (await readdir(workshop)).filter((name) => !name.startsWith(".")).sort();
const asideOf = async (workshop: string) =>
  (await readdir(workshop)).filter((name) => /^\.(check|remov)ing-/.test(name));
const readdirAll = async (workshop: string) => [
  ...(await tasksOf(workshop)),
  ...(await asideOf(workshop)),
];
async function stopChildren() {
  for (const child of children.splice(0)) {
    const ended = new Promise((done) => child.once("exit", done));
    child.kill("SIGKILL");
    await ended;
  }
}
async function standIn(cwd: string) {
  const child = spawn("sleep", ["60"], { cwd, stdio: "ignore" });
  children.push(child);
  await new Promise((started) => child.once("spawn", started));
}

test("idle and merged work goes, is recorded, and a new copy continues the branch", async () => {
  const w = await world();
  const { path } = await w.create("a");
  const head = await w.commit(path, "work.txt");
  await w.git(path, "push", "--quiet", "-u", "origin", "agent/a");
  await w.create("b");
  await writeFile(join(w.workshop, "b", "notes.txt"), "x");
  await w.onGitHub();
  w.merged.set(head, 12);

  // Merged work does not wait; the other does.
  const first = await w.clean(soon());
  expect(first).toMatchObject({ state: "done", spared: [], unfinished: [] });
  expect(first.deleted).toMatchObject([
    { task: "a", why: "merged", lost: { unpushed: 0, looseFiles: 0 } },
  ]);
  expect(await tasksOf(w.workshop)).toEqual(["b"]);
  const second = await w.clean(later());
  expect(second.deleted).toMatchObject([
    { task: "b", why: "idle", lost: { looseFiles: 1 } },
  ]);
  expect(await tasksOf(w.workshop)).toEqual([]);
  expect(await asideOf(w.workshop)).toEqual([]);
  expect((await cleaned(w.workshop)).deleted.map((one) => one.task)).toEqual([
    "b",
    "a",
  ]);

  // The branches are where they were, and nothing holds them.
  expect(await w.git(w.checkout, "worktree", "list")).not.toContain(
    "/Lazurio/workshop/",
  );
  expect(await w.git(w.checkout, "rev-parse", "agent/a")).toBe(head);
  await w.git(w.checkout, "remote", "set-url", "origin", w.remote);
  const again = await w.create("a");
  expect(again.from).toBe("github");
  expect(await w.git(again.path, "rev-parse", "HEAD")).toBe(head);
});

test("nothing outside the workshop is touched, not even through a link", async () => {
  const w = await world();
  await w.create("a");
  const outside = join(w.home, "Documents");
  await mkdir(outside);
  await writeFile(join(outside, "smlouva.docx"), "x");
  await symlink(outside, join(w.workshop, "a", "documents"));
  await symlink(outside, join(w.workshop, "linked"));
  expect((await w.clean(later())).deleted.map((one) => one.task)).toEqual([
    "a",
  ]);
  expect(await readFile(join(outside, "smlouva.docx"), "utf8")).toBe("x");
  expect(await tasksOf(w.workshop)).toEqual(["linked"]);
});

test("what happens between the first look and the deletion keeps the task", async () => {
  const w = await world();
  const { path } = await w.create("a");
  const file = join(path, "late.txt");
  for (const [step, happens] of [
    // Seen by the second look.
    ["second-look", () => standIn(path)],
    [
      "second-look",
      async () => {
        w.threads.set("thread-1", { kind: "running", lastChange: 0 });
      },
    ],
    ["second-look", async () => w.setChatTasks(null)],
    // Seen only after it was renamed aside.
    ["aside", (at: string) => standIn(join(at, "forecast"))],
    ["aside", (at: string) => writeFile(join(at, "forecast", "late.txt"), "x")],
  ] as const) {
    const result = await w.clean(later(), async (at, place) => {
      if (at === step) await happens(place);
    });
    expect(result).toMatchObject({ deleted: [], spared: ["a"] });
    expect(await tasksOf(w.workshop)).toEqual(["a"]);
    expect(await asideOf(w.workshop)).toEqual([]);
    // The copy works as before.
    await w.git(path, "status");
    await stopChildren();
    w.threads.clear();
    w.setChatTasks([]);
    await rm(file, { force: true });
  }
  expect((await cleaned(w.workshop)).deleted).toEqual([]);
  // The file above changed the folder just now; from here on it is idle.
  expect((await w.clean(later())).deleted).toHaveLength(1);
});

test("one clean-up at a time, and it leaves a task that somebody is making a copy in", async () => {
  const w = await world();
  await w.create("a");
  const other = await lockClean(w.workshop);
  expect((await w.clean(later())).state).toBe("busy");
  await other?.release();
  const making = await lockWorkshop(w.workshop);
  expect(await w.clean(later())).toMatchObject({
    state: "done",
    deleted: [],
    spared: ["a"],
  });
  // A copy waits for the clean-up in turn.
  const waiting = w.create("b");
  await Bun.sleep(300);
  expect(await tasksOf(w.workshop)).toEqual(["a"]);
  await making?.release();
  expect((await waiting).kind).toBe("workshop-copy");
}, 30_000);

test("the look before a deletion never takes the clean-up itself for somebody in the folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "workshop-self-"));
  removeLater(root);
  // This process alone, so that nothing else on the machine decides.
  const proc = join(root, "proc");
  await mkdir(proc);
  await symlink(`/proc/${process.pid}`, join(proc, String(process.pid)));
  await symlink("/proc/self", join(proc, "self"));
  const task = join(root, "task");
  for (let n = 0; n < 60; n++)
    await mkdir(join(task, `folder-${n}`), { recursive: true });
  // It was wrong about once in a hundred looks.
  for (let n = 0; n < 400; n++)
    expect(await isAbandoned(task, Number.POSITIVE_INFINITY, proc)).toBe(true);
}, 30_000);

test("without its record nothing is deleted", async () => {
  const w = await world();
  await w.create("a");
  await mkdir(join(w.workshop, ".lazurio-cleaned.jsonl"));
  await expect(w.clean(later())).rejects.toThrow();
  expect(await tasksOf(w.workshop)).toEqual(["a"]);
  expect(await asideOf(w.workshop)).toEqual([]);
});

/** The clean-up is stopped at a step, as when its process ends there. */
const stopAt = (stop: CleanStep) => async (step: CleanStep) => {
  if (step === stop) throw new Error("stopped");
};

test("a clean-up stopped before it was decided is taken back", async () => {
  const w = await world();
  const { path } = await w.create("a");
  await expect(w.clean(later(), stopAt("aside"))).rejects.toThrow();
  const [left] = await asideOf(w.workshop);
  expect(left).toStartWith(".checking-a.");
  // Somebody made the task anew: the old one waits and is named.
  await mkdir(join(w.workshop, "a"));
  expect(await w.clean(soon())).toMatchObject({
    deleted: [],
    unfinished: ["a"],
  });
  await rm(join(w.workshop, "a"), { recursive: true });
  expect(await w.clean(soon())).toMatchObject({ deleted: [], unfinished: [] });
  expect(await tasksOf(w.workshop)).toEqual(["a"]);
  await w.git(path, "status");
});

test("a clean-up stopped after it was decided is finished, its branch free again", async () => {
  for (const step of ["decided", "unlisted"] as const) {
    const w = await world();
    await w.create("a");
    await expect(w.clean(later(), stopAt(step))).rejects.toThrow();
    expect(await cleaned(w.workshop)).toEqual({
      deleted: [],
      unfinished: ["a"],
    });
    const again = await w.clean(soon());
    expect(again).toMatchObject({ deleted: [{ task: "a" }], unfinished: [] });
    expect(await readdirAll(w.workshop)).toEqual([]);
    // The branch can be used elsewhere.
    await w.git(w.checkout, "switch", "--quiet", "agent/a");
  }
});

test("what is left is looked at again: a process, a mount or a new file keeps it", async () => {
  const w = await world();
  await w.create("a");
  // Just before the deletion.
  expect(
    await w.clean(later(), async (step, at) => {
      if (step === "unlisted") await standIn(at);
    }),
  ).toMatchObject({ deleted: [], unfinished: ["a"] });
  await stopChildren();
  const [name] = await asideOf(w.workshop);
  const left = join(w.workshop, name as string);
  const kept = async (proc?: string) => {
    expect(await w.clean(soon(), undefined, proc)).toMatchObject({
      deleted: [],
      unfinished: ["a"],
    });
    expect(await asideOf(w.workshop)).toEqual([name as string]);
  };

  await standIn(left);
  await kept();
  await stopChildren();

  const proc = join(w.home, "proc");
  await mkdir(join(proc, "self"), { recursive: true });
  await writeFile(
    join(proc, "self", "mountinfo"),
    `36 22 8:1 /home/x ${join(left, "forecast")} rw - ext4 /dev/sda1 rw\n`,
  );
  await kept(proc);

  await writeFile(join(left, "written-later.txt"), "x");
  await kept();
  await rm(join(left, "written-later.txt"));

  // Without its record nobody knows what it was.
  const record = join(w.workshop, ".lazurio-cleaned.jsonl");
  const text = await readFile(record, "utf8");
  await writeFile(record, "");
  await kept();
  await writeFile(record, text);

  expect((await w.clean(soon())).unfinished).toEqual([]);
  expect(await readdirAll(w.workshop)).toEqual([]);
});

test("a task whose worktree Git does not take off its list is not finished", async () => {
  const w = await world();
  await w.create("a");
  const [registration] = await readdir(join(w.checkout, ".git", "worktrees"));
  const lock = join(
    w.checkout,
    ".git",
    "worktrees",
    registration as string,
    "locked",
  );
  // Git refuses to remove a locked worktree.
  const first = await w.clean(later(), async (step) => {
    if (step === "decided") await writeFile(lock, "");
  });
  expect(first).toMatchObject({ deleted: [], unfinished: ["a"] });
  expect(await w.clean(soon())).toMatchObject({
    deleted: [],
    unfinished: ["a"],
  });
  await rm(lock);
  expect(await w.clean(soon())).toMatchObject({
    deleted: [{ task: "a" }],
    unfinished: [],
  });
  await w.git(w.checkout, "switch", "--quiet", "agent/a");
});

test("whoever goes in after the decision keeps a working copy", async () => {
  const w = await world();
  await w.create("a");
  const goIn = async (at: string) => {
    await standIn(join(at, "forecast"));
  };
  const working = async () => {
    const [name] = await asideOf(w.workshop);
    const copy = join(w.workshop, name as string, "forecast");
    expect(await w.git(copy, "symbolic-ref", "--short", "HEAD")).toBe(
      "agent/a",
    );
    expect(await w.git(copy, "status", "--porcelain")).toBe("");
  };
  // In the same clean-up, and before the next one.
  expect(
    await w.clean(later(), async (step, at) => {
      if (step === "decided") await goIn(at);
    }),
  ).toMatchObject({ deleted: [], unfinished: ["a"] });
  await working();
  expect(await w.clean(soon())).toMatchObject({
    deleted: [],
    unfinished: ["a"],
  });
  await working();
  await stopChildren();
  expect(await w.clean(soon())).toMatchObject({
    deleted: [{ task: "a" }],
    unfinished: [],
  });
  await w.git(w.checkout, "switch", "--quiet", "agent/a");
});

test("a repository that cannot be asked is not taken for one that is gone", async () => {
  const w = await world();
  await w.create("a");
  await expect(w.clean(later(), stopAt("decided"))).rejects.toThrow();
  const metadata = join(w.checkout, ".git", "worktrees");
  const [registration] = await readdir(metadata);
  const newCopy = join(w.workshop, "a");
  await mkdir(newCopy);
  for (const closed of [
    dirname(w.checkout),
    metadata,
    join(metadata, registration as string),
    join(metadata, registration as string, "gitdir"),
    newCopy,
  ]) {
    const { mode } = await stat(closed);
    await chmod(closed, 0o000);
    const answer = await w.clean(soon());
    await chmod(closed, mode);
    expect(answer).toMatchObject({ deleted: [], unfinished: ["a"] });
    expect(await asideOf(w.workshop)).toHaveLength(1);
  }
  await rm(newCopy, { recursive: true });
  expect(await w.clean(soon())).toMatchObject({
    deleted: [{ task: "a" }],
    unfinished: [],
  });
  await w.git(w.checkout, "switch", "--quiet", "agent/a");
});

test("finishing an old task leaves a new copy at the same path alone", async () => {
  const w = await world();
  await w.create("a");
  await expect(w.clean(later(), stopAt("decided"))).rejects.toThrow();
  const { path } = await w.create("a");
  expect(await w.clean(soon())).toMatchObject({
    deleted: [{ task: "a" }],
    unfinished: [],
  });
  expect(await w.git(path, "symbolic-ref", "--short", "HEAD")).toBe("agent/a");
  expect(await w.git(w.checkout, "worktree", "list")).toContain(path);
});

test("a folder that only looks like the clean-up's is left alone", async () => {
  const w = await world();
  await w.create("a");
  await mkdir(join(w.workshop, ".removing-mine"));
  await w.clean(soon());
  expect(await asideOf(w.workshop)).toEqual([".removing-mine"]);
});

test("what cannot be deleted is said, and the next clean-up goes on", async () => {
  const w = await world();
  await w.create("a");
  const closed = join(w.workshop, "a", "closed");
  await mkdir(closed);
  await writeFile(join(closed, "file"), "x");
  await chmod(closed, 0o500);
  const first = await w.clean(later());
  expect(first).toMatchObject({ unfinished: ["a"] });
  expect(await tasksOf(w.workshop)).toEqual([]);
  const [left] = await asideOf(w.workshop);
  await chmod(join(w.workshop, left as string, "closed"), 0o700);
  expect((await w.clean(later())).unfinished).toEqual([]);
  expect(await asideOf(w.workshop)).toEqual([]);
});

test("a worktree elsewhere keeps the clone it was made from", async () => {
  const w = await world();
  await w.create("a");
  const clone = join(w.workshop, "a", "clone");
  await w.git(join(w.workshop, "a"), "clone", "--quiet", w.remote, "clone");
  const elsewhere = join(w.home, "elsewhere");
  await w.git(clone, "worktree", "add", "--quiet", "-b", "side", elsewhere);
  expect((await w.status(later())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["reference"],
  });
  // Nor may a list that cannot be read hide one.
  const list = join(clone, ".git", "worktrees");
  for (const closed of [list, join(list, "elsewhere", "gitdir")]) {
    const { mode } = await stat(closed);
    await chmod(closed, 0o000);
    const verdict = (await w.status(later())).get("a")?.verdict;
    await chmod(closed, mode);
    expect(verdict).toMatchObject({
      kind: "keep",
      reasons: expect.arrayContaining(["reference-unknown"]),
    });
  }
  // One on a drive that is away is locked, as Git asks for.
  await w.git(clone, "worktree", "lock", elsewhere);
  await rename(elsewhere, `${elsewhere}-away`);
  expect((await w.status(later())).get("a")?.verdict).toEqual({
    kind: "keep",
    reasons: ["reference"],
  });
  await rename(`${elsewhere}-away`, elsewhere);
  await w.git(clone, "worktree", "unlock", elsewhere);
  await w.git(clone, "worktree", "remove", elsewhere);
  expect((await w.clean(later())).deleted).toHaveLength(1);
});

test("a folder of the same disk mounted in a task is seen in the kernel's own list", async () => {
  const w = await world();
  await w.create("a");
  const proc = join(w.home, "proc");
  await mkdir(join(proc, "self"), { recursive: true });
  const inside = join(w.workshop, "a", "můj disk");
  await writeFile(
    join(proc, "self", "mountinfo"),
    `22 1 8:1 / / rw - ext4 /dev/sda1 rw\n36 22 8:1 /home/x ${inside.replaceAll(" ", "\\040")} rw - ext4 /dev/sda1 rw\n`,
  );
  expect(await mountPoints(proc)).toEqual(["/", inside]);
  // The first look keeps it already, so the later ones have nothing to spare.
  expect(await w.clean(later(), undefined, proc)).toMatchObject({
    deleted: [],
    spared: [],
  });
  expect((await w.clean(later())).deleted).toHaveLength(1);
});

test("the command obeys the Organization, shows what was deleted and takes no other period", async () => {
  const off = await world({ workshop: { clean_up: false } });
  await off.create("a");
  expect(
    JSON.parse((await off.command(["clean", "--json"], later())).stdout ?? ""),
  ).toMatchObject({ state: "off", deleted: [] });
  expect(await tasksOf(off.workshop)).toEqual(["a"]);

  const w = await world({ workshop: { idle_days: 30 } });
  // Without a workshop there is nothing to do.
  expect((await w.command(["clean"])).code).toBe(0);
  await w.create("a");
  await w.command(["clean"], later());
  expect(await tasksOf(w.workshop)).toEqual(["a"]);
  const month = Date.now() + 31 * 86_400_000;
  expect((await w.command(["clean"], month)).stdout).toContain("Deleted 1");
  const status = (await w.command(["status"], month)).stdout;
  expect(status).toContain("Deleted by the clean-up");
  expect(status).toContain("30 days");
  for (const more of [["--days", "1"], ["--existing"], ["a"]])
    expect((await w.command(["clean", ...more])).code).toBe(2);
});
