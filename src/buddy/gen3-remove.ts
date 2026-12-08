import { createHash, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { inspectOutput } from "../folder/inventory";
import {
  FolderOperationBusyError,
  withFolderOperationLock,
} from "../folder/lock";
import { buddyGeneration } from "../folder/machine-binding";
import { buddyDirectory, buddyLayerPaths } from "../folder/outputs";
import { readFolderState } from "../folder/read-state";
import type { ToolRunner } from "../tools/status";
import { syncDirectory, writeDurableFile } from "../update/durable-file";
import {
  serviceCommandTimeoutMs,
  serviceEnvironment,
  userUnitDirectory,
} from "../update/service-control";
import {
  type ArchiveExport,
  exportArchive,
  hermesStore,
  shownPath,
  t3Attachments,
  t3Store,
} from "./archive/export";
import { directoryStamp, manifestName, recordsName } from "./archive/format";
import { verifyArchive } from "./archive/verify";
import { applyBuddyFolderPersona, buddyFolderInPlace } from "./persona-folder";

// `lazurio buddy gen3 remove` (plan LZD-0033 R9): Buddy GEN3 goes for good
// where Buddy GEN4 is declared, once his conversation, his own skills,
// memory and scheduled tasks and Delegace's state lie in `~/Buddy/archiv/`
// as real files that outlive him. Only an approved apply of the person's
// lane or the service entry runs it; an update or a write of the Folder
// never does. One run at a time under a lock of its own; what the run has
// done lives in one record outside every removed path, written atomically,
// and the next run continues only by it:
//
//   preparing  services stopped (their state before is in the record);
//              the next run prepares anew, a refusal starts them again
//   ready      the final export, its manifest's digest, the copies and the
//              exact targets (or, where neither conversation store is left
//              after an earlier removal by hand, `sources: "none"` in place
//              of the export: there is nothing to export, #1484); the next run checks them again, exports once
//              more beside them to compare, and prepares anew when anything
//              of Buddy GEN3's (a record, an attachment, a copied file's
//              bytes) changed since
//   removing   the first removal may have happened; the next run checks the
//              archive and the copies by the record and removes what is
//              left, never exporting again (the exporter needs Hermes's
//              store, which may be gone)
//
// After the removal the run checks that nothing is left, writes Buddy GEN4's
// instructions again (they no longer say GEN3 is beside him) and only then
// the proof `~/Buddy/archiv/gen3-odstraneni.json`. Answers and the proof
// carry names of paths, counts and states, never a conversation's, a task's
// or a delegation's text.

export const gen3Units = Object.freeze([
  "lazurio-t3-buddy.service",
  "hermes-gateway.service",
  "delegace.service",
] as const);
type Gen3Unit = (typeof gen3Units)[number];

export const proofName = "gen3-odstraneni.json";
const recordFormat = "lazurio.buddy-gen3-remove.v1";
/** Delegace's open states (`OPEN_STATES` of its released script,
 * tests/fixtures/delegace-released). */
const openDelegationStates = new Set([
  "zaklada",
  "bezi",
  "budi",
  "probuzen",
  "eskaluje",
]);

export type Gen3RemoveState = "removed" | "absent" | "refused" | "failed";

export type Gen3Remove = Readonly<{
  kind: "buddy-gen3-remove";
  state: Gen3RemoveState;
  /** absent: never-here | already-gone; otherwise why it stopped. */
  reason?: string;
  at: string;
  version: string;
  /** removed: how the conversation was kept. `verified`: a final export,
   * verified, at `archive.path`; `no-sources`: neither Hermes's store nor
   * the old web chat's was there (an earlier removal by hand took them),
   * so there was nothing to export: `archive` has no path and no records,
   * and the old web chat's attachments that were left, if any, lie copied
   * at `archive.attachments_path`, `archive.attachments` of them. */
  export?: "verified" | "no-sources";
  archive?: Readonly<{
    path?: string;
    records: number;
    attachments: number;
    attachments_missing: number;
    attachments_path?: string;
  }>;
  tasks?: number;
  delegations?: Readonly<{ copied: number; open: number }>;
  skills?: number;
  memories?: number;
  /** The readable list of what was open, when anything was. */
  open_items?: string;
  removed?: readonly string[];
  /** Buddy GEN3's leftovers whose origin could not be proven: kept, with why. */
  kept?: readonly Readonly<{ path: string; reason: string }>[];
  buddy?: Readonly<{ generation: 4; instructions: "current" | "behind" }>;
  /** A refusal before any removal: whether the services run again. */
  services?: "restored" | "restore-failed" | "untouched";
}>;

/** A stop with its reason; anything else thrown is an error of its own. */
class Stop extends Error {
  constructor(
    readonly reason: string,
    readonly state: "refused" | "failed" = "refused",
  ) {
    super(reason);
  }
}

/** Tests only: a crash at a named point, which no handler may soften. */
export class Interrupted extends Error {}
export type CrashPoint =
  | "after-stop"
  | "after-ready"
  | "mid-removal"
  | "after-removal";

export type Gen3RemoveOptions = Readonly<{
  folder: string;
  env: Readonly<Record<string, string | undefined>>;
  run: ToolRunner;
  version: string;
  now: () => Date;
  /** Tests only. */
  exporter?: typeof exportArchive;
  /** Tests only: the process table; `/proc` otherwise. */
  procRoot?: string;
  /** How long stopped processes get to end, and the quiet window after. */
  settleMs?: number;
  quietMs?: number;
  /** Tests only: throws `Interrupted` at a point, or changes the world. */
  crash?: (point: CrashPoint) => void | Promise<void>;
}>;

type ServiceBefore = Readonly<{
  unit: Gen3Unit;
  enabled: boolean;
  active: boolean;
}>;
type Copy = Readonly<{
  name:
    | "skills"
    | "cron"
    | "memories"
    | "delegations"
    | "attachments"
    | "open-items";
  path: string;
  files: number;
  digest: string;
}>;
type Counts = Readonly<{
  tasks: number;
  delegations: number;
  delegationsOpen: number;
  skills: number;
  memories: number;
}>;
type Exported = Readonly<{
  path: string;
  manifest_sha256: string;
  records: number;
  attachments: number;
  attachments_missing: number;
}>;
/** Neither conversation store was there when the run prepared. */
type NoSources = Readonly<{ sources: "none" }>;
const noSources = (exported: Exported | NoSources): exported is NoSources =>
  (exported as NoSources).sources === "none";
type RunRecord = Readonly<{
  format: typeof recordFormat;
  phase: "preparing" | "ready" | "removing";
  started_at: string;
  services: readonly ServiceBefore[];
  export?: Exported | NoSources;
  copies?: readonly Copy[];
  counts?: Counts;
  targets?: readonly string[];
}>;

type Target = Readonly<{
  kind: "unit" | "dropin" | "dir" | "bin" | "delegace" | "layer";
  path: string;
  unit?: Gen3Unit;
}>;

type Context = Readonly<{
  home: string;
  folder: string;
  locale: "cs" | "en";
  options: Gen3RemoveOptions;
  now: Date;
  stateDirectory: string;
  archiv: string;
  targets: readonly Target[];
  /** Targets left in place because their origin is not proven (checkOrigins). */
  kept: Map<string, string>;
}>;

const sha256 = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
      throw error;
    },
  );

