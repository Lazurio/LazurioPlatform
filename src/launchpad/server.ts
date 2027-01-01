import { randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { readAgentEntry } from "../agent-entry/settings";
import {
  type BrainSetupLabels,
  brainAnswers,
  brainHandoverMark,
  brainSetupAtStart,
  convergeBrainServer,
} from "../brain/at-start";
import { brainPaths } from "../brain/pin";
import {
  browserViewDocumentPath,
  browserViewPath,
} from "../browser/contract/platform";
import {
  browserViewUrl,
  isStrip,
  launchpadStrip,
} from "../browser/contract/pure";
import { clearMicrosoftSignIn } from "../browser/people/microsoft-sign-in";
import { loopbackBrowser } from "../browser/people/service";
import { browserCdpPort, restartStaleBrowserView } from "../browser/units";
import {
  type BrowserViewSeams,
  browserEntryOf,
  resolveBrowserView,
} from "../browser/view";
import { cdpSeams, ensureThreadWindow } from "../browser/window";
import { namesConfirmed, namesStep } from "../buddy/names-confirmed";
import {
  createNoticesChoiceHolder,
  isBuddyNoticesChoice,
} from "../buddy/notices-choice";
import { buddyPersona as applyBuddyPersona } from "../buddy/persona-apply";
import { buddyFolderOwed } from "../buddy/persona-folder";
import { createPersonaSave } from "../buddy/persona-save";
import {
  type BuddySignalFollowerSeams,
  buddySignalFollowerFor,
} from "../buddy/signal";
import { buddyStatus } from "../buddy/status";
import { createComputerAttach } from "../computers/attach-ws";
import {
  attachServers,
  type ComputersHost,
  cleanupSshComputers,
  computersAllowed,
  installedEntry,
} from "../computers/computers";
import { createComputerSessionCheck } from "../computers/session-check";
import { processConnectionsHost } from "../connections/host";
import {
  type ConnectionsHost,
  createConnections,
} from "../connections/pairing";
import { createPersonalspaceHolder } from "../content/holder";
import {
  type ContentHost,
  contentLockDirectory,
  preparationAnswer,
  processContentHost,
  processGitHubHost,
} from "../content/host";
import { createOpenSync, openedModule } from "../content/open-sync";
import { readSyncRecord, type SyncRequest, syncContent } from "../content/sync";
import { refusedCheckouts } from "../content/sync-record";
import type { ExecutorHost } from "../executor/flow";
import { processExecutorHost } from "../executor/host";
import { type DocumentsHost, processDocumentsHost } from "../files/documents";
import { placeOfPath } from "../files/rules";
import { type AgentsSwitch, enableToolForAgents } from "../folder/enable-tool";
import { ownInstructionsOf } from "../folder/inspect-own-instructions";
import { inspectProfileChange } from "../folder/inspect-profile-change";
import {
  inspectToolsChange,
  readFolderTools,
  sharedSignInsWarning,
} from "../folder/inspect-tools-change";
import { withFolderReadLock } from "../folder/lock";
import {
  buddyGeneration,
  buddyWindowOrigin,
  type MachineEntry,
} from "../folder/machine-binding";
import { deviceAgentServed } from "../folder/manual";
import {
  isInstructionRole,
  maxOwnInstructionsBytes,
  ownInstructionsProblem,
} from "../folder/own-instructions";
import { inspectCheckoutDirectory } from "../folder/owned-directory";
import {
  isFixed,
  isSensitiveMachine,
  type PresetName,
  selectablePresets,
} from "../folder/presets";
import { readFolderState } from "../folder/read-state";
import {
  enabledTools,
  type FolderPreferences,
  stateFields,
} from "../folder/state";
import { ownDataValue } from "../folder/state-fields";
import {
  updateMessageApproval,
  updateOwnInstructions,
  updateProfile,
  updateTools,
} from "../folder/update-profile";
import { resolvedVoice } from "../folder/voice";
import { intakePaths } from "../intake/settings";
import { readWatch } from "../intake/watch";
import { applicationOffers } from "../integrations/applications";
import {
  chatgptAppsItem,
  convergeChatgptApps,
} from "../integrations/chatgpt-apps";
import {
  composioOrganizationRule,
  convergeComposioOrganization,
} from "../integrations/composio-organization";
import { processExecutorEndpoint } from "../integrations/executor-client";
import { type MachineContext, readMachineContext } from "../machine/context";
import { entryDigest } from "../machine/launchpad-entry";
import { hostedOperatorFolder } from "../machine/operator";
import { type MemoryHost, processMemoryHost } from "../memory/gbrain-reader";
import { createApplicationLifecycle } from "../modules/lifecycle";
import {
  createModuleOperations,
  type ModuleAnswer,
  type ModuleBlocked,
  type ModuleHost,
  moduleAnswerWithinMsDefault,
  processModuleHost,
} from "../modules/module-operations";
import {
  launchpadSettingsPoller,
  type OrganizationSettingsSeams,
} from "../organization-settings/host";
import {
  type RelayTransport,
  unixSocketTransport,
} from "../organization-settings/relay";
import { provisionDeclaredTools } from "../organization-settings/tools";
import {
  type Catalog,
  handoverServerServices,
  type ServerServices,
} from "../organizations/catalog";
import { selectCatalogOrganization } from "../organizations/catalog-selection";
import { withGuestAccess } from "../organizations/guest-access";
import { readOrganizationApplications } from "../organizations/read-applications";
import type { RecoveryResult } from "../recover/recover";
import {
  buddyNoticeAnswer,
  buddyNoticePath,
  buddyNoticeTold,
  createBuddyNoticeClaims,
} from "../shell/buddy-notice";
import type { ShellSetup } from "../shell/contract";
import { newTabPagePath } from "../shell/new-tab-protocol";
import { processSshAccessHost, type SshAccessHost } from "../ssh-access/host";
import {
  expireRoutes,
  liveRoutesSource,
  type RoutesDeclaration,
  runEnvironmentRoutes,
  syncEnvironmentRoutes,
} from "../ssh-access/routes";
import {
  runT3Links,
  t3LinkLeaseEveryMs,
  t3LinksEveryMs,
} from "../t3-links/links";
import { syncLiveT3Links, tickLiveT3LinkLeases } from "../t3-links/live";
import { shellThemeOf } from "../theme/palettes";
import {
  fileThemeStore,
  fixedThemeReads,
  memoryThemeStore,
  type ThemeStore,
} from "../theme/record";
import { isAiProvider } from "../tools/ai";
import { type AiProbe, createAiProbe } from "../tools/ai-probe";
import { reloadAiServices } from "../tools/ai-services";
import {
  activatableTools,
  executorToolName,
  findTool,
  toolSelection,
  vaultToolName,
} from "../tools/catalog";
import { type CodexAppsInput, codexAppsInputOf } from "../tools/codex-apps";
import {
  folderPreset,
  githubLoginRefused,
  githubRefusal,
} from "../tools/github-gate";
import { curatedTool, type InstallFetch, installTool } from "../tools/install";
import {
  createLoginSessions,
  type LoginEnvironment,
  type LoginState,
  type SignedInState,
  type SignInPage,
} from "../tools/login";
import {
  type ComposioHeld,
  type ToolsEnvironment,
  toolsEnvironmentOf,
  toolsOverview,
} from "../tools/overview";
import { qrMatrix, qrSvg } from "../tools/qr";
import { createSshProofs } from "../tools/ssh-key";
import { resolveOnPath, runTool } from "../tools/status";
import type { GithubAction } from "../tools/team-github";
import { toolsUpdate } from "../tools/update";
import {
  contentNotRun,
  createUpdateJobs,
  productNotInstalled,
  updateEverything,
} from "../update/everything";
import { embeddedIdentity } from "../update/identity";
import { runProcess } from "../update/self-check";
import { serviceEnvironment } from "../update/service-control";
import type { ServiceRun } from "../update/systemctl-user";
import type { VaultHost } from "../vault/flow";
import { enableVaultForAgents, processVaultHost } from "../vault/host";
import { accessCheckAnswer, accessCheckFailed } from "./access-check";
import { cachedMcpProbe } from "./application-mcp-probe";
import type { LaunchpadBoot } from "./boot";
import { launchpadBoot, vaultInAppsOf, withBoot } from "./boot-document";
import { botsAnswer } from "./bots-view";
import {
  buddyFactsOf,
  buddyGateAnswer,
  buddyGatePath,
  buddyOpenOf,
  buddyT3Active,
} from "./buddy-gate";
import { createBuddyRoutes } from "./buddy-routes";
import { buddySignalPath, buddySignalStream } from "./buddy-signal-stream";
import { createCatalogReading, organizationsOnly } from "./catalog-reading";
import {
  chatPairingPath,
  createChatPromptCheck,
  isOwnScriptFetch,
  mintChatPairing,
  publicEntry,
} from "./chat";
import { chatPageOf, opensPage } from "./chat-pages";
import { createComputersRoutes } from "./computers-routes";
import { createConnectionsRoutes } from "./connections-routes";
import { createContentRoutes } from "./content-routes";
import { prepareContext } from "./content-view";
import { createExecutorRoutes, isExecutorJob } from "./executor-routes";
import { createFilesRoutes, maxRequestBytes } from "./files-routes";
import {
  hasOnboarding,
  ownAccount,
  responsibleLogin,
  shellSetup,
} from "./first-run";
import { guideVideoPath } from "./guide-video";
import { guideVideoAnswer, isGuideVideoPath } from "./guide-video-files";
import { serveHealthSocket } from "./health-socket";
import {
  type AdmittedPerson,
  type AuthFetcher,
  createHostedTrust,
  nobody,
} from "./hosted-trust";
import { notModified } from "./http-conditions";
import {
  createIntegrationsRoutes,
  type IntegrationsSeams,
} from "./integrations-routes";
import { BodyTooLarge, readJsonBody } from "./json-body";
import { fromLazurioApp } from "./lazurio-app";
import { isAdoptionPromptId, isAdoptionRequestId } from "./marketplace";
import {
  createMarketplaceRegistry,
  type MarketplaceRegistry,
} from "./marketplace-registry";
import { mausbotPairingPath, mintMausbotPairing } from "./mausbot";
import { createMemoryRoutes } from "./memory-routes";
import { messages } from "./messages";
import { createRepositoryCheck } from "./module-maintainer";
import { deliverModulePage, modulePageTarget } from "./module-page";
import {
  createNativeChatPairingRoutes,
  enforceNativeChatLeases,
  enforceNativeChatStartup,
  type NativeChatIssuanceEvent,
  type NativeChatPairingSeams,
  NativeChatStartupEnforceError,
  nativeChatLeaseEnforceEveryMs,
  resolveNativeChatLeaseCheckUrl,
  runNativeChatLeaseEnforcer,
} from "./native-chat-pairing";
import { newModuleDescription } from "./new-module-view";
import { type LaunchpadHolder, launchpadHolderOf } from "./new-tab/holder";
import { openTab } from "./new-tab/hub-client";
import { runningModules } from "./new-tab/modules";
import {
  createNewTabRoutes,
  type NewTabHost,
  newTabPageHeaders,
  processNewTabHost,
} from "./new-tab-routes";
import {
  offlineGuideHeaders,
  offlineGuidePage,
  offlineGuidePath,
  offlineWorker,
  offlineWorkerHeaders,
  offlineWorkerPath,
  withOfflineGuide,
} from "./offline-guide";
import { createOwnerCheck } from "./organization-owner";
import {
  admitLocal,
  assetCaching,
  localShellAsset,
  pageRoutes,
  privatePage,
  serveShell,
  shellFontsPrefix,
  shellScriptPath,
} from "./page";
import {
  briefPromptOf,
  createPromptBriefs,
  isBriefPrompt,
} from "./prompt-briefs";
import {
  adoptionDocument,
  adoptionRequestDocument,
  audienceAdmits,
  isOrganizationPrompt,
  isPromptId,
  personalAdoptionDocument,
  personalModuleDocument,
  prepareContentDocument,
  promptAudience,
  promptDocument,
  promptOrganization,
} from "./prompts";
import {
  isPublicEnvironment,
  isToolsApiPath,
  withheldInPublic,
} from "./public-environment";
import { pageRoute } from "./routes";
import {
  type ContentReader,
  createGithubProbe,
  createSetupCache,
  readContent,
} from "./setup-state";
import {
  environmentKind,
  handoverOwnerKey,
  ownedOrganizationSlug,
  permitsChatPanel,
  presetKinds,
  readShellInputs,
  shellDocument,
} from "./shell-document";
import { createSkillsRoutes } from "./skills-routes";
import { createSshRoutes } from "./ssh-routes";
import {
  checkBundledPage,
  LaunchpadStartRefused,
  readStartState,
} from "./start-check";
import { createThemeRoutes } from "./theme-routes";
import { createToolsReading } from "./tools-reading";
import type { UpdatePill } from "./update-pill";
import { createVaultConnectionRoutes } from "./vault-connection-routes";
import { createVaultPageRoutes } from "./vault-page-routes";
import { createVaultRequestRoutes } from "./vault-request-routes";
import { createVaultRoutes, isVaultJob, vaultRoutePaths } from "./vault-routes";
import { screenPageHeaders, webPagePaths, webRoutes } from "./web";
import { webFilesPath } from "./web-build";

// One local owner. Optional application adapters are trusted composition, never
// HTTP input; the browser cannot supply a filesystem root or executable.
/** Test seam for the hosted admission: the auth-endpoint fetcher and clock. */
export type HostedOptions = Readonly<{
  /** Live, root-custodied handover for hosted policy checks. Never supplied by a page. */
  liveContext?: () => Promise<MachineContext>;
  fetcher?: AuthFetcher;
  now?: () => number;
  /** How long the gateway's `ensure` waits for a started app to report
   * healthy (default `ensureWaitMsDefault`). */
  ensureWaitMs?: number;
  /** How long the module routes wait for a start or a preparation before
   * they answer that it is still running (default
   * `moduleAnswerWithinMsDefault`, decision F34); also on a workstation. */
  moduleAnswerWithinMs?: number;
  /** Where the offline guide reads this Environment's tailnet (decision
   * F41): by default the control server the root-custodied Machine handover
   * names, or none (a workstation, no handover). Trusted composition, never
   * HTTP input; tests supply the address. */
  offlineTailnet?: () => Promise<string | null>;
  /** Where the shell document reads the owning Organization's own slug
   * (`owner.organization_key`): by default the root-custodied Machine
   * handover, none where it names none or there is no handover. Trusted
   * composition, never HTTP input; tests supply the key. */
  ownerKey?: () => Promise<string | null>;
  /** Where Settings → Tento Environment reads the switch of agents in
   * colleagues' applications (Lazurio Auth docs/agent-application-entry.md,
   * LZD-0009 M9): the relay the Folder records, by default over its unix
   * socket. Trusted composition, never HTTP input; tests and the preview
   * supply a relay socket of their own. */
  agentEntryTransport?: (socket: string) => RelayTransport;
  /** Where the catalog reads this Environment's services for Služby
   * serveru's Productionspace (root decision 0209 point 6): by default the
   * root-custodied Machine handover, none where it is not Služby serveru's
   * or there is no handover. Trusted composition, never HTTP input; tests
   * and the preview supply their own. */
  serverServices?: () => Promise<ServerServices | null>;
  /** Dedicated native chat pairing and target-enforced five-minute revocation
   * (decisions 0157, 0214 and 0252): loopback lease check URL and test seams.
   * Trusted composition, never HTTP input. */
  nativeChatPairing?: Readonly<{
    leaseCheckUrl?: string | undefined;
    assignedSubject?: string | null | undefined;
    machineKind?: string | null | undefined;
    fetcher?:
      | ((input: string, init: RequestInit) => Promise<Response>)
      | undefined;
    enforceEveryMs?: number | undefined;
    lockTimeoutMs?: number | undefined;
    onIssued?: ((record: NativeChatIssuanceEvent) => void) | undefined;
    nativeLeaseAuthorizationV1?: boolean | undefined;
  }>;
}>;

export { enforceNativeChatStartup, NativeChatStartupEnforceError };

/** No cleanup is needed where the Environment has no browser. */
export function forgetMicrosoftSignInOf(
  entry: MachineEntry | null,
  connect = loopbackBrowser(browserCdpPort),
): (() => Promise<boolean>) | null {
  if (entry === null || browserEntryOf(entry) === undefined) return null;
  return () => clearMicrosoftSignIn(connect).catch(() => false);
}

/** Where a direct sign-in of an Integrace opens when its authorization
 * server returns only to Executor's callback on localhost (decision F42 and
 * its addendum of 2026-10-13; one that takes the Launchpad's own address
 * returns to the person's own browser instead): on a Remote Environment the
 * person signs in in the Environment browser, a new tab the panel shows; a
 * workstation (no entry) answers null and the person's own browser opens
 * the address. An entry whose gateway routes no browser view has none to
 * offer. The tab is the hub's like every other (root decision 0191's
 * addendum of 2026-10-12, F47 point 6): its own window, opened from Nová
 * karta of the Launchpad's strip. */
export function environmentBrowserOf(
  entry: MachineEntry | null,
  hold: (target: string) => Promise<void>,
  open: typeof openTab = openTab,
): IntegrationsSeams["environmentBrowser"] {
  if (entry === null) return null;
  const browser = browserEntryOf(entry);
  return async (url) => {
    if (browser === undefined) return null;
    const opened = await open(browser, url, launchpadStrip);
    if (opened.kind !== "opened") return null;
    const target = opened.tab;
    // The panel shows the sign-in, and its strip shows the tabs the
    // Launchpad holds (F47 point 9's addendum of 2026-10-12): the Launchpad
    // holds it first, as one opened from its Nová karta. Unheld, it would
    // leave the strip at the panel's next reading, so a hold that fails
    // answers that the browser cannot open it now; the hub ends the tab,
    // which nothing holds.
    try {
      await hold(target);
    } catch {
      return null;
    }
    return { view: browserViewUrl(browser.origin, target) };
  };
}

/** Where the sign-in page of codex and claude opens for this Launchpad (root
 * decision 0201 points 4 and 5, F19's addendum of 2026-10-15): on a
 * workstation the computer's own browser, which the CLI opens itself; on a
 * Remote Environment the Environment browser, as an Integrace sign-in opens
 * there (`environmentBrowserOf`: a tab the Launchpad holds, which its right
 * panel shows); nowhere where the entry routes no Environment browser, so the
 * sign-in does not start. `open` is asked for the opener when a page opens. */
export function launchpadSignInPage(
  entry: MachineEntry | null,
  open: () => IntegrationsSeams["environmentBrowser"],
): SignInPage {
  if (entry === null) return { kind: "own" };
  if (browserEntryOf(entry) === undefined) return { kind: "none" };
  return {
    kind: "environment",
    open: async (url) => (await open()?.(url)) ?? null,
  };
}

/** The hold the Integrace sign-in takes for the Launchpad before its tab shows
 * (F47 point 9's addendum of 2026-10-12). Without a holder (no usable runtime
 * directory) it refuses, as `/api/new-tab/open` answers 503 then, so the
 * sign-in never shows a tab the Launchpad does not hold. */
export function launchpadHoldOf(
  holder: LaunchpadHolder | null,
): (target: string) => Promise<void> {
  return (target) =>
    holder === null
      ? Promise.reject(new Error("The Launchpad has no holder"))
      : holder.hold(target);
}

/** The Lazurio shell's data document (decision F36). */
export const shellDocumentPath = "/.lazurio/shell.json";

/** How long a refresh of Settings → Tools or of Integrace waits for the
 * Organization's settings to be asked and applied (decision F45) before it
 * answers with what the Folder records. */
const settingsWaitMs = 5_000;

/** How long the answer of a sign-in's outcome waits for "Používají agenti"
 * to follow it (F19's addendum of 2026-10-28) before it answers anyway. */
const switchWaitMs = 5_000;

/** How long the page's boot document may wait for the Folder's lock, and
 * for everything it reads (F36's addendum of 2026-10-08): the page is never
 * held longer for it. */
const bootLockWaitMs = 250;
const bootWithinMs = 500;

/** How often an installed hosted Launchpad looks whether its work
 * Environment was assigned to someone else, so its Správci leave the vault
 * (F53's addendum of 2026-10-14). */
const vaultAudienceEveryMs = 5 * 60_000;
const routesEveryMs = 60_000;

/** The tailnet control server the Machine handover names (decision F41);
 * none where there is no readable handover, as on a workstation. */
async function machineTailnet(): Promise<string | null> {
  try {
    return (
      (await readMachineContext()).context.network?.headscale_server_url ?? null
    );
  } catch {
    return null;
  }
}

// Whether this Environment's GitHub identity is an Organization Owner
// (decision F36 addendum of 2026-10-04): `<org>` names it as the catalog's
// routes do.
const ownerRoute = /^\/api\/organizations\/([^/]+)\/owner$/;

// Zkontrolovat přístupy (decision F36's addendum of 2026-11-05): one
// Organization's synchronization, now. `<org>` as above.
const organizationSyncRoute = /^\/api\/organizations\/([^/]+)\/sync$/;

// Whether it may maintain one module's repository (decision 0185 S15, the
// Module Maintainer's "Přístup k modulu"): `<org>` as above, `<module>` its id.
const maintainRoute =
  /^\/api\/organizations\/([^/]+)\/modules\/([^/]+)\/maintain$/;

/** A prepared prompt for Chat (`GET /.lazurio/prompts/<id>?org=<login>`,
 * Lazurio/t3code#35), in the gateway's segment grammar. */
const promptRoute = /^\/\.lazurio\/prompts\/([A-Za-z0-9._-]+)$/;

/** The catalog of a prompt document in the Folder's language, naming this
 * Environment's kind as the page does (decision F28's addendum of
 * 2026-10-18; Služby serveru are a work Environment, root decision 0209); a
 * preset this release does not know names none. */
const folderMessages = (
  preferences: Pick<FolderPreferences, "preset" | "profile" | "machine">,
) =>
  messages(
    preferences.profile.locale === "cs" ? "cs" : "en",
    Object.hasOwn(presetKinds, preferences.preset.name)
      ? environmentKind(
          preferences.preset.name as PresetName,
          preferences.machine,
        )
      : null,
  );

// The Environment browser's view (decision F38): the JSON answer the panels
// of the Launchpad and of T3 Code read (`browserViewDocumentPath`), and the
// hand-over a link opens (`browserViewPath`), the contract's C12. Both under
// `/.lazurio/`, so the gateway forwards them from the forks' origins too.

const chatApplication =
  /^\/\.lazurio\/chat\/application\/([a-z0-9][a-z0-9-]{0,62})\/([a-z0-9][a-z0-9_-]{0,127})$/;

/** The Launchpad's own data under `/.lazurio/`, answered after admission
 * like every read; every other path there is the page's static asset. */
const isLazurioDocument = (path: string) =>
  chatApplication.test(path) ||
  path === shellDocumentPath ||
  path === offlineGuidePath ||
  path === offlineWorkerPath ||
  path === browserViewDocumentPath ||
  path === browserViewPath ||
  path === chatPairingPath ||
  path === buddyGatePath ||
  path === buddySignalPath ||
  path === buddyNoticePath ||
  path === mausbotPairingPath ||
  promptRoute.test(path);

// The module lifecycle routes (launchpad-parity B3): `<org>` and `<module>`
// are URL-encoded segments naming the module as `lazurio module` does.
const moduleRoute =
  /^\/api\/modules\/([^/]+)\/([^/]+)\/(start|prepare|build|stop|status)$/;

// The gateway's `ensure` (launchpad-parity B5), the path the Machines gateway
// rewrites a module hostname's readiness subrequest to
// (`M:workloads/workspace-vm/ingress.ts:129`) and the resident served
// (`R:launchpad/src/server.mjs:1377`); `<id>` is the exact lazurio.module.v1
// id of the gateway catalog (`M:workloads/workspace-vm/gateway-catalog.py:235`).
const ensureRoute = /^\/api\/internal\/hosted\/modules\/([^/]+)\/ensure$/;

/** Whether a gateway `ensure` may start a stopped app: a signed-in top-level
 * navigation (Fetch Metadata `navigate`, or none) is an Open; a background
 * fetch or a WebSocket reconnect only reports. The resident's rule
 * (`R:launchpad/src/hosted-readiness-lib.mjs:4-8`); the gateway keeps the
 * browser's Fetch Metadata on the subrequest
 * (`M:workloads/workspace-vm/ingress.ts:118-123`). A lifecycle hint after
 * admission, never an access decision. */
export function ensureMayStart(headers: Headers): boolean {
  if (headers.has("sec-websocket-key")) return false;
  const mode = headers.get("sec-fetch-mode");
  return mode === null || mode === "navigate";
}

/** The header in which the gateway's loopback entry for the Environment
 * browser (#504) passes on the browser's `Sec-Fetch-Mode`: a local `ensure`
 * carries no Fetch Metadata of its own (`isLocalEnsure`). */
export const localEnsureModeHeader = "x-lazurio-fetch-mode";

const loopbackPeer = (address: string | null) =>
  address !== null &&
  (/^127(?:\.[0-9]{1,3}){3}$/.test(address) ||
    address === "::1" ||
    /^::ffff:127(?:\.[0-9]{1,3}){3}$/i.test(address));

const isLoopbackListenerHost = (host: string | null, port: number) =>
  host === `127.0.0.1:${port}` ||
  host === `localhost:${port}` ||
  host === `[::1]:${port}`;

/** Whether an `ensure` is the readiness call of the gateway's loopback entry
 * for the Environment browser (LazurioPlatform#504, F39's addendum of
 * 2026-10-18), which the Launchpad answers without a gateway session: the
 * Environment browser never holds a Lazurio session, and that entry serves
 * only this Environment's own apps to its own browser. Accepted only as the
 * view's hub accepts the Launchpad's requests (F47 point 6): a loopback
 * connection, a loopback `Host` naming this listener, and no `Origin` and no
 * Fetch Metadata (`Sec-Fetch-*`), which a browser always sends, so neither a
 * page in the Environment browser nor a request through the gateway, which
 * sends the Launchpad's own Host, is ever one. It only makes a module run or
 * says that it does, as the gateway's `ensure` does after admission. */
export function isLocalEnsure(
  request: Readonly<{ headers: Headers; peer: string | null }>,
  port: number,
): boolean {
  if (!loopbackPeer(request.peer)) return false;
  const host = request.headers.get("host");
  if (
    host !== `127.0.0.1:${port}` &&
    host !== `localhost:${port}` &&
    host !== `[::1]:${port}`
  )
    return false;
  if (request.headers.has("origin")) return false;
  for (const name of request.headers.keys())
    if (name.toLowerCase().startsWith("sec-fetch-")) return false;
  return true;
}

/** Whether a request for one of the shell's public assets, the script or a
 * font (`shellScriptPath`, `shellFontsPrefix`), came straight to this
 * listener on loopback, which the Launchpad answers without admission (0249's
 * DEV frame, decided 2026-11-25): a Module's app in DEV, started
 * from a worktree on its own loopback port, loads them from here. As for a
 * local `ensure`, only a loopback connection with a loopback `Host` naming
 * this listener; a request through the gateway sends the Launchpad's own
 * Host and is never one. Unlike an `ensure` it may carry `Origin` and Fetch
 * Metadata, since a browser loads them. Only `GET` and `HEAD`; nothing
 * else of the Launchpad is ever answered this way. */
export function isLocalShellAsset(
  request: Readonly<{
    method: string;
    pathname: string;
    headers: Headers;
    peer: string | null;
  }>,
  port: number,
): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (
    request.pathname !== shellScriptPath &&
    !(
      request.pathname.startsWith(shellFontsPrefix) &&
      /^[a-z0-9-]+\.woff2$/.test(
        request.pathname.slice(shellFontsPrefix.length),
      )
    )
  )
    return false;
  if (!loopbackPeer(request.peer)) return false;
  const host = request.headers.get("host");
  return (
    host === `127.0.0.1:${port}` ||
    host === `localhost:${port}` ||
    host === `[::1]:${port}`
  );
}

