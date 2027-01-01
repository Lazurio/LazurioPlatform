import { parseArgs } from "node:util";
import { appsHelp, runAppsCommand } from "./agent-entry/cli";
import { runBrainSetup } from "./brain/at-start";
import { brainHelp, runBrainCommand } from "./brain/cli";
import { browserBuildHelp, runBrowserBuildCommand } from "./browser/build-cli";
import {
  browserCommandWithoutNotice,
  browserHelp,
  runBrowserCommand,
} from "./browser/cli";
import { runViewService } from "./browser/people/serve";
import { buddyHelp, runBuddyCommand } from "./buddy/cli";
import { buddySignalProcess } from "./buddy/signal";
import {
  computerHelp,
  runComputerCommand,
  runComputerSession,
} from "./computers/cli";
import {
  ContentUsageError,
  contentHelp,
  isContentCommand,
  runContentCommand,
} from "./content/cli";
import { deviceHelp, runDeviceCommand } from "./device/cli";
import { doctorHelp, runDoctorCommand } from "./doctor/cli";
import { executorHelp, runExecutorCommand } from "./executor/cli";
import { filesHelp, runFilesCommand } from "./files/cli";
import { FolderAdoptionError } from "./folder/handover-layout";
import { initializeFolder } from "./folder/initialize-folder";
import { inspectProfileChange } from "./folder/inspect-profile-change";
import {
  folderInstructionsHelp,
  runFolderInstructionsCommand,
} from "./folder/instructions-cli";
import { inspectOutput } from "./folder/inventory";
import { FolderOperationBusyError } from "./folder/lock";
import {
  canonicalCheckoutDirectory,
  inspectOwnedDirectory,
} from "./folder/owned-directory";
import { executionOs } from "./folder/platform";
import { presetPurpose } from "./folder/presets";
import { previewFolder } from "./folder/preview";
import { parseFolderProfile } from "./folder/profile";
import { resumeInitialization } from "./folder/resume-initialization";
import { stateFields } from "./folder/state";
import { resumeProfileUpdate, updateProfile } from "./folder/update-profile";
import { githubHelp, runGithubCommand } from "./github/cli";
import { credentialHelper } from "./github/credential";
import { checkoutOrigin, runGhLauncher, runInherited } from "./github/launcher";
import { githubHttp } from "./github/oauth";
import { pilotPaths } from "./github/pilot";
import { intakeHelp, runIntakeCommand } from "./intake/cli";
import { integrationsHelp, runIntegrationsCommand } from "./integrations/cli";
import {
  readApplicationRequest,
  requestApplication,
} from "./launchpad/application-client";
import { chatHelp, runChatCommand } from "./launchpad/chat-cli";
import {
  recoveryCheck,
  startOrRecover,
  startRecoveryMode,
} from "./launchpad/recovery-mode";
import { startLaunchpad } from "./launchpad/server";
import { createUpdatePill } from "./launchpad/update-pill";
import {
  describeFolderAdoption,
  folderBusyAnswer,
  MachineUsageError,
  machineHelp,
  runMachineCommand,
} from "./machine/cli";
import { hostedOperatorFolder } from "./machine/operator";
import { createApplicationCoordination } from "./modules/application-coordination";
import {
  type ApplicationRunner,
  selectApplicationRunnerKind,
} from "./modules/application-runner";
import { createApplicationLifecycle } from "./modules/lifecycle";
import {
  localApplicationAdapters,
  serviceApplicationAdapters,
} from "./modules/local-application-adapters";
import {
  ModuleUsageError,
  moduleHelp,
  runModuleCommand,
} from "./modules/module-cli";
import {
  ModuleCreateUsageError,
  moduleCreateHelp,
  runModuleCreateCommand,
} from "./modules/module-create-cli";
import { type ModuleVerb, moduleVerbs } from "./modules/module-operations";
import { processGuardCommand, runProcessGuard } from "./modules/process-guard";
import {
  ModuleReadinessUsageError,
  moduleReadinessHelp,
  runModuleReadinessCommand,
} from "./modules/readiness-cli";
import {
  createServiceManagerProcess,
  userManagerState,
} from "./modules/service-manager-process";
import { createSessionRunner } from "./modules/session-runner";
import {
  applicationCoordinationLockFile,
  createSystemdUserRunner,
} from "./modules/systemd-user-runner";
import {
  CheckUsageError,
  checkHelp,
  runOrganizationCheckCommand,
} from "./organizations/check-cli";
import {
  CatalogUsageError,
  catalogHelp,
  runCatalogCommand,
} from "./organizations/cli";
import {
  CreateUsageError,
  createHelp,
  runOrganizationCreateCommand,
} from "./organizations/create-cli";
import { readOrganizationApplications } from "./organizations/read-applications";
import {
  RoleUsageError,
  roleHelp,
  runOrganizationRoleCommand,
} from "./organizations/role-cli";
import { routeHelp, runOrganizationRoute } from "./organizations/route";
import {
  runOrganizationSkillsCommand,
  SkillsUsageError,
  skillsHelp,
} from "./organizations/skills-cli";
import { appHelp, runAppCommand } from "./production/cli";
import { recoverHelp, recoverySource, runRecoverCommand } from "./recover/cli";
import { runServiceCommand, serviceHelp } from "./service/cli";
import { runThemeCommand, themeHelp } from "./theme/cli";
import { runToolsCommand, ToolsUsageError, toolsHelp } from "./tools/cli";
import { openedView } from "./tools/sign-in-page";
import { runTool } from "./tools/status";
import {
  type CommandOutput,
  executorAtStart,
  installBase,
  noticeAfterCommand,
  operatorFolder,
  processContext,
  routesAtStart,
  runInstallCommand,
  runUpdateCommand,
  selfCheckCommand,
  updateEnvironment,
  updateHelp,
  vaultAtStart,
  versionCommand,
} from "./update/cli";
import { selectActivator } from "./update/launchpad-activation";
import { layout } from "./update/layout";
import { detectServiceControl } from "./update/service-control";
import {
  convergeAfterUpdater,
  runningUpdater,
} from "./update/units-after-update";
import { runVaultCommand, vaultHelp } from "./vault/cli";
import { runWorkshopCommand, workshopHelp } from "./workshop/cli";