const inside = (root: string, path: string) =>
  path === root || path.startsWith(root + sep);

export async function removeBuddyGen3(
  options: Gen3RemoveOptions,
): Promise<Gen3Remove> {
  const now = options.now();
  const base = { at: now.toISOString(), version: options.version };
  const answer = (
    state: Gen3RemoveState,
    rest: Omit<Gen3Remove, "kind" | "state" | "at" | "version"> = {},
  ): Gen3Remove => ({ kind: "buddy-gen3-remove", state, ...base, ...rest });

  const { folder } = options;
  if (!isAbsolute(folder))
    return answer("refused", { reason: "folder-unreadable" });
  let locale: "cs" | "en";
  try {
    const { preferences } = await readFolderState(join(folder, ".lazurio"));
    if (buddyGeneration(preferences.machine?.entry) !== 4)
      return answer("refused", { reason: "not-gen4" });
    locale = preferences.profile.locale === "en" ? "en" : "cs";
  } catch {
    return answer("refused", { reason: "folder-unreadable" });
  }
  // The home is the Folder's parent, and the account's own: `systemctl
  // --user` and `/proc` answer for this account only.
  const home = dirname(folder);
  const own = options.env.HOME;
  if (
    own === undefined ||
    !isAbsolute(own) ||
    (await realpath(own).catch(() => own)) !==
      (await realpath(home).catch(() => home))
  )
    return answer("refused", { reason: "home-mismatch" });
  const units = userUnitDirectory({
    HOME: home,
    XDG_CONFIG_HOME: options.env.XDG_CONFIG_HOME,
  });
  if (units === undefined)
    return answer("refused", { reason: "home-mismatch" });
  const stateDirectory = join(
    home,
    ".local",
    "state",
    "lazurio",
    "buddy",
    "gen3-remove",
  );
  const context: Context = {
    home,
    folder,
    locale,
    options,
    now,
    stateDirectory,
    archiv: join(home, "Buddy", "archiv"),
    kept: new Map(),
    targets: [
      ...gen3Units.map(
        (unit): Target => ({ kind: "unit", path: join(units, unit), unit }),
      ),
      { kind: "dropin", path: join(units, "hermes-gateway.service.d") },
      { kind: "dropin", path: join(units, "delegace.service.d") },
      { kind: "dir", path: join(home, ".t3-buddy") },
      { kind: "dir", path: join(home, ".hermes") },
      { kind: "bin", path: join(home, ".local", "bin", "hermes") },
      // Delegace's script, installed by hand from its former README
      // (tests/fixtures/delegace-released): removed only when it is that
      // script, otherwise kept.
      { kind: "delegace", path: join(home, ".local", "bin", "delegace") },
      ...buddyLayerPaths.map(
        (path): Target => ({ kind: "layer", path: join(folder, path) }),
      ),
    ],
  };
  try {
    // Where Buddy GEN3 is not and no run is under way, nothing is written,
    // not even the lock.
    if (
      !(await exists(join(stateDirectory, "record.json"))) &&
      !(await gen3Here(context))
    )
      return await absent(context, answer);
    await mkdir(stateDirectory, { recursive: true, mode: 0o700 });
    await chmod(stateDirectory, 0o700);
    return await withFolderOperationLock(stateDirectory, () =>
      underLock(context, answer),
    );
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    if (error instanceof FolderOperationBusyError)
      return answer("refused", { reason: "busy" });
    return answer("failed", {
      reason: error instanceof Stop ? error.reason : "error",
    });
  }
}

type Answer = (
  state: Gen3RemoveState,
  rest?: Omit<Gen3Remove, "kind" | "state" | "at" | "version">,
) => Gen3Remove;

async function underLock(context: Context, answer: Answer) {
  const record = await readRecord(context.stateDirectory);
  if (record === "unreadable")
    return answer("refused", { reason: "record-unreadable" });
  if (record?.phase === "removing")
    return await removeAndFinish(context, record, answer);
  if (record === undefined && !(await gen3Here(context)))
    return await absent(context, answer);

  // Before anything is stopped: every target must be one of Buddy GEN3's by
  // its origin; an unclear one stops here. Services an earlier run stopped
  // run again.
  const origins = await checkOrigins(context).catch(stopped);
  if (origins instanceof Stop) {
    if (record === undefined)
      return answer(origins.state, {
        reason: origins.reason,
        services: "untouched",
      });
    const restored = await restoreServices(context, record.services);
    if (restored)
      await rm(join(context.stateDirectory, "record.json"), { force: true });
    return answer(origins.state, {
      reason: origins.reason,
      services: restored ? "restored" : "restore-failed",
    });
  }
  const services =
    record?.services ?? (await servicesBefore(context).catch(stopped));
  if (services instanceof Stop)
    return answer(services.state, {
      reason: services.reason,
      services: "untouched",
    });
  let ready: RunRecord;
  try {
    if (record === undefined)
      await writeRecord(context.stateDirectory, {
        format: recordFormat,
        phase: "preparing",
        started_at: context.now.toISOString(),
        services,
      });
    await stopServices(context);
    await stopProcesses(context);
    await context.options.crash?.("after-stop");
    ready =
      record?.phase === "ready" && (await stillReady(context, record))
        ? record
        : await prepare(context, services);
    await context.options.crash?.("after-ready");
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    // Nothing was removed: the services run again as they were. When they
    // cannot all be started, the record with their states stays for the
    // next run.
    const restored = await restoreServices(context, services);
    if (restored)
      await rm(join(context.stateDirectory, "record.json"), { force: true });
    return answer(error instanceof Stop ? error.state : "failed", {
      reason: error instanceof Stop ? error.reason : "error",
      services: restored ? "restored" : "restore-failed",
    });
  }
  return await removeAndFinish(context, ready, answer);
}

/** Only Buddy GEN3's own presence counts: his layer in the Folder alone is
 * no Buddy GEN3 and is left as it is, nor is a Delegace script alone. */
const gen3Here = async (context: Context) =>
  (await presentTargets(context.targets)).some(
    (target) => target.kind !== "layer" && target.kind !== "delegace",
  );

