import { lstat, mkdtemp, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { handoverBrowserEntry } from "../browser/entry";
import {
  type BrowserLocale,
  convergeEnvironmentBrowser,
  type EnvironmentBrowser,
} from "../browser/units";
import {
  type ComputerUse,
  computerUseFinding,
  convergeComputerUse,
} from "../computer/computer";
import { processPersonalspaceHolder } from "../content/holder";
import { contentLockDirectory } from "../content/host";
import { syncContent } from "../content/sync";
import {
  type ExecutorReport,
  executorFinding,
  executorScope,
  reportExecutor,
} from "../executor/converge";
import { type ExecutorHost, executorStatus } from "../executor/flow";
import { processExecutorHost } from "../executor/host";
import {
  foreignEntriesText,
  foreignEntriesUnreadableText,
} from "../folder/foreign-entries";
import {
  type FolderRefresh,
  folderRefreshText,
  shellWord,
} from "../folder/refresh-needed";
import {
  describeFolderStateRefusal,
  folderStateRefusal,
  parseFolderStateRefusal,
} from "../folder/state-error";
import { FolderStateUnreadable } from "../folder/state-fields";
import {
  LaunchpadStartRefused,
  readStartState,
} from "../launchpad/start-check";
import { hostedOperatorFolder } from "../machine/operator";
import {
  createModuleOperations,
  type ModuleHost,
  processModuleHost,
} from "../modules/module-operations";
import { provisionDeclaredTools } from "../organization-settings/tools";
import type { PersonalspaceHolderRead } from "../organizations/personalspace";
import type { AccessServiceLocation } from "../ssh-access/access-service";
import {
  type EnvironmentSshLocation,
  hasRouteFiles,
} from "../ssh-access/environments";
import {
  liveRoutesSource,
  type ReadRoutesSource,
  type RoutesDeclaration,
} from "../ssh-access/routes";
import {
  type BunMove,
  moveEnvironmentBun,
  removeFormerBunCache,
} from "../tools/environment-bun";
import { networkEnvironmentOf } from "../tools/network-environment";
import { toolsEnvironmentOf } from "../tools/overview";
import { runTool, type ToolRunner } from "../tools/status";
import {
  type AttestationVerifier,
  createAttestationVerifier,
  fixtureTrustedRoot,
  sigstoreTrustedRoot,
} from "./attestation";
import { resolveInstallBase } from "./base";
import { type CodexAppServer, convergeEntryUnits } from "./codex-app-server";
import {
  exitFailure,
  exitOk,
  exitUpdateAvailable,
  exitUsage,
  storageFailure,
  type UpdateError,
  updateError,
} from "./errors";
import {
  contentNotRun,
  everythingText,
  type ProductItem,
  type UpdateItem,
  type UpdateParts,
  updateEverything,
} from "./everything";
import {
  type FolderRefreshOutcome,
  refreshFolderWhenBehind,
  resumePreparedTransaction,
} from "./folder-refresh";
import {
  embeddedFixture,
  embeddedIdentity,
  isProductVersion,
  type ProductIdentity,
  productOrigin,
  tagOf,
  versionOfTag,
} from "./identity";
import { type InstallResult, performInstall } from "./install";
import { installPrompt, readInstallFacts } from "./install-prompt";
import { updateNotice } from "./last-check";
import { layout } from "./layout";
import { entryLinked, type PathEntry } from "./path-entry";
import { type ProcessRunner, runProcess, selfCheckReport } from "./self-check";
import {
  detectServiceControl,
  type ServiceControl,
  serviceUnits,
} from "./service-control";
import {
  checkForUpdate,
  type FolderForeignEntries,
  performUpdate,
  readStatus,
  type UpdateEnvironment,
  type UpdateResult,
} from "./update";

/** `lazurio update …`, `lazurio install` and `lazurio --version`: the terminal
 * surface of the one update core (docs/update.md "Surfaces"). The origin and
 * its trust are compiled in; there is no option, file or variable that points
 * an installed product anywhere else.
 */
export const updateHelp = `--version [--json]
  Prints the version, source commit and target this executable was built with.
install [--verify-release <directory>] [--service systemd-user --folder <absolute Folder>] [--json]
  This executable installs ITSELF as the first version under the per-user
  install base and points bin/lazurio at it. Two ways in. Downloaded
  (install.sh): --verify-release names the directory holding manifest.json and
  lazurio.sigstore.json of the release it came from; before anything is
  written it verifies, as lazurio update does, that the release workflow at
  that tag attested the manifest and exactly these bytes, and otherwise
  refuses and leaves nothing behind. It needs Sigstore's trust root from the
  network. Staged (the Lazurio Machines role, --base): no release files and no
  network; the custody that pinned the file is the authority. Repeating it
  completes what is missing and never changes the active version. It links
  ~/.local/bin/lazurio to bin/lazurio; an entry there that is not Lazurio's is
  reported and left unchanged. Shell profiles are not edited: the result says
  whether ~/.local/bin is on PATH and whether another lazurio resolves first.
  With --service (Linux) it writes, enables and starts
  the systemd user unit lazurio-launchpad.service for that Folder; the unit
  restarts the Launchpad after every exit and never ends failed. Whenever
  install or update finds this base supervised (its Launchpad unit is this
  base's) in a Remote Environment whose handover declares this account the
  operator, with or without --service, it also ensures
  lazurio-codex-app-server.service, which runs the user's own codex
  app-server daemon start at boot; that step never fails the command and
  never stops or restarts a running daemon (codexAppServer in --json). There
  it also reads Executor's state (executor in --json) and never sets it up:
  the Launchpad sets Executor up in the background after it starts, and
  Settings → Tools → executor shows how it goes. Reading it never fails the
  command either.
install prompt [--locale cs|en] [--json]
  The prepared prompt for an agent who straightens a non-standard
  installation: the standard layout on this platform, what was found instead,
  what the agent may do and what only on the user's explicit instruction,
  and how success is proven. Reads only; --json says "standard": true when
  nothing deviates.
update [--folder <absolute Folder>] [--json]
  Brings everything up to date, in this order (root decision 0212 point 3):
  the content (the clean primary checkouts of the Organizations this
  Environment holds on their published branch, as lazurio organization sync
  does), the tools the Organization declares, the builds (every built
  app someone opened whose checkout moved past its build is built and swapped
  in), then Lazurio itself as below. Each part keeps its own lock and outcome,
  and one that fails or cannot run never stops the next. The content, tools
  and builds need the Folder (--folder, the supervised unit's, or in a Remote
  Environment the declared operator's); without one only Lazurio is updated.
  --json adds items, one per repository, declared tool, built app and the
  product, to the product's own answer; the exit status is the product's.
update --version <vX.Y.Z[-rc.N]> [--folder <absolute Folder>] [--json]
  Lazurio itself only, exactly that tag.
  Checks the latest release (or exactly the named tag), verifies its Sigstore
  attestation, downloads, runs the new executable's self-check and, on a
  supervised installation, its Launchpad start read-only on a private socket.
  A candidate that fails is removed and nothing changes. Only then is it
  activated; the switch is final and there is no way back to an earlier
  version. Supervised: restarts the Launchpad and requires it to report the
  new version within 30 seconds, otherwise activation-unhealthy: the new
  version stays active and its Launchpad shows Recovery mode or is not
  running; repair goes forward. Never moves below the highest version this
  installation ever accepted.
  After the switch, and also when nothing newer is found, the update
  refreshes the Folder's generated files (AGENTS.md, manual/, the skills)
  when they record an older template revision than the active version
  renders: that version's own lazurio machine folder-refresh for the declared
  operator's Folder in a Remote Environment, otherwise its profile-update
  with the recorded choices. An edited generated file is never overwritten:
  a blocked or failed refresh leaves the update successful and is named
  (folderRefresh in --json: refreshed, unchanged, blocked or failed, with its
  reason and path). The Folder is --folder, the supervised unit's, or in a
  Remote Environment the declared operator's.
  Then it moves the Environment's Bun (~/.local/bin/bun), which runs every
  App here, to the version this release carries, with Bun's own installer and
  never to a lower one; a missing or broken one is installed. If that fails,
  the update stays successful, says so (environmentBun in --json) and the Apps
  run on the Bun that is there. The Launchpad builds and restarts them on the
  new one within minutes.
update --check [--version <tag>] [--json]
  Verifies and reports; downloads and activates nothing.
  Exit 0 up to date, 10 update available.
update status [--folder <absolute Folder>] [--json]
  Running, active and latest known version, and a Folder refresh that is
  still needed (none ran yet, or it was blocked); never touches the network.
self-check --json [--base <install base>] [--folder <absolute Folder> [--launchpad]]
  What this executable is and whether it can read the install base and the
  Folder's state; --launchpad also runs its Launchpad start read-only on a
  private socket. Reads only; the updater runs it on a new version.
Exit status: 0 success or up to date, 10 update available, 2 usage, 1 failure
or busy. --json carries one stable error code. --base <absolute directory>
names another install base (the service units use it).`;

export type CommandOutput = Readonly<{
  code: number;
  stdout?: string;
  stderr?: string;
}>;

/** Everything a command takes from the process; tests supply their own. */
export type CliContext = Readonly<{
  identity: ProductIdentity;
  platform: string;
  env: Readonly<Record<string, string | undefined>>;
  executable: string;
  run?: ProcessRunner | undefined;
  /** Tests only: the compiled default is the product origin and Sigstore. */
  environment?: Partial<UpdateEnvironment> | undefined;
  /** The declared operator's Folder on a hosted Machine; absent, none.
   * Resolves undefined where there positively is none and rejects where a
   * hosted context is there but unreadable (`hostedOperatorFolder`, #83). */
  hostedFolder?: (() => Promise<string | undefined>) | undefined;
  /** Where install and update read Executor's state on a supervised hosted
   * base (decision F44, addendum of 2026-10-11); absent: they never do. This
   * process's in production. */
  executor?: (() => ExecutorHost) | undefined;
  /** Where `lazurio update` synchronizes content and builds (root decision
   * 0212 point 3): this process's module host and whose Personalspace this
   * is. Absent: it does neither (tests of the product alone). */
  modules?:
    | (() => Readonly<{
        host: ModuleHost;
        personalspace?: PersonalspaceHolderRead | undefined;
      }>)
    | undefined;
  /** Where `lazurio update` provisions the tools the Environment's
   * Organization declares (decision F73): this process's PATH and home in
   * production. Absent: no such part (tests of the other parts). */
  organizationTools?:
    | ((folder: string) => NonNullable<UpdateParts["organizationTools"]>)
    | undefined;
  /** What `lazurio update` runs Bun and its installer with (root decision
   * 0267). Absent: Bun stays as it is (tests of the other parts). */
  bun?: ToolRunner | undefined;
}>;

export const processContext = (): CliContext =>
  Object.freeze({
    identity: embeddedIdentity(),
    platform: process.platform,
    env: process.env,
    executable: process.execPath,
    hostedFolder: hostedOperatorFolder,
    executor: () =>
      processExecutorHost({
        hostedFolder: hostedOperatorFolder,
        env: process.env,
        platform: process.platform,
        run: runTool,
      }),
    modules: () => ({
      host: processModuleHost(process.env, process.platform, process.execPath),
      personalspace: processPersonalspaceHolder(process.env, process.platform),
    }),
    organizationTools: (folder: string) => (onStep, published) =>
      provisionDeclaredTools(
        folder,
        toolsEnvironmentOf(process.env, process.platform, runTool),
        onStep,
        published,
      ),
    bun: runTool,
  });

const usage = (message: string): CommandOutput =>
  Object.freeze({ code: exitUsage, stderr: `Usage: ${message}` });

class UsageError extends Error {}

export function installBase(
  context: Pick<CliContext, "platform" | "env">,
  explicit: string | undefined,
): string {
  if (explicit !== undefined) {
    if (!isAbsolute(explicit) || resolve(explicit) !== explicit)
      throw new UsageError("--base <absolute canonical directory>");
    return explicit;
  }
  const base = resolveInstallBase({
    platform: context.platform,
    env: context.env,
    homedir: context.env.HOME,
  });
  if (!base) throw new UsageError("no per-user install base on this platform");
  return base;
}

/** The product's update core for one install base: compiled-in origin and
 * trust, the real network, and the service this Machine has. The CLI and the
 * installed Launchpad build the same one.
 */
/** The compiled-in verifier: Sigstore's public trust root cached in
 * `cachePath`, or a fixture build's root from its file. */
function releaseVerifier(cachePath: string): AttestationVerifier {
  const fixture = embeddedFixture();
  return createAttestationVerifier(
    productOrigin,
    fixture
      ? fixtureTrustedRoot(fixture.trustedRoot)
      : sigstoreTrustedRoot(cachePath),
  );
}

/** The downloaded way in verifies with a trust-root cache of its own, fresh
 * inside the caller's private release directory and removed afterwards: a
 * refused installation leaves nothing behind, and no cache found lying
 * around is ever taken as the starting root. */
const firstInstallVerifier =
  (directory: string): AttestationVerifier =>
  async (request) => {
    let cache: string;
    try {
      cache = await mkdtemp(join(directory, ".sigstore-"));
    } catch (error) {
      throw storageFailure(error, "trust-cache");
    }
    try {
      await releaseVerifier(cache)(request);
    } finally {
      await rm(cache, { recursive: true, force: true });
    }
  };

/** Whether this process is the declared operator of a Machine handover: the
 * signal the Codex app-server unit is converged on (decision F29). An
 * unreadable hosted context is not one; `lazurio doctor` names it. */
export const hostedOperator = (context: CliContext) => async () =>
  context.hostedFolder !== undefined &&
  (await context.hostedFolder().catch(() => undefined)) !== undefined;

/** The hosted operator Folder's language, which the Environment browser
 * speaks (F39's addendum of 2026-12-04); null without such a Folder or when
 * it cannot be read, and the browser then speaks English. */
export const hostedFolderLocale =
  (context: CliContext) => async (): Promise<BrowserLocale | null> => {
    const folder = await context.hostedFolder?.().catch(() => undefined);
    if (folder === undefined) return null;
    const state = await readStartState(folder, { locked: false }).catch(
      () => null,
    );
    return state?.preferences.profile.locale ?? null;
  };

/** What install and update report of Executor for this base (decision F44,
 * addendum of 2026-10-11): its state, read where the context names where
 * Executor is set up, never a setup. */
const executorReport = (context: CliContext, base: string) => {
  const host = context.executor;
  if (host === undefined) return undefined;
  return (hosted: () => Promise<boolean>) =>
    reportExecutor({
      base,
      platform: context.platform,
      env: context.env,
      run: context.run,
      hosted,
      status: () => executorStatus(host()),
    });
};

/** Whether the Launchpad of this base sets Executor up after it starts
 * (decision F44, addendum of 2026-10-11, #298): exactly where install and
 * update report it, a supervised base for the hosted operator
 * (`executorScope`). */
export const executorAtStart =
  (context: CliContext, base: string) => async (): Promise<boolean> =>
    (await executorScope({
      base,
      platform: context.platform,
      env: context.env,
      run: context.run,
      hosted: hostedOperator(context),
    })) === "hosted";

/** Whether the Launchpad of this base sets the Environment's own vault up
 * after it starts (decision F53): exactly where it sets Executor up
 * (`executorAtStart`), a supervised base for the hosted operator; the vault
 * itself then decides whether it needs a setup. */
export const vaultAtStart = executorAtStart;

/** What the Launchpad of this base finds for the Environment's routes on
 * each tick (root decision 0224, decision F70's amendment of 2026-11-03,
 * point 6): where it sets Executor up, what the live handover declares
 * (`liveRoutesSource`), and a handover it cannot read throws, so the tick
 * only lets expired routes go. Where it does not, `off` (it keeps no routes
 * there) unless the Platform's route files are there: a missing or unreadable
 * handover makes the hosted-operator check itself fail, and such a base was
 * a hosted operator's, so it is `unconfirmed` and its tick still lets expired
 * routes go. */
export const routesAtStart =
  (
    context: CliContext,
    base: string,
    seams: Readonly<{
      location?: EnvironmentSshLocation;
      read?: ReadRoutesSource;
    }> = {},
  ) =>
  async (): Promise<RoutesDeclaration> => {
    const location = seams.location ?? {
      home: homedir(),
      uid: process.getuid?.(),
    };
    if (!(await executorAtStart(context, base)().catch(() => false)))
      return (await hasRouteFiles(location))
        ? { kind: "unconfirmed" }
        : { kind: "off" };
    const source = await (seams.read ?? liveRoutesSource())();
    return Array.isArray(source)
      ? { kind: "undeclared" }
      : { kind: "declared", service: source as AccessServiceLocation };
  };

const moveBun =
  (run: ToolRunner, home: string, env: CliContext["env"]) =>
  async (wanted: string): Promise<BunMove> => {
    const moved = await moveEnvironmentBun({
      home,
      path: env.PATH,
      network: networkEnvironmentOf(env),
      wanted,
      run,
    });
    await removeFormerBunCache(home).catch(() => undefined);
    return moved;
  };

export async function updateEnvironment(
  context: CliContext,
  base: string,
  /** The Folder a run refreshes and status reports against; the supervised
   * unit's when not named. */
  folder?: string,
): Promise<UpdateEnvironment> {
  const fixture = embeddedFixture();
  const service = await detectServiceControl({
    base,
    platform: context.platform,
    env: context.env,
    run: context.run,
  });
  // The Folder's refresh and the recovery of a prepared transaction run
  // detached from this process on a supervised Linux base, as the
  // Launchpad's own update does: an agent's tool call that ends, a session
  // that closes or a caller's limit then cannot cut them off inside the
  // Folder's transaction (#1205).
  const detachRefresh = service !== null && context.platform === "linux";
  return Object.freeze({
    base,
    identity: context.identity,
    origin: fixture
      ? { ...productOrigin, baseUrl: fixture.baseUrl }
      : productOrigin,
    fetcher: (url, init) => fetch(url, init),
    verify: releaseVerifier(layout(base).sigstore),
    service,
    units: serviceUnits(context),
    folder: folder ?? service?.folder,
    // The active version's own refresh (decision F17's addendum of
    // 2026-10-30): from the handover for the declared operator's Folder.
    refreshFolder: (refreshed, product) =>
      refreshFolderWhenBehind({
        base,
        folder: refreshed,
        product,
        env: context.env,
        operatorFolder: context.hostedFolder,
        run: context.run,
        detach: detachRefresh,
      }),
    // Never by a qualification build, which moves nobody's Bun.
    ...(context.bun === undefined ||
    context.env.HOME === undefined ||
    context.platform !== "linux" ||
    fixture
      ? {}
      : { moveBun: moveBun(context.bun, context.env.HOME, context.env) }),
    resumeFolder: (resumed) =>
      resumePreparedTransaction({
        base,
        folder: resumed,
        // The recovery renders nothing; the revision is the refresh's input.
        product: "",
        env: context.env,
        operatorFolder: context.hostedFolder,
        run: context.run,
        detach: detachRefresh,
      }),
    entryUnits: () =>
      convergeEntryUnits({
        base,
        platform: context.platform,
        env: context.env,
        run: context.run ?? runProcess,
        hosted: hostedOperator(context),
      }),
    browserUnits: () =>
      convergeEnvironmentBrowser({
        base,
        platform: context.platform,
        env: context.env,
        run: context.run ?? runProcess,
        hosted: hostedOperator(context),
        entry: () => handoverBrowserEntry(),
        locale: hostedFolderLocale(context),
      }),
    computerUnits: () =>
      convergeComputerUse({
        base,
        platform: context.platform,
        env: context.env,
        run: context.run ?? runProcess,
        hosted: hostedOperator(context),
        declared: async () => (await handoverBrowserEntry()) !== undefined,
      }),
    executorReport: (() => {
      const report = executorReport(context, base);
      return report === undefined
        ? undefined
        : () => report(hostedOperator(context));
    })(),
    run: context.run,
    ...context.environment,
  });
}

/** The operator's standard Folder when a command is not given one: the Folder
 * the supervised unit records in its `[X-Lazurio] Folder=` line, otherwise on
 * a hosted Machine the declared operator's (decision F17 addendum). The one
 * lookup of `lazurio update` and of every command that reads the Folder
 * without `--folder`; undefined on a workstation without a supervised unit.
 *
 * Also undefined, deliberately, where a hosted context is there but
 * unreadable (`hostedFolder` rejects, #83): none of these commands acts on a
 * Folder it was not given, so without one `organization`, `module` refuse as
 * `folder-unknown`, `chat link` answers without an entry and `update` neither
 * refreshes nor reports a Folder; `lazurio doctor` names the unreadable
 * handover. Only the
 * gh gate of `lazurio tools`, whose "none" would allow a person's sign-in,
 * reads the seam itself and refuses. */
export async function standardFolder(
  context: CliContext,
  service: ServiceControl | null,
): Promise<string | undefined> {
  if (service?.folder !== undefined) return service.folder;
  if (context.hostedFolder === undefined) return undefined;
  try {
    return await context.hostedFolder();
  } catch {
    return undefined;
  }
}

/** The same lookup where no update core is built: the service of this
 * installation's default base, then `standardFolder`. */
export async function operatorFolder(
  context: CliContext,
): Promise<string | undefined> {
  let base: string;
  try {
    base = installBase(context, undefined);
  } catch {
    return standardFolder(context, null);
  }
  const service = await detectServiceControl({
    base,
    platform: context.platform,
    env: context.env,
    run: context.run,
  });
  return standardFolder(context, service);
}

type Result =
  | Readonly<{ kind: string }>
  | (Readonly<{ kind: "error" }> & UpdateError);

function render(result: Result, json: boolean, human: string): CommandOutput {
  const error = result.kind === "error" ? (result as UpdateError) : undefined;
  const code = error
    ? exitFailure
    : result.kind === "available"
      ? exitUpdateAvailable
      : exitOk;
  if (json) return Object.freeze({ code, stdout: JSON.stringify(result) });
  if (!error) return Object.freeze({ code, stdout: human });
  // The one context value a person needs: which state a person must look at.
  // What the other parts of `lazurio update` did stays on stdout.
  const path = error.context.path;
  // A candidate that could not read the Folder's state says what about it.
  const folderState =
    error.context.reason === "folder-state"
      ? parseFolderStateRefusal(error.context)
      : undefined;
  return Object.freeze({
    code,
    ...(human === "" ? {} : { stdout: human }),
    stderr: `Update failed: ${error.code}${path === undefined ? "" : ` (${path})`}${folderState === undefined ? "" : `: the new version cannot read the Folder's state: ${describeFolderStateRefusal(folderState)}`}`,
  });
}

export function versionCommand(
  args: readonly string[],
  identity: ProductIdentity = embeddedIdentity(),
): CommandOutput {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--json"))
    return usage("--version [--json]");
  const fixture = embeddedFixture() !== undefined;
  if (args[0] === "--json")
    return Object.freeze({
      code: exitOk,
      stdout: JSON.stringify(fixture ? { ...identity, fixture } : identity),
    });
  return Object.freeze({
    code: exitOk,
    stdout: `lazurio ${identity.version} (commit ${identity.commit}, target ${identity.target})${
      fixture ? " FIXTURE BUILD: not a release" : ""
    }`,
  });
}

export async function selfCheckCommand(
  args: readonly string[],
  context: CliContext = processContext(),
): Promise<CommandOutput> {
  try {
    const { values } = parseArgs({
      args: [...args],
      strict: true,
      options: {
        json: { type: "boolean" },
        base: { type: "string" },
        folder: { type: "string" },
        launchpad: { type: "boolean" },
      },
    });
    if (!values.json || (values.launchpad && values.folder === undefined))
      return usage(
        "self-check --json [--base] [--folder <Folder> [--launchpad]]",
      );
    return Object.freeze({
      code: exitOk,
      stdout: JSON.stringify(
        await selfCheckReport(
          {
            base: values.base,
            folder: values.folder,
            launchpad: values.launchpad,
          },
          context.identity,
        ),
      ),
    });
  } catch (error) {
    // No error message is printed: it could quote Folder content or a
    // private path. A refused Launchpad probe names only its enumerated
    // condition. A Folder state this version cannot read names its document,
    // its condition, the field or output it is about and the template
    // revisions, each in a checked shape (#782).
    if (error instanceof FolderStateUnreadable) {
      const refusal = folderStateRefusal(error);
      return Object.freeze({
        code: exitFailure,
        stdout: JSON.stringify({ folderStateRefused: refusal }),
        stderr: `Self-check failed: the Folder's state cannot be read by this version: ${describeFolderStateRefusal(refusal)}`,
      });
    }
    return Object.freeze({
      code: exitFailure,
      ...(error instanceof LaunchpadStartRefused
        ? { stdout: JSON.stringify({ launchpadRefused: error.reason }) }
        : {}),
      stderr: "Self-check failed",
    });
  }
}

/** The command that runs this installation, as a person types it: `lazurio`
 * when the standard entry is what PATH finds, otherwise its full path. */
function installedCommand(entry: PathEntry | null, base: string): string {
  if (entry === null || !entryLinked(entry))
    return shellWord(layout(base).selector);
  return entry.directoryOnPath && entry.shadowedBy === null
    ? "lazurio"
    : shellWord(entry.path);
}

/** The first step on a workstation after a first installation: the Lazurio
 * Folder `~/Lazurio` (created by `folder-init` only where nothing exists yet)
 * and the Launchpad on it. Read only. */
async function firstStep(home: string, command: string): Promise<string[]> {
  const folder = join(home, "Lazurio");
  const init = (path: string) =>
    `  ${command} folder-init --folder ${path} --access local --locale en --detail concise`;
  const choices =
    "The Folder's language and style are your choice: --locale cs and --detail technical are the alternatives.";
  const launchpad = `  ${command} launchpad --folder ${shellWord(folder)}`;
  let exists = true;
  try {
    await lstat(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return [];
    exists = false;
  }
  if (!exists)
    return [
      "Next, create your Lazurio Folder and start the Launchpad:",
      init(shellWord(folder)),
      launchpad,
      choices,
    ];
  const initialized = await lstat(join(folder, ".lazurio")).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (initialized)
    return ["Next, start the Launchpad on your Lazurio Folder:", launchpad];
  return [
    `${folder} exists and is not a Lazurio Folder, so it is left alone. \`folder-init\` creates a Folder only at a path that does not exist yet:`,
    init("<absolute path that does not exist yet>"),
    choices,
  ];
}

/** The Codex app-server unit in words, only when something needs a person. */
const codexFinding = (value: CodexAppServer | undefined): string[] =>
  value?.state === "foreign-unit" || value?.state === "failed"
    ? [value.next]
    : [];

/** The Environment browser's units in words (decision F38): what a person or
 * agent does when they are not set up; nothing when they are or need not be. */
const browserFinding = (value: EnvironmentBrowser | undefined): string[] =>
  value?.state === "foreign-unit" || value?.state === "failed"
    ? [value.next]
    : [];

/** Computer Use in words after an installation (decision F59). */
const computerLines = (value: ComputerUse | undefined): string[] =>
  value?.state === "enabled" && computerUseFinding(value).length === 0
    ? [
        "Computer Use starts with this Environment (lazurio-computer.service) and Codex and Claude Code have it as the MCP server computer.",
      ]
    : computerUseFinding(value);

/** Executor in words after an installation (decision F44). */
const executorLines = (value: ExecutorReport | undefined): string[] =>
  value?.state === "running"
    ? [
        "Executor runs in this Environment (sh.executor.daemon.service on 127.0.0.1:4789) and Codex and Claude Code have it as the MCP server executor.",
      ]
    : executorFinding(value);

/** What a person reads after `lazurio install`: the verification, the
 * outcome, the command's PATH entry with whatever the operator or an agent
 * should do, and on a first installation the first step. */
async function installText(
  result: InstallResult,
  input: Readonly<{
    base: string;
    identity: ProductIdentity;
    verified: boolean;
    home: string | undefined;
    service: boolean;
  }>,
): Promise<string> {
  if (result.kind === "error") return "";
  const { entry } = result;
  const command = installedCommand(entry, input.base);
  const standard =
    entry === null ||
    (entryLinked(entry) && entry.directoryOnPath && entry.shadowedBy === null);
  return [
    ...(input.verified
      ? [
          `Verified: this executable is lazurio ${input.identity.version} for ${input.identity.target}, built and attested by the release workflow of ${productOrigin.repository} at ${tagOf(input.identity.version)}.`,
        ]
      : []),
    result.kind === "installed"
      ? `Lazurio ${result.active} is installed.`
      : `Updated from ${result.from} to ${result.to}.${
          result.restartRequired
            ? " A running Launchpad finishes the update when it restarts."
            : ""
        }`,
    ...(entry !== null && entryLinked(entry)
      ? [
          `The command is ${entry.path}.`,
          ...(entry.directoryOnPath
            ? [`${dirname(entry.path)} is on your PATH.`]
            : []),
        ]
      : entry === null
        ? [`Put ${result.path} on your PATH.`]
        : []),
    ...(entry?.next ?? []),
    ...(result.codexAppServer?.state === "enabled"
      ? [
          "The Codex app-server daemon starts with this Environment (lazurio-codex-app-server.service).",
        ]
      : codexFinding(result.codexAppServer)),
    ...(result.environmentBrowser?.state === "enabled"
      ? [
          "The Environment browser starts with this Environment (lazurio-display, lazurio-browser and lazurio-browser-view services).",
        ]
      : browserFinding(result.environmentBrowser)),
    ...computerLines(result.computerUse),
    ...executorLines(result.executor),
    ...(standard
      ? []
      : [
          `This installation is not yet the standard one. To have an agent straighten it, give it the prompt that \`${command} install prompt\` prints (add --locale cs for Czech).`,
        ]),
    ...(result.kind === "installed" && !input.service && input.home
      ? await firstStep(input.home, command)
      : []),
  ].join("\n");
}

/** A refused installation in words; the code stays first, as in --json. A
 * refusal of the downloaded way in happens before the first write. */
function installFailureText(error: UpdateError): string {
  const { code, context } = error;
  const nothing = "Nothing was installed.";
  const verification =
    code === "attestation-invalid"
      ? `The release attestation does not vouch for this executable: it is not what the release workflow of ${productOrigin.repository} built for this version. ${nothing}`
      : code === "trust-unavailable"
        ? `Sigstore's trust root could not be reached, so the release attestation could not be checked. ${nothing} Try again when this Environment can reach tuf-repo-cdn.sigstore.dev.`
        : code === "release-invalid" &&
            ["manifest", "bundle", "artifact"].includes(
              String(context.resource),
            )
          ? `The release files do not describe this executable (${context.resource}: ${context.reason}). ${nothing}`
          : code === "target-unsupported" && context.target !== undefined
            ? `The release has no executable for ${context.target}. ${nothing}`
            : undefined;
  const path = context.path;
  return [
    `Installation failed: ${code}${path === undefined ? "" : ` (${path})`}`,
    ...(verification ? [verification] : []),
  ].join("\n");
}

async function installPromptCommand(
  values: Readonly<{ locale?: string; json?: boolean; base?: string }>,
  context: CliContext,
): Promise<CommandOutput> {
  const locale = values.locale ?? "en";
  if (locale !== "cs" && locale !== "en")
    throw new UsageError("install prompt [--locale cs|en] [--json]");
  const home = context.env.HOME;
  const facts =
    home === undefined
      ? null
      : await readInstallFacts({
          base: installBase(context, values.base),
          home,
          pathVariable: context.env.PATH,
          platform: context.platform,
        });
  if (facts === null)
    throw new UsageError("install prompt: no per-user install base here");
  const prompt = installPrompt(facts, locale);
  const result = {
    kind: "install-prompt",
    locale,
    standard: facts.deviations.length === 0,
    deviations: facts.deviations,
    facts: {
      platform: facts.platform,
      base: facts.base,
      selector: facts.selector,
      active: facts.active,
      entry: facts.entry,
    },
    prompt,
  };
  return Object.freeze({
    code: exitOk,
    stdout: values.json ? JSON.stringify(result) : prompt,
  });
}

export async function runInstallCommand(
  args: readonly string[],
  context: CliContext = processContext(),
): Promise<CommandOutput> {
  const synopsis =
    "install [--verify-release <directory>] [--service systemd-user --folder <absolute Folder>] [--json] | install prompt [--locale cs|en] [--json]";
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: {
        service: { type: "string" },
        folder: { type: "string" },
        base: { type: "string" },
        "verify-release": { type: "string" },
        locale: { type: "string" },
        json: { type: "boolean" },
      },
    });
    if (positionals[0] === "prompt") {
      if (
        positionals.length > 1 ||
        values.service !== undefined ||
        values.folder !== undefined ||
        values["verify-release"] !== undefined
      )
        throw new UsageError(synopsis);
      return await installPromptCommand(values, context);
    }
    const directory = values["verify-release"];
    if (
      positionals.length > 0 ||
      values.locale !== undefined ||
      (values.service !== undefined && values.service !== "systemd-user") ||
      (values.service === undefined) !== (values.folder === undefined) ||
      (directory !== undefined &&
        (!isAbsolute(directory) || resolve(directory) !== directory))
    )
      throw new UsageError(synopsis);
    const base = installBase(context, values.base);
    const result = await performInstall({
      base,
      executable: context.executable,
      identity: context.identity,
      platform: context.platform,
      env: context.env,
      service:
        values.folder === undefined ? undefined : { folder: values.folder },
      hosted: hostedOperator(context),
      browserEntry: () => handoverBrowserEntry(),
      browserLocale: hostedFolderLocale(context),
      executor: executorReport(context, base),
      release:
        directory === undefined
          ? undefined
          : {
              directory,
              verify:
                context.environment?.verify ?? firstInstallVerifier(directory),
            },
      run: context.run,
    });
    if (values.json === true || result.kind !== "error")
      return render(
        result,
        values.json === true,
        await installText(result, {
          base,
          identity: context.identity,
          verified: directory !== undefined,
          home: context.env.HOME,
          service: values.service !== undefined,
        }),
      );
    return Object.freeze({
      code: exitFailure,
      stderr: installFailureText(result),
    });
  } catch (error) {
    if (error instanceof UsageError) return usage(error.message);
    return usage(synopsis);
  }
}

