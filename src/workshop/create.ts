import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { basename, join } from "node:path";
import { isBranchName } from "../content/git";
import { git, line, type WorkshopRun } from "./git";
import { lockWorkshop } from "./lock";
import {
  isTaskName,
  taskRecord,
  taskSchema,
  workshopMarker,
  workshopName,
  workshopSchema,
} from "./model";

export type CreateRefusal =
  | "task-invalid"
  | "branch-invalid"
  | "not-primary-checkout"
  | "outside-folder"
  | "workshop-not-ours"
  | "place-taken"
  | "remote-unavailable"
  | "workshop-busy"
  | "git-failed";

export type CreateResult =
  | Readonly<{
      kind: "workshop-copy";
      path: string;
      branch: string;
      /** `new` from the default branch, `github` continues the branch
       * there, `local` continues commits GitHub does not have, `present`
       * was here already. */
      from: "new" | "github" | "local" | "present";
    }>
  | Readonly<{
      kind: "blocked";
      reason: CreateRefusal;
      detail?: string | undefined;
    }>;

const blocked = (reason: CreateRefusal, detail?: string): CreateResult => ({
  kind: "blocked",
  reason,
  ...(detail === undefined || detail === "" ? {} : { detail }),
});

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** A real directory of this account that nobody else may write. */
async function ownDirectory(path: string): Promise<boolean> {
  try {
    const stat = await lstat(path);
    return (
      stat.isDirectory() &&
      stat.uid === process.getuid?.() &&
      (stat.mode & 0o022) === 0
    );
  } catch {
    return false;
  }
}

/** The workshop of this Folder, if Lazurio created it. */
export async function openWorkshop(folder: string): Promise<string | null> {
  const path = join(folder, workshopName);
  if (!(await ownDirectory(path))) return null;
  try {
    const marker = JSON.parse(
      await readFile(join(path, workshopMarker), "utf8"),
    ) as { schema?: unknown };
    return marker.schema === workshopSchema ? path : null;
  } catch {
    return null;
  }
}

async function ensureWorkshop(folder: string): Promise<string | null> {
  const present = await openWorkshop(folder);
  if (present !== null) return present;
  const path = join(folder, workshopName);
  if (await exists(path)) return null;
  // Made beside its place and moved there whole, so that no other create
  // ever sees a workshop without its marker.
  const made = await mkdtemp(join(folder, ".workshop-"));
  await writeFile(
    join(made, workshopMarker),
    `${JSON.stringify({ schema: workshopSchema })}\n`,
    { flag: "wx", mode: 0o600 },
  );
  try {
    await rename(made, path);
  } catch {
    await rm(made, { recursive: true, force: true });
  }
  return openWorkshop(folder);
}

/** Adds the Chat to the task's record, so that a later clean-up can ask
 * whether it is running. Written before the first copy is made, so that an
 * interrupted create never leaves a copy without it. A task whose record is
 * damaged or gone stays that way: a new one would hide that an earlier Chat
 * is not known, and without it the clean-up keeps the task. */
async function recordTask(
  directory: string,
  thread: string | undefined,
): Promise<void> {
  const file = join(directory, taskRecord);
  let threads: string[] = [];
  if ((await readdir(directory)).length > 0) {
    try {
      const known = JSON.parse(await readFile(file, "utf8")) as {
        threads?: unknown;
      };
      if (
        !Array.isArray(known.threads) ||
        !known.threads.every((one) => typeof one === "string")
      )
        return;
      threads = known.threads;
    } catch {
      return;
    }
  }
  if (thread !== undefined && !threads.includes(thread)) threads.push(thread);
  await writeFile(
    file,
    `${JSON.stringify({ schema: taskSchema, threads })}\n`,
    { mode: 0o600 },
  );
}

/** A working copy of `checkout` in the task's folder of the workshop: a
 * worktree on the branch, continued from GitHub when it is there. It never
 * resets, forces or moves a branch that holds commits GitHub lacks. */
