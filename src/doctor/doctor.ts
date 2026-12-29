import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type BrainHttp, keyWorks } from "../brain/admin";
import { processBrainHost } from "../brain/host";
import { readBrainState } from "../brain/keys";
import { moveKeepsDown } from "../brain/move";
import { brainUrl } from "../brain/pin";
import { type BrainHost, brainStatus } from "../brain/status";
import {
  observePaymentCards,
  paymentCardsCauses,
  paymentCardsReasons,
} from "../browser/payment-cards";
import { browserSocketUrl, connectCdp } from "../browser/people/cdp";
import { isGithubLogin } from "../browser/people/cookies";
import {
  browserCdpPort,
  browserUnits,
  environmentBrowserBuild,
  environmentBrowserReasons,
  environmentExtension,
  observeEnvironmentBrowser,
} from "../browser/units";
import { chatDefaults } from "../chat/defaults";
import { computerUseReasons, observeComputerUse } from "../computer/computer";
import { contentLockDirectory } from "../content/host";
import {
  readSyncRecord,
  type SyncEntry,
  syncBlockedReasons,
  syncFindings,
} from "../content/sync-record";
import { agentRegistrations } from "../executor/agents";
import {
  type ExecutorHost,
  type ExecutorService,
  executorStatus,
} from "../executor/flow";
import { processExecutorHost } from "../executor/host";
import {
  handoverRoutes,
  isEnvironmentId,
  type MachineBinding,
  ownerOrganizationCorrection,
  sameMachine,
} from "../folder/machine-binding";
import { githubIdentity, presetNames } from "../folder/presets";
import {
  hostedEnvironment,
  isOlderTemplateRevision,
  isTemplateRevision,
  toolEnvironmentOf,
} from "../folder/render";
import {
  enabledTools,
  type FolderPreferences,
  folderOrganizationSettings,
  personalChatgptApps,
} from "../folder/state";
import { type GithubStatus, pilotStatus } from "../github/cli";
import { tokenVariableNames } from "../github/leftovers";
import { pilotPaths } from "../github/pilot";
import { codexKeptHere } from "../integrations/chatgpt-apps";
import { machineBinding, ownerOrganizationKey } from "../machine/binding";
import { preparationReasons } from "../modules/preparation-refusal";
import {
  type RuntimeSecretFinding,
  runtimeSecretReasons,
} from "../modules/runtime-secrets";
import { chatgptAppsPolicyOf } from "../organization-settings/governance";
import { operatorGit } from "../organization-settings/local";
import { declaredToolsOf } from "../organization-settings/tools";
import {
  type Catalog,
  type ModuleReason,
  type OrganizationReason,
  readFolderCatalog,
} from "../organizations/catalog";
import {
  organizationToolIds,
  toolMinimumPattern,
} from "../organizations/organization-settings";
import { repositorySlotIssues } from "../organizations/repository-slots";
import { organizationRootStates } from "../organizations/root-resolution";
import { checkoutReasons } from "../providers/checkout-custody";
import {
  type RecoveryCheck,
  type RecoveryCheckId,
  recoveryCodes,
  skipReasons,
} from "../recover/checks";
import { contextRules, isReleaseVersion } from "../recover/evidence";
import {
  askHealth,
  type HealthAnswer,
  observeFolder,
} from "../recover/observe";
import { collectRecovery, type RecoveryEnvironment } from "../recover/recover";
import {
  type AccessServiceFetch,
  type AccessServiceLocation,
  askTargets,
  type TargetsAnswer,
  utcInstant,
} from "../ssh-access/access-service";
import {
  type EnvironmentRoute,
  recordedRoutes,
} from "../ssh-access/environments";
import {
  declaredServiceOf,
  type RouteTest,
  routeCauses,
  testRoutes,
  withOwnRoutes,
} from "../ssh-access/routes";
import {
  type ActivatableTool,
  activatableTools,
  executorToolName,
  type ToolTier,
  toolCatalog,
  toolOffered,
} from "../tools/catalog";
import {
  type CodexAppsFacts,
  codexAppsInputOf,
  observeCodexApps,
} from "../tools/codex-apps";
import { organizationToolsState } from "../tools/organization-tools";
import { type ToolsEnvironment, toolsOverview } from "../tools/overview";
import {
  type ToolRunner,
  type ToolSignIn,
  toolsSignIn,
  toolsStatus,
} from "../tools/status";
import {
  codexAppServerReasons,
  isCodexVersion,
  observeCodexAppServer,
} from "../update/codex-app-server";
import type { ErrorContext } from "../update/errors";
import { runProcess } from "../update/self-check";
import { detectServiceControl } from "../update/service-control";
import { readStatus, type UpdateStatus } from "../update/update";

/** `collectDoctor`: the one use case behind `lazurio doctor` (launchpad-parity
 * B9, P8), the healthy-product readback of an Environment and the pre-switch
 * preflight of C.2 step 4. It adds no check of its own: every answer is one
 * the product already computes (`collectRecovery`, `readStatus`,
 * `observeFolder`, `toolsOverview`/`toolsStatus`, `readFolderCatalog`, the
 * handover binding), mapped to one shape. It reads and never writes: the
 * Folder's tool selection is read under the read lock, nothing is fetched
 * (the sign-in probes only on request), nothing restarts. `lazurio recover`
 * stays the broken-product path with its evidence and issue. The one answer
 * recover does not compute, the operator's Codex app-server daemon of a
 * hosted Machine (`observeCodexAppServer`, decision F29), is never `fail`
 * and never reaches recover or Recovery mode; neither is Executor
 * (`executorStatus`, decision F44), a required tool whose absence or
 * stopped service degrades the direct Integrations and needs attention, but
 * leaves the Environment working. */

// ---- The shape --------------------------------------------------------------

/** Stable ids: a contract for automation, never renamed or reused. A check
 * about one tool, Organization or module names it in its context. */
export const doctorCheckIds = [
  // product
  "update-state",
  "product-version",
  "self-check",
  "update-available",
  "folder-refresh",
  "template-revision",
  // Folder
  "folder-state",
  "machine-binding",
  // A hosted Folder's top-level entries it does not own: reported, no
  // longer a reason to stop a refresh (decision F10's addendum of
  // 2026-11-03).
  "folder-top-level",
  // tools
  "tool",
  // A tool the Environment's Organization declares (decision F73): at its
  // minimum, missing or below it; `lazurio update` provisions it.
  "organization-tool",
  "executor",
  // The person's brain of a Personal Environment (plan LZD-0033 R11a).
  "brain",
  // The shared GitHub App sign-in pilot (decision F48): only while
  // it is on.
  "github-sign-in",
  "github-leftover",
  // Organizations and modules
  "catalog",
  "organization",
  "module",
  // A guest Module of another Organization (DEV-6694): checked out here or
  // not, never run; an invalid guest declaration of the Organization.
  "guest-module",
  // The last synchronization of the Folder's primary checkouts (decision
  // F9's amendment of 2026-10-24): blocked or long-unreachable ones.
  "content-sync",
  // Launchpad
  "launchpad-unit",
  "launchpad-health",
  // Machine
  "machine-entry",
  "codex-app-server",
  "chat-defaults",
  "environment-browser",
  // Whether Chrome's saving and filling of payment cards is really off in
  // the Environment browser (F39's addendum of 2026-11-15).
  "browser-payment-cards",
  "computer-use",
  // Whether the operator's Codex keeps the ChatGPT account's apps off where
  // they are not allowed (decision F42's addendum of 2026-10-27).
  "chatgpt-apps",
  // The access service of root decision 0224 and each route it gives this
  // Environment, tried with `--routes` (decision F70's addendum).
  "access-service",
  "environment-route",
] as const;
export type DoctorCheckId = (typeof doctorCheckIds)[number];

export const doctorGroups = [
  "product",
  "folder",
  "tools",
  "organizations",
  "launchpad",
  "machine",
] as const;
export type DoctorGroup = (typeof doctorGroups)[number];

