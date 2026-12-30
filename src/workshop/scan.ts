import type { Dirent } from "node:fs";
import {
  lstat,
  readdir,
  readFile,
  readlink,
  realpath,
  stat,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Chat, ChatTask } from "./chat";
import { ask, git, line, type WorkshopRun } from "./git";
import {
  type CheckoutFacts,
  githubRepository,
  isDocument,
  isRemade,
  type TaskFacts,
  taskRecord,
  workshopName,
} from "./model";

// Reading a task's folder: never writes, never follows a symbolic link and
// never enters another file system (a company drive mounted inside).

const isAbsent = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

/** Null when it cannot be told: closed to this account, a failing disk. */
export const isThere = (path: string): Promise<boolean | null> =>
  lstat(path).then(
    () => true,
    (error: unknown) => (isAbsent(error) ? false : null),
  );

/** What cannot be asked about counts as there. */
const isPresent = async (path: string) => (await isThere(path)) !== false;

type Walked = {
  lastChange: number;
  /** The newest change of a file; deleting others beside it is none. */
  lastFile: number;
  bytes: number;
  documents: number;
  looseFiles: number;
  mounted: boolean;
  unread: boolean;
  checkouts: string[];
};

async function walk(root: string): Promise<Walked> {
  const found: Walked = {
    lastChange: 0,
    lastFile: 0,
    bytes: 0,
    documents: 0,
    looseFiles: 0,
    mounted: false,
    unread: false,
    checkouts: [],
  };
  const top = await lstat(root);
  found.lastChange = top.mtimeMs;
  // Files with more names than one: freed only when all of them are here.
  const linked = new Map<
    number,
    { seen: number; links: number; size: number }
  >();
  const pending = [{ directory: root, inCheckout: false }];
  for (;;) {
    const next = pending.pop();
    if (next === undefined) break;
    let entries: Dirent[];
    try {
      entries = await readdir(next.directory, { withFileTypes: true });
    } catch {
      found.unread = true;
      continue;
    }
    const checkout = entries.some((entry) => entry.name === ".git");
    if (checkout) found.checkouts.push(next.directory);
    const inCheckout = next.inCheckout || checkout;
    const stats = await Promise.all(
      entries.map((entry) =>
        lstat(join(next.directory, entry.name)).catch(() => null),
      ),
    );
    for (const [index, entry] of entries.entries()) {
      const stat = stats[index];
      if (stat === null || stat === undefined) {
        found.unread = true;
        continue;
      }
      if (stat.dev !== top.dev) {
        found.mounted = true;
        continue;
      }
      const path = join(next.directory, entry.name);
      // Git's own files change when somebody only looks or fetches; the
      // checkout's records are asked for below.
      const gitData = entry.name === ".git";
      if (stat.isDirectory()) {
        if (!gitData && !path.includes("/.git/"))
          found.lastChange = Math.max(found.lastChange, stat.mtimeMs);
        pending.push({ directory: path, inCheckout });
        continue;
      }
      found.lastFile = Math.max(found.lastFile, stat.mtimeMs);
      const size = stat.blocks * 512;
      if (stat.nlink > 1) {
        const known = linked.get(stat.ino);
        if (known === undefined)
          linked.set(stat.ino, { seen: 1, links: stat.nlink, size });
        else known.seen += 1;
      } else found.bytes += size;
      if (!gitData && !path.includes("/.git/"))
        found.lastChange = Math.max(found.lastChange, stat.mtimeMs);
      if (inCheckout) continue;
      if (next.directory === root && entry.name === taskRecord) continue;
      if (isDocument(entry.name)) found.documents += 1;
      else found.looseFiles += 1;
    }
  }
  for (const { seen, links, size } of linked.values())
    if (seen >= links) found.bytes += size;
  return found;
}

/** Merged pull requests of a repository by the commit they were merged
 * from, one question per repository. Null when GitHub did not answer. */
export type MergedHeads = (
  repository: string,
) => Promise<ReadonlyMap<string, number> | null>;