/** The product's answer as one item of `lazurio update`. */
function productItem(result: UpdateResult): ProductItem {
  if (result.kind === "updated")
    return Object.freeze({
      part: "product",
      result: "updated",
      from: result.from,
      to: result.to,
    });
  if (result.kind === "up-to-date")
    return Object.freeze({
      part: "product",
      result: "current",
      version: result.running,
      ...(result.environmentBun === undefined
        ? {}
        : { bun: result.environmentBun }),
    });
  return Object.freeze({
    part: "product",
    result: "failed",
    code: result.code,
  });
}

/** The content, tools and builds of `lazurio update` for this Folder (root
 * decision 0212 point 3): the content core with this install base's content
 * lock, and the module core as its CLI owner: it swaps an app the service
 * manager runs and leaves a session's app to its Launchpad's sweep. Nothing without
 * a Folder or without the context's module host: then `lazurio update` is
 * Lazurio's alone and answers exactly as before. */
function folderParts(
  context: CliContext,
  base: string,
  folder: string | undefined,
): Pick<UpdateParts, "content" | "organizationTools" | "builds"> | null {
  if (context.modules === undefined || folder === undefined) return null;
  const { host, personalspace } = context.modules();
  const content = host.dataMounts;
  const operations = createModuleOperations({
    folder,
    owner: "cli",
    host,
    ...(personalspace === undefined ? {} : { personalspace }),
  });
  return {
    content: async (onProgress) =>
      content === undefined
        ? contentNotRun("not-installed")
        : syncContent(
            folder,
            {
              ...content,
              lockDirectory: contentLockDirectory(base),
              retire: (organization, path) =>
                operations.retire(organization, path),
            },
            { onProgress },
          ),
    ...(context.organizationTools === undefined
      ? {}
      : { organizationTools: context.organizationTools(folder) }),
    builds: (onProgress) => operations.refreshBuilt(onProgress),
  };
}