export const doctorGroupOf: Readonly<Record<DoctorCheckId, DoctorGroup>> =
  Object.freeze({
    "update-state": "product",
    "product-version": "product",
    "self-check": "product",
    "update-available": "product",
    "folder-refresh": "product",
    "template-revision": "product",
    "folder-state": "folder",
    "machine-binding": "folder",
    "folder-top-level": "folder",
    tool: "tools",
    "organization-tool": "tools",
    executor: "tools",
    brain: "tools",
    "github-sign-in": "tools",
    "github-leftover": "tools",
    catalog: "organizations",
    organization: "organizations",
    module: "organizations",
    "guest-module": "organizations",
    "content-sync": "organizations",
    "launchpad-unit": "launchpad",
    "launchpad-health": "launchpad",
    "machine-entry": "machine",
    "codex-app-server": "machine",
    "chat-defaults": "machine",
    "environment-browser": "machine",
    "browser-payment-cards": "machine",
    "computer-use": "machine",
    "chatgpt-apps": "machine",
    "access-service": "machine",
    "environment-route": "machine",
  });

export type DoctorOutcome = "ok" | "warn" | "fail" | "skipped";

/** The reasons doctor itself names; a mapped check keeps the code or skip
 * reason of the reader it comes from. */
const ownReasons = [
  "chat-defaults-outdated",
  "chat-defaults-unavailable",
  // ChatGPT's apps (decision F42's addendum of 2026-10-27): not allowed and
  // still on in Codex, an app the person turned on by name, a configuration
  // that cannot be read, or no Codex.
  "chatgpt-apps-on",
  "chatgpt-suggestions-on",
  "chatgpt-apps-exception",
  "codex-config-unreadable",
  "codex-absent",
  // product
  "not-installed",
  "running-not-active",
  "update-available",
  "never-checked",
  "update-state-invalid",
  "folder-refresh-needed",
  "not-active",
  "folder-newer",
  "revision-unknown",
  // Folder and Machine
  "foreign-entries",
  "top-level-unreadable",
  "not-hosted",
  "binding-absent",
  "handover-unreadable",
  "handover-changed",
  "machine-identity-changed",
  "entry-not-recorded",
  // tools
  "required-missing",
  "recommended-missing",
  "enabled-missing",
  "not-enabled",
  "not-offered",
  "version-unreadable",
  // gh signed in as the person while this Environment does not reach GitHub
  // over SSH as that account (decision F19, addendum 2026-10-19).
  "ssh-not-linked",
  // gh signed in, and GitHub refuses its requests until the account's rate
  // limit resets (#1223): nothing to sign in again, only to wait.
  "github-rate-limited",
  // The Organization's tools (decision F73).
  "organization-tool-missing",
  "organization-tool-below-minimum",
  "organization-tool-version-unreadable",
  "organization-tools-invalid",
  // Organizations
  "catalog-unreadable",
  "template-not-runtime",
  // Guest Modules (DEV-6694): one not here, which is a note (its home
  // Organization's repository is not readable here, or not installed yet),
  // and every inventory issue that implicates a guest slot, which quarantines
  // that slot: its declaration, an orphan database or a collision.
  "guest-module-absent",
  ...repositorySlotIssues,
  // A module of an installed Organization that is not here by intent (issue
  // #946), a note that never asks for attention: one the person's role or
  // GitHub access does not reach (`access`), and one whose slot names no
  // repository yet.
  "module-not-shared",
  "module-without-repository",
  // The synchronization of primary checkouts (decision F9's amendment of
  // 2026-10-24): no run recorded yet, a checkout left as it is, or one
  // GitHub refused, did not answer or failed for a day.
  "never-synced",
  ...syncBlockedReasons.map((reason) => `sync-${reason}` as const),
  "sync-denied",
  "sync-unavailable",
  "sync-failed",
  // Executor (decision F44): its state as `lazurio executor status` says it.
  "executor-not-installed",
  "executor-outdated",
  "executor-conflict",
  "executor-not-running",
  "executor-incomplete",
  // The person's brain (plan LZD-0033 R11a): as `lazurio brain status` reads
  // it; Machines' brain or a host before their handover is theirs.
  "brain-not-installed",
  "brain-adoptable",
  "brain-outdated",
  "brain-not-running",
  "brain-stopped",
  "brain-key",
  "brain-foreign",
  "brain-machines",
  "brain-waits-machines",
  "brain-keyword-only",
  // Modules: optional runtime secrets a module's app would start without
  // (decision F48); a note on an `ok` module, never a refusal.
  "runtime-secret-not-provided",
  // The GitHub sign-in pilot (decision F48).
  "github-pilot-unreadable",
  "github-not-signed-in",
  "github-sign-in-unreadable",
  "github-not-wired",
  "github-wiring-broken",
  "leftover-gh-sign-in",
  "leftover-git-credentials",
  "leftover-token-variable",
  "leftover-git-helper",
  "leftover-ssh-key",
  // Routes between Environments (root decision 0224, F70): the service not
  // declared by the handover, not asked (no --routes), or its own failure
  // named as such; a route the service gives that is not configured here
  // or that `ssh <id>` does not resolve to or reach (onboarding
  // incomplete); no route at all.
  "access-service-not-declared",
  "access-service-unreachable",
  "access-service-unavailable",
  "access-service-not-recognized",
  "access-service-malformed",
  "routes-not-tested",
  "route-not-configured",
  "route-unreached",
  "route-outdated",
  "no-routes",
] as const;
const catalogReasons: readonly (OrganizationReason | ModuleReason)[] = [
  "canonical-documents-required",
  "organization-conflict",
  "organization-not-executable",
  "template-not-runtime",
  "organization-changed",
  "organization-unavailable",
  "organization-duplicate",
  "declaration-conflict",
  "module-unavailable",
  "explicit-apps-required",
  "no-app",
  "default-app-invalid",
  ...checkoutReasons,
  ...preparationReasons,
  "runtime-secret-unavailable",
];
export const doctorReasons: readonly string[] = Object.freeze([
  ...new Set<string>([
    ...recoveryCodes,
    ...skipReasons,
    ...ownReasons,
    ...catalogReasons,
    ...codexAppServerReasons,
    ...environmentBrowserReasons,
    ...paymentCardsReasons,
    ...computerUseReasons,
  ]),
]);

export type DoctorCheck = Readonly<{
  id: DoctorCheckId;
  outcome: DoctorOutcome;
  reason?: string;
  context?: ErrorContext;
}>;

export type DoctorVerdict = "ok" | "attention" | "broken";

export type DoctorResult = Readonly<{
  kind: "doctor";
  verdict: DoctorVerdict;
  /** The Folder's language, for the human surface. */
  locale: "cs" | "en";
  checks: readonly DoctorCheck[];
}>;

// ---- Tier 1 -----------------------------------------------------------------

/** A name of the Folder's catalog (an Organization slug or directory, a module
 * id) in the one form doctor prints: an identifier, else `invalid`; `lazurio
 * organization list` shows the name itself. */
const namePattern = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const safeName = (value: string | null | undefined) =>
  value != null && namePattern.test(value) ? value : "invalid";

const oneOf =
  (...lists: readonly (readonly unknown[])[]) =>
  (value: unknown) =>
    lists.some((list) => list.includes(value));
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Doctor's context allowlist: recover's tier 1 (`contextRules`) and the few
 * keys doctor adds, each an enumerated value, a release, a count or a checked
 * identifier. Every other key and every value outside its rule is dropped: no
 * path, no message, no digest. */
export const doctorContextRules: Readonly<
  Record<string, (value: unknown) => boolean>
