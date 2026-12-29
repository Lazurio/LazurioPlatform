import { constants } from "node:fs";
import { access, rm, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { sleepTimes } from "../browser/people/sleep";
import {
  contentLockDirectory,
  processGitHubHost,
  readFolderKind,
} from "../content/host";
import { contentScope } from "../content/model";
import { contentSyncEveryMs, readSyncRecord } from "../content/sync-record";
import { withFolderReadLock } from "../folder/lock";
import { canonicalCheckoutDirectory } from "../folder/owned-directory";
import { readFolderState } from "../folder/read-state";
import {
  isModuleId,
  ModuleOriginError,
  moduleOrigin,
} from "../launchpad/hosted-entry";
import {
  type Catalog,
  type CatalogOrganization,
  readFolderCatalog,
} from "../organizations/catalog";
import { selectCatalogOrganization } from "../organizations/catalog-selection";
import {
  observePersonalspaceModule,
  type PersonalspaceHolderRead,
  personalspaceMayOwn,
  personalspaceName,
  resolvePersonalspaceApplication,
  unverifiedPersonalspace,
} from "../organizations/personalspace";
import { observeModuleDirectory } from "../organizations/read-applications";
import { checkoutRefusal } from "../providers/checkout-custody";
import { networkEnvironmentOf } from "../tools/network-environment";
import { toolsEnvironmentOf } from "../tools/overview";
import { resolveOnPath, runTool } from "../tools/status";
import { resolveInstallBase } from "../update/base";
import { processVaultHost } from "../vault/host";
import { createApplicationCoordination } from "./application-coordination";
import { buildEnvironment } from "./application-environment";
import {
  type ApplicationRunner,
  type RunnerKind,
  selectApplicationRunnerKind,
} from "./application-runner";
import {
  type BuildJob,
  type BuildOutcome,
  type BuildRunner,
  buildUnderWay,
  createBuilds,
  processAlive,
} from "./built/builds";
import { gitCheckoutReader, type ReadCheckout } from "./built/checkout";
import {
  appBuildDirectory,
  type BuildInput,
  type BuildRecord,
  buildCacheRoot,
  buildKeyOf,
  buildLockFile,
  listBuildStates,
  moduleBuildDirectory,
  openBuildStore,
  staticServerFiles,
  staticServerServes,
} from "./built/store";
import {
  type BuildWatcher,
  createBuildWatcher,
  type DirectoryWatch,
  type WatchedApp,
} from "./built/watcher";
import {
  createModuleBunResolver,
  isRuntimeReason,
  type ModuleBunResolver,
  runtimeMayPass,
} from "./bun-runtime";
import {
  type DataMountHost,
  moduleDataMounts,
  provideDataMounts,
  stagingDataRepository,
} from "./data-mounts";
import { readPinnedBun } from "./install-authority";
import { createApplicationLifecycle } from "./lifecycle";
import { observeConnected } from "./listener-ownership";
import { localApplicationAdapters } from "./local-application-adapters";
import { PreparationRefused, preparationRefusal } from "./preparation-refusal";
import { readModuleApplication } from "./read-application";
import {
  type RuntimeSecretFinding,
  type RuntimeSecretSource,
  RuntimeSecretUnavailable,
  vaultRuntimeSecretSource,
} from "./runtime-secrets";
import {
  createServiceManagerProcess,
  userManagerState,
} from "./service-manager-process";
import { createSessionRunner } from "./session-runner";
import { declaredSiblings, RequiredSlotRefused } from "./sibling-origins";
import {
  environmentBranch,
  prepareStagingData,
  resetStagingData,
  type StagingDataHost,
  type StagingDataRefusal,
  type StagingDataStatus,
  type StagingRunning,
  stagingDataDirectory,
  stagingDataStatus,
  stagingGit,
} from "./staging-data";
import {
  clearStopRecord,
  readStopRecord,
  type StopRecord,
  type StopRecordKey,
  stopRecordDirectory,
  writeStopRecord,
} from "./stop-record";
import {
  applicationCoordinationLockFile,
  applicationUnitName,
  createSystemdUserRunner,
  journalLinesMax,
  readApplicationJournal,
} from "./systemd-user-runner";

// The module lifecycle of a Folder (launchpad-parity B3, root decision 0167):
// `lazurio module start|prepare|stop|status|logs <Org>/<module>` and the Launchpad's
// `/api/modules/<org>/<module>/…` answer from this one core, and so does the
// gateway's `ensure` on a hosted Machine (B5), by module id. A module of the
// Personalspace (B11) is `personalspace/<module>`, and its lifecycle is keyed
// by its owner directory as an Organization's is by its root. A module is named
// through the catalog's selection rule and runs its declared app through the
// existing lifecycle, runners and adapters. There is no state of its own: what
// runs is what the OS service manager (Linux) or the Launchpad's session
// (macOS) reports, and every call reads the catalog again. A Personalspace
// module runs only from the Personalspace this Environment's GitHub account
// holds (#186): the holder decision is asked with the catalog, at the
// selection and again by the lifecycle's own authorization.

export type ModuleVerb =
  | "start"
  | "prepare"
  | "build"
  | "stop"
  | "status"
  | "logs";
export const moduleVerbs: readonly ModuleVerb[] = [
  "start",
  "prepare",
  "build",
  "stop",
  "status",
  "logs",
];

/** Every operation of this core: the CLI's verbs and the gateway's `ensure`
 * (launchpad-parity B5), which only the hosted Launchpad serves. */
export type ModuleOperation = ModuleVerb | "ensure" | "staging-data";

/** Where the module operations run: the environment of the operator's account.
 * Trusted composition, never request input. */
export type ModuleHost = Readonly<{
  platform: string;
  /** The operator's home; Bun is `<home>/.local/bin/bun` (B2, decision 0161). */
  home: string | undefined;
  /** PATH of a started application. */
  path: string;
  tmpdir?: string | undefined;
  /** The proxy and certificate variables of this process
   * (`networkEnvironmentOf`, #479): a module's preparation and checks and
   * the fetch of the Bun it pins reach the network the way this process
   * does. Never the started application (F26 point 3) nor a build, whose
   * environment `systemd-run` takes on its command line. Empty or absent:
   * nothing of it. */
  network?: Readonly<Record<string, string>> | undefined;
  /** The user manager's runtime directory (`XDG_RUNTIME_DIR`), on Linux. */
  runtimeDirectory: string | undefined;
  /** This executable: the session runner's process guard. */
  platformExecutable: string;
  /** A development or test override of the standard Bun path. */
  bunExecutable?: string | undefined;
  /** The Bun an App pins, as its runtime (decision F62): the user's when it
   * is that version, else the runtime cache under `home`, else a verified
   * fetch with Bun's own installer. By default the resolver of `home` with
   * the user's Bun; a test seam. */
  resolveBun?: ModuleBunResolver | undefined;
  /** Who owns started applications on this Machine. */
  runnerKind: () => Promise<RunnerKind>;
  createRunner: (
    kind: RunnerKind,
    organizationDirectory: string,
  ) => ApplicationRunner;
  readJournal: (
    unit: string,
    lines: number,
  ) => ReturnType<typeof readApplicationJournal>;
  /** Where the declared runtime secrets of the Folder's apps are read
   * (decision F46): the Environment vault of this process. None: an app
   * that requires a secret does not start (`no-vault-identity`). */
  runtimeSecrets?: ((folder: string) => RuntimeSecretSource) | undefined;
  /** Where a module's own data mounts are provided from at its preparation
   * (launchpad-parity B7): this Environment's gh and git and the install
   * base's content locks. None: no module provides its data here. */
  dataMounts?: DataMountHost | undefined;
  /** Where built apps are built and kept (decision F58): the account's
   * build cache and build lock, and its git, which reads the checkouts a
   * build is keyed by. None: every app runs its development script. */
  builds?:
    | Readonly<{
        cacheRoot: string;
        lockFile: string;
        readCheckout: ReadCheckout;
        /** Test seam: the build process. */
        runBuild?: BuildRunner | undefined;
      }>
    | undefined;
}>;

/** The standard Bun of the operator's account (B2): one rule for the CLI, the
 * Launchpad and every Machine, following the operator's own Bun updates. An
 * App that pins another version runs that version, its runtime (F62). */
export const standardBun = "~/.local/bin/bun";

/** The host of this process: its account, the standard toolchain path and
 * the runner the platform selects (`systemd-user` on Linux with a reachable
 * user manager, otherwise `session`). */
export function processModuleHost(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
  platformExecutable: string = process.execPath,
): ModuleHost {
  const home = env.HOME?.startsWith("/") ? env.HOME : undefined;
  const runtimeDirectory = env.XDG_RUNTIME_DIR;
  const local = home === undefined ? [] : [`${home}/.local/bin`];
  // Linux: the installed unit's PATH line (B2), so the CLI and the Launchpad
  // start identical units. macOS: the session keeps its own PATH after it.
  const path = [
    ...local,
    ...(platform === "linux"
      ? ["/usr/local/bin", "/usr/bin", "/bin"]
      : (env.PATH ?? "/usr/bin:/bin").split(":").filter((entry) => entry)),
  ]
    .filter((entry, index, all) => all.indexOf(entry) === index)
    .join(":");
  let kind: Promise<RunnerKind> | undefined;
  // The same gh, git and per-user install base as content installation
  // (`processContentHost`), so a data mount a start clones and one an install
  // clones share one content lock.
  const tools = toolsEnvironmentOf(env, platform, runTool);
  const base = resolveInstallBase({
    platform,
    env: { XDG_DATA_HOME: tools.xdg?.XDG_DATA_HOME },
    homedir: tools.home,
  });
  // The modules prepared for STAGING over the Environment's own branch of
  // their data (`lazurio module staging-data`), in the account's state.
  const stagingDirectory = stagingDataDirectory(home, env);
  return Object.freeze({
    platform,
    home,
    path,
    tmpdir: env.TMPDIR,
    network: networkEnvironmentOf(env),
    runtimeDirectory,
    platformExecutable,
    runnerKind: () => {
      kind ??= selectApplicationRunnerKind({
        platform,
        environment: { XDG_RUNTIME_DIR: runtimeDirectory },
        userManagerState: () =>
          userManagerState(createServiceManagerProcess(runtimeDirectory ?? "")),
      });
      return kind;
    },
    createRunner: (selected: RunnerKind, organizationDirectory: string) =>
      selected === "systemd-user"
        ? createSystemdUserRunner({
            organizationDirectory,
            runtimeDirectory: runtimeDirectory as string,
            run: createServiceManagerProcess(runtimeDirectory as string),
          })
        : createSessionRunner(platformExecutable),
    readJournal: (unit: string, lines: number) =>
      readApplicationJournal(
        createServiceManagerProcess(runtimeDirectory ?? ""),
        unit,
        lines,
      ),
    ...(base === undefined
      ? {}
      : {
          dataMounts: Object.freeze({
            ...processGitHubHost({ env, platform, tools }),
            lockDirectory: contentLockDirectory(base),
            ...(stagingDirectory === null
              ? {}
              : {
                  staging: Object.freeze({
                    directory: stagingDirectory,
                    git: stagingGit(() =>
                      resolveOnPath("git", tools.path, platform),
                    ),
                  }),
                }),
          }),
        }),
    // The account's build cache and its git (decision F58).
    ...(home === undefined
      ? {}
      : {
          builds: Object.freeze({
            cacheRoot: buildCacheRoot(home, env),
            lockFile: buildLockFile(home, env),
            readCheckout: gitCheckoutReader(() =>
              resolveOnPath("git", tools.path, platform),
            ),
          }),
        }),
    // The vault of the Environment this process serves, read anew at each
    // start from its handover and Folder (decision F43).
    runtimeSecrets: (folder: string) =>
      vaultRuntimeSecretSource(
        processVaultHost({
          folder: async () => folder,
          env,
          platform,
          run: runTool,
        }),
      ),
  });
}

/** The typed refusal of a module operation. Reasons of the catalog
 * (`organization-not-executable`, `no-app`, …) and of the lifecycle
 * (`port-occupied`, `prerequisites-not-ready`, `coordination-busy`, …) are
 * kept verbatim. A file of the module's checkout that the checkout rule
 * refuses (decision F23) is `declaration-not-regular`, `declaration-owner`
 * or `declaration-too-large` with its module-relative `file`, whether the
 * catalog or the start read it. A preparation that cannot run for a known
 * reason (decision F25) is one of `preparationReasons` with the package or
 * lockfile it concerns. */
export type ModuleBlocked = Readonly<{
  kind: "blocked";
  operation: ModuleOperation;
  reason: string;
  organization?: string;
  module?: string;
  app?: string;
  /** `organization-ambiguous`, `module-ambiguous`: the directories of every
   * candidate. */
  candidates?: readonly string[];
  /** `toolchain-missing`: which tool and where it is expected. */
  tool?: string;
  expected?: string;
  /** `declaration-*`: the refused file, relative to the module, to the
   * Organization root for an Organization document, or `~/…` for the
   * account's own package manager configuration; `preparation-*`: the
   * package or lockfile, relative to the module; `required-slot-*`: the
   * slot the app requires, relative to the Organization root. Never
   * absolute. */
  file?: string;
  /** `runtime-secret-unavailable` (decision F46): each declared secret the
   * app cannot start without, by its name, and why it has no value. Never
   * a value. */
  secrets?: readonly RuntimeSecretFinding[];
  /** `build-failed` and the other refusals of a built app's build
   * (decision F58): its builds, with the failure and its log. */
  build?: ModuleBuild;
  /** `staging-data-unverified`: which check of the module's STAGING data
   * failed (`checkout-path`, `origin`, `branch`, `configuration`,
   * `record-unreadable`). */
  detail?: string;
}>;

/** A built app's builds (decision F58: a static app, or an app with its own
 * server, the addendum of 2026-10-21), in every answer about one. */
export type ModuleBuild = Readonly<{
  /** What the running app was started as: its built version or its
   * development script (also one started before builds existed); null
   * while it does not run. A run that ended by itself keeps it. */
  mode: "built" | "dev" | null;
  /** The build the running app serves. */
  served: Readonly<{ key: string; commit: string }> | null;
  /** The newest build there is. */
  current: Readonly<{
    key: string;
    commit: string;
    at: string;
    dirty: boolean;
  }> | null;
  /** A build under way, of this commit; or one waiting for its turn
   * behind another app's build (`queued`, its commit not read yet). */
  building: Readonly<{
    commit: string | null;
    at: string;
    queued: boolean;
  }> | null;
  /** The last build that failed, newer than the current one; its log in
   * the account's build cache (`~/…`). */
  failure: Readonly<{
    commit: string;
    at: string;
    reason: string;
    log: string;
  }> | null;
  /** The module's checkout now (the build verb only). */
  head?: Readonly<{
    commit: string;
    branch: string | null;
    dirty: boolean;
  }>;
}>;

export type ModuleState =
  | "running"
  | "starting"
  | "stopping"
  | "ended"
  | "stopped";

export type ModuleAnswer = Readonly<{
  kind: "module";
  operation: Exclude<ModuleOperation, "logs">;
  organization: string;
  module: string;
  app: string;
  runner: RunnerKind;
  /** True under the service manager: the app outlives a Launchpad restart. */
  survivesLaunchpadRestart: boolean;
  /** The lifecycle's own result: `started`, `already-managed`, `prepared`,
   * `group-stopped`, `status`, `not-managed`; for `ensure` also
   * `start-pending`, a start still running when the answer was due. */
  outcome: string;
  state: ModuleState;
  /** The declared health passed on a listener this app's owner holds. */
  healthy: boolean;
  /** The service manager's identity of this run; null for a session app. */
  service: Readonly<{ unit: string; invocationId: string }> | null;
  /** The browser link, only while the app reports healthy (root AGENTS.md
   * names it `result.runtime.url`). On a hosted Machine it is composed only
   * from the recorded entry's module origin template, locally it is the
   * loopback URL the app's owner observed. */
  runtime: Readonly<{ url: string }> | null;
  /** Why a healthy app has no link. */
  runtimeReason?: string;
  /** A start: the optional runtime secrets the app started without, and
   * why (decision F46, root decision 0196); a note, not a refusal. */
  secretsNotProvided?: readonly RuntimeSecretFinding[];
  /** A built app (decision F58): what it serves and its builds. */
  build?: ModuleBuild;
  /** The module's primary checkout does not follow its published branch by
   * itself (decision F9's amendment of 2026-10-24): the last synchronization
   * left it as it is, for this reason (`syncBlockedReasons`). Absent
   * otherwise. */
  sync?: Readonly<{ result: "blocked"; reason: string }>;
  /** A stopped app: who stopped it last and why (LazurioPlatform#1035),
   * from its stop record; absent when none is kept. */
  lastStop?: StopRecord;
}>;

/** One built app's answer when `lazurio update` builds what changed (root
 * decision 0212 point 3, `refreshBuilt`). */
export type BuiltRefresh = Readonly<{
  /** The names the module routes take: the Organization's slug, the
   * module's id and the app's package. */
  organization: string;
  module: string;
  app: string;
  /** `built`: its checkout moved past its build and was built now, and a
   * running build swapped onto it; `current`: its checkout's build is there
   * already; `failed`: it could not be built now (`reason`), or the last
   * build of this same checkout failed, which only an explicit build tries
   * again. What runs stays as it was. */
  result: "built" | "current" | "failed";
  /** The commit the build is (or would be) of. */
  commit?: string;
  /** `failed`: the build's own reason (`build-script-failed`, …). */
  reason?: string;
}>;

/** A build `refreshBuilt` has begun, for a surface that shows progress. */
export type BuiltProgress = Readonly<{
  organization: string;
  module: string;
  app: string;
  step: "building";
  commit: string;
}>;

export type ModuleLogs = Readonly<{
  kind: "module-logs";
  organization: string;
  module: string;
  app: string;
  unit: string;
  lines: readonly string[];
}>;

export type ModuleResult = ModuleAnswer | ModuleLogs | ModuleBlocked;

/** `lazurio module staging-data <action>`. */
export type StagingDataAction = "prepare" | "status" | "reset";
export const stagingDataActions: readonly StagingDataAction[] = [
  "prepare",
  "status",
  "reset",
];
/** Its answer: the module's STAGING data, or why the step was refused. */
export type StagingDataAnswer =
  | ModuleBlocked
  | (Readonly<{
      operation: "staging-data";
      organization: string;
      module: string;
    }> &
      (StagingDataStatus | StagingDataRefusal));

/** The result of an operation that completed as asked. */
export const moduleSucceeded = (result: ModuleResult) =>
  result.kind !== "blocked";

export type ModuleOptions = Readonly<{
  /** A declared app other than the module's default (`--app`). */
  app?: string | undefined;
  /** `logs`: how many of the newest lines. */
  lines?: number | undefined;
  /** `start` of a built app: its development script instead of its build
   * or its own server (decision F58), explicitly; it runs so until it is
   * stopped. */
  dev?: boolean | undefined;
}>;

/** An app the service manager runs, by the names the module routes take:
 * the Launchpad's running Modules (`runningModules`). */
export type RunningApp = Readonly<{ org: string; module: string; app: string }>;

export const moduleLogLinesDefault = 100;

/** How long `ensure` waits for a started app to report healthy before it
 * answers "starting": the resident's `openHealthyWaitMs`
 * (`R:lazurio/runtime/runtime-lib.mjs:44`). The gateway sets no response
 * timeout of its own (`M:workloads/workspace-vm/ingress.ts:124-159`). */
export const ensureWaitMsDefault = 20_000;
/** How often `ensure` reads the status while it waits (the resident's
 * `openHealthyPollMs`, `R:lazurio/runtime/runtime-lib.mjs:45`). */
export const ensurePollMsDefault = 250;

/** How long the Launchpad's module routes wait for a start or a preparation
 * before they answer that it is still running: below the routes' 660-second
 * idle timeout, so the answer always arrives (decision F34). The bound covers
 * everything after the module is named: the module's resolution (the catalog
 * and the runner), the toolchain check, the queue behind other operations of
 * the Organization, the coordination lock, the preflight, the preparation's
 * own 600-second run and the status read of a pending answer. */
export const moduleAnswerWithinMsDefault = 630_000;

/** The end of the answer deadline kept for the status read of a pending
 * answer: half the deadline, at most this (decision F34 point 2). */
const pendingObservationMs = 5_000;

/** A caller that must answer within a deadline (the Launchpad's routes). The
 * operation goes on after a `start-pending` or `prepare-pending` answer. */
export type AnswerOptions = Readonly<{ answerWithinMs?: number | undefined }>;

export type EnsureOptions = Readonly<{
  /** Whether this request may start a stopped app: a top-level navigation
   * (an Open) may; a background fetch or a WebSocket reconnect only reports.
   * A lifecycle hint, never an access decision. */
  mayStart: boolean;
  waitMs?: number | undefined;
  pollMs?: number | undefined;
}>;

type Target = Readonly<{
  /** The name shown: the Organization slug, or `personalspace`. */
  organization: string;
  /** The declared company the lifecycle selects by: the Organization slug,
   * or what the Personalspace module declares. Never shown by this core. */
  company: string;
  module: string;
  app: string;
  isDefaultApp: boolean;
  /** The Organization root, or the Personalspace's owner directory. */
  organizationDirectory: string;
  /** The module's checkout: the names of refused files are relative to it. */
  moduleDirectory: string;
  personalspace: boolean;
  /** The default app's preparation cannot run (decision F25): its running
   * app is still read, logged and stopped, and `ensure` refuses only where
   * it would start. */
  preparationFault?: Readonly<{
    reason: string;
    file?: string;
    secrets?: readonly RuntimeSecretFinding[];
  }>;
}>;

type Lifecycle = ReturnType<typeof createApplicationLifecycle>;

// The recorded place of this Folder, for the link: a workstation (no
// Machine binding), a hosted Machine with or without its recorded entry, or
// unknown when the state cannot be read (then no link at all, never a guess).
async function folderPlace(folder: string) {
  try {
    const state = join(folder, ".lazurio");
    const { preferences } = await withFolderReadLock(state, () =>
      readFolderState(state),
    );
    const machine = preferences.machine;
    if (machine === null) return { kind: "local" as const };
    return {
      kind: "hosted" as const,
      template: machine.entry?.moduleOriginTemplate ?? null,
    };
  } catch {
    return { kind: "unknown" as const };
  }
}

// The browser origin of a module's app on this Folder's Machine: the one
// source of both `runtime.url` and the origin a started app is told (decision
// F26). Hosted: the recorded entry's module origin, which the gateway serves
// for the module's default app only (B4, B5); nothing is composed from a
// convention. `local` on a workstation; otherwise why there is none.
async function applicationOrigin(
  folder: string,
  module: string,
  isDefaultApp: boolean,
): Promise<
  Readonly<
    | { kind: "local" }
    | { kind: "origin"; origin: string }
    | { kind: "none"; reason: string }
  >
> {
  const place = await folderPlace(folder);
  if (place.kind === "local") return { kind: "local" };
  if (place.kind === "unknown")
    return { kind: "none", reason: "folder-state-unreadable" };
  if (place.template === null)
    return { kind: "none", reason: "hosted-entry-missing" };
  if (!isDefaultApp) return { kind: "none", reason: "hosted-app-not-default" };
  try {
    return { kind: "origin", origin: moduleOrigin(place.template, module) };
  } catch (error) {
    return {
      kind: "none",
      reason: error instanceof ModuleOriginError ? error.code : "module-origin",
    };
  }
}

/** A started app is told its origin; a Folder whose state cannot be read is
 * not taken for a workstation (#83), so nothing starts. */
async function launchOrigin(folder: string, module: string) {
  const origin = await applicationOrigin(folder, module, true);
  if (origin.kind === "none" && origin.reason === "folder-state-unreadable")
    throw new Error("Folder state unreadable");
  return origin.kind === "origin" ? origin.origin : null;
}

// The value of `work` if it settles within `ms`, otherwise undefined; `work`
// goes on either way.
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
    }),
  ]).finally(() => clearTimeout(timer));
}