export function githubMergedHeads(host: WorkshopRun): MergedHeads {
  const asked = new Map<string, Promise<ReadonlyMap<string, number> | null>>();
  const read = async (repository: string) => {
    const answer = await ask(host, [
      "gh",
      "pr",
      "list",
      "--repo",
      repository,
      "--state",
      "merged",
      "--limit",
      "500",
      "--json",
      "number,headRefOid",
    ]);
    if (!answer.ok) return null;
    try {
      const rows = JSON.parse(answer.stdout) as {
        number: number;
        headRefOid: string;
      }[];
      return new Map(rows.map((row) => [row.headRefOid, row.number]));
    } catch {
      return null;
    }
  };
  return (repository) => {
    const known = asked.get(repository) ?? read(repository);
    asked.set(repository, known);
    return known;
  };
}

/** The worktrees made from a clone, by its own registrations: those that are
 * there, and the locked ones, whose drive may only be away. Null when a
 * registration cannot be read: then nobody knows what needs the clone. */
export async function linkedWorktrees(
  commonDir: string,
): Promise<readonly string[] | null> {
  const metadata = join(commonDir, "worktrees");
  const found: string[] = [];
  try {
    for (const name of await readdir(metadata)) {
      const at = join(metadata, name);
      const text = (await readFile(join(at, "gitdir"), "utf8")).trim();
      if (text === "") return null;
      // Relative where `worktree.useRelativePaths` is set.
      const path = dirname(resolve(at, text));
      if ((await isPresent(path)) || (await isPresent(join(at, "locked"))))
        found.push(path);
    }
    return found;
  } catch (error) {
    // Only a clone without the folder has none; a registration without its
    // path is one nobody can follow.
    return isAbsent(error) && !(await isPresent(metadata)) ? [] : null;
  }
}

async function checkoutFacts(
  host: WorkshopRun,
  path: string,
  mergedHeads: MergedHeads,
): Promise<
  Readonly<{
    facts: CheckoutFacts;
    lastChange: number;
    /** The worktrees of a clone, which stop working without it. */
    linked: readonly string[] | null;
  }>
> {
  const [head, branch, url, gitDir, commonDir, status, ahead] =
    await Promise.all([
      line(host, path, ["rev-parse", "--verify", "HEAD^{commit}"]),
      line(host, path, ["symbolic-ref", "--short", "-q", "HEAD"]),
      line(host, path, ["config", "--get", "remote.origin.url"]),
      line(host, path, ["rev-parse", "--absolute-git-dir"]),
      line(host, path, [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ]),
      git(host, path, [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--ignored",
      ]),
      line(host, path, ["rev-list", "--count", "HEAD", "--not", "--remotes"]),
    ]);
  let unpushed = ahead === null ? null : Number(ahead);
  let besideHead: number | null = 0;
  const linked =
    gitDir !== null && gitDir === commonDir
      ? await linkedWorktrees(commonDir)
      : [];
  // A clone goes with all its branches and stashes, a worktree only with the
  // commit it stands on: the branches stay in the primary checkout.
  if (unpushed !== null && gitDir !== null && gitDir === commonDir) {
    const [others, stashes] = await Promise.all([
      line(host, path, [
        "rev-list",
        "--count",
        "--branches",
        "--not",
        "HEAD",
        "--remotes",
      ]),
      git(host, path, ["stash", "list", "--format=%H"]),
    ]);
    besideHead =
      others === null || !stashes.ok
        ? null
        : Number(others) + stashes.stdout.split("\n").filter(Boolean).length;
    unpushed = besideHead === null ? null : unpushed + besideHead;
  }
  const entries = status.ok ? status.stdout.split("\0").filter(Boolean) : null;
  const times = await Promise.all(
    gitDir === null
      ? []
      : [join(gitDir, "logs", "HEAD"), join(gitDir, "index")].map((file) =>
          lstat(file).then(
            (stat) => stat.mtimeMs,
            () => 0,
          ),
        ),
  );
  const locked =
    gitDir !== null &&
    gitDir !== commonDir &&
    (await lstat(join(gitDir, "locked")).then(
      () => true,
      () => false,
    ));
  const repository = url === null ? null : githubRepository(url);
  const heads =
    repository === null || head === null ? null : await mergedHeads(repository);
  return {
    lastChange: Math.max(0, ...times),
    linked,
    facts: {
      path,
      repository,
      branch,
      head,
      changed:
        entries?.filter((entry) => !entry.startsWith("!! ")).length ?? null,
      ignored:
        entries?.filter(
          (entry) => entry.startsWith("!! ") && !isRemade(entry.slice(3)),
        ).length ?? null,
      unpushed,
      besideHead,
      locked,
      mergedPullRequest: (head !== null && heads?.get(head)) || null,
    },
  };
}

