import { existsSync } from "node:fs";
import { mkdir, open, readFile, realpath } from "node:fs/promises";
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

// One run of the intake (`lazurio intake run`, the unit's process): at most
// one in an Environment, until it is asked to end or the installed Lazurio is a
// newer one than it started from; then the service manager starts that one.

/** What `lazurio intake status` reads, written after every poll. */
export type IntakeReport = Readonly<{
  version: 1;
  at: number;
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

/** The record of the intake that ran inside Lazurio MausBot, taken over once:
 * what it had handled is not handled again. Only once Lazurio Bots runs in its
 * place: as long as MausBot runs, its intake goes on and its record grows. The
 * one write of the new file is the moment of the switch. Before it the next
 * start takes the record over again; after it the old file is never read. */
export async function takeOverOldRecord(
  paths: IntakePaths,
  botsData: string,
): Promise<number | null> {
  if (existsSync(paths.github)) return null;
  const old = await readFile(oldRecord(botsData), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (old === null) return null;
  const state = readIntakeState(old);
  if (!state)
    throw new Error(
      `the record of the earlier intake in ${botsData} cannot be read; starting without it would hand all its work over again`,
    );
  await write(paths.github, { ...state, settled: {} });
  return state.records.length;
}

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
}): Promise<"ended" | "newer"> {
  const { paths, settings, signal } = input;
  const log = input.log ?? ((line: string) => console.log(line));
  const started =
    input.entry === undefined
      ? null
      : await realpath(input.entry).catch(() => null);
  const report = (what: Omit<IntakeReport, "version" | "at">) =>
    write(paths.status, { version: 1, at: Date.now(), ...what }).catch(
      (error: unknown) =>
        log(`[intake] the status could not be written: ${String(error)}`),
    );
  const lock = await lockIntake(paths.lock);
  try {
    const { work, speaks, ...runs } = botsDoor({
      source: "github",
      address: () => botsAddress(settings.botsData),
    });
    while (
      !existsSync(paths.github) &&
      existsSync(oldRecord(settings.botsData))
    ) {
      const waits = await speaks().then(
        () => null,
        (error: Error) => error.message,
      );
      if (waits === null) break;
      await report({
        waits: `for Lazurio Bots to run in place of Lazurio MausBot, whose intake keeps the record until then (${waits})`,
      });
      await pause(input.waitMs ?? WAIT_MS, signal);
      if (signal.aborted) return "ended";
    }
    const taken = await takeOverOldRecord(paths, settings.botsData);
    if (taken !== null)
      log(`[intake] took over ${taken} records of the earlier intake`);
    const { promise, resolve } = Promise.withResolvers<"ended" | "newer">();
    const intake = new GithubIntake({
      config: settings.github,
      gh: input.gh ?? spawnGh(settings.github.ghPath),
      file: paths.github,
      work,
      ...runs,
      log,
      ...(input.sleep ? { sleep: input.sleep } : {}),
      polled: async (status) => {
        await report({ github: status });
        if (started === null || input.entry === undefined) return;
        const entry = await realpath(input.entry).catch(() => null);
        if (entry !== null && entry !== started) resolve("newer");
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
    await lock.close();
  }
}