export async function createCopy(
  host: WorkshopRun,
  request: Readonly<{
    folder: string;
    checkout: string;
    task: string;
    branch?: string | undefined;
    thread?: string | undefined;
  }>,
): Promise<CreateResult> {
  const { task } = request;
  const branch = request.branch ?? `agent/${task}`;
  if (!isTaskName(task)) return blocked("task-invalid");
  if (!isBranchName(branch)) return blocked("branch-invalid");
  let checkout: string;
  let folder: string;
  try {
    folder = await realpath(request.folder);
    checkout = await realpath(request.checkout);
  } catch {
    return blocked("not-primary-checkout");
  }
  if (!checkout.startsWith(`${folder}/`)) return blocked("outside-folder");
  const [top, gitDir, commonDir] = await Promise.all([
    line(host, checkout, ["rev-parse", "--show-toplevel"]),
    line(host, checkout, ["rev-parse", "--absolute-git-dir"]),
    line(host, checkout, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]),
  ]);
  // Asking for the top guards against a directory that only lies inside
  // another repository: its worktree would be of the wrong one.
  if (top !== checkout || gitDir === null || gitDir !== commonDir)
    return blocked("not-primary-checkout");

  const workshop = await ensureWorkshop(folder);
  if (workshop === null) return blocked("workshop-not-ours");
  const directory = join(workshop, task);
  const path = join(directory, basename(checkout));
  const fetch = () =>
    git(host, checkout, ["fetch", "--quiet", "origin"], 180_000);
  // GitHub is asked before the lock, so that nobody waits for it.
  let fetched = (await exists(path)) ? null : await fetch();
  if (fetched !== null && !fetched.ok)
    return blocked("remote-unavailable", fetched.detail);
  // The clean-up holds the lock while it decides about one task.
  const lock = await lockWorkshop(workshop, 240_000);
  if (lock === null) return blocked("workshop-busy");
  try {
    return await place();
  } finally {
    await lock.release();
  }

  async function place(): Promise<CreateResult> {
    if (await exists(path)) {
      const [common, current] = await Promise.all([
        line(host, path, [
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ]),
        line(host, path, ["symbolic-ref", "--short", "-q", "HEAD"]),
      ]);
      if (common !== commonDir || current !== branch)
        return blocked("place-taken");
      await recordTask(directory, request.thread);
      return { kind: "workshop-copy", path, branch, from: "present" };
    }

    // It was here before the lock and is gone now.
    fetched ??= await fetch();
    if (!fetched.ok) return blocked("remote-unavailable", fetched.detail);
    const refAt = (ref: string) =>
      line(host, checkout, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
    const [local, remote] = await Promise.all([
      refAt(`refs/heads/${branch}`),
      refAt(`refs/remotes/origin/${branch}`),
    ]);

    // A copy deleted by hand leaves its registration behind, which holds the
    // branch. Only the registration of this very path is taken away.
    const list = await git(host, checkout, ["worktree", "list", "--porcelain"]);
    if (list.ok && list.stdout.split("\n").includes(`worktree ${path}`))
      await git(host, checkout, ["worktree", "remove", path]);

    let from: "new" | "github" | "local";
    let args: string[];
    if (local === null && remote !== null) {
      from = "github";
      args = ["--track", "-b", branch, path, `origin/${branch}`];
    } else if (local !== null) {
      from = local === remote ? "github" : "local";
      args = [path, branch];
    } else {
      from = "new";
      const symref = await git(host, checkout, [
        "ls-remote",
        "--symref",
        "origin",
        "HEAD",
      ]);
      const base = symref.ok
        ? /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(symref.stdout)?.[1]
        : undefined;
      if (base === undefined) return blocked("remote-unavailable");
      args = ["--no-track", "-b", branch, path, `origin/${base}`];
    }
    const made = await mkdir(directory, { mode: 0o700 }).then(
      () => true,
      () => false,
    );
    if (!(await ownDirectory(directory))) return blocked("place-taken");
    await recordTask(directory, request.thread);
    const added = await git(
      host,
      checkout,
      ["worktree", "add", "--quiet", ...args],
      180_000,
    );
    if (!added.ok) {
      // Only what this call made. A record that was here may name a Chat of an
      // interrupted create, and a folder with work in it stays.
      if (
        made &&
        (await readdir(directory)).every((name) => name === taskRecord)
      ) {
        await rm(join(directory, taskRecord), { force: true });
        await rmdir(directory).catch(() => undefined);
      }
      return blocked("git-failed", added.detail);
    }
    // A branch left behind GitHub catches up; one with own commits stays.
    if (local !== null && remote !== null && local !== remote) {
      const forward = await git(host, path, [
        "merge",
        "--quiet",
        "--ff-only",
        `origin/${branch}`,
      ]);
      if (
        forward.ok &&
        (await line(host, path, ["rev-parse", "HEAD"])) === remote
      )
        from = "github";
    }
    return { kind: "workshop-copy", path, branch, from };
  }
}