export async function runUpdateCommand(
  args: readonly string[],
  context: CliContext = processContext(),
): Promise<CommandOutput> {
  const synopsis =
    "update [--check] [--version <tag>] [--folder <Folder>] [--json] | update status [--folder <Folder>] [--json]";
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: {
        check: { type: "boolean" },
        version: { type: "string" },
        base: { type: "string" },
        folder: { type: "string" },
        json: { type: "boolean" },
      },
    });
    const [action, ...rest] = positionals;
    const json = values.json === true;
    if (
      rest.length > 0 ||
      !(action === undefined || action === "status") ||
      (action !== undefined &&
        (values.check || values.version !== undefined)) ||
      (values.folder !== undefined &&
        (values.check ||
          !isAbsolute(values.folder) ||
          resolve(values.folder) !== values.folder))
    )
      throw new UsageError(synopsis);
    // A tag is normalized to a version; the bare version names the same tag.
    const exact =
      values.version === undefined
        ? undefined
        : (versionOfTag(values.version) ??
          (isProductVersion(values.version) ? values.version : undefined));
    if (values.version !== undefined && exact === undefined)
      throw new UsageError("--version <vX.Y.Z[-rc.N]>");
    const base = installBase(context, values.base);
    // The Folder a run refreshes and status reports against: the named one,
    // the supervised unit's, or on a hosted Machine the declared operator's.
    let environment = await updateEnvironment(context, base, values.folder);
    if (environment.folder === undefined)
      environment = Object.freeze({
        ...environment,
        folder: await standardFolder(context, environment.service),
      });
    const refresh = (value: FolderRefresh | null) =>
      value === null ? [] : [folderRefreshText(value)];
    if (action === "status") {
      const status = await readStatus(environment);
      return render(
        status,
        json,
        status.kind === "status"
          ? [
              `running ${status.running}`,
              `active ${status.active ?? "none"}`,
              `latest known ${status.lastCheck?.latest ?? "never checked"}${
                status.lastCheck
                  ? ` (checked ${status.lastCheck.checkedAt})`
                  : ""
              }`,
              ...(status.legacyRollbackState
                ? [
                    "state of the former rollback is left; the next lazurio update or lazurio install removes it",
                  ]
                : []),
              ...(status.stateInvalid
                ? [`state-invalid: ${status.stateInvalid}`]
                : []),
              ...refresh(status.folderRefresh),
              ...foreignLines(status.folderForeignEntries),
            ].join("\n")
          : "",
      );
    }
    if (values.check) {
      const result = await checkForUpdate(environment, exact);
      return render(
        result,
        json,
        result.kind === "available"
          ? `Lazurio ${result.latest} is available (running ${result.running}). ${result.notesUrl}`
          : result.kind === "up-to-date"
            ? `Lazurio ${result.running} is up to date.`
            : "",
      );
    }
    // `--version` names Lazurio only; plain `update` brings everything up
    // to date, Lazurio last (root decision 0212 point 3).
    const parts =
      exact === undefined
        ? folderParts(context, base, environment.folder)
        : null;
    let answered: UpdateResult | undefined;
    const items: readonly UpdateItem[] =
      parts === null
        ? []
        : await updateEverything({
            ...parts,
            product: async () => {
              answered = await performUpdate(environment);
              return productItem(answered);
            },
          });
    const result: UpdateResult =
      parts === null
        ? await performUpdate(environment, exact)
        : (answered ??
          Object.freeze({
            kind: "error" as const,
            ...updateError("internal"),
          }));
    const before = everythingText(items);
    const withItems = { ...result, items };
    const answer: Result = parts === null ? result : withItems;
    return render(
      answer,
      json,
      [...before, productText(result)].filter((line) => line !== "").join("\n"),
    );
  } catch (error) {
    return usage(error instanceof UsageError ? error.message : synopsis);
  }
}

