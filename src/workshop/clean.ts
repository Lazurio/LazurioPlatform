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
import { isUndisturbed } from "./scan";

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
// 5. It is renamed to say that it was decided, and deleted.
//
// A clean-up cut off in step 3 or 4 leaves `.checking-…`, which the next one
// puts back; one cut off in step 5 leaves `.removing-…`, which it finishes.

/** What was deleted. Not a copy: nothing can be restored from it. */
export type Cleaned = Readonly<{
  id: string;
  at: string;
  task: string;
  bytes: number;
  why: "merged" | "idle";
  lost: Extract<Verdict, { kind: "would-delete" }>["lost"];
}>;

export type CleanResult = Readonly<{
  kind: "workshop-clean";
  /** `busy`: another clean-up runs. `off`: the Organization turned it off. */
  state: "done" | "busy" | "off";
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

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** What the clean-up deleted here, the newest first. A line that cannot be
 * read is left out. */
export async function cleaned(
  workshop: string,
  limit = 50,
): Promise<readonly Cleaned[]> {
  const text = await readFile(join(workshop, recordFile), "utf8").catch(
    () => "",
  );
  const found: Cleaned[] = [];
  const restored = new Set<string>();
  for (const one of text.split("\n").reverse()) {
    if (found.length >= limit) break;
    try {
      const entry = JSON.parse(one) as Cleaned & { restored?: true };
      if (entry.restored === true) restored.add(entry.id);
      else if (!restored.has(entry.id) && typeof entry.task === "string")
        found.push(entry);
    } catch {}
  }
  return found;
}

const record = (workshop: string, entry: object) =>
  appendFile(join(workshop, recordFile), `${JSON.stringify(entry)}\n`, {
    mode: 0o600,
    flush: true,
  });

/** What an earlier clean-up left when it was cut off. */
async function resume(workshop: string): Promise<readonly string[]> {
  const unfinished: string[] = [];
  for (const name of await readdir(workshop)) {
    const [, phase, task, id] = asideName.exec(name) ?? [];
    if (task === undefined || id === undefined || !isTaskName(task)) continue;
    const path = join(workshop, name);
    if (!(await lstat(path)).isDirectory()) continue;
    if (phase === "removing") {
      await rm(path, { recursive: true, force: true }).catch(() =>
        unfinished.push(task),
      );
      continue;
    }
    const lock = await lockWorkshop(workshop);
    if (lock === null) {
      unfinished.push(task);
      continue;
    }
    try {
      // Another copy may have been made in its place; then it waits here.
      if (await exists(join(workshop, task))) {
        unfinished.push(task);
        continue;
      }
      await record(workshop, { id, restored: true });
      await rename(path, join(workshop, task));
    } finally {
      await lock.release();
    }
  }
  return unfinished;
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
    between?: (step: "second-look" | "aside", path: string) => Promise<void>;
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
    unfinished.push(...(await resume(workshop)));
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
      let decided: string | undefined;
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
        const registered = await registrations(host, one);
        const id = randomBytes(6).toString("hex");
        const checking = join(workshop, aside("checking", name, id));
        await rename(path, checking);
        await between?.("aside", checking);
        if (!(await isUndisturbed(checking, path, one.facts, proc))) {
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
        };
        try {
          await record(workshop, entry);
        } catch (error) {
          await rename(checking, path);
          throw error;
        }
        decided = join(workshop, aside("removing", name, id));
        await rename(checking, decided);
        for (const { path: at, commonDir } of registered)
          await git(host, commonDir, ["worktree", "remove", at]);
        deleted.push(entry);
      } finally {
        await lock.release();
      }
      await rm(decided, { recursive: true, force: true }).catch(() =>
        unfinished.push(name),
      );
    }
    return result("done");
  } finally {
    await only.release();
  }
}
