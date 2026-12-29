import type { ModuleAnswer, ModuleBlocked } from "../modules/module-operations";
import type { RuntimeSecretFinding } from "../modules/runtime-secrets";
import { runtimeSecretsText, withFile } from "./catalog-view";
import type { MessageKey } from "./messages";

type Copy = Readonly<Record<MessageKey, string>>;

// Pure presentation of a module's lifecycle on its page (launchpad-parity B3,
// slice P5): the status dot, one sentence, the one primary action (Start or
// Stop) and the Open link. The DOM lives in catalog-panel.ts; every value from
// the server is shown as text, and a link only in its exact expected form.

/** The module lifecycle answer or refusal, when the server's body is one. */
export function parseModuleResult(
  input: unknown,
): ModuleAnswer | ModuleBlocked | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  const text = (entry: unknown) => typeof entry === "string";
  if (value.kind === "blocked")
    return text(value.operation) &&
      text(value.reason) &&
      (value.file === undefined || text(value.file)) &&
      (value.secrets === undefined || secretFindings(value.secrets))
      ? (value as ModuleBlocked)
      : null;
  if (
    value.kind !== "module" ||
    !text(value.operation) ||
    !text(value.organization) ||
    !text(value.module) ||
    !text(value.app) ||
    !text(value.runner) ||
    !text(value.outcome) ||
    !["running", "starting", "stopping", "ended", "stopped"].includes(
      value.state as string,
    ) ||
    typeof value.healthy !== "boolean" ||
    typeof value.survivesLaunchpadRestart !== "boolean" ||
    !(value.runtime === null || typeof value.runtime === "object") ||
    !(
      value.secretsNotProvided === undefined ||
      secretFindings(value.secretsNotProvided)
    )
  )
    return null;
  return value as ModuleAnswer;
}

// Runtime secrets by name and reason (decision F46): never a value.
const secretFindings = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every(
    (entry) =>
      entry !== null &&
      typeof entry === "object" &&
      typeof entry.name === "string" &&
      typeof entry.reason === "string",
  );

const loopbackHosts = ["127.0.0.1", "[::1]", "localhost"];

/** The Open link exactly as the lifecycle may report it: the root of an https
 * hostname (a hosted module origin) or of a loopback port (a workstation);
 * never credentials, a path, a query or a fragment. Null otherwise. */
