import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type EnvironmentBrowser,
  environmentBrowserFailed,
} from "../browser/units";
import { type ComputerUse, computerUseFailed } from "../computer/computer";
import {
  type ExecutorReport,
  executorReportFailed,
} from "../executor/converge";
import { readHostedFolderForeignEntries } from "../folder/foreign-entries";
import {
  type FolderRefresh,
  folderRefreshNeeded,
} from "../folder/refresh-needed";
import { instructionTemplateRevision } from "../folder/render";
import { type BunMove, carriedBun } from "../tools/environment-bun";
import { type ActivationStep, activate, withUpdateLock } from "./activation";
import type { AttestationVerifier } from "./attestation";
import { type CodexAppServer, codexAppServerFailed } from "./codex-app-server";
import { type DownloadPolicy, downloadArtifact } from "./download";
import {
  type ErrorContext,
  type UpdateError,
  type UpdateErrorCode,
  UpdateFailure,
  updateError,
} from "./errors";
import { type FolderRefreshOutcome, failedRefresh } from "./folder-refresh";
import {
  type ProductIdentity,
  type ReleaseOrigin,
  tagOf,
  updateTargets,
  versionOfTag,
} from "./identity";
import { type LastCheck, readLastCheck, writeLastCheck } from "./last-check";
import { layout, readHighWater, readSelector, versionFloor } from "./layout";
import {
  bundleFile,
  type ManifestTarget,
  manifestFile,
  maxBundleBytes,
  maxManifestBytes,
  parseManifest,
  type ReleaseManifest,
  sha256Hex,
} from "./manifest";
import {
  legacyRollbackState,
  removeRollbackLeftovers,
} from "./migrations/remove-rollback";
import type { ProcessRunner, ProductCarries } from "./self-check";
import type { ServiceControl, ServiceUnits } from "./service-control";
import { placeVersion, selfCheckStaged, stagedMatches } from "./stage";
import {
  type Fetcher,
  fetchAsset,
  resolveLatestTag,
  tagUrl,
} from "./transport";
import { compareVersions } from "./version";

/** The ONE update core (docs/update.md "Invariants"): CLI and Launchpad run
 * these use cases and nothing else. Expected failures are returned as typed
 * values; whatever fails, the installed product keeps working and the same
 * call works again once the outside condition is restored.
 */
export type UpdateEnvironment = Readonly<{
  base: string;
  /** The identity of the executable that is running. */
  identity: ProductIdentity;
  origin: ReleaseOrigin;
  fetcher: Fetcher;
  verify: AttestationVerifier;
  /** Null: this installation is not supervised. */
  service: ServiceControl | null;
  /** The installer's user units, for the migration that removes what the
   * former rollback left (`migrations/remove-rollback`). */
  units?: ServiceUnits | null | undefined;
  /** The Folder whose generated files a run refreshes when the active
   * product renders a newer template revision than it records (decision
   * F17's addendum of 2026-10-30), and whose needed refresh `update status`
   * reports. Never a reason to refuse. */
  folder?: string | undefined;
  /** After a successful run, under the update lock: the active version's
   * own refresh of `folder` when it is behind (`refreshFolderWhenBehind`);
   * null when it needs none. Absent: nothing is refreshed. */
  refreshFolder?:
    | ((
        folder: string,
        product: string,
      ) => Promise<FolderRefreshOutcome | null>)
    | undefined;
  /** After a successful run, under the update lock: move the Environment's Bun
   * to the version the active release carries, never down
   * (`moveEnvironmentBun`, root decision 0267). Absent: Bun stays. */
  moveBun?: ((wanted: string) => Promise<BunMove>) | undefined;
  /** Before a newer release is staged, under the update lock: the active
   * version finishes a prepared transaction an interrupted change left in the
   * supervised unit's Folder (the one the candidate's Launchpad probe reads,
   * which refuses a pending transaction) and in `folder`
   * (`resumePreparedTransaction`, #1205). Absent: nothing is resumed. */
  resumeFolder?:
    | ((folder: string) => Promise<FolderRefreshOutcome | null>)
    | undefined;
  /** After a successful run: converge the installer's entry units of a
   * supervised hosted base (`convergeEntryUnits`, decision F29); undefined
   * when there is nothing to converge. Absent: nothing is converged. */
  entryUnits?: (() => Promise<CodexAppServer | undefined>) | undefined;
  /** After a successful run: converge the Environment browser's units of a
   * supervised hosted base (`convergeEnvironmentBrowser`, decision F38);
   * undefined when there is nothing to converge. Absent: nothing. */
  browserUnits?: (() => Promise<EnvironmentBrowser | undefined>) | undefined;
  /** After the browser's units: converge Computer Use on the same screen
   * (`convergeComputerUse`, decision F59); undefined when there is nothing
   * to converge. Absent: nothing. */
  computerUnits?: (() => Promise<ComputerUse | undefined>) | undefined;
  /** After a successful run: read Executor's state on a supervised hosted
   * base, never set it up (`reportExecutor`, decision F44, addendum of
   * 2026-10-11: the Launchpad does it after it starts); undefined when there
   * is nothing to report. Absent: nothing. */
  executorReport?: (() => Promise<ExecutorReport | undefined>) | undefined;
  run?: ProcessRunner | undefined;
  now?: (() => Date) | undefined;
  download?: Partial<DownloadPolicy> | undefined;
  healthDeadlineMs?: number | undefined;
  lockTimeoutMs?: number | undefined;
  afterStep?: ((step: ActivationStep) => void | Promise<void>) | undefined;
  onProgress?:
    | ((receivedBytes: number, totalBytes: number) => void)
    | undefined;
}>;