> = Object.freeze({
  ...contextRules,
  running: isReleaseVersion,
  tool: oneOf(
    toolCatalog.map((entry) => entry.name),
    organizationToolIds,
  ),
  // An Organization tool's declared minimum (decision F73).
  minimum: (value: unknown) =>
    typeof value === "string" && toolMinimumPattern.test(value),
  tier: oneOf(["required", "recommended", "optional"]),
  // Numeric segments only: a tool prints its version line itself, and a
  // suffix (`-beta`, `+build`, or any word) is free text; it is omitted.
  toolVersion: (value: unknown) =>
    typeof value === "string" && /^[0-9]{1,6}(\.[0-9]{1,6}){0,3}$/.test(value),
  // The running Codex app-server's version and the CLI's, as Codex reports
  // them (`codex-app-server` `app-server-outdated`, issue #173).
  appServerVersion: isCodexVersion,
  cliVersion: isCodexVersion,
  // Which of the Environment browser's units a finding is about (F38).
  unit: oneOf(browserUnits),
  // Whom the Environment browser's github.com sign-in names (#504): a
  // GitHub login, a public name, never a cookie's value.
  github: isGithubLogin,
  // Executor's service and the agents' MCP server `executor` (F44).
  executorService: oneOf([
    "running",
    "stopped",
    "failed",
    "missing",
    "other",
    "unknown",
  ] satisfies ExecutorService[]),
  // ChatGPT's apps: whether they are allowed, who decided, how Codex has
  // them and how many apps the person turned on by name.
  chatgptApps: oneOf(["allowed", "not-allowed"]),
  decidedBy: oneOf(["organization", "person"]),
  codexApps: oneOf(["on", "off", "unreadable", "absent"]),
  codexSuggestions: oneOf(["on", "off"]),
  exceptions: count,
  codexMcp: oneOf(agentRegistrations),
  claudeMcp: oneOf(agentRegistrations),
  // The GitHub sign-in pilot (decision F48): which part of its wiring, which
  // token variable is left.
  wiring: oneOf(["gh", "git"]),
  variable: oneOf(tokenVariableNames),
  signIn: oneOf(["signed-in", "signed-out", "unknown"]),
  ssh: oneOf(["linked", "not-linked", "unknown"]),
  organization: (value: unknown) =>
    typeof value === "string" && namePattern.test(value),
  // A guest Module's home Organization (DEV-6694), a GitHub login.
  homeOrganization: isGithubLogin,
  // Why a module is not shared with the person (issue #946): its slot is for
  // the Organization Admin only, or GitHub refused this identity its
  // repository (or ended its access).
  access: oneOf(["restricted", "repository-denied"]),
  module: (value: unknown) =>
    typeof value === "string" && namePattern.test(value),
  // A route between Environments (F70): its Environment id, why a try
  // failed, when it was tried, how many routes there are.
  environment: isEnvironmentId,
  cause: oneOf(routeCauses),
  at: (value: unknown) => utcInstant(value) !== null,
  routes: count,
  state: oneOf(organizationRootStates),
  preset: oneOf(presetNames),
  machineKind: oneOf(["workstation", "personal-vm", "workspace-vm"]),
  answer: oneOf(["normal", "recovery", "none", "unexpected"]),
  organizations: count,
  modules: count,
  // Declared runtime secrets (decision F48): their names, never a value,
  // and the one reason the catalog knows without the vault.
  secrets: (value: unknown) =>
    typeof value === "string" &&
    value.length <= 512 &&
    /^[A-Z][A-Z0-9_]*(,[A-Z][A-Z0-9_]*)*$/.test(value),
  secretReason: oneOf(runtimeSecretReasons),
  // How old the browser's running build is (F38's addendum of 2026-12-29).
  days: count,
  // The Environment browser's card setting (F39's addendum of 2026-11-15):
  // who holds it, or why it could not be read.
  cardControl: oneOf([
    "not_controllable",
    "controlled_by_other_extensions",
    "controllable_by_this_extension",
    "controlled_by_this_extension",
  ]),
  cardCause: oneOf(paymentCardsCauses),
  // A hosted Folder's foreign top-level entries (decision F10's addendum of
  // 2026-11-03): how many, and the first one's name when it is a plain name.
  entries: count,
  entry: (value: unknown) =>
    typeof value === "string" &&
    value.length <= 255 &&
    value !== "." &&
    value !== ".." &&
    /^[A-Za-z0-9._@+-]+$/.test(value),
  // A refused file or directory of the operator's checkout (decision F23):
  // relative to its module or Organization (`.` for the directory itself), or
  // `~/…`; never absolute, never `..`.
  file: (value: unknown) =>
    value === "." ||
    (typeof value === "string" &&
      value.length <= 512 &&
      /^(~\/)?[A-Za-z0-9._@+-]+(\/[A-Za-z0-9._@+-]+)*$/.test(value) &&
      !value.split("/").some((segment) => segment === ".." || segment === ".")),
});

const doctorContext = (context: ErrorContext): ErrorContext =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(context).filter(
        ([key, value]) =>
          Object.hasOwn(doctorContextRules, key) &&
          (doctorContextRules[key] as (value: unknown) => boolean)(value),
      ),
    ),
  );

function check(
  id: DoctorCheckId,
  outcome: DoctorOutcome,
  reason?: string,
  context: ErrorContext = {},
): DoctorCheck {
  const kept = doctorContext(context);
  return Object.freeze({
    id,
    outcome,
    ...(reason === undefined ? {} : { reason }),
    ...(Object.keys(kept).length === 0 ? {} : { context: kept }),
  });
}

// ---- Mapping the readers ----------------------------------------------------

/** A check of `collectRecovery` under doctor's id: failed is `fail`. */
function fromRecovery(
  id: DoctorCheckId,
  checks: readonly RecoveryCheck[],
  from: RecoveryCheckId,
  extra: ErrorContext = {},
): DoctorCheck {
  const found = checks.find((entry) => entry.id === from);
  if (found === undefined) return check(id, "skipped", "internal");
  switch (found.outcome) {
    case "ok":
      return check(id, "ok", undefined, { ...found.context, ...extra });
    case "failed":
      return check(id, "fail", found.code, { ...found.context, ...extra });
    case "skipped":
      return check(id, "skipped", found.reason, extra);
  }
}

const answerOf = (answer: HealthAnswer | null) =>
  answer === null
    ? {}
    : {
        answer: {
          version: "normal",
          recovery: "recovery",
          none: "none",
          unexpected: "unexpected",
        }[answer.kind],
      };

function productChecks(
  identity: RecoveryEnvironment["identity"],
  status: UpdateStatus | null,
  folder: Awaited<ReturnType<typeof observeFolder>>,
  hasFolder: boolean,
): readonly [DoctorCheck, DoctorCheck, DoctorCheck, DoctorCheck] {
  const running = identity.version;
  const active = status?.active ?? null;
  const version =
    status === null
      ? check("product-version", "skipped", "internal")
      : active === null
        ? check("product-version", "warn", "not-installed", { running })
        : active === running
          ? check("product-version", "ok", undefined, { version: running })
          : check("product-version", "warn", "running-not-active", {
              running,
              active,
            });
  const available =
    status === null
      ? check("update-available", "skipped", "internal")
      : status.stateInvalid !== null
        ? check("update-available", "skipped", "update-state-invalid")
        : active === null
          ? check("update-available", "skipped", "not-installed")
          : status.lastCheck === null
            ? check("update-available", "skipped", "never-checked")
            : status.updateAvailable
              ? check("update-available", "warn", "update-available", {
                  active,
                  latest: status.lastCheck.latest,
                })
              : check("update-available", "ok", undefined, {
                  latest: status.lastCheck.latest,
                });
  // Only the active executable knows the template revision the refresh
  // would render (readStatus).
  const refresh = !hasFolder
    ? check("folder-refresh", "skipped", "no-folder")
    : status === null
      ? check("folder-refresh", "skipped", "internal")
      : active !== running
        ? check("folder-refresh", "skipped", "not-active")
        : status.folderRefresh !== null
          ? check("folder-refresh", "warn", "folder-refresh-needed", {
              recorded: status.folderRefresh.recorded,
              product: status.folderRefresh.product,
            })
          : check("folder-refresh", "ok");
  // An older Folder is the refresh above; a newer or unknown one is this.
  const facts = folder.facts;
  const revisions =
    facts === null
      ? {}
      : {
          recorded: facts.recordedTemplateRevision,
          product: facts.productTemplateRevision,
        };
  const template =
    facts === null
      ? check(
          "template-revision",
          "skipped",
          hasFolder ? "folder-state-unreadable" : "no-folder",
        )
      : !isTemplateRevision(facts.recordedTemplateRevision)
        ? check("template-revision", "warn", "revision-unknown", revisions)
        : isOlderTemplateRevision(
              facts.productTemplateRevision,
              facts.recordedTemplateRevision,
            )
          ? check("template-revision", "warn", "folder-newer", revisions)
          : check("template-revision", "ok", undefined, revisions);
  return [version, available, refresh, template];
}

