import { afterEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { cleaned } from "../src/workshop/clean";
import { lockClean, lockWorkshop } from "../src/workshop/lock";
import { mountPoints } from "../src/workshop/scan";
import { later, removeWorlds, soon, world } from "./fixtures/workshop-world";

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
  expect((await cleaned(w.workshop)).map((one) => one.task)).toEqual([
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
    for (const child of children.splice(0)) {
      const ended = new Promise((done) => child.once("exit", done));
      child.kill("SIGKILL");
      await ended;
    }
    w.threads.clear();
    w.setChatTasks([]);
    await rm(file, { force: true });
  }
  expect(await cleaned(w.workshop)).toEqual([]);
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

test("without its record nothing is deleted", async () => {
  const w = await world();
  await w.create("a");
  await mkdir(join(w.workshop, ".lazurio-cleaned.jsonl"));
  await expect(w.clean(later())).rejects.toThrow();
  expect(await tasksOf(w.workshop)).toEqual(["a"]);
  expect(await asideOf(w.workshop)).toEqual([]);
});

test("a clean-up that was cut off is finished or taken back", async () => {
  const w = await world();
  const id = "0123456789ab";
  await w.create("a");
  await w.create("b");
  await w.create("c");
  // Cut off before it was decided: back at its place, and judged anew.
  await rename(join(w.workshop, "a"), join(w.workshop, `.checking-a.${id}`));
  // Cut off while it was being deleted.
  await rename(join(w.workshop, "b"), join(w.workshop, `.removing-b.${id}`));
  // A new copy lies at its place: neither is touched.
  await rename(join(w.workshop, "c"), join(w.workshop, `.checking-c.${id}`));
  await mkdir(join(w.workshop, "c"));
  // Only what the clean-up names this way is its own.
  await mkdir(join(w.workshop, ".removing-mine"));
  const result = await w.clean(soon());
  expect(result).toMatchObject({ deleted: [], unfinished: ["c"] });
  expect(await tasksOf(w.workshop)).toEqual(["a", "c"]);
  expect((await asideOf(w.workshop)).sort()).toEqual([
    `.checking-c.${id}`,
    ".removing-mine",
  ]);
  await w.git(join(w.workshop, "a", "forecast"), "status");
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