/** What an agent does when the update's Folder refresh was refused, by the
 * refusal's code (decision F17's addendum of 2026-10-30). */
const refusalNext: Readonly<Record<string, string>> = {
  drift:
    "It was changed by hand and is never overwritten: with the user's consent, move their change out of it, then run the same lazurio update again.",
  "unsafe-path":
    "It is not a plain file of this account and is never overwritten: with the user's consent, move it away, then run the same lazurio update again.",
  "folder-foreign-entry":
    "It is not the Folder's own: with the user's consent, move it out of the Folder, then run the same lazurio update again.",
  "folder-busy":
    "Another Lazurio operation held the Folder; the next lazurio update refreshes it.",
  "template-upgrade-required":
    "A newer Lazurio rendered this Folder, and it is never downgraded.",
};

/** The Folder refresh of the run in words, for agents: nothing when none was
 * needed or it changed nothing. */
function refreshLines(outcome: FolderRefreshOutcome | null): string[] {
  const withheld =
    outcome?.personTextWithheld === true
      ? [
          "The user's own voice and instructions are saved but do not fit next to this version's rules in AGENTS.md, so they are set aside and the default voice applies. Tell the user: they shorten them in Settings (Communication voice and Own instructions).",
        ]
      : [];
  if (outcome === null) return [];
  if (outcome.state === "unchanged") return withheld;
  if (outcome.state === "refreshed")
    return [
      "Refreshed the Folder's generated files (AGENTS.md, manual/, the skills) for this version.",
      ...withheld,
    ];
  const named = `${outcome.reason ?? "internal"}${outcome.path === undefined ? "" : `: ${outcome.path}`}`;
  if (outcome.state === "failed")
    return [
      `The Folder's generated files could not be refreshed (${named}). lazurio doctor names the Folder's state; an interrupted refresh is completed with lazurio profile-resume.`,
    ];
  return [
    `The Folder's generated files were not refreshed (${named}). ${
      refusalNext[outcome.reason ?? ""] ??
      "Nothing was written; resolve it, then run the same lazurio update again."
    }`,
  ];
}

