import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { compareVersions } from "./organization-tools";
import { safeTail } from "./redact";
import type { ToolRunner } from "./status";

// The Environment's one Bun, `~/.local/bin/bun` (root decision 0267): every
// App here is prepared, built and run with it, and `lazurio update` keeps it
// at least at the version the active Lazurio release carries, without asking.
// It is never lowered: a newer Bun of the user's stays.

/** The Bun a release carries: the one its executable was compiled with, which
 * the build holds to its own `packageManager` (`scripts/build-candidate.ts`). */
export const carriedBun: string = Bun.version;

/** What became of the Environment's Bun. After `failed` the Apps run on what
 * is there: `version`, or null when none runs. */
export type BunMove = Readonly<
  | { result: "current"; version: string }
  | { result: "installed"; version: string }
  | { result: "updated"; from: string; version: string }
  | {
      result: "failed";
      wanted: string;
      version: string | null;
      reason: "not-answering" | "install-failed" | "not-placed";
      detail?: string;
    }
>;

const installTimeoutMs = 10 * 60_000;
const versionTimeoutMs = 30_000;

// Bun's official installer for an exact version (https://bun.sh/docs/installation),
// fetched to a private file first, so a failed download runs no half script.
const installer =
  'set -eu; curl --proto "=https" --tlsv1.2 -fsSL https://bun.sh/install -o "$HOME/install.sh"; bash "$HOME/install.sh" "$1"';

export async function moveEnvironmentBun(input: {
  home: string;
  path: string | undefined;
  /** The proxy and certificate variables of this process (#479). */
  network: Readonly<Record<string, string>>;
  wanted: string;
  run: ToolRunner;
}): Promise<BunMove> {
  const { home, wanted, run } = input;
  const entry = join(home, ".local", "bin", "bun");
  const environment = (own: string) => ({
    ...input.network,
    PATH: input.path ?? "/usr/bin:/bin",
    HOME: own,
    LC_ALL: "C",
  });
  // Null: none that runs. A prerelease counts as its version.
  const versionAt = async (program: string) => {
    try {
      const answer = await run(
        [program, "--version"],
        versionTimeoutMs,
        environment(home),
        { cwd: home },
      );
      if (answer === "timeout") return answer;
      return answer.exitCode === 0
        ? (/^\d+\.\d+\.\d+/.exec(answer.stdout)?.[0] ?? null)
        : null;
    } catch {
      return null;
    }
  };
  const found = await versionAt(entry);
  const failed = (
    reason: Extract<BunMove, { result: "failed" }>["reason"],
    output = "",
  ): BunMove => {
    const detail = safeTail(output);
    return Object.freeze({
      result: "failed" as const,
      wanted,
      version: found === "timeout" ? null : found,
      reason,
      ...(detail === "" ? {} : { detail }),
    });
  };
  // Which version it is cannot be told, so neither whether this lowers it.
  if (found === "timeout") return failed("not-answering");
  if (found !== null && compareVersions(found, wanted) >= 0)
    return Object.freeze({ result: "current" as const, version: found });

  let staging: string | undefined;
  try {
    // The standard path itself, or the installer's own copy it links to.
    // Anything else it links to is someone else's and stays as it is.
    const real = await realpath(entry).catch(() => null);
    const target =
      real === join(await realpath(home), ".bun", "bin", "bun") ? real : entry;
    await mkdir(dirname(target), { recursive: true });
    // Beside the target, so the verified program is renamed over the old one
    // at once. The installer keeps its home there and finds no shell profile.
    staging = await mkdtemp(join(dirname(target), ".lazurio-bun-"));
    const installed = await run(
      ["/bin/sh", "-c", installer, "sh", `bun-v${wanted}`],
      installTimeoutMs,
      { ...environment(staging), BUN_INSTALL: staging, SHELL: "/bin/sh" },
      { cwd: staging },
    );
    const program = join(staging, "bin", "bun");
    if (installed === "timeout") return failed("install-failed", "timeout");
    if (installed.exitCode !== 0 || (await versionAt(program)) !== wanted)
      return failed(
        "install-failed",
        `${installed.stdout}\n${installed.stderr}`,
      );
    await rename(program, target);
    const bunx = join(dirname(target), "bunx");
    if ((await lstat(bunx).catch(() => null)) === null)
      await symlink("bun", bunx).catch(() => undefined);
    return Object.freeze(
      found === null
        ? { result: "installed" as const, version: wanted }
        : { result: "updated" as const, from: found, version: wanted },
    );
  } catch (error) {
    return failed("not-placed", (error as NodeJS.ErrnoException).code ?? "");
  } finally {
    if (staging !== undefined)
      await rm(staging, { recursive: true, force: true }).catch(
        () => undefined,
      );
  }
}

/** Where Lazurio kept the versions Apps pinned before root decision 0267. */
export const formerBunCache = (home: string) =>
  join(home, ".local", "share", "lazurio", "runtimes", "bun");

/** Removes that cache and its locks once no process runs from it. */
export async function removeFormerBunCache(
  home: string,
  proc = "/proc",
): Promise<void> {
  const cache = formerBunCache(home);
  if ((await lstat(cache).catch(() => null)) !== null) {
    const inside = `${await realpath(cache)}/`;
    for (const pid of await readdir(proc)) {
      if (!/^\d+$/.test(pid)) continue;
      // Another account's process, or one that has just ended.
      const program = await readlink(join(proc, pid, "exe")).catch(() => "");
      if (program.startsWith(inside)) return;
    }
    await rm(cache, { recursive: true, force: true });
  }
  await rm(`${cache}.locks`, { recursive: true, force: true });
}