export type ErrorResult = Readonly<{ kind: "error" }> & UpdateError;

const failed = (
  code: UpdateErrorCode,
  context: ErrorContext = {},
): ErrorResult =>
  Object.freeze({ kind: "error" as const, ...updateError(code, context) });

/** The only place a thrown value becomes a result. */
async function settle<T>(
  operation: () => Promise<T>,
): Promise<T | ErrorResult> {
  try {
    return await operation();
  } catch (error) {
    return error instanceof UpdateFailure
      ? failed(error.failure.code, error.failure.context)
      : failed("internal");
  }
}

export type VerifiedRelease = Readonly<{
  tag: string;
  manifest: ReleaseManifest;
  /** Whether this installation may move to it. */
  available: boolean;
}>;

/** Verify (docs/update.md "Verify"): the manifest must describe `version`
 * and name an artifact for `target`, and the attestation must cover the
 * manifest AND that artifact's digest. The ONE decision whether bytes are a
 * release: the update runs it on what it fetched, the first installation
 * from a download (`install --verify-release`) on the files beside it. The
 * bundle is read only once the manifest is accepted.
 */
export async function verifyReleaseDocuments(
  input: Readonly<{
    manifestBytes: Uint8Array;
    bundle: () => Promise<Uint8Array>;
    version: string | undefined;
    target: string;
    verify: AttestationVerifier;
  }>,
): Promise<Readonly<{ manifest: ReleaseManifest; artifact: ManifestTarget }>> {
  const manifest = parseManifest(input.manifestBytes);
  if (manifest.version !== input.version)
    throw new UpdateFailure("release-invalid", {
      resource: "manifest",
      reason: "tag-mismatch",
    });
  const artifact = manifest.targets[input.target];
  if (!artifact)
    throw new UpdateFailure("target-unsupported", { target: input.target });
  await input.verify({
    bundle: await input.bundle(),
    version: manifest.version,
    sourceCommit: manifest.sourceCommit,
    subjectSha256: [sha256Hex(input.manifestBytes), artifact.sha256],
  });
  return Object.freeze({ manifest, artifact });
}

/** Check (docs/update.md "Check" and "Verify"): learn the tag, read its
 * manifest by exact tag, and verify the attestation over the manifest AND the
 * artifact digest it names — before a single artifact byte is requested.
 */