// Update commands return their own typed output and stable exit status.
/** A command whose output is a file's exact bytes (`lazurio device`): written
 * as it is, without the newline console.log would add (#1419). */
function emitExact(output: CommandOutput): number {
  if (output.stdout) process.stdout.write(output.stdout);
  if (output.stderr) process.stderr.write(output.stderr);
  return output.code;
}

function emit(output: CommandOutput): number {
  if (output.stdout) console.log(output.stdout);
  if (output.stderr) console.error(output.stderr);
  return output.code;
}

// The installed Launchpad of this base answers the updater's health question
// and serves the update pill on the same update core and service the CLI uses.
// Where install and update only report Executor, it sets Executor up after
// it starts (decision F44, addendum of 2026-10-11), and the Environment's own
// vault where it needs it (decision F53).
async function installedLaunchpad(explicitBase: string, folder: string) {
  const context = processContext();
  const base = installBase(context, explicitBase);
  // The pill reports a needed refresh of the Folder this Launchpad serves.
  const environment = await updateEnvironment(context, base, folder);
  return {
    base,
    version: context.identity.version,
    pill: createUpdatePill({
      environment,
      activator: selectActivator({
        base,
        env: process.env,
        supervised: environment.service !== null,
      }),
    }),
    // What converges the units of a base that an older version updated.
    units: environment,
    executorAtStart: executorAtStart(context, base),
    // The person's brain (plan LZD-0033 R11a): after Executor's setup at
    // start, `lazurio brain setup` in a child process of this very
    // executable; it decides itself whether this is a Personal Environment.
    brainAtStart: () =>
      runBrainSetup({
        executable: context.executable,
        run: runTool,
        env: process.env,
      }),
    vaultAtStart: vaultAtStart(context, base),
    // The Environment's routes from its home access service (root decision
    // 0224), where the handover declares it.
    routesAtStart: routesAtStart(context, base),
    // The links between T3 Code servers along the Environment's edges (root
    // decision 0157, amended 2026-11-17): exactly where it sets Executor up.
    t3LinksAtStart: executorAtStart(context, base),
    // The sign by Buddy GEN4's avatar (plan LZD-0033): the server follows it
    // only where the entry names Buddy GEN4.
    buddySignalAtStart: buddySignalProcess({
      path: process.env.PATH,
      home: process.env.HOME,
    }),
    // ChatGPT's apps in the operator's Codex (decision F42's addendum of
    // 2026-10-27): exactly where it sets Executor up.
    codexAppsAtStart: executorAtStart(context, base),
  };
}

// Status and Stop without a Launchpad, for applications owned by the service
// manager only: their truth is the manager's, so a short-lived owner over the
// same core and runner reads or stops exactly what a Launchpad would. A session
// application exists only inside its Launchpad and is never reachable this way.
async function operateServiceApplication(input: unknown) {
  const value = stateFields(input, [
    "organizationDirectory",
    "operation",
    "selection",
  ]);
  if (
    typeof value.organizationDirectory !== "string" ||
    !["status", "stop"].includes(value.operation as string)
  )
    throw new Error("Direct application request supports status and stop");
  // ONE canonical spelling before any unit name or lock file is derived from it.
  const organizationDirectory = await canonicalCheckoutDirectory(
    value.organizationDirectory,
  );
  const runtimeDirectory = process.env.XDG_RUNTIME_DIR;
  const kind = await selectApplicationRunnerKind({
    platform: process.platform,
    environment: { XDG_RUNTIME_DIR: runtimeDirectory },
    userManagerState: () =>
      userManagerState(createServiceManagerProcess(runtimeDirectory ?? "")),
  });
  if (kind !== "systemd-user")
    return {
      httpOk: false,
      result: { kind: "launchpad-required" } as Record<string, unknown>,
    };
  const lifecycle = createApplicationLifecycle(
    serviceApplicationAdapters({
      organizationDirectory,
      runner: createSystemdUserRunner({
        organizationDirectory,
        runtimeDirectory: runtimeDirectory as string,
        run: createServiceManagerProcess(runtimeDirectory as string),
      }),
      coordination: createApplicationCoordination({
        lockFile: applicationCoordinationLockFile(
          runtimeDirectory as string,
          organizationDirectory,
        ),
      }),
    }),
  );
  try {
    const result =
      value.operation === "stop"
        ? await lifecycle.stop(value.selection)
        : await lifecycle.status(value.selection);
    return { httpOk: true, result: result as Record<string, unknown> };
  } finally {
    await lifecycle.close();
  }
}

// A Git credential request on stdin: a few lines; anything over 64 KiB is
// not one.
async function readCredentialRequest(): Promise<string | null> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += buffer.byteLength;
    if (length > 65_536) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// The GitHub sign-in pilot's gh launcher (decision F48): gh's own terminal,
// output and exit status; only refusals of the launcher are its own.
async function runGithubLauncher(args: string[]): Promise<number> {
  const paths = pilotPaths(process.env);
  if (paths === undefined) {
    console.error(
      "gh (Lazurio): the GitHub sign-in pilot needs an absolute HOME.",
    );
    return 1;
  }
  try {
    return await runGhLauncher(args, {
      env: process.env,
      paths,
      http: githubHttp(),
      now: () => Date.now(),
      readOrigin: () => checkoutOrigin(process.env),
      runGh: runInherited,
      writeStderr: (text) => process.stderr.write(text),
      // A request over the bound answers like an unknown one: nothing.
      readStdin: async () => (await readCredentialRequest()) ?? "",
      writeStdout: (text) => process.stdout.write(text),
    });
  } catch {
    console.error("gh (Lazurio): the launcher failed.");
    return 1;
  }
}

