import { readdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { processStart } from "../browser/contract/node";
import { layout, readSelector } from "./layout";
import { type ConvergedUnits, convergeUnits } from "./update";

/** A release's own unit texts reach the Environment with the update that
 * brings the release (#1446). `lazurio update` converges the units after the
 * switch, but that process is still the version being replaced and writes the
 * texts of that version. Every update restarts the supervised Launchpad, so
 * the new version is there: its Launchpad waits until the updater has ended
 * and then converges the same units itself. It works with any older updater,
 * which does not have to know about it.
 *
 * The updater is the process that holds the update lock while it waits for
 * this Launchpad's health. A Launchpad that starts for another reason finds
 * nobody there and does nothing. `lazurio install` holds the same lock, but it
 * is run by the version it installs, so its texts are right already. */
export type Updater = Readonly<{ pid: number; start: number }>;

type Base = Readonly<{
  base: string;
  /** The version of this process. */
  version: string;
  proc?: string;
}>;

/** The process that is updating to this version now; null when there is none
 * or it cannot be told. Asked before the Launchpad answers its health, while
 * the updater certainly holds the lock. The candidate's probe runs before the
 * switch, so the selector does not name its version. */
export async function runningUpdater(input: Base): Promise<Updater | null> {
  const proc = input.proc ?? "/proc";
  try {
    if ((await readSelector(input.base)) !== input.version) return null;
    const lock = await realpath(layout(input.base).lock);
    const inode = (await stat(lock)).ino;
    // `<n>: FLOCK  ADVISORY  WRITE <pid> <major>:<minor>:<inode> 0 EOF`; the
    // device is not compared, some filesystems report another one there.
    const holders = (await readFile(join(proc, "locks"), "utf8"))
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter(
        (field) =>
          field[1] === "FLOCK" && field[5]?.split(":")[2] === String(inode),
      )
      .map((field) => Number(field[4]));
    for (const pid of holders) {
      if (pid === process.pid) continue;
      const start = processStart(pid, proc);
      // An inode number repeats on another filesystem: the holder is the
      // process that has this very file open.
      if (
        start !== null &&
        (await readFile(join(proc, String(pid), "cmdline"), "utf8"))
          .split("\0")
          .includes("update") &&
        (await hasOpen(join(proc, String(pid)), lock))
      )
        return Object.freeze({ pid, start });
    }
  } catch {
    // Not Linux, no lock file yet, or nothing to read: as before, the next
    // `lazurio update` brings the units.
  }
  return null;
}

async function hasOpen(directory: string, file: string): Promise<boolean> {
  const open = await readdir(join(directory, "fd")).catch(() => []);
  for (const name of open)
    if ((await readlink(join(directory, "fd", name)).catch(() => "")) === file)
      return true;
  return false;
}

/** `lazurio update` ends within seconds of the Launchpad's health; its Folder
 * refresh may take two minutes. */
const updaterEndMs = 10 * 60_000;

/** After the updater ended: the units as this version writes them. Null when
 * the updater still runs at the deadline, or when another version is active
 * by then, whose own Launchpad does it. */
export async function convergeAfterUpdater(
  input: Base &
    Readonly<{
      updater: Updater;
      units: Parameters<typeof convergeUnits>[0];
      closing?: () => boolean;
      deadlineMs?: number;
      pollMs?: number;
    }>,
): Promise<ConvergedUnits | null> {
  const { updater, proc } = input;
  const deadline = performance.now() + (input.deadlineMs ?? updaterEndMs);
  while (processStart(updater.pid, proc) === updater.start) {
    if (performance.now() >= deadline || input.closing?.()) return null;
    await Bun.sleep(input.pollMs ?? 500);
  }
  if (
    input.closing?.() ||
    (await readSelector(input.base).catch(() => null)) !== input.version
  )
    return null;
  return convergeUnits(input.units);
}