async function verifiedRelease(
  environment: UpdateEnvironment,
  exactVersion: string | undefined,
): Promise<VerifiedRelease> {
  const { origin, fetcher, identity, base } = environment;
  if (!(updateTargets as readonly string[]).includes(identity.target))
    throw new UpdateFailure("target-unsupported", { target: identity.target });
  // The floor holds on every network path. A version asked for by name is
  // refused by name, before anything is requested.
  const active = await readSelector(base);
  const floor = await versionFloor(base);
  const belowFloor = (version: string) =>
    floor !== null && compareVersions(version, floor) < 0;
  if (exactVersion !== undefined && belowFloor(exactVersion))
    throw new UpdateFailure("release-invalid", {
      resource: "version",
      reason: "below-floor",
    });
  const tag =
    exactVersion === undefined
      ? await resolveLatestTag(origin, fetcher, manifestFile)
      : tagOf(exactVersion);
  const manifestBytes = await fetchAsset(
    origin,
    fetcher,
    tagUrl(origin, tag, manifestFile),
    "manifest",
    maxManifestBytes,
  );
  const { manifest } = await verifyReleaseDocuments({
    manifestBytes,
    bundle: () =>
      fetchAsset(
        origin,
        fetcher,
        tagUrl(origin, tag, bundleFile),
        "bundle",
        maxBundleBytes,
      ),
    version: versionOfTag(tag),
    target: identity.target,
    verify: environment.verify,
  });
  // Only a `latest` answer feeds the pill: an exact version is one Machine's
  // choice, not what is current.
  if (exactVersion === undefined)
    await writeLastCheck(base, {
      checkedAt: (environment.now?.() ?? new Date()).toISOString(),
      latest: manifest.version,
      notesUrl: manifest.notesUrl,
    });
  // Equal to the high-water mark but not active: an installation that an
  // older release rolled back sits below its mark and may return to it.
  const available =
    !belowFloor(manifest.version) &&
    (active === null || compareVersions(manifest.version, active) > 0);
  if (
    available &&
    compareVersions(identity.version, manifest.minimumUpdaterVersion) < 0
  )
    throw new UpdateFailure("reinstall-required", {
      version: manifest.version,
      minimumUpdaterVersion: manifest.minimumUpdaterVersion,
    });
  return Object.freeze({ tag, manifest, available });
}

const requireInstalled = async (base: string) => {
  const active = await readSelector(base);
  if (active === null) throw new UpdateFailure("not-installed");
  return active;
};

export type CheckResult =
  | Readonly<{
      kind: "up-to-date" | "available";
      running: string;
      latest: string;
      notesUrl: string;
    }>
  | ErrorResult;

/** `lazurio update --check`: reads the network, writes only `last-check.json`. */
export const checkForUpdate = (
  environment: UpdateEnvironment,
  exactVersion?: string,
): Promise<CheckResult> =>
  settle(async () => {
    await requireInstalled(environment.base);
    const release = await verifiedRelease(environment, exactVersion);
    return Object.freeze({
      kind: release.available
        ? ("available" as const)
        : ("up-to-date" as const),
      running: environment.identity.version,
      latest: release.manifest.version,
      notesUrl: release.manifest.notesUrl,
    });
  });

/** Top-level entries of a hosted Folder that the Folder does not own
 * (decision F10's addendum of 2026-11-03): they no longer stop a refresh and
 * are reported instead. Present only when there is at least one, or when the
 * top level could not be listed (`unreadable`), which is never reported as
 * clean. */
export type FolderForeignEntries =
  | Readonly<{ folder: string; entries: readonly string[] }>
  | Readonly<{ folder: string; unreadable: true }>;

export type UpdateResult =
  | Readonly<{
      kind: "up-to-date";
      running: string;
      latest: string;
      /** The Folder's refresh this run performed; null when none was
       * needed (decision F17's addendum of 2026-10-30). */
      folderRefresh: FolderRefreshOutcome | null;
      /** What became of the Environment's Bun (root decision 0267). */
      environmentBun?: BunMove;
      folderForeignEntries?: FolderForeignEntries;
      /** Supervised base only: the Codex app-server unit (decision F29). */
      codexAppServer?: CodexAppServer;
      /** Supervised base only: the Environment browser's units (F38). */
      environmentBrowser?: EnvironmentBrowser;
      /** Supervised base only: Computer Use (F59). */
      computerUse?: ComputerUse;
      /** Supervised base only: Executor's state as read (F44). */
      executor?: ExecutorReport;
    }>
  | Readonly<{
      kind: "updated";
      from: string;
      to: string;
      /** The release notes of `to`, from its verified manifest. */
      notesUrl: string;
      /** Unsupervised: a running Launchpad finishes the update by restarting. */
      restartRequired: boolean;
      /** The Folder's refresh by `to` after the switch; null when none was
       * needed or `to` does not say which template revision it renders. */
      folderRefresh: FolderRefreshOutcome | null;
      environmentBun?: BunMove;
      folderForeignEntries?: FolderForeignEntries;
      codexAppServer?: CodexAppServer;
      environmentBrowser?: EnvironmentBrowser;
      computerUse?: ComputerUse;
      executor?: ExecutorReport;
    }>
  | ErrorResult;