/** The sha256 of every version of `src/buddy/delegace/delegace` that was
 * ever on `main`, the script its README installs as `~/.local/bin/delegace`;
 * only a byte-for-byte copy of one of them is Lazurio's and is removed. From
 * `git log --format=%H --follow main -- src/buddy/delegace/delegace`, each
 * commit's file through `git show <commit>:<its path then> | sha256sum`.
 * The four oldest commits hold `src/buddy/budicek/budicek`, which installed
 * as `~/.local/bin/budicek` and never under this name, so they are not
 * here; neither is the digest of an empty file. The service left the
 * repository after its last version (d4880c4, 2026-11-03), so the list is
 * complete; tests/fixtures/delegace-released holds that version's bytes. */
export const delegaceDigests: ReadonlySet<string> = new Set([
  "b7b28275b0cd6020506d1f7d5954ef0d5cb2544fbae3664e2f20e2d7c3e31dde", // 838537c3, 2026-10-23
  "393f7ea3e0a573f229db92d616a9843cea2d7b626450b9537faa0fb7b4726bfc", // 9781aeda, 2026-10-25
  "eec031f85cd5c0cacc965653c6bd9e18c2268c7272fe82da0794291fcc80833f", // 4fbf8a45, 2026-10-25
  "2e40c5c2b9052ba5a518143aebf524dcb59a4d67cea369e44a91842a9984f201", // 9093f38d, 2026-10-27
  "8b9bbf49640913f7424c8e810514f84e85b5b4f3ae5b3e5b59af7a62e1c3a63c", // c00efef1, 2026-10-30
  "6cfc8bf456114ef5d72fbe14c32e6946f6c8c2a967c1124977718e55c454d398", // d4880c40, 2026-11-03
]);

async function absent(context: Context, answer: Answer) {
  const proof = await readFile(join(context.archiv, proofName), "utf8").then(
    (text) => JSON.parse(text) as { state?: unknown },
    () => undefined,
  );
  return answer("absent", {
    reason: proof?.state === "removed" ? "already-gone" : "never-here",
  });
}

const stopped = (error: unknown) => {
  if (error instanceof Stop) return error;
  throw error;
};

// --- Origins ----------------------------------------------------------------

/** What `ExecStart` of each unit must name: the unit is the one Machines or
 * Lazurio installed for Buddy GEN3, not a namesake. */
const unitOrigin: Record<Gen3Unit, (exec: string) => boolean> = {
  "lazurio-t3-buddy.service": (exec) => exec.includes("/.t3-buddy/"),
  "hermes-gateway.service": (exec) =>
    exec.includes("/.hermes/") || exec.includes("/.local/bin/hermes"),
  "delegace.service": (exec) => exec.includes("/.local/bin/delegace"),
};

