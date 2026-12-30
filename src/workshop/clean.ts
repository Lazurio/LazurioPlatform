import { randomBytes } from "node:crypto";
import {
  appendFile,
  lstat,
  readdir,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { git, line, type WorkshopRun } from "./git";
import { lockClean, lockWorkshop } from "./lock";
import { type Look, type Measured, measure, measureAll } from "./measure";
import { isTaskName, type Verdict } from "./model";
import { isAbandoned, isThere, linkedWorktrees, undisturbed } from "./scan";

// The clean-up of the workshop (root decision 0242, F77), the only code that
// deletes in it. A task goes in these steps, and a doubt at any of them
// leaves it where it is:
//
// 1. The status finds that it would go.
// 2. Under the workshop's lock, which `create` takes too, everything is asked
//    once more: files, Git, GitHub, processes, units, the Chat.
// 3. It is renamed aside, so that nobody can enter it by its path, and it is
//    looked at once more: somebody inside, something mounted or changed since
//    step 2 brings it back.
// 4. The record is written; without it nothing is deleted.
// 5. It is renamed to say that it was decided and looked at again; its
//    worktrees are taken off their repositories' lists, and after a last look
//    it is deleted.
//
// A clean-up cut off in step 3 or 4 leaves `.checking-…`, which the next one
// puts back. Whatever stops step 5 leaves `.removing-…`, and the next one goes
// through the whole step again by the record: it says which worktrees they are.

/** What was deleted. Not a copy: nothing can be restored from it. */
export type Cleaned = Readonly<{
  id: string;
  at: string;
  task: string;
  bytes: number;
  why: "merged" | "idle";
  lost: Extract<Verdict, { kind: "would-delete" }>["lost"];
  /** Its worktrees and the repositories that list them. */
  worktrees: readonly Readonly<{ path: string; commonDir: string }>[];
  /** The time of its newest file; a newer one found later is somebody's. */
  newestFile: number;
}>;

export type CleanResult = Readonly<{
  kind: "workshop-clean";
  /** `busy`: another clean-up runs. `off`: the Organization turned it off. */
  state: "done" | "busy" | "off";
  /** Wholly, also what an earlier clean-up had begun. */
  deleted: readonly Cleaned[];
  /** Would have gone, and the second look found a reason to keep it. */
  spared: readonly string[];
  /** Decided and not wholly deleted; the next clean-up goes on. */
  unfinished: readonly string[];
}>;

const recordFile = ".lazurio-cleaned.jsonl";
const aside = (phase: "checking" | "removing", task: string, id: string) =>
  `.${phase}-${task}.${id}`;
const asideName = /^\.(checking|removing)-(.+)\.([0-9a-f]{12})$/;

/** The record, the newest first, without what was put back. A line that
 * cannot be read is left out. */
async function recorded(workshop: string): Promise<readonly Cleaned[]> {
  const text = await readFile(join(workshop, recordFile), "utf8").catch(
    () => "",
  );
  const found: Cleaned[] = [];
  const restored = new Set<string>();
  for (const one of text.split("\n").reverse()) {
    try {
      const entry = JSON.parse(one) as Cleaned & { restored?: true };
      if (entry.restored === true) restored.add(entry.id);
      else if (
        !restored.has(entry.id) &&
        typeof entry.task === "string" &&
        typeof entry.newestFile === "number" &&
        Array.isArray(entry.worktrees)
      )
        found.push(entry);
    } catch {}
  }
  return found;
}

/** What the clean-up deleted here lately, and the tasks it did not finish. */
export async function cleaned(
  workshop: string,
  limit = 50,
): Promise<
  Readonly<{ deleted: readonly Cleaned[]; unfinished: readonly string[] }>
> {
  const left = (await readdir(workshop))
    .map((name) => asideName.exec(name))
    .filter((match) => match !== null);
  const ids = new Set(left.map((match) => match[3]));
  return {
    deleted: (await recorded(workshop))
      .filter((one) => !ids.has(one.id))
      .slice(0, limit),
    unfinished: left.map((match) => match[2] as string).sort(),
  };
}

const record = (workshop: string, entry: object) =>
  appendFile(join(workshop, recordFile), `${JSON.stringify(entry)}\n`, {
    mode: 0o600,
    flush: true,
  });

/** Nobody uses what is left at `path`; a doubt is somebody. */
const isFree = (path: string, entry: Cleaned, proc: string | undefined) =>
  isAbandoned(path, entry.newestFile, proc).catch(() => false);

/** Takes the task's worktrees off their repositories' lists, where they hold
 * their branches, and asks whether they are off. A worktree somebody is in
 * stays on the list: without it Git no longer works there. A path where a new
 * copy lies belongs to that copy. Under the workshop's lock. */
async function unregister(
  host: WorkshopRun,
  at: string,
  entry: Cleaned,
  proc: string | undefined,
): Promise<boolean> {
  if (!(await isFree(at, entry, proc))) return false;
  let done = true;
  for (const { path, commonDir } of entry.worktrees) {
    const [copy, repository] = await Promise.all([
      isThere(path),
      isThere(commonDir),
    ]);
    // Without the repository there is no list.
    if (copy === true || repository === false) continue;
    if (copy === null || repository === null) {
      done = false;
      continue;
    }
    const listed = async () => {
      // Git leaves out what it cannot read and still answers.
      if ((await linkedWorktrees(commonDir)) === null) return true;
      const list = await git(host, commonDir, [
        "worktree",
        "list",
        "--porcelain",
      ]);
      return !list.ok || list.stdout.split("\n").includes(`worktree ${path}`);
    };
    if (!(await listed())) continue;
    await git(host, commonDir, ["worktree", "remove", path]);
    if (await listed()) done = false;
  }
  return done;
}

/** The last step, the same for a task decided now and for one an earlier
 * clean-up left. False leaves everything for the next one. */
async function finish(
  path: string,
  entry: Cleaned,
  proc: string | undefined,
): Promise<boolean> {
  try {
    if (!(await isFree(path, entry, proc))) return false;
    await rm(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/** What an earlier clean-up left when it was stopped. */
async function resume(
  host: WorkshopRun,
  workshop: string,
  proc: string | undefined,
): Promise<
  Readonly<{ deleted: readonly Cleaned[]; unfinished: readonly string[] }>
> {
  const deleted: Cleaned[] = [];
  const unfinished: string[] = [];
  const known = await recorded(workshop);
  for (const name of await readdir(workshop)) {
    const [, phase, task, id] = asideName.exec(name) ?? [];
    if (task === undefined || id === undefined || !isTaskName(task)) continue;
    const path = join(workshop, name);
    if (!(await lstat(path)).isDirectory()) continue;
    const entry = known.find((one) => one.id === id && one.task === task);
    const lock = await lockWorkshop(workshop);
    if (lock === null) {
      unfinished.push(task);
      continue;
    }
    let ready = false;
    try {
      if (phase === "removing")
        ready =
          entry !== undefined && (await unregister(host, path, entry, proc));
      // Another copy may have been made in its place; then it waits here.
      else if ((await isThere(join(workshop, task))) === false) {
        await record(workshop, { id, restored: true });
        await rename(path, join(workshop, task));
        continue;
      }
    } finally {
      await lock.release();
    }
    if (ready && entry !== undefined && (await finish(path, entry, proc)))
      deleted.push(entry);
    else unfinished.push(task);
  }
  return { deleted, unfinished };
}

/** The worktrees of a task as their repositories register them. Deleting the
 * files leaves the registration, which holds the branch. */
async function registrations(host: WorkshopRun, one: Measured) {
  const found: { path: string; commonDir: string }[] = [];
  for (const { path } of one.facts.checkouts) {
    const [gitDir, commonDir] = await Promise.all([
      line(host, path, ["rev-parse", "--absolute-git-dir"]),
      line(host, path, [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ]),
    ]);
    if (
      gitDir !== null &&
      commonDir !== null &&
      gitDir.startsWith(`${commonDir}/worktrees/`)
    )
      found.push({ path, commonDir });
  }
  return found;
}

export type CleanStep = "second-look" | "aside" | "decided" | "unlisted";

export async function cleanWorkshop(
  input: Readonly<{
    host: WorkshopRun;
    workshop: string;
    /** Everything around the tasks, read anew each time it is asked. */
    look: () => Promise<Look>;
    proc?: string | undefined;
    idleDays: number;
    now: () => number;
    /** For the tests: something happens between the steps. */
    between?: (step: CleanStep, path: string) => Promise<void>;
  }>,
): Promise<CleanResult> {
  const { host, workshop, look, proc, idleDays, now, between } = input;
  const deleted: Cleaned[] = [];
  const spared: string[] = [];
  const unfinished: string[] = [];
  const result = (state: CleanResult["state"]): CleanResult => ({
    kind: "workshop-clean",
    state,
    deleted,
    spared,
    unfinished,
  });
  const only = await lockClean(workshop);
  if (only === null) return result("busy");
  try {
    const left = await resume(host, workshop, proc);
    deleted.push(...left.deleted);
    unfinished.push(...left.unfinished);
    const places = (await readdir(workshop, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && isTaskName(entry.name))
      .map(({ name }) => ({ name, path: join(workshop, name) }));
    const first = await measureAll(places, await look(), now(), idleDays);
    for (const { name, path, verdict } of first) {
      if (verdict.kind === "keep") continue;
      const lock = await lockWorkshop(workshop);
      // Somebody is making a copy: the task waits for the next clean-up.
      if (lock === null) {
        spared.push(name);
        continue;
      }
      let decided: Readonly<{ at: string; entry: Cleaned }> | undefined;
      try {
        await between?.("second-look", path);
        const one = await measure(
          { name, path },
          await look(),
          now(),
          idleDays,
        );
        if (one === null) continue;
        if (one.verdict.kind === "keep") {
          spared.push(name);
          continue;
        }
        const worktrees = await registrations(host, one);
        const id = randomBytes(6).toString("hex");
        const checking = join(workshop, aside("checking", name, id));
        await rename(path, checking);
        await between?.("aside", checking);
        const newestFile = await undisturbed(checking, path, one.facts, proc);
        if (newestFile === null) {
          await rename(checking, path);
          spared.push(name);
          continue;
        }
        const entry: Cleaned = {
          id,
          at: new Date(now()).toISOString(),
          task: name,
          bytes: one.facts.bytes,
          why: one.verdict.why,
          lost: one.verdict.lost,
          worktrees,
          newestFile,
        };
        try {
          await record(workshop, entry);
        } catch (error) {
          await rename(checking, path);
          throw error;
        }
        const at = join(workshop, aside("removing", name, id));
        await rename(checking, at);
        await between?.("decided", at);
        if (await unregister(host, at, entry, proc)) decided = { at, entry };
        else unfinished.push(name);
      } finally {
        await lock.release();
      }
      if (decided === undefined) continue;
      await between?.("unlisted", decided.at);
      if (await finish(decided.at, decided.entry, proc))
        deleted.push(decided.entry);
      else unfinished.push(name);
    }
    return result("done");
  } finally {
    await only.release();
  }
}