/** Whether the Folder needs a refresh against a product's template revision;
 * nothing when no Folder is known or the product does not say which revision
 * it renders. */
const folderRefresh = (
  environment: Pick<UpdateEnvironment, "folder">,
  productRevision: string | null,
) =>
  environment.folder === undefined || productRevision === null
    ? Promise.resolve(null)
    : folderRefreshNeeded(environment.folder, productRevision);

/** What this executable carries counts only when it is the active one. */
const runningCarries = async (
  environment: Pick<UpdateEnvironment, "base" | "identity">,
): Promise<ProductCarries> =>
  (await readSelector(environment.base)) === environment.identity.version
    ? { templateRevision: instructionTemplateRevision, bun: carriedBun }
    : { templateRevision: null, bun: null };

/** The Environment brought to what the active version carries: the Folder's
 * generated files, then Bun. Reports, never a reason to undo the update. */
async function converge(
  environment: UpdateEnvironment,
  carries: ProductCarries,
): Promise<
  Readonly<{
    folderRefresh: FolderRefreshOutcome | null;
    environmentBun?: BunMove;
  }>
> {
  const folderRefresh = await refreshAfter(
    environment,
    carries.templateRevision,
  );
  return carries.bun === null || environment.moveBun === undefined
    ? { folderRefresh }
    : { folderRefresh, environmentBun: await environment.moveBun(carries.bun) };
}

/** The report of a hosted Folder's foreign top-level entries, spread into a
 * result: nothing when no Folder is known or it holds none. */
async function foreignEntriesReport(
  environment: Pick<UpdateEnvironment, "folder">,
): Promise<{ folderForeignEntries?: FolderForeignEntries }> {
  const { folder } = environment;
  if (folder === undefined) return {};
  const reading = await readHostedFolderForeignEntries(folder);
  if (reading.kind === "unreadable")
    return {
      folderForeignEntries: Object.freeze({
        folder,
        unreadable: true as const,
      }),
    };
  return reading.kind === "entries" && reading.entries.length > 0
    ? {
        folderForeignEntries: Object.freeze({
          folder,
          entries: reading.entries,
        }),
      }
    : {};
}

/** The Folder's refresh after a successful run (decision F17's addendum of
 * 2026-10-30): when a Folder is known, the active product says which
 * template revision it renders and the Folder records an older one. A report
 * of what happened, never a reason for the result to change: whatever the
 * refresh answers, the switch stays final. */
async function refreshAfter(
  environment: Pick<UpdateEnvironment, "folder" | "refreshFolder">,
  productRevision: string | null,
): Promise<FolderRefreshOutcome | null> {
  const { folder, refreshFolder } = environment;
  if (
    folder === undefined ||
    productRevision === null ||
    refreshFolder === undefined
  )
    return null;
  try {
    return await refreshFolder(folder, productRevision);
  } catch {
    return failedRefresh("internal");
  }
}

/** What `lazurio update` does when it finds nothing newer, for the
 * Launchpad's update of everything that found the same (root decision 0212
 * point 3): under the update lock, so a run that holds it does it instead and
 * this answers `busy`. */
export const convergeCurrent = (environment: UpdateEnvironment) =>
  settle(() =>
    withUpdateLock(environment.base, 0, async () =>
      converge(environment, await runningCarries(environment)),
    ),
  );

/** `lazurio update [--version <tag>]`, under the lock from the first read of
 * the base to the activation. The candidate proves itself — self-check and,
 * supervised, its Launchpad probe — before the switch; a failure removes it
 * and changes nothing. After the switch nothing is undone.
 */