/** One path a running process of this account holds. */
export type HeldPath = Readonly<{ process: string; path: string }>;

/** What this account's processes stand in, run from or have open. Processes
 * that do not let themselves be read are named, not guessed at. */
export async function heldPaths(
  proc = "/proc",
): Promise<Readonly<{ held: readonly HeldPath[]; unread: readonly string[] }>> {
  const uid = process.getuid?.();
  const held: HeldPath[] = [];
  const unread: string[] = [];
  const ids = (await readdir(proc)).filter((name) => /^[0-9]+$/.test(name));
  await Promise.all(
    ids.map(async (id) => {
      const base = join(proc, id);
      try {
        if ((await lstat(base)).uid !== uid) return;
        const name = (await readFile(join(base, "comm"), "utf8")).trim();
        const label = `${name} (${id})`;
        const add = async (file: string) => {
          held.push({ process: label, path: await readlink(file) });
        };
        try {
          await add(join(base, "cwd"));
          await add(join(base, "exe")).catch(() => undefined);
          const files = await readdir(join(base, "fd"));
          await Promise.all(
            files.map((file) =>
              add(join(base, "fd", file)).catch(() => undefined),
            ),
          );
        } catch (error) {
          const { code } = error as NodeJS.ErrnoException;
          if (code === "EACCES" || code === "EPERM") unread.push(name);
        }
        // A script started by its path need not hold the file open.
        const command = await readFile(join(base, "cmdline"), "utf8");
        for (const word of command.split("\0"))
          if (word.includes("/")) held.push({ process: label, path: word });
      } catch {
        // It ended while it was being read.
      }
    }),
  );
  return { held, unread: [...new Set(unread)].sort() };
}

/** Where something is mounted. A folder of the same disk mounted inside a
 * task looks like any other of its folders, so the kernel is asked. */
export async function mountPoints(proc = "/proc"): Promise<readonly string[]> {
  const text = await readFile(join(proc, "self", "mountinfo"), "utf8");
  return text
    .split("\n")
    .map((entry) => entry.split(" ")[4])
    .filter((path) => path !== undefined)
    .map((path) =>
      path.replaceAll(/\\([0-7]{3})/g, (_, code: string) =>
        String.fromCharCode(Number.parseInt(code, 8)),
      ),
    );
}

/** A text that starts something: a user unit, a timer, the crontab. */
export type StartText = Readonly<{ name: string; text: string }>;

/** `unread` names what could not be read: then nobody knows whether it
 * refers to a task. What does not exist is an answer. */
export type Starts = Readonly<{
  texts: readonly StartText[];
  unread: readonly string[];
}>;