async function checkOrigins(context: Context): Promise<void> {
  const uid = process.getuid?.();
  const hermes = join(context.home, ".hermes");
  for (const target of context.targets) {
    let info: Stats;
    try {
      info = await lstat(target.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw new Stop("target-unreadable");
    }
    if (uid !== undefined && info.uid !== uid) throw new Stop("target-foreign");
    if (target.kind === "unit") {
      if (!info.isFile()) throw new Stop("unit-foreign");
      const text = await readFile(target.path, "utf8").catch(() => {
        throw new Stop("target-unreadable");
      });
      const exec = text
        .split("\n")
        .filter((line) => /^\s*ExecStart\s*=/.test(line))
        .join("\n")
        .replaceAll("%h", context.home);
      if (target.unit === undefined || !unitOrigin[target.unit](exec))
        throw new Stop("unit-foreign");
    } else if (target.kind === "dropin" || target.kind === "dir") {
      if (!info.isDirectory()) throw new Stop("target-foreign");
    } else if (target.kind === "delegace") {
      // Kept, never a stop: only a regular file whose bytes are one of the
      // released scripts is removed; anything else stays where it is and
      // the proof names it.
      const bytes = info.isFile()
        ? await readNoFollow(target.path).catch(() => undefined)
        : undefined;
      if (bytes === undefined)
        context.kept.set(
          target.path,
          info.isFile() ? "unreadable" : "not-a-file",
        );
      else if (!delegaceDigests.has(sha256(bytes)))
        context.kept.set(target.path, "modified-or-unknown");
      else context.kept.delete(target.path);
    } else if (target.kind === "bin") {
      if (info.isSymbolicLink()) {
        const to = resolve(
          dirname(target.path),
          await readlink(target.path).catch(() => ""),
        );
        if (!inside(hermes, to)) throw new Stop("hermes-foreign");
      } else if (info.isFile()) {
        const head = (await readFile(target.path)).subarray(0, 65536);
        if (!head.toString("utf8").includes("/.hermes/"))
          throw new Stop("hermes-foreign");
      } else throw new Stop("hermes-foreign");
    } else {
      const path = relative(context.folder, target.path);
      const observed = await inspectOutput(
        context.folder,
        path as (typeof buddyLayerPaths)[number],
      );
      if (observed.kind === "unsafe") throw new Stop("layer-unsafe");
    }
  }
}

async function readNoFollow(path: string): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function presentTargets(targets: readonly Target[]) {
  const present: Target[] = [];
  for (const target of targets)
    if (await exists(target.path)) present.push(target);
  return present;
}

// --- Services and processes --------------------------------------------------

async function systemctl(context: Context, ...args: string[]) {
  const result = await context.options
    .run(
      ["systemctl", "--user", ...args],
      serviceCommandTimeoutMs,
      serviceEnvironment(context.options.env),
    )
    .catch(() => "timeout" as const);
  return result === "timeout"
    ? undefined
    : { ok: result.exitCode === 0, stdout: result.stdout };
}

type UnitState = Readonly<{
  load: string;
  active: string;
  file: string;
  triggeredBy: string;
  fragment: string;
}>;

async function unitState(context: Context, unit: Gen3Unit): Promise<UnitState> {
  const result = await systemctl(
    context,
    "show",
    "--property=LoadState,ActiveState,UnitFileState,TriggeredBy,FragmentPath",
    "--",
    unit,
  );
  if (result === undefined || !result.ok) throw new Stop("systemd-unreadable");
  const properties = new Map<string, string>();
  for (const line of result.stdout.split("\n")) {
    const split = line.indexOf("=");
    if (split > 0) properties.set(line.slice(0, split), line.slice(split + 1));
  }
  const state = {
    load: properties.get("LoadState") ?? "",
    active: properties.get("ActiveState") ?? "",
    file: properties.get("UnitFileState") ?? "",
    triggeredBy: (properties.get("TriggeredBy") ?? "").trim(),
    fragment: properties.get("FragmentPath") ?? "",
  };
  if (state.load === "") throw new Stop("systemd-unreadable");
  return state;
}

const isActive = (state: UnitState) =>
  ["active", "activating", "reloading", "deactivating"].includes(state.active);
const isEnabled = (state: UnitState) => state.file.startsWith("enabled");

async function servicesBefore(context: Context): Promise<ServiceBefore[]> {
  const before: ServiceBefore[] = [];
  for (const unit of gen3Units) {
    const state = await unitState(context, unit);
    if (state.load === "not-found") continue;
    const own = context.targets.find((target) => target.unit === unit)?.path;
    // A unit systemd loads from anywhere but the account's unit directory
    // is someone else's: nothing of it is stopped or removed.
    if (state.fragment !== "" && state.fragment !== own)
      throw new Stop("unit-foreign");
    before.push({ unit, enabled: isEnabled(state), active: isActive(state) });
  }
  return before;
}

/** `disable --now` of every unit systemd knows, then a positive reading:
 * inactive, not enabled, triggered by nothing. */
async function stopServices(context: Context): Promise<void> {
  for (const unit of gen3Units) {
    const state = await unitState(context, unit);
    if (state.load === "not-found" || (!isActive(state) && !isEnabled(state)))
      continue;
    const result = await systemctl(context, "disable", "--now", "--", unit);
    if (result === undefined || !result.ok) throw new Stop("stop-failed");
  }
  for (const unit of gen3Units) {
    const state = await unitState(context, unit);
    if (state.load === "not-found") continue;
    if (isActive(state) || isEnabled(state)) throw new Stop("stop-failed");
    if (state.triggeredBy !== "") throw new Stop("unit-triggered");
  }
}

async function restoreServices(
  context: Context,
  services: readonly ServiceBefore[],
): Promise<boolean> {
  let ok = true;
  for (const service of services) {
    if (service.enabled) {
      const result = await systemctl(context, "enable", "--", service.unit);
      ok &&= result?.ok === true;
    }
    if (service.active) {
      const result = await systemctl(context, "start", "--", service.unit);
      ok &&= result?.ok === true;
    }
  }
  return ok;
}

/** This account's processes that run from Buddy GEN3's homes: their
 * executable or any argument is a path inside `~/.hermes` or `~/.t3-buddy`,
 * or `~/.local/bin/hermes`. */
async function gen3Processes(context: Context): Promise<number[]> {
  const procRoot = context.options.procRoot ?? "/proc";
  const roots = [
    join(context.home, ".hermes"),
    join(context.home, ".t3-buddy"),
  ];
  for (const root of [...roots]) {
    const real = await realpath(root).catch(() => undefined);
    if (real !== undefined && !roots.includes(real)) roots.push(real);
  }
  const bin = join(context.home, ".local", "bin", "hermes");
  const uid = process.getuid?.();
  const found: number[] = [];
  let names: string[];
  try {
    names = await readdir(procRoot);
  } catch {
    throw new Stop("processes-unreadable");
  }
  for (const name of names) {
    if (!/^[0-9]+$/.test(name)) continue;
    const pid = Number(name);
    if (pid === process.pid) continue;
    try {
      const info = await stat(join(procRoot, name));
      if (uid !== undefined && info.uid !== uid) continue;
      const argv = (await readFile(join(procRoot, name, "cmdline"), "utf8"))
        .split("\0")
        .filter((arg) => arg !== "");
      const exe = await readlink(join(procRoot, name, "exe")).catch(() => "");
      const paths = [exe.replace(/ \(deleted\)$/, ""), ...argv];
      if (
        paths.some(
          (path) =>
            path === bin || roots.some((root) => path.startsWith(root + sep)),
        )
      )
        found.push(pid);
    } catch {
      // A process that ended while it was read.
    }
  }
  return found;
}

/** TERM to every such process, then a positive reading that none is left,
 * and again after a quiet window: one that came back has something that
 * starts it, and nothing goes on. */
async function stopProcesses(context: Context): Promise<void> {
  const settle = context.options.settleMs ?? 10_000;
  const quiet = context.options.quietMs ?? 2_000;
  const deadline = Date.now() + settle;
  let left = await gen3Processes(context);
  const signalled = new Set<number>();
  while (left.length > 0) {
    for (const pid of left)
      if (!signalled.has(pid)) {
        signalled.add(pid);
        try {
          process.kill(pid, "SIGTERM");
        } catch {}
      }
    if (Date.now() >= deadline) throw new Stop("processes-running");
    await Bun.sleep(100);
    left = await gen3Processes(context);
    if (left.some((pid) => !signalled.has(pid)))
      throw new Stop("processes-restarting");
  }
  if (signalled.size === 0) return;
  await Bun.sleep(quiet);
  if ((await gen3Processes(context)).length > 0)
    throw new Stop("processes-restarting");
}

// --- Preparation -------------------------------------------------------------

async function prepare(
  context: Context,
  services: readonly ServiceBefore[],
): Promise<RunRecord> {
  const { home, archiv } = context;
  const stamp = directoryStamp(context.now);
  // What the copies read is read before the export, so that an unreadable
  // list of tasks stops before anything new lies in the archive.
  const tasks = await readTasks(join(home, ".hermes", "cron", "jobs.json"));
  const sources = await copySources(context);

  // Where neither conversation store is there (an earlier removal by hand
  // took both, #1484), there is nothing to export: the record says so and
  // the run goes on as after a verified export. Where at least one is
  // there, nothing goes without a verified export.
  let exported: Exported | NoSources;
  if (!(await storesThere(home))) exported = { sources: "none" };
  else {
    const exporter = context.options.exporter ?? exportArchive;
    const answer: ArchiveExport = await exporter({
      home,
      version: context.options.version,
      now: () => context.now,
    });
    if (answer.state !== "exported" || answer.path === undefined)
      throw new Stop(`export-${answer.reason ?? answer.state}`);
    const verified = await verifyArchive(answer.path);
    if (verified.state !== "verified") throw new Stop("archive-unverified");
    const manifest = await readFile(join(answer.path, manifestName));
    exported = {
      path: answer.path,
      manifest_sha256: sha256(manifest),
      records: answer.records ?? 0,
      attachments: answer.attachments ?? 0,
      attachments_missing: answer.attachments_missing ?? 0,
    };
  }

  const copies: Copy[] = [];
  const copy = async (
    name: Copy["name"],
    directory: string,
    files: readonly Entry[],
  ) => {
    if (files.length === 0) return undefined;
    const done = await copyFiles(join(archiv, directory), files);
    copies.push({ name, ...done });
    return done;
  };
  await copy("skills", `hermes-skills-${stamp}`, sources.files.skills);
  const cronDirectory = `hermes-cron-${stamp}`;
  await copy("cron", cronDirectory, sources.files.cron);
  const memories = sources.files.memories;
  await copy("memories", `hermes-memories-${stamp}`, memories);
  const delegationsDirectory = `delegations-${stamp}`;
  await copy("delegations", delegationsDirectory, sources.files.delegations);
  // Without a store the export carries no attachment: the old web chat's
  // files that are left go into the archive as a copy of their own before
  // ~/.t3-buddy goes (with a store, the export holds them).
  if (noSources(exported))
    await copy(
      "attachments",
      `t3-attachments-${stamp}`,
      sources.files.attachments,
    );
  const delegations = await readDelegations(sources.files.delegations);
  const openDelegations = delegations.filter((delegation) => delegation.open);

  if (tasks.length > 0 || openDelegations.length > 0) {
    const name = `gen3-otevrene-${stamp}.md`;
    const text = openItemsText(context, {
      tasks,
      delegations: openDelegations,
      cron: shownPath(home, join(archiv, cronDirectory)),
      delegationsPath: shownPath(home, join(archiv, delegationsDirectory)),
    });
    const path = join(archiv, name);
    const file = await open(path, "wx", 0o600);
    try {
      await file.writeFile(text);
      await file.sync();
    } finally {
      await file.close();
    }
    await syncDirectory(archiv);
    copies.push({ name: "open-items", path, files: 1, digest: sha256(text) });
  }

  const record: RunRecord = {
    format: recordFormat,
    phase: "ready",
    started_at: context.now.toISOString(),
    services,
    export: exported,
    copies,
    counts: {
      tasks: tasks.length,
      delegations: delegations.length,
      delegationsOpen: openDelegations.length,
      skills: sources.skills.length,
      memories: memories.length,
    },
    targets: (await presentTargets(context.targets))
      .filter((target) => !context.kept.has(target.path))
      .map((target) => shownPath(context.home, target.path)),
  };
  await writeRecord(context.stateDirectory, record);
  return record;
}

/** A ready record still holds when the archive and copies check as
 * recorded, every copied source still has the bytes it had (through any
 * symlink), and an export made now yields the same records as the recorded
 * one, attachments by their sha256; otherwise the preparation runs again,
 * with a new final export. */
async function stillReady(context: Context, record: RunRecord) {
  try {
    await checkArchived(context, record);
    const sources = await copySources(context);
    for (const name of copyNames) {
      if (
        name === "attachments" &&
        !noSources(record.export ?? { sources: "none" })
      )
        continue;
      const files = sources.files[name];
      const now = files.length === 0 ? undefined : digestOf(files);
      const recorded = record.copies?.find((copy) => copy.name === name);
      if (now !== recorded?.digest) return false;
    }
    return await sameExport(context, record);
  } catch (error) {
    if (error instanceof Stop) return false;
    throw error;
  }
}

/** An export into a directory of the run's own state, compared with the
 * recorded one by `records.jsonl` (which names each attachment's sha256),
 * and removed again. */
async function sameExport(context: Context, record: RunRecord) {
  const exported = record.export;
  if (exported === undefined) return false;
  // Still no store (checkArchived): nothing to compare.
  if (noSources(exported)) return true;
  const check = join(context.stateDirectory, `check-${randomUUID()}`);
  try {
    const answer = await (context.options.exporter ?? exportArchive)({
      home: context.home,
      output: check,
      version: context.options.version,
      now: () => context.now,
    });
    if (answer.state !== "exported") return false;
    const [now, then] = await Promise.all([
      readFile(join(check, recordsName)),
      readFile(join(exported.path, recordsName)),
    ]);
    return sha256(now) === sha256(then);
  } finally {
    await rm(check, { recursive: true, force: true });
  }
}

/** The export and the copies the record names, each as it was recorded. */
async function checkArchived(context: Context, record: RunRecord) {
  if (record.export === undefined || record.copies === undefined)
    throw new Stop("record-unreadable");
  if (noSources(record.export)) {
    // A store that is there again after a run found none: what was
    // recorded no longer holds, and nothing goes without an export of it.
    if (await storesThere(context.home)) throw new Stop("sources-appeared");
  } else {
    const exported = record.export;
    const manifest = await readFile(join(exported.path, manifestName)).catch(
      () => undefined,
    );
    if (manifest === undefined || sha256(manifest) !== exported.manifest_sha256)
      throw new Stop("archive-changed");
    if ((await verifyArchive(exported.path)).state !== "verified")
      throw new Stop("archive-changed");
  }
  for (const copy of record.copies) {
    const digest =
      copy.name === "open-items"
        ? await readFile(copy.path).then(sha256, () => "")
        : await listing(copy.path, false).then(
            (files) =>
              files.some((file) => file.link !== undefined)
                ? ""
                : digestOf(files),
            () => "",
          );
    if (digest !== copy.digest) throw new Stop("copies-changed");
  }
}

/** Whether Hermes's store or the old web chat's store is there, either one:
 * the exporter reads these two and nothing else. */
const storesThere = async (home: string) =>
  (await exists(join(home, hermesStore))) ||
  (await exists(join(home, t3Store)));

const copyNames = [
  "skills",
  "cron",
  "memories",
  "delegations",
  "attachments",
] as const;
type CopyName = (typeof copyNames)[number];

/** What the copies hold, read through every symlink: Buddy GEN3's own
 * skills, his scheduler, his memory and Delegace's state. */
async function copySources(context: Context): Promise<
  Readonly<{
    skills: readonly string[];
    files: Readonly<Record<CopyName, readonly Entry[]>>;
  }>
> {
  const { home } = context;
  const removed = await removedRoots(context);
  const skillsRoot = join(home, ".hermes", "skills");
  const skills = await customSkills(skillsRoot, removed);
  const skillFiles: Entry[] = [];
  for (const skill of skills)
    skillFiles.push(
      ...(await listing(join(skillsRoot, skill), true, skill, removed)),
    );
  return {
    skills,
    files: {
      skills: skillFiles,
      cron: await listing(join(home, ".hermes", "cron"), true, "", removed),
      memories: await listing(
        join(home, ".hermes", "memories"),
        true,
        "",
        removed,
      ),
      // Read only where no store is there (see prepare): with a store, the
      // export reads them and nothing here changes.
      attachments: (await storesThere(home))
        ? []
        : await listing(join(home, t3Attachments), true, "", removed),
      delegations: await listing(
        join(home, ".local", "state", "lazurio", "buddy", "delegations"),
        true,
        "",
        removed,
      ),
    },
  };
}

/** The directories the removal deletes whole, by their real paths: a
 * symlinked directory inside them is copied through the link. */
async function removedRoots(context: Context): Promise<string[]> {
  const roots: string[] = [];
  for (const target of context.targets)
    if (target.kind === "dir") {
      roots.push(target.path);
      const real = await realpath(target.path).catch(() => undefined);
      if (real !== undefined && real !== target.path) roots.push(real);
    }
  return roots;
}

/** A symlinked directory a copy follows: its real path, which must lie in
 * a directory the removal deletes (`copy-link-outside`: outside them it
 * outlives the removal, and an unknown tree is not copied blindly into the
 * archive) and must not be one the walk is already in (`copy-loop`). */
async function linkedDirectory(
  path: string,
  chain: readonly string[],
  removed: readonly string[],
): Promise<string> {
  const real = await realpath(path).catch(() => {
    throw new Stop("copy-unreadable");
  });
  if (!removed.some((root) => inside(root, real)))
    throw new Stop("copy-link-outside");
  if (chain.some((directory) => inside(real, directory)))
    throw new Stop("copy-loop");
  return real;
}

// --- Files -------------------------------------------------------------------

type Entry = Readonly<{
  /** Relative to the listed root, with `/`. */
  path: string;
  from: string;
  size: number;
  sha256: string;
  /** Without following: a symlink's target. */
  link?: string;
}>;

/** Every file under `root`, sorted. `follow`: a symlink to a regular file
 * counts as that file (a copy holds its bytes), and a symlink to a
 * directory inside `removed` counts as that directory (`linkedDirectory`);
 * any other symlink stops the step, since its copy could not be read once
 * the source is gone. Without `follow`, a symlink is listed by its target.
 * Sockets and pipes are no file to keep. An absent root lists nothing. */
async function listing(
  root: string,
  follow: boolean,
  prefix = "",
  removed: readonly string[] = [],
): Promise<Entry[]> {
  const entries: Entry[] = [];
  // `chain`: the real paths of the directories the walk is in.
  const walk = async (
    directory: string,
    at: string,
    chain: readonly string[],
  ) => {
    let names: string[];
    try {
      names = (await readdir(directory)).sort();
    } catch (error) {
      if (
        at === prefix &&
        ["ENOENT", "ENOTDIR"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        return;
      throw new Stop("copy-unreadable");
    }
    const real = chain[chain.length - 1] ?? directory;
    for (const name of names) {
      const path = join(directory, name);
      const rel = at === "" ? name : `${at}/${name}`;
      const info = await lstat(path).catch(() => {
        throw new Stop("copy-unreadable");
      });
      if (info.isDirectory())
        await walk(path, rel, [...chain, join(real, name)]);
      else if (info.isFile()) entries.push(await fileEntry(path, rel, false));
      else if (info.isSymbolicLink()) {
        if (!follow) {
          const link = await readlink(path).catch(() => "");
          entries.push({ path: rel, from: path, size: 0, sha256: "", link });
          continue;
        }
        const target = await stat(path).catch(() => undefined);
        if (target?.isFile()) entries.push(await fileEntry(path, rel, true));
        else if (target?.isDirectory())
          await walk(path, rel, [
            ...chain,
            await linkedDirectory(path, chain, removed),
          ]);
        else throw new Stop("copy-unsupported");
      }
    }
  };
  const top = await lstat(root).catch(() => undefined);
  if (top === undefined) return [];
  if (top.isDirectory()) await walk(root, prefix, [await realpath(root)]);
  else if (
    follow &&
    top.isSymbolicLink() &&
    (await stat(root).catch(() => undefined))?.isDirectory()
  )
    await walk(root, prefix, [await linkedDirectory(root, [], removed)]);
  else throw new Stop("copy-unsupported");
  return entries;
}

async function fileEntry(
  path: string,
  rel: string,
  follow: boolean,
): Promise<Entry> {
  try {
    const file = await open(
      path,
      follow ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      const bytes = await file.readFile();
      return {
        path: rel,
        from: path,
        size: bytes.length,
        sha256: sha256(bytes),
      };
    } finally {
      await file.close();
    }
  } catch {
    throw new Stop("copy-unreadable");
  }
}

const digestOf = (entries: readonly Entry[]) =>
  sha256(
    entries
      .map((entry) =>
        entry.link === undefined
          ? `${entry.path}\0${entry.size}\0${entry.sha256}`
          : `${entry.path}\0link\0${entry.link}`,
      )
      .join("\n"),
  );

/** The files into a new directory of the archive, as real owner-only files,
 * written beside it and renamed into place; then the copy listed again,
 * without following anything, and compared with its source. */
async function copyFiles(
  target: string,
  files: readonly Entry[],
): Promise<{ path: string; files: number; digest: string }> {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (await exists(target)) throw new Stop("copy-exists");
  const staging = join(
    parent,
    `.${target.slice(parent.length + 1)}.${randomUUID()}.partial`,
  );
  let published = false;
  try {
    await mkdir(staging, { mode: 0o700 });
    for (const file of files) {
      const to = join(staging, ...file.path.split("/"));
      await mkdir(dirname(to), { recursive: true, mode: 0o700 });
      const bytes = await readFile(file.from);
      if (sha256(bytes) !== file.sha256) throw new Stop("copy-changed");
      const handle = await open(to, "wx", 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await syncDirectory(staging);
    await rename(staging, target);
    published = true;
    await syncDirectory(parent);
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
  }
  const copied = await listing(target, false);
  const expected = files.map(({ path, size, sha256 }) => ({
    path,
    size,
    sha256,
  }));
  if (
    copied.some((entry) => entry.link !== undefined) ||
    JSON.stringify(
      copied.map(({ path, size, sha256 }) => ({ path, size, sha256 })),
    ) !== JSON.stringify(expected)
  )
    throw new Stop("copy-mismatch");
  return { path: target, files: copied.length, digest: digestOf(copied) };
}

// --- What Buddy GEN3 left open -----------------------------------------------

type Task = Readonly<{
  name: string;
  schedule: string;
  next: string;
  paused: boolean;
}>;

const text = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
        .replace(/[\r\n\t`]+/g, " ")
        .trim()
        .slice(0, 200)
    : "";

/** Hermes's scheduler list (`cron/jobs.json`, `{jobs: [...]}`, as Hermes
 * reads it also a bare list or an id-keyed map). Absent: none. Anything
 * else is an unknown state, and nothing goes on. */
async function readTasks(path: string): Promise<Task[]> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Stop("tasks-unreadable");
  }
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^﻿/, ""));
  } catch {
    throw new Stop("tasks-unreadable");
  }
  const list = Array.isArray(data)
    ? data
    : typeof data === "object" && data !== null && "jobs" in data
      ? (data as { jobs: unknown }).jobs
      : undefined;
  const jobs = Array.isArray(list)
    ? list
    : typeof list === "object" && list !== null
      ? Object.entries(list).map(([id, job]) =>
          typeof job === "object" && job !== null ? { id, ...job } : job,
        )
      : undefined;
  if (jobs === undefined) throw new Stop("tasks-unreadable");
  return jobs.flatMap((job) => {
    if (typeof job !== "object" || job === null) return [];
    const j = job as Record<string, unknown>;
    const schedule = j.schedule as Record<string, unknown> | string | undefined;
    return [
      {
        name: text(j.name) || text(j.id) || "?",
        schedule:
          text(j.schedule_display) ||
          (typeof schedule === "object" && schedule !== null
            ? text(schedule.display) || text(schedule.expr)
            : text(schedule)),
        next: text(j.next_run_at),
        paused: j.enabled === false,
      },
    ];
  });
}

/** Buddy GEN3's own skills: each directory with a `SKILL.md` under
 * `~/.hermes/skills` whose name `.bundled_manifest` (Hermes's list of the
 * skills it ships, `name:hash` per line) does not name. A symlinked
 * directory is followed as `listing` follows it, so a skill that lives
 * behind a link inside `~/.hermes` is found and copied. */
async function customSkills(
  root: string,
  removed: readonly string[],
): Promise<string[]> {
  if (!(await exists(root))) return [];
  let bundled: Set<string>;
  try {
    const manifest = await readFile(join(root, ".bundled_manifest"), "utf8");
    bundled = new Set(
      manifest
        .split("\n")
        .map((line) => line.split(":")[0]?.trim() ?? "")
        .filter((name) => name !== ""),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Stop("skills-unreadable");
    bundled = new Set();
  }
  const skills: string[] = [];
  const walk = async (
    directory: string,
    at: string,
    chain: readonly string[],
  ) => {
    let names: string[];
    try {
      names = (await readdir(directory)).sort();
    } catch {
      throw new Stop("skills-unreadable");
    }
    const real = chain[chain.length - 1] ?? directory;
    if (at !== "" && names.includes("SKILL.md")) {
      const name = at.split("/").pop() ?? at;
      if (!bundled.has(name)) skills.push(at);
      return;
    }
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const path = join(directory, name);
      const rel = at === "" ? name : `${at}/${name}`;
      const info = await lstat(path).catch(() => undefined);
      if (info?.isDirectory())
        await walk(path, rel, [...chain, join(real, name)]);
      else if (
        info?.isSymbolicLink() &&
        (await stat(path).catch(() => undefined))?.isDirectory()
      )
        await walk(path, rel, [
          ...chain,
          await linkedDirectory(path, chain, removed),
        ]);
    }
  };
  await walk(root, "", [await realpath(root)]);
  return skills;
}

type Delegation = Readonly<{
  file: string;
  name: string;
  bot: string;
  due: string;
  state: string;
  open: boolean;
}>;

/** Delegace's records (`<id>.json`, `verze: 1`): open by their state; one
 * that cannot be read counts as open, so that Buddy GEN4 names it. */
async function readDelegations(files: readonly Entry[]): Promise<Delegation[]> {
  const delegations: Delegation[] = [];
  for (const file of files) {
    if (file.path.includes("/") || !file.path.endsWith(".json")) continue;
    let record: Record<string, unknown> | undefined;
    try {
      const value: unknown = JSON.parse(await readFile(file.from, "utf8"));
      record =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : undefined;
    } catch {
      record = undefined;
    }
    const state = text(record?.stav);
    delegations.push({
      file: file.path,
      name: text(record?.nazev) || "?",
      bot: text(record?.bot),
      due: text(record?.termin),
      state: state || "?",
      open: record === undefined || openDelegationStates.has(state),
    });
  }
  return delegations;
}

function openItemsText(
  context: Context,
  items: Readonly<{
    tasks: readonly Task[];
    delegations: readonly Delegation[];
    cron: string;
    delegationsPath: string;
  }>,
): string {
  const cs = context.locale === "cs";
  const lines = [
    cs ? "# Rozpracované po starém Buddym" : "# Left open by the old Buddy",
    "",
    cs
      ? `Starý Buddy (GEN3) byl z tohoto Prostředí odstraněn ${context.now.toISOString()}. Tohle u něj zůstalo otevřené. Nic z toho už neběží a samo se neobnoví; navázat na to jde jen na pokyn uživatele.`
      : `The old Buddy (GEN3) was removed from this Environment at ${context.now.toISOString()}. This was still open with him. None of it runs any more or comes back by itself; it is taken up only on the user's word.`,
    "",
  ];
  if (items.tasks.length > 0) {
    lines.push(
      cs
        ? `## Naplánované úlohy (${items.tasks.length})`
        : `## Scheduled tasks (${items.tasks.length})`,
      "",
      cs
        ? `Kopie plánovače: \`${items.cron}/jobs.json\`.`
        : `The scheduler's copy: \`${items.cron}/jobs.json\`.`,
      "",
    );
    for (const task of items.tasks)
      lines.push(
        `- „${task.name}“: ${cs ? "rozvrh" : "schedule"} \`${task.schedule || "?"}\`` +
          (task.next === ""
            ? ""
            : cs
              ? `, další běh byl ${task.next}`
              : `, next run was ${task.next}`) +
          (task.paused ? (cs ? ", pozastavená" : ", paused") : ""),
      );
    lines.push("");
  }
  if (items.delegations.length > 0) {
    lines.push(
      cs
        ? `## Otevřené delegace (${items.delegations.length})`
        : `## Open delegations (${items.delegations.length})`,
      "",
    );
    for (const delegation of items.delegations)
      lines.push(
        `- „${delegation.name}“` +
          (delegation.bot === ""
            ? ""
            : cs
              ? ` pro bota ${delegation.bot}`
              : ` for the bot ${delegation.bot}`) +
          (delegation.due === ""
            ? ""
            : cs
              ? `, termín ${delegation.due}`
              : `, due ${delegation.due}`) +
          `, ${cs ? "stav" : "state"} ${delegation.state}: \`${items.delegationsPath}/${delegation.file}\``,
      );
    lines.push("");
  }
  return lines.join("\n");
}

// --- Removal -----------------------------------------------------------------

async function removeAndFinish(
  context: Context,
  given: RunRecord,
  answer: Answer,
): Promise<Gen3Remove> {
  let record = given;
  // A run that comes from readiness knows whether it removed anything; one
  // that resumes a removal may follow an earlier one that did.
  const resumed = record.phase === "removing";
  let marked = false;
  let removing = false;
  try {
    // The archive and copies by the record; a missing or changed one stops
    // everything, and nothing is exported again.
    await checkArchived(context, record);
    if (!resumed) {
      await writeRecord(context.stateDirectory, {
        ...record,
        phase: "removing",
      });
      marked = true;
    }
    // Whatever of the units is still there stays stopped, and no process
    // runs from what is still there.
    await stopServices(context);
    await stopProcesses(context);
    record = await keepAttachments(context, record);
    await removeTargets(context, () => {
      removing = true;
    });
    await context.options.crash?.("after-removal");
    await checkGone(context);
    // Buddy GEN4's instructions once Buddy GEN3 is gone, then the proof.
    const failure = await applyBuddyFolderPersona(context.folder);
    if (failure !== undefined) throw new Stop("buddy-instructions", "failed");
    const current = await buddyFolderInPlace(context.folder).catch(() => false);
    const exported = record.export;
    const counts = record.counts;
    if (exported === undefined || counts === undefined)
      throw new Stop("record-unreadable");
    const openItems = record.copies?.find((copy) => copy.name === "open-items");
    const attachments = record.copies?.find(
      (copy) => copy.name === "attachments",
    );
    const result = answer("removed", {
      ...(noSources(exported)
        ? {
            export: "no-sources" as const,
            archive: {
              records: 0,
              attachments: attachments?.files ?? 0,
              attachments_missing: 0,
              ...(attachments === undefined
                ? {}
                : {
                    attachments_path: shownPath(context.home, attachments.path),
                  }),
            },
          }
        : {
            export: "verified" as const,
            archive: {
              path: shownPath(context.home, exported.path),
              records: exported.records,
              attachments: exported.attachments,
              attachments_missing: exported.attachments_missing,
            },
          }),
      tasks: counts.tasks,
      delegations: { copied: counts.delegations, open: counts.delegationsOpen },
      skills: counts.skills,
      memories: counts.memories,
      ...(openItems === undefined
        ? {}
        : { open_items: shownPath(context.home, openItems.path) }),
      removed: record.targets ?? [],
      ...(context.kept.size === 0
        ? {}
        : {
            kept: [...context.kept].map(([path, reason]) => ({
              path: shownPath(context.home, path),
              reason,
            })),
          }),
      buddy: { generation: 4, instructions: current ? "current" : "behind" },
    });
    await mkdir(context.archiv, { recursive: true, mode: 0o700 });
    await writeDurableFile(
      context.archiv,
      proofName,
      new TextEncoder().encode(`${JSON.stringify(result, null, 2)}\n`),
    );
    await rm(join(context.stateDirectory, "record.json"), { force: true });
    return result;
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    const state = error instanceof Stop ? error.state : "failed";
    const reason = error instanceof Stop ? error.reason : "error";
    if (resumed || removing) return answer(state, { reason });
    // Nothing was removed: the services run again as they were, and the
    // record goes; when they cannot all be started, it stays, back at
    // readiness, with their states for the next run.
    const restored = await restoreServices(context, record.services);
    if (restored)
      await rm(join(context.stateDirectory, "record.json"), { force: true });
    else if (marked)
      await writeRecord(context.stateDirectory, { ...record, phase: "ready" });
    return answer(state, {
      reason,
      services: restored ? "restored" : "restore-failed",
    });
  }
}

/** Where no store was there, the web chat's attachments that are still in
 * ~/.t3-buddy, once nothing of Buddy GEN3 runs, against the recorded copy
 * (a run that resumes a removal may come after a change since readiness):
 * when they differ, they are copied anew into a copy of their own and the
 * record names it before anything of ~/.t3-buddy goes. The earlier copy
 * stays in the archive. */
async function keepAttachments(
  context: Context,
  record: RunRecord,
): Promise<RunRecord> {
  if (record.export === undefined || !noSources(record.export)) return record;
  const files = (await copySources(context)).files.attachments;
  const recorded = record.copies?.find((copy) => copy.name === "attachments");
  if ((files.length === 0 ? undefined : digestOf(files)) === recorded?.digest)
    return record;
  if (files.length === 0) return record;
  let target = join(
    context.archiv,
    `t3-attachments-${directoryStamp(context.now)}`,
  );
  if (await exists(target)) target = `${target}-${randomUUID().slice(0, 8)}`;
  const done = await copyFiles(target, files);
  const kept: RunRecord = {
    ...record,
    phase: "removing",
    copies: [
      ...(record.copies ?? []).filter((copy) => copy.name !== "attachments"),
      { name: "attachments", ...done },
    ],
  };
  await writeRecord(context.stateDirectory, kept);
  return kept;
}

/** `removing` is called before the first removal is tried. */
async function removeTargets(
  context: Context,
  removing: () => void,
): Promise<void> {
  await checkOrigins(context);
  const remove = async (target: Target) => {
    removing();
    try {
      if (target.kind === "dir" || target.kind === "dropin")
        await rm(target.path, { recursive: true, force: true });
      else await unlink(target.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new Stop("remove-failed", "failed");
    }
  };
  const of = (kind: Target["kind"]) =>
    context.targets.filter((target) => target.kind === kind);
  for (const target of [...of("unit"), ...of("dropin")]) await remove(target);
  const reload = await systemctl(context, "daemon-reload");
  if (reload === undefined || !reload.ok)
    throw new Stop("remove-failed", "failed");
  // A unit that exited non-zero when it was stopped stays loaded as
  // `failed` after its file is gone, until `reset-failed` (#1333). Clear it
  // so nothing lists a unit that no longer exists; a unit systemd does not
  // hold answers non-zero, which is fine.
  for (const unit of gen3Units)
    await systemctl(context, "reset-failed", "--", unit);
  const [t3, hermes] = of("dir");
  if (t3 !== undefined) await remove(t3);
  await context.options.crash?.("mid-removal");
  if (hermes !== undefined) await remove(hermes);
  for (const target of [...of("bin"), ...of("delegace")])
    if (!context.kept.has(target.path)) await remove(target);
  // Buddy GEN3's layer, the four files Lazurio owns and nothing beside them,
  // under the Folder's own lock as every write of it; a directory of the
  // layer goes only once it is empty.
  await withFolderOperationLock(join(context.folder, ".lazurio"), async () => {
    for (const target of of("layer")) await remove(target);
    const directories = new Set<string>();
    for (const target of of("layer"))
      for (
        let directory = dirname(target.path);
        inside(join(context.folder, buddyDirectory), directory);
        directory = dirname(directory)
      )
        directories.add(directory);
    for (const directory of [...directories].sort(
      (a, b) => b.length - a.length,
    ))
      await rmdir(directory).catch(() => undefined);
  });
}

async function checkGone(context: Context): Promise<void> {
  if (
    (await presentTargets(context.targets)).some(
      (target) => !context.kept.has(target.path),
    )
  )
    throw new Stop("remove-incomplete", "failed");
  for (const unit of gen3Units)
    if ((await unitState(context, unit)).load !== "not-found")
      throw new Stop("remove-incomplete", "failed");
  if ((await gen3Processes(context)).length > 0)
    throw new Stop("processes-running", "failed");
}

// --- The record --------------------------------------------------------------

async function readRecord(
  directory: string,
): Promise<RunRecord | undefined | "unreadable"> {
  let raw: string;
  try {
    raw = await readFile(join(directory, "record.json"), "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? undefined
      : "unreadable";
  }
  try {
    const record = JSON.parse(raw) as RunRecord;
    if (
      record?.format !== recordFormat ||
      !["preparing", "ready", "removing"].includes(record.phase) ||
      !Array.isArray(record.services) ||
      (record.phase !== "preparing" &&
        (record.export === undefined || record.copies === undefined))
    )
      return "unreadable";
    return record;
  } catch {
    return "unreadable";
  }
}

const writeRecord = (directory: string, record: RunRecord) =>
  writeDurableFile(
    directory,
    "record.json",
    new TextEncoder().encode(`${JSON.stringify(record, null, 2)}\n`),
  );
