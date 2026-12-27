import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { readBrainState } from "./keys";
import {
  type BrainPaths,
  type brainKeyNames,
  brainPin,
  brainRefreshService,
  brainRefreshTimer,
  brainUnit,
  releaseCommand,
} from "./pin";
import { type TakeoverBlocker, takeoverCheck } from "./preflight";
import type { BrainRoom, FreeBytes } from "./room";
import { unitOwner } from "./units";

// What is there of the person's brain, read only (no network beyond
// loopback, nothing written): who runs it, which release, whether it
// answers, and which of Lazurio's keys are handed over. The one read of
// `lazurio brain status`, doctor and the Launchpad's setup decision.

export type BrainUnsupportedReason =
  /** Not a Remote Environment on Linux. */
  | "workstation"
  | "handover-unreadable"
  | "not-operator"
  /** A Work, Team or public Environment: the person's memory is only in a
   * Personal Environment, and no coordinator's folder switches its own on. */
  | "not-personal"
  /** A coordinator's folder switches its brain on and names no vault that
   * can be used (`./coordinator.ts`). */
  | "coordinator-vault"
  /** The Folder's state cannot be read right now: an update or another
   * change of the Folder may be writing it (#1214). Passing, never a
   * verdict on the kind of Environment. */
  | "folder-unreadable";

export type BrainContext =
  | Readonly<{ kind: "supported" }>
  | Readonly<{ kind: "unsupported"; reason: BrainUnsupportedReason }>;

/** Who runs the brain's server unit today. */
export type BrainOwner =
  /** Lazurio's own unit (written by `lazurio brain setup`). */
  | "lazurio"
  /** The interim installer's unit in ~/.config/systemd/user, running the
   * command in ~/.bun: taken over in place. */
  | "interim"
  /** Machines' global unit on a free Environment: Machines' until they hand
   * it over. */
  | "machines"
  /** No unit at all. */
  | "absent"
  /** A unit of that name nobody of these wrote: left alone. */
  | "foreign"
  /** A unit of that name that cannot be read: left alone, never taken for
   * absent. */
  | "unreadable";

export type BrainKeys = Readonly<
  Record<keyof typeof brainKeyNames, "handed-over" | "missing" | "invalid">
>;

export type BrainStatus =
  | Readonly<{ state: "unsupported"; reason: BrainUnsupportedReason }>
  | Readonly<{
      state:
        | "not-installed"
        | "adoptable"
        | "machines"
        | "foreign"
        | "outdated"
        | "not-running"
        | "running";
      owner: BrainOwner;
      /** The pinned release. */
      pin: string;
      /** The version the server answers with, or null when it does not. */
      running: string | null;
      /** Whether the brain's data is there (`~/.gbrain/config.json`). */
      brain: boolean;
      keys: BrainKeys;
      /** Whether Machines mark that they hand the brain over here. */
      handover: boolean;
      /** Search by meaning: `on` where it is switched on and the model
       * answers, `filling` while the vectors still missing are computed in
       * windows (search by meaning over those done), otherwise
       * `keyword-only` (gbrain falls back to words). */
      meaning: "on" | "filling" | "keyword-only";
      /** Where the interim installer runs the brain: the release a takeover
       * would record (its commit and version), or null where it is not known
       * for sure and a takeover would be refused (`release-unknown`). Read
       * only, so its owner sees before consenting whether it would pass. */
      interimRelease?: Readonly<{ commit: string; version: string }> | null;
      /** There too: every reason known before that would stop the takeover
       * or the move right after it (`./preflight.ts`); empty where none. */
      takeoverBlockers?: readonly TakeoverBlocker[];
      /** There too: the brain's size and the room on the disk. */
      brainRoom?: BrainRoom;
    }>;

export type BrainHost = Readonly<{
  context(): Promise<BrainContext>;
  paths: BrainPaths;
  /** Where Machines' global user units are (`/etc/systemd/user`). */
  globalUnits: string;
  /** Machines' mark that they hand the brain over on this host (plan
   * LZD-0033 R11a, step C1: `/etc/lazurio/brain-handover`). Until it is
   * there, Machines may still mint the Launchpad's key here, so Lazurio
   * only reports. */
  handover: string;
  /** GET /health of the loopback server: its version, or null. */
  health(): Promise<string | null>;
  /** Whether the model of search by meaning answers on loopback. */
  meaning?: () => Promise<boolean>;
  /** Room left on the file system of a path (the disk's, by default). */
  freeBytes?: FreeBytes;
}>;

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Machines' global unit runs the system command. */
const machinesServe = /^ExecStart=.*\/usr\/local\/bin\/gbrain serve --http\b/m;

