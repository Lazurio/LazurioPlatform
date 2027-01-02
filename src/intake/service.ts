import { existsSync } from "node:fs";
import { mkdir, open, readFile, realpath, statfs } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  FolderOperationBusyError,
  lockDirectoryDescriptor,
} from "../folder/native-lock";
import { writeDurableFile } from "../update/durable-file";
import { botsAddress, botsDoor, mausbotAddress } from "./bots";
import { type GhRunner, spawnGh } from "./github/gh";
import {
  GithubIntake,
  type GithubIntakeStatus,
  readIntakeState,
} from "./github/intake";
import type { IntakePaths, IntakeSettings } from "./settings";
import { BotsWatch, issueTeller } from "./watch";
import { loadGroupMap } from "./whatsapp/config";
import { type GroupDoor, sourceOf, WhatsappIntake } from "./whatsapp/intake";
import { emptyWhatsappState, readWhatsappState } from "./whatsapp/state";
import type { WhatsappIntakeStatus } from "./whatsapp/status";
import { spawnWacli, type Wacli } from "./whatsapp/wacli";
import { WorkRefusal } from "./work";

// One run of the intake (`lazurio intake run`, the unit's process): at most
// one in an Environment, until it is asked to end or the installed Lazurio is a
// newer one than it started from; then the service manager starts that one.