export async function performUpdate(
  environment: UpdateEnvironment,
  exactVersion?: string,
): Promise<UpdateResult> {
  const result = await updateOnce(environment, exactVersion);
  // After the run, outside the lock, as `lazurio install` does: the entry
  // units of a supervised hosted base, and Executor's state read there.
  // Never a reason for the result to change; after a refusal nothing is
  // converged or read.
  if (result.kind === "error") return result;
  const units = await convergeUnits(environment);
  const executor =
    environment.executorReport === undefined
      ? undefined
      : await environment.executorReport().catch(() => executorReportFailed);
  return Object.freeze({
    ...result,
    ...units,
    ...(executor === undefined ? {} : { executor }),
  });
}

export type ConvergedUnits = Readonly<{
  codexAppServer?: CodexAppServer;
  environmentBrowser?: EnvironmentBrowser;
  computerUse?: ComputerUse;
}>;

/** The entry, browser and Computer Use units of a supervised hosted base, as
 * this executable writes them. Only what there was to converge is reported,
 * and nothing throws. */
export async function convergeUnits(
  environment: Pick<
    UpdateEnvironment,
    "entryUnits" | "browserUnits" | "computerUnits"
  >,
): Promise<ConvergedUnits> {
  const codexAppServer = await environment
    .entryUnits?.()
    .catch(() => codexAppServerFailed("unit"));
  const environmentBrowser = await environment
    .browserUnits?.()
    .catch(() => environmentBrowserFailed("unit"));
  const computerUse = await environment
    .computerUnits?.()
    .catch(() => computerUseFailed("unit"));
  return Object.freeze({
    ...(codexAppServer === undefined ? {} : { codexAppServer }),
    ...(environmentBrowser === undefined ? {} : { environmentBrowser }),
    ...(computerUse === undefined ? {} : { computerUse }),
  });
}