// Git's credential helper of the pilot: Git's protocol on stdin and stdout,
// nothing else on stdout ever (https://git-scm.com/docs/git-credential).
async function runGithubCredential(args: string[]): Promise<number> {
  const request = await readCredentialRequest();
  if (request === null) return 1;
  const paths = pilotPaths(process.env);
  if (args.length !== 1 || paths === undefined) {
    if (args[0] === "get") process.stdout.write("quit=1\n");
    return 0;
  }
  try {
    const { stdout, code } = await credentialHelper(
      args[0] as string,
      request,
      {
        paths,
        http: githubHttp(),
        now: () => Date.now(),
        writeStderr: (text) => process.stderr.write(text),
      },
    );
    process.stdout.write(stdout);
    return code;
  } catch {
    if (args[0] === "get") process.stdout.write("quit=1\n");
    process.stderr.write("git (Lazurio): the credential helper failed.\n");
    return 0;
  }
}

// CLI entrypoint. No implicit folder discovery; installation and update are the
// `install` and `update` commands of the one update core (docs/update.md).
export async function runCli(args: string[]): Promise<number> {
  // The pilot's launcher and helper speak gh's and Git's protocols, never
  // followed by the update notice.
  if (args[0] === "github" && args[1] === "gh")
    return runGithubLauncher(args.slice(2));
  if (args[0] === "github" && args[1] === "credential")
    return runGithubCredential(args.slice(2));
  // A person's computer for agents (decision F75): `mcp` speaks MCP on stdin
  // and stdout until its agent leaves, never followed by the update notice,
  // and ends the process itself since stdin may stay open.
  if (args[0] === "computer" && args[1] === "mcp") {
    const code = await runComputerSession(args.slice(1), processContext());
    await new Promise<void>((resolve) =>
      process.stdout.write("", () => resolve()),
    );
    process.exit(code);
  }
  if (args[0] === "--version") return emit(versionCommand(args.slice(1)));
  if (args[0] === "self-check")
    return emit(await selfCheckCommand(args.slice(1)));
  if (args[0] === "install")
    return emit(await runInstallCommand(args.slice(1)));
  if (args[0] === "update") return emit(await runUpdateCommand(args.slice(1)));
  // Like the update commands: its output is the answer, with no notice.
  if (args[0] === "recover")
    return emit(await runRecoverCommand(args.slice(1)));
  // Its answer already says whether an update is available.
  if (args[0] === "doctor") return emit(await runDoctorCommand(args.slice(1)));
  // Only the requested payload or a closed error code, no update diagnostics.
  if (
    args[0] === "organization" &&
    (args[1] === "directory" ||
      args[1] === "target" ||
      args[1] === "instructions")
  ) {
    const result = await runOrganizationRoute(args);
    if (result.code === 0) console.log(result.stdout);
    else console.error(result.stderr);
    return result.code;
  }
  const code = await runOtherCommand(args);
  // Every other command ends with the one-line notice (docs/update.md
  // "Surfaces"): from `last-check.json` only, on stderr, never the network.
  // Not the browser commands that run inside other programs: the view
  // service and the default browser (root decision 0201 point 5).
  if (
    args[0] !== "launchpad" &&
    args[0] !== "device" &&
    !(args[0] === "browser" && browserCommandWithoutNotice(args.slice(1)))
  ) {
    const notice = await noticeAfterCommand();
    if (notice) console.error(notice);
  }
  return code;
}