/** What `lazurio intake status` reads, written after every poll. */
export type IntakeReport = Readonly<{
  version: 1;
  /** When GitHub was last polled; without that intake, when this was written. */
  at: number;
  /** The settings it runs by, which may have changed in their file since. */
  settingsDigest: string;
  /** Absent before the first poll. */
  github?: GithubIntakeStatus;
  whatsapp?: WhatsappIntakeStatus;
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

const WAIT_MS = 30_000;
/** An answer that takes longer is none to somebody who waits for it. */
const WATCH_TIMEOUT_MS = 10_000;

/** What each intake kept inside Lazurio MausBot, in the bots' data folder, and how this one begins from it. */
const EARLIER = {
  github: {
    file: "github-intake.json",
    begin(old: string | null) {
      const state =
        old === null
          ? { version: 1 as const, records: [], settled: {} }
          : readIntakeState(old);
      return (
        state && {
          state: { ...state, settled: {} },
          taken: state.records.length,
        }
      );
    },
  },
  whatsapp: {
    file: "whatsapp-intake.json",
    begin(old: string | null) {
      const state =
        old === null ? emptyWhatsappState(Date.now()) : readWhatsappState(old);
      return state && { state, taken: state.ledger.length };
    },
  },
} as const;
type Kind = keyof typeof EARLIER;

/** The switch from an intake that ran inside Lazurio MausBot, made once and
 * only when Lazurio Bots answers in its place: as long as MausBot runs, its
 * intake may go on and its record begin or grow. What it had handled is taken
 * over and not handled again; where there never was one, the record begins
 * empty. Either way the one write of the new file is the moment of the switch:
 * before it the next start makes it again, after it the old file is never read.
 * Resolves with the number of records taken over. */
export async function makeSwitch(
  paths: IntakePaths,
  botsData: string,
  kind: Kind = "github",
): Promise<number> {
  const old = await readFile(join(botsData, EARLIER[kind].file), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  const begun = EARLIER[kind].begin(old);
  if (!begun)
    throw new Error(
      `the record of the earlier intake in ${botsData} (${EARLIER[kind].file}) cannot be read; starting without it would ${kind === "github" ? "hand all its work over again" : "forget a STOP and answer messages again"}`,
    );
  await write(paths[kind], begun.state);
  return begun.taken;
}

const freeBytes = async (path: string): Promise<number> => {
  const { bavail, bsize } = await statfs(path);
  return bavail * bsize;
};

/** How often a running intake writes how its WhatsApp part stands. */
const REPORT_EVERY_MS = 30_000;

export async function runIntake(input: {
  paths: IntakePaths;
  settings: IntakeSettings;
  signal: AbortSignal;
  /** The installed entry; the run ends once it leads elsewhere than at the start. */
  entry?: string | undefined;
  log?: ((line: string) => void) | undefined;
  /** Test seams. */
  gh?: GhRunner | undefined;
  wacli?: Wacli | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  firstPollMs?: number | undefined;
  waitMs?: number | undefined;
  watchMs?: number | undefined;
  reportMs?: number | undefined;
  mausbot?: (() => Promise<string | null>) | undefined;
  free?: ((path: string) => Promise<number>) | undefined;
}): Promise<"ended" | "newer"> {
  const { paths, settings, signal } = input;
  const { github, whatsapp } = settings;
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
  let told: Omit<IntakeReport, "version" | "settingsDigest"> = { at: 0 };
  let writing: Promise<unknown> = Promise.resolve();
  /** One write after another: both intakes tell of themselves in one file. */
  const report = (what: Partial<typeof told>) => {
    told = { ...told, ...what };
    const { waits: _, ...rest } = told;
    const now = {
      version: 1,
      settingsDigest: settings.digest,
      ...rest,
      ...(what.waits ? { waits: what.waits } : {}),
      at: told.at || Date.now(),
    };
    writing = writing
      .then(() => write(paths.status, now))
      .catch((error: unknown) =>
        log(`[intake] the status could not be written: ${String(error)}`),
      );
    return writing;
  };
  const doorOf = (source: string) =>
    botsDoor({
      source,
      address: () => botsAddress(settings.botsData),
      mausbot: input.mausbot ?? mausbotAddress,
    });
  const disk = async () => {
    for (const path of [paths.state, settings.botsData]) {
      const free = await (input.free ?? freeBytes)(path).catch(() => null);
      if (free !== null && free < settings.minFreeBytes)
        return `only ${Math.floor(free / 1024 / 1024)} MB are free on the disk, ${settings.minFreeBytes / 1024 / 1024} MB have to stay (LAZURIO_INTAKE_MIN_FREE_MB); the work waits`;
    }
    return null;
  };
  const lock = await lockIntake(paths.lock);
  const watched = new AbortController();
  let watching: Promise<void> | undefined;
  try {
    await report({ waits: "for its first look" });
    const githubDoor = doorOf("github");
    const groupDoors = new Map<string, ReturnType<typeof doorOf>>();
    const groupDoor = (source: string) => {
      const door = groupDoors.get(source) ?? doorOf(source);
      groupDoors.set(source, door);
      return door;
    };
    const on = [
      ...(github ? (["github"] as const) : []),
      ...(whatsapp ? (["whatsapp"] as const) : []),
    ];
    const notYet = () => on.filter((kind) => !existsSync(paths[kind]));
    const gh = input.gh ?? spawnGh(github?.ghPath);
    // From the first moment: Bots that never answered are down too.
    watching = new BotsWatch({
      file: paths.watch,
      ask: async () => {
        // Before the switch Lazurio MausBot may stand in their place.
        const mausbotMay = notYet().length > 0;
        const doors = [...(github ? [githubDoor] : []), ...groupDoors.values()];
        const oldest = await Promise.all(
          (doors.length ? doors : [githubDoor]).map((door) =>
            door.oldestWaiting(WATCH_TIMEOUT_MS, mausbotMay),
          ),
        );
        if (oldest.includes(null)) return null;
        const waiting = oldest.filter((at) => typeof at === "number");
        return waiting.length ? Math.min(...waiting) : undefined;
      },
      tell: settings.alert ? issueTeller(gh, settings.alert) : undefined,
      log,
    }).run(watched.signal, input.watchMs);
    while (notYet().length) {
      const waits = await githubDoor.speaks().then(
        () => null,
        (error: Error) => error.message,
      );
      if (waits === null) {
        for (const kind of notYet()) {
          const taken = await makeSwitch(paths, settings.botsData, kind);
          log(
            `[intake] ${kind} begins with ${taken} records of an earlier intake`,
          );
        }
        break;
      }
      await report({ waits: `for Lazurio Bots (${waits})` });
      await pause(input.waitMs ?? WAIT_MS, signal);
      if (signal.aborted) return "ended";
      if (await replaced()) return "newer";
    }
    if (signal.aborted) return "ended";
    const { promise, resolve } = Promise.withResolvers<"ended" | "newer">();
    signal.addEventListener("abort", () => resolve("ended"), { once: true });
    const stops: Array<() => Promise<void>> = [];
    // The timers of an intake do not keep a process alive; this does.
    const alive = setInterval(() => {}, 60_000);
    try {
      if (whatsapp) {
        const intake = new WhatsappIntake({
          config: whatsapp,
          map: loadGroupMap(whatsapp.groupsFile),
          wacli:
            input.wacli ??
            spawnWacli({
              ...(whatsapp.wacliPath ? { bin: whatsapp.wacliPath } : {}),
              ...(whatsapp.store ? { store: whatsapp.store } : {}),
              maxDbSize: whatsapp.maxDbSize,
            }),
          file: paths.whatsapp,
          door: (source): GroupDoor => {
            const door = groupDoor(source);
            return {
              ...door,
              work: {
                ...door.work,
                open: async (wanted) => {
                  const low = await disk();
                  if (low) throw new WorkRefusal("busy", low);
                  return door.work.open(wanted);
                },
              },
            };
          },
          log,
        });
        for (const { key } of intake.status().groups) groupDoor(sourceOf(key));
        const tell = async () => {
          await report({ whatsapp: intake.status() });
          if (await replaced()) resolve("newer");
        };
        const telling = setInterval(
          () => void tell(),
          input.reportMs ?? REPORT_EVERY_MS,
        );
        stops.push(async () => {
          clearInterval(telling);
          await intake.stop();
          await report({ whatsapp: intake.status() });
        });
        await intake.start();
        await tell();
      }
      if (github) {
        const { work, speaks: _, read: __, traceOf: ___, ...runs } = githubDoor;
        const intake = new GithubIntake({
          config: github,
          gh,
          file: paths.github,
          work,
          ...runs,
          disk,
          log,
          ...(input.sleep ? { sleep: input.sleep } : {}),
          polled: async (status) => {
            await report({ github: status, at: Date.now() });
            if (await replaced()) resolve("newer");
          },
        });
        stops.push(async () => {
          intake.stop();
          // A poll under way is let finish: what it hands over is then on record.
          await intake.settled();
        });
        intake.start(input.firstPollMs);
      }
      return await promise;
    } finally {
      clearInterval(alive);
      await Promise.all(stops.map((stop) => stop()));
    }
  } finally {
    watched.abort();
    await watching;
    await writing;
    await lock.close();
  }
}