/** A hosted Folder's top-level entries that the Folder does not own
 * (decision F10's addendum of 2026-11-03): they no longer stop a refresh,
 * so doctor names them and `warn`s, because work products belong in
 * `~/Documents/<task>/`. A top level that cannot be listed `warn`s as
 * unknown. A workstation Folder keeps the person's own files and is `ok`;
 * a Folder whose state cannot be read is reported by `folder-state`. */
function topLevelCheck(
  status: UpdateStatus | null,
  hasFolder: boolean,
): DoctorCheck {
  if (!hasFolder) return check("folder-top-level", "skipped", "no-folder");
  if (status === null) return check("folder-top-level", "skipped", "internal");
  const foreign = status.folderForeignEntries;
  if (foreign === undefined) return check("folder-top-level", "ok");
  // A top level that could not be listed is unknown, never `ok` (Pablo's
  // review of #817).
  if ("unreadable" in foreign)
    return check("folder-top-level", "warn", "top-level-unreadable");
  return check("folder-top-level", "warn", "foreign-entries", {
    entries: foreign.entries.length,
    ...(foreign.entries[0] === undefined ? {} : { entry: foreign.entries[0] }),
  });
}

type Handover = Awaited<ReturnType<RecoveryEnvironment["machineContext"]>>;

/** The binding the Folder recorded against the one the live handover
 * projects: the identity first (another Machine), then the document digest
 * (a rewritten handover `machine folder-refresh` records). An identity that
 * differs only by the one correction the refresh records
 * (`ownerOrganizationCorrection`) is the same Machine, so the digest decides.
 * Only the enumerated reason is reported, never a digest. */
function bindingChecks(
  folder: Awaited<ReturnType<typeof observeFolder>>,
  handover: Handover,
  hostedUnreadable: boolean,
): DoctorCheck[] {
  const preferences = folder.preferences;
  if (preferences === null)
    return [
      // No Folder because the hosted context could not be read (#83): said,
      // not skipped as if this were a workstation.
      hostedUnreadable
        ? check("machine-binding", "warn", "handover-unreadable")
        : check("machine-binding", "skipped", "no-folder"),
      check("machine-entry", "skipped", "no-folder"),
    ];
  const recorded = preferences.machine;
  let live: ReturnType<typeof machineBinding> | null = null;
  let unreadable = false;
  if (handover !== null)
    try {
      live = machineBinding(handover.context, handover.digest);
    } catch {
      unreadable = true;
    }
  const binding =
    recorded === null
      ? live === null && !unreadable
        ? check("machine-binding", "skipped", "not-hosted")
        : check("machine-binding", "warn", "binding-absent")
      : live === null
        ? check("machine-binding", "warn", "handover-unreadable")
        : !sameMachine(recorded, live) &&
            (handover === null ||
              ownerOrganizationCorrection(
                recorded,
                live,
                ownerOrganizationKey(handover.context),
              ) === null)
          ? check("machine-binding", "warn", "machine-identity-changed")
          : recorded.contextDigest !== live.contextDigest
            ? check("machine-binding", "warn", "handover-changed")
            : check("machine-binding", "ok", undefined, {
                machineKind: recorded.kind,
              });
  const hosted = hostedEnvironment(preferences.preset.name);
  const entry =
    !hosted || recorded === null
      ? check("machine-entry", "skipped", "not-hosted")
      : recorded.entry === undefined
        ? check("machine-entry", "warn", "entry-not-recorded")
        : check("machine-entry", "ok");
  return [binding, entry];
}

type ToolRow = Readonly<{
  name: string;
  tier: ToolTier;
  enabled: boolean;
  installed: boolean;
  version?: string | undefined;
  versionError?: string | undefined;
  signIn?: ToolSignIn | undefined;
  /** Whether Lazurio sets the tool up in this Environment (the catalog's
   * `offered`): the Environment vault only in a Remote Environment on
   * Linux (decision F43). */
  offered: boolean;
}>;

/** A tool's check. `ownGithub`: the Environment signs in to GitHub as its
 * person (the preset's own sign-in, or no Folder: a computer), where gh is
 * ready only when this Environment reaches GitHub over SSH as the signed-in
 * account (decision F19, addendum 2026-10-19, #515): a signed-in gh whose
 * proof failed needs attention. A Team's or a persona's GitHub is not the
 * person's, and an SSH state that could not be read stays a fact. */
function toolCheck(tool: ToolRow, ownGithub: boolean): DoctorCheck {
  const context: ErrorContext = {
    tool: tool.name,
    tier: tool.tier,
    ...(tool.version === undefined ? {} : { toolVersion: tool.version }),
    ...(tool.signIn === undefined ? {} : { signIn: tool.signIn.state }),
    ...(tool.signIn?.ssh === undefined ? {} : { ssh: tool.signIn.ssh.state }),
  };
  if (!tool.installed) {
    // A tool this Environment is not offered is not missing.
    if (!tool.offered) return check("tool", "skipped", "not-offered", context);
    if (tool.tier === "required")
      return check("tool", "fail", "required-missing", context);
    if (tool.tier === "recommended")
      return check("tool", "warn", "recommended-missing", context);
    return tool.enabled
      ? check("tool", "warn", "enabled-missing", context)
      : check("tool", "skipped", "not-enabled", context);
  }
  if (tool.versionError !== undefined)
    return check("tool", "warn", "version-unreadable", context);
  if (
    ownGithub &&
    tool.signIn?.state === "signed-in" &&
    tool.signIn.ssh?.state === "not-linked"
  )
    return check("tool", "warn", "ssh-not-linked", context);
  if (
    tool.name === "gh" &&
    tool.signIn?.state === "signed-in" &&
    tool.signIn.limit !== undefined
  )
    return check("tool", "warn", "github-rate-limited", context);
  return check("tool", "ok", undefined, context);
}

/** The Folder's tool selection under its read lock (`toolsOverview`), only
 * where the Folder's state is recognized: taking the lock of a state without
 * one would create it. Otherwise `toolsStatus` over the catalog's tiers, with
 * the selection the Folder recorded when it can be read at all. */
async function toolRows(
  folder: Awaited<ReturnType<typeof observeFolder>>,
  directory: string | undefined,
  tools: ToolsEnvironment,
  signIn: boolean,
): Promise<readonly ToolRow[]> {
  if (directory !== undefined && folder.check.outcome === "ok")
    try {
      return (await toolsOverview(directory, tools, { signIn })).tools;
    } catch {}
  const enabled =
    folder.preferences === null ? [] : enabledTools(folder.preferences);
  // Without a readable selection: offered as the recorded preset and profile
  // say, and only what is offered everywhere without one.
  const preferences = folder.preferences;
  const offered = (entry: ActivatableTool) =>
    preferences === null
      ? entry.activation.offered === undefined
      : toolOffered(
          entry,
          toolEnvironmentOf(preferences.preset.name, preferences.profile),
        );
  const catalog = activatableTools();
  const status = await toolsStatus({ ...tools, catalog });
  const signIns = signIn
    ? await toolsSignIn(
        catalog.map((entry, index) => ({
          probe: entry.signInProbe,
          status: status.tools[index] as (typeof status.tools)[number],
        })),
        tools,
      )
    : undefined;
  return catalog.map((entry, index) => {
    const live = status.tools[index];
    return {
      name: entry.name,
      tier: entry.activation.tier,
      enabled:
        entry.activation.tier === "required" || enabled.includes(entry.name),
      installed: live?.installed ?? false,
      version: live?.version,
      versionError: live?.versionError,
      signIn: signIns?.[index],
      offered: offered(entry),
    };
  });
}