/** Whether a local `ensure` may start a stopped app: only a navigation, as
 * the loopback entry passes the browser's mode on (`localEnsureModeHeader`,
 * Machines#633 sends it only when the browser sent `Sec-Fetch-Mode`). The
 * Environment browser sends that with every request, so a call without it
 * (or with an empty one) comes from no browser's navigation and only
 * reports: unlike through the gateway, an absent mode is never an Open. */
export function localEnsureMayStart(headers: Headers): boolean {
  if (headers.has("sec-websocket-key")) return false;
  return headers.get(localEnsureModeHeader) === "navigate";
}

/** The status of an `ensure` answer, the only part of it the gateway reads
 * (`M:workloads/workspace-vm/ingress.ts:139-157`): 204 continues to the app,
 * 503 shows "starting" and reloads, 404 shows "not available here", anything
 * else (409 here) shows "could not be prepared". */
export function ensureStatus(result: ModuleAnswer | ModuleBlocked): number {
  if (result.kind === "module") return result.healthy ? 204 : 503;
  // Asked again shortly: a closing Launchpad, a busy coordination, or a
  // Personalspace whose holder is not decided within the request (#186).
  if (
    ["closing", "coordination-busy", "personalspace-unverified"].includes(
      result.reason,
    )
  )
    return 503;
  if (result.reason === "module-ambiguous") return 409;
  // The id names no single runnable default app of this Folder.
  if (result.operation === "ensure") return 404;
  // The lifecycle refused the status read or the start.
  return 409;
}

// What `POST /api/profile` says of the person's own instructions: the
// recorded state where the Environment has them, and no text where it has
// none: not the shared one, not a role's, nor a line that left one of them.
function shownOwnInstructions(
  preferences: Parameters<typeof ownInstructionsOf>[0],
) {
  const recorded = ownInstructionsOf(preferences);
  if (recorded.allowed) return recorded;
  const {
    undone: _undone,
    roles: _roles,
    messageApproval: _approval,
    ...rest
  } = recorded;
  return { ...rest, text: "", bytes: 0 };
}

// The tools operations that change what the tools report (an installation,
// an update, a sign-in or sign-out, a setup of Executor or the vault): each
// drops the Launchpad's kept reading of their live facts (tools-reading.ts)
// as it starts and again once it has answered, so a reading made while it ran
// is never answered after it. A setup that goes on after its answer, and a
// sign-in, drop it again when they end; a switch of Composio's organization
// where it happens.
const toolsChangePaths = new Set([
  "/api/tools/install",
  "/api/tools/upgrade",
  "/api/tools/login/start",
  "/api/tools/login/poll",
  "/api/tools/login/cancel",
  "/api/tools/login/code",
  "/api/tools/logout",
  "/api/tools/executor/setup",
  "/api/tools/bitwarden/setup",
]);

// Each curated route names the exact fields stateFields must find. Only
// login/start takes optional fields, checked for the chosen tool below.
const curatedRoutes = new Map<
  string,
  readonly string[] | ((input: unknown) => readonly string[])
>([
  ["/api/tools/install", ["tool"]],
  ["/api/tools/upgrade", ["tool"]],
  [
    "/api/tools/login/start",
    (input) => [
      "tool",
      ...["phone", "sshKey", "deviceCode"].filter(
        (key) => ownDataValue(input, key) !== undefined,
      ),
    ],
  ],
  ["/api/tools/login/poll", ["tool", "session"]],
  ["/api/tools/login/cancel", ["tool", "session"]],
  ["/api/tools/login/code", ["tool", "session", "code"]],
  ["/api/tools/logout", ["tool"]],
  ["/api/tools/composio/organizations", []],
  ["/api/tools/composio/organization", ["id"]],
]);

// A pending WhatsApp login carries its QR code drawn here as SVG, so the page
// never draws anything from the tool's output.
function withQr(state: LoginState): LoginState & { qrSvg?: string } {
  if (state.kind !== "pending" || state.challenge?.kind !== "qr") return state;
  return { ...state, qrSvg: qrSvg(qrMatrix(state.challenge.payload)) };
}

/** The candidate's probe (`self-check --launchpad`, docs/update.md
 * "Activation"): the Launchpad start sequence against the real Folder,
 * read-only — no Folder lock, no real port, no health socket under the base —
 * then the page and its health answered once on a private socket. Throws
 * `LaunchpadStartRefused` for a condition the start would name.
 */
export async function probeLaunchpad(
  folder: string,
  version: string,
): Promise<void> {
  const { entry } = await readStartState(folder, { locked: false });
  const served = await privatePage(async (get) => {
    const health = (await (await get("/health")).json()) as {
      version?: unknown;
    };
    if (health.version !== version)
      throw new Error("The probe did not answer its own health");
    return checkBundledPage(get);
  }, version);
  if (!served) throw new LaunchpadStartRefused("asset-missing", entry);
}