const updateOnce = (
  environment: UpdateEnvironment,
  exactVersion?: string,
): Promise<UpdateResult> =>
  settle(async () => {
    const { base, identity, origin, fetcher } = environment;
    await requireInstalled(base);
    return withUpdateLock(base, environment.lockTimeoutMs ?? 0, async () => {
      const migrated = await removeRollbackLeftovers({
        base,
        service: environment.service,
        units: environment.units ?? null,
      });
      const from = await requireInstalled(base);
      const { tag, manifest, available } = await verifiedRelease(
        environment,
        exactVersion,
      );
      // An activation an older updater switched and never finished, whose
      // Launchpad is not healthy: it stays, and nothing newer repairs it here.
      if (
        !available &&
        migrated.marker === "unhealthy" &&
        environment.service !== null
      )
        throw new UpdateFailure("activation-unhealthy", {
          to: migrated.to ?? from,
          stage: "legacy-marker",
        });
      // Nothing newer: a Folder that an earlier refresh left behind (blocked,
      // busy, or a version a Machines install moved) is refreshed all the
      // same.
      if (!available)
        return Object.freeze({
          kind: "up-to-date" as const,
          running: identity.version,
          latest: manifest.version,
          ...(await converge(environment, await runningCarries(environment))),
          ...(await foreignEntriesReport(environment)),
        });
      // A prepared transaction an interrupted change left would make the
      // candidate's Launchpad probe refuse: the active version finishes it
      // first. Whatever it answers, the update goes on; a refusal stays for
      // the probe and the refresh to name.
      // The probe reads the supervised unit's Folder, which an explicit
      // `--folder` does not change: both are finished, each once.
      if (environment.resumeFolder !== undefined)
        for (const folder of new Set(
          [environment.service?.folder, environment.folder].filter(
            (value): value is string => value !== undefined,
          ),
        ))
          await environment.resumeFolder(folder).catch(() => undefined);
      const artifact = manifest.targets[identity.target];
      if (!artifact) throw new UpdateFailure("internal");
      // Scratch is a directory nobody else may use while the lock is held:
      // whatever is in it belongs to an attempt that is over.
      const { scratch } = layout(base);
      await rm(scratch, { recursive: true, force: true });
      let carries: ProductCarries;
      try {
        let placed = false;
        if (!(await stagedMatches(base, manifest.version, artifact.sha256))) {
          await mkdir(scratch, { mode: 0o700 });
          const artifactFile = join(scratch, "artifact");
          await downloadArtifact({
            origin,
            fetcher,
            url: tagUrl(origin, tag, artifact.file),
            artifact,
            directory: scratch,
            destination: artifactFile,
            policy: environment.download,
            onProgress: environment.onProgress,
          });
          await placeVersion({
            base,
            scratch,
            artifactFile,
            version: manifest.version,
          });
          placed = true;
        }
        carries = await selfCheckStaged({
          base,
          expected: {
            version: manifest.version,
            commit: manifest.sourceCommit,
            target: identity.target,
          },
          folder: environment.service?.folder,
          removeOnFailure: placed,
          run: environment.run,
        });
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
      await activate({
        base,
        to: manifest.version,
        service: environment.service,
        healthDeadlineMs: environment.healthDeadlineMs,
        afterStep: environment.afterStep,
      });
      return Object.freeze({
        kind: "updated" as const,
        from,
        to: manifest.version,
        notesUrl: manifest.notesUrl,
        restartRequired: environment.service === null,
        // After the switch, by the version it activated: never a reason to
        // undo it.
        ...(await converge(environment, carries)),
        ...(await foreignEntriesReport(environment)),
      });
    });
  });

export type UpdateStatus = Readonly<{
  kind: "status";
  /** Version of the executable answering. */
  running: string;
  /** Version the selector names; null when nothing is installed. */
  active: string | null;
  highWater: string | null;
  supervised: boolean;
  /** Something of the former rollback (a retained previous version, an
   * activation marker, the rollback unit) is left; the next `lazurio update`
   * or `lazurio install` removes it. */
  legacyRollbackState: boolean;
  /** Path of update state no crash can produce; mutating commands refuse. */
  stateInvalid: string | null;
  /** Newest release a check verified and WHEN: an ageing time is how a
   * withheld release becomes visible. */
  lastCheck: LastCheck | null;
  updateAvailable: boolean;
  /** The Folder renders an older template revision than the active product
   * (known only when the one answering is the active one): a refresh is
   * still needed, because none ran yet or the last one was blocked. For
   * agents; the Launchpad never shows it. */
  folderRefresh: FolderRefresh | null;
  /** A hosted Folder's foreign top-level entries, which no longer stop a
   * refresh (decision F10's addendum of 2026-11-03); absent when none. */
  folderForeignEntries?: FolderForeignEntries;
}>;

/** `lazurio update status`: computed from the paths when asked; no network,
 * no lock, no write. This is what an outside observer reads.
 */
export async function readStatus(
  environment: Pick<
    UpdateEnvironment,
    "base" | "identity" | "service" | "folder" | "units"
  >,
): Promise<UpdateStatus> {
  const { base, identity } = environment;
  let stateInvalid: string | null = null;
  const guarded = async <T>(read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      if (
        !(error instanceof UpdateFailure) ||
        error.failure.code !== "state-invalid"
      )
        throw error;
      stateInvalid ??= String(error.failure.context.path);
      return null;
    }
  };
  const highWater = await guarded(() => readHighWater(base));
  const legacy = await guarded(() =>
    legacyRollbackState(base, environment.units ?? null),
  );
  const floor = await guarded(() => versionFloor(base));
  const lastCheck = await readLastCheck(base);
  const active = await readSelector(base);
  return Object.freeze({
    kind: "status" as const,
    running: identity.version,
    active,
    highWater,
    supervised: environment.service !== null,
    legacyRollbackState: legacy ?? true,
    stateInvalid,
    lastCheck,
    updateAvailable:
      stateInvalid === null &&
      lastCheck !== null &&
      active !== null &&
      floor !== null &&
      compareVersions(lastCheck.latest, floor) >= 0 &&
      compareVersions(lastCheck.latest, active) > 0,
    folderRefresh: await folderRefresh(
      environment,
      active === identity.version ? instructionTemplateRevision : null,
    ),
    ...(await foreignEntriesReport(environment)),
  });
}