/** The tools the Environment's Organization declares (decision F73), each
 * a check: `ok` at its minimum, a warning when missing or below, which the
 * next `lazurio update` provisions. Nothing where no Organization governs
 * the Environment or it declares none, or where its root cannot be read
 * (the Organization's own check names that); an invalid declaration is one
 * warning. Read only: doctor installs nothing. */
async function organizationToolChecks(
  folder: string,
  preferences: Parameters<typeof declaredToolsOf>[1],
  tools: ToolsEnvironment,
): Promise<DoctorCheck[]> {
  const declared = await declaredToolsOf(
    folder,
    preferences,
    operatorGit(tools),
  );
  if (declared.kind === "not-run")
    return declared.reason === "settings-invalid"
      ? [check("organization-tool", "warn", "organization-tools-invalid")]
      : [];
  const states = await organizationToolsState({
    tools: declared.tools,
    path: tools.path,
    home: tools.home,
    xdg: tools.xdg,
    platform: tools.platform,
    run: tools.run,
  });
  return states.map((entry) => {
    const context = {
      tool: entry.tool,
      minimum: entry.minimum,
      ...(entry.version === undefined
        ? {}
        : { toolVersion: entry.version.split(/[-+]/, 1)[0] }),
    };
    return entry.state === "ok"
      ? check("organization-tool", "ok", undefined, context)
      : check(
          "organization-tool",
          "warn",
          `organization-tool-${entry.state}`,
          context,
        );
  });
}

// Declared runtime secrets in a check's context: their names and the one
// reason the catalog gives them all (decision F48).
const secretContext = (
  secrets: readonly RuntimeSecretFinding[],
): ErrorContext =>
  secrets.length === 0
    ? {}
    : {
        secrets: secrets.map((entry) => entry.name).join(","),
        secretReason: (secrets[0] as RuntimeSecretFinding).reason,
      };

/** Whether GitHub refused this Environment's identity the repository of a
 * declared module, by Organization directory and slot path: content
 * installation's `denied` outcomes, or the synchronization record's quiet
 * `absent` answers (`deniedBySync`). */
export type RepositoryDenied = (directory: string, path: string) => boolean;

/** The modules the last synchronization could not clone because GitHub
 * refused this identity (`repository-denied`), or removed because access
 * ended (`access-ended`, decision F72). */
export function deniedBySync(
  entries: readonly SyncEntry[] | null,
): RepositoryDenied {
  const denied = new Set(
    (entries ?? [])
      .filter(
        (entry) =>
          entry.kind === "module" &&
          entry.result === "absent" &&
          (entry.reason === "repository-denied" ||
            entry.reason === "access-ended"),
      )
      .map((entry) => `${entry.root}\0${entry.path}`),
  );
  return (directory, path) =>
    denied.has(`${join("organizations", directory)}\0${path}`);
}

/** The Organizations and modules of a catalog as doctor checks; content
 * installation ends an Organization's install with the same checks. A module
 * that is not here by intent (issue #946) is a note, never a warning: its
 * slot is for the Organization Admin only, GitHub refuses this identity its
 * repository, or its slot names no repository. A module the person should
 * have and does not (not synchronized yet, a failed clone or preparation, an
 * unknown state) still asks for attention. */
export function catalogChecks(
  catalog: Catalog | "unreadable" | null,
  denied: RepositoryDenied = () => false,
): DoctorCheck[] {
  if (catalog === null) return [check("catalog", "skipped", "no-folder")];
  if (catalog === "unreadable")
    return [check("catalog", "warn", "catalog-unreadable")];
  const checks: DoctorCheck[] = [
    check("catalog", "ok", undefined, {
      organizations: catalog.organizations.length,
      modules: catalog.organizations.reduce(
        (sum, entry) => sum + entry.modules.length,
        0,
      ),
    }),
  ];
  for (const entry of catalog.organizations) {
    const organization = safeName(entry.organization ?? entry.directory);
    const context = {
      organization,
      ...(entry.state === null ? {} : { state: entry.state }),
    };
    checks.push(
      entry.executable
        ? check("organization", "ok", undefined, context)
        : entry.reason === "template-not-runtime"
          ? check("organization", "skipped", entry.reason, context)
          : check(
              "organization",
              "warn",
              entry.reason ?? "organization-not-executable",
              entry.file === undefined
                ? context
                : { ...context, file: entry.file },
            ),
    );
    for (const module of entry.modules) {
      const named = { organization, module: safeName(module.module) };
      const unshared =
        module.absent !== true ||
        module.reason !== "module-unavailable" ||
        // An access declaration that cannot be classified asks for attention
        // whatever GitHub answered (installation blocks it for every role).
        module.absence === "access-unknown"
          ? undefined
          : module.absence === "restricted"
            ? "restricted"
            : denied(entry.directory, module.path)
              ? "repository-denied"
              : module.absence;
      if (unshared !== undefined) {
        checks.push(
          unshared === "no-repository"
            ? check("module", "skipped", "module-without-repository", named)
            : check("module", "skipped", "module-not-shared", {
                ...named,
                access: unshared,
              }),
        );
        continue;
      }
      checks.push(
        module.executable
          ? module.secretsNotProvided?.length
            ? check("module", "ok", "runtime-secret-not-provided", {
                ...named,
                ...secretContext(module.secretsNotProvided),
              })
            : check("module", "ok", undefined, named)
          : check(
              "module",
              "warn",
              module.reason ?? "organization-not-executable",
              {
                ...named,
                ...(module.file === undefined ? {} : { file: module.file }),
                ...secretContext(module.secrets ?? []),
              },
            ),
      );
    }
    // A guest Module is never run here: one checked out is ok, one that is
    // not is a note and never asks for attention; a guest slot whose
    // declaration is invalid asks for it once per issue (DEV-6694).
    for (const guest of entry.guests ?? [])
      checks.push(
        check(
          "guest-module",
          guest.checkedOut ? "ok" : "skipped",
          guest.checkedOut ? undefined : "guest-module-absent",
          {
            organization,
            module: safeName(guest.module),
            homeOrganization: guest.homeOrganization,
          },
        ),
      );
    for (const issue of entry.guestIssues ?? [])
      checks.push(check("guest-module", "warn", issue, { organization }));
  }
  return checks;
}

/** The last synchronization of the Folder's primary checkouts (decision F9's
 * amendment of 2026-10-24), as recorded beside the content lock: a warning
 * per blocked checkout and per one GitHub refused, did not answer or failed
 * for a day (`syncFindings`), with its Organization and its path in it; a
 * checkout that is only behind is none, the next sweep fast-forwards it. */
export function syncChecks(
  entries: readonly SyncEntry[] | null,
  hasFolder: boolean,
  now: Date,
): DoctorCheck[] {
  if (!hasFolder) return [check("content-sync", "skipped", "no-folder")];
  if (entries === null)
    return [check("content-sync", "skipped", "never-synced")];
  const findings = syncFindings(entries, now);
  if (findings.length === 0)
    return [
      check("content-sync", "ok", undefined, {
        organizations: new Set(
          entries.map((entry) => entry.organization.toLowerCase()),
        ).size,
      }),
    ];
  return findings.map((entry) =>
    check(
      "content-sync",
      "warn",
      entry.result === "blocked"
        ? `sync-${entry.reason ?? "unexpected-checkout"}`
        : `sync-${entry.result}`,
      {
        organization: safeName(entry.organization),
        file: entry.path === "." ? "." : entry.path,
      },
    ),
  );
}

// ---- The use case -----------------------------------------------------------