/** Who runs the server unit: the person's own (`unitOwner`, exact), or else
 * Machines' global one. Only a missing file is absence; any other error of a
 * read leaves the brain alone. */
export async function brainOwner(
  paths: BrainPaths,
  globalUnits: string,
): Promise<BrainOwner> {
  const own = await unitOwner(paths, paths.units, brainUnit);
  // Its refresh service and timer are written with it: one nobody of these
  // wrote, or one that cannot be read, leaves the whole brain alone, before
  // anything is installed or written.
  for (const name of [brainRefreshService, brainRefreshTimer]) {
    const refresh = await unitOwner(paths, paths.units, name);
    if (refresh === "unreadable" || refresh === "foreign") return refresh;
    if (refresh === "interim" && own !== "interim" && own !== "absent")
      return "foreign";
  }
  if (own !== "absent") return own;
  let global: string;
  try {
    global = await readFile(join(globalUnits, brainUnit), "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? "absent"
      : "unreadable";
  }
  return machinesServe.test(global) ? "machines" : "foreign";
}

/** A handover is the Launchpad's shape: `{url, token}`, loopback url. */
async function handover(
  path: string,
): Promise<"handed-over" | "missing" | "invalid"> {
  const text = await readText(path);
  if (text === undefined) return "missing";
  try {
    const value = JSON.parse(text) as { url?: unknown; token?: unknown };
    return typeof value.url === "string" &&
      /^http:\/\/127\.0\.0\.1:\d+$/.test(value.url) &&
      typeof value.token === "string" &&
      value.token.length >= 16
      ? "handed-over"
      : "invalid";
  } catch {
    return "invalid";
  }
}

export async function brainKeys(paths: BrainPaths): Promise<BrainKeys> {
  return Object.freeze({
    launchpad: await handover(paths.launchpadKey),
    executor: await handover(paths.executorKey),
    probe: await handover(paths.probeKey),
  });
}

export async function brainStatus(host: BrainHost): Promise<BrainStatus> {
  const context = await host.context();
  if (context.kind === "unsupported")
    return Object.freeze({ state: "unsupported", reason: context.reason });
  const { paths } = host;
  const owner = await brainOwner(paths, host.globalUnits);
  const running = await host.health();
  const brain = await exists(join(paths.brain, "config.json"));
  const keys = await brainKeys(paths);
  const handover = await exists(host.handover);
  const recorded = await readBrainState(paths);
  const switchedOn = recorded.meaning !== undefined;
  const filling = recorded.meaningAttempt?.result === "filling";
  const answers =
    (switchedOn || filling) &&
    (await host.meaning?.().catch(() => false)) === true;
  const meaning = !answers
    ? ("keyword-only" as const)
    : switchedOn
      ? ("on" as const)
      : ("filling" as const);
  const interimCheck = async () => {
    const check = await takeoverCheck(paths, {
      handover,
      running,
      ...(host.freeBytes === undefined ? {} : { freeBytes: host.freeBytes }),
    });
    return {
      interimRelease: check.release,
      takeoverBlockers: check.blockers,
      brainRoom: check.room,
    };
  };
  const base = {
    owner,
    pin: brainPin.version,
    running,
    brain,
    keys,
    handover,
    meaning,
    ...(owner === "interim" ? await interimCheck() : {}),
  };
  const state = (() => {
    switch (owner) {
      case "absent":
        return "not-installed" as const;
      case "interim":
        return "adoptable" as const;
      case "machines":
        return "machines" as const;
      case "foreign":
      case "unreadable":
        return "foreign" as const;
      case "lazurio":
        if (running === null) return "not-running" as const;
        return running === brainPin.version
          ? ("running" as const)
          : ("outdated" as const);
    }
  })();
  return Object.freeze({ state, ...base });
}

/** Whether the pinned release is installed in its own directory. */
export const pinnedInstalled = (paths: BrainPaths) =>
  exists(releaseCommand(paths, brainPin.commit));