export async function startTexts(
  host: WorkshopRun,
  home: string,
): Promise<Starts> {
  const units = join(home, ".config", "systemd", "user");
  const texts: StartText[] = [];
  const unread: string[] = [];
  const pending = [{ at: "", linked: false }];
  for (;;) {
    const next = pending.pop();
    if (next === undefined) break;
    const { at, linked } = next;
    let entries: Dirent[];
    try {
      entries = await readdir(join(units, at), { withFileTypes: true });
    } catch (error) {
      if (!isAbsent(error)) unread.push(at === "" ? "systemd/user" : at);
      continue;
    }
    for (const entry of entries) {
      const name = join(at, entry.name);
      if (entry.isDirectory()) {
        // systemd looks one level into such a folder, so a linked one never
        // leads through the rest of the disk.
        if (!linked) pending.push({ at: name, linked });
        continue;
      }
      if (entry.isSymbolicLink()) {
        // Where a link leads is a reference too: a unit that is itself a file
        // in a task (`systemctl --user link`) need not name its own place.
        const path = join(units, name);
        try {
          const to = resolve(dirname(path), await readlink(path));
          texts.push({ name, text: to });
          texts.push({ name, text: await realpath(path) });
          if ((await stat(path)).isDirectory()) {
            // The folders systemd loads through a link; it ignores others.
            if (!linked && /\.(d|wants|requires|upholds)$/.test(name))
              pending.push({ at: name, linked: true });
            continue;
          }
        } catch (error) {
          // A link to what is gone starts nothing.
          if (!isAbsent(error)) unread.push(name);
          continue;
        }
      }
      if (!/\.(service|timer|path|socket|mount|conf)$/.test(name)) continue;
      try {
        texts.push({ name, text: await readFile(join(units, name), "utf8") });
      } catch (error) {
        // It went away while it was being read.
        if (!isAbsent(error)) unread.push(name);
      }
    }
  }
  const crontab = await ask(host, ["crontab", "-l"]);
  if (crontab.ok) texts.push({ name: "crontab", text: crontab.stdout });
  // Without a crontab the program says so (LC_ALL=C) and exits with 1.
  else if (
    crontab.missing !== true &&
    !(crontab.code === 1 && /^no crontab for /.test(crontab.detail))
  )
    unread.push("crontab");
  return {
    texts: texts.map(({ name, text }) => ({
      name,
      text: text.replaceAll(/%h|\$\{HOME\}|\$HOME|~(?=\/)/g, home),
    })),
    unread: unread.sort(),
  };
}

/** `path` is `directory` or lies in it. */
const isIn = (path: string, directory: string) =>
  path === directory || path.startsWith(`${directory}/`);

/** The path appears whole: `/a/task` is not named by `/a/task-2`, and is by
 * a sentence that ends with it. */
function names(text: string, path: string): boolean {
  for (let at = text.indexOf(path); at !== -1; at = text.indexOf(path, at + 1))
    if (
      !/^\.*[A-Za-z0-9_-]/.test(
        text.slice(at + path.length, at + path.length + 100),
      )
    )
      return true;
  return false;
}

export type Surroundings = Readonly<{
  host: WorkshopRun;
  held: readonly HeldPath[];
  starts: Starts;
  chat: Chat;
  mounts: readonly string[];
  /** The Chat's enabled scheduled tasks; null when it did not answer. */
  chatTasks: readonly ChatTask[] | null;
  mergedHeads: MergedHeads;
  /** Worktrees made before the workshop, which record no Chat. */
  existing: boolean;
}>;

/** The Chats a task's record names. Null when the record is missing or
 * cannot be understood: nobody knows whom to ask, so the task stays, whatever
 * the Chat would say. Only worktrees older than the workshop never had one. */
async function recordedThreads(
  directory: string,
  existing: boolean,
): Promise<readonly string[] | null> {
  let text: string;
  try {
    text = await readFile(join(directory, taskRecord), "utf8");
  } catch (error) {
    return existing && isAbsent(error) ? [] : null;
  }
  try {
    const { threads } = JSON.parse(text) as { threads?: unknown };
    return Array.isArray(threads) &&
      threads.every((one) => typeof one === "string")
      ? threads
      : null;
  } catch {
    return null;
  }
}