export type DoctorEnvironment = RecoveryEnvironment &
  Readonly<{
    /** The PATH, home and runner the tools are looked up with. */
    tools: ToolsEnvironment;
    /** Run each installed tool's sign-in probe: it may contact the tool's
     * provider, so only on an explicit request. */
    signIn?: boolean | undefined;
    /** Tests only: the loopback probes of the Environment browser (F38). */
    fetch?: ((url: string, init: RequestInit) => Promise<Response>) | undefined;
    /** Tests only: where Executor is read (F44); this process's otherwise. */
    executor?: ExecutorHost | undefined;
    /** Tests only: where the person's brain is read (plan LZD-0033 R11a);
     * this process's otherwise. */
    brain?:
      | (BrainHost & Readonly<{ http: BrainHttp; base?: string }>)
      | undefined;
    /** Ask the access service for this Environment's targets and try each
     * route (`testRoutes`, `ssh <id> true` bound to it): it contacts the service
     * and the targets, so only on an explicit request (F70). */
    routes?: boolean | undefined;
    /** Tests only: the access service, instead of the handover's. */
    accessService?: AccessServiceLocation | null | undefined;
  }>;

/** What the route checks are made of (F70); read by `observeRoutes`. */
export type RouteFacts = Readonly<{
  /** A hosted Environment with a readable handover. */
  hosted: boolean;
  /** The handover declares the home access service. */
  declared: boolean;
  /** `--routes`: the service was asked and the routes tried. */
  tested: boolean;
  /** The service's answer, when it was asked. */
  targets: TargetsAnswer | null;
  /** The routes this Environment should have now: the service's targets
   * when it answered, with the handover's own routes under ids it did not
   * give; else (no declared service) the handover's assigned Work
   * Environments; while a declared service does not answer, the handover's
   * own routes under ids no unexpired service route holds. */
  expected: readonly EnvironmentRoute[];
  /** The routes the managed config records now, in full. */
  configured: readonly EnvironmentRoute[];
  /** Each route tried, when `tested`. */
  tests: readonly RouteTest[];
}>;

// A configured route is the expected one only when everything an `ssh`
// depends on is the same: host, account and the set of pinned keys. A route
// written before the service moved a host or rotated a key may still
// connect, to the old endpoint, and is not the current route.
const sameRoute = (a: EnvironmentRoute, b: EnvironmentRoute) =>
  a.host === b.host &&
  a.user === b.user &&
  a.hostKeys.length === b.hostKeys.length &&
  a.hostKeys.every((key) =>
    b.hostKeys.some(
      (other) => other.type === key.type && other.key === key.key,
    ),
  );

/** How each expected route stands in the managed config: the same route
 * (to be tried), missing, or another route under the same id. */
export function routeStanding(
  expected: EnvironmentRoute,
  configured: readonly EnvironmentRoute[],
): "current" | "missing" | "outdated" {
  const found = configured.find(
    (route) => route.environment === expected.environment,
  );
  return found === undefined
    ? "missing"
    : sameRoute(found, expected)
      ? "current"
      : "outdated";
}

/** The routes between Environments, plainly: the service's own state, then
 * one check per route this Environment should have. A service that does not
 * answer is reported as exactly that and nothing else is blamed. Every
 * expected route must be configured exactly as expected and reached; one
 * that is missing, outdated or unreached needs attention, as an incomplete
 * onboarding does (never `fail`: the Environment works, only that route does
 * not). A configured route nobody expects is never tried. */
export function routeChecks(facts: RouteFacts): DoctorCheck[] {
  if (!facts.hosted) return [check("access-service", "skipped", "not-hosted")];
  const each = (expected: EnvironmentRoute): DoctorCheck => {
    const environment = expected.environment;
    const standing = routeStanding(expected, facts.configured);
    if (standing !== "current")
      return check(
        "environment-route",
        "warn",
        standing === "missing" ? "route-not-configured" : "route-outdated",
        { environment },
      );
    const test = facts.tests.find((entry) => entry.environment === environment);
    if (test === undefined)
      return check("environment-route", "skipped", "routes-not-tested", {
        environment,
      });
    return test.result === "reached"
      ? check("environment-route", "ok", undefined, {
          environment,
          at: test.at,
        })
      : check("environment-route", "warn", "route-unreached", {
          environment,
          cause: test.cause,
          at: test.at,
        });
  };
  const untested = (count: number) =>
    count === 0
      ? []
      : [
          check("environment-route", "skipped", "routes-not-tested", {
            routes: count,
          }),
        ];
  if (!facts.declared)
    return [
      check("access-service", "skipped", "access-service-not-declared"),
      ...(facts.tested
        ? facts.expected.map(each)
        : untested(facts.expected.length)),
    ];
  if (!facts.tested || facts.targets === null)
    return [
      check("access-service", "skipped", "routes-not-tested"),
      ...untested(facts.configured.length),
    ];
  // The service's own routes are not blamed while it does not answer; the
  // handover's own routes (a Work Environment's assigned peers, decision
  // F70's addendum of 2026-11-24) never depended on it and are checked.
  if (facts.targets.kind !== "answered")
    return [
      check("access-service", "warn", `access-service-${facts.targets.kind}`),
      ...facts.expected.map(each),
    ];
  return [
    check("access-service", "ok", undefined, {
      routes: facts.expected.length,
    }),
    ...(facts.expected.length === 0
      ? [check("environment-route", "skipped", "no-routes")]
      : facts.expected.map(each)),
  ];
}

export type RouteObservation = Readonly<{
  /** The operator's home; undefined: not hosted here. */
  home: string | undefined;
  uid: number | undefined;
  /** The live handover's binding; null: none readable. */
  machine: MachineBinding | null;
  /** Tests only: the access service, instead of the handover's. */
  service?: AccessServiceLocation | null | undefined;
  /** `--routes`. */
  routes: boolean;
  fetch?: AccessServiceFetch | undefined;
  run: ToolRunner;
  now: () => number;
}>;

/** Reads the route facts (F70): only the managed config and the handover
 * without `--routes`; with it, one `GET /v1/targets` and one try of each
 * expected route that is configured as expected (`testRoutes`: what
 * `ssh <id>` resolves to, then that exact route). Never writes. */
// While the service does not answer, an unexpired route it gave earlier
// keeps its id (`pruneEnvironmentRoutes`), so the handover's own route under
// that id is not the one expected.
function ownWithoutService(
  own: readonly EnvironmentRoute[] | undefined,
  configured: readonly EnvironmentRoute[],
  now: number,
): readonly EnvironmentRoute[] {
  const held = new Set(
    configured
      .filter((route) => {
        const until =
          route.validUntil === undefined ? null : utcInstant(route.validUntil);
        return until !== null && until > now;
      })
      .map((route) => route.environment),
  );
  return (own ?? []).filter((route) => !held.has(route.environment));
}

export async function observeRoutes(
  input: RouteObservation,
): Promise<RouteFacts> {
  const { home, machine } = input;
  const hosted = machine !== null && home !== undefined;
  const service =
    input.service !== undefined ? input.service : declaredServiceOf(machine);
  const configured =
    home === undefined || !hosted
      ? []
      : await recordedRoutes({ home, uid: input.uid });
  const tested = hosted && input.routes;
  const targets =
    tested && service !== null
      ? await askTargets(service, input.now, input.fetch)
      : null;
  const expected: readonly EnvironmentRoute[] = !hosted
    ? []
    : service === null
      ? handoverRoutes(machine)
      : targets?.kind === "answered"
        ? withOwnRoutes(targets.targets, service.own)
        : ownWithoutService(service.own, configured, input.now());
  // Each route is tried as the expected route it was compared as, so a
  // replacement written meanwhile never lends it its result.
  const toTry = expected.filter(
    (route) => routeStanding(route, configured) === "current",
  );
  const tests =
    tested && home !== undefined
      ? await testRoutes(toTry, home, input.run, input.now)
      : [];
  return {
    hosted,
    declared: service !== null,
    tested,
    targets,
    expected,
    configured,
    tests,
  };
}