async function runOtherCommand(args: string[]): Promise<number> {
  // The link alone on stdout; the notice follows on stderr.
  if (args[0] === "chat")
    return emit(await runChatCommand(args.slice(1), processContext()));
  // Buddy's chat (decision F61), his state (decision F63) and his persona:
  // JSON on stdout.
  if (args[0] === "buddy")
    return emit(await runBuddyCommand(args.slice(1), processContext()));
  // The Environment's theme (root decision 0208): its JSON on stdout.
  if (args[0] === "theme")
    return emit(await runThemeCommand(args.slice(1), processContext()));
  // The Environment browser's people's view (decision F39): the service the
  // view unit runs until it is stopped.
  if (args[0] === "browser" && args[1] === "serve")
    return runViewService(args.slice(2), process.env);
  // Which Chrome the Environment browser is, and its change (decision F38's
  // addendum of 2026-12-29): the steps go to stderr.
  if (args[0] === "browser" && args[1] === "build")
    return emit(
      await runBrowserBuildCommand(args.slice(2), {
        ...processContext(),
        progress: (line) => console.error(line),
      }),
    );
  // The Environment browser (decision F38): a thread's window and the link to
  // its view.
  if (args[0] === "browser")
    return emit(await runBrowserCommand(args.slice(1), processContext()));
  // Colleagues' applications for agents (Lazurio Auth
  // docs/agent-application-entry.md, plan LZD-0009 M9): the list through the
  // Environment's relay, and one application opened in the thread's window
  // of the Environment browser by its one-time hand-over.
  if (args[0] === "apps")
    return emit(await runAppsCommand(args.slice(1), processContext()));
  // A Repository Maintainer's own Applications in production (root decision
  // 0239): the output of `app exec` goes out as it comes.
  if (args[0] === "app")
    return emit(
      await runAppCommand(args.slice(1), {
        ...processContext(),
        print: (line) => console.log(line),
      }),
    );
  // The Environment's vault (decisions F43, F53): `vault env` prints the
  // shell exports alone on stdout, for `eval "$(lazurio vault env)"`;
  // setup's steps and every refusal go to stderr.
  if (args[0] === "vault")
    return emit(
      await runVaultCommand(args.slice(1), {
        ...processContext(),
        progress: (line) => console.error(line),
      }),
    );
  // The agent on the user's own computer (LZD-0067): read-only context over
  // SSH, the tool that every release updates.
  if (args[0] === "device")
    return emitExact(await runDeviceCommand(args.slice(1), processContext()));
  // People's computers for agents (decision F75): the list and removal.
  if (args[0] === "computer")
    return emit(await runComputerCommand(args.slice(1), processContext()));
  // The person's memory of a Personal Environment (plan LZD-0033 R11a).
  if (args[0] === "brain")
    return emit(await runBrainCommand(args.slice(1), processContext()));
  // The intake of work for the Environment's bots (decision 0268 point 7).
  if (args[0] === "intake")
    return emit(await runIntakeCommand(args.slice(1), processContext()));
  // Executor of a Remote Environment (decision F44): setup's steps go to
  // stderr, the state to stdout.
  if (args[0] === "executor")
    return emit(
      await runExecutorCommand(args.slice(1), {
        ...processContext(),
        progress: (line) => console.error(line),
      }),
    );
  // The shared GitHub App sign-in pilot (decision F48): a running
  // sign-in writes its code to stdout as it comes; Ctrl-C cancels it.
  if (args[0] === "github") {
    const interrupt = new AbortController();
    const onInterrupt = () => interrupt.abort();
    if (args[1] === "sign-in") process.once("SIGINT", onInterrupt);
    try {
      const context = processContext();
      return emit(
        await runGithubCommand(args.slice(1), {
          env: context.env,
          platform: context.platform,
          executable: context.executable,
          hostedFolder: context.hostedFolder,
          signal: interrupt.signal,
        }),
      );
    } finally {
      process.removeListener("SIGINT", onInterrupt);
    }
  }
  // The Integrace of this Environment (decision F42): the same reading as
  // the Launchpad's Apps → Integrace.
  if (args[0] === "integrations")
    return emit(await runIntegrationsCommand(args.slice(1), processContext()));
  // The link or path alone on stdout; the note follows on stderr.
  if (args[0] === "files")
    return emit(
      await runFilesCommand(args.slice(1), {
        ...processContext(),
        cwd: process.cwd(),
      }),
    );
  // The workshop (decision 0242): a working copy for a task, what its clean-up
  // would do, and the clean-up, which nothing starts on its own yet.
  if (args[0] === "workshop")
    return emit(
      await runWorkshopCommand(args.slice(1), {
        ...processContext(),
        cwd: process.cwd(),
      }),
    );
  // Scripts and programs that have to keep running here (decision 0242),
  // installed from a repository.
  if (args[0] === "service")
    return emit(
      await runServiceCommand(args.slice(1), {
        ...processContext(),
        cwd: process.cwd(),
      }),
    );
  // The person's own instructions for agents (root decision 0233): the
  // answer on stdout, a wrong invocation with the help on stderr. Without
  // --folder it speaks about the Environment's own Folder, found as
  // `lazurio integrations` finds it.
  if (args[0] === "folder")
    return emit(
      await runFolderInstructionsCommand(args.slice(1), {
        defaultFolder: () => operatorFolder(processContext()),
      }),
    );
  if (args[0] === "machine") {
    try {
      // folder-refresh restarts this base's supervised Launchpad when it
      // recorded a different entry (src/machine/launchpad-entry.ts).
      const context = processContext();
      const { code, result } = await runMachineCommand(args.slice(1), {
        service: () =>
          detectServiceControl({
            base: installBase(context, undefined),
            platform: context.platform,
            env: context.env,
          }),
        version: context.identity.version,
        // Where a restart still owed is kept; without an install base none.
        owed: (() => {
          try {
            return layout(installBase(context, undefined)).launchpadRestartOwed;
          } catch {
            return undefined;
          }
        })(),
      });
      // Exactly one JSON object on stdout in every outcome (issue #655); a
      // failure's text for people follows on stderr.
      console.log(JSON.stringify(result));
      if (result.kind === "failed")
        console.error(
          "Folder operation failed. State may require recovery; no automatic retry or cleanup was performed.",
        );
      return code;
    } catch (error) {
      // A wrong invocation is a usage error with the help text, not a failed
      // Folder operation; nothing was read or written.
      if (!(error instanceof MachineUsageError)) throw error;
      console.error(`${error.message}\n${machineHelp}`);
      return 2;
    }
  }
  if (args[0] === "tools") {
    // Ctrl-C cancels a running `tools login` (its process group is killed);
    // other tools commands end as before.
    const interrupt = new AbortController();
    const onInterrupt = () => interrupt.abort();
    if (args[1] === "login") process.once("SIGINT", onInterrupt);
    try {
      const { code, text } = await runToolsCommand(args.slice(1), {
        env: process.env,
        platform: process.platform,
        signal: interrupt.signal,
        // gh on a Team Environment: the hosted operator Folder's preset.
        hostedFolder: hostedOperatorFolder,
        // The sign-in page of codex and claude on a Remote Environment opens
        // as `lazurio browser open` opens a page (F19's addendum of
        // 2026-10-15), in a T3 Code thread in its panel.
        openPage: async (url) =>
          openedView(
            await runBrowserCommand(["open", "--json", url], processContext()),
          ),
        // A code of Claude's code page is typed only where a person types.
        input: process.stdin.isTTY ? process.stdin : undefined,
      });
      if (text) console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof ToolsUsageError)) throw error;
      console.error(`${error.message}\n${toolsHelp}`);
      return 2;
    } finally {
      process.removeListener("SIGINT", onInterrupt);
    }
  }
  // A module of the person's own (decision F52): steps as they happen, then
  // the report.
  if (args[0] === "module" && args[1] === "create") {
    try {
      return await runModuleCreateCommand(
        args,
        { ...processContext(), cwd: process.cwd() },
        (line) => console.log(line),
      );
    } catch (error) {
      if (!(error instanceof ModuleCreateUsageError)) throw error;
      console.error(`${error.message}\n${moduleCreateHelp}`);
      return 2;
    }
  }
  // Whether a Module is ready as an Application (decision 0249, #423).
  if (args[0] === "module" && args[1] === "readiness") {
    try {
      const { code, text } = await runModuleReadinessCommand(args);
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof ModuleReadinessUsageError)) throw error;
      console.error(`${error.message}\n${moduleReadinessHelp}`);
      return 2;
    }
  }
  // Every verb of the module lifecycle, `prepare` included (issue #114).
  if (args[0] === "module" && moduleVerbs.includes(args[1] as ModuleVerb)) {
    try {
      const { code, text } = await runModuleCommand(args, processContext());
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof ModuleUsageError)) throw error;
      console.error(`${error.message}\n${moduleHelp}`);
      return 2;
    }
  }
  if (isContentCommand(args)) {
    // One line per step as it happens, then the result.
    try {
      return await runContentCommand(args, processContext(), (line) =>
        console.log(line),
      );
    } catch (error) {
      if (!(error instanceof ContentUsageError)) throw error;
      console.error(`${error.message}\n${contentHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization" && args[1] === "check") {
    try {
      const { code, text } = await runOrganizationCheckCommand(args);
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof CheckUsageError)) throw error;
      console.error(`${error.message}\n${checkHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization" && args[1] === "create") {
    try {
      const { code, text } = await runOrganizationCreateCommand(
        args.slice(2),
        processContext(),
      );
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof CreateUsageError)) throw error;
      console.error(`${error.message}\n${createHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization" && args[1] === "role") {
    try {
      const { code, text } = await runOrganizationRoleCommand(
        args,
        processContext(),
      );
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof RoleUsageError)) throw error;
      console.error(`${error.message}\n${roleHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization" && args[1] === "skills") {
    try {
      const { code, text } = await runOrganizationSkillsCommand(
        args,
        processContext(),
      );
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof SkillsUsageError)) throw error;
      console.error(`${error.message}\n${skillsHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization" || args[0] === "module") {
    try {
      const { code, text } = await runCatalogCommand(args, processContext());
      console.log(text);
      return code;
    } catch (error) {
      if (!(error instanceof CatalogUsageError)) throw error;
      console.error(`${error.message}\n${catalogHelp}`);
      return 2;
    }
  }
  if (args[0] === "organization-inspect") {
    const { values, positionals, tokens } = parseArgs({
      args: args.slice(1),
      strict: true,
      tokens: true,
      options: { directory: { type: "string" } },
    });
    if (!values.directory || positionals.length !== 0 || tokens.length !== 1)
      throw new Error("One explicit Organization directory required");
    const result = await readOrganizationApplications(values.directory);
    console.log(JSON.stringify(result));
    return result.kind === "applications-observed" ? 0 : 2;
  }
  if (args.length === 1 && args[0] === "app-request") {
    const request = await readApplicationRequest(Bun.stdin.stream());
    const response =
      request &&
      typeof request === "object" &&
      Object.hasOwn(request, "organizationDirectory")
        ? await operateServiceApplication(request)
        : await requestApplication(request);
    console.log(JSON.stringify(response.result));
    return response.httpOk &&
      [
        "started",
        "prepared",
        "already-managed",
        "status",
        "local-entrypoint",
        "group-stopped",
        "not-managed",
      ].includes(String(response.result.kind))
      ? 0
      : 2;
  }
  if (args.length === 1 && (args[0] === "--help" || args[0] === "help")) {
    console.log(`Lazurio — Folder profiles

folder-preview --folder <absolute Folder directory>
  --access local --locale <cs|en> --detail <concise|technical>

Supply all three options or a complete --profile <JSON>.
Optional --previous-digest <sha256> is inventory input, not proof of ownership.
The directory must already exist and be caller-owned, non-shared and stable.
No files are written by folder-preview. No command installs or migrates Lazurio.
profile-preview takes the same options with --access matching the preset (local or
remote) and --expected-revision <positive integer>. It reads existing .lazurio state and
creates/removes only its operation lock. It does not apply the proposed change.
Both profile commands accept optional --preset <name> to change the workspace preset
within what the recorded Environment handover allows; omitted keeps the current preset.
Both also accept --voice-file <UTF-8 text file> or --voice-default for the selected
locale. Other language overrides are preserved. A custom text is limited to 8192 bytes.
profile-update takes the same inputs as profile-preview and APPLIES the change:
it replaces owned instructions/preferences/manifest and archives the transaction.
In an installed Environment the Folder is the user's ~/Lazurio; the change is applied
only after the preview and only at the expected revision.
It refuses missing/unrecognized state, edits and pending recovery; it does not initialize a Folder.
A top-level entry the Folder does not own (anything but organizations/, personalspace/,
the two legacy launchpad files and the owned AGENTS.md, manual/, .agents/, .claude/ and
.lazurio/) is never read, written or moved, and it stops no change, on a workstation and
in a Remote Environment's Folder alike. In a Remote Environment lazurio update, update
status and doctor name it, because work products belong in ~/Documents/<task>/.
In a Remote Environment, machine folder-refresh re-renders the same owned files from the
current handover through this same transaction, keeping the recorded profile.
tools enable|disable <tool> --folder <Folder> --expected-revision <n> records which
catalog tools agents are told to use and re-renders the same owned files through this
same transaction, keeping the recorded preset and profile; a profile change or a
refresh keeps the recorded tools. tools note <tool> records the user's note for
agents on a required or enabled tool the same way. It grants no access and installs
nothing.
--previous-digest is not accepted by either profile command.
profile-resume --folder <Folder> --target-revision <integer >= 2>
resumes and finalizes an existing prepared update, or verifies its completed archive.
Target revision is the NEW revision, not the old expected revision of profile-update.
It accepts no profile choices and never reclaims a stale lock or damaged journal.
Exit status: 0 completed/unchanged/preview available, 2 blocked plan, 1 operation failure.
A profile command on a Folder whose lock another Lazurio operation holds answers
{"kind":"blocked","reason":"folder-busy","retryable":true} with exit 2, nothing changed;
lazurio update runs profile-update with the recorded choices as its Folder refresh
and retries that.
folder-init uses the same profile choices with an ABSENT canonical --folder path.
It creates a new Folder at revision 1; no revision/digest options are accepted.
A failed initialization is retained for folder-resume, never automatically retried.
folder-resume --folder <Folder> explicitly completes a recognized initialization.
It accepts no other options, never overwrites edits and cannot reclaim stale locks.
Missing/damaged journals and partial file writes require separate repair.
It does not install software or migrate existing data.
launchpad --folder <initialized Folder> starts the Launchpad (profile panel, update pill).
Optional --organization-directory <canonical Organization directory> enables
read-only application discovery in the panel; it does not configure launch authority.
Additionally --bun-executable <absolute trusted Bun> enables local module operations
for that explicitly selected Organization. Module check/prepare scripts execute as
your local account, not in a sandbox. No provider rights or hosted service are granted.
Only declared self-owned Bun packages are currently supported. No Bun is downloaded.
Optional --application-runner <auto|session|systemd-user> (default auto) selects who
owns started applications. auto: Linux with a reachable user service manager
(XDG_RUNTIME_DIR set and \`systemctl --user is-system-running\` answering) uses
systemd-user; everything else uses session. systemd-user applications are transient
user services: they keep running when this Launchpad exits or restarts and are
rediscovered from the service manager; they do not survive a reboot, and without
user lingering they end with the account's last login session. session applications
are children of this Launchpad and stop with it. An explicit systemd-user request
fails instead of falling back. Status reports the owning runner.
Open its private session URL from this terminal; do not share the URL/token.
The panel uses the same preview/update core, not a separate writer or full app launcher.
app-request reads one JSON object from stdin: sessionUrl, operation and selection.
Operations: prepare/start/status/open/stop; selection: company/module/package.
It contacts an already running, explicitly configured Launchpad session;
it does not discover or start a server or configure app bindings. Explicit prepare
requires a configured module preparation adapter and may change its dependencies.
The session URL is private. Supply it through protected stdin, not shell history.
Without a Launchpad: {organizationDirectory, operation, selection} with operation
status or stop addresses an application owned by the systemd user manager directly,
through the same core, runner and coordination lock. Where applications are
session-scoped it answers launchpad-required; it never starts or prepares anything.
open returns the local URL in the Environment that runs it; it does not launch a browser or tunnel.`);
    console.log(`organization-inspect --directory <canonical Organization directory>
Read declared workspace applications without executing scripts or querying GitHub.
Requires canonical Organization and module inventory documents; no GEN3 fallback.
Output is local declaration evidence, not access, readiness or permission to launch.
Per-module conflicts remain explicit even when other modules are observed.`);
    console.log(catalogHelp);
    console.log(roleHelp);
    console.log(skillsHelp);
    console.log(routeHelp);
    console.log(checkHelp);
    console.log(createHelp);
    console.log(contentHelp);
    console.log(moduleHelp);
    console.log(moduleReadinessHelp);
    console.log(updateHelp);
    console.log(recoverHelp);
    console.log(doctorHelp);
    console.log(chatHelp);
    console.log(buddyHelp);
    console.log(themeHelp);
    console.log(browserHelp);
    console.log(browserBuildHelp);
    console.log(appsHelp);
    console.log(appHelp);
    console.log(filesHelp);
    console.log(workshopHelp);
    console.log(serviceHelp);
    console.log(folderInstructionsHelp);
    console.log(integrationsHelp);
    console.log(vaultHelp);
    console.log(executorHelp);
    console.log(intakeHelp);
    console.log(brainHelp);
    console.log(computerHelp);
    console.log(deviceHelp);
    console.log(githubHelp);
    console.log(machineHelp);
    return 0;
  }
  const { values, positionals, tokens } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    tokens: true,
    options: {
      folder: { type: "string" },
      base: { type: "string" },
      "organization-directory": { type: "string" },
      "bun-executable": { type: "string" },
      "application-runner": { type: "string" },
      profile: { type: "string" },
      "voice-file": { type: "string" },
      "voice-default": { type: "boolean" },
      "previous-digest": { type: "string" },
      "expected-revision": { type: "string" },
      "target-revision": { type: "string" },
      preset: { type: "string" },
      access: { type: "string" },
      purpose: { type: "string" },
      locale: { type: "string" },
      detail: { type: "string" },
      // Without effect. An updater of a release before base-instructions-226
      // runs this version's `profile-update` with it (refresh-needed.ts), so
      // refusing it would fail the Folder refresh of that update. It goes
      // once no installation updates from such a release.
      coordination: { type: "string" },
    },
  });
  if (
    (values["voice-file"] !== undefined ||
      values["voice-default"] !== undefined) &&
    !["profile-preview", "profile-update"].includes(positionals[0] ?? "")
  )
    throw new Error("Voice options belong only to profile commands");
  if (
    values["voice-file"] !== undefined &&
    values["voice-default"] !== undefined
  )
    throw new Error("Choose a voice file or restore default");
  const supplied = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    if (supplied.has(token.name)) throw new Error("Duplicate command option");
    supplied.add(token.name);
  }
  if (
    positionals.length !== 1 ||
    ![
      "folder-preview",
      "folder-init",
      "folder-resume",
      "launchpad",
      "profile-preview",
      "profile-update",
      "profile-resume",
    ].includes(positionals[0] ?? "")
  )
    throw new Error("Expected Folder command");
  if (positionals[0] === "launchpad") {
    if (
      !values.folder ||
      Object.keys(values).some(
        (name) =>
          ![
            "folder",
            "base",
            "organization-directory",
            "bun-executable",
            "application-runner",
          ].includes(name),
      ) ||
      (values["application-runner"] !== undefined &&
        values["bun-executable"] === undefined)
    )
      throw new Error("Explicit Launchpad fixture required");
    let applicationAdapters:
      | ReturnType<typeof localApplicationAdapters>
      | undefined;
    let applicationRunner: string | undefined;
    // ONE canonical spelling of the Organization directory for discovery, admission
    // and every unit name and lock file derived from it.
    const organizationDirectory =
      values["organization-directory"] === undefined
        ? undefined
        : await canonicalCheckoutDirectory(values["organization-directory"]);
    if (values["bun-executable"] !== undefined) {
      if (!organizationDirectory || !process.env.HOME)
        throw new Error("Local Organization and account home required");
      const environment: Record<string, string> = {
        HOME: process.env.HOME,
        PATH: process.env.PATH ?? "/usr/bin:/bin",
      };
      if (process.env.TMPDIR) environment.TMPDIR = process.env.TMPDIR;
      // Explicit and narrow: no detection beyond the user manager answering.
      const runtimeDirectory = process.env.XDG_RUNTIME_DIR;
      const kind = await selectApplicationRunnerKind({
        platform: process.platform,
        environment: { XDG_RUNTIME_DIR: runtimeDirectory },
        ...(values["application-runner"] === undefined
          ? {}
          : { requested: values["application-runner"] }),
        userManagerState: () =>
          userManagerState(createServiceManagerProcess(runtimeDirectory ?? "")),
      });
      const runner: ApplicationRunner =
        kind === "systemd-user"
          ? createSystemdUserRunner({
              organizationDirectory,
              runtimeDirectory: runtimeDirectory as string,
              run: createServiceManagerProcess(runtimeDirectory as string),
            })
          : createSessionRunner(process.execPath);
      applicationAdapters = localApplicationAdapters({
        organizationDirectory,
        organizationRoot: organizationDirectory,
        bunExecutable: values["bun-executable"],
        platformExecutable: process.execPath,
        environment,
        runner,
        ...(kind === "systemd-user"
          ? {
              coordination: createApplicationCoordination({
                lockFile: applicationCoordinationLockFile(
                  runtimeDirectory as string,
                  organizationDirectory,
                ),
              }),
            }
          : {}),
      });
      applicationRunner = kind;
    }
    const folder = values.folder;
    // `--base` is what the installed service unit passes: this instance is
    // the Launchpad of that installation.
    const installed =
      values.base === undefined
        ? undefined
        : await installedLaunchpad(values.base, folder);
    // Before the Launchpad answers its health, while the updater that
    // restarted it waits for that answer and holds the update lock.
    const updater =
      installed === undefined ? null : await runningUpdater(installed);
    // The Recovery page and the Recovery view of Settings: `lazurio recover
    // --json` for this Launchpad's Folder and base (docs/recovery.md).
    const recovery = recoverySource(processContext(), {
      base: installed?.base,
      folder,
    });
    // A start refused on a condition this executable can name does not exit:
    // it serves Recovery mode on the same port (docs/update.md "Recovery
    // mode"), so a supervised unit never loops and the operator sees why.
    const started = await startOrRecover(
      () =>
        startLaunchpad(
          folder,
          applicationAdapters,
          organizationDirectory === undefined
            ? undefined
            : { organizationDirectory },
          installed,
          undefined,
          undefined,
          undefined,
          recovery,
        ),
      (refusal) =>
        startRecoveryMode({ refusal, base: installed?.base, recovery }),
    );
    const { close, url, hosted } = started.value;
    console.log(
      JSON.stringify(
        started.mode === "recovery"
          ? {
              url,
              scope: "recovery-mode",
              check: recoveryCheck,
              reason: started.value.reason,
            }
          : {
              url,
              scope: hosted
                ? "hosted-entry"
                : "local-development-profile-panel",
              ...(applicationRunner === undefined ? {} : { applicationRunner }),
            },
      ),
    );
    let closing = false;
    // The units of this release, which the older updater does not know (#1446).
    if (
      installed !== undefined &&
      updater !== null &&
      started.mode !== "recovery"
    )
      void convergeAfterUpdater({
        ...installed,
        updater,
        closing: () => closing,
      })
        .catch(() => null)
        .then((units) =>
          console.log(
            JSON.stringify({
              scope: "units-after-update",
              event: units === null ? "left" : "converged",
              ...units,
            }),
          ),
        );
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.once(signal, async () => {
        closing = true;
        try {
          const result = await close();
          process.exit(result.kind === "closed" ? 0 : 1);
        } catch {
          process.exit(1);
        }
      });
    return 0;
  }
  if (
    values["organization-directory"] !== undefined ||
    values["bun-executable"] !== undefined ||
    values["application-runner"] !== undefined ||
    values.base !== undefined
  )
    throw new Error("Discovery option belongs only to Launchpad");
  if (
    values.preset !== undefined &&
    !["profile-preview", "profile-update"].includes(positionals[0] ?? "")
  )
    throw new Error("Preset choice belongs only to profile commands");
  if (positionals[0] === "folder-resume") {
    if (!values.folder || Object.keys(values).some((name) => name !== "folder"))
      throw new Error("Explicit initialization recovery folder required");
    try {
      console.log(JSON.stringify(await resumeInitialization(values.folder)));
    } catch (error) {
      // A foreign top-level entry is a named refusal, not an operation failure.
      if (!(error instanceof FolderAdoptionError)) throw error;
      console.log(JSON.stringify(describeFolderAdoption(error)));
      return 2;
    }
    return 0;
  }
  if (positionals[0] === "profile-resume") {
    if (
      !values.folder ||
      Object.keys(values).some(
        (name) => !["folder", "target-revision"].includes(name),
      ) ||
      !/^[1-9][0-9]*$/.test(values["target-revision"] ?? "")
    )
      throw new Error("Explicit recovery folder and target revision required");
    try {
      console.log(
        JSON.stringify(
          await resumeProfileUpdate(
            values.folder,
            Number(values["target-revision"]),
          ),
        ),
      );
    } catch (error) {
      // A foreign top-level entry is a named refusal; the journal stays.
      if (!(error instanceof FolderAdoptionError)) throw error;
      console.log(JSON.stringify(describeFolderAdoption(error)));
      return 2;
    }
    return 0;
  }
  if (values["target-revision"] !== undefined)
    throw new Error("Recovery option on another command");
  const initializing = positionals[0] === "folder-init";
  if (initializing && values["previous-digest"] !== undefined)
    throw new Error("Digest is not an initialization input");
  const configured =
    positionals[0] === "profile-preview" || positionals[0] === "profile-update";
  if (
    configured
      ? values["previous-digest"] !== undefined
      : values["expected-revision"] !== undefined
  )
    throw new Error("Option does not belong to this command");
  if (
    configured &&
    (!/^[1-9][0-9]*$/.test(values["expected-revision"] ?? "") ||
      !Number.isSafeInteger(Number(values["expected-revision"])))
  )
    throw new Error("Explicit expected revision required");
  const folder = values.folder;
  if (!folder) throw new Error("Explicit --folder required");
  if (
    values.profile !== undefined &&
    ["access", "purpose", "locale", "detail"].some((key) => supplied.has(key))
  )
    throw new Error("Profile JSON and profile choices cannot be mixed");
  const profile = parseFolderProfile(
    values.profile !== undefined
      ? JSON.parse(values.profile)
      : {
          os: executionOs(process.platform),
          access: values.access,
          purpose: values.purpose ?? presetPurpose,
          locale: values.locale,
          detail: values.detail,
        },
  );
  if (initializing) {
    console.log(JSON.stringify(await initializeFolder(folder, profile)));
    return 0;
  }
  // This development boundary requires caller-controlled, stable fixtures. No
  // hostile concurrent parent mutations are supported; this is not a sandbox.
  await inspectOwnedDirectory(folder);
  if (configured) {
    const operation =
      positionals[0] === "profile-update"
        ? updateProfile
        : inspectProfileChange;
    let result: Awaited<ReturnType<typeof operation>>;
    try {
      result = await operation(folder, Number(values["expected-revision"]), {
        profile,
        ...(values.preset === undefined ? {} : { preset: values.preset }),
        ...(values["voice-file"] !== undefined ||
        values["voice-default"] === true
          ? {
              voice: {
                locale: profile.locale,
                text:
                  values["voice-default"] === true
                    ? null
                    : await Bun.file(values["voice-file"] as string).text(),
              },
            }
          : {}),
      });
    } catch (error) {
      // A Folder another Lazurio operation holds is a retryable refusal, as
      // `machine folder-refresh` answers it: `lazurio update` runs this
      // command as its refresh and retries it (F17's addendum of 2026-10-30).
      if (error instanceof FolderOperationBusyError) {
        console.log(JSON.stringify(folderBusyAnswer));
        return 2;
      }
      // A foreign top-level entry is a named refusal before any write.
      if (!(error instanceof FolderAdoptionError)) throw error;
      console.log(JSON.stringify(describeFolderAdoption(error)));
      return 2;
    }
    console.log(JSON.stringify(result));
    return result.kind === "blocked" ? 2 : 0;
  }
  // Stateless preview of a workstation Folder: the local preset, no Machine.
  // The optional previous digest is AGENTS.md's; the manual files of a
  // development fixture have no recorded ownership here.
  const result = await previewFolder(
    { preset: "local", machine: null, profile, tools: [] },
    values["previous-digest"] === undefined
      ? null
      : { "AGENTS.md": values["previous-digest"] },
    (path) => inspectOutput(folder, path),
  );
  console.log(JSON.stringify(result));
  return result.plan.kind === "blocked" ? 2 : 0;
}

if (import.meta.main) {
  try {
    if (process.argv.length === 3 && process.argv[2] === processGuardCommand)
      await runProcessGuard();
    else process.exitCode = await runCli(process.argv.slice(2));
  } catch {
    // Do not echo profile input, private paths or raw filesystem errors.
    if (process.argv[2] === "app-request") {
      console.error(
        "Application request could not be completed or its result confirmed. A submitted operation may still be running; this is not confirmation of cancellation. Check the existing Launchpad lifecycle owner before retrying a mutation. Verify the request and local session without sharing its private token.",
      );
    } else
      console.error(
        "Folder operation failed. State may require recovery; no automatic retry or cleanup was performed. Use an absolute, caller-owned and non-shared Folder path, a valid command and profile, and the required access. Symlink paths and hostile concurrent changes are unsupported.",
      );
    process.exitCode = 1;
  }
}
