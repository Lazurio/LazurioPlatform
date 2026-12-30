import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { ask, git, type WorkshopRun } from "../workshop/git";

/** One file of the declared folder at a commit. */
export type Entry = Readonly<{
  path: string;
  oid: string;
  executable: boolean;
}>;

const maxFiles = 500;
const maxBytes = 50 * 1024 * 1024;

/** The files of `path` at `commit`; null where Git has no such folder there,
 * `unsupported` for a link, a submodule or more than a service should be. */
export async function entriesAt(
  host: WorkshopRun,
  checkout: string,
  commit: string,
  path: string,
): Promise<readonly Entry[] | "unsupported" | null> {
  const list = await git(host, checkout, [
    "ls-tree",
    "-r",
    "-z",
    "-l",
    "--full-tree",
    `${commit}:${path}`,
  ]);
  if (!list.ok) return null;
  const entries: Entry[] = [];
  let bytes = 0;
  for (const row of list.stdout.split("\0")) {
    if (row === "") continue;
    const parts = /^(\d+) (\w+) ([0-9a-f]+) +(\d+|-)\t([\s\S]+)$/.exec(row);
    if (parts === null) return "unsupported";
    const [, mode, , oid = "", size, file = ""] = parts;
    if (mode !== "100644" && mode !== "100755") return "unsupported";
    bytes += Number(size);
    entries.push({ path: file, oid, executable: mode === "100755" });
  }
  return entries.length > maxFiles || bytes > maxBytes
    ? "unsupported"
    : entries;
}

/** Whether the folder holds exactly these files, byte for byte. */
export async function copyState(
  directory: string,
  entries: readonly Entry[],
): Promise<"same" | "missing" | "changed"> {
  const expected = new Map(entries.map((one) => [one.path, one]));
  async function same(inside: string): Promise<boolean> {
    const items = await readdir(join(directory, inside), {
      withFileTypes: true,
    });
    for (const item of items) {
      const path = inside === "" ? item.name : `${inside}/${item.name}`;
      if (item.isDirectory()) {
        if (!(await same(path))) return false;
        continue;
      }
      const entry = expected.get(path);
      if (entry === undefined || !item.isFile()) return false;
      const file = join(directory, path);
      const [bytes, stat] = await Promise.all([readFile(file), lstat(file)]);
      const oid = createHash(entry.oid.length === 64 ? "sha256" : "sha1")
        .update(`blob ${bytes.length}\0`)
        .update(bytes)
        .digest("hex");
      if (oid !== entry.oid || ((stat.mode & 0o100) !== 0) !== entry.executable)
        return false;
      expected.delete(path);
    }
    return true;
  }
  try {
    if (!(await lstat(directory)).isDirectory()) return "changed";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw error;
  }
  return (await same("")) && expected.size === 0 ? "same" : "changed";
}

async function setModes(directory: string, writable: boolean): Promise<void> {
  // A folder has to be writable before anything in it is taken away.
  if (writable) await chmod(directory, 0o700);
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) await setModes(path, writable);
    else if (!writable && item.isFile())
      await chmod(path, (await lstat(path)).mode & 0o100 ? 0o500 : 0o400);
  }
  if (!writable) await chmod(directory, 0o500);
}

export async function removeCopy(directory: string): Promise<void> {
  try {
    await setModes(directory, true);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await rm(directory, { recursive: true, force: true });
}

/** The folder at `commit`, written to `staged`, which does not exist yet, and
 * read-only: a service that keeps its data in its own folder fails on its
 * first run instead of losing them at the next installation. False when Git
 * did not give the committed bytes; what was written then stays for the
 * caller, who knows that it is his. */
export async function stageCopy(
  host: WorkshopRun,
  source: Readonly<{ checkout: string; commit: string; path: string }>,
  entries: readonly Entry[],
  staged: string,
): Promise<boolean> {
  const archive = `${staged}.tar`;
  await mkdir(staged, { mode: 0o700 });
  const packed = await git(host, source.checkout, [
    "archive",
    "--format=tar",
    `--output=${archive}`,
    `${source.commit}:${source.path}`,
  ]);
  if (!packed.ok) return false;
  const unpacked = await ask(host, ["tar", "-xf", archive, "-C", staged]);
  if (!unpacked.ok) return false;
  await rm(archive, { force: true });
  // Attributes and line-ending settings can change what Git writes out.
  if ((await copyState(staged, entries)) !== "same") return false;
  await setModes(staged, false);
  return true;
}