/** A hosted Folder's foreign top-level entries (decision F10's addendum of
 * 2026-11-03): one line naming them and where they belong. */
function foreignLines(value: FolderForeignEntries | undefined): string[] {
  if (value === undefined) return [];
  return "unreadable" in value
    ? [foreignEntriesUnreadableText(value.folder)]
    : [foreignEntriesText(value.folder, value.entries)];
}

/** What became of the Environment's Bun, in words; nothing when it was new
 * enough already. */
function bunLines(move: BunMove | undefined): string[] {
  if (move === undefined || move.result === "current") return [];
  if (move.result === "failed")
    return [
      `Bun could not be moved to ${move.wanted} (${move.reason}); ${
        move.version === null
          ? "none runs at ~/.local/bin/bun, so the Apps do not start"
          : `the Apps run on Bun ${move.version}`
      }. The next lazurio update tries again.${move.detail === undefined ? "" : `\n${move.detail}`}`,
    ];
  return [
    `${
      move.result === "updated"
        ? `Updated Bun from ${move.from} to ${move.version}`
        : `Installed Bun ${move.version}`
    } (~/.local/bin/bun). The Launchpad builds and restarts the Apps on it within minutes; one that does not build keeps running as it was and says so.`,
  ];
}

/** Where the agent who updated reads what changed. The Apps card with this
 * link is gone once the version is active, so the agent is the only one who
 * can tell the user. The version that ran the update prints it. */