/** The module operations of one Folder. `owner` is who holds a lifecycle:
 * the Launchpad keeps one per Organization for its whole life (a session
 * app is its child); the CLI builds one per call and closes it, and so can
 * operate only apps the service manager owns. */
export function createModuleOperations(input: {
  folder: string;
  owner: "launchpad" | "cli";
  host: ModuleHost;
  /** Test seam: the catalog core; the product reads the Folder. */
  readCatalog?: (folder: string) => Promise<Catalog>;
  /** Whose Personalspace this Environment holds (#186): the content core's
   * decision through this Environment's gh. Without one, no Personalspace
   * module runs (`personalspace-unverified`). */
  personalspace?: PersonalspaceHolderRead;
  /** Where each app's last stop reason is kept (`stopRecordDirectory`);
   * null keeps none. A test seam; by default the account's state. */
  stopRecords?: string | null;
  /** One structured line per automatic or explicit stop, with its reason
   * (LazurioPlatform#1035). By default the Launchpad's journal (its
   * stdout); the CLI keeps only the record, so its `--json` stays clean. */
  journal?: (line: Readonly<Record<string, unknown>>) => void;
}) {
  const { folder, owner, host } = input;
  const stopRecords =
    input.stopRecords === undefined
      ? stopRecordDirectory(host.home)
      : input.stopRecords;
  const journal =
    input.journal ??
    (owner === "launchpad"
      ? (line: Readonly<Record<string, unknown>>) =>
          console.log(JSON.stringify(line))
      : () => undefined);
  const stopKey = (target: Target): StopRecordKey => ({
    folder,
    organization: target.organization,
    module: target.module,
    app: target.app,
  });
  // Every stop says who and why, in the journal and in the app's record.
  async function recordStop(
    target: Target,
    record: StopRecord,
    unit: string | null,
  ) {
    const kept = await writeStopRecord(stopRecords, stopKey(target), record);
    journal({
      scope: "module-stop",
      organization: target.organization,
      module: target.module,
      app: target.app,
      ...(unit === null ? {} : { unit }),
      ...record,
      recorded: kept,
    });
  }
  const holder = input.personalspace ?? unverifiedPersonalspace;
  // The catalog with its Personalspace group decided where the group can be
  // selected (its name, or for `ensure` an id the Personalspace alone may
  // have), and left unread otherwise: an Organization's module never waits
  // for GitHub's answer whose Personalspace this is.
  const readCatalog = (folder: string, personalspace: boolean) =>
    input.readCatalog !== undefined
      ? input.readCatalog(folder)
      : readFolderCatalog(
          folder,
          personalspace ? holder : unverifiedPersonalspace,
        );
  // One reading of the catalog for one pass over many apps (the Launchpad's
  // sweep), instead of one per app: read when the pass first names an app,
  // and once more, with the Personalspace decided, only when it names one of
  // the Personalspace. It ends with the pass and is never kept: the next one reads
  // anew, an app put to sleep is named again right before its stop, and every
  // verb a person or the gateway asks for reads for itself.
  const readCatalogOnce = (): typeof readCatalog => {
    const readings = new Map<boolean, Promise<Catalog>>();
    return (folder, personalspace) => {
      let reading = readings.get(personalspace);
      if (reading === undefined) {
        reading = readCatalog(folder, personalspace);
        readings.set(personalspace, reading);
      }
      return reading;
    };
  };
  const held = new Map<string, Lifecycle>();
  // Starts `ensure` has begun and not yet seen end, per app: a burst of
  // gateway subrequests (a page and its assets, the reloads of the
  // "starting" page) joins the one start instead of queueing more. Memory of
  // this process only, gone when the start ends; not state.
  const ensuring = new Map<string, Promise<ModuleAnswer | ModuleBlocked>>();
  // The apps this Launchpad runs, all from `main` (no worktree source yet,
  // P9), for their sleep (root decision 0195 point 23): when a sweep last saw
  // each in use, null for one started or found since. Memory of this process
  // only: a restarted Launchpad starts every clock again. Keyed by the names
  // the module routes take, `<org>/<module>` and the app.
  const inUse = new Map<string, number | null>();
  const useKey = (target: Target) =>
    `${target.organization}/${target.module}\0${target.app}`;
  let closing = false;

  const blocked = (
    operation: ModuleOperation,
    reason: string,
    extra: Partial<Omit<ModuleBlocked, "kind" | "operation" | "reason">> = {},
  ): ModuleBlocked =>
    Object.freeze({ kind: "blocked" as const, operation, reason, ...extra });

  // The refusal of a throw inside an operation: a preparation refused for a
  // known reason (decision F25) or a refused file of the module's checkout
  // (decision F23), by its reason and module-relative file; anything else
  // `operation-failed`. Never the error's message or an absolute path.
  const moduleFailure = (
    operation: ModuleOperation,
    target: Target,
    error: unknown,
  ): ModuleBlocked => {
    const where = {
      organization: target.organization,
      module: target.module,
      app: target.app,
    };
    // A required slot that is not there (root decision 0176 point 4), by
    // its Organization-relative slot.
    if (error instanceof RequiredSlotRefused)
      return blocked(operation, error.reason, {
        ...where,
        file: error.slot,
        ...(error.detail === undefined ? {} : { detail: error.detail }),
      });
    // A declared runtime secret without a value (decision F46), by its
    // names and reasons only.
    if (error instanceof RuntimeSecretUnavailable)
      return blocked(operation, "runtime-secret-unavailable", {
        ...where,
        secrets: error.secrets,
      });
    const refused =
      preparationRefusal(error, [
        target.moduleDirectory,
        target.organizationDirectory,
      ]) ??
      checkoutRefusal(
        error,
        [target.moduleDirectory, target.organizationDirectory],
        host.home,
      );
    return refused === null
      ? blocked(operation, "operation-failed", where)
      : blocked(operation, refused.reason, { ...where, file: refused.file });
  };

  // `<Org>/<module>` through the catalog's one selection rule, then the app:
  // `--app` when named, otherwise the module's declared default.
  async function resolve(
    operation: ModuleVerb | "staging-data",
    name: string,
    options: ModuleOptions,
    read = readCatalog,
  ): Promise<Target | ModuleBlocked> {
    const parts = name.split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1])
      return blocked(operation, "module-name-invalid");
    const [organizationName, moduleName] = parts as [string, string];
    let catalog: Catalog;
    try {
      catalog = await read(
        folder,
        organizationName.toLowerCase() === personalspaceName,
      );
    } catch {
      return blocked(operation, "folder-unreadable");
    }
    const selection = selectCatalogOrganization(catalog, organizationName);
    if (selection.kind === "missing")
      return blocked(operation, "organization-unknown", {
        organization: organizationName,
      });
    if (selection.kind === "ambiguous")
      return blocked(operation, "organization-ambiguous", {
        organization: organizationName,
        candidates: Object.freeze(
          selection.candidates.map((entry) => entry.directory),
        ),
      });
    return targetOf(
      operation,
      selection.organization,
      selection.organization === catalog.personalspace,
      moduleName,
      options,
    );
  }

  // The gateway names a module only by its exact lazurio.module.v1 id and
  // serves it at one hostname per Machine (launchpad-parity B4, B5): the id
  // must name a module of exactly one Organization of the catalog, the
  // Personalspace group counting as one (B11). Every group that lists the id
  // counts, runnable or not, because the gateway routes the hostname to one
  // of their declared ports; which one is its choice, so none is guessed here
  // (`module-ambiguous`). The Personalspace counts as the gateway sees it,
  // whoever holds it: when its one owner directory has a module of that id
  // (`personalspaceMayOwn`, #186). So the Organizations are resolved without
  // GitHub, and whose the Personalspace is is asked only when it alone may
  // own the id, until the request's `deadline`.
  async function resolveId(
    id: string,
    deadline: number,
  ): Promise<Target | ModuleBlocked> {
    if (!isModuleId(id)) return blocked("ensure", "module-unknown");
    const lists = (group: CatalogOrganization | undefined) =>
      group?.modules.some((entry) => entry.module === id) === true;
    let catalog: Catalog;
    let personal: boolean;
    try {
      catalog = await readCatalog(folder, false);
      personal =
        lists(catalog.personalspace) || (await personalspaceMayOwn(folder, id));
    } catch {
      return blocked("ensure", "folder-unreadable");
    }
    const owners = catalog.organizations.filter(lists);
    if (owners.length + (personal ? 1 : 0) > 1)
      return blocked("ensure", "module-ambiguous", {
        module: id,
        candidates: Object.freeze([
          ...owners.map((entry) => entry.directory),
          ...(personal ? [personalspaceName] : []),
        ]),
      });
    // The module's default app only: ensure takes no `--app`.
    const [only] = owners;
    if (only !== undefined) return targetOf("ensure", only, false, id, {});
    if (!personal) return blocked("ensure", "module-unknown", { module: id });
    let decided: Catalog | undefined;
    try {
      decided = await within(readCatalog(folder, true), deadline - Date.now());
    } catch {
      return blocked("ensure", "folder-unreadable");
    }
    // Not decided within the request: the gateway's starting page asks
    // again, and the decision goes on (`ensureStatus`: 503).
    if (decided === undefined)
      return blocked("ensure", "personalspace-unverified", { module: id });
    const group = decided.personalspace;
    if (group === undefined || !lists(group))
      return blocked("ensure", "module-unknown", { module: id });
    return targetOf("ensure", group, true, id, {});
  }

  async function targetOf(
    operation: ModuleOperation,
    organization: CatalogOrganization,
    personalspace: boolean,
    moduleName: string,
    options: ModuleOptions,
  ): Promise<Target | ModuleBlocked> {
    const shownOrganization =
      organization.organization ?? organization.directory;
    const matches = organization.modules.filter(
      (entry) => entry.module === moduleName,
    );
    const module = matches[0];
    if (module === undefined)
      return organization.modules.length === 0 &&
        organization.reason !== undefined
        ? blocked(operation, organization.reason, {
            organization: shownOrganization,
            module: moduleName,
            ...(organization.file === undefined
              ? {}
              : { file: organization.file }),
          })
        : blocked(operation, "module-unknown", {
            organization: shownOrganization,
            module: moduleName,
          });
    const where = { organization: shownOrganization, module: moduleName };
    if (matches.length > 1)
      return blocked(operation, "declaration-conflict", where);
    // A module whose only fault is its default app still runs a named app:
    // no default, an invalid one, or one whose package.json was refused (the
    // module was read, so it lists its apps).
    const namedApp = options.app !== undefined;
    const defaultAppFault =
      module.reason === "no-app" ||
      module.reason === "default-app-invalid" ||
      (module.file !== undefined && module.apps.length > 0);
    // Refused by its default app's preparation only (decision F25): reading,
    // logging and stopping never depend on the preparation; a start does.
    const preparationFault =
      !module.executable &&
      module.preparationRefused === true &&
      !namedApp &&
      module.reason !== undefined
        ? Object.freeze({
            reason: module.reason,
            ...(module.file === undefined ? {} : { file: module.file }),
            ...(module.secrets === undefined
              ? {}
              : { secrets: module.secrets }),
          })
        : undefined;
    const needsPreparation = operation === "start" || operation === "prepare";
    if (
      !module.executable &&
      !(namedApp && defaultAppFault) &&
      !(preparationFault !== undefined && !needsPreparation)
    )
      return blocked(operation, module.reason ?? "not-executable", {
        ...where,
        ...(module.file === undefined ? {} : { file: module.file }),
        ...(module.secrets === undefined ? {} : { secrets: module.secrets }),
      });
    const app = options.app ?? module.defaultApp;
    if (app === null) return blocked(operation, "no-app", where);
    const declared = module.apps.find((entry) => entry.package === app);
    if (declared === undefined)
      return blocked(operation, "app-unknown", { ...where, app });
    if (declared.kind !== "runtime-declared")
      return declared.reason !== undefined && declared.file !== undefined
        ? blocked(operation, declared.reason, {
            ...where,
            app,
            file: declared.file,
          })
        : blocked(operation, "app-not-runnable", { ...where, app });
    if (organization.organization === null)
      return blocked(operation, "organization-unavailable", where);
    const common = {
      organization: organization.organization,
      module: module.module,
      app,
      isDefaultApp: app === module.defaultApp,
      ...(preparationFault === undefined ? {} : { preparationFault }),
    };
    if (personalspace) {
      // The holder again, by the same decision as the catalog (#186), and
      // the company its module declares: selected by, never shown.
      const unavailable = () =>
        blocked(operation, "personalspace-unavailable", where);
      const decided = await holder(folder).catch(() => null);
      if (decided?.kind === "blocked")
        return blocked(operation, decided.reason, where);
      if (decided?.kind !== "held") return unavailable();
      try {
        const directory = await canonicalCheckoutDirectory(decided.directory);
        const { path, observed } = await observePersonalspaceModule(
          directory,
          module.module,
        );
        if (observed.kind !== "module-observed")
          return blocked(operation, observed.kind, {
            ...where,
            ...("file" in observed ? { file: observed.file } : {}),
          });
        return Object.freeze({
          ...common,
          company: observed.company,
          organizationDirectory: directory,
          moduleDirectory: path,
          personalspace: true,
        });
      } catch {
        return unavailable();
      }
    }
    let organizationDirectory: string;
    try {
      // ONE canonical spelling before any unit name or lock is derived.
      organizationDirectory = await canonicalCheckoutDirectory(
        join(folder, "organizations", organization.directory),
      );
    } catch {
      return blocked(operation, "organization-unavailable", where);
    }
    return Object.freeze({
      ...common,
      company: organization.organization,
      organizationDirectory,
      moduleDirectory: join(organizationDirectory, module.path),
      personalspace: false,
    });
  }

  // A module's own data mounts, as this Folder's Environment reads GitHub:
  // anonymously on a public Environment (decision F55's addendum of
  // 2026-10-17), otherwise through its gh. A Personalspace module's by the
  // same rule (root decision 0261), each cloned one the holder's own private
  // repository, by the holder decided again now (#186, root decision 0091).
  async function provideModuleData(
    dataMounts: DataMountHost,
    organizationDirectory: string,
    moduleDirectory: string,
    personalspace: boolean,
  ) {
    let owner: string | undefined;
    if (personalspace) {
      const decided = await holder(folder).catch(() => null);
      if (decided?.kind !== "held")
        throw new Error("Personalspace holder not decided");
      owner = decided.login;
    }
    return provideDataMounts({
      folder,
      organizationDirectory,
      moduleDirectory,
      host: dataMounts,
      anonymous: async () => {
        const recorded = await readFolderKind(folder);
        const scope = contentScope(recorded.preset, recorded.machine);
        return scope.allowed && scope.github === "anonymous";
      },
      ...(owner === undefined ? {} : { owner }),
    });
  }

  // The Bun each App pins (decision F62), one resolver for this host: its
  // fetches under way are shared by every lifecycle and build here.
  let resolver: ModuleBunResolver | undefined = host.resolveBun;
  const resolveBun: ModuleBunResolver = (pinned) => {
    resolver ??= createModuleBunResolver({
      home: host.home as string,
      userBun:
        host.bunExecutable ?? join(host.home as string, ".local/bin/bun"),
      path: host.path,
      tmpdir: host.tmpdir,
      network: host.network,
    });
    return resolver(pinned);
  };

  // The closed environment every process of a module starts from: the
  // operator's HOME, the started apps' PATH and TMPDIR (decision F26).
  function operatorEnvironment(): Record<string, string> {
    const environment: Record<string, string> = {
      HOME: host.home as string,
      PATH: host.path,
    };
    if (host.tmpdir) environment.TMPDIR = host.tmpdir;
    return environment;
  }

  function lifecycleFor(kind: RunnerKind, target: Target) {
    const { organizationDirectory } = target;
    const runner = host.createRunner(kind, organizationDirectory);
    const environment = operatorEnvironment();
    const cacheRoot = host.builds?.cacheRoot;
    return createApplicationLifecycle(
      localApplicationAdapters({
        organizationDirectory,
        bunExecutable:
          host.bunExecutable ?? join(host.home as string, ".local/bin/bun"),
        resolveBun,
        platformExecutable: host.platformExecutable,
        environment,
        network: host.network,
        runner,
        ...(target.personalspace
          ? {
              resolveApplication: (space: string, selection: unknown) =>
                resolvePersonalspaceApplication(space, selection, holder),
              personalspace: true,
            }
          : { organizationRoot: organizationDirectory }),
        externalOrigin: (module) => launchOrigin(folder, module),
        secretSource: host.runtimeSecrets?.(folder),
        ...(cacheRoot === undefined
          ? {}
          : { staticServer: () => staticServerFiles(cacheRoot) }),
        ...(host.dataMounts === undefined
          ? {}
          : {
              provideData: (moduleDirectory: string) =>
                provideModuleData(
                  host.dataMounts as DataMountHost,
                  organizationDirectory,
                  moduleDirectory,
                  target.personalspace,
                ),
            }),
        ...(host.dataMounts?.staging === undefined
          ? {}
          : {
              stagingData: (moduleDirectory: string) =>
                stagingDataRepository({
                  folder,
                  organizationDirectory,
                  moduleDirectory,
                  staging: host.dataMounts?.staging as StagingDataHost,
                  personalspace: target.personalspace,
                }),
            }),
        ...(kind === "systemd-user"
          ? {
              coordination: createApplicationCoordination({
                lockFile: applicationCoordinationLockFile(
                  host.runtimeDirectory as string,
                  organizationDirectory,
                ),
              }),
            }
          : {}),
      }),
    );
  }

  // The lifecycle of the target's Organization: held by the Launchpad, one
  // per call for the CLI.
  async function operate<T>(
    operation: ModuleOperation,
    kind: RunnerKind,
    target: Target,
    action: (lifecycle: Lifecycle) => Promise<T>,
  ): Promise<T | ModuleBlocked> {
    // A throw inside the lifecycle changed nothing it could not confirm. A
    // preparation refused for a known reason (decision F25) and a file of the
    // module's checkout that the checkout rule refused (decision F23) are
    // named by their reason and file; any other throw is `operation-failed`.
    const failed = (error: unknown) => moduleFailure(operation, target, error);
    // A start that leaves the app running retires its last stop reason.
    if (operation === "start") {
      const run = action;
      action = async (lifecycle) => {
        const result = await run(lifecycle);
        const answer = result as Partial<ModuleAnswer> | null;
        if (
          answer?.kind === "module" &&
          answer.state !== undefined &&
          answer.state !== "stopped" &&
          answer.state !== "ended"
        )
          await clearStopRecord(stopRecords, stopKey(target));
        return result;
      };
    }
    if (owner === "launchpad") {
      try {
        let lifecycle = held.get(target.organizationDirectory);
        if (lifecycle === undefined) {
          // A shutdown that already drained the held lifecycles never gets
          // a new one behind its back.
          if (closing) return blocked(operation, "closing");
          lifecycle = lifecycleFor(kind, target);
          held.set(target.organizationDirectory, lifecycle);
        }
        return await action(lifecycle);
      } catch (error) {
        return failed(error);
      }
    }
    let lifecycle: Lifecycle;
    try {
      lifecycle = lifecycleFor(kind, target);
    } catch (error) {
      return failed(error);
    }
    try {
      return await action(lifecycle);
    } catch (error) {
      return failed(error);
    } finally {
      await lifecycle.close();
    }
  }

  // Built apps (decision F58, root decision 0195 points 19 and 24): an app
  // that declares `build_output` starts from `main` as its build of the
  // checkout's commit, kept outside the checkout and served by the
  // Platform's static server; one that declares `start_script` runs that
  // server of its own in production mode, handed its client's build when it
  // has one. Nothing is built where this host keeps no builds: such an app
  // runs its development script, as before. The build script runs with the
  // Bun the App pins (each job's `runtime`, decision F62); the static
  // server's check of an output, like the static server itself, is the
  // Platform's own process on the user's Bun.
  const builder =
    host.builds === undefined || host.home === undefined
      ? undefined
      : createBuilds({
          lockFile: host.builds.lockFile,
          runner: () => host.runnerKind(),
          runtimeDirectory: host.runtimeDirectory,
          servable: async (root, path, fallback) =>
            staticServerServes({
              executable:
                host.bunExecutable ??
                join(host.home as string, ".local/bin/bun"),
              files: await staticServerFiles(
                (host.builds as NonNullable<ModuleHost["builds"]>).cacheRoot,
              ),
              root,
              path,
              fallback,
            }),
          runBuild: host.builds.runBuild,
        });

  /** The target's app when it is a built app this host builds. */
  async function builtPlan(target: Target): Promise<Plan | null> {
    return readBuiltPlan(target).catch(() => null);
  }
  // The same, but a declaration that cannot be read now throws, where null
  // means "not a built app" (the sweep's move tells them apart).
  async function readBuiltPlan(target: Target): Promise<Plan | null> {
    if (builder === undefined) return null;
    const plan = await readModuleApplication(
      target.moduleDirectory,
      target.app,
    );
    return plan.kind === "declared-runtime-plan" &&
      (plan.runtime.static !== null || plan.runtime.server !== null)
      ? plan
      : null;
  }

  const storeOf = (target: Target, plan: Plan) =>
    openBuildStore(
      appBuildDirectory(
        (host.builds as NonNullable<ModuleHost["builds"]>).cacheRoot,
        {
          organization: target.organization,
          module: target.module,
          runtimeId: plan.runtime.id,
          app: target.app,
          applicationDirectory: dirname(
            join(target.moduleDirectory, target.app),
          ),
        },
      ),
    );

  // The other checkouts a build reads, by their path relative to the
  // module's space: the module's own data mounts and, in an Organization,
  // the slots its app requires (a Personalspace has none to check). Null
  // when the manifest cannot be read. None for an app with its own server,
  // which reads its data at run time: its key is the module's commit, so a
  // data-only pull neither builds nor restarts it (decision F58, addendum of
  // 2026-10-21). A Personalspace module's data key its build as an
  // Organization's do (root decision 0261).
  async function buildInputs(
    target: Target,
    plan: Plan,
  ): Promise<BuildInput[] | null> {
    if (plan.runtime.server !== null) return [];
    const read = (host.builds as NonNullable<ModuleHost["builds"]>)
      .readCheckout;
    const paths = new Set<string>();
    try {
      for (const mount of await moduleDataMounts(
        target.organizationDirectory,
        target.moduleDirectory,
        target.personalspace,
      ))
        if (mount !== null) paths.add(mount.path);
    } catch {
      return null;
    }
    const slots = plan.runtime.optional.required_module_slots;
    if (!target.personalspace && Array.isArray(slots))
      for (const slot of slots) paths.add(slot);
    const inputs: BuildInput[] = [];
    for (const path of [...paths].sort()) {
      const head = await read(join(target.organizationDirectory, path), {
        status: false,
      });
      inputs.push(Object.freeze({ path, commit: head?.commit ?? null }));
    }
    return inputs;
  }

  // What one build of the target's app reads, now.
  async function buildContext(target: Target) {
    const plan = await builtPlan(target);
    if (plan === null) return Object.freeze({ refused: "not-static" });
    // A static app's output, or the client of an app with its own server.
    const built = plan.runtime.static ?? plan.runtime.server?.build ?? null;
    const head = await (
      host.builds as NonNullable<ModuleHost["builds"]>
    ).readCheckout(target.moduleDirectory);
    if (head === null) return Object.freeze({ refused: "checkout-unreadable" });
    const inputs = await buildInputs(target, plan);
    if (inputs === null)
      return Object.freeze({ refused: "organization-manifest-unreadable" });
    const cwd = dirname(join(target.moduleDirectory, target.app));
    const entrypoint = plan.listeners.find(
      (listener) => listener.role === "entrypoint",
    );
    return Object.freeze({
      head,
      inputs: Object.freeze(inputs),
      key: buildKeyOf(head.commit, inputs),
      cwd,
      script: built?.build_script ?? null,
      output: built?.output ?? null,
      fallback: plan.runtime.static?.fallback ?? null,
      health: entrypoint?.health.kind === "http" ? entrypoint.health.path : "/",
      env: buildEnvironment({
        base: operatorEnvironment(),
        plan,
        cwd,
        organizationRoot: target.personalspace
          ? undefined
          : target.organizationDirectory,
      }),
    });
  }

  function jobOf(prepared: Prepared, plan: Plan, explicit = false): BuildJob {
    const { target, runner: kind, selection } = prepared;
    return Object.freeze({
      directory: storeOf(target, plan).directory,
      names: Object.freeze({
        organization: target.organization,
        module: target.module,
        app: target.app,
      }),
      read: () => buildContext(target),
      // The app's start-time step, as its start would run it: it resolves
      // the Bun the app pins first (decision F62), so a version that cannot
      // be had is the build's reason.
      prepare: async () => {
        const prepared = await operate("start", kind, target, (lifecycle) =>
          lifecycle.prepareBuild(selection),
        );
        if (prepared.kind === "build-prepared") return null;
        return "reason" in prepared && typeof prepared.reason === "string"
          ? prepared.reason
          : prepared.kind;
      },
      // The Bun its build script runs with: the one its package pins, as
      // its start-time step just resolved it (decision F62).
      runtime: async () => {
        const owner = dirname(join(target.moduleDirectory, target.app));
        return resolveBun({
          packageManager: await readPinnedBun(owner),
          owner,
        });
      },
      explicit,
    });
  }

  // `~/…` for a path in the account's home: answers never carry the
  // account's absolute paths.
  const shownPath = (path: string) =>
    host.home !== undefined && path.startsWith(`${host.home}/`)
      ? `~${path.slice(host.home.length)}`
      : path;

  // The app's builds as an answer shows them.
  async function buildInfo(
    target: Target,
    plan: Plan,
    running: boolean,
  ): Promise<ModuleBuild> {
    const store = storeOf(target, plan);
    const [state, served, queued] = await Promise.all([
      store.state(),
      store.served(),
      store.queued(),
    ]);
    const failure = state?.failure ?? null;
    return Object.freeze({
      mode: running ? (served?.mode ?? "dev") : null,
      served:
        running &&
        served?.mode === "built" &&
        served.key !== null &&
        served.commit !== null
          ? Object.freeze({ key: served.key, commit: served.commit })
          : null,
      current:
        state?.current == null
          ? null
          : Object.freeze({
              key: state.current.key,
              commit: state.current.commit,
              at: state.current.at,
              dirty: state.current.dirty,
            }),
      building:
        state?.building != null && buildUnderWay(state)
          ? Object.freeze({
              commit: state.building.commit,
              at: state.building.at,
              queued: false,
            })
          : queued !== null && processAlive(queued.pid)
            ? Object.freeze({ commit: null, at: queued.at, queued: true })
            : null,
      failure:
        failure === null
          ? null
          : Object.freeze({
              commit: failure.commit,
              at: failure.at,
              reason: failure.reason,
              log: shownPath(store.logFile(failure.key)),
            }),
    });
  }

  // A build that did not give an output to serve, as a refusal with the
  // app's builds: the build's own reason (`build-script-failed`, …, or the
  // reason of its start-time step).
  async function buildRefusal(
    operation: ModuleOperation,
    target: Target,
    plan: Plan,
    outcome: Exclude<BuildOutcome, { kind: "built" }>,
  ): Promise<ModuleBlocked> {
    const reason =
      outcome.kind === "failed"
        ? outcome.reason
        : outcome.kind === "busy"
          ? "build-busy"
          : "closing";
    return blocked(operation, reason, {
      organization: target.organization,
      module: target.module,
      app: target.app,
      // The Bun the app pins could not be had (decision F62): named by the
      // app's own package.json, which pins it, as at a start.
      ...(isRuntimeReason(reason) ? { file: target.app } : {}),
      build: await buildInfo(target, plan, false),
    });
  }

  // What a built start or a swap serves (decision F58): the newest build,
  // and the build served before it, whose assets the pages opened before
  // still ask for.
  async function servedRecord(
    store: ReturnType<typeof storeOf>,
    record: BuildRecord,
  ) {
    const [state, served] = await Promise.all([store.state(), store.served()]);
    const earlier =
      served?.mode === "built" &&
      served.key !== null &&
      served.key !== record.key
        ? served.key
        : state?.previous?.key !== record.key
          ? (state?.previous?.key ?? null)
          : null;
    const previous =
      earlier !== null && (await store.output(earlier)) !== null
        ? earlier
        : null;
    return Object.freeze({
      mode: "built" as const,
      key: record.key,
      commit: record.commit,
      previous,
    });
  }

  // What a built start is given (decision F58): the record its static
  // server reads, and an app with its own server and a client the installed
  // output of the build it starts with.
  const serveOf = (
    store: ReturnType<typeof storeOf>,
    plan: Plan,
    output: string,
  ) =>
    plan.runtime.server?.build != null
      ? { served: store.servedFile, output }
      : { served: store.servedFile };

  // Swap a running built app onto a newer build (decision F58): the record
  // of what it serves is replaced, and its static server serves the new
  // build from its next request, with no restart and no refused connection.
  // A restart only where the process itself must change: an app that runs
  // its development script from before builds existed (moved onto its
  // build), a static server whose serving declaration changed (its
  // address, health path or fallback), or one whose record has no
  // `previous` (written by a release whose server does not read it). An
  // app's own server runs the commit it was started from, so it is
  // restarted onto every other key (the addendum of 2026-10-21: a gap of a
  // few seconds, no second process). Never an app started explicitly as its
  // development version.
  async function swap(
    prepared: Prepared,
    plan: Plan,
    built: Extract<BuildOutcome, { kind: "built" }>,
  ) {
    const { target, runner: kind, selection } = prepared;
    const store = storeOf(target, plan);
    await operate("start", kind, target, async (lifecycle) => {
      const status = await lifecycle.status(selection);
      if (status.kind !== "status" || status.state !== "running") return;
      const served = await store.served();
      if (served?.mode === "dev") return;
      if (served?.mode === "built" && !("declarationChanged" in status)) {
        if (plan.runtime.server !== null) {
          if (served.key === built.record.key) return;
        } else if (served.previous !== undefined) {
          if (served.key !== built.record.key)
            await store.writeServed(await servedRecord(store, built.record));
          return;
        }
      }
      const record = await servedRecord(store, built.record);
      if ((await lifecycle.stop(selection)).kind !== "group-stopped") return;
      await store.writeServed(record);
      await lifecycle.start(selection, serveOf(store, plan, built.output));
    });
  }

  // Build the checkout in the background and swap the running app onto it
  // when it is built: after a start that served an older build, or found
  // the app running otherwise. Only an owner that outlives the answer (the
  // Launchpad) builds in the background. `explicit`: a person's start, which
  // builds again also a commit whose build failed.
  async function refreshNow(prepared: Prepared, plan: Plan, explicit = false) {
    if (builder === undefined) return;
    const outcome = await builder.enqueue(
      jobOf(prepared, plan, explicit),
      "background",
    );
    if (outcome.kind === "built") await swap(prepared, plan, outcome);
  }
  function refresh(prepared: Prepared, plan: Plan, explicit: boolean) {
    if (owner !== "launchpad") return;
    void refreshNow(prepared, plan, explicit).catch(() => undefined);
  }

  // The apps the Launchpad keeps built after a pull (decision F58 point
  // 7): every app with a build state (someone opened it), and, until one
  // sweep has read them all, also every built app that runs without one (a
  // development run from before builds existed, moved onto its build), with
  // the Git directories their builds read: the module's and those of the
  // data mounts and required slots its build key includes.
  const watched = new Map<
    string,
    Readonly<{ prepared: Prepared; plan: Plan }>
  >();
  // Done only by a sweep that read the catalog and then named, read and
  // inspected every app it lists: anything that fails now (the catalog, an
  // app's resolution, its declaration, its status) is tried again at the
  // next sweep.
  let migrating = true;
  async function gitDirectoriesOf(target: Target, plan: Plan) {
    const read = (host.builds as NonNullable<ModuleHost["builds"]>)
      .readCheckout;
    const directories = new Set<string>();
    const own = await read(target.moduleDirectory, { status: false });
    if (own !== null) directories.add(own.gitDirectory);
    for (const input of (await buildInputs(target, plan)) ?? []) {
      const head = await read(join(target.organizationDirectory, input.path), {
        status: false,
      });
      if (head !== null) directories.add(head.gitDirectory);
    }
    return [...directories].sort();
  }
  async function watchedApps(): Promise<readonly WatchedApp[]> {
    if (host.builds === undefined) return [];
    const names = new Map<string, string | undefined>();
    for (const { state } of await listBuildStates(host.builds.cacheRoot))
      names.set(
        `${state.organization}/${state.module}\0${state.app}`,
        state.app,
      );
    const read = readCatalogOnce();
    let migrated = migrating;
    if (migrating) {
      try {
        const catalog = await read(folder, false);
        for (const organization of catalog.organizations)
          for (const module of organization.modules)
            for (const app of module.apps)
              if (
                organization.organization !== null &&
                app.kind === "runtime-declared"
              )
                names.set(
                  `${organization.organization}/${module.module}\0${app.package}`,
                  undefined,
                );
      } catch {
        migrated = false;
      }
    }
    const apps: WatchedApp[] = [];
    // Never cleared: an app a start adds while this sweep reads (#559) keeps
    // its entry; an entry this sweep reads is replaced, and one of an app no
    // longer watched is never looked up.
    for (const [key, recorded] of names) {
      const [name, app] = key.split("\0") as [string, string];
      // An app of the move that cannot be named or read now keeps the move
      // pending, so that the next sweep tries it again.
      const prepared = await prepare("build", name, { app }, read);
      if ("kind" in prepared) {
        if (recorded === undefined) migrated = false;
        continue;
      }
      let plan: Plan | null;
      try {
        plan = await readBuiltPlan(prepared.target);
      } catch {
        if (recorded === undefined) migrated = false;
        continue;
      }
      if (plan === null) continue;
      const store = storeOf(prepared.target, plan);
      // Without a build state: only an app that runs now.
      if (recorded === undefined && (await store.state()) === null) {
        const running = await operate(
          "status",
          prepared.runner,
          prepared.target,
          (lifecycle) => lifecycle.status(prepared.selection),
        );
        if (running.kind !== "status" && running.kind !== "not-managed")
          migrated = false;
        if (running.kind !== "status" || running.state !== "running") continue;
      }
      watched.set(store.directory, { prepared, plan });
      apps.push({
        id: store.directory,
        gitDirectories: await gitDirectoriesOf(prepared.target, plan),
      });
    }
    if (migrated) migrating = false;
    return apps;
  }
  let keeper: BuildWatcher | undefined;
  // An app that runs built is watched at once, not from the next sweep
  // (#559): the Launchpad's watch of the Git directories its build reads.
  async function keepWatching(prepared: Prepared, plan: Plan) {
    if (keeper === undefined) return;
    const directory = storeOf(prepared.target, plan).directory;
    watched.set(directory, { prepared, plan });
    keeper.add({
      id: directory,
      gitDirectories: await gitDirectoriesOf(prepared.target, plan),
    });
  }

  // An app nobody uses falls asleep (root decision 0195 point 23), at each of
  // the Launchpad's sweeps: an app with an open connection on one of its
  // listeners is in use; one that no sweep has seen in use for a tab's idle
  // time (decision F57) is stopped as a plain Stop would, no more. Its next
  // Open, or the gateway's `ensure`, starts it again as its newest build. A
  // sibling some app of its Organization declares (root decision 0176) never
  // sleeps: its caller reaches it at its loopback address, which wakes
  // nothing. `running` names what the service manager runs, so that an app
  // started before a restart of the Launchpad or by the CLI sleeps too, and
  // one it no longer runs is forgotten.
  async function sleepUnused(
    at: number,
    connected: (port: number) => Promise<boolean | null>,
    running: (() => Promise<readonly RunningApp[] | null>) | undefined,
    readSiblings: (
      organizationDirectory: string,
    ) => Promise<ReadonlySet<string>>,
  ) {
    const listed = await running?.().catch(() => null);
    if (listed != null) {
      const keys = new Set(
        listed.map((app) => `${app.org}/${app.module}\0${app.app}`),
      );
      for (const key of inUse.keys()) if (!keys.has(key)) inUse.delete(key);
      for (const key of keys) if (!inUse.has(key)) inUse.set(key, null);
    }
    // Each Organization's declared siblings, read once per sweep and only
    // for an app due to sleep; unreadable keeps its apps awake.
    const siblings = new Map<string, Promise<ReadonlySet<string> | null>>();
    const read = readCatalogOnce();
    for (const [key, seen] of [...inUse]) {
      const [name, app] = key.split("\0") as [string, string];
      const looked = await prepare("stop", name, { app }, read);
      if ("kind" in looked) continue;
      const checked = looked.target.moduleDirectory;
      const plan = await readModuleApplication(checked, app)
        .then((found) =>
          found.kind === "declared-runtime-plan" ? found : null,
        )
        .catch(() => null);
      if (plan === null) continue;
      // Unknown counts as in use.
      const open = await Promise.all(
        plan.listeners.map((listener) => connected(listener.port)),
      );
      // Stopped or started again meanwhile: left as that made it.
      if (inUse.get(key) !== seen) continue;
      if (seen === null || open.some((state) => state !== false)) {
        inUse.set(key, at);
        continue;
      }
      if (at - seen < sleepTimes.idleMs) continue;
      // Due to sleep: named again by the catalog as it is now. One that is
      // no longer the module whose connections were read is left running.
      const prepared = await prepare("stop", name, { app });
      if ("kind" in prepared) continue;
      const { target, runner: kind, selection } = prepared;
      if (target.moduleDirectory !== checked) continue;
      if (!target.personalspace && target.isDefaultApp) {
        const directory = target.organizationDirectory;
        if (!siblings.has(directory))
          siblings.set(
            directory,
            readSiblings(directory).catch(() => null),
          );
        const declared = await siblings.get(directory);
        if (declared == null || declared.has(target.module)) continue;
      }
      await operate("stop", kind, target, async (lifecycle) => {
        const status = await lifecycle.status(selection);
        // Decided after the last read: a start or a stop since the sweep
        // read the app leaves it as that made it.
        if (inUse.get(key) !== seen) return;
        inUse.delete(key);
        if (status.kind !== "status" || status.state !== "running") return;
        const unit = status.service?.unit ?? null;
        const stopped = await lifecycle.stop(selection);
        if (stopped.kind === "group-stopped")
          await recordStop(
            target,
            {
              reason: "asleep",
              by: "launchpad-sweep",
              at: new Date(at).toISOString(),
              unusedSince: new Date(seen).toISOString(),
              idleMinutes: Math.round(sleepTimes.idleMs / 60_000),
            },
            unit,
          );
        else
          journal({
            scope: "module-stop",
            organization: target.organization,
            module: target.module,
            app: target.app,
            reason: "asleep",
            by: "launchpad-sweep",
            result: stopped.kind,
          });
      });
    }
  }

  // A built start: the newest build there is now, built first when there
  // is none (the person waits for it; a long one is answered
  // `build-pending`), and a build of the checkout in the background when it
  // moved past that one. A person's start (`explicit`: the Launchpad's Start
  // and Open, `lazurio module start`) builds again a commit whose build
  // failed; the gateway's `ensure`, which a starting page asks again and
  // again, never does.
  async function startBuilt(
    prepared: Prepared,
    plan: Plan,
    explicit: boolean,
  ): Promise<ModuleAnswer | ModuleBlocked> {
    const { target, runner: kind, selection } = prepared;
    const store = storeOf(target, plan);
    const state = await store.state();
    let record = state?.current ?? null;
    let output = record === null ? null : await store.output(record.key);
    if (record === null || output === null) {
      const outcome = await (builder as NonNullable<typeof builder>).enqueue(
        jobOf(prepared, plan, explicit),
        "foreground",
      );
      if (outcome.kind !== "built")
        return buildRefusal("start", target, plan, outcome);
      record = outcome.record;
      output = outcome.output;
    }
    const newest = record;
    const serve = serveOf(store, plan, output);
    return operate("start", kind, target, async (lifecycle) => {
      // The record its static server reads at its start, written only when
      // nothing runs: a running app is answered as it runs (a swap moves a
      // running one). An app's own server starts here with the newest build
      // too; a newer commit builds in the background and restarts it.
      const status = await lifecycle.status(selection);
      if (
        status.kind === "not-managed" ||
        (status.kind === "status" && status.state === "ended")
      )
        await store.writeServed(await servedRecord(store, newest));
      const started = await lifecycle.start(selection, serve);
      if (started.kind !== "started" && started.kind !== "already-managed")
        return blocked("start", started.kind, {
          organization: target.organization,
          module: target.module,
          app: target.app,
          // The file a failed start-time step concerns (decision F25).
          ...("file" in started && typeof started.file === "string"
            ? { file: started.file }
            : {}),
        });
      // Watched from now on, not from the next sweep (#559).
      await keepWatching(prepared, plan);
      const answer = await observe(
        "start",
        started.kind,
        kind,
        target,
        selection,
        lifecycle,
      );
      refresh(prepared, plan, explicit);
      return answer;
    });
  }

  // Resolution and the owner's rules shared by every verb.
  // Which apps of the target's module the service manager runs now; not
  // known for apps of a Launchpad session, which only it sees.
  async function runningAppsOf(target: Target): Promise<StagingRunning> {
    const kind = await host.runnerKind();
    let apps: string[];
    try {
      const catalog = await readCatalog(folder, false);
      const organization = catalog.organizations.find(
        (entry) => entry.organization === target.organization,
      );
      apps =
        organization?.modules
          .find((entry) => entry.module === target.module)
          ?.apps.map((app) => app.package) ?? [];
    } catch {
      return Object.freeze({ kind: "unknown" as const, apps: [] });
    }
    if (kind === "session")
      return Object.freeze({ kind: "unknown" as const, apps });
    try {
      const runner = host.createRunner(kind, target.organizationDirectory);
      const listed = await runner.list();
      if (listed.kind !== "listed")
        return Object.freeze({ kind: "unknown" as const, apps });
      const running = new Set(
        listed.applications
          .filter((application) => application.state === "running")
          .map((application) => application.id),
      );
      const held = apps.filter((app) =>
        running.has(
          runner.identify({
            company: target.company,
            module: target.module,
            package: app,
          }),
        ),
      );
      return Object.freeze(
        held.length === 0
          ? { kind: "stopped" as const }
          : { kind: "running" as const, apps: held },
      );
    } catch {
      return Object.freeze({ kind: "unknown" as const, apps });
    }
  }

  async function prepare(
    operation: ModuleVerb,
    name: string,
    options: ModuleOptions,
    /** The catalog the name is looked up in: read anew by default. */
    read = readCatalog,
  ): Promise<Prepared | ModuleBlocked> {
    if (closing) return blocked(operation, "closing");
    if (host.home === undefined) return blocked(operation, "home-unknown");
    const target = await resolve(operation, name, options, read);
    if ("kind" in target) return target;
    return owned(operation, target);
  }

  // The owner's rules of a resolved target.
  async function owned(
    operation: ModuleOperation,
    target: Target,
  ): Promise<Prepared | ModuleBlocked> {
    const kind = await host.runnerKind();
    const where = {
      organization: target.organization,
      module: target.module,
      app: target.app,
    };
    // Session apps are children of the Launchpad that started them: nothing
    // else can see them, and their output is not kept (macOS line, P14).
    if (kind === "session" && operation === "logs")
      return blocked(operation, "logs-unavailable", where);
    // A build needs no runner: the CLI builds also beside a session's apps
    // (the Launchpad swaps them at its next sweep, decision F58).
    if (kind === "session" && owner === "cli" && operation !== "build")
      return blocked(operation, "launchpad-required", where);
    return Object.freeze({
      target,
      runner: kind,
      selection: Object.freeze({
        company: target.company,
        module: target.module,
        package: target.app,
      }),
    });
  }

  async function link(
    lifecycle: Lifecycle,
    target: Target,
    selection: Selection,
  ): Promise<Pick<ModuleAnswer, "runtime" | "runtimeReason">> {
    const observed = await lifecycle.entrypoint(selection);
    if (observed.kind !== "local-entrypoint")
      return { runtime: null, runtimeReason: observed.kind };
    // Hosted: never the loopback address.
    const origin = await applicationOrigin(
      folder,
      target.module,
      target.isDefaultApp,
    );
    if (origin.kind === "local") return { runtime: { url: observed.url } };
    if (origin.kind === "none")
      return { runtime: null, runtimeReason: origin.reason };
    return { runtime: { url: `${origin.origin}/` } };
  }

  // The owner's view of one app now, as an answer.
  async function observe(
    operation: ModuleAnswer["operation"],
    outcome: string | null,
    kind: RunnerKind,
    target: Target,
    selection: Selection,
    lifecycle: Lifecycle,
    // The operation a refusal of the status read names; `ensure` answers
    // with its own operation but its status read is refused as `status`.
    refusedAs: ModuleOperation = operation,
  ): Promise<ModuleAnswer | ModuleBlocked> {
    const where = {
      organization: target.organization,
      module: target.module,
      app: target.app,
    };
    const status = await lifecycle.status(selection);
    // A built app's builds (decision F58); a start still building when the
    // answer was due is `build-pending`. A run that ended keeps what it was
    // started as: a built one is offered its development version.
    const plan = await builtPlan(target);
    const build =
      plan === null
        ? undefined
        : await buildInfo(target, plan, status.kind === "status");
    const pending =
      outcome === "start-pending" && build?.building != null
        ? "build-pending"
        : outcome;
    const sync = await syncOf(target);
    const base = {
      kind: "module" as const,
      operation,
      ...where,
      runner: kind,
      survivesLaunchpadRestart: kind === "systemd-user",
      ...(build === undefined ? {} : { build }),
      ...(sync === null ? {} : { sync }),
    };
    if (status.kind === "not-managed") {
      const lastStop = await readStopRecord(stopRecords, stopKey(target));
      return Object.freeze({
        ...base,
        outcome: pending ?? status.kind,
        state: "stopped" as const,
        healthy: false,
        service: null,
        runtime: null,
        ...(lastStop === null ? {} : { lastStop }),
      });
    }
    if (status.kind !== "status") return blocked(refusedAs, status.kind, where);
    const service =
      "service" in status && status.service
        ? Object.freeze({
            unit: status.service.unit,
            invocationId: status.service.invocationId,
          })
        : null;
    const healthy = status.observedHealthy;
    return Object.freeze({
      ...base,
      outcome: pending ?? status.kind,
      state: status.state,
      healthy,
      service,
      ...(healthy
        ? await link(lifecycle, target, selection)
        : { runtime: null }),
    });
  }

  // What the last synchronization of content said about the module's own
  // checkout (decision F9's amendment of 2026-10-24), read from its record
  // beside the content lock: only a blocked one is named. Never for the
  // Personalspace, which is never synchronized.
  async function syncOf(
    target: Target,
  ): Promise<Readonly<{ result: "blocked"; reason: string }> | null> {
    if (target.personalspace || host.dataMounts === undefined) return null;
    const entries = await readSyncRecord(host.dataMounts.lockDirectory, folder);
    const own = relative(folder, target.moduleDirectory).split(sep).join("/");
    const entry = entries?.find(
      (candidate) =>
        candidate.kind !== "data" &&
        (candidate.path === "."
          ? candidate.root
          : `${candidate.root}/${candidate.path}`) === own,
    );
    return entry?.result === "blocked" && entry.reason !== undefined
      ? Object.freeze({ result: "blocked" as const, reason: entry.reason })
      : null;
  }

  // Whether the Bun a target's app pins could come only from the network:
  // neither the user's Bun nor in the runtime cache, by a local lookup
  // (decision F62 point 9). A pin that cannot be read is its build's to name.
  async function pinOnlyFromNetwork(target: Target): Promise<boolean> {
    const owner = dirname(join(target.moduleDirectory, target.app));
    try {
      await resolveBun({
        packageManager: await readPinnedBun(owner),
        owner,
        fetch: false,
      });
      return false;
    } catch (error) {
      return (
        error instanceof PreparationRefused &&
        error.reason === "runtime-unavailable"
      );
    }
  }

  // The toolchain from the standard path, checked before any effect.
  async function toolchainMissing(
    operation: "start" | "prepare" | "build",
    target: Target,
  ): Promise<ModuleBlocked | null> {
    const bun =
      host.bunExecutable ?? join(host.home as string, ".local/bin/bun");
    const present = await stat(bun)
      .then(async (entry) => {
        if (!entry.isFile()) return false;
        await access(bun, constants.X_OK);
        return true;
      })
      .catch(() => false);
    return present
      ? null
      : blocked(operation, "toolchain-missing", {
          organization: target.organization,
          module: target.module,
          app: target.app,
          tool: "bun",
          expected: host.bunExecutable === undefined ? standardBun : bun,
        });
  }

  // Start the prepared app unless it runs: the toolchain, then the
  // lifecycle's start, whose start-time step installs from the lockfile, runs
  // the declared check and prepares when it fails (decision F34). A started
  // app is awake until it sleeps or is stopped (root decision 0195 point 23).
  async function startOwned(
    prepared: Prepared,
    options: Readonly<{
      dev?: boolean | undefined;
      /** A person's start (not the gateway's `ensure`, decision F58). */
      explicit?: boolean | undefined;
    }> = {},
  ): Promise<ModuleAnswer | ModuleBlocked> {
    // A start under way is a use too: a sweep's stop decision sees it.
    inUse.set(useKey(prepared.target), null);
    const answer = await startNow(prepared, options);
    if (answer.kind === "module") inUse.set(useKey(prepared.target), null);
    return answer;
  }
  async function startNow(
    prepared: Prepared,
    options: Parameters<typeof startOwned>[1] = {},
  ): Promise<ModuleAnswer | ModuleBlocked> {
    const { target, runner: kind, selection } = prepared;
    const missing = await toolchainMissing("start", target);
    if (missing !== null) return missing;
    // Whether the app is told a hosted origin must be known before any
    // effect: an unreadable Folder state is not a workstation (decision F26).
    if ((await folderPlace(folder)).kind === "unknown")
      return blocked("start", "folder-state-unreadable", {
        organization: target.organization,
        module: target.module,
        app: target.app,
      });
    // A built app starts as its build (a static app's output, or its own
    // server), unless its development version is asked for explicitly
    // (decision F58).
    const plan = await builtPlan(target);
    if (plan !== null && options.dev !== true)
      return startBuilt(prepared, plan, options.explicit === true);
    return operate("start", kind, target, async (lifecycle) => {
      // The development version replaces a built run explicitly.
      if (plan !== null) {
        const store = storeOf(target, plan);
        const status = await lifecycle.status(selection);
        if (
          status.kind === "status" &&
          (await store.served())?.mode === "built"
        ) {
          const stopped = await lifecycle.stop(selection);
          if (stopped.kind !== "group-stopped")
            return blocked("start", stopped.kind, {
              organization: target.organization,
              module: target.module,
              app: target.app,
            });
        }
      }
      const started = await lifecycle.start(selection);
      if (plan !== null && started.kind === "started")
        await storeOf(target, plan).writeServed({
          mode: "dev",
          key: null,
          commit: null,
          previous: null,
        });
      if (started.kind !== "started" && started.kind !== "already-managed")
        return blocked("start", started.kind, {
          organization: target.organization,
          module: target.module,
          app: target.app,
          // The file a failed preparation concerns (decision F25).
          ...("file" in started && typeof started.file === "string"
            ? { file: started.file }
            : {}),
        });
      const answer = await observe(
        "start",
        started.kind,
        kind,
        target,
        selection,
        lifecycle,
      );
      // The optional secrets it started without (decision F46).
      return answer.kind === "module" &&
        "secretsNotProvided" in started &&
        Array.isArray(started.secretsNotProvided)
        ? Object.freeze({
            ...answer,
            secretsNotProvided: started.secretsNotProvided,
          })
        : answer;
    });
  }

  // Prepare the app explicitly (decision F34): the lifecycle's preparation,
  // whatever the declared check says now. A frozen install from the lockfile
  // beside the package, the declared prepare_script and the check again; for
  // an app without a declaration the frozen install (F25). It never starts
  // anything, and never prepares beneath a running app: a service-owned one
  // is `application-running`, another app of the Organization
  // `other-app-managed`, and a session app is stopped for it, as before.
  async function prepareOwned({
    target,
    runner: kind,
    selection,
  }: Prepared): Promise<ModuleAnswer | ModuleBlocked> {
    const missing = await toolchainMissing("prepare", target);
    if (missing !== null) return missing;
    return operate("prepare", kind, target, async (lifecycle) => {
      const prepared = await lifecycle.prepare(selection);
      if (prepared.kind !== "prepared")
        return blocked(
          "prepare",
          // A known reason is kept (a step that failed, a refused preflight);
          // a failure without one is the declared check that still fails, as
          // at the start.
          "reason" in prepared && typeof prepared.reason === "string"
            ? prepared.reason
            : prepared.kind === "preparation-failed"
              ? "prerequisites-not-ready"
              : prepared.kind,
          {
            organization: target.organization,
            module: target.module,
            app: target.app,
            ...("file" in prepared && typeof prepared.file === "string"
              ? { file: prepared.file }
              : {}),
            ...("detail" in prepared && typeof prepared.detail === "string"
              ? { detail: prepared.detail }
              : {}),
          },
        );
      return observe(
        "prepare",
        prepared.kind,
        kind,
        target,
        selection,
        lifecycle,
      );
    });
  }

  // A start or preparation answered within a deadline (decision F34): the
  // deadline counts from the moment the module is named and bounds its
  // resolution, the operation and the status read of the answer. When the
  // operation has not finished by the deadline less the status read's share,
  // the answer is the owner's view of the app read within the rest, with the
  // outcome `start-pending` or `prepare-pending`; the operation goes on in
  // this owner, and its result is the app's later status. A status read that
  // does not finish in time leaves the pending answer without an observation:
  // not healthy, no service, no link, and the state the operation under way
  // gives (`starting` for a start; a preparation never starts the app). A
  // module not resolved by then is never operated on: `operation-failed`,
  // nothing changed. Without a deadline (the CLI) the operation's own result.
  async function answerWithin(
    operation: "start" | "prepare" | "build",
    name: string,
    options: ModuleOptions,
    run: (prepared: Prepared) => Promise<ModuleAnswer | ModuleBlocked>,
    { answerWithinMs }: AnswerOptions,
  ): Promise<ModuleAnswer | ModuleBlocked> {
    if (answerWithinMs === undefined) {
      const prepared = await prepare(operation, name, options);
      return "kind" in prepared ? prepared : run(prepared);
    }
    const deadline = performance.now() + answerWithinMs;
    let resolved: Prepared | undefined;
    let late = false;
    const running = prepare(operation, name, options).then((prepared) => {
      if ("kind" in prepared) return prepared;
      if (late) return blocked(operation, "operation-failed");
      resolved = prepared;
      return run(prepared).catch((error: unknown) =>
        moduleFailure(operation, prepared.target, error),
      );
    });
    const result = await within(
      running,
      deadline -
        Math.min(answerWithinMs / 2, pendingObservationMs) -
        performance.now(),
    );
    if (result !== undefined) return result;
    if (resolved === undefined) {
      late = true;
      return blocked(operation, "operation-failed");
    }
    const { target, runner: kind, selection } = resolved;
    const outcome = `${operation}-pending`;
    const observed = await within(
      operate("status", kind, target, (lifecycle) =>
        observe(
          operation,
          outcome,
          kind,
          target,
          selection,
          lifecycle,
          "status",
        ),
      ),
      deadline - performance.now(),
    );
    return (
      observed ??
      Object.freeze({
        kind: "module" as const,
        operation,
        organization: target.organization,
        module: target.module,
        app: target.app,
        runner: kind,
        survivesLaunchpadRestart: kind === "systemd-user",
        outcome,
        state: operation === "start" ? "starting" : "stopped",
        healthy: false,
        service: null,
        runtime: null,
      })
    );
  }

  // Build a built app's checkout now (decision F58), also a commit whose
  // last build failed or, when the checkout has uncommitted changes, one
  // built already; then swap a running built app onto it.
  async function buildOwned(
    prepared: Prepared,
  ): Promise<ModuleAnswer | ModuleBlocked> {
    const { target, runner: kind, selection } = prepared;
    const where = {
      organization: target.organization,
      module: target.module,
      app: target.app,
    };
    if (builder === undefined)
      return blocked("build", "builds-unavailable", where);
    const plan = await builtPlan(target);
    if (plan === null) return blocked("build", "not-static", where);
    const missing = await toolchainMissing("build", target);
    if (missing !== null) return missing;
    const outcome = await builder.enqueue(
      jobOf(prepared, plan, true),
      "foreground",
    );
    if (outcome.kind !== "built")
      return buildRefusal("build", target, plan, outcome);
    // The CLI operates only apps the service manager owns; a session's
    // apps are the Launchpad's, which swaps them at its next sweep.
    if (owner === "launchpad" || kind === "systemd-user")
      await swap(prepared, plan, outcome);
    const head = await (
      host.builds as NonNullable<ModuleHost["builds"]>
    ).readCheckout(target.moduleDirectory);
    const answer = await operate("status", kind, target, (lifecycle) =>
      observe(
        "build",
        outcome.already ? "current" : "built",
        kind,
        target,
        selection,
        lifecycle,
        "status",
      ),
    );
    return answer.kind === "module" &&
      answer.build !== undefined &&
      head !== null
      ? Object.freeze({
          ...answer,
          build: Object.freeze({
            ...answer.build,
            head: Object.freeze({
              commit: head.commit,
              branch: head.branch,
              dirty: head.dirty,
            }),
          }),
        })
      : answer;
  }

  // Seams of later slices, deliberately not built here:
  // - B3 `open` (start, wait for health, the link) composes the start and
  //   the same `observe`; until then `ensure` starts, and a start installs
  //   and prepares when the check fails (decisions F25, F34).
  // - P9 `--source worktree:<name>` selects another checkout; until then every
  //   verb runs the module's own checkout.
  // Stop one app; stopping one that does not run is `not-managed`.
  async function stop(
    name: string,
    options: ModuleOptions = {},
  ): Promise<ModuleAnswer | ModuleBlocked> {
    const prepared = await prepare("stop", name, options);
    if ("kind" in prepared) return prepared;
    const { target, runner: kind, selection } = prepared;
    return operate("stop", kind, target, async (lifecycle) => {
      const before = await lifecycle.status(selection);
      const stopped = await lifecycle.stop(selection);
      if (stopped.kind !== "group-stopped" && stopped.kind !== "not-managed")
        return blocked("stop", stopped.kind, {
          organization: target.organization,
          module: target.module,
          app: target.app,
        });
      inUse.delete(useKey(target));
      // Only a Stop that ended a run replaces the reason kept for it.
      if (stopped.kind === "group-stopped" && before.kind === "status")
        await recordStop(
          target,
          {
            reason: "stop-requested",
            by: owner,
            at: new Date().toISOString(),
          },
          "service" in before && before.service ? before.service.unit : null,
        );
      return Object.freeze({
        kind: "module" as const,
        operation: "stop" as const,
        organization: target.organization,
        module: target.module,
        app: target.app,
        runner: kind,
        survivesLaunchpadRestart: kind === "systemd-user",
        outcome: stopped.kind,
        state: "stopped" as const,
        healthy: false,
        service: null,
        runtime: null,
      });
    });
  }

  return Object.freeze({
    /** Start the module's app (its default, or `app`) unless it runs. */
    async start(
      name: string,
      options: ModuleOptions = {},
      answer: AnswerOptions = {},
    ): Promise<ModuleAnswer | ModuleBlocked> {
      return answerWithin(
        "start",
        name,
        options,
        (prepared) =>
          startOwned(prepared, { dev: options.dev, explicit: true }),
        answer,
      );
    },
    /** Prepare the module's app (its default, or `app`) explicitly, without
     * starting it (decision F34). */
    async prepare(
      name: string,
      options: ModuleOptions = {},
      answer: AnswerOptions = {},
    ): Promise<ModuleAnswer | ModuleBlocked> {
      return answerWithin("prepare", name, options, prepareOwned, answer);
    },
    /** Build a built app's checkout now and swap a running built app onto
     * it (decision F58); `not-static` for an app with neither `build_output`
     * nor `start_script`. */
    async build(
      name: string,
      options: ModuleOptions = {},
      answer: AnswerOptions = {},
    ): Promise<ModuleAnswer | ModuleBlocked> {
      return answerWithin("build", name, options, buildOwned, answer);
    },
    /** What a running app of the catalog was started as (decision F58):
     * a built app's build and its commit, or its development script; for
     * the overview of running Modules, which names them all by the one
     * `catalog` it gives. Null when it cannot be named. */
    async served(
      name: string,
      app: string,
      catalog?: Catalog,
    ): Promise<Readonly<{
      mode: "built" | "dev";
      commit: string | null;
    }> | null> {
      const prepared = await prepare(
        "status",
        name,
        { app },
        catalog === undefined ? undefined : async () => catalog,
      );
      if ("kind" in prepared) return null;
      const plan = await builtPlan(prepared.target);
      if (plan === null) return Object.freeze({ mode: "dev", commit: null });
      const served = await storeOf(prepared.target, plan).served();
      return served?.mode === "built"
        ? Object.freeze({ mode: "built", commit: served.commit })
        : Object.freeze({ mode: "dev", commit: null });
    },
    /** The resolver of the Bun each App pins (decision F62), the one every
     * lifecycle and build of this host shares with its fetches under way:
     * what the tools part of `lazurio update` makes those versions available
     * with before any build. */
    resolveBun,
    /** The Bun the apps of these module checkouts pin (decision F62), for the
     * tools part of `lazurio update` (root decision 0212 point 3): the
     * checkouts the content part just fast-forwarded, as the synchronization
     * names them (the Organization's GitHub login, its root and the module's
     * path). Read from the catalog and the packages as the checkouts are now,
     * so as the commits the content brought declare them: every app the
     * module declares, in order, each pin once. Only a package that was read
     * and pins none adds nothing. A pin that cannot be read (a package.json
     * missing, unreadable or pinning something other than an exact Bun) and
     * a moved module the catalog does not declare are counted as
     * `unreadable`, so the update reports them instead of looking clean.
     * Nothing is resolved or fetched here. */
    async runtimePins(
      moved: readonly Readonly<{
        organization: string;
        root: string;
        path: string;
      }>[],
    ): Promise<Readonly<{ pins: readonly string[]; unreadable: number }>> {
      if (moved.length === 0)
        return Object.freeze({ pins: Object.freeze([]), unreadable: 0 });
      const catalog = await readCatalog(folder, false);
      const pins = new Set<string>();
      let unreadable = 0;
      for (const checkout of moved) {
        const group = catalog.organizations.find(
          (entry) =>
            entry.forgeLogin?.toLowerCase() ===
              checkout.organization.toLowerCase() &&
            `organizations/${entry.directory}` === checkout.root,
        );
        const module = group?.modules.find(
          (entry) => entry.path === checkout.path,
        );
        if (module === undefined) {
          unreadable += 1;
          continue;
        }
        for (const app of module.apps) {
          const owner = dirname(
            join(folder, checkout.root, module.path, app.package),
          );
          try {
            const pin = await readPinnedBun(owner);
            if (pin !== null) pins.add(pin);
          } catch {
            unreadable += 1;
          }
        }
      }
      return Object.freeze({ pins: Object.freeze([...pins]), unreadable });
    },
    /** Build what changed, now (root decision 0212 point 3, the builds of
     * `lazurio update`): every built app with a build state (someone opened
     * it once) whose checkout moved past its build is built in the
     * foreground, one after the other, as the sweep's refresh builds it in
     * the background, and a running build is swapped onto it. A checkout
     * whose last build failed is not built again here, unless what failed
     * may pass by itself (the App's pinned Bun could not be fetched,
     * decision F62 point 7), and an app nobody opened is not built
     * for the first time: its first Open builds it. The answer per app;
     * nothing where this host keeps no builds, and nothing for the CLI
     * beside a session's apps: their Launchpad owns their dependency trees
     * until it ends (the lifecycle's retained lock), so it builds what moved
     * itself, within seconds of the pull or at its next start.
     *
     * One run, one answer about the network (decision F62 point 9): told
     * that this same `lazurio update` run's pre-warm found the registry not
     * answering, an app whose pinned Bun is neither the user's nor in the
     * runtime cache is not built now. It answers `failed` with
     * `runtime-unavailable` at once, after a local lookup only, and the next
     * run builds it. A pin there builds as always. Builds outside the run (a
     * person's start, Open or build, the sweep) are never told and ask the
     * registry themselves. */
    async refreshBuilt(
      onProgress?: (progress: BuiltProgress) => void,
      network?: Readonly<{ registryUnavailable: boolean }>,
    ): Promise<readonly BuiltRefresh[]> {
      if (builder === undefined || host.builds === undefined) return [];
      if (owner === "cli" && (await host.runnerKind()) === "session") return [];
      const answers: BuiltRefresh[] = [];
      const states = await listBuildStates(host.builds.cacheRoot).catch(
        () => [],
      );
      for (const { state } of states) {
        if (closing) break;
        const where = {
          organization: state.organization,
          module: state.module,
          app: state.app,
        };
        const answer = (
          result: BuiltRefresh["result"],
          extra: Readonly<{ commit?: string; reason?: string }> = {},
        ) => answers.push(Object.freeze({ ...where, result, ...extra }));
        try {
          const prepared = await prepare(
            "build",
            `${state.organization}/${state.module}`,
            { app: state.app },
          );
          // No longer in this Environment's catalog, or not runnable here:
          // nothing to build.
          if ("kind" in prepared) continue;
          const plan = await builtPlan(prepared.target);
          if (plan === null) continue;
          const read = await buildContext(prepared.target);
          if ("refused" in read) {
            answer("failed", { reason: read.refused });
            continue;
          }
          const store = storeOf(prepared.target, plan);
          const recorded = await store.state();
          if (
            recorded?.current?.key === read.key &&
            (await store.output(read.key)) !== null
          ) {
            answer("current", { commit: recorded.current.commit });
            continue;
          }
          // A failed checkout waits for an explicit build, unless what failed
          // may pass by itself (decision F62 point 7), as for the builder.
          if (
            recorded?.failure?.key === read.key &&
            !runtimeMayPass(recorded.failure.reason)
          ) {
            answer("failed", {
              commit: recorded.failure.commit,
              reason: recorded.failure.reason,
            });
            continue;
          }
          if ((await toolchainMissing("build", prepared.target)) !== null) {
            answer("failed", {
              commit: read.head.commit,
              reason: "toolchain-missing",
            });
            continue;
          }
          if (
            network?.registryUnavailable === true &&
            (await pinOnlyFromNetwork(prepared.target))
          ) {
            answer("failed", {
              commit: read.head.commit,
              reason: "runtime-unavailable",
            });
            continue;
          }
          try {
            onProgress?.(
              Object.freeze({
                ...where,
                step: "building" as const,
                commit: read.head.commit,
              }),
            );
          } catch {}
          const outcome = await builder.enqueue(
            jobOf(prepared, plan),
            "foreground",
          );
          if (outcome.kind !== "built") {
            answer("failed", {
              commit: read.head.commit,
              reason:
                outcome.kind === "failed"
                  ? outcome.reason
                  : outcome.kind === "busy"
                    ? "build-busy"
                    : "closing",
            });
            continue;
          }
          await swap(prepared, plan, outcome);
          answer(outcome.already ? "current" : "built", {
            commit: outcome.record.commit,
          });
        } catch {
          answer("failed", { reason: "operation-failed" });
        }
      }
      return Object.freeze(answers);
    },
    /** Keep the built apps people opened built after a pull (decision F58
     * point 7): the Launchpad watches the Git directories their builds read
     * and sweeps at its start and every few minutes, building a moved
     * checkout in the background and swapping what runs. A sweep first
     * keeps the primary checkouts on their published branch when `sync` is
     * due (at the first sweep, then hourly; decision F9's amendment of
     * 2026-10-24), then lets the apps nobody uses sleep (root decision 0195
     * point 23). The Launchpad's own process, no daemon (F8); nothing where
     * this host keeps no builds. */
    keepBuilt(
      options: Readonly<{
        watch?: DirectoryWatch;
        quietMs?: number;
        sweepMs?: number;
        /** What the service manager runs (`runningModules`). */
        running?: () => Promise<readonly RunningApp[] | null>;
        /** Test seams: the clock, the connection evidence and the read of
         * an Organization's declared siblings. */
        now?: () => number;
        connected?: (port: number) => Promise<boolean | null>;
        siblings?: (
          organizationDirectory: string,
        ) => Promise<ReadonlySet<string>>;
        /** Keeps the Folder's primary checkouts on their published branch
         * (decision F9's amendment of 2026-10-24, `syncContent`): at the
         * first sweep, then at the first sweep `syncEveryMs` after the last
         * start of one, before the sweep reads the apps, so that sweep
         * builds what a fast-forward brought. The Launchpad's composition;
         * its failure never stops the sweep. */
        sync?: () => Promise<unknown>;
        /** How often `sync` runs (`contentSyncEveryMs`, an hour). */
        syncEveryMs?: number;
      }> = {},
    ) {
      if (
        builder === undefined ||
        owner !== "launchpad" ||
        keeper !== undefined ||
        closing
      )
        return keeper;
      const {
        running,
        now = Date.now,
        connected = observeConnected,
        siblings = declaredSiblings,
        sync,
        syncEveryMs = contentSyncEveryMs,
        ...watching
      } = options;
      // When the last synchronization started; null before the first.
      let synced: number | null = null;
      keeper = createBuildWatcher({
        apps: async () => {
          if (
            sync !== undefined &&
            (synced === null || now() - synced >= syncEveryMs)
          ) {
            synced = now();
            await sync().catch(() => undefined);
          }
          await sleepUnused(now(), connected, running, siblings).catch(
            () => undefined,
          );
          return watchedApps();
        },
        refresh: async (app) => {
          const entry = watched.get(app.id);
          if (entry !== undefined) await refreshNow(entry.prepared, entry.plan);
        },
        ...watching,
      });
      keeper.start();
      return keeper;
    },
    /** The gateway's `ensure` (launchpad-parity B5): make the default app of
     * the module with this exact lazurio.module.v1 id run. Healthy now: the
     * status, at once. Otherwise, when `mayStart`, start it (joining a start
     * already under way) and wait at most `waitMs` for it to report healthy;
     * the start goes on after the answer. Refusals keep the operation that
     * refused: `ensure` when the id names no single runnable default app,
     * `status` or `start` when the lifecycle refused. */
    async ensure(
      id: string,
      options: EnsureOptions,
    ): Promise<ModuleAnswer | ModuleBlocked> {
      const waitMs = options.waitMs ?? ensureWaitMsDefault;
      const pollMs = options.pollMs ?? ensurePollMsDefault;
      const deadline = Date.now() + waitMs;
      if (closing) return blocked("ensure", "closing");
      if (host.home === undefined) return blocked("ensure", "home-unknown");
      const target = await resolveId(id, deadline);
      if ("kind" in target) return target;
      const prepared = await owned("ensure", target);
      if ("kind" in prepared) return prepared;
      const { runner: kind, selection } = prepared;
      const read = (outcome: string | null) =>
        operate("status", kind, target, (lifecycle) =>
          observe(
            "ensure",
            outcome,
            kind,
            target,
            selection,
            lifecycle,
            "status",
          ),
        );
      const current = await read(null);
      if (current.kind === "blocked" || current.healthy || !options.mayStart)
        return current;
      // A default app whose preparation cannot run is not started; one that
      // already runs is reported as it is (decision F25).
      const fault = target.preparationFault;
      if (fault !== undefined)
        return current.state === "stopped" || current.state === "ended"
          ? blocked("ensure", fault.reason, {
              organization: target.organization,
              module: target.module,
              ...(fault.file === undefined ? {} : { file: fault.file }),
              ...(fault.secrets === undefined
                ? {}
                : { secrets: fault.secrets }),
            })
          : current;
      const key = `${target.organizationDirectory}\0${target.module}\0${target.app}`;
      let starting = ensuring.get(key);
      if (starting === undefined) {
        const run = startOwned(prepared)
          .catch((error: unknown) => moduleFailure("start", target, error))
          .finally(() => {
            if (ensuring.get(key) === run) ensuring.delete(key);
          });
        starting = run;
        ensuring.set(key, run);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const started = await Promise.race([
        starting,
        new Promise<"pending">((resolve) => {
          timer = setTimeout(
            () => resolve("pending"),
            Math.max(0, deadline - Date.now()),
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (started === "pending") return read("start-pending");
      if (started.kind === "blocked") return started;
      let latest: ModuleAnswer | ModuleBlocked = Object.freeze({
        ...started,
        operation: "ensure" as const,
      });
      while (
        latest.kind === "module" &&
        !latest.healthy &&
        !closing &&
        Date.now() + pollMs <= deadline
      ) {
        await Bun.sleep(pollMs);
        latest = await read(started.outcome);
      }
      return latest;
    },
    /** Stop the app; stopping one that does not run is `not-managed`. */
    stop,
    /** Before a module's copy leaves because access ended (decision F72):
     * every app it declares stopped and its builds gone, which hold its
     * content too. False, and the copy stays, whenever it is not certain that
     * nothing of the module runs: it is not one module here, its declaration
     * cannot be read (the catalog then lists no apps, which is not knowing
     * none), an app could not be stopped, the service manager does not say
     * what runs, or something runs that no module of the Organization
     * declares, such as an app started before its declaration changed. */
    /** The loopback address of a Module app's entrypoint, by the id the
     * gateway ensures it by: where the Launchpad fetches a page it delivers
     * in STAGING (src/launchpad/module-page.ts). From the catalog and the
     * app's declaration only, never from a request; null for an unknown id
     * or a declaration that cannot be read now. */
    async entrypoint(
      id: string,
    ): Promise<Readonly<{ host: string; port: number }> | null> {
      const target = await resolveId(id, Date.now() + ensureWaitMsDefault);
      if ("kind" in target) return null;
      const plan = await readModuleApplication(
        target.moduleDirectory,
        target.app,
      ).catch(() => null);
      if (plan?.kind !== "declared-runtime-plan") return null;
      const listener = plan.listeners.find(
        (candidate) => candidate.role === "entrypoint",
      );
      return listener === undefined
        ? null
        : Object.freeze({ host: listener.host, port: listener.port });
    },
    async retire(login: string, path: string): Promise<boolean> {
      if (closing) return false;
      let kind: RunnerKind;
      let catalog: Catalog;
      try {
        // Only the service manager says what runs, whoever started it.
        kind = await host.runnerKind();
        if (kind !== "systemd-user") return false;
        catalog = await readCatalog(folder, false);
      } catch {
        return false;
      }
      const organization = catalog.organizations.find(
        (entry) => entry.forgeLogin?.toLowerCase() === login.toLowerCase(),
      );
      const module = organization?.modules.find((entry) => entry.path === path);
      if (
        organization === undefined ||
        organization.organization === null ||
        module === undefined
      )
        return false;
      const slug = organization.organization;
      const root = join(folder, "organizations", organization.directory);
      const observed = await observeModuleDirectory(
        join(root, path),
        (declared) =>
          declared.company === slug && declared.id === module.module,
      ).catch(() => null);
      if (observed?.kind !== "module-observed") return false;
      const name = `${slug}/${module.module}`;
      for (const app of observed.apps)
        if (
          app.kind === "runtime-declared" &&
          (await stop(name, { app: app.package })).kind !== "module"
        )
          return false;
      // What the service manager still runs must be another module's.
      let others: ReadonlySet<string>;
      let listed: Awaited<ReturnType<ApplicationRunner["list"]>>;
      try {
        const runner = host.createRunner(kind, root);
        others = new Set(
          organization.modules
            .filter((entry) => entry.path !== path)
            .flatMap((entry) =>
              entry.apps.map((app) =>
                runner.identify({
                  company: slug,
                  module: entry.module,
                  package: app.package,
                }),
              ),
            ),
        );
        listed = await runner.list();
      } catch {
        return false;
      }
      if (
        listed.kind !== "listed" ||
        listed.applications.some(
          (application) =>
            application.state === "running" && !others.has(application.id),
        )
      )
        return false;
      if (host.builds === undefined) return true;
      try {
        await rm(
          moduleBuildDirectory(
            host.builds.cacheRoot,
            organization.organization,
            module.module,
          ),
          { recursive: true, force: true },
        );
        return true;
      } catch {
        return false;
      }
    },
    /** `lazurio module staging-data prepare|status|reset`: STAGING over the
     * Environment's own branch of the module's data, switched on by this
     * explicit step for this module in this Environment
     * (`staging-data.ts`). */
    async stagingData(
      action: StagingDataAction,
      name: string,
      options: Readonly<{ app?: string; discardDrafts?: boolean }> = {},
    ): Promise<StagingDataAnswer> {
      if (closing) return blocked("staging-data", "closing");
      if (host.home === undefined)
        return blocked("staging-data", "home-unknown");
      const staging = host.dataMounts?.staging;
      if (staging === undefined)
        return blocked("staging-data", "staging-data-unavailable");
      const target = await resolve(
        "staging-data",
        name,
        options.app === undefined ? {} : { app: options.app },
      );
      if ("kind" in target) return target;
      const where = {
        operation: "staging-data" as const,
        organization: target.organization,
        module: target.module,
      };
      // Only an Organization's module: a Personalspace's data custody (root
      // decision 0091) is not decided for a local copy.
      if (target.personalspace)
        return Object.freeze({
          kind: "blocked" as const,
          reason: "staging-data-personalspace",
          ...where,
        });
      let mounts: Awaited<ReturnType<typeof moduleDataMounts>>;
      try {
        mounts = await moduleDataMounts(
          target.organizationDirectory,
          target.moduleDirectory,
        );
      } catch {
        return blocked("staging-data", "organization-manifest-unreadable", {
          organization: target.organization,
          module: target.module,
        });
      }
      const declared = mounts.filter((mount) => mount !== null);
      const answer = (
        result: StagingDataStatus | StagingDataRefusal,
      ): StagingDataAnswer => Object.freeze({ ...result, ...where });
      if (declared.length === 0)
        return answer({ kind: "blocked", reason: "staging-data-no-mount" });
      if (declared.length > 1)
        return answer({ kind: "blocked", reason: "staging-data-ambiguous" });
      const mount = declared[0] as NonNullable<(typeof declared)[number]>;
      const common = {
        folder,
        organizationDirectory: target.organizationDirectory,
        mount,
        host: staging,
      };
      if (action === "status") return answer(await stagingDataStatus(common));
      // Neither step changes `db/` beneath a running app of the module.
      const running = () => runningAppsOf(target);
      if (action === "reset")
        return answer(
          await resetStagingData({
            ...common,
            discardDrafts: options.discardDrafts === true,
            running,
          }),
        );
      const now = await running();
      if (now.kind !== "stopped")
        return answer({
          kind: "blocked",
          reason:
            now.kind === "running"
              ? "staging-data-running"
              : "staging-data-running-unknown",
          slot: mount.path,
          apps: now.apps,
        });
      let machine: string | null = null;
      try {
        machine = (await readFolderKind(folder)).machine?.name ?? null;
      } catch {
        return answer({
          kind: "blocked",
          reason: "staging-data-environment-unnamed",
          slot: mount.path,
        });
      }
      const branch = environmentBranch(machine);
      if (branch === null)
        return answer({
          kind: "blocked",
          reason: "staging-data-environment-unnamed",
          slot: mount.path,
        });
      return answer(await prepareStagingData({ ...common, branch }));
    },
    /** The owner's view: state, health, the service identity and the link. */
    async status(
      name: string,
      options: ModuleOptions = {},
    ): Promise<ModuleAnswer | ModuleBlocked> {
      const prepared = await prepare("status", name, options);
      if ("kind" in prepared) return prepared;
      const { target, runner: kind, selection } = prepared;
      return operate("status", kind, target, (lifecycle) =>
        observe("status", null, kind, target, selection, lifecycle),
      );
    },
    /** The newest lines the app's unit wrote to the journal (Linux). */
    async logs(
      name: string,
      options: ModuleOptions = {},
    ): Promise<ModuleLogs | ModuleBlocked> {
      const lines = options.lines ?? moduleLogLinesDefault;
      if (!Number.isInteger(lines) || lines < 1 || lines > journalLinesMax)
        return blocked("logs", "lines-invalid");
      const prepared = await prepare("logs", name, options);
      if ("kind" in prepared) return prepared;
      const { target } = prepared;
      const unit = applicationUnitName(target.organizationDirectory, {
        company: target.company,
        module: target.module,
        package: target.app,
      });
      const journal = await host.readJournal(unit, lines);
      if (journal.kind !== "journal")
        return blocked("logs", "journal-unavailable", {
          organization: target.organization,
          module: target.module,
          app: target.app,
        });
      return Object.freeze({
        kind: "module-logs" as const,
        organization: target.organization,
        module: target.module,
        app: target.app,
        unit,
        lines: journal.lines,
      });
    },
    /** Owner shutdown: a session app ends with its Launchpad, a service app
     * keeps running. */
    async close() {
      closing = true;
      // A build under way ends with its owner; its output is not installed.
      const watching = keeper?.close();
      await builder?.close();
      await watching;
      let complete = true;
      for (const [directory, lifecycle] of held) {
        try {
          if ((await lifecycle.close()).kind === "closed")
            held.delete(directory);
          else complete = false;
        } catch {
          complete = false;
        }
      }
      return Object.freeze({
        kind: complete ? ("closed" as const) : ("incomplete" as const),
      });
    },
  });
}

type Selection = Readonly<{ company: string; module: string; package: string }>;
type Plan = Extract<
  Awaited<ReturnType<typeof readModuleApplication>>,
  { kind: "declared-runtime-plan" }
>;
type Prepared = Readonly<{
  target: Target;
  runner: RunnerKind;
  selection: Selection;
}>;

export type ModuleOperations = ReturnType<typeof createModuleOperations>;