export async function startLaunchpad(
  folder: string,
  applicationAdapters?: Parameters<typeof createApplicationLifecycle>[0],
  discovery?: Readonly<{ organizationDirectory: string }>,
  // The installed Launchpad service of this base (`launchpad --base`): it
  // answers the updater's health question.
  installed?: Readonly<{
    base: string;
    version: string;
    /** The update pill of this installation (docs/update.md "Surfaces"):
     * `GET /api/update/status` and `POST /api/update/apply`. */
    pill?: UpdatePill | undefined;
    /** Whether this Launchpad sets Executor up after it starts (decision
     * F44, addendum of 2026-10-11): where install and update only report
     * it, a supervised base for the hosted operator (`executorAtStart`).
     * Absent: it never does. */
    executorAtStart?: (() => Promise<boolean>) | undefined;
    /** The person's brain after Executor's setup at start (plan LZD-0033
     * R11a): runs `lazurio brain setup` as a child process where this
     * Launchpad sets Executor up, and returns its closed labels; null where
     * it does not run or did not finish. Absent: it never does. */
    brainAtStart?: (() => Promise<BrainSetupLabels | null>) | undefined;
    /** Tests only: how the brain's wait for Machines' handover mark checks
     * the mark and how long it waits between checks (#1120). Absent: the
     * mark's file, every minute. */
    brainHandover?:
      | Readonly<{ check?: () => Promise<boolean>; waitMs?: number }>
      | undefined;
    /** Whether this Launchpad sets the Environment's own vault up after it
     * starts (decision F53): the same rule as Executor's
     * (`vaultAtStart`). Absent: it never does. */
    vaultAtStart?: (() => Promise<boolean>) | undefined;
    /** Whether this Launchpad keeps the operator's Codex in line with
     * ChatGPT's apps (decision F42's addendum of 2026-10-27): exactly where
     * it sets Executor up (`executorAtStart`). Absent: it never does. */
    codexAppsAtStart?: (() => Promise<boolean>) | undefined;
    /** What this Launchpad finds for the Environment's routes on each tick
     * (root decision 0224; `routesAtStart`): `off` where it keeps none, else
     * the live handover's declaration; thrown when the handover cannot be
     * read. Absent: it never keeps them. */
    routesAtStart?: (() => Promise<RoutesDeclaration>) | undefined;
    /** Whether this Launchpad keeps the links between T3 Code servers along
     * the Environment's edges (root decision 0157, amended 2026-11-17;
     * `src/t3-links/`): exactly where it sets Executor up. Absent: it never
     * does. */
    t3LinksAtStart?: (() => Promise<boolean>) | undefined;
    /** Tests only: override the T3 links sync and 15-second lease enforcement
     * ticks and intervals (`src/t3-links/`). */
    t3LinksOptions?:
      | Readonly<{
          sync?: (() => Promise<unknown>) | undefined;
          syncEveryMs?: number | undefined;
          leaseTick?: (() => Promise<unknown>) | undefined;
          leaseEveryMs?: number | undefined;
        }>
      | undefined;
    /** How this Launchpad starts following the sign by Buddy GEN4's avatar
     * (plan LZD-0033, `src/buddy/signal.ts`): only where the entry names
     * Buddy GEN4. Absent: it never follows it. */
    buddySignalAtStart?: BuddySignalFollowerSeams["start"] | undefined;
  }>,
  hostedOptions: HostedOptions = {},
  // Where the tools screen reads its live facts: this process's PATH and
  // home, as `lazurio tools status` does. Trusted composition, never HTTP
  // input.
  toolsEnvironment: ToolsEnvironment = toolsEnvironmentOf(
    process.env,
    process.platform,
  ),
  // Test seams of the curated install and login (decision F19): the
  // official-source fetcher, the architecture, the login timings and the
  // switch that follows a sign-in (F19's addendum of 2026-10-28).
  curatedOptions: Readonly<{
    fetch?: InstallFetch;
    arch?: string;
    login?: Partial<LoginEnvironment>;
    switchOn?: (folder: string, tool: string) => Promise<AgentsSwitch>;
  }> = {},
  // The recovery use case of this installation (`lazurio recover`), for the
  // read-only Recovery view of Settings. Trusted composition, never HTTP
  // input.
  recovery?: (() => Promise<RecoveryResult>) | undefined,
  // Where the module lifecycle runs: this process's account, its standard
  // Bun and the runner of this platform. Trusted composition, never HTTP
  // input; tests supply a fake service manager.
  moduleHost: ModuleHost = processModuleHost(),
  // Whose Documents folder the Files page serves (decision F35): this
  // process's account. Trusted composition, never HTTP input; tests supply
  // a temporary home.
  documentsHost: DocumentsHost = processDocumentsHost(folder),
  // Where content installation runs (decision F9, addendum of 2026-10-04):
  // this Environment's gh and git, the install base's content lock and the
  // module core's preparation. Trusted composition, never HTTP input; tests
  // supply a stub GitHub and local repositories.
  contentHost?: ContentHost | undefined,
  // What the shell document's `setup` and the prompt `prepare-content` read
  // about the content (root decision 0188, setup-state.ts): the content
  // routes below, unless tests supply a stub.
  contentReader?: ContentReader | undefined,
  // Where the Environment browser's view is asked (decision F38): this
  // account's agent-browser and the dashboard on loopback. Trusted
  // composition, never HTTP input; tests supply stubs.
  browserViewSeams: BrowserViewSeams = Object.freeze({
    openWindow: (session: string) =>
      ensureThreadWindow(session, undefined, cdpSeams(process.env, runProcess)),
  }),
  // Where the Environment's vault runs (decisions F43, F53): this process's
  // home and the handover, for the Folder this Launchpad serves. Trusted
  // composition, never HTTP input; tests supply a fake vault and a fake bw.
  vaultHost?: VaultHost | undefined,
  // Where Executor is set up (decision F44): this process's home, user
  // manager and harnesses, for the handover's declared operator. Trusted
  // composition, never HTTP input; tests supply fakes.
  executorHost?: ExecutorHost | undefined,
  // Where Integrace are read and connected (decision F42): this account's
  // Executor on loopback and, on a Remote Environment, its browser. Trusted
  // composition, never HTTP input; tests supply a fake Executor.
  integrationSeams?: Partial<IntegrationsSeams> | undefined,
  // Where the Organization's settings come from (decision F45): the relay
  // the handover names, or the Organization's root in the Folder. Trusted
  // composition, never HTTP input; tests supply a relay socket of their own
  // and the poller's clock.
  organizationSettingsSeams?: OrganizationSettingsSeams | undefined,
  // Where Nová karta's overview and actions read and write (decision F47):
  // this account's runtime directory, service manager, /proc and boot clock.
  // Trusted composition, never HTTP input; tests supply their own.
  newTabHost: NewTabHost = processNewTabHost(),
  // Whose `authorized_keys` Settings → SSH from your devices lists and
  // changes (decision F49): this process's account, its host key and its
  // Tailscale. Trusted composition, never HTTP input; tests supply a
  // temporary home, a host key and a tailnet answer.
  sshHost: SshAccessHost = processSshAccessHost(toolsEnvironment),
  // Where the Environment's AI is asked (root decision 0201 point 6): its
  // operator's Codex and Claude Code. Trusted composition, never HTTP
  // input; tests supply answers.
  ai: AiProbe = createAiProbe(toolsEnvironment),
  // Where Settings → Connections pairs a phone (decision F71): the
  // operator's Codex daemon, its unit and its configuration. Trusted
  // composition, never HTTP input; tests supply a fake control socket.
  connectionsHost?: ConnectionsHost | undefined,
  // Where the Marketplace's offers come from (plan DEV-6593,
  // marketplace-registry.ts): the registry on GitHub for an installed
  // Launchpad, which keeps its last index in the install base; any other
  // shows the copy built into this release and never asks. Trusted
  // composition, never HTTP input; tests supply their own.
  marketplace: MarketplaceRegistry = createMarketplaceRegistry({
    fetch: installed === undefined ? null : (url, init) => fetch(url, init),
    cacheFile:
      installed === undefined
        ? null
        : join(installed.base, "marketplace", "registry.json"),
  }),
  // Where Apps → Brain reads the person's memory (plan LZD-0033 R11b): the
  // GBrain handover in this user's home. Trusted composition, never HTTP
  // input; tests supply their own.
  memoryHost?: MemoryHost | undefined,
) {
  const pill = installed?.pill;
  const organizationDirectory = discovery?.organizationDirectory;
  if (organizationDirectory !== undefined)
    await inspectCheckoutDirectory(organizationDirectory);
  const state = join(folder, ".lazurio");
  // The recorded hosted entry (decision F16) is the only source of hosted
  // mode: the Launchpad serves on the loopback port the gateway proxies to,
  // admission is the gateway's (docs/hosted-entry.md), and there is no
  // fragment token — the browser's session cookie is the credential. A
  // condition this start can name refuses it with `LaunchpadStartRefused`,
  // before anything listens, so the caller can serve Recovery mode instead.
  const { entry, preferences: startPreferences } = await readStartState(
    folder,
    { locked: true },
  );
  // The device channel of the Assigned User (HumanAndMachine-ai/Auth
  // docs/device-channel-entry.md) as the Machine's binding recorded it at
  // start, like the hosted entry: without it the attach route answers 404.
  const computersChannel = startPreferences.machine?.computers ?? null;
  // A public Environment (root decision 0204, decision F55): no first run,
  // no Integrace and no Nástroje, and Trezor only with its own vault, by the
  // entry recorded at start.
  const publicEnvironment = isPublicEnvironment(entry);
  const applicationsWithheld =
    publicEnvironment ||
    startPreferences.preset.name === "hosted-organization-sensitive" ||
    isSensitiveMachine(startPreferences.machine);
  const liveContext =
    hostedOptions.liveContext ??
    (async () => (await readMachineContext()).context);
  if (!(await privatePage(checkBundledPage)))
    throw new LaunchpadStartRefused("asset-missing", entry);
  // Dedicated native chat pairing and target-enforced five-minute revocation
  // (decisions 0157, 0214 and 0252): strictly separate from browser cookie
  // self-pairing (`GET /.lazurio/chat/pairing`), never enabled on public
  // Environments. Startup runs one fail-closed local wall-clock UTC
  // enforcement pass BEFORE allocating any listeners or background pollers so
  // an Environment waking offline past a lease deadline refuses to bind/serve
  // until expired sessions are actually closed.
  const nativeChatLeaseCheckUrl = resolveNativeChatLeaseCheckUrl({
    explicit: hostedOptions.nativeChatPairing?.leaseCheckUrl,
    envUrl: process.env.LAZURIO_NATIVE_CHAT_LEASE_CHECK_URL,
    computersCheckUrl: computersChannel?.sessionCheckUrl,
    hostedNonPublic: entry !== null && !publicEnvironment,
  });
  const nativeChatAssignedSubject = (() => {
    if (hostedOptions.nativeChatPairing?.assignedSubject !== undefined)
      return hostedOptions.nativeChatPairing.assignedSubject;
    if (computersChannel !== null) return computersChannel.assignedSubject;
    const owner = startPreferences.machine?.owner;
    if (owner?.kind === "account") return owner.subject;
    if (
      owner?.kind === "organization" &&
      owner.assignment !== undefined &&
      "account" in owner.assignment
    )
      return owner.assignment.account.subject;
    return null;
  })();
  const nativeChatMachineKind =
    hostedOptions.nativeChatPairing?.machineKind !== undefined
      ? hostedOptions.nativeChatPairing.machineKind
      : (startPreferences.machine?.kind ?? null);
  const nativeChatEnabled =
    !publicEnvironment &&
    (hostedOptions.nativeChatPairing !== undefined ||
      (entry !== null && nativeChatLeaseCheckUrl !== null));
  const nativeChatSeams = (): NativeChatPairingSeams => ({
    tools: toolsEnvironment,
    now: hostedOptions.now ?? Date.now,
    uid: process.getuid?.(),
    leaseCheckUrl: nativeChatLeaseCheckUrl,
    assignedSubject: nativeChatAssignedSubject,
    machineKind: nativeChatMachineKind,
    fetcher: hostedOptions.nativeChatPairing?.fetcher,
    onIssued: hostedOptions.nativeChatPairing?.onIssued,
    lockTimeoutMs: hostedOptions.nativeChatPairing?.lockTimeoutMs,
    nativeLeaseAuthorizationV1:
      hostedOptions.nativeChatPairing?.nativeLeaseAuthorizationV1 === true,
  });
  if (nativeChatEnabled) {
    await enforceNativeChatStartup(nativeChatSeams());
  }
  const trust = entry === null ? null : createHostedTrust(entry, hostedOptions);
  // The bundled page is served by an inner listener and proxied only after
  // admission, so nothing of the Launchpad answers an unadmitted browser — not
  // even its shell.
  const shell = trust === null ? null : await serveShell(webRoutes);
  const token = trust === null ? randomBytes(32).toString("hex") : "";
  const mcpProbe = cachedMcpProbe();
  const applications = applicationAdapters
    ? createApplicationLifecycle(applicationAdapters)
    : null;
  // Whose Personalspace this Environment holds (#186, decided by Matěj on
  // 2026-10-05): the GitHub account of its gh, decided as `GET /api/content`
  // decides it and remembered a minute (src/content/holder.ts). The content
  // routes and the module lifecycle act on the decision; the page's catalog
  // shows the last one and never waits for GitHub.
  let holderHost: Pick<ContentHost, "github" | "git"> | undefined;
  const personalspace = createPersonalspaceHolder(() => {
    holderHost ??=
      contentHost ??
      processGitHubHost({
        env: process.env,
        platform: toolsEnvironment.platform,
        tools: toolsEnvironment,
      });
    return holderHost;
  });
  // The module lifecycle of the catalog: the same core as `lazurio module`.
  // This Launchpad holds one lifecycle per Organization, so a session app
  // is its child and ends with it; a service app outlives it.
  const modules = createModuleOperations({
    folder,
    owner: "launchpad",
    host: moduleHost,
    personalspace: personalspace.decide,
  });
  // What the service manager runs: Nová karta's running Modules, named by
  // the catalog the overview read, and the apps the Launchpad's sweep lets
  // sleep when nobody uses them, by a reading of its own.
  const running = (named?: Catalog) =>
    runningModules({
      folder,
      host: moduleHost,
      personalspace: personalspace.peek,
      ...(named === undefined ? {} : { readCatalog: async () => named }),
    });
  // The Folder's primary checkouts follow their published branch (decision
  // F9's amendment of 2026-10-24, root decision 0212 points 2 and 4): the installed
  // Launchpad fast-forwards the clean ones at its start and then hourly
  // (`contentSyncEveryMs`), within the sweep that builds what moved. Its
  // content lock and record are the install base's, as the CLI's; a
  // development run without a base never synchronizes.
  const syncHost =
    installed === undefined
      ? undefined
      : (contentHost ?? {
          ...processGitHubHost({
            env: process.env,
            platform: toolsEnvironment.platform,
            tools: toolsEnvironment,
          }),
          lockDirectory: contentLockDirectory(installed.base),
          retire: (organization: string, path: string) =>
            modules.retire(organization, path),
        });
  const syncCheckouts =
    syncHost === undefined
      ? undefined
      : (request?: SyncRequest) => syncContent(folder, syncHost, request);
  // A static app someone opened is built again after a pull (decision F58);
  // an app nobody uses falls asleep (root decision 0195 point 23).
  modules.keepBuilt({
    running: () => running(),
    ...(syncCheckouts === undefined ? {} : { sync: () => syncCheckouts() }),
  });
  // The Open of one module keeps its checkout on its published branch in the
  // background (root decision 0212 point 4): after the answer to a person's
  // Start or Open, or to the gateway's `ensure` of a navigation, at most once
  // per module in 5 minutes and never for a checkout the last round left
  // blocked. The build watcher builds and swaps what it brings.
  const openSync =
    syncHost === undefined || syncCheckouts === undefined
      ? undefined
      : createOpenSync({
          sync: syncCheckouts,
          record: () => readSyncRecord(syncHost.lockDirectory, folder),
        });
  const opened = (answer: ModuleAnswer | ModuleBlocked) => {
    if (openSync === undefined || answer.kind !== "module") return;
    void catalog
      .read()
      .then((read) => {
        const module = openedModule(read, answer);
        if (module !== null) openSync.opened(module);
      })
      .catch(() => undefined);
  };
  // One `lazurio update` from Nová karta's Aktualizovat (root decision 0212
  // points 3 and 7): the CLI's composition, run here as a job: the content,
  // the builds of what changed (swapped in by this
  // Launchpad), and Lazurio itself last through the pill, whose unit
  // outlives the restart it causes.
  // Only on an installed Launchpad, and never on a public Environment, whose
  // visitors do not own it.
  const updates =
    installed === undefined || publicEnvironment
      ? undefined
      : createUpdateJobs({
          run: (onChange) =>
            updateEverything(
              {
                content: async (onProgress) =>
                  syncCheckouts === undefined
                    ? contentNotRun("not-installed")
                    : syncCheckouts({ onProgress }),
                // The tools the Environment's Organization declares
                // (decision F73), with this Launchpad's PATH and home.
                organizationTools: (onStep, published) =>
                  provisionDeclaredTools(
                    folder,
                    toolsEnvironment,
                    onStep,
                    published,
                  ),
                builds: (onProgress) => modules.refreshBuilt(onProgress),
                product: async () =>
                  pill === undefined
                    ? {
                        part: "product",
                        result: "not-run",
                        reason: productNotInstalled,
                      }
                    : pill.updateNow(),
              },
              onChange,
            ),
        });
  // The Folder's catalog, kept while nothing it depends on changed
  // (catalog-reading.ts): the page's boot document, the shell document, the
  // catalog, Nová karta's overview and Apps' questions about one Organization
  // read it; the module lifecycle never does, it reads anew. In Služby
  // serveru its Productionspace lists the handover's services (root decision
  // 0209 point 6), as `lazurio organization list` does.
  const catalog = createCatalogReading(folder, {
    holder: personalspace.peek,
    services: hostedOptions.serverServices ?? handoverServerServices,
  });
  // gh's SSH proof of the status (decision F19, addendum 2026-10-19, #515)
  // is kept here, per key and account (a pass 5 minutes, a failure 20 s),
  // for every reading of the sign-ins this Launchpad makes: Settings →
  // Nástroje's (itself kept a minute, below), Integrace's and the shell
  // document's GitHub. A gh sign-in or sign-out that starts forgets it, and
  // a link keeps what it proved, so the reading after it does not prove
  // again.
  const toolsWithProofs: ToolsEnvironment = {
    ...toolsEnvironment,
    sshProofs: createSshProofs(),
  };
  // Settings → Nástroje's live facts, kept a minute (tools-reading.ts).
  const toolsReading = createToolsReading(toolsWithProofs);
  // A setup goes on after its answer: its end drops the reading again.
  const forgetToolsAfter = (ended: Promise<void>) =>
    void ended.catch(() => undefined).then(() => toolsReading.forget());
  // Composio's sign-in waits for its organization (decision F42): on an
  // Organization's Environment whose Composio organization cannot be told,
  // the Organization's root not in the Folder yet (its person not in its
  // Team on GitHub) or its name unreadable, `composio login` lands in
  // whatever organization the CLI selects, the person's own, and
  // "Používají agenti" follows the sign-in there. So no sign-in starts, and
  // Settings → Nástroje and Začínáme say why instead of offering it; once
  // the Organization is here the sign-in is offered, and the organization
  // of its name made current, as before. Undefined wherever the rule
  // decides the organization (asked live, as Integrace ask it).
  const composioHeld = async (): Promise<ComposioHeld | undefined> => {
    const { preferences } = await withFolderReadLock(state, () =>
      readFolderState(state),
    );
    const rule =
      integrationSeams?.composioOrganization ??
      (await composioOrganizationRule(folder, preferences.machine));
    if (rule.kind !== "unverified") return undefined;
    return rule.reason === "absent"
      ? "organization-absent"
      : "organization-unreadable";
  };
  // "Používají agenti" follows a sign-in this Launchpad completed (Matěj
  // 2026-10-04, F19's addendum of 2026-10-28, #682): this process turns it
  // on in its Folder as the sign-in ends, at the current revision, whichever
  // page started it (Začínáme, Nástroje, Integrace) and whether or not the
  // page is still open. Never for a tool that was signed in before, one
  // without the switch (a required one; codex and claude are no catalog
  // tools of agents) or one the switch would refuse (decisions F44, F45).
  // A person may turn it off again. Each one is journaled: the tool and
  // what became of the switch, nothing else. Every switch under way is kept
  // until it settles, so a closing Launchpad waits for each one, and each
  // outcome keeps its own: its answer waits for that switch and never for
  // another sign-in's of the same tool (Pablo's review of #702).
  const switching = new Set<Promise<void>>();
  const switchOf = new WeakMap<SignedInState, Promise<void>>();
  const switchOn = curatedOptions.switchOn ?? enableToolForAgents;
  const switchOnAfter = (signedIn: SignedInState) => {
    const tool = signedIn.tool;
    if (signedIn.already === true) return;
    const entry = activatableTools().find((each) => each.name === tool);
    if (entry === undefined || entry.activation.tier === "required") return;
    const journal = (outcome: string, reason?: string) =>
      console.log(
        JSON.stringify({
          scope: "tools-agents",
          tool,
          outcome,
          ...(reason === undefined ? {} : { reason }),
        }),
      );
    const switched: Promise<void> = switchOn(folder, tool)
      .then(
        (result) => {
          journal(
            result.kind,
            result.kind === "refused" ? result.reason : undefined,
          );
          // As after the switch itself: Integrace read again (Nástroje
          // read the recorded selection every time).
          integrations.forget();
        },
        () => journal("failed"),
      )
      .finally(() => switching.delete(switched));
    switching.add(switched);
    // The sessions hand this same outcome to its holder (`start`, `poll`).
    switchOf.set(signedIn, switched);
  };
  // A sign-in's outcome is answered once its own switch followed it, so the
  // page's reading after it shows the switch as it is; bounded, where the
  // Folder is held longer the page's next reading shows it.
  const switchedAfter = async (outcome: LoginState) => {
    const switched =
      outcome.kind === "signed-in" ? switchOf.get(outcome) : undefined;
    if (switched === undefined) return;
    let late: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        switched,
        new Promise<void>((resolve) => {
          late = setTimeout(resolve, switchWaitMs);
        }),
      ]);
    } finally {
      clearTimeout(late);
    }
  };
  // The curated logins of this Launchpad (decision F19): in memory, held by
  // the browser that started each one through its session handle, ended on
  // completion, cancel, expiry and shutdown.
  // A running gh session asks the Team rule again, on this Folder's current
  // preset, before every step that changes the account or the Machine
  // (Matěj 2026-09-28).
  // The start and the end of each sign-in go to this process's journal (the
  // unit's journal on a Machine): the tool and the outcome, nothing else.
  // codex and claude sign in through the same sessions (F19's addendum of
  // 2026-10-15): their page opens in the Environment browser of a Remote
  // Environment, shown in the right panel (codex by code opens nothing: its
  // page and code go to the page, F19's addendum of 2026-10-21); the
  // sessions ask the requested CLI afresh whether the Organization provides
  // it; afterwards the running services read the sign-in, and the AI is read
  // again.
  const logins = createLoginSessions({
    ...toolsWithProofs,
    journal: (journaled) => {
      console.log(JSON.stringify({ scope: "tools-login", ...journaled }));
      // A sign-in that ends, even with nobody polling it, changes what the
      // tools report.
      if (journaled.event === "end") toolsReading.forget();
      if (journaled.event === "end" && isAiProvider(journaled.tool)) {
        ai.forget();
        setup.forget();
      }
    },
    afterSignIn: switchOnAfter,
    signInPage: launchpadSignInPage(entry, () =>
      integrationSeams?.environmentBrowser !== undefined
        ? integrationSeams.environmentBrowser
        : environmentBrowserOf(entry, launchpadHoldOf(holder)),
    ),
    reload: (tool, signedIn) =>
      reloadAiServices({
        ...toolsEnvironment,
        tool,
        signedIn,
        env: process.env,
        // A hosted Environment's Chat defaults follow the sign-in (F51's
        // addendum of 2026-11-24); a workstation has no managed Chat.
        ...(entry === null ? {} : { folder }),
      }),
    ...curatedOptions.login,
    refused: async (tool, action) =>
      githubLoginRefused(await folderPreset(folder), tool, action),
  });
  const installing = new Set<string>();
  const owners = createOwnerCheck(toolsEnvironment);
  // What this Environment's identity is in an Organization, for what the page
  // offers and the prompts it hands out. A public Environment's visitors are
  // nobody's members, whatever its account answers: no muted "+ Nový modul"
  // and no request there.
  const roleIn = async (login: string | undefined) => {
    const role = await owners.role(login, await folderPreset(folder));
    return publicEnvironment && role === "member" ? null : role;
  };
  // What people wrote for "+ Nový modul", until Chat fetches it.
  const briefs = createPromptBriefs();
  const repositories = createRepositoryCheck(toolsEnvironment);
  const chatPrompts = createChatPromptCheck(toolsEnvironment);
  // What this Environment still lacks (root decision 0188), for the shell
  // document's `setup` and the prompt `prepare-content`: GitHub's sign-in of
  // its person (on the Automated Environment its persona's), kept a minute,
  // and its content as the content routes report it (below).
  const github = createGithubProbe(toolsWithProofs);
  let closing = false;
  // Ends the brain's wait for Machines' handover mark when this closes.
  const brainAtStartStop = new AbortController();
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    // No other origin frames what the Launchpad answers, so none can lead a
    // click into it. The pages the Environment's other apps do frame name
    // them instead (`newTabPageHeaders`, `screenPageHeaders`).
    "Content-Security-Policy": "frame-ancestors 'self'",
  };
  // The Files page (decision F35): the Operator's Documents folder.
  const files = createFilesRoutes({ host: documentsHost, headers });
  // The Environment's vault (decisions F43, F53): its routes journal the
  // operation, the outcome and a fixed reason, never a value.
  const vaultJournal = (entry: object) =>
    console.log(JSON.stringify({ scope: "tools-vault", ...entry }));
  const defaultVault =
    vaultHost === undefined
      ? processVaultHost({
          folder: async () => folder,
          env: process.env,
          platform: toolsEnvironment.platform,
          run: toolsEnvironment.run,
          journal: vaultJournal,
        })
      : undefined;
  // The setup in which the vault becomes ready turns the agents' switch on
  // in this Launchpad's Folder (decision F53): the default host does so
  // already, a given one gets it here.
  const vaultHostOf = (): VaultHost =>
    vaultHost === undefined
      ? (defaultVault as VaultHost)
      : {
          ...vaultHost,
          journal: vaultHost.journal ?? vaultJournal,
          enableForAgents:
            vaultHost.enableForAgents ?? (() => enableVaultForAgents(folder)),
        };
  // Whether the Apps column lists Trezor here, as the vault core answers now
  // (`vaultInAppsOf`, from local files only). On a public Environment it is
  // also whether Trezor is there at all (plan DEV-6668 slice 6, #499): only
  // with its own vault, the handover's `vault`; without it, its page and API
  // answer as absent.
  const vaultListedHere = () => vaultInAppsOf(vaultHostOf(), publicEnvironment);
  const vault = createVaultRoutes({
    host: vaultHostOf,
    // A closing Launchpad starts no setup (`start` asks it last).
    closing: () => closing,
  });
  // Settings → Vault, Nastavení → Trezor (root decision 0198 point 5, F53's
  // addendum of 2026-10-14): the page, and the membership of the person the
  // gateway admitted, over the same core and the same journal.
  const vaultPage = createVaultPageRoutes({
    host: vaultHostOf,
    setup: () => vault.running(),
    headers,
  });
  // Apps → Brain (plan LZD-0033 R11b): the person's memory, read only, only
  // on a Personal Environment that is not public (a public one has no
  // person's memory to show).
  const memory = createMemoryRoutes({
    here: async () => {
      if (publicEnvironment) return false;
      const current = await withFolderReadLock(state, () =>
        readFolderState(state),
      );
      const preset = current.preferences.preset.name;
      return (
        Object.hasOwn(presetKinds, preset) &&
        environmentKind(preset as PresetName, current.preferences.machine) ===
          "personal"
      );
    },
    host: () => memoryHost ?? processMemoryHost(),
    headers,
  });
  // An agent's secret request (decision F54): the same vault host, so the
  // page and `lazurio vault request` share one store and one lock.
  const vaultRequests = createVaultRequestRoutes({
    host: vaultHostOf,
    headers,
  });
  // A personal Environment connects its person's own Bitwarden (root
  // decision 0203 point 7): the same vault host, and the one setup of the
  // Tools row creates its vault right after.
  const vaultConnection = createVaultConnectionRoutes({
    host: vaultHostOf,
    setup: () => vault.handle(vaultRoutePaths.setup),
    running: () => vault.running(),
    headers,
  });
  // Executor (decision F44): its setup journals the outcome and a fixed
  // reason, never a path, an output or a value.
  const executorJournal = (entry: object) =>
    console.log(JSON.stringify({ scope: "tools-executor", ...entry }));
  const defaultExecutor =
    executorHost === undefined
      ? processExecutorHost({
          hostedFolder: hostedOperatorFolder,
          env: process.env,
          platform: toolsEnvironment.platform,
          run: toolsEnvironment.run,
          journal: executorJournal,
        })
      : undefined;
  const executor = createExecutorRoutes({
    host: () =>
      executorHost === undefined
        ? (defaultExecutor as ExecutorHost)
        : {
            ...executorHost,
            journal: executorHost.journal ?? executorJournal,
          },
    // A closing Launchpad starts no setup (`start` asks it last).
    closing: () => closing,
  });
  // Content installation: one job at a time per Folder, over the same core
  // as `lazurio organization install` and `lazurio personalspace install`.
  const content = createContentRoutes({
    folder,
    headers,
    personalspace: personalspace.decide,
    // The content never before AI (root decision 0201 point 3, the same
    // rule as the page's `contentBlockedBy`): where the Environment has the
    // onboarding (the Automated one too, F27's addendum of 2026-10-30), an
    // AI that every CLI answered is missing refuses the start. One that
    // could not be checked does not.
    refuseInstall: async () => {
      const preset = await folderPreset(folder).catch(() => undefined);
      if (preset === undefined || !hasOnboarding(preset) || publicEnvironment)
        return null;
      return (await ai.state()).state === "missing" ? "ai-missing" : null;
    },
    host: () =>
      contentHost ??
      processContentHost({
        env: process.env,
        platform: toolsEnvironment.platform,
        tools: toolsEnvironment,
        base: installed?.base,
        prepare: async (name) => preparationAnswer(await modules.prepare(name)),
      }),
  });
  const contentState: ContentReader = contentReader ?? content;
  // Nová karta (decision F47 points 4 and 6-8): the overview, the actions on
  // the view's hub and the Launchpad's holder file, only where the entry
  // routes the Environment browser's view.
  const browser = browserEntryOf(entry);
  // An update restarts this supervised Launchpad but not the view, whose unit
  // text stays the same: restart the installer's view when it still runs
  // another installation, so the installed version's hub holds the tabs
  // (decision F47, #334).
  if (browser !== undefined && installed !== undefined)
    void restartStaleBrowserView({
      base: installed.base,
      platform: process.platform,
      entry: browser,
      run: runProcess,
      env: process.env,
      executable: process.execPath,
    })
      .catch(() => "unknown" as const)
      .then((outcome) => {
        if (outcome === "restarted" || outcome === "failed")
          console.log(
            JSON.stringify({
              scope: "browser-view",
              event: `stale-${outcome}`,
            }),
          );
      });
  const holder =
    browser === undefined
      ? null
      : launchpadHolderOf(newTabHost.runtimeDirectory, {
          bootClock: newTabHost.bootClock,
          readFile: newTabHost.readFile,
          log: newTabHost.log,
        });
  // Integrace (decision F42): one reading and the connect sessions of this
  // Launchpad, journaled as the operation, the app and the outcome only.
  // The account's Executor: Integrace drives it, and the Organization's
  // company apps are applied to it (decision F42 addendum (c) of 2026-10-14).
  const integrationExecutor = () =>
    integrationSeams?.executor !== undefined
      ? integrationSeams.executor
      : processExecutorEndpoint(process.env);
  // The operator's Codex, once this Launchpad knows it keeps it (decision
  // F42's addendum of 2026-10-27): ChatGPT's apps follow what the Folder
  // records, at the start, after the Organization's settings and after the
  // person's choice. Null until then and where it never does.
  let codexApps: CodexAppsInput | null = integrationSeams?.codexApps ?? null;
  const integrations = createIntegrationsRoutes({
    applications: async (request, forChat) => {
      const owner = startPreferences.machine?.owner;
      if (
        !entry ||
        !trust ||
        applicationsWithheld ||
        owner?.kind !== "organization"
      )
        return [];
      let key: string | null;
      if (forChat) {
        // A handover can change while the Folder still records a Work
        // Environment. Never rely on the shell label or a stale owner.
        const live = await liveContext();
        if (
          "environment" in live ||
          live.entry?.audience === "public" ||
          live.entry?.launchpad.external_origin !== entry.externalOrigin ||
          live.entry.t3code.external_origin !== entry.t3codeOrigin ||
          live.owner.kind !== "organization" ||
          live.owner.organization !== owner.organization
        )
          return null;
        key = live.owner.organization_key ?? null;
      } else {
        key = await (hostedOptions.ownerKey ?? handoverOwnerKey)();
      }
      const organization =
        key ??
        ownedOrganizationSlug(await catalog.read(), owner.organization, null);
      return organization === null
        ? null
        : applicationOffers(
            organization,
            await trust.account(request),
            trust.entry.externalOrigin,
            forChat,
          );
    },
    team: startPreferences.preset.name === "hosted-organization-team",
    admits: async (origin) => {
      const result = await mcpProbe(origin);
      return result.admits
        ? true
        : result.reason === "unreachable"
          ? null
          : false;
    },
    folder,
    // Its reading of the tools has the sign-ins: gh's SSH proof is the one
    // this Launchpad keeps.
    tools: toolsWithProofs,
    headers,
    seams: () => ({
      executor: integrationExecutor(),
      environmentBrowser:
        integrationSeams?.environmentBrowser !== undefined
          ? integrationSeams.environmentBrowser
          : environmentBrowserOf(entry, launchpadHoldOf(holder)),
      // A direct sign-in returns to the Launchpad in the person's own
      // browser, through the gateway it passes to reach the Launchpad
      // (decision F42, addendum of 2026-10-13).
      oauthCallback:
        integrationSeams?.oauthCallback !== undefined
          ? integrationSeams.oauthCallback
          : entry === null
            ? null
            : `${entry.externalOrigin}/api/integrations/oauth/callback`,
      // Whether Lazurio sets Executor up here: F44's context of this
      // Launchpad's Executor host.
      executorContext:
        integrationSeams?.executorContext ??
        (() =>
          (executorHost === undefined
            ? (defaultExecutor as ExecutorHost)
            : executorHost
          ).context()),
      executorPresent: integrationSeams?.executorPresent,
      policy: integrationSeams?.policy,
      composioOrganization: integrationSeams?.composioOrganization,
      catalog: integrationSeams?.catalog,
      now: integrationSeams?.now,
      // After a company app's sign-in in the Environment browser, its
      // Microsoft session there goes (agents use that browser too).
      forgetMicrosoftSignIn:
        integrationSeams?.forgetMicrosoftSignIn !== undefined
          ? integrationSeams.forgetMicrosoftSignIn
          : forgetMicrosoftSignInOf(entry),
      codexApps,
      microsoft365RegistersAddress:
        integrationSeams?.microsoft365RegistersAddress,
      bindAppReturn:
        integrationSeams?.bindAppReturn !== undefined
          ? integrationSeams.bindAppReturn
          : trust === null
            ? null
            : trust.bindIntegration,
    }),
    journal: (line) => {
      if (line.level === "error") console.error(JSON.stringify(line));
      else console.log(JSON.stringify(line));
    },
  });
  // SSH from the person's devices (decision F49): the keys of this account
  // and the settings a computer writes; journaled as the operation, the
  // outcome and the key's public fingerprint.
  const ssh = createSshRoutes({
    host: async () => {
      const current = await withFolderReadLock(state, () =>
        readFolderState(state),
      );
      return {
        ...sshHost,
        machine: current.preferences.machine,
        folder: await realpath(folder),
        localProject: deviceAgentServed(
          current.preferences.preset.name,
          current.preferences.machine,
        ),
      };
    },
    headers,
    journal: (line) => console.log(JSON.stringify(line)),
  });
  // People's computers for agents (decision F75, Agent Desktop in Lazurio App):
  // the list in Settings → Connections and the removal, over F49's account
  // and this account's Executor; journaled as the operation, the outcome
  // and the computer's id.
  const computersHost = async (): Promise<ComputersHost> => {
    const current = await withFolderReadLock(state, () =>
      readFolderState(state),
    );
    return {
      ...sshHost,
      executorCommand: () => installedEntry(sshHost.home),
      executor: integrationExecutor(),
      allowed: async () => computersAllowed(current.preferences.preset.name),
      locale: async () =>
        current.preferences.profile.locale === "cs" ? "cs" : "en",
      version: embeddedIdentity().version,
    };
  };
  // A computer's line of the old SSH path (contract v0) would let it around
  // the gateway: the installed Launchpad removes every such line once as it
  // starts, and every other line stays byte for byte; journaled by id only.
  // Only the installed one: any other Launchpad (a source checkout, a test)
  // never writes the account's authorized_keys.
  void (
    installed === undefined
      ? Promise.resolve({ removed: [], failed: [] })
      : cleanupSshComputers(sshHost)
  ).then(
    (cleaned) => {
      if (cleaned.removed.length > 0 || cleaned.failed.length > 0)
        console.log(
          JSON.stringify({
            scope: "computers",
            operation: "cleanup-ssh",
            removed: cleaned.removed.join(","),
            failed: cleaned.failed.join(","),
          }),
        );
    },
    () => undefined,
  );
  // The computer's own session (contract v3): a WebSocket the Environment's
  // gateway admitted and whose proof the Launchpad checks, never a browser
  // session. Until the hosted entry names the helper's check endpoint there
  // is no `verifyGatewayProof`, and the route answers 404.
  // A computer's session (contract v3): admitted only by the gateway helper's
  // session proof, which this Launchpad checks itself at the helper's check
  // endpoint named by the Machine's binding, never by a forwarded header.
  const computerAttach = createComputerAttach({
    home: sshHost.home,
    uid: sshHost.uid,
    ...(computersChannel === null
      ? {}
      : {
          verifyGatewayProof: createComputerSessionCheck({
            checkUrl: computersChannel.sessionCheckUrl,
            assignedSubject: computersChannel.assignedSubject,
          }).verifyGatewayProof,
        }),
    version: embeddedIdentity().version,
    servers: attachServers(computersHost),
    journal: (line) => console.log(JSON.stringify(line)),
  });
  const computers = createComputersRoutes({
    host: computersHost,
    headers,
    journal: (line) => console.log(JSON.stringify(line)),
  });
  // Settings → Connections → Telefon přes ChatGPT (decision F71): the
  // Codex daemon's remote control, one pending pairing in this process's
  // memory; journaled without any code.
  const connections = createConnections(
    connectionsHost ??
      processConnectionsHost({
        env: process.env,
        platform: process.platform,
        run: toolsEnvironment.run,
        ai,
        kind: async () => {
          const current = await withFolderReadLock(state, () =>
            readFolderState(state),
          );
          const preset = current.preferences.preset.name;
          return Object.hasOwn(presetKinds, preset)
            ? environmentKind(preset as PresetName, current.preferences.machine)
            : null;
        },
        folder: () => realpath(folder),
      }),
    { journal: (line) => console.log(JSON.stringify(line)) },
  );
  const connectionRoutes = createConnectionsRoutes({
    connections: () => connections,
    headers,
  });
  // The Environment's theme (root decision 0208): one record of this Folder
  // in the install base, which `lazurio theme` changes too; a development run
  // without a base keeps it in memory (src/theme/record.ts). Read by
  // `/.lazurio/shell.json` and the page's boot document, changed by
  // Settings → Obecné; fixed on a public Environment, by the entry recorded
  // at start, the one rule that withholds Nástroje and Trezor there: every
  // read there is the default Lazurio, whatever the record kept from before
  // says (root decision 0208 point 6), and every change is refused.
  const themeStore: ThemeStore = fixedThemeReads(
    installed?.base === undefined
      ? memoryThemeStore()
      : fileThemeStore(installed.base, folder),
    () => publicEnvironment,
  );
  const themes = createThemeRoutes({
    store: themeStore,
    headers,
    fixed: () => publicEnvironment,
    journal: (line) => console.log(JSON.stringify(line)),
  });
  // The sign by Buddy GEN4's avatar (plan LZD-0033): one follower of the
  // shared T3 Code for the whole Launchpad, and the streams that pass it on.
  const buddySignal = buddySignalFollowerFor(
    entry,
    installed?.buddySignalAtStart,
  );
  const buddySignalStreams = new Set<() => void>();
  // Which one tab, on any origin of the shell, tells a change of the sign.
  // The person's choice of notices, one for the Environment: a claim while
  // it is off loses, whichever page made it.
  const buddyNoticesChoice = createNoticesChoiceHolder(toolsEnvironment.home);
  const buddyNoticeClaims =
    buddySignal === null
      ? null
      : createBuddyNoticeClaims(
          buddySignal.current,
          Date.now,
          () => buddyNoticesChoice.current() === "on",
        );
  // His persona (decision F65): read and changed from Začínáme and
  // Nastavení → Buddy over F64's core, the change applied as `lazurio buddy
  // persona --apply` applies it, and finished here once he is idle. Its
  // journal never names a name, a value or a revision.
  const folderLocale = async () =>
    (await withFolderReadLock(state, () => readFolderState(state))).preferences
      .profile.locale;
  const buddyNamed = buddyGeneration(entry ?? undefined) === 4;
  // His window here: the entry also names its origin. Without it the
  // Launchpad shows no Buddy, and his routes answer 404 (decision F63).
  const buddyWindow = entry !== null && buddyWindowOrigin(entry) !== undefined;
  const buddyPersona = createPersonaSave({
    home: toolsEnvironment.home,
    folder,
    apply: () =>
      applyBuddyPersona(
        { tools: toolsEnvironment, env: process.env },
        { folder, apply: true },
      ),
    // Buddy GEN4: owed while ~/Buddy is not what the persona renders.
    ...(buddyNamed ? { owed: () => buddyFolderOwed(folder) } : {}),
    journal: (line) =>
      console.log(JSON.stringify({ scope: "buddy-persona", ...line })),
  });
  const buddy = createBuddyRoutes({
    present: () => buddyWindow,
    facts: () => buddyFactsOf(entry, buddyService),
    persona: buddyPersona,
    locale: folderLocale,
    headers,
    // His bubble in Chat and Automate reads his step from the shell
    // document's `setup`, which is read anew once it changed.
    changed: () => setup.forget(),
  });
  const newTab = createNewTabRoutes({
    browser,
    holder,
    host: newTabHost,
    catalog: catalog.read,
    modules: running,
    served: (module, named) =>
      modules.served(`${module.org}/${module.module}`, module.app, named),
    headers,
  });
  // The Organization's settings (root decision 0194, decision F45), on an
  // Organization's Environment only: asked every two minutes, at once when
  // the page opens and on a refresh, and applied to the Folder; Integrace
  // reads again whenever they change it. Its journal says what happened,
  // never a value.
  const settings = await launchpadSettingsPoller({
    folder,
    base: installed?.base,
    tools: toolsEnvironment,
    journal: (line) => console.log(JSON.stringify(line)),
    onApplied: () => integrations.forget(),
    executor: integrationExecutor,
    // ChatGPT's apps in Codex once the Folder took the settings: the item
    // `integrations.chatgpt_apps.allowed` says how it went.
    chatgptApps: () => chatgptAppsItem(folder, codexApps),
    seams: organizationSettingsSeams,
  }).catch(() => {
    // The Launchpad serves without them; the Folder keeps what it records.
    console.log(
      JSON.stringify({ scope: "organization-settings", event: "unavailable" }),
    );
    return null;
  });
  // The shell document's `setup` from the last reading, never awaited (F36's
  // addendum of 2026-10-08): the forks' column head says what is missing
  // once it is known, and no page waits for GitHub to learn it.
  // Beside it, from the same reading, whether Buddy is open (F60's addendum
  // of 2026-11-09, buddy-gate.ts): his bubble is in the document only then.
  const buddyService: ServiceRun = {
    run: toolsEnvironment.run,
    env: serviceEnvironment(process.env),
  };
  const setup = createSetupCache<
    Readonly<{ setup: ShellSetup | undefined; buddyOpen: boolean }>
  >(async () => {
    const current = await withFolderReadLock(state, () =>
      readFolderState(state),
    );
    const preset = current.preferences.preset.name;
    if (!hasOnboarding(preset) || publicEnvironment)
      return { setup: undefined, buddyOpen: false };
    // The Automated Environment's soft check (F27's addendum of
    // 2026-10-30): the responsible user's own account where the persona's
    // belongs counts as missing, as Začínáme counts it.
    const responsible = responsibleLogin(preset, current.preferences.machine);
    const [reading, signIn, read, buddyRead] = await Promise.all([
      ai.state(),
      github.reading(),
      readContent(contentState),
      // Buddy's step where the entry names him (decision F65): whether his
      // names were confirmed, and whether the shared T3 Code that carries
      // him runs, for his bubble.
      entry === null || buddyWindowOrigin(entry) === undefined
        ? undefined
        : Promise.all([
            buddyFactsOf(entry, buddyService),
            buddyPersona.read(),
            buddyT3Active(buddyService, entry),
          ]).then(([facts, persona, t3]) => ({
            fact: {
              signIn: buddyStatus(facts).signIn.state,
              confirmed: namesStep(persona, buddyNamed),
            },
            open: buddyOpenOf(facts, namesConfirmed(persona, buddyNamed), t3),
          })),
    ]);
    return {
      setup: shellSetup({
        preset,
        ai: reading.state,
        github: ownAccount(signIn.account, responsible)
          ? "own-account"
          : signIn.state,
        ...read,
        ...(buddyRead === undefined ? {} : { buddy: buddyRead.fact }),
      }),
      buddyOpen: buddyRead?.open === true,
    };
  });
  // The boot document of the page (F36's addendum of 2026-10-08, boot.ts):
  // what this Launchpad knows from the Folder alone, under one short read of
  // its state, and whether the Apps column lists Trezor from the vault's
  // local facts (F53's addendum of 2026-10-18 (3), never failing). None when
  // that fails or takes longer than a moment: the page then reads it all
  // itself, as before.
  // The catalog as this Launchpad keeps it, with the last synchronization's
  // answer on each guest: one whose access was lost stays checked out, Apps
  // hides it and every view names it by its slot's id (F67's addenda of
  // 2026-11-01 and 2026-11-22). The page's boot document and `/api/catalog`
  // both read it. Without a record nothing is marked.
  const lastSync = async () =>
    syncHost === undefined
      ? null
      : await readSyncRecord(syncHost.lockDirectory, folder);
  async function guardedCatalog(): Promise<Catalog> {
    return withGuestAccess(await catalog.read(), await lastSync());
  }

  const skills = createSkillsRoutes({
    folder,
    catalog: () => catalog.read(),
    refused: async () => refusedCheckouts(await lastSync()),
    // It answers what the space holds, so never from a decision grown old.
    holder: personalspace.decide,
    // The root repository is the one the last synchronization read of the
    // Organization's own declaration.
    writes: async (root) => {
      const [{ organizations }, record, preset] = await Promise.all([
        catalog.read(),
        lastSync(),
        folderPreset(folder),
      ]);
      const repository = record?.find(
        (entry) => entry.kind === "root" && entry.root === root,
      )?.repository;
      return repositories.write({
        organization: organizations.find(
          (each) => `organizations/${each.directory}` === root,
        )?.forgeLogin,
        page: repository && `https://github.com/${repository}`,
        preset,
      });
    },
    headers,
  });
  /** Whether the screens answer here: only for the Chat whose left panel the
   * handover, as read just now, permits. Everywhere else nothing of the new
   * web is there. */
  const screensHere = async () =>
    permitsChatPanel(
      startPreferences.machine,
      await liveContext().catch(() => null),
    );

  /** The way to the same page in Chat, only while Chat answers this person;
   * null leaves the Launchpad's own page. */
  async function toChat(request: Request, url: URL): Promise<Response | null> {
    if (entry === null || trust === null || publicEnvironment) return null;
    const page = opensPage(request, url.search)
      ? chatPageOf(url.pathname, entry.t3codeOrigin)
      : null;
    if (
      page === null ||
      !(await screensHere()) ||
      !(await trust.chatAnswers(request, entry.t3codeOrigin))
    )
      return null;
    return new Response(null, {
      status: 302,
      headers: { ...headers, Location: page },
    });
  }

  /** The tailnet whose offline guide the client of this request keeps
   * (decision F41). Lazurio App keeps none: it is a node of the tailnet
   * itself, says why an Environment does not answer and opens it once it
   * does. A guide in place of that error would send its person to Tailscale
   * and stop the App from trying again. */
  const guideTailnet = async (request: Request): Promise<string | null> =>
    fromLazurioApp(request)
      ? null
      : (hostedOptions.offlineTailnet ?? machineTailnet)();
  async function pageBoot(request: Request): Promise<LaunchpadBoot | null> {
    let late: ReturnType<typeof setTimeout> | undefined;
    const read = (async () => {
      const [inputs, tailnet, theme, vaultInApps] = await Promise.all([
        readShellInputs(folder, {
          ownerKey: hostedOptions.ownerKey,
          liveContext,
          lockWaitMs: bootLockWaitMs,
          catalog: guardedCatalog,
        }),
        guideTailnet(request),
        themeStore.read(),
        vaultListedHere(),
      ]);
      return launchpadBoot({
        ...inputs,
        entry,
        tailnet,
        theme: shellThemeOf(theme),
        vaultInApps,
        // Buddy's bubble as the last reading knows him (F60's addendum of
        // 2026-11-09); none before the first one.
        buddyOpen: hasOnboarding(inputs.preset)
          ? setup.peek()?.buddyOpen === true
          : false,
        ...(buddySignal === null ? {} : { buddySignal: buddySignal.current() }),
      });
    })().catch(() => null);
    try {
      return await Promise.race([
        read,
        new Promise<null>((resolve) => {
          late = setTimeout(() => resolve(null), bootWithinMs);
        }),
      ]);
    } finally {
      clearTimeout(late);
    }
  }
  // Behind the gateway, the page or one of its static assets from the inner
  // listener, after admission (F36's addendum of 2026-10-08). The page is
  // never stored and carries its boot document; an asset's caching is
  // `assetCaching`'s: the bundle's content-hashed files a year whatever the
  // inner listener says, since the compiled executable serves them with no
  // caching at all (#532); another asset the inner listener's (the fonts and
  // the stones immutable, the shell's script revalidated by its ETag); one
  // without its own is not stored, and neither is a missing asset. A page
  // may add headers of its own: only Nová karta's
  // (`newTabPageHeaders`) and a screen's (`screenPageHeaders`) do.
  async function fromShell(
    request: Request,
    path: string,
    status: (page: Response) => number,
    pageHeaders: Readonly<Record<string, string>> = {},
  ): Promise<Response> {
    if (shell === null) throw new Error("No inner listener");
    const page = await shell.get(path, request.headers.get("accept"));
    const type = page.headers.get("content-type") ?? "application/octet-stream";
    const body = request.method === "HEAD" ? null : page.body;
    if (page.ok && type.startsWith("text/html")) {
      const answer = new Response(body, {
        status: status(page),
        headers: { ...headers, ...pageHeaders, "Content-Type": type },
      });
      if (request.method === "HEAD") return answer;
      const boot = await pageBoot(request);
      // Someone opened the Launchpad: what the Environment lacks is read now
      // (not as the Launchpad starts, when the Folder's operations need its
      // lock), so that Chat and Automate, whose column head reads the shell
      // document once per load, find it when they open. The Organization's
      // settings are asked now too, never twice within a short while. The
      // Launchpad's own page reads the tools with their sign-ins on its load:
      // they are read now, while its files load (tools-reading.ts), but on a
      // public Environment, which has none (Nová karta and a screen of
      // Files read none either).
      void setup.peek();
      void settings?.nudge();
      const { pathname } = new URL(request.url);
      if (
        !publicEnvironment &&
        pathname !== newTabPagePath &&
        !webPagePaths.includes(pathname)
      )
        toolsReading.warm();
      return boot === null ? answer : withBoot(answer, boot);
    }
    const kept: Record<string, string> = {};
    const cacheControl = page.headers.get("cache-control");
    const etag = page.headers.get("etag");
    if (page.ok) kept["Cache-Control"] = assetCaching(path, cacheControl);
    if (page.ok && etag !== null) kept.ETag = etag;
    if (kept.ETag !== undefined && notModified(request, kept.ETag)) {
      await page.body?.cancel().catch(() => undefined);
      return new Response(null, {
        status: 304,
        headers: { ...headers, ...kept },
      });
    }
    return new Response(body, {
      status: status(page),
      headers: { ...headers, ...kept, "Content-Type": type },
    });
  }
  // The gateway's `ensure` (launchpad-parity B5), after its admission or as
  // the loopback entry's readiness call (`isLocalEnsure`): the module's
  // default app runs, or the typed reason why not.
  /** A Module app's page in STAGING (module-page.ts): the app's address and
   * public origin from the catalog and the address the Launchpad composes,
   * never from the request. Not ready is 503, as the gateway's `ensure`
   * answers it, and an unknown app 404. */
  async function answerModulePage(
    request: Request,
    server: Pick<Server<undefined>, "timeout">,
    page: Readonly<{ id: string; path: string }>,
    person: AdmittedPerson,
  ): Promise<Response> {
    const response = (body: unknown, status: number) =>
      Response.json(body, { status, headers });
    if (trust === null) return response({ error: "not-found" }, 404);
    server.timeout(request, 30);
    let status: Awaited<ReturnType<typeof modules.ensure>>;
    try {
      status = await modules.ensure(page.id, { mayStart: false });
    } catch {
      return response({ error: "operation-failed" }, 503);
    }
    if (status.kind !== "module") return response({ error: "not-found" }, 404);
    if (!status.healthy || status.runtime === null)
      return response({ error: "not-ready" }, 503);
    const entry = await modules.entrypoint(page.id);
    if (entry === null) return response({ error: "not-found" }, 404);
    return deliverModulePage({
      request,
      target: page,
      origin: new URL(status.runtime.url).origin,
      entry,
      cookieName: trust.entry.authCookieName,
      person,
    });
  }
  async function answerEnsure(
    request: Request,
    server: Pick<Server<undefined>, "timeout">,
    encoded: string,
    mayStart: boolean,
  ): Promise<Response> {
    const response = (body: unknown, status = 200) =>
      Response.json(body, { status, headers });
    if (request.method !== "GET")
      return response({ error: "method-not-allowed" }, 405);
    if (closing) return response({ error: "closing" }, 503);
    let id: string;
    try {
      id = decodeURIComponent(encoded);
    } catch {
      id = "";
    }
    // The wait for health is bounded below the request's idle deadline.
    server.timeout(request, 30);
    try {
      const result = await modules.ensure(id, {
        mayStart,
        ...(hostedOptions.ensureWaitMs === undefined
          ? {}
          : { waitMs: hostedOptions.ensureWaitMs }),
      });
      // A navigation's `ensure` is an Open (root decision 0212 point 4).
      if (mayStart) opened(result);
      const status = ensureStatus(result);
      return status === 204
        ? new Response(null, { status, headers })
        : response(result, status);
    } catch {
      return response({ error: "operation-failed" }, 503);
    }
  }
  const nativeChatRoutes = createNativeChatPairingRoutes({
    seams: nativeChatSeams,
    enabled: () => nativeChatEnabled,
    isClosing: () => closing,
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: entry === null ? 0 : entry.listenPort,
    development: false,
    // Uploads stream to disk, so bodies may be large; every JSON route reads
    // its body through `readJsonBody`, bounded at 16 KiB.
    maxRequestBodySize: maxRequestBytes,
    ...(trust === null ? { routes: pageRoutes } : {}),
    websocket: computerAttach.websocket,
    async fetch(request, server) {
      const origin = `http://127.0.0.1:${server.port}`;
      const url = new URL(request.url);
      const response = (body: unknown, status = 200) =>
        Response.json(body, { status, headers });
      // Whom the gateway's own answer to this request's admission named, by
      // the subject and the Lazurio username: used only for the membership
      // of the Environment's vault (decision F11's amendments of 2026-10-14
      // and 2026-10-16). Locally nobody is named.
      let person: AdmittedPerson = nobody;
      // A computer's session (contract v3): the one route the gateway passes
      // without a browser session, so answered before every admission; on a
      // hosted Environment only on its own Host, and only with the gateway's
      // proof, which the Launchpad checks itself.
      if (computerAttach.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        if (
          trust !== null &&
          request.headers.get("host") !==
            new URL(trust.entry.externalOrigin).host
        )
          return response({ error: "denied", reason: "host-mismatch" }, 401);
        return computerAttach.upgrade(
          request,
          server,
          server.requestIP(request)?.address ?? null,
        );
      }
      // Dedicated native chat pairing & loopback revocation (decisions 0157,
      // 0214 and 0252): strictly disjoint from browser cookie self-pairing,
      // loopback-only (loopback peer AND loopback listener Host so reverse-
      // proxied external requests never reach it), verified server-to-server
      // against the gateway helper.
      if (nativeChatRoutes.handles(url.pathname)) {
        if (
          !loopbackPeer(server.requestIP(request)?.address ?? null) ||
          !isLoopbackListenerHost(request.headers.get("host"), server.port ?? 0)
        )
          return response({ error: "denied" }, 403);
        server.timeout(request, 45);
        return nativeChatRoutes.handle(request, url);
      }
      const ensureRequest = ensureRoute.exec(url.pathname);
      // The readiness call of the gateway's loopback entry for the
      // Environment browser (#504): an `ensure` without a session, answered
      // before the admission and nothing else (`isLocalEnsure`).
      if (
        trust !== null &&
        ensureRequest !== null &&
        isLocalEnsure(
          {
            headers: request.headers,
            peer: server.requestIP(request)?.address ?? null,
          },
          server.port ?? 0,
        )
      )
        return answerEnsure(
          request,
          server,
          ensureRequest[1] as string,
          localEnsureMayStart(request.headers),
        );
      // The shell's script and fonts for a Module's app in DEV, straight on
      // loopback (`isLocalShellAsset`): public, so before the admission.
      if (
        trust !== null &&
        isLocalShellAsset(
          {
            method: request.method,
            pathname: url.pathname,
            headers: request.headers,
            peer: server.requestIP(request)?.address ?? null,
          },
          server.port ?? 0,
        )
      )
        return localShellAsset(request, url.pathname);
      if (trust !== null && shell !== null) {
        // Hosted: the gateway's admission, revalidated here; the request's
        // own URL is loopback and is not evidence of anything.
        const admission = await trust.admit(request);
        if (!admission.ok)
          return response({ error: "denied", reason: admission.reason }, 401);
        person = { subject: admission.subject, username: admission.username };
        // A Module app's page in STAGING, delivered with Lazurio's element
        // (module-page.ts): only after this admission, only a page.
        const page = modulePageTarget(url);
        if (page !== null) {
          if (request.method !== "GET" && request.method !== "HEAD")
            return response({ error: "method-not-allowed" }, 405);
          if (closing) return response({ error: "closing" }, 503);
          return answerModulePage(request, server, page, person);
        }
        if (
          (request.method === "GET" || request.method === "HEAD") &&
          placeOfPath(url.pathname) !== null
        ) {
          // A Files link: a regular file is its download, through the same
          // admission as the page; a folder, or anything not served, is
          // the page, which says what is there, or its place in Chat.
          if (closing) return response({ error: "closing" }, 503);
          let answer: Awaited<ReturnType<typeof files.page>>;
          try {
            answer = await files.page(request, server, url);
          } catch {
            return response({ error: "operation-failed" }, 500);
          }
          if (answer instanceof Response) return answer;
          const inChat = await toChat(request, url);
          if (inChat !== null) return inChat;
          return fromShell(request, url.pathname, (page) =>
            page.ok ? answer.status : page.status,
          );
        }
        // A guide video, answered here and not through the inner listener,
        // so that its byte range reaches it (guide-video-files.ts).
        if (
          (request.method === "GET" || request.method === "HEAD") &&
          isGuideVideoPath(url.pathname)
        )
          return guideVideoAnswer(
            request,
            url.pathname.slice(guideVideoPath.length),
          );
        // Contract v1's pairing page is gone: 404, never a page of the
        // shell.
        if (computers.handlesRetired(url.pathname)) return computers.retired();
        if (
          request.method === "GET" &&
          !url.pathname.startsWith("/api/") &&
          !isLazurioDocument(url.pathname)
        ) {
          // What a public Environment does not have answers as absent: the
          // page itself, which shows Apps or Settings in its place. Its
          // vault is read only for Trezor's own routes.
          if (
            (webPagePaths.includes(url.pathname) ||
              url.pathname.startsWith(webFilesPath)) &&
            !(await screensHere())
          )
            return response({ error: "not-found" }, 404);
          const inChat = await toChat(request, url);
          if (inChat !== null) return inChat;
          const route = pageRoute(url.pathname);
          const absent =
            publicEnvironment &&
            withheldInPublic(route, {
              vault: route.view === "vault" && (await vaultListedHere()),
            });
          return fromShell(
            request,
            `${url.pathname}${url.search}`,
            (page) => (page.ok && absent ? 404 : page.status),
            // Nová karta is framed only by the Environment's own apps (F47
            // point 1), a screen only by its Chat and Bots.
            entry === null
              ? {}
              : url.pathname === newTabPagePath
                ? newTabPageHeaders(entry)
                : webPagePaths.includes(url.pathname)
                  ? screenPageHeaders(
                      entry,
                      url.pathname,
                      browserEntryOf(entry)?.origin ?? null,
                    )
                  : {},
          );
        }
      } else if (!admitLocal(request, origin, token))
        return response({ error: "denied" }, 403);
      if (url.pathname === "/api/desktop/chat-image-actions") {
        if (entry === null) return response({ error: "not-found" }, 404);
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        const unavailable = () => response({ error: "unavailable" }, 503);
        if (closing) return unavailable();
        try {
          // The shell displays a Sensitive Environment as work. Only the
          // validated handover distinguishes it. Read it again on each use.
          const context = await liveContext();
          if (
            context.entry?.launchpad.external_origin !== entry.externalOrigin ||
            context.entry.t3code.external_origin !== entry.t3codeOrigin
          )
            return unavailable();
          // Only a Sensitive Environment carries an environment declaration.
          // Any future declaration also denies both actions by default.
          const allowed = !("environment" in context);
          return response({
            schema: "lazurio.chat-image-actions.v1",
            chatOrigin: entry.t3codeOrigin,
            download: allowed,
            copyAddress: allowed,
          });
        } catch {
          return unavailable();
        }
      }
      if (url.pathname === shellDocumentPath) {
        // The Lazurio shell's data (decision F36): this Environment, its
        // Organizations and the addresses of its apps, behind the same
        // admission as every read (the token locally, the gateway's session
        // hosted). Read-only, recomputed on every read from the catalog as
        // this Launchpad keeps it (catalog-reading.ts), but for what the
        // Environment lacks: that comes from the last reading and is never
        // awaited (F36's addendum of 2026-10-08), so the rail never waits
        // for GitHub.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        try {
          const [inputs, tailnet, theme] = await Promise.all([
            readShellInputs(folder, {
              ownerKey: hostedOptions.ownerKey,
              liveContext,
              catalog: catalog.read,
            }),
            guideTailnet(request),
            themeStore.read(),
          ]);
          // GitHub and the content only where the Environment has the
          // onboarding (setup-state.ts).
          const known = hasOnboarding(inputs.preset) ? setup.peek() : undefined;
          // From the disk and the update's unit, never the network; only for
          // Chat's own panel, which alone announces it. What cannot be read
          // is not announced and never costs the document.
          const updateTo = inputs.chatPanel
            ? await pill?.offered().catch(() => null)
            : null;
          // Whether the elements register the offline guide's worker
          // (decision F41): only where the worker's address serves it. The
          // Environment's theme always (root decision 0208). Buddy's bubble
          // only once he is open (F60's addendum of 2026-11-09).
          return response(
            withOfflineGuide(
              shellDocument({
                ...inputs,
                ...(known?.setup === undefined ? {} : { setup: known.setup }),
                theme: shellThemeOf(theme),
                buddyOpen: known?.buddyOpen === true,
                ...(buddySignal === null
                  ? {}
                  : { buddySignal: buddySignal.current() }),
                updateTo: updateTo ?? null,
              }),
              tailnet,
            ),
          );
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (
        url.pathname === offlineGuidePath ||
        url.pathname === offlineWorkerPath
      ) {
        // The offline guide (decision F41): the page an address of this
        // Environment shows when the network fails, and the worker that keeps
        // it. The page only where the Environment is a node of a tailnet; the
        // worker's address everywhere, elsewhere with the retiring worker, so
        // a worker installed before never outlives the guide. Behind the same
        // admission as every read, recomputed on every read from the kept
        // catalog.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        try {
          const tailnet = await guideTailnet(request);
          let page: string | null = null;
          if (tailnet !== null)
            page = offlineGuidePage(
              shellDocument(
                await readShellInputs(folder, {
                  ownerKey: hostedOptions.ownerKey,
                  liveContext,
                  catalog: catalog.read,
                }),
              ),
              tailnet,
            );
          if (url.pathname === offlineWorkerPath)
            return new Response(
              offlineWorker(page, embeddedIdentity().version),
              {
                headers: offlineWorkerHeaders,
              },
            );
          return page === null
            ? response({ error: "not-found" }, 404)
            : new Response(page, { headers: offlineGuideHeaders });
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      const promptRequest = promptRoute.exec(url.pathname);
      if (promptRequest !== null) {
        // A prepared prompt for Chat (prompts.ts): its id in the path, the
        // Organization's GitHub login as the only query. Only for whom the
        // prompt names; anyone else, an unknown id or Organization and any
        // failure get the same 404, never more (fail closed).
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        const notFound = () => response({ error: "not-found" }, 404);
        const id = promptRequest[1] as string;
        const login = url.searchParams.get("org");
        const keys = [...url.searchParams.keys()];
        if (keys.some((key) => key !== "org")) return notFound();
        const adoptionRequest = isAdoptionRequestId(id);
        if (isAdoptionPromptId(id) || adoptionRequest) {
          // A Marketplace adoption (plan DEV-6593): an offer and seed of the
          // catalog the page showed, while the Launchpad still serves it,
          // for an Organization of this Folder bound to the link's login,
          // only while its offer's release is recorded (prompts.ts
          // `adoptionDocument`). A member's request for one (F36's addendum
          // of 2026-11-05), only for an active member of that Organization.
          if (login === null || keys.length !== 1) return notFound();
          try {
            await marketplace.read();
            const organization = promptOrganization(
              organizationsOnly(await catalog.read()),
              login,
            );
            if (organization === null) {
              // No Organization of the Folder by that login: the personal
              // space of its holder (root decision 0261), decided now as
              // `new-personal-module` is, never for a request.
              if (adoptionRequest) return notFound();
              server.timeout(request, 30);
              const holder = await personalspace.decide(folder);
              const current = await withFolderReadLock(state, () =>
                readFolderState(state),
              );
              const document = personalAdoptionDocument(
                marketplace.catalogs(),
                id,
                folder,
                holder,
                login,
                folderMessages(current.preferences),
                current.preferences.profile.locale === "cs" ? "cs" : "en",
              );
              return document === null ? notFound() : response(document);
            }
            if (adoptionRequest) {
              server.timeout(request, 30);
              if (
                !audienceAdmits(
                  "organization-member",
                  await roleIn(organization.forgeLogin),
                )
              )
                return notFound();
            }
            const current = await withFolderReadLock(state, () =>
              readFolderState(state),
            );
            const document = (
              adoptionRequest ? adoptionRequestDocument : adoptionDocument
            )(
              marketplace.catalogs(),
              id,
              folder,
              organization,
              folderMessages(current.preferences),
              current.preferences.profile.locale === "cs" ? "cs" : "en",
            );
            return document === null ? notFound() : response(document);
          } catch {
            return notFound();
          }
        }
        // A brief names its prompt and the person's description, kept here
        // for a few minutes (prompt-briefs.ts): gone or kept for another
        // login, the same 404.
        const briefPrompt = briefPromptOf(id);
        const promptId = briefPrompt ?? id;
        if (!isPromptId(promptId)) return notFound();
        const description =
          briefPrompt === null || login === null
            ? null
            : briefs.read(id, login);
        if (briefPrompt !== null && description === null) return notFound();
        const brief = description === null ? null : { id, description };
        if (promptAudience(promptId) === "personalspace-holder") {
          // The personal space's "+ Nový modul" (`new-personal-module`):
          // only for the account that holds the Personalspace, decided now
          // as `GET /api/content` decides it (#186), and only by its own
          // login.
          if (login === null || keys.length !== 1) return notFound();
          try {
            server.timeout(request, 30);
            const holder = await personalspace.decide(folder);
            const current = await withFolderReadLock(state, () =>
              readFolderState(state),
            );
            const document = personalModuleDocument(
              folder,
              holder,
              login,
              folderMessages(current.preferences),
              brief,
            );
            return document === null ? notFound() : response(document);
          } catch {
            return notFound();
          }
        }
        if (!isOrganizationPrompt(promptId)) {
          // The Folder's prompt (`prepare-content`): only on an Environment
          // with the onboarding (the Automated one's responsible user
          // included, F27's addendum of 2026-10-30), only while the last
          // installation stopped, and, when the link names a login, only for
          // the content of that login (the Organization, or the person for
          // the Personalspace).
          if (keys.length > 1) return notFound();
          try {
            const current = await withFolderReadLock(state, () =>
              readFolderState(state),
            );
            if (!hasOnboarding(current.preferences.preset.name))
              return notFound();
            const copy = folderMessages(current.preferences);
            const read = await readContent(contentState);
            const context = prepareContext(read.list, read.job, copy);
            if (
              context === null ||
              (login !== null &&
                context.login?.toLowerCase() !== login.toLowerCase())
            )
              return notFound();
            return response(prepareContentDocument(folder, context, copy));
          } catch {
            return notFound();
          }
        }
        if (login === null || keys.length !== 1) return notFound();
        try {
          const organization = promptOrganization(
            organizationsOnly(await catalog.read()),
            login,
          );
          if (organization === null) return notFound();
          server.timeout(request, 30);
          if (
            !audienceAdmits(
              promptAudience(promptId),
              await roleIn(organization.forgeLogin),
            )
          )
            return notFound();
          const current = await withFolderReadLock(state, () =>
            readFolderState(state),
          );
          return response(
            promptDocument(
              promptId,
              folder,
              organization,
              folderMessages(current.preferences),
              brief,
            ),
          );
        } catch {
          return notFound();
        }
      }
      if (url.pathname === buddySignalPath) {
        // The sign by Buddy GEN4's avatar as a stream (plan LZD-0033): the
        // bubble on each page of the shell follows it, behind the same
        // admission as the shell document. None where nothing follows it.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        if (buddySignal === null) return response({ error: "not-found" }, 404);
        server.timeout(request, 0);
        return buddySignalStream(buddySignal, buddySignalStreams);
      }
      if (url.pathname === buddyNoticePath) {
        // A tab that would tell a change of Buddy GEN4's sign in a browser
        // notice claims it first (buddy-notice.ts): the first claim of the
        // current change wins, on whichever origin of the shell it comes.
        // The person's choice of notices is one for the Environment
        // (notices-choice.ts): read with GET, set with `{choice}`.
        if (request.method !== "POST" && request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        if (buddyNoticeClaims === null)
          return response({ error: "not-found" }, 404);
        if (request.method === "GET")
          return response(await buddyNoticesChoice.read());
        const text = await request.text().catch(() => "");
        let value: unknown = null;
        try {
          value = text.length > 1_024 ? null : JSON.parse(text);
        } catch {}
        const body =
          typeof value === "object" && value !== null
            ? (value as Record<string, unknown>)
            : {};
        const choice = body.choice;
        if (isBuddyNoticesChoice(choice)) {
          if (toolsEnvironment.home === undefined)
            return response({ error: "no-home" }, 503);
          // A change of the version the page read: one made on an older
          // view is refused, and the page hears the newer choice.
          if (typeof body.version !== "number")
            return response({ error: "version-required" }, 400);
          try {
            return response(
              await buddyNoticesChoice.write(choice, body.version),
            );
          } catch {
            return response({ error: "not-saved" }, 500);
          }
        }
        // A tab's view, its release, what it saw, and a claim
        // (buddy-notice.ts); a claim once the choice is read.
        const told = buddyNoticeTold(buddyNoticeClaims, body);
        if (told !== null) return response(told);
        await buddyNoticesChoice.read();
        return response(buddyNoticeAnswer(buddyNoticeClaims, body.key));
      }
      if (url.pathname === buddyGatePath) {
        // Buddy's gate (F60's addendum of 2026-11-09, buddy-gate.ts): the
        // gateway asks it, behind the same admission, before a top-level
        // navigation of Buddy's origin reaches his T3 Code. Read fresh,
        // never from the setup's last reading: a person who just met him is
        // let through at once.
        if (request.method !== "GET" && request.method !== "HEAD")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        if (entry === null || buddyWindowOrigin(entry) === undefined)
          return buddyGateAnswer(entry, false);
        server.timeout(request, 30);
        const open = await Promise.all([
          buddyFactsOf(entry, buddyService),
          buddyPersona.read(),
          buddyT3Active(buddyService, entry),
        ])
          .then(([facts, persona, t3]) =>
            buddyOpenOf(facts, namesConfirmed(persona, buddyNamed), t3),
          )
          .catch(() => false);
        return buddyGateAnswer(entry, open);
      }
      const application = chatApplication.exec(url.pathname);
      if (application) {
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (
          !entry ||
          !trust ||
          applicationsWithheld ||
          startPreferences.machine?.owner.kind !== "organization"
        )
          return response({ error: "not-found" }, 404);
        if (closing) return response({ error: "closing" }, 503);
        if (url.search) return response({ error: "invalid-request" }, 400);
        if (!isOwnScriptFetch(request.headers))
          return response({ error: "not-allowed" }, 403);
        server.timeout(request, 60);
        try {
          const [, organization, module] = application;
          if (!organization || !module)
            return response({ error: "invalid-request" }, 400);
          return response(
            await integrations.guidance(
              request,
              organization,
              module,
              entry.externalOrigin,
            ),
          );
        } catch {
          return response({ state: "unknown" });
        }
      }
      if (url.pathname === chatPairingPath) {
        // The Environment pairs its own browser (decision of 2026-10-17):
        // T3 Code's web client, without a session, asks here on its own
        // origin, which the gateway forwards behind the same admission. Only
        // a page's own fetch (chat.ts), only where Chat is T3 Code behind
        // this Launchpad, minted for the admitted person. Since the addendum
        // of 2026-10-31 the only way a browser is paired: the Launchpad's
        // click follows the plain origin; Buddy GEN4's window on his origin
        // pairs the same way. A HEAD mints nothing.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        if (entry === null) return response({ error: "not-found" }, 404);
        if ([...url.searchParams.keys()].length > 0)
          return response({ error: "invalid-request" }, 400);
        if (!isOwnScriptFetch(request.headers))
          return response({ error: "not-allowed" }, 403);
        // `t3 lazurio capabilities`, then the pairing call: 15 s each.
        server.timeout(request, 45);
        try {
          const pairing = await mintChatPairing(
            entry,
            toolsEnvironment,
            person,
          );
          return response(pairing, pairing.kind === "blocked" ? 409 : 200);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (url.pathname === mausbotPairingPath) {
        // MausBot pairs its own browser as T3 Code does (the addendum of
        // 2026-10-22 to the decision of 2026-10-17): its web client, without
        // a session, asks here on its own origin, which the gateway forwards
        // behind the same admission. The chat self-pairing's guards in the
        // same order, only where the entry records MausBot. Since the
        // addendum of 2026-10-31 the only way a browser is paired: the
        // Launchpad's click follows the plain origin. A HEAD mints nothing.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        if (entry?.mausbotOrigin === undefined)
          return response({ error: "not-found" }, 404);
        if ([...url.searchParams.keys()].length > 0)
          return response({ error: "invalid-request" }, 400);
        if (!isOwnScriptFetch(request.headers))
          return response({ error: "not-allowed" }, 403);
        server.timeout(request, 30);
        try {
          const pairing = await mintMausbotPairing(entry);
          return response(pairing, pairing.kind === "blocked" ? 409 : 200);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (
        url.pathname === browserViewDocumentPath ||
        url.pathname === browserViewPath
      ) {
        // The Environment browser's people's view (decisions F38 and F39),
        // behind the same admission as every read: the address of one
        // agent-browser session's tab, opened when it has none, or of a new
        // remote tab without a session. The JSON answer is for the panels;
        // the hand-over redirects a link's browser there. Only `session`,
        // and only a name agent-browser accepts.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        const keys = [...url.searchParams.keys()];
        const session = url.searchParams.get("session");
        if (
          keys.some((key) => key !== "session") ||
          keys.length > 1 ||
          (session !== null && !isStrip(session))
        )
          return response({ error: "invalid-request" }, 400);
        server.timeout(request, 30);
        const view = await resolveBrowserView(
          browserEntryOf(entry),
          session,
          browserViewSeams,
        );
        if (url.pathname === browserViewDocumentPath) return response(view);
        if (!view.available) return response(view, 404);
        return new Response(null, {
          status: 302,
          headers: { ...headers, Location: view.view },
        });
      }
      if (url.pathname === "/api/bots") {
        // Read-only and behind the same admission as every read: how Lazurio
        // Bots stand, as the intake of work last wrote it (bots-view.ts).
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (url.search !== "")
          return response({ error: "invalid-request" }, 400);
        const { home, xdg } = toolsEnvironment;
        return response(
          botsAnswer(
            home === undefined
              ? null
              : await readWatch(intakePaths({ ...xdg, HOME: home }).watch),
            Date.now(),
          ),
        );
      }
      if (url.pathname === "/api/ai") {
        // Read-only and behind the same admission as every read: whether an
        // agent can work here, as Codex and Claude Code answer (root
        // decision 0201 point 6, tools/ai.ts), kept a minute.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        const keys = [...url.searchParams.keys()];
        const fresh = url.searchParams.get("fresh");
        if (
          keys.some((key) => key !== "fresh") ||
          keys.length > 1 ||
          !(fresh === null || fresh === "1")
        )
          return response({ error: "invalid-request" }, 400);
        // Začínáme's "Zkontrolovat znovu" asks the CLIs now, and the shell
        // document follows.
        if (fresh === "1") {
          ai.forget();
          setup.forget();
        }
        server.timeout(request, 30);
        return response({ kind: "ai", ...(await ai.state()) });
      }
      const ownerRequest = ownerRoute.exec(url.pathname);
      if (ownerRequest !== null) {
        // Read-only and behind the same admission as every read: GitHub's
        // own answer, never a local rule (organization-owner.ts).
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        try {
          const name = decodeURIComponent(ownerRequest[1] as string);
          const selection = selectCatalogOrganization(
            organizationsOnly(await catalog.read()),
            name,
          );
          server.timeout(request, 30);
          const role =
            selection.kind === "found"
              ? await roleIn(selection.organization.forgeLogin)
              : null;
          return response({
            kind: "organization-owner",
            owner: role === "admin",
            member: role === "member",
          });
        } catch {
          return response({
            kind: "organization-owner",
            owner: false,
            member: false,
          });
        }
      }
      const maintainRequest = maintainRoute.exec(url.pathname);
      if (maintainRequest !== null) {
        // Read-only and behind the same admission as every read: GitHub's
        // own answer for the module's declared repository, never a local
        // rule (module-maintainer.ts).
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        try {
          const name = decodeURIComponent(maintainRequest[1] as string);
          const id = decodeURIComponent(maintainRequest[2] as string);
          const selection = selectCatalogOrganization(
            organizationsOnly(await catalog.read()),
            name,
          );
          const module =
            selection.kind === "found"
              ? selection.organization.modules.find(
                  (entry) => entry.module === id,
                )
              : undefined;
          server.timeout(request, 30);
          const maintain =
            selection.kind === "found" &&
            module !== undefined &&
            (await repositories.maintain({
              organization: selection.organization.forgeLogin,
              page: module.url,
              preset: await folderPreset(folder),
            }));
          return response({ kind: "module-maintain", maintain });
        } catch {
          return response({ kind: "module-maintain", maintain: false });
        }
      }
      if (url.pathname.startsWith("/api/files/")) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await files.api(request, server, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (request.method === "GET" && url.pathname === "/api/recovery") {
        // The Recovery view of Settings: the same read-only use case and
        // result as `lazurio recover --json` (docs/recovery.md).
        if (closing) return response({ error: "closing" }, 503);
        if (!recovery) return response({ error: "recovery-unavailable" }, 503);
        try {
          return response(await recovery());
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (
        request.method === "GET" &&
        url.pathname === "/api/update/everything"
      ) {
        // The newest run of Aktualizovat, running or ended (root decision
        // 0212 point 7): what Nová karta draws and joins.
        if (closing) return response({ error: "closing" }, 503);
        if (publicEnvironment) return response({ error: "not-found" }, 404);
        if (!updates) return response({ error: "update-unavailable" }, 503);
        return response({
          kind: "update-everything",
          job: updates.latest(),
        });
      }
      if (request.method === "GET" && url.pathname === "/api/update/status") {
        if (closing) return response({ error: "closing" }, 503);
        if (!pill) return response({ error: "update-unavailable" }, 503);
        try {
          return response(await pill.status());
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (url.pathname === "/api/chat/prompt-handoff") {
        // Whether Chat on this Environment takes a prepared prompt by link
        // (chat.ts): "+ Nový modul" then copies nothing. No on a
        // workstation, which has no Chat origin, without a call.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        server.timeout(request, 30);
        return response({
          kind: "chat-prompt-handoff",
          accepted: entry !== null && (await chatPrompts.accepted()),
        });
      }
      if (url.pathname === "/api/entry") {
        // The recorded entry's public parts, read-only (launchpad-parity B8):
        // the page links to these origins and composes none. `null` on a
        // workstation, which has no entry.
        if (request.method !== "GET")
          return response({ error: "method-not-allowed" }, 405);
        return response({ kind: "entry", entry: publicEntry(entry) });
      }
      if (ensureRequest !== null) {
        // Only behind a gateway: a workstation has no module hostnames.
        if (trust === null) return response({ error: "not-found" }, 404);
        return answerEnsure(
          request,
          server,
          ensureRequest[1] as string,
          ensureMayStart(request.headers),
        );
      }
      const moduleRequest = moduleRoute.exec(url.pathname);
      if (moduleRequest !== null) {
        if (request.method !== (moduleRequest[3] === "status" ? "GET" : "POST"))
          return response({ error: "method-not-allowed" }, 405);
        if (closing) return response({ error: "closing" }, 503);
        let name: string;
        let app: string | undefined;
        // A static app's development version, explicitly (decision F58).
        let dev = false;
        try {
          name = `${decodeURIComponent(moduleRequest[1] as string)}/${decodeURIComponent(moduleRequest[2] as string)}`;
          if (moduleRequest[3] === "status") {
            const keys = [...url.searchParams.keys()];
            if (keys.some((key) => key !== "app") || keys.length > 1)
              return response({ error: "invalid-query" }, 400);
            app = url.searchParams.get("app") ?? undefined;
          } else {
            if (request.headers.get("content-type") !== "application/json")
              return response({ error: "invalid-content-type" }, 415);
            const input: unknown = await readJsonBody(request);
            const withApp = ownDataValue(input, "app") !== undefined;
            const withDev =
              moduleRequest[3] === "start" &&
              ownDataValue(input, "dev") !== undefined;
            const value = stateFields(input, [
              ...(withApp ? ["app"] : []),
              ...(withDev ? ["dev"] : []),
            ]);
            if (withApp && typeof value.app !== "string")
              return response({ error: "invalid-app" }, 400);
            if (withDev && typeof value.dev !== "boolean")
              return response({ error: "invalid-dev" }, 400);
            app = value.app as string | undefined;
            dev = value.dev === true;
          }
        } catch (error) {
          if (error instanceof BodyTooLarge)
            return response({ error: "body-too-large" }, 413);
          return response({ error: "invalid-request" }, 400);
        }
        const options = {
          ...(app === undefined ? {} : { app }),
          ...(dev ? { dev } : {}),
        };
        try {
          // A start runs the module's start-time step first, and a prepare
          // its preparation. The request waits at most until the answer
          // deadline (below this idle timeout, decision F34), which includes
          // the queue, the locks and the preflight; a start or preparation
          // still running then is answered 202 with its pending outcome and
          // goes on.
          const answer = {
            answerWithinMs:
              hostedOptions.moduleAnswerWithinMs ?? moduleAnswerWithinMsDefault,
          };
          if (
            ["start", "prepare", "build"].includes(moduleRequest[3] as string)
          )
            server.timeout(request, 660);
          const result =
            moduleRequest[3] === "start"
              ? await modules.start(name, options, answer)
              : moduleRequest[3] === "prepare"
                ? await modules.prepare(name, options, answer)
                : moduleRequest[3] === "build"
                  ? await modules.build(name, options, answer)
                  : moduleRequest[3] === "stop"
                    ? await modules.stop(name, options)
                    : await modules.status(name, options);
          // A person's Start or Open (root decision 0212 point 4).
          if (moduleRequest[3] === "start") opened(result);
          return response(
            result,
            result.kind === "blocked"
              ? 409
              : result.kind === "module" && result.outcome.endsWith("-pending")
                ? 202
                : 200,
          );
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      // A public Environment has no sign-in and no Integrace (root decision
      // 0204 point 4): Nástroje and Integrace (the Try overlay's `withheld`)
      // answer as absent, before anything signs a tool in, installs it or
      // reads Executor or Composio. Trezor follows the vault core (plan
      // DEV-6668 slice 6, as in `withheldInPublic`): without its own vault
      // its API answers as absent too, before anything reads the vault.
      if (
        publicEnvironment &&
        (isToolsApiPath(url.pathname) ||
          integrations.handles(url.pathname) ||
          ((vaultPage.handles(url.pathname) ||
            vaultRequests.handles(url.pathname) ||
            vaultConnection.handles(url.pathname)) &&
            !(await vaultListedHere())))
      )
        return response({ error: "not-found" }, 404);
      // The theme reads everywhere; on a public Environment its change is
      // refused (theme-routes.ts, root decision 0208 point 6).
      if (themes.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await themes.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      // Buddy (decision F63): 404 `buddy-absent` without his recorded origin;
      // every POST, the poll included, came through the same-origin rule of
      // the admission above.
      if (buddy.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await buddy.handle(request, url, (seconds) =>
            server.timeout(request, seconds),
          );
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (content.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          const answer = await content.handle(request, url, (seconds) =>
            server.timeout(request, seconds),
          );
          // An installation changes what the Environment lacks: the shell
          // says nothing of it until it is read again, now and once the
          // installation ends.
          if (
            url.pathname === "/api/content/install" &&
            answer.status === 202
          ) {
            setup.forget();
            personalspace.forget();
            catalog.forget();
            void content.settled().then(() => {
              setup.forget();
              personalspace.forget();
              catalog.forget();
            });
          }
          return answer;
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (integrations.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          // "Check connections" asks the Organization's settings first:
          // they decide whether Composio is a path here (decision F45).
          if (
            url.pathname === "/api/integrations" &&
            url.searchParams.get("refresh") === "1"
          ) {
            server.timeout(request, 120);
            await settings?.nudge(settingsWaitMs);
          }
          return await integrations.handle(request, url, (seconds) =>
            server.timeout(request, seconds),
          );
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (connectionRoutes.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        // A pairing may turn remote control on and wait for it; a restart
        // waits for Codex to start again.
        server.timeout(request, 60);
        try {
          return await connectionRoutes.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (computers.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        // A removal asks Executor to take the computer's server out.
        server.timeout(request, 90);
        try {
          return await computers.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (ssh.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await ssh.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (skills.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        if (!(await screensHere()))
          return response({ error: "not-found" }, 404);
        try {
          // One of its answers is GitHub's.
          server.timeout(request, 30);
          return await skills.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (memory.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        // A large memory is read page by page on the loopback.
        server.timeout(request, 120);
        try {
          return await memory.handle(request, url);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (vaultPage.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        // The membership asks the vault a few times (members, an
        // invitation, a confirmation).
        server.timeout(request, 300);
        try {
          return await vaultPage.handle(request, url, person);
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (vaultRequests.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await vaultRequests.handle(request, url, (seconds) =>
            server.timeout(request, seconds),
          );
        } catch {
          // Never a value, a path or an output of bw.
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (vaultConnection.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        // Connecting asks the cloud a few times and derives the master key;
        // disconnecting signs bw out.
        server.timeout(request, 120);
        try {
          return await vaultConnection.handle(request, url);
        } catch {
          // Never a value, a path or an output of bw.
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (newTab.handles(url.pathname)) {
        if (closing) return response({ error: "closing" }, 503);
        try {
          return await newTab.handle(request, url, (seconds) =>
            server.timeout(request, seconds),
          );
        } catch {
          return response({ error: "operation-failed" }, 500);
        }
      }
      if (request.method !== "POST")
        return response({ error: "method-not-allowed" }, 405);
      if (request.headers.get("content-type") !== "application/json")
        return response({ error: "invalid-content-type" }, 415);
      let changesTools = false;
      try {
        const input: unknown = await readJsonBody(request);
        if (closing) return response({ error: "closing" }, 503);
        changesTools = toolsChangePaths.has(url.pathname);
        if (changesTools) toolsReading.forget();
        if (url.pathname === "/api/update/everything") {
          // Aktualizovat: one `lazurio update` (root decision 0212 points 3
          // and 7), or the run already under way, which the click joins.
          stateFields(input, []);
          if (publicEnvironment) return response({ error: "not-found" }, 404);
          if (!updates) return response({ error: "update-unavailable" }, 503);
          return response(
            { kind: "update-everything", ...updates.start() },
            202,
          );
        }
        if (url.pathname === "/api/prompts/brief") {
          // A person's description for "+ Nový modul" (prompt-briefs.ts):
          // kept for whom the prompt names, by the rule of its own route;
          // anyone else gets the same 404.
          const value = stateFields(input, ["id", "org", "description"]);
          const description = newModuleDescription(value.description);
          if (
            typeof value.id !== "string" ||
            !isBriefPrompt(value.id) ||
            typeof value.org !== "string" ||
            description === null
          )
            return response({ error: "invalid-request" }, 400);
          const prompt = value.id;
          const login = value.org;
          server.timeout(request, 30);
          const admitted =
            promptAudience(prompt) === "personalspace-holder"
              ? await (async () => {
                  const holder = await personalspace.decide(folder);
                  return (
                    holder.kind === "held" &&
                    holder.login.toLowerCase() === login.toLowerCase()
                  );
                })()
              : await (async () => {
                  const organization = promptOrganization(
                    organizationsOnly(await catalog.read()),
                    login,
                  );
                  return (
                    organization !== null &&
                    audienceAdmits(
                      promptAudience(prompt),
                      await roleIn(organization.forgeLogin),
                    )
                  );
                })();
          return admitted
            ? response({
                kind: "prompt-brief",
                id: briefs.keep(prompt, login, description),
              })
            : response({ error: "not-found" }, 404);
        }
        const syncRequest = organizationSyncRoute.exec(url.pathname);
        if (syncRequest !== null) {
          // Zkontrolovat přístupy: the hourly synchronization of this
          // Organization, now and under the same content lock. A public
          // Environment's visitors do not own it, a Team Environment clones
          // nothing, and a Launchpad that is not an installed one never
          // synchronizes (`syncCheckouts`).
          stateFields(input, []);
          if (publicEnvironment) return response({ error: "not-found" }, 404);
          const selection = selectCatalogOrganization(
            organizationsOnly(await catalog.read()),
            decodeURIComponent(syncRequest[1] as string),
          );
          if (
            selection.kind !== "found" ||
            selection.organization.forgeLogin === undefined
          )
            return response({ error: "not-found" }, 404);
          if (
            syncCheckouts === undefined ||
            (await folderPreset(folder)) === "hosted-organization-team"
          )
            return response(accessCheckFailed("not-here"));
          // About a minute per repository, four at a time.
          server.timeout(request, 600);
          const run = await syncCheckouts({
            organization: selection.organization.forgeLogin,
          });
          catalog.forget();
          return response(accessCheckAnswer(run));
        }
        if (url.pathname === "/api/update/apply") {
          if (!pill) return response({ error: "update-unavailable" }, 503);
          const value = stateFields(input, ["version"]);
          if (typeof value.version !== "string")
            return response({ error: "invalid-version" }, 400);
          const result = await pill.apply(value.version);
          return response(result, result.kind === "started" ? 200 : 409);
        }
        if (url.pathname === "/api/apps/discover") {
          stateFields(input, []);
          if (!organizationDirectory)
            return response({ error: "discovery-unavailable" }, 503);
          return response(
            await readOrganizationApplications(organizationDirectory),
          );
        }
        if (url.pathname.startsWith("/api/apps/")) {
          if (!applications)
            return response({ error: "applications-unavailable" }, 503);
          const operations = {
            "/api/apps/prepare": applications.prepare,
            "/api/apps/clean-prepare": (input: unknown) =>
              applications.prepare(input, "clean-prepare"),
            "/api/apps/start": applications.start,
            "/api/apps/status": applications.status,
            "/api/apps/open": applications.entrypoint,
            "/api/apps/stop": applications.stop,
          };
          if (!Object.hasOwn(operations, url.pathname))
            return response({ error: "not-found" }, 404);
          const operation = operations[url.pathname as keyof typeof operations];
          // Only an authenticated, fully-read preparation request gets the
          // longer wait. Keep the normal idle deadline on request admission.
          if (
            ["/api/apps/prepare", "/api/apps/clean-prepare"].includes(
              url.pathname,
            )
          )
            server.timeout(request, 660);
          try {
            return response(await operation(input));
          } finally {
            // A preparation may write what the catalog reads of a module.
            if (
              ["/api/apps/prepare", "/api/apps/clean-prepare"].includes(
                url.pathname,
              )
            )
              catalog.forget();
          }
        }
        if (url.pathname === "/api/marketplace") {
          // The Marketplace's offers (plan DEV-6593): the registry read at
          // one commit, or the copy built into this release, and which of
          // the two it is, with whether the registry is being asked right
          // now (the open page then reads again once that question is
          // over). Nothing is written but the registry's kept index.
          stateFields(input, []);
          const offers = await marketplace.read();
          return response({ ...offers, checking: marketplace.checking() });
        }
        if (url.pathname === "/api/catalog") {
          // The Launchpad home (launchpad-parity B1): the Organizations and
          // modules of this Folder, the same catalog as `lazurio organization
          // list --json`, as this Launchpad keeps it while nothing it depends
          // on changed (catalog-reading.ts). Nothing is written. Its
          // Personalspace group follows the last decision whose it is and
          // never waits for GitHub (#186).
          stateFields(input, []);
          // A guest whose access was lost stays checked out; the last
          // synchronization's answer hides it in Apps (F67's addendum of
          // 2026-11-01). Without a record nothing is marked.
          return response(await guardedCatalog());
        }
        if (url.pathname === "/api/agent-entry") {
          // Settings → Tento Environment (LZD-0009 M9): the switch of agents
          // in colleagues' applications, read through the relay as this
          // Environment, and the Dashboard page where the person changes it.
          // Nothing is written; the Environment can switch nothing.
          stateFields(input, []);
          const current = await withFolderReadLock(state, () =>
            readFolderState(state),
          );
          return response(
            await readAgentEntry({
              preset: current.preferences.preset.name,
              machine: current.preferences.machine,
              ownerKey: hostedOptions.ownerKey ?? handoverOwnerKey,
              transport:
                hostedOptions.agentEntryTransport ?? unixSocketTransport,
            }),
          );
        }
        if (url.pathname === "/api/profile") {
          stateFields(input, []);
          const current = await withFolderReadLock(state, () =>
            readFolderState(state),
          );
          // The preset and the communication axes are changeable; the Machine
          // binding is shown and never accepted back from the browser. The
          // presets offered are those a change may end on: the recorded one
          // and what the handover offers as a new choice (issue #107); on a
          // public Environment, whose Try overlay fixes the preset (F55's
          // addendum of 2026-10-20), the recorded one alone.
          return response({
            revision: current.preferences.revision,
            preset: current.preferences.preset,
            allowedPresets: isFixed(current.preferences.machine, "preset")
              ? [current.preferences.preset.name]
              : selectablePresets(
                  current.preferences.machine,
                  current.preferences.preset.name,
                ),
            machine: current.preferences.machine,
            profile: current.preferences.profile,
            voice: resolvedVoice(
              current.preferences.profile.locale,
              current.preferences.agentVoice,
            ),
            // The person's own instructions for agents (root decision
            // 0233): whether this Environment has them, whose they are and
            // the saved text. Where it has none (a Team Environment, an
            // Environment with automations, a public one) a text the Folder
            // still records is not sent: everyone who enters reads this
            // answer, and the text was one person's.
            ownInstructions: shownOwnInstructions(current.preferences),
            // The catalog tools agents may be told to use, with tier and
            // whether each is on in this Folder (decision F18).
            tools: toolSelection(enabledTools(current.preferences)),
          });
        }
        const revisionOf = (value: unknown) =>
          typeof value === "number" && Number.isSafeInteger(value) && value >= 1
            ? value
            : null;
        if (url.pathname === "/api/tools/status") {
          // The tools screen (decision F18): the recorded selection and notes
          // joined with the live facts. The version commands never use the
          // network; the sign-in probes, which may, run only when the body
          // asks for them with `signIn: true`. The live facts come from the
          // reading kept a minute unless the body asks for `fresh: true`;
          // with `allowStale: true` an older reading answers at once, marked
          // `stale`, while a new one runs (tools-reading.ts). The recorded
          // part is read every time.
          const asked = ["signIn", "fresh", "allowStale"].filter(
            (field) => ownDataValue(input, field) !== undefined,
          );
          const value = stateFields(input, asked);
          for (const [field, error] of [
            ["signIn", "invalid-sign-in"],
            ["fresh", "invalid-fresh"],
            ["allowStale", "invalid-allow-stale"],
          ] as const)
            if (asked.includes(field) && typeof value[field] !== "boolean")
              return response({ error }, 400);
          const signIn = value.signIn === true;
          let reading = toolsReading.answer(signIn, {
            fresh: value.fresh === true,
            allowStale: value.allowStale === true,
          });
          // Met by the overview below; a refusal before it is not the
          // reading's to report.
          void reading.done.catch(() => undefined);
          // The first reading and "Refresh status" ask the Organization's
          // settings first, so the switches show what applies now (F45),
          // while the tools are read; a stale answer does not wait for them,
          // and the reading after it does.
          if (signIn && !reading.stale) {
            server.timeout(request, 120);
            await settings?.nudge(settingsWaitMs);
          }
          let overview = await toolsOverview(folder, toolsWithProofs, {
            signIn,
            live: () => reading.done,
          });
          // A change through this Launchpad while the tools were read (a
          // sign-in, link or sign-out, an installation: `forget`) leaves the
          // reading from before it: the tools are read again, so neither the
          // answer nor the shell's GitHub below carries the facts from before
          // the change (Pablo's review of #524). Three such changes in a row
          // end as a refusal the page meets as a failed reading, never as the
          // older facts.
          for (let again = 0; !reading.stale && !reading.current(); again++) {
            if (again === 3) return response({ error: "tools-changing" }, 503);
            const anew = toolsReading.answer(signIn);
            void anew.done.catch(() => undefined);
            reading = anew;
            overview = await toolsOverview(folder, toolsWithProofs, {
              signIn,
              live: () => anew.done,
            });
          }
          // The shell document's GitHub, and whose Personalspace this is,
          // follow a current reading.
          const gh = overview.tools.find((tool) => tool.name === "gh");
          if (
            !reading.stale &&
            gh !== undefined &&
            github.remember(gh.installed, gh.signIn)
          ) {
            setup.forget();
            personalspace.forget();
          }
          // Composio's row says why its sign-in waits (`composioHeld`).
          const held = overview.tools.some((tool) => tool.name === "composio")
            ? await composioHeld()
            : undefined;
          return response({
            ...overview,
            ...(held === undefined
              ? {}
              : {
                  tools: overview.tools.map((tool) =>
                    tool.name === "composio" ? { ...tool, held } : tool,
                  ),
                }),
            ...(reading.stale ? { stale: true } : {}),
            ...(settings === null
              ? {}
              : { organizationSettings: settings.status() }),
          });
        }
        if (vault.handles(url.pathname)) {
          // The Environment's vault (decisions F43, F53): `{}`, or a setup's
          // `{job}`; a setup answers within a second and goes on
          // (vault-routes.ts).
          const withJob =
            url.pathname === "/api/tools/bitwarden/setup" &&
            ownDataValue(input, "job") !== undefined;
          const value = stateFields(input, withJob ? ["job"] : []);
          if (withJob && !isVaultJob(value.job))
            return response({ error: "invalid-job" }, 400);
          server.timeout(request, 300);
          const answer = await vault.handle(
            url.pathname,
            withJob ? (value.job as string) : undefined,
          );
          if (url.pathname === "/api/tools/bitwarden/setup")
            forgetToolsAfter(vault.settled());
          return response(answer.body, answer.status);
        }
        if (executor.handles(url.pathname)) {
          // Executor (decision F44): `{}`, or a setup's `{job}`; a setup
          // answers within a second and goes on (executor-routes.ts).
          const withJob =
            url.pathname === "/api/tools/executor/setup" &&
            ownDataValue(input, "job") !== undefined;
          const value = stateFields(input, withJob ? ["job"] : []);
          if (withJob && !isExecutorJob(value.job))
            return response({ error: "invalid-job" }, 400);
          server.timeout(request, 300);
          const answer = await executor.handle(
            url.pathname,
            withJob ? (value.job as string) : undefined,
          );
          if (url.pathname === "/api/tools/executor/setup")
            forgetToolsAfter(executor.settled());
          return response(answer.body, answer.status);
        }
        const fields = curatedRoutes.get(url.pathname);
        if (fields !== undefined) {
          // The curated install and login of a `launchpad` tool (decision
          // F19). A name the catalog does not know, or a tool an agent sets
          // up, is refused; nothing here takes a path, PATH or command.
          const value = stateFields(
            input,
            typeof fields === "function" ? fields(input) : fields,
          );
          if (url.pathname === "/api/tools/composio/organizations") {
            server.timeout(request, 60);
            // An Organization's Environment works in the Composio
            // organization of its Organization's name, made current here
            // after the sign-in (decision F42, addendum of 2026-10-13); a
            // person's own Environment in the account's default one, made
            // current likewise (addendum of 2026-10-26); the person chooses
            // on a computer.
            const { preferences } = await withFolderReadLock(state, () =>
              readFolderState(state),
            );
            const rule = await composioOrganizationRule(
              folder,
              preferences.machine,
            );
            if (rule.kind === "chosen")
              return response({
                ...(await logins.composioOrganizations()),
                organization: null,
                // By advice the account's default organization.
                personal: preferences.preset.name === "hosted-personal",
              });
            // An Organization's name that cannot be read is said, never
            // guessed, and nothing is switched; an Organization not in the
            // Folder yet is said as such (`absent`).
            if (rule.kind === "unverified") {
              const listed = await logins.composioOrganizations();
              return response(
                listed.kind === "composio-organizations"
                  ? {
                      ...listed,
                      organization: {
                        name: null,
                        state: "unverified",
                        ...(rule.reason === "absent" ? { absent: true } : {}),
                      },
                    }
                  : listed,
              );
            }
            const command = await resolveOnPath(
              "composio",
              toolsEnvironment.path,
            );
            const journal = (entry: Readonly<Record<string, string>>) => {
              console.log(JSON.stringify(entry));
              // Composio's sign-in now names another organization.
              if (entry.outcome === "switched") toolsReading.forget();
            };
            const unreadable = {
              kind: "composio-organizations-failed",
              reason: "unreadable",
            } as const;
            // A person's own Environment: the account's default
            // organization, which the sign-in may not have landed in.
            if (rule.kind === "default") {
              const converged =
                command === undefined
                  ? null
                  : await convergeComposioOrganization(
                      toolsEnvironment,
                      command,
                      rule,
                      journal,
                    );
              if (converged === null) return response(unreadable);
              const { verdict, organizations } = converged;
              // The CLI does not date them: the person's choice, as before.
              if (verdict.kind === "chosen")
                return response({
                  kind: "composio-organizations",
                  organizations,
                  organization: null,
                  personal: true,
                });
              if (verdict.kind === "matches") integrations.forget();
              return response({
                kind: "composio-organizations",
                organizations,
                organization: {
                  name: verdict.organization.name,
                  state: verdict.kind,
                  default: true,
                },
              });
            }
            const converged =
              command === undefined
                ? null
                : await convergeComposioOrganization(
                    toolsEnvironment,
                    command,
                    rule,
                    journal,
                  );
            if (converged === null) return response(unreadable);
            // Found or made current: the Integrace reading the Launchpad
            // keeps for a minute may still say it is missing, so the next
            // one reads again (the end-to-end test of 2026-10-19).
            if (converged.verdict.kind === "matches") integrations.forget();
            return response({
              kind: "composio-organizations",
              organizations: converged.organizations,
              organization: { name: rule.name, state: converged.verdict.kind },
            });
          }
          if (url.pathname === "/api/tools/composio/organization") {
            if (
              typeof value.id !== "string" ||
              !/^[A-Za-z0-9_-]{1,100}$/.test(value.id)
            )
              return response({ error: "invalid-organization" }, 400);
            server.timeout(request, 60);
            const selected = await logins.selectComposioOrganization(value.id);
            // Integrace's links lead into the organization now current, and
            // Composio's sign-in names it.
            if (selected.kind === "composio-organization-selected") {
              integrations.forget();
              toolsReading.forget();
            }
            return response(selected);
          }
          const tool = value.tool;
          if (typeof tool !== "string")
            return response({ error: "invalid-tool" }, 400);
          // codex and claude only sign in here, from Začínáme's AI step (F19's
          // addendum of 2026-10-15): no installation, update or sign-out, and
          // they are no catalog tools of agents.
          const aiTool = isAiProvider(tool);
          if (
            aiTool
              ? !url.pathname.startsWith("/api/tools/login/")
              : !activatableTools().some((entry) => entry.name === tool)
          )
            return response(
              { kind: "blocked", reason: "tool-unknown", tool },
              409,
            );
          // The Environment vault has its own routes (decision F43).
          if (tool === vaultToolName)
            return response(
              { kind: "blocked", reason: "setup-vault", tool },
              409,
            );
          // So does Executor, which Lazurio sets up itself (decision F44).
          if (tool === executorToolName)
            return response(
              { kind: "blocked", reason: "setup-executor", tool },
              409,
            );
          if (!aiTool && curatedTool(tool) === undefined)
            return response(
              { kind: "blocked", reason: "setup-agent", tool },
              409,
            );
          // A code only for a sign-in that waits for one (claude's code
          // page); never logged or answered.
          if (url.pathname === "/api/tools/login/code") {
            if (
              typeof value.session !== "string" ||
              !/^[0-9a-f]{32}$/.test(value.session)
            )
              return response({ error: "invalid-session" }, 400);
            const taken = logins.code(tool, value.session, value.code);
            return taken === "accepted"
              ? response({ kind: "code-accepted", tool })
              : response(
                  { error: taken },
                  taken === "invalid-code" ? 400 : 409,
                );
          }
          // An upgrade runs the same installer at Lazurio's pinned build
          // (F42 addendum (3)). Only one installer may run per tool.
          const upgrade = url.pathname === "/api/tools/upgrade";
          if (upgrade || url.pathname === "/api/tools/install") {
            if (upgrade && findTool(tool)?.updater.kind !== "curated")
              return response(
                { kind: "blocked", reason: "update-unavailable", tool },
                409,
              );
            if (installing.has(tool))
              return response({ kind: "blocked", reason: "busy", tool }, 409);
            installing.add(tool);
            try {
              server.timeout(request, 660);
              if (!upgrade)
                return response(
                  await installTool(tool, {
                    ...toolsEnvironment,
                    ...(curatedOptions.fetch
                      ? { fetch: curatedOptions.fetch }
                      : {}),
                    ...(curatedOptions.arch
                      ? { arch: curatedOptions.arch }
                      : {}),
                  }),
                );
              return response(
                await toolsUpdate({
                  tool,
                  path: toolsEnvironment.path,
                  home: toolsEnvironment.home,
                  platform: toolsEnvironment.platform,
                  run: toolsEnvironment.run,
                  install: {
                    xdg: toolsEnvironment.xdg,
                    fetch: curatedOptions.fetch,
                    arch: curatedOptions.arch,
                  },
                }),
              );
            } finally {
              installing.delete(tool);
            }
          }
          // gh on a Team Environment (Matěj 2026-09-28): no person's
          // sign-in or SSH key; a sign-out only of a person's account left
          // there. The preset is read per request: a profile change may
          // switch it while the Launchpad runs.
          const teamRefusal = async (action: GithubAction) =>
            tool === "gh"
              ? githubRefusal(await folderPreset(folder), tool, action, logins)
              : undefined;
          // A sign-in or sign-out of gh changes what the shell says, and
          // whose Personalspace this is. (A sign-in of codex or claude
          // changes what the AI is when it ends: the sessions' journal.)
          if (tool === "gh") {
            github.forget();
            setup.forget();
            personalspace.forget();
          }
          if (url.pathname === "/api/tools/logout") {
            // gh first removes this Machine's SSH key from the account.
            server.timeout(request, 180);
            const refusal = await teamRefusal("logout");
            if (refusal !== undefined) return response(refusal, 409);
            return response(await logins.logout(tool));
          }
          if (url.pathname === "/api/tools/login/start") {
            if (
              value.phone !== undefined &&
              (typeof value.phone !== "string" || tool !== "wacli")
            )
              return response({ error: "invalid-phone" }, 400);
            if (
              value.deviceCode !== undefined &&
              (value.deviceCode !== true ||
                tool !== "codex" ||
                value.sshKey !== undefined)
            )
              return response({ error: "invalid-device-code" }, 400);
            if (
              value.sshKey !== undefined &&
              (value.sshKey !== true ||
                tool !== "gh" ||
                value.phone !== undefined)
            )
              return response({ error: "invalid-ssh-key" }, 400);
            const refusal = await teamRefusal(
              value.sshKey === true ? "ssh-key" : "login",
            );
            if (refusal !== undefined) return response(refusal, 409);
            // Composio without its organization (`composioHeld`): refused
            // before anything runs, journaled with its reason only.
            if (tool === "composio") {
              const held = await composioHeld();
              if (held !== undefined) {
                console.log(
                  JSON.stringify({
                    scope: "tools-login",
                    tool,
                    event: "refused",
                    reason: held,
                  }),
                );
                return response({ kind: "blocked", reason: held, tool }, 409);
              }
            }
            server.timeout(request, 60);
            const started = await logins.start(tool, {
              ...(typeof value.phone === "string"
                ? { phone: value.phone }
                : {}),
              ...(value.sshKey === true ? { sshKey: true } : {}),
              ...(value.deviceCode === true ? { deviceCode: true } : {}),
            });
            // Signed in: what connects the apps changed (decision F42,
            // note of 2026-10-19), so Integrace read again, once the
            // switch followed it.
            if (started.kind === "signed-in") {
              await switchedAfter(started);
              integrations.forget();
            }
            // A refusal before anything ran (codex and claude without the
            // Environment browser, or with the Organization's AI) is one as
            // every other.
            return response(
              withQr(started),
              started.kind === "blocked" ? 409 : 200,
            );
          }
          const handle = value.session;
          if (typeof handle !== "string" || !/^[0-9a-f]{32}$/.test(handle))
            return response({ error: "invalid-session" }, 400);
          // A gh login cannot go on there either; cancelling one always can.
          if (url.pathname === "/api/tools/login/poll") {
            const refusal = await teamRefusal("login");
            if (refusal !== undefined) {
              // The session ends as refused; its holder reads that refusal
              // (with the session's own action), or the generic one.
              logins.refuse(tool);
              const ended = logins.poll(tool, handle);
              return response(ended.kind === "blocked" ? ended : refusal, 409);
            }
          }
          const answered =
            url.pathname === "/api/tools/login/poll"
              ? withQr(logins.poll(tool, handle))
              : logins.cancel(tool, handle);
          if (answered.kind === "signed-in") {
            await switchedAfter(answered);
            integrations.forget();
          }
          return response(answered);
        }
        if (
          ["/api/tools/preview", "/api/tools/update"].includes(url.pathname)
        ) {
          // The full next selection at the expected revision and, optionally,
          // the full next set of the operator's notes, over the same planner
          // and transaction as a profile change.
          const withNotes = ownDataValue(input, "notes") !== undefined;
          const value = stateFields(
            input,
            withNotes
              ? ["expectedRevision", "tools", "notes"]
              : ["expectedRevision", "tools"],
          );
          const expectedRevision = revisionOf(value.expectedRevision);
          if (expectedRevision === null)
            return response({ error: "invalid-revision" }, 400);
          const operation =
            url.pathname === "/api/tools/update"
              ? updateTools
              : inspectToolsChange;
          const recorded = await readFolderTools(folder);
          const result = await operation(
            folder,
            expectedRevision,
            value.tools,
            value.notes,
          );
          // A tool switched on or off for agents changes what connects the
          // apps (Composio's "Používají agenti", decision F42, note of
          // 2026-10-19): Integrace read again, the connect route too.
          if (result.kind === "updated") integrations.forget();
          return response(
            result.kind === "blocked"
              ? result
              : { ...result, ...sharedSignInsWarning(recorded, value.tools) },
            result.kind === "blocked" ? 409 : 200,
          );
        }
        if (url.pathname === "/api/own-instructions/update") {
          // „Vlastní pokyny pro agenty“ (root decision 0233, decision F14's
          // addendum of 2026-11-06): the whole next text at the expected
          // revision, or null to remove them, through the one operation that
          // changes the text and nothing else, over the same planner and
          // transaction as a profile change. A public Environment has none
          // and its visitors change none: absent, before anything is read.
          // `for` names the role whose text it is (#1710); without it, the
          // shared text.
          const withRole = ownDataValue(input, "for") !== undefined;
          const value = stateFields(input, [
            "expectedRevision",
            "text",
            ...(withRole ? ["for"] : []),
          ]);
          if (publicEnvironment) return response({ error: "not-found" }, 404);
          const expectedRevision = revisionOf(value.expectedRevision);
          if (expectedRevision === null)
            return response({ error: "invalid-revision" }, 400);
          if (withRole && !isInstructionRole(value.for))
            return response({ error: "invalid-instruction-role" }, 400);
          // Named before the planner, which would only throw: an empty text
          // is not "none" (null is), and the rest is `ownInstructionsProblem`.
          const problem =
            value.text === null
              ? null
              : value.text === ""
                ? "blank"
                : ownInstructionsProblem(value.text);
          if (problem !== null)
            return response(
              {
                error: "invalid-own-instructions",
                problem,
                maxBytes: maxOwnInstructionsBytes,
              },
              400,
            );
          const result = await updateOwnInstructions(folder, expectedRevision, {
            text: value.text,
            ...(withRole ? { for: value.for } : {}),
          });
          return response(result, result.kind === "blocked" ? 409 : 200);
        }
        if (url.pathname === "/api/message-approval/update") {
          // The approval of messages to people (root decision 0233's addendum
          // of 2026-12-24): `required` false is the person's standing consent,
          // given only here. A public Environment has none: absent.
          const value = stateFields(input, ["expectedRevision", "required"]);
          if (publicEnvironment) return response({ error: "not-found" }, 404);
          const expectedRevision = revisionOf(value.expectedRevision);
          if (expectedRevision === null)
            return response({ error: "invalid-revision" }, 400);
          if (typeof value.required !== "boolean")
            return response({ error: "invalid-message-approval" }, 400);
          const result = await updateMessageApproval(
            folder,
            expectedRevision,
            value.required,
          );
          return response(result, result.kind === "blocked" ? 409 : 200);
        }
        if (!["/api/preview", "/api/update"].includes(url.pathname))
          return response({ error: "not-found" }, 404);
        const withVoice = ownDataValue(input, "voice") !== undefined;
        const withPreset = ownDataValue(input, "preset") !== undefined;
        const value = stateFields(input, [
          "expectedRevision",
          "profile",
          ...(withPreset ? ["preset"] : []),
          ...(withVoice ? ["voice"] : []),
        ]);
        const expectedRevision = revisionOf(value.expectedRevision);
        if (expectedRevision === null)
          return response({ error: "invalid-revision" }, 400);
        const operation =
          url.pathname === "/api/update" ? updateProfile : inspectProfileChange;
        const result = await operation(folder, expectedRevision, {
          profile: value.profile,
          ...(withPreset ? { preset: value.preset } : {}),
          ...(withVoice ? { voice: value.voice } : {}),
        });
        // A profile change that makes this a Team Environment ends a running
        // gh sign-in or key linking at once: its holder reads the refusal.
        if (url.pathname === "/api/update" && result.kind === "updated") {
          // The preset may have changed whether the shell says anything, and
          // what the catalog says of the Personalspace and the secrets.
          setup.forget();
          catalog.forget();
          const preset = await folderPreset(folder).catch(() => undefined);
          if (preset === undefined || githubLoginRefused(preset, "gh", "login"))
            logins.refuse("gh");
        }
        return response(result, result.kind === "blocked" ? 409 : 200);
      } catch (error) {
        if (error instanceof BodyTooLarge)
          return response({ error: "body-too-large" }, 413);
        return response(
          { error: "operation-failed", recoveryMayBeRequired: true },
          400,
        );
      } finally {
        // Answered, whether it succeeded or not (`toolsChangePaths`).
        if (changesTools) toolsReading.forget();
      }
    },
  });
  // The listener above exists: only now is the version reported, and the
  // updater's health poll reads it. There is nothing to commit or undo here:
  // the switch of `bin/lazurio` was the commit (docs/update.md "Activation").
  const health = installed
    ? await serveHealthSocket(installed.base, {
        version: installed.version,
        entry: entryDigest(entry),
      })
    : null;
  pill?.start();
  settings?.start();
  // Whose Personalspace this is, decided once in the background now, so
  // that the page's first catalog already knows it. Reads no Folder lock.
  void personalspace.peek(folder).catch(() => undefined);
  // The page's first open finds the catalog read (catalog-reading.ts), in
  // the background once whose Personalspace this is was decided; and, on an
  // installed Launchpad, the service of its base, the tools read with their
  // sign-ins, as its page asks for them on its load (tools-reading.ts). Not
  // on a public Environment, which has no tools.
  const warming = personalspace
    .settled()
    .then(() => (closing ? undefined : catalog.read()))
    .then(
      () => undefined,
      () => undefined,
    );
  if (installed !== undefined && !publicEnvironment) toolsReading.warm();
  // The Launchpad's holds, reconciled with the hub's list from now on.
  await holder?.start();
  // Buddy's stored prompts (decision F64, addendum of 2026-10-25): where the
  // entry names his origin, his persona is read now, in the background, and
  // again every two minutes until the Launchpad stops (`personaWatchMs`), so a
  // refresh owed since this Launchpad last ran, or by a change no page saw
  // (a change of his Lazurio layer included), is applied once he is idle,
  // without anyone opening a page. A Platform update restarts the Launchpad;
  // the Folder refresh that writes his new layer may come after it. Never a
  // reason for the start to wait or fail.
  buddySignal?.start();
  const buddyAtStart = buddyWindow
    ? buddyPersona.start().catch(() => undefined)
    : Promise.resolve();
  // ChatGPT's apps (decision F42's addendum of 2026-10-27): where this
  // Launchpad sets Executor up, it keeps the operator's Codex in line with
  // what the Folder records, once now and after every change it makes.
  // Never awaited and never a reason for the start to fail; its journal
  // says the outcome, never a value.
  const codexAppsAtStart = installed?.codexAppsAtStart;
  if (codexApps === null && codexAppsAtStart !== undefined)
    void (async () => {
      if (!(await codexAppsAtStart()) || closing) return;
      codexApps = codexAppsInputOf(process.env, process.platform);
      const { converged } = await convergeChatgptApps(folder, codexApps);
      if (converged !== null)
        console.log(
          JSON.stringify({
            scope: "chatgpt-apps",
            event: "converge",
            outcome: converged.kind,
            ...(converged.reason === undefined
              ? {}
              : { reason: converged.reason }),
          }),
        );
      integrations.forget();
    })().catch(() => undefined);
  // Executor (decision F44, addendum of 2026-10-11, #298): where install and
  // update only report it, this Launchpad sets it up in the background once
  // it listens, through the one setup of Settings → Tools. Never awaited and
  // never a reason for the start to fail; one attempt per start, so a setup
  // that stops waits for the row's action. Closing is asked after each wait:
  // here before the state is read, and by the routes before the setup.
  const executorAtStart = installed?.executorAtStart;
  const brainAtStart = installed?.brainAtStart;
  if (executorAtStart !== undefined)
    void (async () => {
      if (!(await executorAtStart()) || closing) return;
      if (await executor.atStart()) {
        // Once it has ended, the tools are read again for the page.
        await executor.settled().catch(() => undefined);
        toolsReading.forget();
        if (!closing) toolsReading.warm();
      }
      // The person's brain (plan LZD-0033 R11a), once Executor's setup has
      // ended: `lazurio brain setup` runs as a child process, so the brain's
      // owner credential is never read here; where its server answers,
      // Executor gets the custom server Brain. Closed labels only.
      if (brainAtStart === undefined || closing) return;
      // Again once Machines mark the handover, where the start's apply
      // writes that mark only after this start (#1120).
      const labels = await brainSetupAtStart({
        run: brainAtStart,
        handover:
          installed?.brainHandover?.check ??
          (() =>
            stat(brainHandoverMark).then(
              () => true,
              () => false,
            )),
        ...(installed?.brainHandover?.waitMs === undefined
          ? {}
          : { waitMs: installed.brainHandover.waitMs }),
        signal: brainAtStartStop.signal,
        report: (waiting) =>
          console.log(
            JSON.stringify({ scope: "brain", event: "setup", ...waiting }),
          ),
        // After every run, also between windows of search by meaning: where
        // the server answers, Executor gets Brain at once, not only once the
        // last window is done.
        settled: async (run) => {
          const server =
            brainAnswers(run) && !closing
              ? await convergeBrainServer(
                  brainPaths(homedir()),
                  integrations.customServers,
                ).catch(() => "failed" as const)
              : undefined;
          if (server === "added" || server === "updated") integrations.forget();
          if (run !== null && server !== undefined && server !== "kept")
            console.log(
              JSON.stringify({
                scope: "brain",
                event: "executor",
                server: run.server,
                executor: server,
              }),
            );
        },
      });
      if (labels !== null)
        console.log(
          JSON.stringify({ scope: "brain", event: "setup", ...labels }),
        );
    })().catch(() => undefined);
  // The Environment's own vault (decision F53), by the same pattern: where
  // the vault needs it, the one setup of Settings → Tools runs in the
  // background once the Launchpad listens; never awaited, never a reason for
  // the start to fail, one attempt per start.
  const vaultAtStart = installed?.vaultAtStart;
  // The Správci of a work Environment leave its vault when it is assigned to
  // someone else (F53's addendum of 2026-10-14): looked at once the start's
  // setup has ended, then every five minutes, never waiting for anyone to
  // open the vault page. A look reads the handover and one local file; only
  // a changed assignment asks the vault. One look at a time.
  let audienceTimer: ReturnType<typeof setInterval> | undefined;
  let looking = false;
  const lookAtAudience = () => {
    if (closing || looking) return;
    looking = true;
    void vaultPage
      .audience()
      .catch(() => undefined)
      .finally(() => {
        looking = false;
      });
  };
  if (vaultAtStart !== undefined)
    void (async () => {
      if (!(await vaultAtStart()) || closing) return;
      await vault.atStart();
      await vault.settled();
      toolsReading.forget();
      if (!closing) toolsReading.warm();
      if (closing) return;
      lookAtAudience();
      audienceTimer = setInterval(lookAtAudience, vaultAudienceEveryMs);
    })().catch(() => undefined);
  // The Environment's routes (root decision 0224): where the handover
  // declares the home access service, one synchronization once the
  // Launchpad listens and then every minute, one at a time, never awaited
  // and never a reason for the start to fail. The service re-derives every
  // minute and a target's deadline is at most 210 s after its facts were
  // read, so a route stays while the service confirms it and goes within
  // one minute after its deadline when it does not.
  // Every tick reads the live handover again (review of #833), so a
  // declaration added, replaced or removed after start takes effect within a
  // minute and an old origin is never asked again; without a declaration,
  // with a handover it cannot read, or on a base that cannot show it is
  // hosted but has route files, a tick only lets expired routes go, and
  // whatever it writes it writes under the routes lock for the declaration
  // still current (`runEnvironmentRoutes`, decision F70's amendment of
  // 2026-11-03).
  const routesAtStart = installed?.routesAtStart;
  let stopRoutes: (() => void) | undefined;
  if (routesAtStart !== undefined) {
    const location = { home: homedir(), uid: process.getuid?.() };
    stopRoutes = runEnvironmentRoutes(
      async () => (closing ? { kind: "off" } : routesAtStart()),
      (service) =>
        syncEnvironmentRoutes(location, service, {
          run: runTool,
          now: Date.now,
          current: liveRoutesSource(),
        }),
      () => expireRoutes(location, Date.now),
      {
        everyMs: routesEveryMs,
        setInterval: (tick, ms) => setInterval(tick, ms),
        clearInterval: (handle) =>
          clearInterval(handle as ReturnType<typeof setInterval>),
      },
    );
  }
  // The links between T3 Code servers (root decisions 0157 and 0252):
  // once the Launchpad listens, a five-minute full look keeps links paired
  // and synced, while an independent 15-second tick enforces bounded target
  // PeerLink leases (`<= 210 s`) and drives fast transient-outage recovery on
  // sources (`30 s -> 60 s -> 120 s`). Both run one tick at a time, never
  // awaited at start, and stop cleanly on `close()`.
  const t3LinksAtStart = installed?.t3LinksAtStart;
  const t3LinksOptions = installed?.t3LinksOptions;
  let stopT3Links: (() => void) | undefined;
  let stopT3LinkLeases: (() => void) | undefined;
  if (t3LinksAtStart !== undefined) {
    stopT3Links = runT3Links(
      async () => {
        if (closing || !(await t3LinksAtStart())) return;
        if (t3LinksOptions?.sync !== undefined) {
          await t3LinksOptions.sync();
          return;
        }
        await syncLiveT3Links(homedir(), process.getuid?.());
      },
      {
        everyMs: t3LinksOptions?.syncEveryMs ?? t3LinksEveryMs,
        setInterval: (tick, ms) => setInterval(tick, ms),
        clearInterval: (handle) =>
          clearInterval(handle as ReturnType<typeof setInterval>),
      },
    );
    stopT3LinkLeases = runT3Links(
      async () => {
        if (closing || !(await t3LinksAtStart())) return;
        if (t3LinksOptions?.leaseTick !== undefined) {
          await t3LinksOptions.leaseTick();
          return;
        }
        await tickLiveT3LinkLeases(
          homedir(),
          process.getuid?.(),
          undefined,
          undefined,
          { backgroundSourceRecovery: true },
        );
      },
      {
        everyMs: t3LinksOptions?.leaseEveryMs ?? t3LinkLeaseEveryMs,
        setInterval: (tick, ms) => setInterval(tick, ms),
        clearInterval: (handle) =>
          clearInterval(handle as ReturnType<typeof setInterval>),
      },
    );
  }
  let stopNativeChatEnforcer: (() => void) | undefined;
  if (nativeChatEnabled)
    stopNativeChatEnforcer = runNativeChatLeaseEnforcer(
      async () => {
        if (closing) return;
        await enforceNativeChatLeases(nativeChatSeams());
      },
      {
        everyMs:
          hostedOptions.nativeChatPairing?.enforceEveryMs ??
          nativeChatLeaseEnforceEveryMs,
        setInterval: (tick, ms) => setInterval(tick, ms),
        clearInterval: (handle) =>
          clearInterval(handle as ReturnType<typeof setInterval>),
      },
    );
  let closePending: ReturnType<
    ReturnType<typeof createApplicationLifecycle>["close"]
  > | null = null;
  return {
    server,
    url:
      entry === null
        ? `${server.url.href}#${token}`
        : `${entry.externalOrigin}/`,
    hosted: entry !== null,
    /** Resolves when the reads this Launchpad began on its own in the
     * background have ended: whose Personalspace this is, decided at its
     * start, the shell's setup, read again after a change, and Buddy's
     * persona read at its start, with the apply that reading started. No
     * answer waits for them (none waits for GitHub); what observes what the
     * Launchpad asks GitHub or its Folder waits here first, so that it
     * observes the request it makes and not the start's own work. */
    async settled(): Promise<void> {
      await Promise.all([
        personalspace.settled(),
        setup.settled(),
        warming,
        buddyAtStart,
      ]);
    },
    close() {
      closing = true;
      brainAtStartStop.abort();
      clearInterval(audienceTimer);
      stopRoutes?.();
      stopT3Links?.();
      stopT3LinkLeases?.();
      stopNativeChatEnforcer?.();
      catalog.close();
      buddyPersona.close();
      buddySignal?.close();
      for (const stop of [...buddySignalStreams]) stop();
      if (!closePending)
        closePending = (async () => {
          // Close admission immediately, before waiting for HTTP requests to drain.
          // Existing requests and shutdown must share the same lifecycle queue.
          const applicationClose = applications?.close();
          const moduleClose = modules.close();
          const loginClose = logins.close();
          pill?.stop();
          // No more questions; a Folder change in progress completes.
          const settingsClose = settings?.stop();
          await server.stop(true);
          // No more holds; a write under way completes.
          await holder?.stop();
          // An upload cut off by the stop removes its temporary file first.
          await files.close();
          await shell?.stop();
          await health?.stop(true);
          await loginClose;
          // Each switch that follows a sign-in is a Folder change: it
          // completes.
          await Promise.allSettled(switching);
          await settingsClose;
          const result = applicationClose
            ? await applicationClose
            : Object.freeze({ kind: "closed" as const });
          // Session apps of the catalog end with this Launchpad.
          return (await moduleClose).kind === "closed"
            ? result
            : Object.freeze({ kind: "incomplete" as const });
        })().finally(() => {
          closePending = null;
        });
      return closePending;
    },
  };
}