const notesLine = (
  result: Extract<UpdateResult, { kind: "updated" }>,
): string =>
  `Release notes: ${result.notesUrl} Read them, and those of any release skipped since ${result.from}. Tell the user briefly what changed for them and what the notes ask them to check.`;

/** The product's own lines after `lazurio update`. */
function productText(result: UpdateResult): string {
  return result.kind === "updated"
    ? [
        `Updated from ${result.from} to ${result.to}.${
          result.restartRequired
            ? " A running Launchpad finishes the update when it restarts."
            : ""
        }`,
        notesLine(result),
        ...refreshLines(result.folderRefresh),
        ...bunLines(result.environmentBun),
        ...foreignLines(result.folderForeignEntries),
        ...codexFinding(result.codexAppServer),
        ...browserFinding(result.environmentBrowser),
        ...computerUseFinding(result.computerUse),
        ...executorFinding(result.executor),
      ].join("\n")
    : result.kind === "up-to-date"
      ? [
          `Lazurio ${result.running} is up to date.`,
          ...refreshLines(result.folderRefresh),
          ...bunLines(result.environmentBun),
          ...foreignLines(result.folderForeignEntries),
          ...codexFinding(result.codexAppServer),
          ...browserFinding(result.environmentBrowser),
          ...computerUseFinding(result.computerUse),
          ...executorFinding(result.executor),
        ].join("\n")
      : "";
}

/** The one-line notice after other commands; reads `last-check.json` only. */
export async function noticeAfterCommand(
  context: CliContext = processContext(),
): Promise<string | null> {
  try {
    return await updateNotice(
      installBase(context, undefined),
      context.identity.version,
    );
  } catch {
    return null;
  }
}
