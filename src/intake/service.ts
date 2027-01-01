import { existsSync } from "node:fs";
import { mkdir, open, readFile, realpath, statfs } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  FolderOperationBusyError,
  lockDirectoryDescriptor,
} from "../folder/native-lock";
import { writeDurableFile } from "../update/durable-file";
import { botsAddress, botsDoor } from "./bots";
import { type GhRunner, spawnGh } from "./github/gh";
import {
  GithubIntake,
  type GithubIntakeStatus,
  readIntakeState,
} from "./github/intake";
import type { IntakePaths, IntakeSettings } from "./settings";
import { BotsWatch, issueTeller } from "./watch";
import { WorkRefusal } from "./work";

// One run of the intake (`lazurio intake run`, the unit's process): at most
// one in an Environment, until it is asked to end or the installed Lazurio is a
// newer one than it started from; then the service manager starts that one.

/** What `lazurio intake status` reads, written after every poll. */
export type IntakeReport = Readonly<{
  version: 1;
  at: number;
  /** The settings it runs by, which may have changed in their file since. */
  settingsDigest: string;
  /** Absent before the first poll. */
  github?: GithubIntakeStatus;
  /** Why it does not poll yet. */
  waits?: string;
}>;

export class IntakeBusyError extends Error {}

/** One intake at a time under this account, whoever starts it. The lock goes
 * with the process, however it ends. */
async function lockIntake(path: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const handle = await open(path, "a", 0o600);
  try {
    lockDirectoryDescriptor(handle.fd);
  } catch (error) {
    await handle.close();
    if (error instanceof FolderOperationBusyError)
      throw new IntakeBusyError("another intake runs in this Environment");
    throw error;
  }
  return handle;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

const write = (path: string, value: unknown) =>
  writeDurableFile(
    dirname(path),
    basename(path),
    new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`),
  );

const oldRecord = (botsData: string) => join(botsData, "github-intake.json");
const WAIT_MS = 30_000;
/** An answer that takes longer is none to somebody who waits for it. */
const WATCH_TIMEOUT_MS = 10_000;

/** The switch from the intake that ran inside Lazurio MausBot, made once and
 * only when Lazurio Bots answers in its place: as long as MausBot runs, its
 * intake may go on and its record begin or grow. What it had handled is taken
 * over and not handled again; where there never was one, the record begins
 * empty. Either way the one write of the new file is the moment of the switch:
 * before it the next start makes it again, after it the old file is never read.
 * Resolves with the number of records taken over. */
export async function makeSwitch(
  paths: IntakePaths,
  botsData: string,
): Promise<number> {
  const old = await readFile(oldRecord(botsData), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  const state =
    old === null
      ? { version: 1 as const, records: [], settled: {} }
      : readIntakeState(old);
  if (!state)
    throw new Error(
      `the record of the earlier intake in ${botsData} cannot be read; starting without it would hand all its work over again`,
    );
  await write(paths.github, { ...state, settled: {} });
  return state.records.length;
}

const freeBytes = async (path: string): Promise<number> => {
  const { bavail, bsize } = await statfs(path);
  return bavail * bsize;
};

export async function runIntake(input: {
  paths: IntakePaths;
  settings: IntakeSettings & {
    github: NonNullable<IntakeSettings["github"]>;
  };
  signal: AbortSignal;
  /** The installed entry; the run ends once it leads elsewhere than at the start. */
  entry?: string | undefined;
  log?: ((line: string) => void) | undefined;
  /** Test seams. */
  gh?: GhRunner | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  firstPollMs?: number | undefined;
  waitMs?: number | undefined;
  watchMs?: number | undefined;
  free?: ((path: string) => Promise<number>) | undefined;
}): Promise<"ended" | "newer"> {
  const { paths, settings, signal } = input;
  const log = input.log ?? ((line: string) => console.log(line));
  const started =
    input.entry === undefined
      ? null
      : await realpath(input.entry).catch(() => null);
  /** Whether the entry leads to another release than the one that runs here. */
  const replaced = async () => {
    if (started === null || input.entry === undefined) return false;
    const entry = await realpath(input.entry).catch(() => null);
    return entry !== null && entry !== started;
  };
  const report = (
    what: Omit<IntakeReport, "version" | "at" | "settingsDigest">,
  ) =>
    write(paths.status, {
      version: 1,
      at: Date.now(),
      settingsDigest: settings.digest,
      ...what,
    }).catch((error: unknown) =>
      log(`[intake] the status could not be written: ${String(error)}`),
    );
  const lock = await lockIntake(paths.lock);
  const watched = new AbortController();
  let watching: Promise<void> | undefined;
  try {
    await report({ waits: "for its first look" });
    const { work, speaks, oldestWaiting, ...runs } = botsDoor({
      source: "github",
      address: () => botsAddress(settings.botsData),
    });
    const gh = input.gh ?? spawnGh(settings.github.ghPath);
    // From the first moment: Bots that never answered are down too.
    watching = new BotsWatch({
      file: paths.watch,
      ask: () =>
        oldestWaiting(WATCH_TIMEOUT_MS).catch((error: unknown) => {
          // Before the switch another server may stand in its place, Lazurio MausBot with an intake of its own.
          if (
            error instanceof WorkRefusal &&
            error.code !== "unreachable" &&
            !existsSync(paths.github)
          )
            return null;
          throw error;
        }),
      tell: settings.alert ? issueTeller(gh, settings.alert) : undefined,
      log,
    }).run(watched.signal, input.watchMs);
    while (!existsSync(paths.github)) {
      const waits = await speaks().then(
        () => null,
        (error: Error) => error.message,
      );
      if (waits === null) {
        const taken = await makeSwitch(paths, settings.botsData);
        log(`[intake] begins with ${taken} records of an earlier intake`);
        break;
      }
      await report({ waits: `for Lazurio Bots (${waits})` });
      await pause(input.waitMs ?? WAIT_MS, signal);
      if (signal.aborted) return "ended";
      if (await replaced()) return "newer";
    }
    const { promise, resolve } = Promise.withResolvers<"ended" | "newer">();
    const intake = new GithubIntake({
      config: settings.github,
      gh,
      file: paths.github,
      work,
      ...runs,
      disk: async () => {
        for (const path of [paths.state, settings.botsData]) {
          const free = await (input.free ?? freeBytes)(path).catch(() => null);
          if (free !== null && free < settings.minFreeBytes)
            return `only ${Math.floor(free / 1024 / 1024)} MB are free on the disk, ${settings.minFreeBytes / 1024 / 1024} MB have to stay (LAZURIO_INTAKE_MIN_FREE_MB); the work waits`;
        }
        return null;
      },
      log,
      ...(input.sleep ? { sleep: input.sleep } : {}),
      polled: async (status) => {
        await report({ github: status });
        if (await replaced()) resolve("newer");
      },
    });
    if (signal.aborted) return "ended";
    signal.addEventListener("abort", () => resolve("ended"), { once: true });
    intake.start(input.firstPollMs);
    // The timer between two polls does not keep a process alive; this does.
    const alive = setInterval(() => {}, 60_000);
    try {
      return await promise;
    } finally {
      clearInterval(alive);
      intake.stop();
      // A poll under way is let finish: what it hands over is then on record.
      await intake.settled();
    }
  } finally {
    watched.abort();
    await watching;
    await lock.close();
  }
}