export function moduleLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const loopback = loopbackHosts.includes(url.hostname);
    if (
      !(url.protocol === "https:" || (url.protocol === "http:" && loopback)) ||
      (loopback && !url.port) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      value !== url.href
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

const reasonKeys: Readonly<Record<string, MessageKey>> = {
  "toolchain-missing": "moduleReasonToolchain",
  "port-occupied": "moduleReasonPortOccupied",
  "port-managed": "moduleReasonPortOccupied",
  "operation-failed": "moduleReasonFailed",
  "prerequisites-not-ready": "modulePrerequisitesNotReady",
  "required-slot-undeclared": "moduleReasonRequiredSlotUndeclared",
  "required-slot-planned": "moduleReasonRequiredSlotPlanned",
  "required-slot-missing": "moduleReasonRequiredSlotMissing",
  "data-mount-denied": "moduleReasonDataMountDenied",
  "data-mount-occupied": "moduleReasonDataMountOccupied",
  "data-mount-unavailable": "moduleReasonDataMountUnavailable",
  "data-mount-clone-failed": "moduleReasonDataMountCloneFailed",
  "data-mount-foreign": "moduleReasonDataMountForeign",
  "staging-data-unverified": "moduleReasonStagingDataUnverified",
  "runtime-secret-unavailable": "moduleReasonRuntimeSecretUnavailable",
  "coordination-busy": "appCoordinationBusy",
  "service-unrecognized": "appServiceUnrecognized",
  "preparation-recovery-required": "appPreparationRecoveryRequired",
  "preparation-cleanup-required": "appPreparationCleanupRequired",
  "application-cleanup-required": "appPreparationCleanupRequired",
  "declaration-changed": "appDeclarationChanged",
  "scope-changed": "appDeclarationChanged",
  denied: "appDenied",
  "hosted-entry-missing": "moduleNoLinkEntry",
  "hosted-app-not-default": "moduleNoLinkApp",
  "no-browser-entrypoint": "moduleNoLinkBrowser",
  "declaration-not-regular": "catalogReasonDeclarationNotRegular",
  "declaration-owner": "catalogReasonDeclarationOwner",
  "declaration-too-large": "catalogReasonDeclarationTooLarge",
  "directory-not-regular": "catalogReasonDirectoryNotRegular",
  "directory-owner": "catalogReasonDirectoryOwner",
  "preparation-owner-invalid": "preparationReasonOwnerInvalid",
  "preparation-script-missing": "preparationReasonScriptMissing",
  "preparation-lockfile-missing": "preparationReasonLockfileMissing",
  "preparation-lockfile-ambiguous": "preparationReasonLockfileAmbiguous",
  "preparation-lockfile-unused": "preparationReasonLockfileUnused",
  "preparation-package-manager-unsupported": "preparationReasonPackageManager",
  "preparation-workspace-unqualified": "preparationReasonWorkspace",
  "preparation-applications-overlap": "preparationReasonApplicationsOverlap",
  "preparation-dependency-outside-owner": "preparationReasonDependencyOutside",
  "preparation-dependency-missing": "preparationReasonDependencyMissing",
  "preparation-toolchain-mismatch": "preparationReasonToolchainMismatch",
  "preparation-install-failed": "preparationReasonInstallFailed",
  "preparation-script-failed": "preparationReasonScriptFailed",
  // The Bun the app pins could not be had (decision F62).
  "runtime-unavailable": "moduleReasonRuntimeUnavailable",
  "runtime-integrity-failed": "moduleReasonRuntimeIntegrity",
  "runtime-version-unknown": "moduleReasonRuntimeVersionUnknown",
  "runtime-disk-full": "moduleReasonRuntimeDiskFull",
  "runtime-unsupported-platform": "moduleReasonRuntimeUnsupported",
  // A build that gave nothing to serve, in plain words whatever its cause
  // (decision F58): the cause and the log are for the CLI, `status` and the
  // agent, never the page.
  "build-script-failed": "moduleReasonBuildFailed",
  "build-timed-out": "moduleReasonBuildFailed",
  "build-output-missing": "moduleReasonBuildFailed",
  "build-output-unservable": "moduleReasonBuildFailed",
  "build-busy": "moduleReasonBuildBusy",
  "checkout-changing": "moduleReasonCheckoutChanging",
};

/** The reasons of a static app's build that did not give a version to
 * serve (decision F58): its page offers the development version, never as
 * a silent fallback. */
const buildFailures: ReadonlySet<string> = new Set([
  "build-script-failed",
  "build-timed-out",
  "build-output-missing",
  "build-output-unservable",
]);

/** Whether a start was refused because the app could not be built: the
 * page then offers to start its development version explicitly. */
export const offersDevelopment = (
  result: ModuleAnswer | ModuleBlocked | null,
): boolean =>
  result !== null &&
  result.kind === "blocked" &&
  (buildFailures.has(result.reason) ||
    (result.build?.failure != null && result.build.current === null));

// A build failure in words (decision F58): the newest version could not be
// built, and when there is an earlier build it keeps running. Never a path.
function refusalText(result: ModuleBlocked, copy: Copy): string {
  if (buildFailures.has(result.reason))
    return result.build?.current != null
      ? copy.moduleBuildFailedNote
      : copy.moduleReasonBuildFailed;
  return moduleReasonText(result.reason, copy, result.file, result.secrets);
}

/** The words of module refusals on this Environment. A Team Environment
 * (`team`) has no person's GitHub account: it reads GitHub as the Team,
 * through Lazurio for GitHub, so its `data-mount-denied` names the Team's
 * access (#488). */
export function moduleCopy(copy: Copy, team: boolean): Copy {
  return team
    ? {
        ...copy,
        moduleReasonDataMountDenied: copy.moduleReasonDataMountDeniedTeam,
      }
    : copy;
}

/** A refusal or a missing link in words; an unknown code is named by its
 * code, never guessed. A refused file of the module's checkout is named in
 * the sentence (decision F23). */
export function moduleReasonText(
  reason: string,
  copy: Copy,
  file?: string,
  secrets?: readonly RuntimeSecretFinding[],
): string {
  const key = Object.hasOwn(reasonKeys, reason)
    ? reasonKeys[reason]
    : undefined;
  return key === undefined
    ? copy.moduleRefused.replace("{reason}", reason)
    : withFile(copy[key], file).replace(
        "{secrets}",
        runtimeSecretsText(secrets, copy),
      );
}

// Why a healthy app has no Open link, in words, or by its code.
function noLinkText(reason: string, copy: Copy): string {
  const key = Object.hasOwn(reasonKeys, reason)
    ? reasonKeys[reason]
    : undefined;
  return key === undefined
    ? copy.moduleNoLink.replace("{reason}", reason)
    : copy[key];
}

export type ModuleStatusView = Readonly<{
  /** The dot: `running` green, `starting` amber, `stopped` grey, `failed`
   * red, `unknown` grey without a claim. */
  dot: "running" | "starting" | "stopped" | "failed" | "unknown";
  text: string;
  /** A stable code shown next to the sentence, when there is one. */
  code: string | null;
  /** Who keeps the app running, in words; null when nothing runs. */
  ownership: string | null;
  /** The one primary action. */
  action: "start" | "stop" | null;
  /** The Open link, only while the app reports healthy and has one. */
  link: string | null;
  /** Why a healthy app has no link, in words. */
  noLink: string | null;
  /** A running built app whose newer build failed (decision F58): it
   * serves the previous build; the failure and its log, in words. */
  buildNote?: string;
  /** A built run that ended by itself, such as an app's own server whose
   * new commit built but did not start (decision F58, addendum of
   * 2026-10-21): its page offers the development version explicitly. */
  development?: true;
  /** The module's primary checkout does not follow its published branch by
   * itself (decision F9's amendment of 2026-10-24): one line in plain words,
   * never the reason's code. */
  syncNote?: string;
}>;

// Why the module's checkout stays as it is, in one line: unfinished work in
// its main version, or another branch (or commit) checked out there.
const syncNoteKeys: Readonly<Record<string, MessageKey>> = {
  dirty: "moduleSyncBlockedChanges",
  ahead: "moduleSyncBlockedChanges",
  diverged: "moduleSyncBlockedChanges",
  "operation-in-progress": "moduleSyncBlockedChanges",
  "wrong-branch": "moduleSyncBlockedBranch",
  detached: "moduleSyncBlockedBranch",
};

/** The module's status as its page shows it. `null`: not read yet, or the
 * answer could not be read. */
export function moduleStatusView(
  status: ModuleAnswer | ModuleBlocked | null,
  copy: Copy,
): ModuleStatusView {
  const view = lifecycleView(status, copy);
  const reason =
    status?.kind === "module" && status.sync?.result === "blocked"
      ? status.sync.reason
      : undefined;
  const key =
    reason !== undefined && Object.hasOwn(syncNoteKeys, reason)
      ? syncNoteKeys[reason]
      : undefined;
  return key === undefined ? view : { ...view, syncNote: copy[key] };
}

function lifecycleView(
  status: ModuleAnswer | ModuleBlocked | null,
  copy: Copy,
): ModuleStatusView {
  const none = { ownership: null, link: null, noLink: null } as const;
  if (status === null)
    return {
      dot: "unknown",
      text: copy.moduleStatusUnknown,
      code: null,
      action: null,
      ...none,
    };
  if (status.kind === "blocked")
    return {
      dot: "unknown",
      text: refusalText(status, copy),
      code: status.reason,
      action: null,
      ...none,
    };
  const ownership = status.survivesLaunchpadRestart
    ? copy.moduleKeepsRunning
    : copy.moduleSessionBound;
  switch (status.state) {
    case "stopped":
      // The first build of a static app, before it runs (decision F58).
      if (status.build?.building != null)
        return {
          dot: "starting",
          text: copy.moduleBuilding,
          code: null,
          action: null,
          ...none,
        };
      return {
        dot: "stopped",
        text: copy.moduleStopped,
        code: null,
        action: "start",
        ...none,
      };
    case "ended":
      // Stop confirms the processes are gone and clears the record.
      return {
        dot: "failed",
        text: copy.moduleEnded,
        code: null,
        action: "stop",
        ...none,
        ownership,
        ...(status.build?.mode === "built" ? { development: true } : {}),
      };
    case "stopping":
      return {
        dot: "starting",
        text: copy.moduleStopping,
        code: null,
        action: null,
        ...none,
        ownership,
      };
    default: {
      if (!status.healthy)
        return {
          dot: "starting",
          text:
            status.state === "starting"
              ? copy.moduleStarting
              : copy.moduleNotReady,
          code: null,
          action: "stop",
          ...none,
          ownership,
        };
      const link = moduleLink(status.runtime?.url);
      const failure = status.build?.failure;
      return {
        dot: "running",
        text: copy.moduleRunning,
        code: null,
        action: "stop",
        ownership,
        ...(failure == null || status.build?.mode !== "built"
          ? {}
          : { buildNote: copy.moduleBuildFailedNote }),
        link,
        noLink:
          link !== null
            ? null
            : noLinkText(
                status.runtime !== null
                  ? "link-invalid"
                  : (status.runtimeReason ?? "not-reported"),
                copy,
              ),
      };
    }
  }
}

/** The sentence after Start or Stop: what the lifecycle did, or why not. */
export function moduleResultMessage(
  result: ModuleAnswer | ModuleBlocked | null,
  copy: Copy,
): string {
  if (result === null) return copy.appResultUnknown;
  if (result.kind === "blocked") return refusalText(result, copy);
  switch (result.outcome) {
    case "started": {
      const started = result.healthy
        ? copy.moduleStartedHealthy
        : copy.moduleStarted;
      // Optional secrets it started without (decision F46): a note.
      return result.secretsNotProvided?.length
        ? `${started} ${copy.moduleSecretsNotProvided.replace(
            "{secrets}",
            runtimeSecretsText(result.secretsNotProvided, copy),
          )}`
        : started;
    }
    case "already-managed":
      return copy.moduleAlreadyRunning;
    case "group-stopped":
      return copy.moduleStoppedDone;
    case "not-managed":
      return copy.moduleNotRunning;
    case "start-pending":
      return copy.moduleStartPending;
    case "prepare-pending":
      return copy.modulePreparePending;
    case "build-pending":
      return copy.moduleBuildPending;
    case "built":
      return copy.moduleBuilt;
    case "current":
      return copy.moduleBuildCurrent;
    default:
      return result.outcome;
  }
}

/** Whether the page keeps reading the status after a start: the app is
 * starting or running but not yet healthy. */
export const moduleSettling = (
  status: ModuleAnswer | ModuleBlocked | null,
): boolean =>
  status !== null &&
  status.kind === "module" &&
  (status.state === "starting" ||
    (status.state === "running" && !status.healthy));