/** Executor as `lazurio executor status` reads it (decision F44): `ok`
 * running, `warn` with its state otherwise, `skipped` where it is not
 * offered. Never `fail`: without Executor an Environment loses its direct
 * Integrations, not its work, and a release that adds Executor must not turn
 * every Environment broken before its Launchpad set it up. */
async function executorCheck(host: ExecutorHost): Promise<DoctorCheck> {
  const status = await executorStatus(host).catch(() => null);
  if (status === null) return check("executor", "skipped", "internal");
  if (status.state === "unsupported")
    return check(
      "executor",
      "skipped",
      status.reason === "handover-unreadable"
        ? "handover-unreadable"
        : "not-offered",
    );
  const context: ErrorContext = {
    tool: executorToolName,
    ...(status.installed === null ? {} : { toolVersion: status.installed }),
    executorService: status.service,
    codexMcp: status.agents.codex,
    claudeMcp: status.agents.claude,
  };
  return status.state === "running"
    ? check("executor", "ok", undefined, context)
    : check("executor", "warn", `executor-${status.state}`, context);
}

/** The person's brain as `lazurio brain status` reads it (plan LZD-0033
 * R11a): `ok` running the pin with every key Lazurio handed over working,
 * `warn` otherwise, `skipped` where it is not offered, where Machines run it
 * or have not handed it over yet. Never `fail`: without the brain the agents
 * lose their memory, not their work. It reads the handed-over keys only,
 * never the brain's owner credential, and changes nothing. */
async function brainCheck(
  host: BrainHost & Readonly<{ http: BrainHttp; base?: string }>,
): Promise<DoctorCheck> {
  const status = await brainStatus(host).catch(() => null);
  if (status === null) return check("brain", "skipped", "internal");
  if (status.state === "unsupported")
    return check(
      "brain",
      "skipped",
      status.reason === "handover-unreadable"
        ? "handover-unreadable"
        : "not-offered",
    );
  // The numeric part only: a fork release's suffix (`-lazurio.2`) is free
  // text the context does not carry, as for Organization tools.
  const context: ErrorContext =
    status.running === null
      ? {}
      : { toolVersion: status.running.split(/[-+]/, 1)[0] ?? status.running };
  if (!status.handover)
    return check("brain", "skipped", "brain-waits-machines", context);
  if (status.state === "machines")
    return check("brain", "skipped", "brain-machines", context);
  if (moveKeepsDown(await readBrainState(host.paths)))
    return check("brain", "warn", "brain-stopped", context);
  if (status.state !== "running")
    return check("brain", "warn", `brain-${status.state}`, context);
  for (const path of [
    host.paths.launchpadKey,
    host.paths.executorKey,
    host.paths.probeKey,
  ]) {
    let token: unknown;
    try {
      token = (JSON.parse(await readFile(path, "utf8")) as { token?: unknown })
        .token;
    } catch {
      token = undefined;
    }
    if (
      typeof token !== "string" ||
      !(await keyWorks(host.http, host.base ?? brainUrl, token))
    )
      return check("brain", "warn", "brain-key", context);
  }
  // Search by meaning (decided 2026-11-18): without the model the memory
  // still answers, by words only, and the person should know.
  if (status.meaning !== "on")
    return check("brain", "warn", "brain-keyword-only", context);
  return check("brain", "ok", undefined, context);
}

/** ChatGPT's apps (decision F42's addendum of 2026-10-27): `ok` where they
 * are allowed or Codex has them and its suggestions off; `warn` where they
 * are not allowed and Codex still has them, or its suggestions of plugins,
 * on (`lazurio integrations chatgpt-apps apply`
 * converges it, and so does the Launchpad's start), where the person turned
 * an app on by name (Lazurio never changes that), or where the
 * configuration cannot be read; `skipped` on the person's own computer and
 * without Codex. Never `fail`: the agents keep working either way. */
export function chatgptAppsCheck(
  preferences: FolderPreferences | null,
  facts: CodexAppsFacts | null,
): DoctorCheck {
  if (preferences === null || !codexKeptHere(preferences.preset.name))
    return check("chatgpt-apps", "skipped", "not-hosted");
  const policy = chatgptAppsPolicyOf(
    preferences.preset.name,
    folderOrganizationSettings(preferences),
    personalChatgptApps(preferences),
  );
  const context: ErrorContext = {
    chatgptApps: policy.allowed ? "allowed" : "not-allowed",
    decidedBy: policy.source,
    ...(facts === null ? {} : { codexApps: facts.state }),
    ...(facts?.state === "on" || facts?.state === "off"
      ? { codexSuggestions: facts.suggestions }
      : {}),
    ...(facts?.state === "off" ? { exceptions: facts.exceptions.length } : {}),
  };
  if (facts === null || facts.state === "absent")
    return check("chatgpt-apps", "skipped", "codex-absent", context);
  if (policy.allowed) return check("chatgpt-apps", "ok", undefined, context);
  if (facts.state === "unreadable")
    return check("chatgpt-apps", "warn", "codex-config-unreadable", context);
  if (facts.state === "on")
    return check("chatgpt-apps", "warn", "chatgpt-apps-on", context);
  if (facts.suggestions === "on")
    return check("chatgpt-apps", "warn", "chatgpt-suggestions-on", context);
  return facts.exceptions.length > 0
    ? check("chatgpt-apps", "warn", "chatgpt-apps-exception", context)
    : check("chatgpt-apps", "ok", undefined, context);
}

/** The GitHub sign-in pilot (decision F48), only while it is on: the shared
 * App sign-in, the wiring of gh and Git, and every account-wide
 * credential left in the Environment (the SSH probe only with `--sign-in`).
 * Never `fail`: the pilot is opt-in and its gaps leave the Environment
 * working; nothing at all is added where the pilot is off. */
export function githubChecks(status: GithubStatus | null): DoctorCheck[] {
  if (status === null || status.state === "off") return [];
  if (status.state === "unreadable")
    return [check("github-sign-in", "warn", "github-pilot-unreadable")];
  const checks: DoctorCheck[] = (
    status.application === null ? [] : [status.application]
  ).map((entry) => {
    const organization = safeName(entry.login);
    return entry.signIn.state === "signed-in"
      ? check("github-sign-in", "ok", undefined, {
          organization,
          signIn: "signed-in",
        })
      : check(
          "github-sign-in",
          "warn",
          entry.signIn.state === "unreadable"
            ? "github-sign-in-unreadable"
            : "github-not-signed-in",
          {
            organization,
            signIn:
              entry.signIn.state === "unreadable" ? "unknown" : "signed-out",
          },
        );
  });
  const wiring = status.wiring;
  if (wiring === null || wiring.state === "not-wired")
    checks.push(check("github-sign-in", "warn", "github-not-wired"));
  else if (wiring.state === "broken")
    for (const part of ["gh", "git"] as const)
      if (wiring[part] === "broken")
        checks.push(
          check("github-sign-in", "warn", "github-wiring-broken", {
            wiring: part,
          }),
        );
  if (status.leftovers.length === 0)
    checks.push(check("github-leftover", "ok"));
  for (const leftover of status.leftovers)
    checks.push(
      check("github-leftover", "warn", `leftover-${leftover.kind}`, {
        ...(leftover.file === undefined ? {} : { file: leftover.file }),
        ...(leftover.variable === undefined
          ? {}
          : { variable: leftover.variable }),
      }),
    );
  return checks;
}

export const doctorVerdict = (checks: readonly DoctorCheck[]): DoctorVerdict =>
  checks.some((entry) => entry.outcome === "fail")
    ? "broken"
    : checks.some((entry) => entry.outcome === "warn")
      ? "attention"
      : "ok";

