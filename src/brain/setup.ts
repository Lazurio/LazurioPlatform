import { mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { acquireFileLock, type FileLock } from "../platform/flock";
import type { ToolRunner } from "../tools/status";
import type { ProcessRunner } from "../update/self-check";
import { systemctl } from "../update/service-control";
import { type BrainHttp, healthVersion } from "./admin";
import {
  type ArchiveResult,
  archiveOffBeforeStart,
  convergeArchiveOff,
} from "./archive";
import { ensureAdminToken, installPinnedRelease } from "./install";
import {
  type BrainKeyKind,
  convergeBrainKeys,
  type KeyOutcome,
  readBrainState,
  writeBrainState,
} from "./keys";
import {
  convergeMeaning,
  type MeaningFetch,
  type MeaningResult,
  recoverAttempt,
  windowSince,
} from "./meaning";
import { serverWithModel } from "./meaning-pin";
import { type MoveResult, moveKeepsDown, moveToPin, unitState } from "./move";
import {
  brainPin,
  brainRefreshTimer,
  brainUnit,
  brainUrl,
  releaseCommand,
} from "./pin";
import { type BrainHost, type BrainStatus, brainStatus } from "./status";
import {
  resumeTakeover,
  type TakeoverResult,
  takeOverInterim,
} from "./takeover";
import { staleBrainUnits, writeBrainUnits } from "./units";
import {
  convergeVault,
  recoverVaultJournal,
  type VaultDeclaration,
  type VaultResult,
} from "./vault";
import { endStrayWriters } from "./writers";

// `lazurio brain setup`: brings the person's brain to Lazurio's care. What
// this step does, by what is there (`brainStatus`):
//   not-installed  install the pinned release, create the brain (PGLite, no
//                  embeddings), its owner credential, Lazurio's units; start
//   not-running    start Lazurio's unit
//   running        nothing to start
//   outdated       the move to the pin with its copy and way back
//                  (`./move.ts`), only while Buddy is idle
//   adoptable      the interim installer's brain: reported, except in a run
//                  its owner starts for it (`lazurio brain take-over`), which
//                  takes it over in place (`./takeover.ts`); then moved to
//                  the pin
//   machines       Machines' brain on a free Environment: theirs, reported
//   foreign        a unit nobody of these wrote: left alone
// and then, wherever Lazurio's server answers, the three keys and the
// vault's connection (`./vault.ts`; a brain made anew on the vault gets its
// keys again). It prints
// closed labels only; no token, handover or path of the person's.

export type SetupHost = BrainHost &
  Readonly<{
    /** The owner's consent to the takeover given for this run (`lazurio
     * brain take-over`); absent in every other run. */
    consent?: Date;
    run: ToolRunner;
    service: ProcessRunner;
    http: BrainHttp;
    bun: string;
    env: Readonly<Record<string, string | undefined>>;
    /** What the vault's connection needs: the Folder, the person's gh and
     * whether Buddy is idle. Without it the vault is left as it is. */
    vault?: Readonly<{
      folder: string;
      gh: string | undefined;
      /** A coordinator's vault (`./coordinator.ts`), read with the context. */
      declaration?: VaultDeclaration | undefined;
    }>;
    /** Whether Buddy is idle, so the server may stop for a moment (a
     * vault's rebuild, a move). Without it, it never stops. */
    idle?: () => Promise<boolean>;
    /** Where the model of search by meaning is downloaded from. Without it
     * the brain stays on keyword search. */
    fetch?: MeaningFetch;
    now?: () => Date;
    /** The server's base URL (tests point it at a stand-in). */
    base?: string;
    /** How long to wait for the server to answer, in tries of `waitMs`. */
    tries?: number;
    waitMs?: number;
  }>;

export type SetupResult = Readonly<{
  /** What setup did with the server. */
  server:
    | "unsupported"
    /** The Folder's state could not be read right now (#1214). */
    | "waits-folder"
    | "installed"
    | "started"
    | "running"
    | "moved"
    | "held"
    | "stopped"
    | "waits-move"
    | "waits-takeover"
    | "existing-brain"
    | "takeover-refused"
    | "busy"
    | "waits-machines"
    | "machines"
    | "foreign"
    | "failed";
  /** Where it stopped, when `failed`. */
  step?:
    | "install"
    | "init"
    | "credential"
    | "units"
    /** gbrain's conversation archive could not be switched off before the
     * new brain's first start (`./archive.ts`). */
    | "archive"
    | "reload"
    | "enable"
    | "start"
    | "answer"
    /** A gbrain command a dead run left could not be ended. */
    | "writers";
  keys?: Readonly<Record<BrainKeyKind, KeyOutcome>>;
  takeover?: TakeoverResult;
  move?: MoveResult;
  /** The vault's connection, wherever Lazurio's server answers. */
  vault?: VaultResult;
  /** gbrain's conversation archive, switched off where the brain runs the
   * pin (`./archive.ts`). */
  archive?: ArchiveResult;
  /** Units an earlier release wrote, on a brain that runs the pin:
   * `rewritten` to this release's shape and the server restarted,
   * `waits-idle` until Buddy is idle, `failed` (the next run tries again).
   * Absent where the units are this release's already. */
  units?: "rewritten" | "waits-idle" | "failed";
  /** Search by meaning, where the brain runs the pin. */
  meaning?: MeaningResult;
  /** What the window of search by meaning this run ran reported
   * (`windowLabel`): gbrain's exit code, why it stopped, counts only. */
  meaningWindow?: string;
  /** The refresh timer, where it is enabled and was not running: started
   * (confirmed by systemd) or failed (the next run tries again). */
  timer?: "started" | "failed";
  status: BrainStatus;
}>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function answers(host: SetupHost): Promise<boolean> {
  for (let i = 0; i < (host.tries ?? 60); i++) {
    if ((await healthVersion(host.http, host.base ?? brainUrl)) !== null)
      return true;
    await sleep(host.waitMs ?? 1000);
  }
  return false;
}

const failed = (
  step: NonNullable<SetupResult["step"]>,
  status: BrainStatus,
): SetupResult => Object.freeze({ server: "failed", step, status });

const idleOf = (host: SetupHost) => host.idle ?? (async () => false);

const moveHost = (host: SetupHost) => ({
  paths: host.paths,
  run: host.run,
  service: host.service,
  http: host.http,
  base: host.base ?? brainUrl,
  bun: host.bun,
  env: host.env,
  idle: idleOf(host),
  ...(host.now === undefined ? {} : { now: host.now }),
  ...(host.tries === undefined ? {} : { tries: host.tries }),
  ...(host.waitMs === undefined ? {} : { waitMs: host.waitMs }),
});

const takeoverHost = (host: SetupHost) => ({
  paths: host.paths,
  service: host.service,
  http: host.http,
  base: host.base ?? brainUrl,
  env: host.env,
  ...(host.now === undefined ? {} : { now: host.now }),
  ...(host.freeBytes === undefined ? {} : { freeBytes: host.freeBytes }),
});

/** The move to the pin and what follows it. */
async function move(
  host: SetupHost,
  running: string,
  takeover?: TakeoverResult,
): Promise<SetupResult> {
  const moved = await moveToPin(moveHost(host), running);
  const extra = { move: moved, ...(takeover ? { takeover } : {}) };
  if (moved.startsWith("stopped:"))
    return Object.freeze({
      server: "stopped",
      ...extra,
      status: await brainStatus(host),
    });
  // The server did not answer again after a stop systemd did not confirm:
  // nothing more asks it in this run (keys, vault, model); the next run
  // starts from what is there.
  if (moved === "waits:not-answering")
    return Object.freeze({
      server: "failed",
      step: "answer",
      ...extra,
      status: await brainStatus(host),
    });
  return finish(
    host,
    moved === "moved" ? "moved" : moved === "held" ? "held" : "waits-move",
    extra,
  );
}

/** One run at a time: the Launchpad's start, `lazurio brain setup` and
 * `take-over` may meet, and two runs would mint, revoke, move or take over
 * against each other. A kernel lock beside Lazurio's state, released when its
 * holder ends or dies; a run that finds it held changes nothing (`busy`). */
export async function brainSetup(
  host: SetupHost,
  options: Readonly<{
    /** The owner's consent to the takeover (`lazurio brain take-over`), for
     * this run only: nothing keeps it for a later one. A run that finds the
     * lock held does nothing with it (`busy`). */
    consent?: Date;
  }> = {},
): Promise<SetupResult> {
  const run: SetupHost =
    options.consent === undefined
      ? host
      : { ...host, consent: options.consent };
  const context = await host.context();
  if (context.kind === "unsupported")
    return Object.freeze({
      // A Folder that cannot be read right now is waited for, not a reason
      // to give up until the next start (#1214).
      server:
        context.reason === "folder-unreadable" ? "waits-folder" : "unsupported",
      status: await brainStatus(host),
    });
  let lock: FileLock;
  try {
    await mkdir(dirname(host.paths.state), { recursive: true, mode: 0o700 });
    lock = await acquireFileLock(
      join(dirname(host.paths.state), "setup.lock"),
      {
        timeoutMs: 0,
      },
    );
  } catch {
    return Object.freeze({ server: "busy", status: await brainStatus(host) });
  }
  try {
    return await setupOnce(run);
  } finally {
    await lock.release();
  }
}

/** The vault's host, for its journal now and its connection after. */
const vaultHostOf = async (host: SetupHost) => ({
  paths: host.paths,
  folder: host.vault?.folder ?? "",
  declaration: host.vault?.declaration,
  command:
    (await readBrainState(host.paths)).release?.command ??
    releaseCommand(host.paths, brainPin.commit),
  gh: host.vault?.gh,
  run: host.run,
  service: host.service,
  http: host.http,
  base: host.base ?? brainUrl,
  env: host.env,
  idle: idleOf(host),
  ...(host.now === undefined ? {} : { now: host.now }),
  ...(host.tries === undefined ? {} : { tries: host.tries }),
  ...(host.waitMs === undefined ? {} : { waitMs: host.waitMs }),
});

/** Before anything starts or asks the brain: a writer a dead run left is
 * ended; a takeover whose way back failed waits for a person, whatever the
 * units say now; a takeover, a vault's rebuild or a switch to search by
 * meaning that a run left half way is recovered from its journal. `again`
 * once something was recovered (setup reads what is there anew); a result
 * where it stops; null where there was nothing. */
async function recoverFirst(
  host: SetupHost,
): Promise<SetupResult | "again" | null> {
  const stop = async (
    extra: Readonly<{
      takeover?: TakeoverResult;
      vault?: VaultResult;
      meaning?: MeaningResult;
    }>,
    server: "stopped" | "takeover-refused" = "stopped",
  ): Promise<SetupResult> =>
    Object.freeze({ server, ...extra, status: await brainStatus(host) });
  if (!(await endStrayWriters(host.paths)))
    return failed("writers", await brainStatus(host));
  const takeover = (await readBrainState(host.paths)).takeover?.state;
  if (takeover?.startsWith("restore-failed-"))
    return stop(
      {
        takeover: `restore-failed:${takeover.slice("restore-failed-".length)}`,
      },
      "takeover-refused",
    );
  const resumed = await resumeTakeover(takeoverHost(host));
  if (resumed?.startsWith("restore-failed:"))
    return stop({ takeover: resumed }, "takeover-refused");
  if (resumed !== null) return "again";
  const vault = await recoverVaultJournal(await vaultHostOf(host));
  if (vault === "stop:rebuild-interrupted") return "again";
  if (vault !== null) return stop({ vault });
  const meaning = await recoverAttempt(moveHost(host));
  if (meaning === null) return null;
  if (meaning.startsWith("stopped:")) return stop({ meaning });
  // The server did not come back after the facts' stop: the run ends with a
  // wait the Launchpad repeats after a pause (the record stays), instead of
  // recovering again at once in this run.
  if (meaning === "waits:facts-start") return stop({ meaning });
  return "again";
}

async function setupOnce(host: SetupHost): Promise<SetupResult> {
  const status = await brainStatus(host);
  // One manager of the Launchpad's key in any order of deployment: until
  // Machines mark that they hand the brain over on this host (C1), they may
  // still mint it here, so Lazurio installs, takes over and mints nothing.
  if (status.state !== "unsupported" && !status.handover)
    return Object.freeze({ server: "waits-machines", status });
  if (status.state !== "unsupported") {
    // What a run that died left is dealt with before anything else: before
    // the brain is started or asked, a key minted or the model required.
    const early = await recoverFirst(host);
    if (early === "again") return setupOnce(host);
    if (early !== null) return early;
    const state = await readBrainState(host.paths);
    // A move that stopped stays stopped until a person decides; one a run
    // left half way is finished before anything else starts.
    if (state.move?.result === "moving") return move(host, "");
    if (moveKeepsDown(state)) return move(host, status.running ?? "");
  }
  const command = { run: host.service, env: host.env };
  const { paths } = host;
  // An install a run left half way (a failed reload, enable or start, or a
  // release not recorded) is resumed, never merely started.
  const pendingInstall =
    status.state !== "unsupported" &&
    (await readBrainState(paths)).install?.commit === brainPin.commit;
  switch (status.state) {
    case "unsupported":
      return Object.freeze({ server: "unsupported", status });
    case "machines":
      return Object.freeze({ server: "machines", status });
    case "foreign":
      return Object.freeze({ server: "foreign", status });
    case "adoptable": {
      const takeover = await takeOverInterim(takeoverHost(host), host.consent);
      if (takeover !== "taken-over")
        return Object.freeze({
          server:
            takeover === "waits-consent"
              ? "waits-takeover"
              : "takeover-refused",
          takeover,
          status,
        });
      const after = await brainStatus(host);
      if (after.state === "outdated" && after.running !== null)
        return move(host, after.running, takeover);
      return finish(host, "running", { takeover });
    }
    case "outdated":
      return move(host, status.running as string);
    case "running": {
      if (pendingInstall) return install(host, status);
      const units = await refreshUnits(host, true);
      if (units === "failed")
        return Object.freeze({
          server: "failed",
          step: "units",
          units,
          status,
        });
      return finish(host, "running", units === null ? {} : { units });
    }
    case "not-running": {
      if (pendingInstall) return install(host, status);
      // Units of an earlier release are brought up to date before the start,
      // so the server starts on this release's (the stopped server needs no
      // restart, and no idle Buddy).
      const units = await refreshUnits(host, false);
      if (units === "failed")
        return Object.freeze({
          server: "failed",
          step: "units",
          units,
          status,
        });
      if (
        !(await systemctl(command, "start", brainUnit)) ||
        !(await answers(host))
      )
        return failed("start", status);
      return finish(host, "started", units === null ? {} : { units });
    }
    case "not-installed": {
      if (pendingInstall) return install(host, status);
      // A brain without a unit is someone's: never started without its
      // owner's takeover, its copy and its way back; reported only.
      if (status.brain)
        return Object.freeze({ server: "existing-brain", status });
      return install(host, status);
    }
  }
  // Every state above returns; this is only the shape the switch needs.
  return finish(host, "running");
}

/** The units of a brain that runs the pin, brought to this release's shape
 * (`brainUnitShapes` of `./units.ts`): a release that changes a unit (the
 * model's batch limit, #1301) reaches a brain already on the pin only here,
 * since a move rewrites the units only when the pin changes. Only while
 * Buddy is idle, the server restarted and answering again; null where the
 * units are this release's. A unit Lazurio did not write is never
 * rewritten: the brain is `foreign` before this runs. */
async function refreshUnits(
  host: SetupHost,
  serverRuns: boolean,
): Promise<"rewritten" | "waits-idle" | "failed" | null> {
  const { paths } = host;
  const state = await readBrainState(paths);
  const release = state.release;
  if (release?.commit !== brainPin.commit || release.source !== "lazurio")
    return null;
  const model = serverWithModel(state);
  const stale = await staleBrainUnits(paths, release.command, model);
  // A refresh an earlier run began (its reload or restart failed, or the run
  // died after the write) is finished though the files are current already.
  const owed = state.unitsRefresh !== undefined;
  if (stale.length === 0 && !owed) return null;
  // A running server restarts only while Buddy is idle; a stopped one is
  // started on the new units by the caller.
  if (serverRuns && !(await (host.idle ?? (async () => false))()))
    return "waits-idle";
  if (!owed)
    await writeBrainState(paths, {
      ...state,
      unitsRefresh: { at: (host.now ?? (() => new Date()))().toISOString() },
    });
  try {
    await writeBrainUnits(paths, release.command, model);
  } catch {
    return "failed";
  }
  const command = { run: host.service, env: host.env };
  if (!(await systemctl(command, "daemon-reload"))) return "failed";
  if (
    serverRuns &&
    !((await systemctl(command, "restart", brainUnit)) && (await answers(host)))
  )
    return "failed";
  const { unitsRefresh: _done, ...rest } = await readBrainState(paths);
  await writeBrainState(paths, rest);
  return "rewritten";
}

/** Lazurio's install of the pin, every step verified; resumable. The
 * journal is written before the brain is created, so a brain under it is
 * Lazurio's own and a later run finishes it. */
async function install(
  host: SetupHost,
  status: BrainStatus,
): Promise<SetupResult> {
  const { paths } = host;
  const command = { run: host.service, env: host.env };
  const before = await readBrainState(paths);
  if (before.install?.commit !== brainPin.commit)
    await writeBrainState(paths, {
      ...before,
      install: {
        commit: brainPin.commit,
        at: (host.now?.() ?? new Date()).toISOString(),
      },
    });
  if (
    (await installPinnedRelease({
      paths,
      run: host.run,
      bun: host.bun,
      path: host.env.PATH,
    })) === "failed"
  )
    return failed("install", status);
  const release = releaseCommand(paths, brainPin.commit);
  const hasBrain = await stat(join(paths.brain, "config.json")).then(
    () => true,
    () => false,
  );
  if (!hasBrain) {
    const init = await host
      .run(
        [release, "init", "--pglite", "--no-embedding", "--non-interactive"],
        300_000,
        {
          HOME: paths.home,
          GBRAIN_HOME: paths.home,
          PATH: host.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
        },
      )
      .catch(() => "timeout" as const);
    if (init === "timeout" || init.exitCode !== 0)
      return failed("init", status);
  }
  try {
    await ensureAdminToken(paths);
  } catch {
    return failed("credential", status);
  }
  try {
    await writeBrainUnits(paths, release);
  } catch {
    return failed("units", status);
  }
  // The agents' conversations stay out of the memory from its first start
  // (`./archive.ts`): a brain whose archive could not be switched off is not
  // started; the install stays pending and the next run tries again.
  const archive = await archiveOffBeforeStart(moveHost(host), release);
  if (archive !== "off")
    // The outcome goes with the failure: the Launchpad runs setup again
    // while the archive is not off, and that run resumes this install.
    return Object.freeze({
      server: "failed",
      step: "archive",
      archive,
      status,
    });
  if (!(await systemctl(command, "daemon-reload")))
    return failed("reload", status);
  if (!(await systemctl(command, "enable", brainUnit)))
    return failed("enable", status);
  if (!(await systemctl(command, "start", brainUnit)) || !(await answers(host)))
    return failed("start", status);
  const { install: _done, ...state } = await readBrainState(paths);
  await writeBrainState(paths, {
    ...state,
    release: {
      commit: brainPin.commit,
      version: brainPin.version,
      command: release,
      source: "lazurio",
    },
  });
  return finish(host, "installed");
}

type RebuildRecord = NonNullable<
  NonNullable<Awaited<ReturnType<typeof readBrainState>>["vault"]>["rebuild"]
>;

/** Whether the vault's step made the brain anew or brought it back from its
 * copy, so its keys must be converged again: by its result, or by a rebuild
 * record it changed even when a later step (durability, the timer) failed. */
export function keysAfterVault(
  vault: VaultResult,
  before: RebuildRecord | undefined,
  after: RebuildRecord | undefined,
): boolean {
  return (
    vault === "rebuilt" ||
    vault.startsWith("stop:rebuild-") ||
    (after !== undefined &&
      (after.at !== before?.at || after.state !== before?.state))
  );
}

/** Lazurio's server answers: the keys, the vault, and the keys again where
 * the vault's connection made the brain anew (it has no key then). */
async function finish(
  host: SetupHost,
  server: "installed" | "started" | "running" | "moved" | "held" | "waits-move",
  extra: Readonly<{
    takeover?: TakeoverResult;
    move?: MoveResult;
    units?: NonNullable<SetupResult["units"]>;
  }> = {},
): Promise<SetupResult> {
  const { paths } = host;
  const base = host.base ?? brainUrl;
  let keys = await convergeBrainKeys({ paths, http: host.http, base });
  let vault: VaultResult | undefined;
  if (host.vault !== undefined) {
    const state = await readBrainState(paths);
    const rebuildBefore = state.vault?.rebuild;
    vault = await convergeVault(await vaultHostOf(host));
    // A brain made anew, or brought back from its copy, gets its keys again,
    // whatever failed after (durability, the timer): it has none of its own.
    const rebuildAfter = (await readBrainState(paths)).vault?.rebuild;
    if (keysAfterVault(vault, rebuildBefore, rebuildAfter))
      keys = await convergeBrainKeys({ paths, http: host.http, base });
  }
  // The agents' conversations stay out of the memory (`./archive.ts`): on
  // the pin, after the vault (a brain it made anew has no mark) and before
  // search by meaning (whose copies then carry the switch).
  const archive =
    server !== "held" && server !== "waits-move"
      ? await convergeArchiveOff(
          moveHost(host),
          (await readBrainState(paths)).release?.command,
        )
      : undefined;
  // Search by meaning only on the pin: a brain held on an earlier release
  // moves first.
  const stateBefore = await readBrainState(paths);
  const meaning =
    host.fetch !== undefined && server !== "held" && server !== "waits-move"
      ? await convergeMeaning({ ...moveHost(host), fetch: host.fetch })
      : undefined;
  const meaningWindow =
    meaning === undefined
      ? undefined
      : windowSince(stateBefore, await readBrainState(paths));
  const timer = await ensureTimer(host);
  return Object.freeze({
    server,
    ...extra,
    keys: keys.outcomes,
    ...(vault === undefined ? {} : { vault }),
    ...(archive === undefined ? {} : { archive }),
    ...(meaning === undefined ? {} : { meaning }),
    ...(meaningWindow === undefined ? {} : { meaningWindow }),
    ...(timer === "running" ? {} : { timer }),
    status: await brainStatus(host),
  });
}

/** An enabled refresh timer runs: a move, its way back, search by meaning
 * switched on or a rebuild stop it for a moment, and a start that failed
 * there is tried again here on every run, until systemd confirms it. A
 * timer that is not enabled is left as it is (the vault's step enables it). */
async function ensureTimer(
  host: SetupHost,
): Promise<"running" | "started" | "failed"> {
  const ask = async (verb: "is-active" | "is-enabled") => {
    const answer = await unitState(host, verb, brainRefreshTimer);
    return answer === "timeout" ? "" : answer.stdout.trim();
  };
  if ((await ask("is-enabled")) !== "enabled") return "running";
  if ((await ask("is-active")) === "active") return "running";
  await systemctl(
    { run: host.service, env: host.env },
    "start",
    brainRefreshTimer,
  );
  return (await ask("is-active")) === "active" ? "started" : "failed";
}