export async function taskFacts(
  directory: string,
  {
    host,
    held,
    starts,
    mergedHeads,
    chat,
    chatTasks,
    mounts,
    existing,
  }: Surroundings,
): Promise<TaskFacts> {
  const recorded = await recordedThreads(directory, existing);
  const threads = recorded ?? [];
  const states = await Promise.all(threads.map((id) => chat.thread(id)));
  const kinds = new Set(states.map((one) => one.kind));
  if (recorded === null) kinds.add("unknown");
  // A prompt may name the task from the Folder down: `workshop/<task>`.
  const short = directory.slice(
    Math.max(
      directory.lastIndexOf(`/${workshopName}/`),
      directory.indexOf("/.worktrees/"),
      0,
    ) + 1,
  );
  const real = await realpath(directory);
  const walked = await walk(directory);
  const checkouts = await Promise.all(
    walked.checkouts.map((path) => checkoutFacts(host, path, mergedHeads)),
  );
  // A worktree elsewhere needs the clone it was made from.
  const outside = [
    ...new Set(checkouts.flatMap((one) => one.linked ?? [])),
  ].filter((path) => !isIn(path, real) && !isIn(path, directory));
  return {
    lastChange: Math.max(
      walked.lastChange,
      ...checkouts.map((one) => one.lastChange),
      ...states.map((one) => one.lastChange),
    ),
    bytes: walked.bytes,
    checkouts: checkouts.map((one) => one.facts),
    documents: walked.documents,
    looseFiles: walked.looseFiles,
    processes: [
      ...new Set(
        held
          .filter(({ path }) => isIn(path, real) || isIn(path, directory))
          .map((one) => one.process),
      ),
    ].sort(),
    references: [
      ...new Set(
        starts.texts
          .filter(({ text }) => names(text, directory) || names(text, real))
          .map((one) => one.name),
      ),
      ...(chatTasks ?? [])
        .filter(
          ({ text, thread }) =>
            names(text, short) ||
            names(text, real) ||
            (thread !== null && threads.includes(thread)),
        )
        .map((one) => `chat task ${one.id}`),
      ...outside.map((path) => `worktree ${path}`),
    ].sort(),
    referencesUnread:
      starts.unread.length > 0 ||
      chatTasks === null ||
      checkouts.some((one) => one.linked === null),
    chat: kinds.has("running")
      ? "running"
      : kinds.has("unknown")
        ? "unknown"
        : kinds.has("resting")
          ? "resting"
          : "none",
    mounted: walked.mounted || mounts.some((path) => isIn(path, real)),
    unread: walked.unread,
  };
}

/** A task just renamed from `from` to `path` is as `facts` said: no process
 * went in, nothing is mounted in it and nothing changed since. Then the time
 * of its newest file, else null. */
export async function undisturbed(
  path: string,
  from: string,
  facts: TaskFacts,
  proc?: string,
): Promise<number | null> {
  const walked = await freeToDelete([path, from], proc);
  return walked !== null && walked.lastChange <= facts.lastChange
    ? walked.lastFile
    : null;
}

/** Whether what is left of a decided task still belongs to nobody: a process
 * may have gone in, a drive may be mounted, a file newer than `newestFile`
 * written. */
export async function isAbandoned(
  path: string,
  newestFile: number,
  proc?: string,
): Promise<boolean> {
  const walked = await freeToDelete([path], proc);
  return walked !== null && walked.lastFile <= newestFile;
}

/** The first of `paths` as it is on the disk, or null when anybody uses it,
 * by any of its paths, or when it could not be read whole. */
async function freeToDelete(
  paths: readonly [string, ...string[]],
  proc?: string,
): Promise<Walked | null> {
  // One after the other: while it walks, this very process holds the folders,
  // and would be taken for somebody who uses them.
  const walked = await walk(paths[0]);
  const [{ held }, mounts] = await Promise.all([
    heldPaths(proc),
    mountPoints(proc),
  ]);
  const inside = (one: string) => paths.some((path) => isIn(one, path));
  return walked.mounted ||
    walked.unread ||
    held.some((one) => inside(one.path)) ||
    mounts.some(inside)
    ? null
    : walked;
}