export async function collectDoctor(
  environment: DoctorEnvironment,
): Promise<DoctorResult> {
  const { base, identity, platform, env, run } = environment;
  // The one Folder every reader below is asked about: the named one, the
  // supervised unit's, or on a hosted Machine the declared operator's.
  const service = await detectServiceControl({ base, platform, env, run });
  // A hosted context that is there but unreadable gives no Folder; doctor
  // reads on without one and names it (#83).
  let hostedUnreadable = false;
  const folder =
    environment.folder ??
    service?.folder ??
    (await environment.hostedFolder?.().catch(() => {
      hostedUnreadable = true;
      return undefined;
    }));

  // The broken-product checks exactly as `lazurio recover` computes them;
  // the health answer is kept to say which one the socket gave.
  let answer: HealthAnswer | null = null;
  const ask = environment.health ?? askHealth;
  const recovery = await collectRecovery({
    ...environment,
    folder,
    hostedFolder: undefined,
    health: async (at) => {
      answer = await ask(at);
      return answer;
    },
  });
  const status = await readStatus({ base, identity, service, folder }).catch(
    () => null,
  );
  const observed = await observeFolder(folder);
  const handover = await environment.machineContext().catch(() => null);
  const tools = await toolRows(
    observed,
    folder,
    environment.tools,
    environment.signIn === true,
  );
  // From the preferences doctor already read, never under the Folder's lock
  // (taking it would create one where the state has none).
  const organizationTools =
    folder === undefined || observed.preferences == null
      ? []
      : await organizationToolChecks(
          folder,
          observed.preferences,
          environment.tools,
        ).catch(() => []);
  const catalog =
    folder === undefined
      ? null
      : await readFolderCatalog(folder).catch(() => "unreadable" as const);
  const codex = await observeCodexAppServer({
    platform,
    env,
    supervised: service !== null,
    // The same signal `lazurio install` writes the unit on.
    hosted: async () =>
      environment.hostedFolder !== undefined &&
      (await environment.hostedFolder()) !== undefined,
    run,
    tools: environment.tools,
  });

  const chat = observed.preferences?.machine?.entry
    ? await chatDefaults(environment.tools)
    : null;
  const preferences = observed.preferences ?? null;
  const chatgptApps = chatgptAppsCheck(
    preferences,
    preferences !== null && codexKeptHere(preferences.preset.name)
      ? await observeCodexApps({
          ...codexAppsInputOf(env, platform),
          home: environment.tools.home,
          path: environment.tools.path,
        }).catch(() => ({ state: "unreadable" }) as const)
      : null,
  );

  const executor = await executorCheck(
    environment.executor ??
      processExecutorHost({
        hostedFolder: async () => environment.hostedFolder?.(),
        env,
        platform,
        run: environment.tools.run,
      }),
  );

  const brain = await brainCheck(
    environment.brain ??
      processBrainHost({
        hostedFolder: async () => environment.hostedFolder?.(),
        env,
        platform,
        run: environment.tools.run,
        service: runProcess,
      }),
  );

  // The GitHub sign-in pilot, read only where its switch is on.
  const githubPaths = pilotPaths(env);
  const github =
    githubPaths === undefined
      ? null
      : await pilotStatus(
          { env, platform, run: environment.tools.run },
          githubPaths,
          environment.signIn === true,
        ).catch(() => null);

  const browser = await observeEnvironmentBrowser({
    platform,
    env,
    supervised: service !== null,
    hosted: async () =>
      environment.hostedFolder !== undefined &&
      (await environment.hostedFolder()) !== undefined,
    entry:
      handover?.context.entry?.browser === undefined
        ? undefined
        : {
            origin: handover.context.entry.browser.external_origin,
            listenPort: handover.context.entry.browser.listen_port,
          },
    run,
    fetch: environment.fetch ?? ((url, init) => fetch(url, init)),
  });

  // Chrome's card setting, read from Chrome through the extension's worker
  // (F39's addendum of 2026-11-15); only where the browser runs.
  const fetcher = environment.fetch ?? ((url, init) => fetch(url, init));
  const paymentCards = await observePaymentCards({
    browser,
    extension: await environmentExtension(
      environment.tools.home ?? homedir(),
      await environmentBrowserBuild(env),
    ),
    connect: async () =>
      connectCdp(
        await browserSocketUrl(browserCdpPort, fetcher as typeof fetch),
      ),
  });

  // Computer Use on the same screen (decision F59).
  const computer = await observeComputerUse({
    platform,
    env,
    supervised: service !== null,
    hosted: async () =>
      environment.hostedFolder !== undefined &&
      (await environment.hostedFolder()) !== undefined,
    declared: handover?.context.entry?.browser !== undefined,
    run,
    tools: environment.tools.run,
  });

  const recovered = recovery.checks;
  const facts = observed.facts;
  const [version, available, refresh, template] = productChecks(
    identity,
    status,
    observed,
    folder !== undefined,
  );
  const syncRecord =
    folder === undefined
      ? null
      : await readSyncRecord(contentLockDirectory(base), folder);
  const checks: DoctorCheck[] = [
    fromRecovery("update-state", recovered, "update-state-invalid"),
    version,
    fromRecovery("self-check", recovered, "self-check-failed"),
    available,
    refresh,
    template,
    fromRecovery(
      "folder-state",
      recovered,
      "folder-state",
      facts === null
        ? {}
        : { preset: facts.preset, machineKind: facts.machineKind },
    ),
    ...bindingChecks(observed, handover, hostedUnreadable),
    topLevelCheck(status, folder !== undefined),
    // Executor has its own check (decision F44), not a tool row.
    ...tools
      .filter((tool) => tool.name !== executorToolName)
      .map((tool) =>
        toolCheck(
          tool,
          observed.preferences === null ||
            githubIdentity(
              observed.preferences.preset.name,
              observed.preferences.machine,
            ) === "own-sign-in",
        ),
      ),
    ...organizationTools,
    executor,
    brain,
    ...githubChecks(github),
    ...catalogChecks(catalog, deniedBySync(syncRecord)),
    ...syncChecks(syncRecord, folder !== undefined, environment.now()),
    fromRecovery("launchpad-unit", recovered, "launchpad-unit"),
    fromRecovery(
      "launchpad-health",
      recovered,
      "launchpad-health",
      answerOf(answer),
    ),
    check("codex-app-server", codex.outcome, codex.reason, codex.context),
    chat === null
      ? check("chat-defaults", "skipped", "not-hosted")
      : chat.state === "managed" || chat.state === "custom"
        ? check("chat-defaults", "ok")
        : check(
            "chat-defaults",
            "warn",
            chat.state === "outdated"
              ? "chat-defaults-outdated"
              : "chat-defaults-unavailable",
          ),
    check(
      "environment-browser",
      browser.outcome,
      browser.reason,
      browser.context,
    ),
    check(
      "browser-payment-cards",
      paymentCards.outcome,
      paymentCards.reason,
      paymentCards.context,
    ),
    check("computer-use", computer.outcome, computer.reason, computer.context),
    chatgptApps,
    ...routeChecks(
      await observeRoutes({
        home: environment.tools.home,
        uid: process.getuid?.(),
        machine:
          handover === null
            ? null
            : (() => {
                try {
                  return machineBinding(handover.context, handover.digest);
                } catch {
                  return null;
                }
              })(),
        ...(environment.accessService === undefined
          ? {}
          : { service: environment.accessService }),
        routes: environment.routes === true,
        fetch:
          environment.fetch === undefined
            ? undefined
            : (url, init) =>
                (environment.fetch as NonNullable<DoctorEnvironment["fetch"]>)(
                  url,
                  init,
                ),
        run: environment.tools.run,
        now: () => environment.now().getTime(),
      }),
    ),
  ];
  // Group order, stable within a group.
  const ordered = doctorGroups.flatMap((group) =>
    checks.filter((entry) => doctorGroupOf[entry.id] === group),
  );
  return Object.freeze({
    kind: "doctor",
    verdict: doctorVerdict(ordered),
    locale: environment.locale ?? observed.preferences?.profile.locale ?? "en",
    checks: Object.freeze(ordered),
  });
}
