import type { ShellEnvironmentKind } from "../shell/contract";
import { inKind, kindDetail } from "../shell/kind-name";
import {
  teamGithubLogoutText,
  teamGithubPhrase,
  teamGithubText,
  teamGithubWorksAs,
} from "../tools/team-github";

// A phrase that follows " · " on a status line starts a new part.
const capitalized = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const en = {
  voiceContextLarge:
    "The combined agent instructions are too long. Shorten this voice or your tool notes, then load current settings and try again.",
  voiceTitle: "Agent communication",
  voiceEditor: "Tone of Voice for agents",
  voiceLanguageLink: "Change language in General",
  voiceSave: "Save",
  voiceCancel: "Cancel changes",
  voiceRestore: "Restore default",
  voiceDefault: "Default tone",
  voiceCustom: "Custom tone",
  voiceDirty: "Unsaved changes",
  voiceSaved: "Saved. New conversations will use this voice.",
  voiceInvalid:
    "Enter a text up to 8 KB, or restore the default tone. Shorten long text before saving.",
  voiceFailed:
    "Could not save. Your draft is kept. Load current settings before trying again.",
  voiceStale:
    "Settings changed elsewhere. Your draft is kept. Load current settings, check your text and save again.",
  voiceRefresh: "Load current settings",
  // The person's own instructions for agents (root decision 0233), below
  // the voice. The sizes are UTF-8 bytes; the tokens in braces are filled
  // by own-instructions-view.ts.
  // The approval of messages to people (root decision 0233's addendum of
  // 2026-12-24), drawn by message-approval-panel.ts above the instructions.
  approvalTitle: "Messages to people",
  approvalLabel: "Approve before sending",
  approvalOn:
    "On: before an agent sends a message to someone for you, it shows you the wording and waits for your approval.",
  approvalOff:
    "Off: agents may send messages to people without asking. It allows no merge, form, payment or access, and an Organization's stricter rule wins.",
  approvalBuddy: "The same goes for Buddy.",
  approvalSaved: "Saved. It holds for new agent conversations.",
  approvalHeld:
    "Off, but it does not hold yet: the combined agent instructions are too long, so agents still wait for your approval. Shorten your own instructions, the voice or your tool notes.",
  approvalFailed:
    "The change was not saved. The switch shows what is saved; try it again.",
  approvalUnknown:
    "It could not be checked what is saved, so the switch may show an old state. Reload the page.",
  approvalContextLarge:
    "Not saved: the combined agent instructions would be too long. Shorten your own instructions, the voice or your tool notes and try again.",
  ownTitle: "Own instructions for agents",
  ownHint:
    "Tell agents how to work with you: how to answer, what to ask about, what to always do. This grants nothing; where they conflict, Lazurio's and the Organization's rules win.",
  // Where Buddy has his folder (#1710): the text above is the shared one,
  // and each role has a form of its own under it.
  ownTitleShared: "Buddy and Chats",
  ownHintShared: "Buddy and Chats both get them.",
  ownTitleBuddy: "Buddy only",
  ownHintBuddy:
    "Only Buddy, your partner, gets these, together with the shared instructions above.",
  ownTitleChat: "Chats only",
  ownHintChat:
    "Only Chats get these, together with the shared instructions above.",
  ownHintNoRoles:
    "No agent gets these now, because Buddy has no folder of his own here. You can remove them.",
  ownCount: "{bytes} of {maxBytes} bytes",
  ownCountWithRole:
    "{bytes} of {maxBytes} bytes, counted with the longer text for one role",
  ownCountWithShared:
    "{bytes} of {maxBytes} bytes, counted with the shared instructions",
  ownRemove: "Remove instructions",
  ownSaved:
    "Saved. The instructions are in the AGENTS.md of {this}; new agent conversations that read it get them.",
  ownSavedBuddy: "Saved. Buddy gets them in new conversations.",
  ownSavedChat: "Saved. New Chats get them.",
  ownRemoved:
    "The own instructions are removed. New conversations no longer get them.",
  ownTooLong:
    "The text is longer than {maxBytes} bytes. Shorten it; an accented letter takes two bytes.",
  ownTooLongTogether:
    "The shared instructions and those for one role may take {maxBytes} bytes together. Shorten one of the two texts; an accented letter takes two bytes.",
  ownNotPlain:
    "Own instructions are plain text. Remove the control characters (other than tab and line ends), for example ones copied from a terminal.",
  ownBlank:
    "The text is only white space. Write the instructions, or remove them.",
  personTextTooLarge:
    "The custom voice and the own instructions share one limit of {maxBytes} bytes: the voice takes {voiceBytes} bytes and the section of own instructions {instructionsBytes}. Shorten the instructions or the custom voice and save again.",
  ownContextLarge:
    "With this text the combined agent instructions would be too long. Shorten the instructions, the voice or your tool notes and save again.",
  ownUnavailable:
    "{This} has no own instructions. Your own computer, a Personal Environment and a Work Environment assigned to one person have them. Load current settings.",
  ownRoleUnavailable:
    "Instructions for one role can't be saved {in this}, because Buddy has no folder of his own here. Load current settings.",
  // The saved text changed elsewhere while a draft was open: the person
  // chooses which text holds before anything is saved.
  ownConflict:
    "The saved instructions changed elsewhere in the meantime, for example an agent added a line. Before you save, choose which text holds.",
  ownConflictSaved: "Saved text",
  ownConflictRemoved: "The saved instructions were removed.",
  ownConflictUseSaved: "Use the saved text",
  ownConflictKeepMine: "Keep my text",
  ownSuggest: "Send to Lazurio as a suggestion",
  ownSuggestHint:
    "The link opens GitHub and hands it the saved text in the address as soon as it opens. It becomes public once you submit the issue there yourself.",
  ownSuggestOrganization:
    "You are sending a text that belongs to the Organization; send only what may be public.",
  ownSuggestTruncated:
    "The text is longer than the link can carry; the issue holds only its beginning.",

  themeGroup: "Environment theme",
  themeNote: "The colours of Chat, Apps and Automate {in this}.",
  themeShared: "Everyone in this Team Environment sees the same theme.",
  themeFailed: "Could not change the theme. Try again.",
  themeStale:
    "The theme was changed elsewhere meanwhile. The selected one is the current theme.",

  appPrepare: "Prepare dependencies",
  appCleanPrepare: "Reinstall dependencies (remove node_modules)",
  appPrepared:
    "Module preparation completed. Start the app and verify its function separately.",
  appPreparationUnavailable:
    "Module preparation is not configured in this development session.",
  appPrerequisitesNotReady:
    "The module prerequisite check did not complete successfully, so the application was not started. Check the module's dependencies and setup requirements before explicitly preparing dependencies or retrying.",
  appPreparationPreflightFailed:
    "Preparation checks failed before any application was stopped. Check the module declarations, lockfile and required toolchain.",
  appPreparationCleanupRequired:
    "Previous process cleanup could not be confirmed. Further preparation and starts are blocked; resolve cleanup through the existing lifecycle owner before retrying.",
  appOtherAppManaged:
    "Another application of this Organization is running or awaits cleanup. Explicitly stop it before preparing dependencies; preparation will not stop it for you.",
  appDeclarationChanged:
    "The application declaration or its location changed. Refresh the selection and verify the intended module before retrying.",
  appCoordinationBusy:
    "Another Lazurio process is operating this Organization's applications right now. Nothing was changed; retry when it finishes.",
  appPreparationRecoveryRequired:
    "An earlier dependency preparation of this module did not finish or its cleanup is unconfirmed. Preparing and starting stay blocked until that is explicitly recovered; stopping and status are unaffected.",
  appApplicationRunning:
    "This application is running under the operating system's service manager and may be in use. Dependencies are not changed beneath a running application; explicitly stop it first.",
  appServiceUnrecognized:
    "A service with this application's name exists but was not created by Lazurio in its expected form. It was not started, stopped or changed; inspect it with the operating system's service manager.",
  appHealthyPersistent:
    "Declared health checks passed. This application keeps running when the Launchpad restarts; it does not survive a reboot. Verify the application's function after opening it.",
  appEnded:
    "The application is no longer running; its owner reports it ended. Inspect the result, then start it again or stop it to clear the record.",
  appStart: "Start",
  appStatus: "Status",
  appOpen: "Get application link",
  appStop: "Stop",
  appVisit: "Open application {in this}",
  appBusy: "Operation in progress…",
  appStarted:
    "Process started. Check readiness before opening the application.",
  appHealthy:
    "Declared health checks passed. Verify the application's function after opening it.",
  appStopped: "Owned application processes stopped.",
  appNotManaged: "No application process is managed for this selection.",
  appNotReady:
    "The application is not ready, or its process ownership could not be confirmed.",
  appDenied: "Access denied for this application operation.",
  appUnavailable:
    "Application bindings are not configured in this development session.",
  appFailure:
    "Operation did not complete. Inspect the result; no automatic repair was performed.",
  appResultUnknown:
    "The operation result could not be confirmed. It may still be running; a lost response does not cancel it. Check the existing lifecycle owner before retrying a change.",
  appLinkReady:
    "Local application link available. Opening it does not prove functional acceptance.",
  appRemoteLink:
    "This address belongs to the Environment that runs the application. Remote browser access needs a qualified route.",
  updateTitle: "Lazurio update",
  updateNotes: "Release notes",
  updateAvailable: "Lazurio {version} is available",
  updateRunning: "Running {running}",
  updateStale:
    "Last verified check {age} ago. A newer release may be withheld from {this}.",
  updateAction: "Update",
  updateLater: "Later",
  updateUpdating: "Updating to Lazurio {version}…",
  updateStarting: "Starting the update…",
  updateDownloading: "Downloading and verifying. You can keep working.",
  updateActivating: "Switching over and restarting Lazurio. Apps keep running.",
  updateInstalled: "Lazurio {version} is installed",
  updateRestart: "Restart Lazurio to finish the update.",
  updateDone: "Updated to Lazurio {version}",
  updateDoneDetail: "Lazurio now runs the new version.",
  updateFailedTitle: "Updating to Lazurio {version} failed",
  updateFailedPlain: "The update failed",
  updateFailedDetail: "Lazurio {running} keeps working.",
  updateReinstall:
    "Lazurio {running} keeps working. This release needs a newer installer: install Lazurio again.",
  updateCode: "Code: {code}",
  updateRetry: "Retry",
  updateClose: "Close",
  updateAttention: "Lazurio update needs attention",
  updateStateInvalid: "Nothing changes automatically. Check {path}.",
  updateCheckFailed: "Could not check for a new version",
  toolsTitle: "Tools",
  toolsSwitchLabel: "Used by agents",
  toolsSwitchNamed: "Used by agents: {name}",
  // One wording with the CLI and the server's rule (src/tools/team-github.ts).
  toolsTeamGithub: teamGithubText.en,
  toolsTeamGithubLogout: teamGithubLogoutText.en,
  toolsShared:
    "This is the whole Team's shared Environment. Sign in here with team accounts, such as a shared mailbox or calendar. Whatever you sign in here, anyone in the Team can use. Connect your personal accounts in your own Environment.",
  toolsRefresh: "Refresh status",
  toolsLoading: "Reading tools…",
  toolsLoadFailed:
    "The tools could not be read. Try Refresh status; if that does not help, ask an agent for help.",
  toolsTierRequired: "Required",
  toolsTierRecommended: "Recommended",
  toolsTierOptional: "Optional",
  toolsInstalled: "Installed, version {version}",
  toolsInstalledNoVersion: "Installed, version unknown",
  toolsNotInstalled: "Not installed",
  toolsVersionError: "The version check failed: {error}.",
  toolsNotPinned: "This is not the build Lazurio uses ({pinned}).",
  toolsFixWithAgent: "Fix with an agent",
  toolsFixWithAgentNamed: "Fix {name} with an agent",
  toolsFixPromptHint:
    "Copy this prompt and paste it into a new chat {in this}. The agent puts the tool where it belongs; nothing is reinstalled and your sign-in stays.",
  toolsFixPrompt:
    "Task: the tool `{command}` works {in this}, but it does not run from the standard place `~/.local/bin/{command}`; it now runs from `{path}`. Straighten it: put only a link or wrapper to the working program into `~/.local/bin`, so that `{command}` runs from there. Reinstall nothing, change no version and leave the sign-in and settings alone. If it cannot be done without a change outside the home directory, change nothing and tell me why. Proof: `command -v {command}` prints `~/.local/bin/{command}` (expanded to the home directory), `{command} --version` answers with the same version as before, and `lazurio tools status --json` shows `standardPath: true` for it.",
  toolsSetupLaunchpad: "Set up in Launchpad",
  toolsSetupAgent: "Set up with an agent",
  toolsEnabled: "Enabled",
  toolsDisabled: "Not enabled",
  toolsAlwaysOn: "Always on",
  // A tool the Organization decides on its Environment (root decision 0194,
  // decision F45).
  toolsOrganizationOff: "The Organization does not allow {name} here.",
  toolsOrganizationKept:
    "Your choice is kept: once the Organization allows it, agents use it again.",
  toolsOrganizationAllows: "The Organization allows it.",
  toolsOrganizationLocked: "Set by the Organization",
  toolsOrganizationLockedNamed: "Set by the Organization: {name}",
  toolsOrganizationDetails: "Organization settings",
  toolsOrganizationHow:
    "Only an Organization Admin can change it, in the Organization's settings.",
  toolsOrganizationFromDashboard:
    "{This} asks the Dashboard for them every two minutes.",
  toolsOrganizationFromRepository:
    "{This} reads them from the Organization's repository it holds.",
  toolsOrganizationVersion: "Version {version}, applied {time}.",
  toolsOrganizationNotApplied: "Nothing applied yet.",
  toolsOrganizationChecked: "Last checked {time}.",
  toolsOrganizationNotChecked: "Not checked yet.",
  toolsOrganizationUnreachable:
    "The Dashboard is not answering right now; the settings applied last stay.",
  toolsOrganizationIdentity:
    "{This} cannot identify itself to the Dashboard right now; the settings applied last stay.",
  toolsOrganizationInvalid:
    "The Organization's settings are invalid right now and an Organization Admin needs to fix them; the settings applied last stay.",
  toolsOrganizationRepository:
    "The Organization's repository here could not be read; the settings applied last stay.",
  toolsOrganizationState:
    "The record of the settings applied last could not be read; they are checked again.",
  toolsOrganizationUnapplied:
    "Some of the Organization's settings could not be applied here; an agent can find out why.",
  toolsEnable: "Enable",
  toolsDisable: "Disable",
  toolsEnableNamed: "Enable {name}",
  toolsDisableNamed: "Disable {name}",
  toolsUsage: "What agents are told",
  toolsSource: "Official source",
  toolsBusy: "Working…",
  // What a row says after a change (Matěj 2026-10-09): plain words for
  // people who do not know the machinery underneath. The Folder, its
  // revision, a path or a command is said only under the tool's Details
  // (the `…Detail` texts, under "What happened").
  toolsEnabledDone: "Agents now use {name}.",
  toolsSwitchedOn: "Switched on.",
  toolsEnabledNotInstalled:
    "Once {name} is installed, agents will start using it.",
  toolsDisabledDone: "Agents no longer use {name}.",
  toolsNoteSaved: "Your note on {name} is saved.",
  toolsNoteCleared: "Your note on {name} is removed.",
  toolsUndone: "The change of {name} is undone.",
  toolsUndo: "Undo",
  toolsUndoNamed: "Undo the change of {name}",
  toolsUnchanged: "Nothing changed; it was already set this way.",
  toolsBlockedStale:
    "Nothing was saved; something changed here in the meantime. Reload and try again.",
  toolsBlockedDrift:
    "Nothing was saved: someone edited the agents' instructions here by hand. An agent can put them right.",
  toolsBlockedDriftDetail:
    "The file {path} was edited by hand, so Lazurio does not overwrite it. Keep your edit elsewhere, restore the file, then reload.",
  toolsBlockedIncomplete:
    "Nothing was saved: an earlier change did not finish. An agent can complete it.",
  toolsBlockedIncompleteDetail:
    "An earlier change of this Folder did not finish. Complete it with lazurio profile-resume in the CLI, then reload.",
  toolsBlockedOther:
    "Nothing was saved: this change cannot be made here right now. An agent can find out why.",
  toolsBlockedOtherDetail:
    "Lazurio refused the change with the reason {reason}.",
  toolsFailed:
    "Whether the change was saved could not be confirmed. Reload to see.",
  toolsFailedDetail:
    "The answer to the change was missing or could not be read. If the state still looks wrong after a reload, recovery through the CLI may be needed (lazurio recover).",
  toolsWhatHappened: "What happened",
  toolsReload: "Reload",
  toolsAgentAction: "Connect with an agent",
  toolsAgentActionNamed: "Connect {name} with an agent",
  toolsInstallAction: "Add and connect",
  toolsInstallOnlyAction: "Install",
  toolsSignInAction: "Connect",
  toolsSignedInAs: "Connected as {account}",
  toolsSignedInAsOrganization: "Connected as {account} ({organization})",
  toolsSignedIn: "Connected",
  toolsSignedOut: "Not connected",
  toolsSignInLapsed: "The sign-in is no longer valid. Please sign in again.",
  toolsSignInUnknown: "Connection unknown",
  toolsSignInUnchecked: "Connection not checked",
  toolsUsageCatalog: "What Lazurio tells agents about this tool:",
  toolsNoteLabel: "Your note for agents",
  toolsNoteHint: "Write the intent with which you use this tool here.",
  toolsNoteCount: "{count} / {max} characters",
  toolsNoteTooLong: "The note is longer than {max} characters.",
  toolsNoteTooManyLines: "The note has more than {max} lines.",
  toolsNoteControl:
    "The note contains characters that are not allowed (control or text-direction characters).",
  toolsNoteSave: "Save note",
  toolsNoteSaveNamed: "Save the note on {name}",
  toolsNoteClear: "Clear note",
  toolsNoteClearNamed: "Clear the note on {name}",
  toolsNoteAfterEnable:
    "After you enable this tool you can add a note for agents here.",
  toolsInstallActionNamed: "Add and connect {name}",
  toolsInstallOnlyNamed: "Install {name}",
  toolsSignInActionNamed: "Connect {name}",
  toolsSignOutAction: "Disconnect",
  toolsSignOutNamed: "Disconnect {name}",
  toolsSignedOutLocal:
    "Disconnected {in this}. Your account with the provider keeps the access allowed until you remove it there.",
  toolsSignedOutRemote:
    "Disconnected; the linked device was removed from your account.",
  toolsSignOutFailed:
    "Disconnecting did not finish. Refresh the status to see where it stands.",
  toolsSignOutFailedDetail: "Reason: {reason}.",
  toolsLoginTitleInstall: "Connect {name}",
  toolsLoginTitle: "Connect {name}",
  toolsLoginContinue: "Continue",
  toolsStepInstalling: "Installing",
  toolsStepWaiting: "Waiting for you",
  toolsStepSignedIn: "Connected",
  toolsStepDone: "{step}: done",
  toolsStepCurrent: "{step}: in progress",
  toolsStepTodo: "{step}: next",
  toolsStepFailed: "{step}: did not finish",
  toolsInstalling:
    "Installing {name} from its official source. This can take a minute.",
  toolsInstalledNow: "{name} {version} is installed.",
  toolsAlreadyInstalled: "{name} already works {in this}; nothing was changed.",
  toolsInstallFailed:
    "The installation did not finish. Nothing that already worked was changed.",
  toolsInstallFailedDetail: "Step {stage}: {reason}.",
  toolsInstallUnsupported:
    "The installer built into Lazurio does not cover {this}.",
  toolsInstallUnsupportedDetail: "System {platform}, architecture {arch}.",
  toolsInstallNotOnPath:
    "~/.local/bin is not on the PATH of this Launchpad, so agents may not find the tool until it is added to the shell profile.",
  toolsInstallBusy:
    "This tool is being installed already. Wait for it to finish, then refresh the status.",
  toolsUpdateAction: "Update",
  toolsUpdateActionNamed: "Update {name}",
  toolsUpdating:
    "Updating {name} to the build Lazurio uses. This can take a minute.",
  toolsUpdatedNow: "{name} {version} is installed; the sign-in stays.",
  toolsUpdateFailed:
    "The update did not finish. Refresh the status to see which version runs now.",
  toolsUpdateFailedDetail: "Why: {reason}",
  toolsFinishWithAgent: "Finish with an agent",
  toolsAgentFallback:
    "An agent can finish the setup by the written target state of this tool.",
  toolsLoginStarting: "Starting the connection…",
  toolsLoginStartingDetail: "It usually takes a few seconds.",
  toolsLoginGhText: "Copy the code and confirm it on GitHub.",
  toolsLoginGhTextPersona:
    "Copy the code and confirm it on GitHub with the account of the Organization's Henry, not your own.",
  toolsLoginGhLink: "Open GitHub",
  toolsLoginCodeLabel: "One-time code",
  toolsLoginComposioText: "Sign in to Composio in your browser.",
  toolsLoginComposioTextTeam:
    "Sign in to Composio in your browser with the Team's Composio account, not a personal one.",
  toolsLoginComposioLink: "Open Composio",
  toolsLoginQrText:
    "On your phone open WhatsApp, then Settings, Linked devices, Link a device, and point the camera at this code. It changes every few seconds; the newest one is always shown here.",
  toolsLoginQrAlt:
    "QR code that links WhatsApp to {this}. Scan it in WhatsApp on your phone under Settings, Linked devices, Link a device. If you cannot scan it, pair with a phone number below.",
  toolsLoginPhoneTitle: "Pair with a phone number instead",
  toolsLoginPhoneLabel: "Your WhatsApp phone number with the country code",
  toolsLoginPhoneAction: "Get a pairing code",
  toolsLoginPhoneInvalid:
    "Enter the number with its country code, for example +420 123 456 789.",
  toolsLoginPairText:
    "On your phone open WhatsApp, then Settings, Linked devices, Link a device, then Link with phone number instead, and enter this code:",
  toolsLoginPairLabel: "Pairing code for {phone}",
  toolsLoginQrAgain: "Show the QR code instead",
  toolsLoginWaiting: "Waiting for your confirmation…",
  toolsSignInWaiting: "Waiting for the sign-in…",
  toolsLoginSignedIn: "{name} is connected.",
  toolsLoginSignedInAs: "Connected as {account}.",
  toolsLoginAlreadySignedIn: "{name} was already connected; nothing changed.",
  toolsLoginAlreadySignedInAs:
    "{name} was already connected as {account}; nothing changed.",
  toolsLoginWacliSync:
    "WhatsApp now copies your recent messages to {this} in the background. You can close this window.",
  toolsLoginFailureNotInstalled:
    "The tool is not installed {in this}. Close this window and choose Install and sign in on its card.",
  toolsLoginFailureUrl:
    "The tool offered an address that is not its official sign-in page, so it was not shown.",
  toolsLoginFailureOutput: "The tool answered in a form Lazurio does not know.",
  toolsLoginFailureExit:
    "The tool ended without completing the sign-in. Try again; if it ends again, finish it with an agent.",
  toolsLoginFailureNotConfirmed:
    "The tool did not complete the sign-in: its status does not say signed in, so it was stopped. Try again; if it happens again, finish it with an agent.",
  toolsLoginFailureUnread:
    "A sign-in is stored {in this}, but whether it still works could not be checked, so nothing was changed. Check that {this} reaches the internet and try again.",
  toolsLoginFailureRevoked:
    "WhatsApp refused or ended the link right after pairing. On your phone, open WhatsApp, Settings, Linked devices; remove this device if it is listed there, then try again. If it happens again, finish it with an agent.",
  toolsLoginFailureSpawn:
    "The tool could not be started. Try again; if it does not start, finish it with an agent.",
  toolsLoginFailureNoChallenge:
    "The tool showed no link, code or QR code within a minute, so its sign-in was stopped. Check that {this} reaches the internet and try again; if it happens again, finish it with an agent.",
  toolsLoginFailureBrowser:
    "The Environment browser did not open the sign-in page, so the sign-in was stopped. Try again in a moment.",
  toolsLoginFailureProviderUnknown:
    "Codex did not answer whether your Organization provides the AI here, so nothing was started. Try again in a moment.",
  toolsLoginNoAnswer:
    "The Launchpad did not answer in time. Try again; if it does not answer again, reload the page.",
  toolsLoginExpired:
    "The sign-in expired before it was finished. Start it again when you are ready.",
  toolsLoginEnded:
    "The sign-in is no longer running. Start it again if you still need it.",
  toolsLoginUnreadable:
    "The answer of the Launchpad could not be read. Close this window and try again.",
  toolsLoginTryAgain: "Try again",
  toolsSshLinked: "SSH key linked",
  toolsSshNotLinked: "SSH key not linked",
  toolsSshUnknown: "SSH key not verified",
  toolsSshRefused: "SSH key linked, GitHub refuses it now",
  toolsGithubLimited:
    "GitHub refuses requests for now: the hourly limit is used up",
  toolsGithubLimitedUntil:
    "GitHub refuses requests until {time}: the hourly limit is used up",
  toolsGithubLimitedSecondary:
    "GitHub refuses requests for a while: too many came at once",
  toolsGithubLimitedOther:
    "GitHub refuses requests for now because of its rate limit",
  toolsSshTeam: capitalized(teamGithubPhrase.en),
  toolsWorksAs: capitalized(teamGithubWorksAs.en),
  toolsLinkSshAction: "Link SSH key",
  toolsLinkSshNamed: "Link the SSH key of {this} to the {name} account",
  toolsAllowWorkflowAction: "Allow CI changes",
  toolsAllowWorkflowNamed:
    "Allow the {name} sign-in to push changes of .github/workflows",
  toolsStepLinking: "Linking the SSH key",
  toolsStepLinked: "SSH key linked",
  toolsLoginLinking: "Finishing the connection…",
  toolsLoginFinishingDetail:
    "You can close this window; Lazurio finishes the connection on its own.",
  toolsLoginCancel: "Cancel",
  toolsLoginRefreshText:
    "Your gh sign-in may not manage the SSH keys of your account yet. To allow it, open the GitHub device page on any device (this computer, another one or your phone) and enter this code:",
  toolsSshLinkedDone: "Connected as {account}.",
  toolsGitIdentitySet:
    "Your commits {in this} carry the name {name} <{email}>.",
  toolsGitIdentityCompleted:
    "Git {in this} now has your name and email for commits; what was missing came from your GitHub account.",
  toolsGitIdentityNotSet:
    "Git {in this} does not know your name and email for commits yet, so publishing changes from here fails. Ask an agent to set your Git identity.",
  toolsSshKeyCreated:
    "A new key without a passphrase was created, so agents can use it: {path} ({fingerprint}).",
  toolsSshKeyReused:
    "The existing key {path} ({fingerprint}) is used unchanged.",
  toolsSshNotLinkedDone:
    "You are signed in to gh as {account}, but the SSH key of {this} is not linked, so git over SSH does not work yet.",
  toolsSshFailureNotSignedIn: "{In this} gh is not signed in.",
  toolsSshFailureScopeMissing:
    "The gh sign-in may not manage the SSH keys of your account.",
  toolsSshFailureKeygenMissing: "ssh-keygen is not installed {in this}.",
  toolsSshFailureKeygenFailed: "A new key could not be created in ~/.ssh.",
  toolsSshFailureKeyPassphrase:
    "The existing key {path} is protected by a passphrase, which agents cannot enter. It was left as it is.",
  toolsSshFailureKeyIncomplete:
    "The existing key {path} has no matching .pub file. It was left as it is.",
  toolsSshFailureKeyUnreadable:
    "The existing key {path} could not be read. It was left as it is.",
  toolsSshFailureKeyInUse:
    "GitHub refuses the key {path} because it is already in use there: on another GitHub account or as a deploy key of a repository. No second key was created.",
  toolsSshFailureRegisterFailed:
    "The key could not be registered on your GitHub account.",
  toolsSshFailureHostKeysUnavailable:
    "GitHub's published host keys could not be read.",
  toolsSshFailureHostKeyMismatch:
    "~/.ssh/known_hosts holds a github.com host key that differs from the keys GitHub publishes. Nothing was changed.",
  toolsSshFailureKnownHostsFailed:
    "~/.ssh/known_hosts could not be read or written.",
  toolsSshFailureSshMissing: "ssh is not installed {in this}.",
  toolsSshFailureProofFailed:
    "The test connection to GitHub over SSH did not answer with GitHub's greeting.",
  toolsSshFailureProofOtherAccount:
    "Over SSH GitHub greeted another account ({account}): another key of {this} is offered first.",
  toolsSshFailureUnverified:
    "It could not be verified that git over SSH works.",
  toolsLoginFailureNotSignedIn:
    "{In this} gh is not signed in. Sign in first; the SSH key is linked as part of it.",
  toolsLoginFailureEnvironment:
    "The kind of this Environment could not be read, so the sign-in stopped before changing anything further.",
  toolsSshRemoved:
    "The SSH key of {this} was removed from your GitHub account; the key files stay {in this}.",
  toolsSshRemovalNotRegistered:
    "The SSH key of {this} was not registered on your GitHub account.",
  toolsSshRemovalNoKey:
    "{This} has no SSH key; nothing was removed from GitHub.",
  toolsSshRemovalKept:
    "The SSH key of {this} stays registered on your GitHub account because Lazurio did not register it. Remove it under GitHub Settings, SSH and GPG keys (github.com/settings/keys), if {this} must lose access.",
  toolsSshKeyFingerprint: "Key fingerprint: {fingerprint}.",
  toolsSshRemovalFailed:
    "The SSH key of {this} may still be registered on your GitHub account: gh could not remove it. Remove it under GitHub Settings, SSH and GPG keys (github.com/settings/keys), if {this} must lose access.",
  toolsComposioOrgLabel: "Organization in Composio",
  toolsComposioOrgFailed: "The organization could not be changed.",
  toolsComposioOrgLoading: "Reading your Composio organizations…",
  toolsComposioOrgUnavailable:
    "Your Composio organizations could not be read just now.",
  toolsComposioOrgElsewhere:
    "Composio could not be switched to your organization “{name}”.",
  toolsComposioOrgUnverified:
    "The name of {this}'s Organization cannot be read, so nothing connects through Composio now; ask the agent in Chat to check it.",
  toolsComposioHeld:
    "Composio connects here in the Composio organization that belongs to your Organization, and the Organization is not in {this} yet. Download it in Getting started first; if that does not work, ask an Organization Admin to add you to the Organization's Team on GitHub. Then Composio can be connected.",
  toolsComposioCreateTitle: "One more step in Composio",
  toolsComposioCreateText: "Create an organization with this name in Composio.",
  toolsComposioCreateName: "Organization name",
  toolsComposioCreateWait: "Once it exists, Lazurio continues on its own.",
  toolsComposioRenameText:
    "Composio has more than one organization named “{name}”; rename the extra one.",
  toolsComposioRenameWait: "Once it is renamed, Lazurio continues on its own.",
  toolsComposioScene:
    "In Composio: 1. {forYou}, 2. your account at the bottom left, 3. {organization}, 4. {createOrg}, 5. the name {name} and {create}.",
  toolsComposioSceneYou: "You",
  toolsComposioConnected: "Composio is connected",
  toolsComposioChooseApps: "Choose apps",
  toolsPromptTitle: "Connect {name} with an agent",
  toolsPromptHint:
    "Copy this prompt and paste it into a new thread in Chat. The agent installs the tool and guides you through the sign-in in your browser. You never copy an API key.",
  toolsPromptLabel: "Prepared prompt",
  toolsCopy: "Copy prompt",
  toolsCopied: "Copied.",
  toolsCopyFailed:
    "Copying is not available here. The text is selected; copy it with the keyboard.",
  toolsClose: "Close",
  toolsMcpTitle: "A custom MCP server",
  toolsMcpAction: "Add one with an agent",
  toolsMcpPromptHint:
    "Copy this prompt and paste it into a new thread in Chat. The agent asks which server you want and adds it; a key you enter yourself in Integrations.",
  // The Apps home and its left column (decision F36).
  appsTitle: "Apps",
  appsAll: "All modules",
  appsPersonal: "Personal",
  appsOrganizationDashboard: "Organization Dashboard",
  appsModulesOne: "{count} module",
  appsModulesFew: "{count} modules",
  appsModulesMany: "{count} modules",
  // An Organization Admin's Workspace before its first module (#376).
  appsModulesNone: "no modules yet",
  appsRepositoriesOne: "{count} repository",
  appsRepositoriesFew: "{count} repositories",
  appsRepositoriesMany: "{count} repositories",
  appsOpenApp: "Open app",
  appsOpenAppNamed: "Open the app of {name} in a new tab",
  appsOpenAppNamedSame: "Open the app of {name}",
  appsOpenApplicationNamed: "Open the Application {name} in a new tab",
  appsDevelopment: "The version from {this}",
  appsDevelopmentHint: "The module's app as it runs in {this}",
  appsNoApp: "No app",
  appsAbout: "About the module",
  appsLog: "App log",
  appsLogHint: "Read the log's last lines on the command line of {this}:",
  appsStarting: "Starting {name}…",
  appsStartFailed: "{name} could not be opened. Its overview says why.",
  // The org-agnostic description of a module by its stone's semantic key,
  // when its app declares none (decision F36; the root Launchpad's
  // `description.<key>`).
  appsDescriptionControl: "Processes, automations, and work coordination.",
  appsDescriptionAutomation: "Automations and recurring tasks.",
  appsDescriptionKnowledge: "Shared knowledge and rules of the Organization.",
  appsDescriptionWiki: "Team pages, how-tos, and know-how.",
  appsDescriptionGuide: "Step-by-step guides and onboarding.",
  appsDescriptionBook: "Documentation, manuals, and reference material.",
  appsDescriptionPrototype: "Prototypes and screen drafts.",
  appsDescriptionLegal: "Contracts, legal documents, and compliance.",
  appsDescriptionFinance: "Finances, cash flow, and accounting records.",
  appsDescriptionExport: "Data exports and downloads.",
  appsDescriptionPen: "Create, manage, and publish content.",
  appsDescriptionPalette: "Visual system, brand, and shared components.",
  appsDescriptionDeal: "Deals, proposals, and customer work.",
  appsDescriptionWarehouse: "Inventory, stock levels, and material movements.",
  appsDescriptionProduct: "Product catalog, parameters, and source materials.",
  appsDescriptionDatasheet: "Structured data and technical source materials.",
  appsDescriptionPricebook: "Price lists, rates, and sales materials.",
  appsDescriptionInvoice: "Invoices, customers, and payment records.",
  appsDescriptionCalendar: "Events, dates and schedules.",
  appsDescriptionTime: "Time worked and attendance.",
  appsDescriptionProject: "Projects and their documents.",
  appsDescriptionCash: "Cash on hand and its movements.",
  appsDescriptionInstallation: "Customer delivery and related project work.",
  appsDescriptionDashboard: "Company overview, results, and key metrics.",
  appsDescriptionProfitability:
    "Margins, costs, and the financial health of projects.",
  appsDescriptionMarketing: "Marketing activities, campaigns, and materials.",
  appsDescriptionWebsite: "Web content, pages, and public presentation.",
  appsDescriptionExamples: "Examples, patterns, and reference solutions.",
  appsDescriptionPresentation: "Presentations and their slides.",
  appsDescriptionDatabase: "Data, records, and their safe management.",
  appsDescriptionApp: "Working files and materials for this module.",
  appsDescriptionSystem: "Operations tools and technical infrastructure.",
  appsDescriptionDefault:
    "An application for day-to-day work in the {module} module.",
  // The personal space's links after its modules (root decision 0185's
  // addendum of 2026-10-13); the names are the switch's and the column's.
  appsStartsTitle: "What else you can do here",
  appsStartsChat: "Give the agent its first task",
  appsStartsAutomate: "Set up what should happen on its own",
  appsStartsIntegrations: "Connect your mail and calendar",
  appsStartsFiles: "Upload documents for the agents",
  // The Apps home and column of the Organization rail (decision F36
  // addendum of 2026-10-04): the wireframe's words.
  appsSayNoApp: "The module {name} has no app yet.",
  appsSayCannotStart: "The app of the module {name} cannot start right now.",
  appsSayRepository: "The repository {name} has no app.",
  appsGuestState: "State",
  appsGuestCloned: "Cloned here; agents in {this} read it as context.",
  appsGuestRevoked:
    "GitHub no longer lets {this} read it. The checkout stays but is not kept up to date; ask an Organization Admin of {home} for access.",
  appsGuestAbsent:
    "Not here yet. Once {this} can read it on GitHub, Lazurio clones it at the next synchronization; ask an Organization Admin of {home} for access.",
  appsGuestHome: "Home Organization",
  appsGuestApp: "Not started here. Open its app in its home Organization.",
  appsGuestBadge: "shared",
  appsGuestHint:
    "A Module of another Organization, read here only. Changes belong to its home Organization, and GitHub decides who can read it.",
  appsInfoGuest: "Open on GitHub",
  appsMore: "More options for {name}",
  appsFavorites: "Favourites",
  appsFavoritesLoading: "Loading favourites…",
  appsFavoritesHint: "Star a module to pin it here.",
  appsFavoriteAdd: "Add to favourites",
  appsFavoriteRemove: "Remove from favourites",
  appsFavoriteMark: "In favourites",
  appsFavoriteFailed: "The favourite could not be saved. Try again.",
  appsModuleAccess: "Module access",
  appsMoveToTab: "Move to a tab",
  appsTabsEdit: "Edit tabs",
  // Shared applications (decision 0231, plan LZD-0009 M6): what colleagues
  // made available from their Work Environments, opened as applications,
  // never Modules; the roles by their names of decision 0234.
  appsApplicationsTitle: "Applications",
  appsSharedTitle: "Shared applications",
  appsSharedOne: "{count} application",
  appsSharedFew: "{count} applications",
  appsSharedMany: "{count} applications",
  appsSharedBy: "Shared by {name}",
  appsSharedBySomeone: "Shared by someone in the Organization",
  appsSharedOpen: "Open the application {name} in a new tab",
  appsSharedOpenSame: "Open the application {name}",
  appsRoleAdmin: "Application Admin",
  appsRoleUser: "Application User",
  // Its Assigned User makes an application of this Work Environment
  // available in the Organization Dashboard and comes back (decision 0231).
  appsShare: "Share with colleagues",
  appsShareHint:
    "Opens the Organization Dashboard, where you make this application available to colleagues; then you come back here.",
  appsInfoModule: "Module information",
  appsInfoRepository: "Repository information",
  // A service repository of Server services and its page (root decision
  // 0209 point 6; the wireframe, prototypes-lazurio #71).
  appsServiceOpen: "Open the service's page",
  appsServiceNoPage: "This service has no page to open here.",
  appsServiceOpenFailed:
    "The service's page could not be opened now. Try again.",
  appsRepositoryAbout: "About the repository",
  appsRepositoryAccess: "Access",
  appsRepositoryReadOnly: "Read-only",
  appsRepositoryFolder: "Folder",
  appsRepositoryGithub: "On GitHub",
  appsServiceCard: "Service",
  appsServiceName: "Name",
  appsServiceKind: "Kind",
  appsServiceRunsIn: "Runs in",
  appsServicePage: "Service page",
  serviceKindHttp: "The Organization's service",
  serviceKindDiagnostics: "Server diagnostics",
  serviceKindPublicEntry: "Public entry",
  serviceKindDns01: "Certificates",
  appsNewModule: "New module",
  appsNewModuleSub: "Create with an agent",
  // The muted tile of an Organization Member (decision F36's addendum of
  // 2026-11-05).
  appsNewModuleRequestSub: "The Organization Admin creates it",
  // The tile of a Member whom the Organization lets found private modules
  // (decision F36's addendum of 2027-01-02).
  appsNewPrivateModuleSub: "Private, with an agent",
  appsNewModuleOpened:
    "Chat opens in a new tab with the new module's brief in the composer, not sent.",
  appsNewModuleCopied:
    "The new module's brief is in your clipboard: paste it into a new chat.",
  appsNewModuleCopyFailed:
    "The brief could not be copied; open Chat and describe the new module to the agent.",
  appsNewModuleNeedsAi:
    "An agent helps once AI is connected: Getting started leads you there.",
  appsNewModulePrompt:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in the Organization {name} (GitHub {login}).\n\nUse the skill `new-module`. First ask me what the module is for and what it should solve for me, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  // The personal space's "+ Nový modul" (root decision 0185's addendum of
  // 2026-10-13); in Czech the person's own words, so tykání (0199).
  appsNewPersonalModulePrompt:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in my personal space, as a private repository on my GitHub account {login}.\n\nUse the skill `new-module`. First ask me what the module is for and what it should solve for me, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  // With the person's own description from the dialog "+ Nový modul"
  // (decision F36's addendum of 2026-11-05).
  appsNewModulePromptDescribed:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in the Organization {name} (GitHub {login}).\n\nWhat I have in mind:\n{description}\n\nUse the skill `new-module`. Ask me only about what does not follow from what I have in mind, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  appsNewPersonalModulePromptDescribed:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in my personal space, as a private repository on my GitHub account {login}.\n\nWhat I have in mind:\n{description}\n\nUse the skill `new-module`. Ask me only about what does not follow from what I have in mind, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  // An Organization Member's request to the Organization Admin (the skill
  // `admin-request`).
  appsNewPrivateModulePrompt:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in the Organization {name} (GitHub {login}), private and only mine at first.\n\nUse the skill `new-module`. First ask me what the module is for and what it should solve for me, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  appsNewPrivateModulePromptDescribed:
    "I want to build a new module in the Lazurio Workspace.\nIt will be in the Organization {name} (GitHub {login}), private and only mine at first.\n\nWhat I have in mind:\n{description}\n\nUse the skill `new-module`. Ask me only about what does not follow from what I have in mind, choose the technical details yourself, and before you start building, show me the plan to confirm.",
  appsNewModuleRequestPrompt:
    "I want a new module in the Organization {name} (GitHub {login}). New modules are created by the Organization Admin, so prepare a request to the Organization Admin for me with the skill `admin-request`.\n\nFirst ask me what the module is for and what it should solve for me, then show me the request and send it only with my consent.",
  appsNewModuleRequestPromptDescribed:
    "I want a new module in the Organization {name} (GitHub {login}). New modules are created by the Organization Admin, so prepare a request to the Organization Admin for me with the skill `admin-request`.\n\nWhat I have in mind:\n{description}\n\nFirst ask me about what does not follow from it, then show me the request and send it only with my consent.",
  // The dialog "+ Nový modul" (decision F36's addendum of 2026-11-05).
  newModuleIntro:
    "A module is one area of your work. It keeps three things together:",
  newModuleIntroPersonal:
    "A module is one area of your work. It keeps three things together:",
  newModulePartProcess: "Process",
  newModulePartProcessText: "how the work is done. Agents follow it.",
  newModulePartData: "Data",
  newModulePartDataText: "the records and content of the work.",
  newModulePartApp: "App",
  newModulePartAppText: "the screen where you see and change the data.",
  newModuleByAgent:
    "An agent builds the module with you in Chat. You describe what it should do; it picks the technical details and shows you a plan before it builds.",
  newModuleByAdmin:
    "The Organization Admin creates new modules and decides who gets access. You send them a description.",
  newModulePrivate:
    "An agent builds the module with you in Chat and shows you a plan first. At first only you and the Organization Owners have it. If colleagues should have it from the start, tell the agent and it prepares a request.",
  newModuleContinue: "Continue",
  newModuleBack: "Back",
  newModuleTemplate: "Or start from a template",
  newModuleDescribeTitle: "What should the module do?",
  newModuleDescribeText:
    "Describe it in your own words. The more you write, the fewer questions the agent asks.",
  newModuleMentionTitle: "Worth mentioning",
  newModuleMentionProblem:
    "What problem it solves and what slows you down today",
  newModuleMentionWho: "Who will use it, and where",
  newModuleMentionSee: "What you want to see and do in it",
  newModuleMentionData: "Where the data comes from",
  newModuleMentionAuto: "What should happen on its own",
  newModuleMentionAccess: "Who should have access",
  newModuleExamples: "Examples",
  newModuleExampleOrders: "Order overview",
  newModuleExampleOrdersStory:
    "We need one place where we can see all our orders. Today they live in e-mails, in a spreadsheet nobody updates and in our salespeople's heads. Salespeople will use it, mostly on their phones at the client's, and I will use it from my computer as their manager.\n\nFor each order I want to see the client, what we offered and for how much, what state it is in (enquiry, offer, negotiation, won, lost) and who should get back to whom and when. In the morning it should tell me whom to call today. We write offers in Word and send them by e-mail, so it would be great to just drag an offer in and have the amount filled in.\n\nAs the manager I want to see each month how much is under negotiation and how much we won, per salesperson. It can look like a board with a column per state, where the cards are dragged across.",
  newModuleExampleClients: "Client overview",
  newModuleExampleClientsStory:
    "We want everything about each client in one place, so anyone on the team knows what is going on even when a colleague is on holiday. The whole team will use it, about ten people.\n\nFor each client I want to see contacts, what we do for them, the last meetings and what we promised there, open tasks and who is responsible for them. We write meeting notes in a shared document, so it should read them and pull the tasks out. Invoices stay in accounting; it is enough to see whether the client pays on time.\n\nOn the first page I want to see the clients nobody is looking after now and those where something is burning. The look should be restrained and professional, so it can be shown to a client over the shoulder.",
  newModuleExampleWebsite: "Company website",
  newModuleExampleWebsiteStory:
    "We need a new company website; the current one is five years old and nobody can change it. It will mostly be read by new customers who found us on Google and by people who would like to work for us.\n\nIt should be clear at first sight what we do and for whom. Then a few customer stories with photos, a price list of our basic services, a page about the team with faces and a contact form that sends us an e-mail. We want to write news and open positions ourselves, without a programmer, ideally just as text with pictures.\n\nThe texts and photos are in a shared folder. Colours and logo by our brand manual, so it looks modern but friendly, not like a bank. It must work well on a phone, where most people come from.",
  newModuleExampleExpenses: "Household expenses",
  newModuleExampleExpensesStory:
    "I finally want to know what our household costs. Today it is scattered across bank statements, receipts in a drawer and our heads. My wife and I will use it, most often on a phone, right at the checkout.\n\nI want to see how much we spent this month on food, housing, the car, the children and fun, and how that compares with past months. When we go over the food budget, it should tell me before the month ends. I can download the bank statement as a CSV, so it should read that and sort it by itself, and ask me about whatever it cannot sort. I would like to just take photos of receipts.\n\nNothing complicated to look at: a few big numbers on top, a simple chart by month under them and a list of the latest payments. Clear even for someone who hates spreadsheets.",
  newModuleExampleRecipes: "Family recipes",
  newModuleExampleRecipesStory:
    "I want all our recipes in one place. Grandma's are photographed on a phone, others are saved links and half of them are only in my head. I will use it mostly in the kitchen, so it should read well on a tablet leaning on the counter, with big letters and no needless clicking.\n\nMost of all I want to search by what is in the fridge: I type potatoes, cream and bacon and it offers what to cook from that. For each recipe I want a photo, the ingredients, the steps and how many servings it makes, and servings should be easy to recalculate. From the recipes chosen for the week it should make a shopping list by itself.\n\nIt should download recipes from links by itself, and I would like to just photograph grandma's and have them typed out. The colours can be cheerful, so it is nice to look at.",
  newModuleExampleTrip: "Trip planner",
  newModuleExampleTripStory:
    "I am planning a two-week trip around Japan with friends and I need a place that holds everything together. There are five of us and everyone should be able to add something, mostly on a phone while travelling.\n\nI want to see day by day where we sleep, how we get there and what we want to see, ideally on a map too. There should be a list of places someone suggested, and the others can vote. Bookings come to me by e-mail, so it would be great if the stays and trains filled in by themselves. And a shared kitty: who paid for what and who owes whom how much.\n\nIt should work offline too, as there will not be signal everywhere. A simple look, above all so that I do not get lost in it on a small screen.",
  newModuleBriefTitle: "Brief for the agent",
  newModuleBriefText:
    "It opens in Chat in a new thread, unsent. Check it and send it. The agent asks about the rest, shows a plan and creates the module only once you agree.",
  newModuleRequestTitle: "Request to the Organization Admin",
  newModuleRequestText:
    "Your agent turns the description into a request to the Organization Admin and shows it to you before sending.",
  newModuleCopy: "Copy the brief",
  newModuleCopied: "The brief is in your clipboard.",
  newModuleCopyFailed:
    "The brief could not be copied. Select the text above and copy it yourself.",
  newModuleOpen: "Open in Chat",
  modulesVideoTitle: "What a module is",
  // Zkontrolovat přístupy (decision F36's addendum of 2026-11-05).
  accessCheck: "Check access",
  accessChecking: "Checking access…",
  accessHourly: "Lazurio also checks every hour.",
  accessAddedOne: "New module: {names}.",
  accessAddedMany: "New modules: {names}.",
  accessRemovedOne: "Module {names} was removed: access ended.",
  accessRemovedMany: "Modules {names} were removed: access ended.",
  accessNothing:
    "Nothing new. The Organization Admin grants access to modules.",
  accessFailed: "Couldn't check access. {reason}",
  accessReasonBusy:
    "Lazurio is downloading changes now. Try again in a moment.",
  accessReasonGithub: "GitHub is not answering right now.",
  accessReasonDenied: "GitHub refused access to the Organization.",
  accessReasonBlocked: "The Organization has work in progress {in this}.",
  accessReasonHere: "It does not run {in this}.",
  accessReasonFailed: "Try again.",
  appsGuide: "Guide",
  appsMarketplace: "Marketplace",
  // The Marketplace (plan DEV-6593, marketplace.ts): one section and, in
  // its pilot, one offer. No price, install count or rating.
  marketAppTemplates: "App templates",
  marketBack: "Marketplace",
  marketNotFound: "This offer is not in the Marketplace.",
  marketEmpty: "No app templates yet.",
  marketAdd: "Add to Organization",
  marketAddTitle: "Add {title} to an Organization",
  marketTarget: "Organization",
  marketTargetNone: "No Organization here is connected to GitHub yet.",
  // An offer whose release does not adopt into the personal space yet (root
  // decision 0261: only templates qualified there, marketplace.ts
  // `personalAdoptionSince`).
  marketTargetPersonal:
    "For now, this template goes into an Organization only.",
  marketAddPersonal: "Add to my personal space",
  marketAddTitlePersonal: "Add {title} to your personal space",
  marketTargetWhere: "Where",
  marketTargetPersonalSpace: "Personal space",
  marketWhatPersonal:
    "In Chat, the agent prepares a private {title} module in your personal space with you, as repositories of your GitHub account. Before anything changes, it shows you the plan to approve.",
  marketTakenPersonal:
    "Your personal space already has a module named {module}. If it comes from this template, the release goes into it; otherwise the agent agrees another name with you.",
  marketStart: "Start with",
  marketWhat:
    "In Chat, the agent prepares a private {title} module for {name} with you. Before anything there changes, it shows you the plan to approve.",
  marketTaken:
    "{name} already has a module named {module}. If it comes from this template, or the template came from it, the release goes into it; otherwise the agent agrees another name with you.",
  // An Organization Member asks the Organization Admin (decision F36's
  // addendum of 2026-11-05).
  marketRequestWhat:
    "The Organization Admin adds a template to {name}. In Chat, the agent prepares a request to the Organization Admin with you and shows it to you before sending.",
  marketAskAdmin: "Ask the Organization Admin",
  marketRequestPrompt:
    "I want the app template {title} from the Lazurio Marketplace in the Organization {name} (GitHub {login}).\nRelease: {repository} {tag}, commit {commit}, license {license}. Start with {seed}.\n\nNew modules are created by the Organization Admin, so prepare a request to the Organization Admin for me with the skill `admin-request`: the Organization Admin adds the template as the private module {module} by docs/adoption.md of exactly that commit.\n\nFirst ask me about what does not follow from it, then show me the request and send it only with my consent.",
  marketHandOver: "Continue in Chat",
  marketCancel: "Cancel",
  marketClose: "Close",
  marketHandedOver:
    "Chat opened in a new tab with the brief ready. Send it when you are ready.",
  marketCopied: "The brief is in your clipboard. Paste it into a new chat.",
  marketChanged:
    "{title} changed in the meantime; this page shows it as it is now. Check it before you continue.",
  marketCopyFailed:
    "The brief could not be handed over. Open Chat and ask the agent to add {title} from the Marketplace.",
  // The same brief for the personal space (root decision 0261): the holder
  // founds the module, so no rights to check and no Teams.
  marketAdoptPersonalPrompt:
    "I want to add the app template {title} from the Lazurio Marketplace to my personal space (GitHub {login}).\nRelease: {repository} {tag}, commit {commit}, license {license}. Start with {seed}.\n\nFollow docs/adoption.md of exactly that commit, its part for the personal space. First check whether the name is free and the compatibility, and show me the plan to confirm. Create the module as a private repository of my account with `{create}`; {module} is the name the guide gives for the personal space. Show me the plan it prints, and only after I confirm it run the command with `--confirm <plan>` instead of `--dry-run`. Then merge the pinned commit into the module so it stays an ancestor and prepare everything as a pull request.\n\nIf my personal space already has this module from this template, never create a second one: take the release into it by merging the pinned commit as the template's docs/adoption.md and docs/extending.md say. Otherwise agree another name with me. Nothing goes into an Organization and nothing runs in production. Merge or activate nothing without my explicit instruction.",
  marketAdoptPrompt:
    "I want to add the app template {title} from the Lazurio Marketplace to my Organization {name} (GitHub {login}).\nRelease: {repository} {tag}, commit {commit}, license {license}. Start with {seed}.\n\nFollow docs/adoption.md of exactly that commit. First check my live rights in the Organization, whether the name {module} is free and the compatibility, and show me the plan to confirm. If the name is free, create the module as a private repository with `{create}`; for `--teams`, give the Teams you choose with me from the Organization's real list. Show me the plan it prints, and only after I confirm it run the command with `--confirm <plan>` instead of `--dry-run`. Then merge the pinned commit into the module so it stays an ancestor and prepare everything as a pull request.\n\nIf the Organization already has the module {module}, never create a second one. If it is this template, its former upstream or the template's origin, take the release into it by merging the pinned commit as the template's docs/adoption.md and docs/extending.md say; where it has another history, in one merge with `--allow-unrelated-histories`. Otherwise agree another name with me and create the module under it the same way.\n\nWhere my rights do not reach, prepare an exact request for whoever has them and work around nothing. Merge or activate nothing without my explicit instruction.",
  title: "Lazurio Launchpad",
  homeTitle: "Launchpad",
  catalogBreadcrumb: "Where you are in the Launchpad",
  catalogLoading: "Reading Organizations…",
  catalogLoadFailed:
    "The Organizations could not be read. Try Refresh; if it keeps failing, run lazurio organization list in the CLI.",
  catalogEmpty: "There are no apps {in this} yet.",
  catalogNotFound:
    "This Organization or module is not in this Folder. It may have been renamed or removed; see all Organizations.",
  chat: "Chat",
  mausbot: "Lazurio MausBot",
  catalogModules: "Modules",
  catalogNoModules:
    "You have no modules here yet. Ask an Organization Admin for access.",
  catalogPersonalspaceEmpty: "Your personal space is empty for now.",
  catalogSectionWorkspace: "Workspace",
  catalogSectionProductionspace: "Productionspace",
  catalogCheckedOut: "Checked out",
  catalogNotCheckedOut: "Not checked out",
  catalogOrganization: "Organization",
  catalogDirectory: "Directory",
  catalogState: "Resolution state",
  catalogIssues: "Issues",
  catalogApps: "Apps",
  catalogDefaultMark: "default",
  catalogPath: "Path",
  catalogStatus: "Can it run",
  catalogNone: "none",
  catalogReady: "Can run",
  catalogReadyNamed: "{name}: can run",
  catalogBlockedNamed: "{name}: cannot run",
  catalogReasonCanonical:
    "No canonical lazurio.organization.json: the Organization cannot be read.",
  catalogReasonConflict:
    "The Organization's documents conflict or cannot be read.",
  catalogReasonNotExecutable:
    "This Organization's resolution state does not allow its modules to run.",
  catalogReasonTemplate: "A template Organization; templates never run.",
  catalogReasonChanged:
    "The Organization changed while it was being read. Refresh.",
  catalogReasonUnavailable:
    "The directory cannot be read: it must be a real directory owned by you.",
  catalogReasonDuplicate:
    "Another directory in this Folder declares the same Organization.",
  catalogReasonPersonalspaceAmbiguous:
    "personalspace/ holds more than one directory; only the user's own may be there, and none is read until it is the only one.",
  catalogReasonPersonalspaceUnavailable:
    "The Personalspace cannot be read: its directories must be real directories owned by you.",
  catalogReasonPersonalspaceForeign:
    "personalspace/ holds a checkout that is not the personal space of the GitHub account signed in here, so it is not read and none of its apps run. It was left untouched.",
  catalogReasonPersonalspaceNotOwned:
    "GitHub does not know this personal space as a repository of the account signed in here, so it is not read.",
  catalogReasonPersonalspacePublic:
    "This personal space's repository is public on GitHub. A personal space must be private, so it is not read until it is.",
  catalogReasonGithubSignedOut:
    "GitHub is not signed in here, so it cannot be verified that this personal space is yours. Sign in to GitHub in Settings → Tools.",
  catalogReasonGithubUnavailable:
    "GitHub did not answer, so it cannot be verified now that this personal space is yours. It is checked again once GitHub answers.",
  catalogReasonGithubIdentityMismatch:
    "GitHub is signed in here with another account than {this}'s owner, so this personal space is not read.",
  catalogReasonPersonalspaceUnverified:
    "Checking with GitHub that this personal space is yours…",
  catalogReasonDeclaration:
    "The module's declaration in modules.manifest.json conflicts with another.",
  catalogReasonModuleUnavailable:
    "The module's checkout or its lazurio.module.json cannot be read.",
  catalogReasonExplicitApps: "lazurio.module.json does not list its apps.",
  catalogReasonNoApp: "The module has no app to run.",
  catalogReasonDefaultApp:
    "The default app's runtime declaration is missing or invalid.",
  catalogReasonDeclarationNotRegular:
    "{file} is not a regular file (a symlink, for example); Lazurio reads the module's files only as files of your own checkout.",
  catalogReasonDeclarationOwner:
    "{file} belongs to another account {in this}, so it is not a file of your own checkout. Make it yours again (for example with chown) or check it out again.",
  catalogReasonDeclarationTooLarge:
    "{file} is larger than a file of the checkout may be (1 MiB; 16 MiB for a lockfile).",
  catalogReasonDirectoryNotRegular:
    "{file} is not a real directory (a symlink, for example); Lazurio reads the checkout only through its own directories.",
  catalogReasonDirectoryOwner:
    "The directory {file} belongs to another account {in this}, so it is not your own checkout. Make it yours again (for example with chown) or check it out again.",
  preparationReasonOwnerInvalid:
    "{file} cannot prepare this app: it is missing, is not a package, or the app is not a declared member of its workspace.",
  preparationReasonScriptMissing:
    "The preparation declared in the app names a script that {file} does not have.",
  preparationReasonLockfileMissing:
    "{file} has no Bun lockfile (bun.lock) beside it, so its dependencies cannot be installed exactly. Commit the lockfile with the app.",
  preparationReasonLockfileAmbiguous:
    "{file} has both bun.lock and bun.lockb beside it; keep only the one Bun installs from.",
  preparationReasonLockfileUnused:
    "{file} lies beside a package that declares nothing to install: such a package needs no lockfile and Bun keeps none for it, so this one is left over. Remove it from the module, or declare the dependencies it locks.",
  preparationReasonPackageManager:
    "The packageManager of {file} is not an exact Bun version (bun@x.y.z); Lazurio installs and runs modules with Bun.",
  preparationReasonWorkspace:
    "{file} is a workspace; installing a workspace is not supported yet.",
  preparationReasonApplicationsOverlap:
    "{file} lies inside, or contains, the directory of another app of this module, whose running app its install could change, so a start does not install it. Keep the module's apps in sibling directories (app/v1, app/v2); an app that declares its preparation (lazurio.preparation) can be prepared explicitly (lazurio module prepare) while the module's other apps are stopped.",
  preparationReasonDependencyOutside:
    "{file} depends on a local package (file:…) outside its Organization's checkout; a local dependency must lie in the same Organization.",
  preparationReasonDependencyMissing:
    "{file} depends on a local package (file:…) that is not in the checkout; check out the repository that holds it.",
  preparationReasonInstallFailed:
    "Installing the dependencies from {file} failed (bun install --frozen-lockfile): the lockfile may not match the package, or a dependency could not be fetched.",
  preparationReasonScriptFailed:
    "The module's preparation script declared in {file} failed after its dependencies were installed, so the app was not started. Fix the module's preparation and start again.",
  modulePrerequisitesNotReady:
    "The module's declared check still fails after its dependencies were installed and its preparation ran, so the app was not started. Fix the module's preparation or its check and start again.",
  moduleReasonRequiredSlotUndeclared:
    "The app requires {file}, which the Organization manifest does not declare, so it was not started. Fix the app's required_module_slots or the Organization manifest.",
  moduleReasonRequiredSlotPlanned:
    "The app requires {file}, which the Organization manifest declares as planned, so it cannot start {in this} yet.",
  moduleReasonRequiredSlotMissing:
    "The app requires {file}, which is not {in this} beside it, so it was not started. Synchronize the Organization, or ask for access to that module, and start again.",
  moduleReasonDataMountDenied:
    "The app was not started: its data ({file}) are in a repository your GitHub account cannot read. Ask an Organization Admin for access and start it again.",
  // A Team Environment has no person's account: it reads GitHub as the
  // Team, through Lazurio for GitHub (#488).
  moduleReasonDataMountDeniedTeam:
    "The app was not started: its data ({file}) are in a repository this Team Environment cannot reach. Ask an Organization Admin to give the Team access to it on GitHub and start it again.",
  moduleReasonDataMountOccupied:
    "The app was not started: the place for its data ({file}) holds something else, and Lazurio does not touch it. Ask an agent in Chat to look at it.",
  moduleReasonDataMountUnavailable:
    "The app was not started: its data ({file}) could not be downloaded, because GitHub did not answer or another download is running. Start it again in a moment.",
  moduleReasonDataMountCloneFailed:
    "The app was not started: its data ({file}) could not be downloaded. The data repository may be empty or lack its branch; Lazurio does not create it. Ask an Organization Admin to check the data repository.",
  // A personal module's data come only from the holder's own private
  // repository (root decisions 0091 and 0261).
  moduleReasonDataMountForeign:
    "The app was not started: its data ({file}) are declared in a repository that is not your own private one, so Lazurio did not download them. Ask an agent in Chat to point the module at your own private data repository.",
  moduleReasonRuntimeSecretUnavailable:
    "The app was not started: it needs secrets that {this}'s vault did not give it. {secrets}. Values are never shown; add or fix the item named exactly like the secret in {this}'s vault and start again.",
  moduleSecretsNotProvided:
    "Started without these optional secrets, so the capabilities that need them are off: {secrets}.",
  runtimeSecretPersonalspace:
    "a Personalspace app reads secrets only in its user's personal Environment",
  runtimeSecretPersonalEnvironment:
    "the vault of a personal Environment serves only Personalspace apps",
  runtimeSecretWorkstation: "this computer has no Environment vault yet",
  runtimeSecretNoVaultIdentity: "{this} has no vault yet",
  runtimeSecretOtherOrganization:
    "the app belongs to another Organization than the one that owns {this} and its vault",
  runtimeSecretNotConnected:
    "the vault is not set up yet (Settings → Tools → bitwarden)",
  runtimeSecretLocked: "the vault could not be unlocked",
  runtimeSecretBusy: "the vault is busy; try again",
  runtimeSecretUnreachable: "the vault cannot be reached",
  runtimeSecretVaultFailed: "the vault did not answer as expected",
  runtimeSecretMissing: "no item of this name in {this}'s vault",
  runtimeSecretAmbiguous: "more than one item of this name in {this}'s vault",
  runtimeSecretEmpty: "its item has no password",
  moduleApplication: "Application",
  moduleStart: "Start",
  moduleStop: "Stop",
  moduleOpen: "Open",
  moduleOpenNamed: "Open {name} in a new tab",
  moduleOpenNamedSame: "Open {name}",
  moduleBusy: "Working…",
  moduleStatusUnknown: "Status not known yet.",
  moduleRunning: "Running",
  moduleStarting: "Starting…",
  moduleNotReady: "Running, not ready yet",
  moduleStopping: "Stopping…",
  moduleStopped: "Stopped",
  moduleEnded:
    "Ended by itself. Stop it to confirm its processes are gone, then start it again.",
  moduleKeepsRunning:
    "Keeps running when the Launchpad restarts; ends with a reboot.",
  moduleSessionBound: "Ends when this Launchpad ends.",
  moduleStarted: "Started. Waiting for it to report healthy…",
  moduleStartedHealthy: "Started and healthy.",
  moduleAlreadyRunning: "It was already running.",
  moduleStoppedDone: "Stopped; its processes ended.",
  moduleStartPending:
    "The start is still running (Lazurio is installing or preparing the app); it goes on, and the status shows the app once it runs.",
  moduleBuildPending:
    "Lazurio is building the app; it opens once the build is ready.",
  moduleBuilding: "Building…",
  moduleBuilt: "Built.",
  moduleBuildCurrent: "This version is already built.",
  moduleStartDev: "Start the development version",
  moduleBuildFailedNote:
    "The newest version could not be built. The previous version keeps running.",
  moduleSyncBlockedChanges:
    "This module doesn't update by itself because its main version has unfinished changes.",
  moduleSyncBlockedBranch:
    "This module doesn't update by itself because its main version is on another branch.",
  moduleReasonBuildFailed: "The app could not be built.",
  moduleReasonBuildBusy:
    "Another build has been running for long; try again shortly.",
  moduleReasonCheckoutChanging:
    "The module changed during every build; try again once it is still.",
  modulePreparePending:
    "The preparation is still running; it goes on without starting the app.",
  moduleNotRunning: "It was not running.",
  moduleRefused: "Refused: {reason}.",
  moduleReasonToolchain:
    "Bun is missing from ~/.local/bin, where Lazurio runs modules with it. See Settings → Tools.",
  moduleReasonPortOccupied:
    "Another process listens on the module's declared port. Stop it first.",
  moduleReasonFailed:
    "The lifecycle failed before it could confirm a change, for a reason it cannot name. See lazurio module status and lazurio doctor.",
  moduleNoLinkEntry:
    "No link: the recorded entry of {this} names no hostname for modules yet.",
  moduleNoLinkApp:
    "No link: the gateway of {this} serves only the module's default app.",
  moduleNoLinkBrowser: "No link: the app declares no browser entrypoint.",
  moduleNoLink: "No link: {reason}.",
  recoveryTitle: "Recovery",
  recoveryModeTitle: "The Launchpad is in Recovery mode",
  recoveryModeText:
    "It could not start normally and serves only this page. T3 Code, your tools, the Folder and the repositories keep working.",
  recoveryCheckLabel: "Check",
  recoveryReasonLabel: "Reason",
  recoveryReasonFolderStateUnreadable:
    "This version cannot read the Folder or its state: it is not owned by your account, or it holds entries, keys or a schema this version does not know.",
  recoveryReasonFolderTransactionPending:
    "A profile or tools change in the Folder was interrupted and is not finished.",
  recoveryReasonFolderLockUnavailable:
    "The Folder's operation lock cannot be taken.",
  recoveryReasonHostedEntryInvalid:
    "The hosted entry recorded in the Folder is not one this version accepts.",
  recoveryReasonAssetMissing:
    "The page this executable carries does not serve completely.",
  recoveryReasonUnknown: "A reason this page does not know.",
  recoveryLoading: "Checking…",
  recoveryAgain: "Check again",
  recoveryLoadFailed:
    "The check could not be read here. An agent {in this} can run lazurio recover.",
  recoveryHealthy: "Lazurio {in this} is healthy.",
  recoveryBroken: "Lazurio {in this} needs a repair.",
  recoveryNotInstalled:
    "Lazurio is not installed {in this}; there is nothing to check.",
  recoveryChecksTitle: "Checks",
  recoveryOutcomeOk: "ok",
  recoveryOutcomeFailed: "failed",
  recoveryOutcomeSkipped: "skipped",
  recoveryEvidenceTitle: "Evidence",
  // What the evidence carries, where a person decides whether to file it to
  // the public repository (kept by Pablo's review of #503).
  recoveryEvidenceText:
    "Sanitized structured fields only, exactly as the prepared issue carries them.",
  recoveryJournalShow: "Show journal (stays {in this})",
  recoveryJournalHide: "Hide journal",
  recoveryJournalText:
    "The sanitized tail of the Launchpad's journal. It never leaves {this} automatically.",
  recoveryPromptTitle: "Repair agent",
  recoveryPromptText:
    "Copy the prompt and paste it into a new chat of your agent app {in this} (T3 Code in a Remote Environment).",
  recoveryPromptCopy: "Copy the prompt",
  recoveryPromptOpenT3: "Open T3 Code",
  recoveryIssueTitle: "Prepared issue",
  recoveryIssueText: "For the public repository {repository}.",
  recoveryIssueCopy: "Copy the gh command",
  recoveryIssueLink: "Open the prefilled issue in the browser",
  recoveryIssueLinkPaste: "Open the issue form in the browser (paste the body)",
  recoveryIssueRefused:
    "No issue body was prepared: after sanitization it still contained {kinds}. Nothing may leave {this} automatically.",
  recoveryNothingFiled: "Nothing was filed.",
  settingsTitle: "Settings",
  settingsGeneral: "General",
  settingsBack: "Back",
  settingsBreadcrumb: "Where you are in Settings",
  navigationOpen: "Show left panel",
  technicalDetails: "Technical details",
  toolsDetails: "Details",
  toolsDetailsNamed: "Details of {name}",
  toolsPathLabel: "Found at",
  legend: "Profile of {this}",
  machineTitle: "{This}",
  machineKind: "Kind",
  machineName: "Technical name",
  machineOwner: "Owner",
  machineTeam: "Team",
  machineAssignment: "Assignment",
  machineAssignmentTeam: "Team",
  machineAssignmentAutomation:
    "automations of the Organization's Henry; responsible user {operator}",
  machineTailnet: "Tailnet node",
  machineHost: "Host",
  machineRelationships: "Relationships (enforced by Headscale, not here)",
  machineNoPeers: "no peers recorded",
  machineNoSsh: "no SSH",
  machineNoHttps: "no HTTPS",
  machineNone: "not recorded",
  preset: "Workspace preset",
  // What the preset is, beside the choice no step of Obecné's "?" names
  // (kept by Pablo's review of #503).
  presetHint: "The kind of this Environment.",
  presetLocal: kindDetail("workstation", "en"),
  presetHostedPersonal: kindDetail("personal", "en"),
  presetHostedOrganizationPersonal: kindDetail("work", "en"),
  presetHostedOrganizationTeam: kindDetail("team", "en"),
  presetHostedOrganizationSteward: kindDetail("automated", "en"),
  locale: "Language",
  detail: "Detail",
  concise: "Concise",
  technical: "Technical",
  preview: "Preview",
  reload: "Reload profile",
  apply: "Apply previewed change",
  previewComplete: "Preview complete. No changes applied.",
  refused: "Operation refused; reload state or use CLI recovery.",
  reloadFailed: "Cannot reload profile; CLI recovery may be required.",
  loadFailed:
    "Cannot read profile. Open the session link from CLI; pending state may require CLI recovery.",
  filesTitle: "Files",
  // The guide of the Files page (decision F56): the "?" beside its heading
  // and, in a Team Environment, its explanation, which took the page's
  // explaining sentences (the shell's principle "files" explains it
  // elsewhere). At most four steps of at most nine words, no full stop.
  pageHelp: "How does it work?",
  guideFilesTeamDrag: "Drag a file into the chat",
  guideFilesTeamShow: "Files show what agents work with",
  guideFilesTeamShared: "The whole Team can read and change them",
  // The guide of Integrace where Composio is allowed and of Vlastní, and of
  // Trezor where nobody who enters is added to the vault (decision F56's
  // addendum of 2026-10-18, guides.ts): their explanations, which took the
  // pages' explaining sentences. The same rules.
  guideComposioTitle: "Composio",
  guideComposioAccount: "Sign in to Composio with your own account",
  guideComposioAccountSub: "The Organization has no shared Composio",
  // In a Team Environment, the Team's Composio account (decision F42, note
  // of 2026-10-19).
  guideComposioAccountTeam: "Sign in to Composio with the Team's account",
  guideComposioAccountTeamSub: "Not anyone's personal account",
  guideComposioOrganization: "One organization in it for each Organization",
  guideComposioOrganizationSub: "Invite nobody else into it",
  guideComposioAgents:
    "Agents of the Organization's Environment use what you connect",
  guideComposioAgentsSub:
    "A Personal Environment uses the account's default organization",
  guideComposioOther:
    "Other accounts in another Environment need another Composio account",
  guideComposioOtherSub:
    "Three Environments with other accounts, three Composio accounts",
  guideCustomTitle: "Custom MCP servers",
  guideCustomWho: "Custom MCP servers for advanced users",
  guideCustomHow: "A command {in this}, or a URL",
  guideCustomUse: "Every agent and bot uses them",
  guideVaultAgentsOwn: "{This} has its own vault",
  guideVaultAgentsUse: "Agents take passwords from it without asking",
  guideVaultAgentsSee: "Everyone {in this} sees its passwords",
  // Where the vault takes an agent's request (decision F54): how a value the
  // agent asks for gets into it. Trezor's line until F56's addendum (6) of
  // 2026-10-24, moved into its "?" by Matěj's decision of that day: its first
  // sentence is the step, the rest the quieter line, without the final full
  // stop.
  guideVaultRequest: "Does an agent need a password or a key?",
  guideVaultRequestSub:
    "Tell it in Chat. It asks for the value here, you fill it in, and it goes straight into the vault",
  // The guide of every Settings section (decision F56's addendum of
  // 2026-10-18, guides.ts): their explanations, which took the sections'
  // explaining sentences. The same rules.
  guideStartSteps: "Steps that get {this} ready for work",
  guideStartAi: "First connect your AI account",
  guideStartGithub: "After GitHub the modules download themselves",
  guideStartOptional: "Add the optional steps at any time",
  // Začínáme with Buddy (decision F65): his step first, then the agents' AI.
  guideStartBuddy: "Buddy introduces himself",
  guideStartAiAgents: "The agents sign in to AI separately",
  // Nastavení → Buddy (decision F65).
  guideBuddyState: "Whether Buddy works",
  guideBuddyPersona: "What Buddy is called and what he calls you",
  guideGeneralLanguage: "The language of the page and the agents",
  guideGeneralDetail: "How fully agents explain their work",
  guideGeneralApply: "Preview a change first",
  guideVoiceHow: "How agents write {in this}",
  guideVoiceTeam: "One voice for everyone in a Team Environment",
  guideVoiceWhere: "In e-mails, on WhatsApp and to other agents",
  guideVoiceNew: "A change applies to new conversations",
  guideMachineWhat: "{This} is your agents' virtual computer",
  guideMachineComputer: "Your computer, where agents work too",
  guideMachineWho: "Whom it belongs to and who works in it",
  guideMachineWhoComputer: "Whom it belongs to and who works on it",
  guideMachineSupport: "Technical details for support",
  guideToolsWhich: "The tools agents use {in this}",
  guideToolsConnect: "You connect them with your account",
  guideToolsReach: "Where you connect them, agents can go",
  guideToolsSwitch: "The switch decides whether agents use it",
  guideToolsTeamShared: "The whole Team shares {this}",
  guideToolsTeamAccounts: "Sign in here with team accounts",
  guideToolsTeamUse: "The whole Team can use what you sign in",
  guideDevicesPrompt: "Give the prompt to the agent on your computer",
  guideDevicesSignIn: "You only sign in, it sets up the rest",
  guideDevicesKey: "Every device has its own key",
  guideDevicesRemove: "You can remove a key here at any time",
  guideDevicesTeam: "The whole Team sees and removes devices here",
  guideRecoveryChecks: "Lazurio checks itself {in this}",
  guideRecoveryFails: "What fails shows in Checks",
  guideRecoveryRepair: "An agent repairs it with the prepared prompt",
  guideRecoveryRepairSub: "or records the fault on GitHub",
  filesRoot: "Documents",
  filesDownloads: "Downloads",
  filesPlaces: "Folders",
  filesPath: "Folder path",
  filesUpload: "Upload",
  filesZip: "Download ZIP",
  filesZipNamed: "Download {folder} as ZIP",
  filesLayout: "View",
  filesLayoutList: "List",
  filesLayoutGrid: "Grid",
  filesRefresh: "Refresh",
  filesLoading: "Reading the folder…",
  filesLoadFailed: "The folder could not be read. Try Refresh.",
  filesUnavailable:
    "The Documents folder of {this} cannot be used: it is not a folder, or it is a link to the home folder or the Lazurio Folder. An agent can fix it on request.",
  filesEmpty: "This folder is empty.",
  filesEmptyRoot: "No files yet.",
  filesNotFound: "This folder or file does not exist.",
  filesOpenRoot: "Open Documents",
  filesIsFile: "{name} is a file.",
  filesOpenFolder: "Open its folder",
  filesName: "Name",
  filesSize: "Size",
  filesModified: "Modified",
  filesFolder: "Folder",
  filesDownload: "Download",
  filesDownloadNamed: "Download {name}",
  filesDownloading: "Downloading {name}…",
  filesDownloadFailed: "{name} could not be downloaded.",
  filesDrop: "Drop files to upload them to {folder}",
  filesFoldersSkipped:
    "Folders cannot be uploaded: upload the files inside, or a ZIP.",
  filesUploads: "Uploads",
  filesQueued: "Waiting",
  filesUploading: "Uploading, {percent}%",
  filesUploaded: "Uploaded",
  filesUploadedAs: "Uploaded as {name}",
  filesUploadedStatus: "{name} uploaded.",
  filesUploadCancelled: "Cancelled",
  filesCancel: "Cancel",
  filesCancelNamed: "Cancel the upload of {name}",
  filesUploadDiskFull: "Not enough free space {in this}.",
  filesUploadIncomplete: "The upload was interrupted. Try again.",
  filesUploadName:
    "This name cannot be used here. Rename the file and try again.",
  filesUploadMissing: "The folder no longer exists.",
  filesUploadFailed: "The upload failed. Try again.",
  // The first run of an Environment (root decisions 0188 and 0201): the line
  // until it has its basics, the tour, Začínáme, "Obsah Environmentu" and its
  // prompt for Chat.
  setupAi: "AI is not connected.",
  setupAiAction: "Connect AI",
  setupGithub: "GitHub is not connected.",
  setupGithubAction: "Connect GitHub",
  setupGithubBroken: "The GitHub connection does not work.",
  setupGithubReconnect: "Connect again",
  setupGithubLimit:
    "GitHub refuses requests for now because of its rate limit. The preparation starts by itself once it accepts them again.",
  setupGithubPersona:
    "The GitHub account of the Organization's Henry is not connected.",
  setupGithubOwnAccount:
    "GitHub is signed in with your own account; the account of the Organization's Henry belongs here.",
  setupGithubSwitch: "Switch account",
  setupOrganizationMissing: "{name} is not here yet.",
  setupPersonalMissing: "Your personal space is not here yet.",
  setupOrganizationRunning: "{name} is downloading.",
  setupPersonalRunning: "Your personal space is being prepared.",
  setupShow: "Show",
  setupDownload: "Download",
  setupPrepare: "Prepare",
  setupFailed: "The preparation stopped.",
  setupUnready:
    "{name} is not prepared yet. An Organization Admin prepares it.",
  setupResolve: "Solve in Chat",
  setupConflict:
    "The modules of {name} do not run now: the Organization's documents disagree. The agent in Chat fixes it.",
  setupRetry: "Try again",
  setupBuddy: "Buddy is waiting for you.",
  setupBuddyAction: "Meet Buddy",
  tourLabel: "Tour of {this}",
  tourGearAiTitle: "First connect AI",
  tourGearGithubTitle: "Connect GitHub",
  tourGearGithubText: "It opens your repositories.",
  tourGearGithubPersonaTitle: "Connect Henry's GitHub",
  tourGearGithubPersonaText: "The agents work under its account.",
  tourGearFailedTitle: "The preparation did not work",
  tourGearFailedText: "See what to do next.",
  tourPersonalText: "A place for your own things.",
  tourGearOrganizationTitle: "Now download {name}",
  tourOrganizationText: "Then you will see its modules here.",
  tourOrganization: "the Organization",
  tourStartTitle: "Getting started",
  tourStartText: "Every step in one place.",
  tourAiTitle: "Connect AI",
  tourAiText: "Sign in with your ChatGPT or Claude account.",
  startFirstTask: "Start your first task in Chat",
  tourGithubTitle: "Connect GitHub",
  tourGithubText: "For access to your modules.",
  tourGithubPersonaTitle: "Connect Henry's account",
  tourGithubPersonaText: "Your own account does not belong here.",
  tourPrepareFailedTitle: "The preparation did not work",
  tourPrepareFailedText: "Here is what to do next.",
  tourPreparePersonalTitle: "Prepare your personal space",
  tourPrepareOrganizationTitle: "Download {name}",
  tourAppsTitle: "Modules",
  tourAppsText: "The process, data and app of each area of work.",
  tourChatTitle: "Chat",
  tourChatText: "Work with agents.",
  tourChatMissingText: "Work with agents. Not running here.",
  tourChatDemoText: "Work with agents. AI is not connected in this demo.",
  tourChatDemoOrganizationText:
    "Work with agents. Chat answers through this Organization's AI.",
  tourChatDemoConnectedText: "Work with agents. AI is connected in this demo.",
  tourAutomateTitle: "Automate",
  tourAutomateText: "Regular tasks and automation.",
  tourAutomateMissingText: "Automation does not run here.",
  tourSettingsTitle: "Settings",
  tourSettingsText: "Getting started is always here.",
  tourGearBuddyTitle: "First, meet Buddy",
  tourBuddyTitle: "Meet Buddy",
  tourBuddyText: "Tell him what to call you.",
  tourNext: "Next",
  tourDone: "Done",
  tourLater: "Finish later",
  tourBehindPanel: "The guide continues on the page under the panel.",
  tourBackToPage: "Back to the page",
  startTitle: "Getting started",
  startIntro: "{done} of {total} steps done.",
  startReady: "The Environment is ready.",
  startNotHere: "There is nothing to set up here.",
  startServicesAi: "The Organization provides the AI for Server services.",
  startDemoGroup: "Try it",
  demoAppsText: "The apps of this Organization's modules.",
  startDemoModuleTitle: "A module",
  startDemoModuleText: "Try a module of this Organization.",
  startDemoModuleAny: "Open any module in Apps.",
  startDemoChatText: "Work with agents.",
  startDemoNoAi: "AI is not connected in this demo.",
  startDemoOrganizationAi: "Chat answers through this Organization's AI.",
  startDemoConnectedAi: "AI is connected in this demo.",
  startRefresh: "Check again",
  startRequired: "Required steps",
  startDoneMark: "(done)",
  startChecking: "Checking…",
  startAiTitle: "Connect AI",
  startAiAfterBuddy: "Offered once you have met Buddy.",
  startAiChatPath: "Lazurio Chat → Settings → Providers → Antigravity",
  startAiOpenChat: "Open Lazurio Chat",
  startAiRestricted: "Not allowed {in this}.",
  startAiOrganization: "Provided by your Organization.",
  startAiConnected: "Connected: {accounts}",
  startAiUnknown: "Could not check whether AI works here.",
  startAiLapsed:
    "The ChatGPT sign-in here no longer works. Please sign in again.",
  startAiApiKey: "OpenAI API key",
  startAiSignInChatgpt: "Sign in to ChatGPT",
  startAiSignInClaude: "Sign in to Claude",
  startAiStarting: "Starting the sign-in…",
  startAiFinishPanel:
    "Finish signing in to {name} in the browser on the right.",
  startAiChatgptPanel:
    "Finish signing in to ChatGPT on the right. If the page stops responding, cancel and choose “Sign in with a code”.",
  startAiCodeFallback:
    "Use a code in your own browser to sign in to the same ChatGPT account.",
  startAiFinishOwn: "Finish signing in to {name} in your browser window.",
  startAiFinishing: "Signed in to {name}. Finishing…",
  startAiOpen: "Open the sign-in",
  startAiCancel: "Cancel",
  startAiFailed: "The sign-in did not work. Please try again.",
  startAiExpired: "The sign-in expired. Please try again.",
  startAiNoAnswer:
    "Lazurio did not answer about the sign-in. Please try again.",
  startAiProviderUnknown: "The sign-in did not start. Please try again.",
  startAiNotInstalled:
    "{name} is not installed {in this} yet, so it cannot sign in here.",
  startAiBrowserFailed:
    "The Environment browser did not open the sign-in page. Please try again.",
  startAiNoBrowser: "The sign-in cannot open here right now.",
  startAiRetry: "Try again",
  startAiOtherAccount: "Sign in another account",
  startAiCodeLabel: "Code from the sign-in page",
  startAiCodeHint: "Did the page show you a code? Paste it here.",
  startAiCodeSend: "Send the code",
  startAiCodeInvalid:
    "This is not the whole code. Please copy all of it again.",
  startAiCodeSent: "The code was sent. Wait a moment.",
  // ChatGPT's sign-in by code (root decision 0201 point 10).
  startAiByCode: "Sign in with a code",
  startAiByCodeSetting:
    "If the ChatGPT page refuses the code, turn on sign-in with a code in your ChatGPT security settings. For a work account, the admin of its ChatGPT workspace allows it.",
  startAiByCodeWaiting:
    "Open the ChatGPT page in any browser, even on your phone, and enter the code. It is valid for 15 minutes.",
  startAiByCodeOpen: "Open ChatGPT",
  startAiServicesLater:
    "Chat and Codex start using the sign-in a little later.",
  startAiChatMismatch:
    "Chat did not turn {provider} on. Check the providers in Chat's Settings.",
  startAiChatOff:
    "Chat did not turn {provider} on. Check the providers in Chat's Settings.",
  startAiChatModel:
    "You are signed in, but Chat's default model could not be set. New threads may start on another model; pick the model in Chat.",
  startAiChatModelOf:
    "You are signed in, but Chat's default model could not be set to {ai}. New threads may start on another model; pick the model in Chat.",
  startGithubTitle: "GitHub",
  startGithubConnected: "Connected as @{login}",
  startGithubConnectedPlain: "Connected",
  startGithubBroken: "The connection does not work.",
  startGithubRefused:
    "The SSH key is on your account, but GitHub refuses the connection now. GitHub most likely has an outage (githubstatus.com); try Check again in a while.",
  startGithubReconnect: "Connect again",
  startGithubLimit:
    "GitHub refuses requests for now because the hourly limit is used up. It resets by itself; there is nothing to connect again.",
  startGithubLimitUntil:
    "GitHub refuses requests for now because the hourly limit is used up. It resets at {time}; there is nothing to connect again.",
  startGithubLimitSecondary:
    "GitHub is refusing requests for a while because too many came at once. It usually passes within a few minutes; there is nothing to connect again.",
  startGithubLimitOther:
    "GitHub refuses requests for now because of its rate limit. It passes by itself; there is nothing to connect again.",
  startGithubPersona:
    "Not connected. The account of the Organization's Henry belongs here, not yours.",
  startGithubOwnAccount:
    "Your own account @{login} is signed in. The account of the Organization's Henry belongs here.",
  startGithubOwnAccountPlain:
    "Your own account is signed in. The account of the Organization's Henry belongs here.",
  startGithubSwitch: "Switch account",
  startGithubWaiting: "Waiting for your confirmation.",
  startGithubFinishing: "Finishing the connection…",
  startConnect: "Connect",
  startContentOrganization: "Download {name}",
  startContentPersonal: "Prepare your personal space",
  startContentBoth: "Download the Organizations and your personal space",
  startContentNone: "Content of {this}",
  startContentNothing: "There is nothing to download here.",
  startContentGithubLimit: "Waits until GitHub accepts requests again.",
  startVaultGroup: "Passwords for agents",
  startVaultTitle: "Environment vault",
  startOpen: "Open",
  startOptional: "Optional",
  startComposioText: "Mail, calendar and other apps for agents.",
  startConnected: "Connected",
  startNotConnected: "Not connected",
  startUnfinished: "Not finished",
  startComposioWaiting: "Waiting for the Organization",
  startComposioUnknown: "Could not be checked",
  startComposioCheck: "Check",
  startFinish: "Finish",
  startSshTitle: "SSH from your own computer",
  startSshText: "A terminal and an editor on your computer.",
  startSet: "Set up",
  startNotSet: "Not set up",
  startGuide: "Guide",
  startCodexText: "Work with {this} from ChatGPT Desktop.",
  // The Bitwarden extension in ChatGPT Desktop and the person's own browser
  // (F53's addendum of 2026-10-16): the row leads to Apps → Trezor.
  startBitwardenTitle: "Vault in Bitwarden",
  // The video of modules among the optional rows (F56's addendum (8) of
  // 2026-11-05): its title and the button say it all.
  startModulesTitle: "Get to know modules",
  // What the optional rows Composio and Trezor v Bitwardenu give, at the
  // choice (kept by Pablo's review of #503: no step of Začínáme's "?" says
  // it).
  startBitwardenText:
    "Your Environment vault's passwords in ChatGPT Desktop and your browser too.",
  startTourGroup: "App tour",
  startTourTitle: "Apps, Chat and Automate",
  startToured: "Seen",
  startNotToured: "Not yet",
  startTourStart: "Start the tour",
  startTourAgain: "Start again",
  // Buddy in Začínáme and Nastavení → Buddy (decision F65; the wireframe of
  // prototypes-lazurio #90, BuddyMeet.tsx, Start.tsx and BuddySettings.tsx).
  // Lazurio's own words say "you" plainly; Buddy's own lines (buddySays*,
  // buddyAsk*, buddyForms*) are his, and in Czech follow how
  // he addresses the person (the Ty and Vy pairs). Never a code name,
  // a command or a reason code.
  buddyTitle: "Buddy",
  buddyStepTitle: "Meet Buddy",
  buddyPartPersona: "Name",
  buddyNotYet: "Not yet",
  buddyPersonaVy: "{name}",
  buddyPersonaTy: "{name}",
  buddyContinue: "Continue",
  buddyEdit: "Edit",
  buddyLater: "Not now",
  buddyDialogStep: "Step {n} of {total}",
  // His first meeting (decision F60's addendum of 2026-10-26; the prototype
  // of prototypes-lazurio #92, buddy-meeting.ts): short beats in his own
  // words, then his questions. In English he has one address.
  buddyHelloVy: "Hi, I'm your Buddy.",
  buddyHelloTy: "Hi, I'm your Buddy.",
  buddyHelloNamedVy: "Hi, I'm {name}, your Buddy.",
  buddyHelloNamedTy: "Hi, I'm {name}, your Buddy.",
  buddyHereVy: "I'm here for you.",
  buddyHereTy: "I'm here for you.",
  buddyDoesVy: "I take care of what you need.",
  buddyDoesTy: "I take care of what you need.",
  buddyBotFlights: "Flights to Lisbon",
  buddyBotContract: "Contract summary",
  buddyBotWorking: "Working…",
  buddyBotDone: "Done",
  buddyMemoryVy: "I remember what we agreed on and what you like.",
  buddyMemoryTy: "I remember what we agreed on and what you like.",
  buddyMemoryTitle: "Brain",
  buddyMemoryInvoices: "Invoices by Friday",
  buddyMemoryShort: "Short answers",
  buddyMemoryMornings: "Mornings without meetings",
  buddyMemoryHoliday: "Holiday in August",
  // Buddy GEN4's own beats (the guide to Buddy, 2026-11-21): his chats, the
  // page he is asked from, his signs. The signs' words are his figure's
  // (the shell's buddyWaiting, buddyAnswered, buddyFailed).
  buddyChatsVy: "I watch over all your chats.",
  buddyChatsTy: "I watch over all your chats.",
  buddyChatsTitle: "Chat",
  buddyChatWeb: "Café website",
  buddyChatInvoices: "November invoices",
  buddyChatAsks: "Has a question",
  buddyHandoffAsk: "Sum up that contract for me",
  buddyPlaceVy: "I'm on every page and know where you are.",
  buddyPlaceTy: "I'm on every page and know where you are.",
  buddySignsVy: "When I need you, you'll see it here.",
  buddySignsTy: "When I need you, you'll see it here.",
  buddyOnPhoneVy: "You'll find me on your phone too, at this address.",
  buddyOnPhoneTy: "You'll find me on your phone too, at this address.",
  buddySignWaiting: "Buddy is waiting for you",
  buddySignAnswered: "Buddy has answered",
  buddySignFailed: "Buddy: something went wrong",
  buddyTourOpen: "Open Buddy",
  // His notices under his signs (Matěj, 2026-11-21): on from the start, and
  // how to turn them off. The blocked line is the shell's buddyNoticesBlocked.
  buddyNoticesTurnOn: "Turn on notifications",
  buddyNoticesHowOff:
    "You can turn them off at any time in the menu at his figure (Show notifications).",
  buddyNoticesAreOn:
    "Notifications are on. You can turn them off in the menu at his figure (Show notifications).",
  buddyNoticesBlockedHere: "The browser blocks notifications",
  buddyNoticesUnknown:
    "Could not find out whether notifications are on. You can check in the menu at his figure (Show notifications).",
  buddyTourAgain: "Watch the introduction",
  buddyBeatNext: "Next",
  buddyBeatBack: "Back",
  buddyBeatProgress: "{n} of {total}",
  buddyAskNameVy: "What will you call me?",
  buddyAskNameTy: "What will you call me?",
  buddyAskAddressVy: "How should I address you?",
  buddyAskAddressTy: "How should I address you?",
  buddyAnswerVy: "Formally",
  buddyAnswerTy: "Informally",
  buddyAskYouVy: "And what should I call you?",
  buddyAskYouTy: "And what should I call you?",
  buddyFormsVy: "I'll sign what I do for you as:",
  buddyFormsTy: "I'll sign what I do for you as:",
  buddyTraceFor: "Buddy for {name}",
  buddyTraceSend: "Send the result to {name}",
  buddyFix: "Correct",
  buddyFixDone: "Done",
  buddyNameLabel: "Buddy's name",
  buddyYouLabel: "Your name",
  buddySaveInvalidName: "This name cannot be used. Try writing it differently.",
  buddySaveInvalidYou:
    "Your name cannot be used like this. Try writing it differently.",
  buddySaveChanged:
    "Something changed here meanwhile. Check it and save again.",
  buddySaveFailed: "Could not save. Try again.",
  buddyPending: "It takes effect once Buddy finishes what he is doing.",
  buddyNotApplied:
    "The names are saved, but they have not reached Buddy yet. Lazurio will try again.",
  buddySaved: "Saved.",
  buddyStateGroup: "Status",
  buddyWorks: "Working",
  buddyStateNotRunning: "Buddy is not running right now",
  buddyStateUnknown: "Could not check",
  buddyPersonaGroup: "Name",
  buddyNameRow: "Name",
  buddyAddressRow: "Address",
  buddyAddressVyLabel: "Formal",
  buddyAddressTyLabel: "Informal",
  buddyYouRow: "Your name",
  buddySave: "Save",
  contentTitle: "Content of {this}",
  contentPersonalspace: "Personal space",
  contentAbsent: "Not here yet",
  contentPresent: "Ready",
  contentRunning: "Downloading…",
  contentWaiting: "Next in line",
  contentStopped: "Stopped",
  contentLimitWaiting: "Waiting until GitHub accepts requests again",
  contentBlocked: "Cannot be prepared now",
  contentDownloadAll: "Download all",
  contentNeedsGithub: "Starts by itself once GitHub is connected.",
  contentNeedsGithubLimit:
    "Starts by itself once GitHub accepts requests again.",
  contentNeedsAi: "Offered once AI is connected.",
  contentRefusedAi: "Connect AI in Getting started first.",
  contentNotAllowed: "{This} cannot prepare its content.",
  contentRefused: "{This} may not prepare it.",
  contentStartFailed: "The preparation could not start. Try again.",
  contentLost: "The progress of the preparation could not be read.",
  contentAgentFixes: "An agent in Chat will fix it.",
  contentAgentAfterAi: "An agent in Chat will help once you connect AI.",
  contentAdminPrepares: "An Organization Admin prepares it.",
  contentFailedUnready:
    "The Organization is not prepared for this version of Lazurio yet.",
  contentDetails: "Details",
  contentStepAccess: "Checking access",
  contentStepRoot: "Downloading the Organization",
  contentStepModules: "Downloading modules",
  contentStepPreparation: "Installing",
  contentStepCheck: "Checking",
  contentStepFind: "Looking for your personal space",
  contentStepCreate: "Creating",
  contentStepClone: "Downloading",
  contentStepBootstrap: "Setting up",
  contentStepPush: "Saving to GitHub",
  contentStepOther: "Preparing",
  contentFailedAccess: "Access to the Organization could not be verified.",
  contentFailedRoot: "The Organization could not be downloaded.",
  contentFailedModules: "The modules could not be downloaded.",
  contentFailedPreparation: "The modules could not be installed.",
  contentFailedCheck: "The check after the preparation did not pass.",
  contentFailedFind: "Your personal space could not be found.",
  contentFailedCreate: "Your personal space could not be created.",
  contentFailedClone: "Your personal space could not be downloaded.",
  contentFailedBootstrap: "Your personal space could not be set up.",
  contentFailedPush:
    "The setup of your personal space could not be saved to GitHub.",
  contentFailedOther: "The preparation did not finish.",
  contentResolveOpened:
    "Chat opens in a new tab with the brief in the composer, not sent.",
  contentResolveCopied:
    "The brief is in your clipboard: paste it into a new chat.",
  contentResolveCopyFailed:
    "The brief could not be copied; open Chat and tell the agent what stopped.",
  preparePromptWhatPersonal:
    "The preparation of my personal space (Personalspace) {in this}",
  preparePromptWhatOrganization:
    "The preparation of the Organization {name} (GitHub {login}) {in this}",
  preparePromptStoppedAt: "{what} stopped at the step “{step}”:",
  preparePromptStopped: "{what} stopped.",
  preparePromptConflict:
    "The Organization {name} (GitHub {login}) is downloaded {in this}, but Lazurio does not run it: its root in `organizations/` resolves as `conflict` (its documents disagree), so its modules do not start.",
  preparePromptBody:
    "This is your task: do all of it now. I do not know the technical details and I rely on you to finish it; do not ask me about steps you can take yourself.\n1. Find the cause. Start from the state: `lazurio organization list --json`, `lazurio doctor`, and when the Organization is already in `organizations/`, `lazurio organization check` and `git status` in its root.\n2. Fix it {in this} yourself: checkouts, folders, `git pull --ff-only`, the `lazurio` commands.\n3. When the cause is in a repository (the Organization's root, for example), first check whether someone has fixed it on GitHub already; then only fast-forward the checkout (`git pull --ff-only`). Otherwise prepare the fix yourself as a pull request, following the rules of the Folder and of the Organization (`lazurio organization check --write` recomputes the projection digest). Merging it is a Publication: ask me for it with the question tool once the pull request is ready, and meanwhile finish everything that does not depend on it. Ask me too when you lack information or a choice that is mine.\n4. Finish the preparation with the same command Lazurio runs: `{command}`. When the Organization is here already and resolves cleanly, checking that `lazurio organization list` shows it is enough.\n5. Verify the result: `lazurio doctor`, and the tests of the modules that have them.\n6. At the end, tell me plainly, without technical details, what was wrong, what you did, what works now and whether you need anything from me.",
  toolsDescriptionGh:
    "Use GitHub to work with repositories and review changes.",
  toolsDescriptionComposio:
    "An easy way to many apps through Composio, with your own account. You connect the apps in Apps → Integrations.",
  // In a Team Environment Composio is signed in with the Team's Composio
  // account, not anyone's personal one (decision F42, note of 2026-10-19).
  toolsDescriptionComposioTeam:
    "An easy way to many apps through Composio, with the Team's Composio account. You connect the apps in Apps → Integrations.",
  toolsDescriptionWacli:
    "The connection to WhatsApp: agents read and send your messages.",
  toolsDescriptionGogcli:
    "The connection to Google: Gmail, Calendar and Drive, when you do not want Composio.",
  toolsDescriptionNeon:
    "The connection to Neon databases, mainly for developing apps.",
  toolsDescriptionBitwarden: "Passwords and other items for agents.",
  toolsDescriptionExecutor:
    "Agents use the apps connected directly from {this} through it.",
  toolsNotOffered: "Not offered {in this}; agents do not use it.",
  vaultRowChecking: "Checking…",
  vaultRowConnected: "Connected",
  vaultRowNotSetUp: "Not set up yet",
  vaultRowCreating: "The vault is being created",
  vaultRowNotAllowed: "The network has not allowed its account yet",
  vaultRowRemoved: "The vault was removed",
  vaultRowRevoked: "Access removed in the vault",
  vaultRowUnreachable: "The vault does not answer",
  vaultRowFailed: "The setup did not finish",
  vaultRowNoVault: "{This} has no vault yet",
  vaultRowNeedsConnection: "Waiting for your Bitwarden",
  vaultRowUnavailable: "Not available {in this}",
  vaultPhaseInstall: "Installing Bitwarden…",
  vaultPhaseAccount: "Preparing the vault's account…",
  vaultPhaseVault: "Preparing the vault…",
  vaultPhaseSignIn: "Signing in…",
  vaultActionSetUp: "Set up",
  vaultActionRetry: "Try again",
  vaultActionNamed: "{action}: bitwarden",
  vaultOpen: "Open the vault",
  vaultLoadFailed: "The vault's state could not be read.",
  // Apps → Brain (plan LZD-0033 R11b; named the Brain toward people, not
  // memory, Matěj 2026-11-28, task 574; the code says memory): the map of what
  // the agents remember about the person.
  memoryTitle: "Brain",
  memoryFind: "Find a memory",
  memoryFindNone: "Nothing found",
  memoryRefresh: "Reload",
  memoryZoomIn: "Zoom in",
  memoryZoomOut: "Zoom out",
  memoryZoomFit: "Whole map",
  memoryImage: "Save a picture without text",
  memoryImageFile: "brain-map.png",
  memoryImageFailed: "The picture could not be saved. Try again.",
  memoryLoading: "Reading the map…",
  memoryEmpty:
    "The Brain is empty so far. What the agents learn about you is saved here and shows on the map.",
  memoryAbsent: "{This} has no Brain yet.",
  memoryNoAccess:
    "The map cannot read the Brain of {this} yet. The next update gives it access; try again later.",
  memoryUnreachable:
    "The Brain is not answering right now. Try again in a moment.",
  memoryFailed: "The map could not be read. Try again.",
  memoryRetry: "Try again",
  memoryNodesOne: "{count} memory",
  memoryNodesFew: "{count} memories",
  memoryNodesOther: "{count} memories",
  memoryLinksOne: "{count} link",
  memoryLinksFew: "{count} links",
  memoryLinksOther: "{count} links",
  memoryTruncated: "the map shows the first {count}",
  memoryCanvasLabel:
    "Map of memories. The mouse wheel or + and − zoom, the arrows move, 0 shows the whole map.",
  memoryNoteClose: "Close",
  memoryNoteLoading: "Reading…",
  memoryNoteMissing: "This memory is no longer there.",
  memoryNoteFailed: "This memory could not be read. Try again.",
  memoryFacts: "What it remembers",
  memorySettings: "Graph settings",
  memorySettingsReset: "Restore defaults",
  memoryFilters: "Filters",
  memorySearch: "Search memories…",
  memorySearchHint: "path:, file:, type:, -not, OR",
  memoryOrphans: "Lone memories",
  memoryGroups: "Groups",
  memoryGroupQuery: "Query of group {count}",
  memoryGroupPlaceholder: "Query, e.g. path:people",
  memoryGroupColor: "Group colour: {color}",
  memoryGroupRemove: "Remove group",
  memoryGroupAdd: "New group",
  memoryDisplay: "Display",
  memoryArrows: "Arrows",
  memoryTextFade: "Labels while zooming",
  memoryNodeSize: "Node size",
  memoryLinkThickness: "Link thickness",
  memoryAnimate: "Animate",
  memoryAnimateStop: "Stop",
  memoryForces: "Forces",
  memoryCenterForce: "Centre force",
  memoryRepelForce: "Repel force",
  memoryLinkForce: "Link force",
  memoryLinkDistance: "Link distance",
  memoryLocal: "Local graph",
  memoryLocalOf: "Links of",
  memoryDepth: "Depth: {count}",
  memoryIncoming: "Incoming links",
  memoryOutgoing: "Outgoing links",
  memoryWholeGraph: "Whole graph",
  memoryNothingShown: "No memory matches the filter.",
  memorySwatchGreen: "Green",
  memorySwatchOrange: "Orange",
  memorySwatchOrchid: "Orchid",
  memorySwatchBlue: "Blue",
  memorySwatchVermilion: "Red",
  memorySwatchYellow: "Yellow",
  memorySwatchMint: "Mint",
  memorySwatchInk: "Black",
  memoryTypePerson: "Person",
  memoryTypeCompany: "Company",
  memoryTypeProject: "Project",
  memoryTypeConcept: "Concept",
  memoryTypeIdea: "Idea",
  memoryTypeMeeting: "Meeting",
  memoryTypeNote: "Note",
  memoryPropTags: "Tags",
  memoryPropType: "Kind",
  memoryPropUpdated: "Changed",
  memoryLinks: "Links to",
  memoryBacklinks: "Linked from",
  guideMemoryMap:
    "Each dot is one memory the agents saved about you and your work.",
  guideMemoryMapSub: "A line joins memories that refer to each other.",
  guideMemoryFind: "Find a memory by its name, or click a dot to open it.",
  guideMemoryNote:
    "An open memory shows what it says and what it is linked to.",
  guideMemoryNoteSub:
    "You only read it here. To change something, ask an agent in Chat.",
  // Apps → Vault (root decision 0198 point 5, the wireframe's Apps →
  // Trezor): the vault and the way into it; its "?" says the rule (decision
  // F56's addendum of 2026-10-18).
  vaultPageTitle: "Vault",
  vaultPageWorkstation: "There is no vault on this computer.",
  // An Environment without a vault (DEV-6631, F53's addendum of
  // 2026-10-17): why it has none, in place of the vault. How a vault works
  // in an Organization is the guide video `vault-overview`, which the page's
  // "?" plays in place (decision F56's addendum of 2026-10-18): its title,
  // its accessible name, and the line under it, which the video does not
  // say.
  vaultPageNoVault:
    "{This}'s vault is not set up. An Organization Admin sets it up, and then you will find it here.",
  vaultPagePublic:
    "This Organization is a public demo and real passwords do not belong in it, so it has no vault on purpose. Everything else works as in a real Organization.",
  vaultExplainerTitle: "How the vault works",
  vaultVideoLine: "Whoever can enter the Environment has its passwords too",
  // A personal Environment connects its person's own Bitwarden (root
  // decision 0203 point 7; F53's amendment of 2026-10-16, (2)): the title,
  // the picture of the vault between the person's Bitwarden and the agents,
  // one line, two steps with Bitwarden's own screens, the fields, one
  // button; then the invitation the person may ask for. Bitwarden's own
  // words are quoted as its web vault shows them.
  vaultConnectTitle: "Your agents' passwords in your Bitwarden",
  vaultConnectLead:
    "Your agents get their own account and can't see into yours.",
  vaultConnectYours: "Your Bitwarden",
  vaultConnectAgents: "Agents",
  vaultConnectAgentsWhere: "{in this}",
  vaultConnectPicture:
    "The vault {name} between your Bitwarden and the agents {in this}",
  vaultConnectSignUp:
    "Create an account for your agents. For its e-mail, you can use your own with +agents: jana+agents@gmail.com",
  vaultConnectOpen: "Open {service}",
  vaultConnectOther: "Using {service}?",
  vaultConnectSignUpPicture:
    "Bitwarden: the “Email address” field of a new account",
  vaultConnectApiKey:
    "In the new account, open Settings → Security → Keys → View API key and copy both values here.",
  vaultConnectApiKeyPicture:
    "Bitwarden: the “API Key” window with client_id and client_secret",
  vaultConnectClientId: "client_id",
  vaultConnectClientSecret: "client_secret",
  vaultConnectPassword: "Master password of the agents' account",
  vaultConnectSubmit: "Connect",
  vaultConnectSubmitting: "Connecting…",
  vaultConnectKept: "These details stay only {in this}.",
  vaultConnectClientIdInvalid: "Copy the whole client_id.",
  vaultConnectClientIdOrganization:
    "This is an organization's API key. Copy the personal API key of the agents' account from Settings → Security → Keys → View API key.",
  vaultConnectClientSecretInvalid: "Copy the whole client_secret.",
  vaultConnectPasswordInvalid:
    "Enter the master password of the agents' account.",
  vaultConnectInvalidCredentials:
    "Bitwarden did not accept this API key; copy it again.",
  vaultConnectAccountRefused:
    "Bitwarden did not accept this account; check it in Bitwarden.",
  // A refusal whose answer is known (#959): what Bitwarden answered, then
  // what to do by it.
  vaultConnectAccountRefusedAnswer:
    "Bitwarden refused to sign this account in ({answer}). Sign in to Bitwarden's web vault with the agents' account, check that it opens without asking for anything more, and connect again.",
  vaultConnectClientVersion:
    "Bitwarden accepted the API key but not the version Lazurio connects with. Your account is not the problem; please report it as a Lazurio bug.",
  vaultConnectWrongPassword:
    "That is not the agents' account master password. Paste the client_secret and the password again.",
  vaultConnectOwnsOrganization:
    "This account is used elsewhere already; create a new one for your agents.",
  vaultConnectUnsupported:
    "This account cannot be connected; create a new one for your agents.",
  vaultConnectBusy: "Bitwarden is not responding; try again in a moment.",
  vaultConnectConnected: "Your Bitwarden is connected already.",
  vaultConnectNotOffered: "{This} does not connect its own Bitwarden.",
  vaultConnectFailed: "Connecting did not work; try again.",
  // A personal Environment's 0197 pilot (F53's proposed addendum of
  // 2026-12-03): what ends, what stays, and the person's confirmation.
  vaultConnectPilotLead:
    "Agents {in this} still use the network's old vault. Once you connect your Bitwarden, they use only the new one. The items stay in the old vault and the agents don't move them: copy what they should keep using into the new vault yourself.",
  vaultConnectPilotConfirm:
    "I confirm the switch: the agents will use my Bitwarden, and I'll copy what I need from the old vault myself.",
  vaultConnectPilotUnconfirmed: "First confirm the switch to your Bitwarden.",
  vaultConnectAction: "Connect",
  vaultPageConnected: "Your Bitwarden is connected.",
  vaultInviteTitle:
    "Want to see your agents' passwords in your own Bitwarden too?",
  vaultInviteEmail: "Your Bitwarden e-mail",
  vaultInviteSubmit: "Invite me",
  vaultInviteSubmitting: "Sending…",
  vaultInviteEmailInvalid: "Enter the e-mail of your Bitwarden account.",
  vaultInviteSameAccount:
    "That is the agents' account; enter the e-mail of your own.",
  vaultInviteInvited: "An invitation went to another e-mail already.",
  vaultInviteNotReady: "The vault is not ready yet; try again in a moment.",
  vaultInviteFailed: "The invitation did not go out; try again.",
  vaultPageInvitationPending: "Accept the invitation Bitwarden e-mailed you.",
  vaultPageInvitationAccepted:
    "The invitation is accepted; it completes on your next visit here.",
  vaultPageMemberRevoked: "Your access to the vault was removed in Bitwarden.",
  vaultPageRevokedPersonal:
    "Bitwarden no longer accepts the vault; disconnect it and connect it again.",
  vaultPageFreeLimit:
    "The agents' account is used elsewhere now; disconnect it and connect a new one.",
  vaultPageAccountMissing:
    "The agents' account is missing here; disconnect Bitwarden and connect it again.",
  vaultPageConnectionUnreadable:
    "Your Bitwarden's connection cannot be read; disconnect it and connect it again.",
  vaultDisconnect: "Disconnect Bitwarden",
  vaultDisconnecting: "Disconnecting…",
  vaultDisconnectNote: "The vault and its passwords stay in Bitwarden.",
  vaultDisconnected: "Your vault and its passwords stay in your Bitwarden.",
  vaultPageAgentsOnly: "Only {this}'s agents use its vault.",
  vaultPageCreating: "Creating the vault…",
  vaultPageUnreachable: "Not responding",
  vaultPageItemsOne: "{count} item",
  vaultPageItemsFew: "{count} items",
  vaultPageItemsMany: "{count} items",
  vaultPageAddItem: "Add item",
  vaultPageOpen: "Open vault",
  vaultPageCreateAccount: "Create an account in the vault",
  // The gateway named the person, but their sign-in carried no Lazurio
  // username (root decision 0203 point 4): no address, so nobody is added.
  vaultPageNoUsername:
    "Your sign-in does not include your Lazurio username yet, so {this} cannot add you to its vault. Please sign in again.",
  // The vault in the Bitwarden extension of ChatGPT Desktop and the person's
  // own browser (F53's addendum of 2026-10-16). The extension's own labels
  // are quoted as its version 2026.10.0 shows them.
  vaultBitwardenTitle: "In ChatGPT Desktop and your browser",
  // A guide's video (guide-video.ts): the button that opens the browser's
  // own player; its accessible name names the video.
  guideVideoPlay: "Play video",
  guideVideoPlayNamed: "Play video: {title}",
  vaultBitwardenAdd:
    "Open the Bitwarden extension in the Chrome Web Store and click “Add to Chrome”. In ChatGPT Desktop (formerly Codex Desktop), do this in its browser; the extension then appears in Settings → Browser → Extensions.",
  vaultBitwardenStore: "Bitwarden in the Chrome Web Store",
  vaultBitwardenServer:
    "At the bottom, next to “Accessing”, choose “self-hosted”. Paste this address into the “Server URL” field and click “Save”:",
  vaultBitwardenAddress:
    "Paste your address into the “Email address” field and click “Use single sign-on”:",
  vaultBitwardenAddressLoading: "Loading your address…",
  vaultBitwardenAddressSignIn:
    "You will see your address here once you sign in again.",
  vaultBitwardenAddressFailed:
    "Your address could not be loaded. Try “{refresh}”.",
  vaultBitwardenSignIn:
    "Sign in with Lazurio and unlock the vault with your master password.",
  vaultBitwardenServerPicture:
    "Bitwarden: “Accessing” with “self-hosted” chosen, and the “Server URL” field",
  vaultBitwardenEmailPicture:
    "Bitwarden: the “Email address” field and “Use single sign-on”",
  vaultBitwardenAccount:
    "You have no account in the vault yet: first create one with “Create an account in the vault”.",
  vaultBitwardenNetwork:
    "The computer must be connected to the Organization's network.",
  vaultBitwardenCloud:
    "At the bottom, next to “Accessing”, choose “{service}” and log in with your own Bitwarden account.",
  vaultBitwardenCopy: "Copy",
  vaultBitwardenCopied: "Copied.",
  // An agent's secret request in Apps → Trezor (root decision 0198
  // point 9 (c), decision F54; the wireframe's screens/SecretRequest.tsx).
  vaultRequestsTitle: "Agents' requests",
  vaultRequestTitle: "Agent's request",
  vaultRequestAnswer: "Fill in",
  vaultRequestAnd: "and",
  vaultRequestItem: "It is saved in {this}'s vault as the item {item}.",
  vaultRequestSave: "Save to the vault",
  vaultRequestDecline: "Decline",
  vaultRequestShow: "Show",
  vaultRequestHide: "Hide",
  vaultRequestSaving: "Saving…",
  vaultRequestSaved: "Saved to the vault.",
  vaultRequestDeclined: "Declined.",
  vaultRequestMissing: "This request does not exist.",
  vaultRequestNoVault: "{This} has no vault yet.",
  vaultRequestNone: "{This} has no vault.",
  vaultRequestNotReady: "{This}'s vault is not ready yet.",
  vaultRequestFill: "Fill in every field.",
  vaultRequestBusy: "The vault is not responding. Try again in a moment.",
  vaultRequestFailed: "Saving did not work. Try again.",
  vaultRequestLoadFailed: "The request could not be read.",
  executorRowChecking: "Checking…",
  executorRowRunning: "Running",
  executorRowNotInstalled: "Not installed",
  executorRowOutdated: "Waiting for an update",
  executorRowNotRunning: "Not running",
  executorRowIncomplete: "Running, setup not finished",
  executorRowConflict: "Conflicts with another installation",
  executorRowUnavailable: "Not available {in this}",
  executorPhaseInstall: "Installing…",
  executorPhaseService: "Starting…",
  executorPhaseAgents: "Connecting the agents…",
  executorActionInstall: "Install",
  executorActionUpdate: "Update",
  executorActionRepair: "Repair",
  executorActionResolve: "Resolve with an agent",
  executorActionNamed: "{action}: executor",
  executorLoadFailed: "Executor's state could not be read.",
  executorDetails: "Executor",
  executorDetailVersion: "Version",
  executorDetailAddress: "Address",
  executorDetailService: "Service",
  executorDetailAgents: "Agents",
  executorVersionPinned: "{version} is installed by the next setup",
  executorVersionOther: "{installed} (Lazurio pins {version})",
  executorAddressLocal: "{address} ({this} only)",
  executorServiceRunning: "running",
  executorServiceStopped: "stopped",
  executorServiceFailed: "failed",
  executorServiceMissing: "not installed",
  executorServiceOther: "runs another installation",
  executorServiceUnknown: "cannot be read",
  executorAgentConnected: "connected",
  executorAgentDisabled: "switched off in its settings",
  executorAgentMissing: "not connected yet",
  executorAgentConflict: "has another server named executor",
  executorAgentAbsent: "not installed",
  executorAgentUnknown: "cannot be read",
  executorNewChats:
    "Agents see it in new chats; running chats keep going without it.",
  executorFailed: "The setup did not finish ({stage}: {reason}).",
  executorConflictTitle: "Resolve the conflict of executor with an agent",
  executorConflictPrompt:
    "Task: {in this}, Lazurio's Executor conflicts with another installation. Find out with `lazurio executor status --json` what conflicts: `entry` is `~/.local/bin/executor`, `agents` an MCP server named `executor` in Codex or Claude Code. Show the user what is there, and only with their consent remove or rename it; then run `lazurio executor setup --json` and check that it reports `running`. Change nothing else.",
  toolsNotAdded: "Not added yet",
  toolsLoginTitleGh: "Connect GitHub",
  toolsLoginTitleComposio: "Connect your apps",
  toolsLoginCopyCode: "Copy",
  toolsLoginCodeCopied: "Copied",
  toolsLoginGhHint: "Valid for 15 minutes, from your phone too.",
  toolsLoginDone: "Done",
  toolsInstallLabel: "Installation",
  machineBelongs: "Belongs to",
  machineBelongsYou: "you (@{login})",
  machineWorks: "Who works in it",
  machineWorksTeam: "Team {team}",
  machineWorksAutomation: "automation, @{login} is responsible",
  // The services Environment of a server (root decision 0209): its name in
  // the shell and in its assignment, who enters it, and its kind, a work
  // Environment set apart as `kindDetail` sets apart an automated one.
  serverServicesName: "Server services",
  machineWorksServices: "Organization Admins",
  machineKindServices: `${kindDetail("work", "en")} with the server's services`,
  // A public Environment (the Try overlay preset, decision F55's addendum
  // of 2026-10-20): a Team Environment set apart by its words, never a
  // fourth kind (root decision 0207). Its kind in Toto Prostředí and its one
  // fixed option in Obecné.
  machineKindTry: `${kindDetail("team", "en")} for trying Lazurio`,
  machineKindPersonal: kindDetail("personal", "en"),
  machineKindWork: kindDetail("work", "en"),
  machineKindTeam: kindDetail("team", "en"),
  machineKindAutomated: kindDetail("automated", "en"),
  machineKindWorkstation: kindDetail("workstation", "en"),
  machineKindUnknown: "Environment",
  machineTechnicalKind: "Technical kind",
  machineSupport: "For support",
  // Agents in colleagues' applications (Lazurio Auth
  // docs/agent-application-entry.md, LZD-0009 M9): the switch, shown only.
  agentEntryTitle: "Agents in colleagues' applications",
  agentEntryOn: "On",
  agentEntryOff: "Off",
  agentEntryUnknown: "The state cannot be read right now",
  agentEntryOnHint:
    "Agents of {this} may work for you in the applications colleagues share with you, with your application role. Sending, approving and every other Publication still waits for your word. You switch it in Lazurio, on the page of your Environment.",
  agentEntryOffHint:
    "Agents of {this} do not enter colleagues' applications. You can switch it on in Lazurio, on the page of your Environment.",
  agentEntryUnknownHint:
    "Lazurio did not answer just now. The state is always on the page of your Environment in Lazurio.",
  agentEntryChange: "Change in Lazurio",
  browserToggle: "Browser",
  browserTitle: "Environment browser",
  browserReload: "Reload",
  browserOpenTab: "Open in a new tab",
  browserTabClose: "Close",
  browserTabCloseOthers: "Close others",
  browserTabCloseRight: "Close to the right",
  browserClose: "Close",
  browserFrame: "A tab of the Environment browser",
  browserFailed: "This tab of the Environment browser cannot be shown here.",
  browserWidth: "Browser width",
  dividerHint: "Drag to change the width; a double-click restores the default",
  columnHide: "Hide left panel",
  columnShow: "Show left panel",
  columnWidth: "Left panel width",
  integrationsTitle: "Integrations",
  integrationsHelp: "How it works",
  integrationsSearch: "Search apps",
  integrationsRefresh: "Check connections",
  integrationsTabsLabel: "Show",
  integrationsTabAll: "All",
  integrationsTabConnected: "Connected",
  integrationsTabCustom: "Custom",
  integrationsAvailable: "Available apps · {count}",
  integrationsYours: "Your connections",
  integrationsResults: "Search results",
  integrationsLoading: "Reading Integrations…",
  integrationsChecking: "Checking connections…",
  integrationsLoadFailed: "Integrations could not be read.",
  integrationsNoneConnected: "No connected apps yet.",
  integrationsNoneVerified: "The connected apps can't be verified right now.",
  integrationsPick: "Choose an app",
  integrationsNoneFound: "No apps found.",
  integrationsShowAll: "Show all {count} apps",
  integrationsPopupBlocked:
    "The browser blocked the connection window. Allow pop-ups and try again.",
  integrationsExecutorUnavailable:
    "Executor does not run {in this} now, so nothing connects directly.",
  integrationsExecutorUnreadable:
    "Executor answered unexpectedly; the direct connections could not be read.",
  integrationsComposioUnreadable:
    "The connections through Composio could not be read.",
  integrationsComposioOrganizationMissing:
    "Your Composio account has no organization named “{composio}”. {This} belongs to the Organization {name} and should connect through Composio in your own organization of that name; until you create it, it connects in the organization you have selected. Create it in Composio.",
  integrationsComposioOrganizationAmbiguous:
    "Your Composio account has more than one organization named “{composio}”. Until only one is left, {this} connects in the organization you have selected. Rename the extra one in Composio.",
  // The same two in a Team Environment, signed in to Composio with the
  // Team's Composio account (decision F42, note of 2026-10-19).
  integrationsComposioOrganizationMissingTeam:
    "The Team's Composio account has no organization named “{composio}”. {This} belongs to the Organization {name} and should connect through Composio in the Team account's organization of that name; until you create it, it connects in the organization the account has selected. Create it in Composio.",
  integrationsComposioOrganizationAmbiguousTeam:
    "The Team's Composio account has more than one organization named “{composio}”. Until only one is left, {this} connects in the organization the account has selected. Rename the extra one in Composio.",
  integrationsComposioOrganizationElsewhere:
    "Composio could not be switched to your organization “{composio}”, so nothing connects through it now. Click Check connections to try again.",
  integrationsComposioOrganizationUnverified:
    "The name of {this}'s Organization cannot be read, so its Composio organization cannot be checked and nothing connects through Composio now. Click Check connections; if that does not help, ask the agent in Chat to check {this}'s Folder.",
  integrationsComposioOpen: "Open Composio",
  integrationsComposioApps: "Apps in Composio",
  integrationsComposioMissing: "Can't find an app here?",
  integrationsComposioConnectThere: "Connect it in Composio",
  integrationsOutsideCatalog: "From Composio.",
  integrationsComposioOrganizationChanged:
    "Composio does not work in {this}'s organization now. Click Check connections.",
  integrationsToolsUnreadable: "The tools could not be read.",
  integrationsRetry: "Try again",
  integrationsChatgptAppsOffOrganization:
    "ChatGPT apps are off {in this}: the Organization does not allow them. Agents use only the apps connected here in Integrations.",
  integrationsChatgptAppsOnOrganization:
    "The Organization allows ChatGPT apps {in this}, for apps Integrations does not have.",
  integrationsChatgptAppsOffPerson:
    "ChatGPT apps are off {in this}. Agents use only the apps connected here in Integrations.",
  integrationsChatgptAppsOnPerson:
    "ChatGPT apps are on {in this}, for apps Integrations does not have.",
  integrationsChatgptAppsTurnOn: "Turn on",
  integrationsChatgptAppsTurnOff: "Turn off",
  integrationsChatgptAppsFailed: "The setting could not be saved. Try again.",
  integrationsChatgptAppsStillOn:
    "Codex still offers agents ChatGPT apps {in this}. Ask the agent in Chat to fix it.",
  integrationsChatgptAppsExceptions:
    "Some ChatGPT apps stay on in Codex because its own settings turn them on by name.",
  integrationsConnect: "Connect",
  integrationsAddAccount: "Add account",
  integrationsConnected: "Connected",
  // An app whose source could not be read or verified now (decision F42,
  // addendum of 2026-10-27): never "not connected".
  integrationsUnknown: "Can't verify right now",
  integrationsPathDirect: "directly",
  integrationsPathComposio: "through Composio",
  integrationsPathTool: "through {tool}",
  integrationsComposioNote:
    "Composio, a third-party service, makes this connection.",
  integrationsAccountName: "Account name (optional)",
  integrationsAccountNameTip:
    "The name tells your accounts apart later, so use the account's e-mail, for example.",
  integrationsAccountNameRequired: "Account name",
  integrationsAccountNameHint:
    "Another account of this app needs a name of its own.",
  integrationsContinue: "Continue",
  integrationsCancel: "Cancel",
  integrationsFinishInBrowser: "Finish the connection in the browser",
  integrationsFinishInEnvironment:
    "Finish the sign-in in the Environment browser on the right.",
  integrationsWaiting: "Waiting for the sign-in…",
  integrationsWaitingInBrowser:
    "Finish the sign-in in your browser. How it went will show here.",
  integrationsAppReturnOld:
    "Finish the sign-in in your browser. If the browser then cannot get back to Lazurio, update Lazurio App and try again.",
  integrationsAppReturnNetwork:
    "Finish the sign-in in your browser. It gets back to Lazurio only if this computer has a connection of its own to the Organization's network.",
  integrationsAppReturnMicrosoft:
    "Finish the sign-in in your browser. If the browser then cannot get back to Lazurio, the company's Microsoft 365 app does not know Lazurio App yet. Its administrator adds the address http://localhost/api/oauth/callback at Microsoft.",
  integrationsAppReturnComposio: "You can also connect the app in Composio.",
  integrationsWindowClosed:
    "The sign-in window was closed before the connection finished.",
  integrationsConnectedNow: "{app} is connected.",
  integrationsReturnTitle: "Sign-in",
  integrationsReturnConnected:
    "{app} is connected. You can close this window and go back to Lazurio.",
  integrationsReturnFailed:
    "The sign-in to {app} could not be finished. Go back to Lazurio and try again.",
  integrationsReturnPending:
    "The sign-in to {app} is finishing. Lazurio shows how it went; you can close this window.",
  integrationsReturnMfa:
    "Microsoft wants multi-factor authentication for {app}, which the sign-in did not complete. Go back to Lazurio and sign in again.",
  integrationsReturnMfaEnvironment:
    "Microsoft wants multi-factor authentication for {app}. Go back to Lazurio and sign in again in the Environment browser: there Microsoft guides you through it, or through setting up a verification method first.",
  integrationsReturnUnknown:
    "This sign-in is no longer valid. Start connecting again in Lazurio.",
  integrationApplicationActivate: "Activate",
  integrationApplicationPending: "Signing in…",
  integrationApplicationLine: "Application of your Organization",
  integrationApplicationUnsupported:
    "This Application does not currently support connecting agents.",
  integrationApplicationTeamTitle: "Activate {app} in the Team Environment?",
  integrationApplicationTeam:
    "Agents working for everyone in this Environment will use this account to access the Application.",
  integrationApplicationRemove: "Remove from Integrations",
  integrationApplicationRemoveTitle:
    "Remove the connection to {app} ({account})?",
  integrationApplicationRemoveText:
    "You’re removing this connection for the entire Environment. Your saved sign-in will remain. Agents may still have access to the Application through another connection.",
  integrationApplicationUnverified:
    "Could not verify removal. Check the connection again.",
  integrationApplicationUnavailable:
    "Could not verify which Applications you can access.",
  integrationApplicationReturn:
    "Sign-in finished. Return to Integrations to check the connection.",
  integrationsConnectFailed: "The connection could not be started.",
  integrationsRegistrationRefused:
    "The sign-in service of {app} refused to register Lazurio as a client, so {app} cannot be connected directly, and trying again will not help. Ask your agent to find another way.",
  integrationsRegistrationRefusedApp:
    "The sign-in service of this app refused to register Lazurio as a client, so it cannot be connected directly, and trying again will not help. Ask your agent to find another way.",
  integrationsRegistrationFailed:
    "The sign-in service of {app} did not register Lazurio as a client this time, so the connection did not start. Try again in a while; when it fails again, tell your agent.",
  integrationsRegistrationFailedApp:
    "The sign-in service of this app did not register Lazurio as a client this time, so the connection did not start. Try again in a while; when it fails again, tell your agent.",
  integrationsProviderAnswer: "The service answered: {answer}.",
  integrationsIntegrationConflict:
    "Executor holds another server under this app's name. You find it in Custom: remove it there and connect the app again.",
  integrationsStillFailing:
    "It still does not work: Executor cannot use this account. Try again later, or disconnect it.",
  integrationsConnectEnded: "The connection was not finished.",
  integrationsConnectMfa:
    "Microsoft wants multi-factor authentication for {app}. Sign in again in the Environment browser: there Microsoft guides you through it, or through setting up a verification method first.",
  integrationsConnectMfaHere:
    "Microsoft wants multi-factor authentication for {app}, which the sign-in did not complete. Sign in again.",
  integrationsSignInInEnvironment: "Sign in in the Environment browser",
  integrationsNameTaken: "This name is used by another account of the app.",
  integrationsAccountUnnamed: "an unnamed account",
  integrationsAccountUnnamedTitle: "Unnamed account",
  integrationsAccountUnnamedHint: "Name it in Composio: ⋯ → Manage in Composio",
  integrationsAccountExpired: "The sign-in expired",
  integrationsAccountPending:
    "Finish the connection in the browser, or disconnect the account",
  integrationsAccountFailed: "The connection failed",
  integrationsAccountSpareDirect: "Also directly, not used",
  integrationsAccountSpareComposio: "Also through Composio, not used",
  integrationsSignInAgain: "Sign in again",
  integrationsAccountMore: "More options for {account} in {app}",
  integrationsManageInComposio: "Manage in Composio",
  integrationsDisconnect: "Disconnect",
  integrationsDisconnectTitle: "Disconnect {account} from {app}?",
  integrationsDisconnectDirect: "It disconnects {in this} only.",
  integrationsDisconnectComposio:
    "It disconnects from your Composio organization, so in every Environment that uses it.",
  integrationsDisconnectPending:
    "Only this account is withdrawn; the other accounts of {app} stay connected.",
  integrationsDisconnectUnsupported:
    "Composio cannot disconnect from here yet: disconnect the account in Composio.",
  integrationsDisconnectFailed: "The account could not be disconnected.",
  integrationsDisconnecting: "Disconnecting…",
  integrationsDisconnectStillListed:
    "Disconnected, but it still shows here. Check connections in a moment.",
  integrationsComposioUpdate:
    "Update Composio to disconnect accounts here and see their names.",
  integrationsComposioUpdating: "Updating Composio…",
  integrationsComposioUpdated: "Composio is updated.",
  integrationsComposioUpdateFailed: "The update did not finish. Try again.",
  integrationsOpenComposio: "Open Composio",
  integrationsHarnessWrite:
    "Writing: your agent connects it in Claude Code or Codex; not shown here.",
  integrationsHarnessOnly:
    "Your agent connects it in Claude Code or Codex; not shown here.",
  integrationsMissingPath: "It cannot be connected here.",
  integrationsMissingTool: "The tool {tool} connects it.",
  integrationsOpenTools: "Open Tools",
  integrationsMissingCompanyApp:
    "The {provider} company app is not set up yet.",
  integrationsComposioOffOrganization: "Composio is off in the Organization.",
  integrationsComposioOffHere: "Composio is off here.",
  integrationsComposioOff:
    "Composio is connected, but agents don't use it: “Used by agents” is off in Tools.",
  integrationsAskAdmin: "Ask an Organization Admin",
  integrationsAskAdminCopied:
    "A message for an Organization Admin is in your clipboard.",
  integrationsAskAdminText:
    "Please make {app} available in the Integrations of our Environments: {line}",
  integrationsSetUpInDashboard: "Set up in the Dashboard",
  integrationsAllowComposio: "Allow Composio",
  integrationsAdminWhere:
    "You set this up in the Dashboard, in the Organization's settings.",
  integrationsComposioSignIn:
    "Sign in to Composio first: it opens in Settings → Tools.",
  integrationsComposioStateUnreadable:
    "Composio's state could not be read. Try again.",
  integrationsBrowserMissing:
    "A direct sign-in needs {this}'s browser, which is not available here.",
  integrationsKeyTitle: "Key for {app}",
  integrationsKeyText: "The key stays only {in this} and is never shown again.",
  integrationsKeyLabel: "Key",
  integrationsMcpTitle: "MCP servers",
  integrationsMcpAdd: "Add MCP server",
  integrationsMcpNone: "No MCP servers yet.",
  integrationsMcpWhereCommand: "A command {in this}",
  integrationsMcpReady: "Added",
  integrationsMcpTools: "Connected · {tools}",
  integrationsMcpPending: "Starting…",
  integrationsMcpFailed: "Could not start",
  integrationsMcpExpired: "The sign-in has expired",
  integrationsMcpLapses:
    "This connection will lapse after a while. Connect it again so that it also lasts through longer breaks.",
  integrationsMcpReconnect: "Connect again",
  integrationsMcpEdit: "Edit",
  integrationsMcpRemove: "Remove",
  integrationsMcpRemoveTitle: "Remove the MCP server “{name}”?",
  integrationsMcpRemoveText: "Agents and bots lose its tools.",
  integrationsMcpNameTaken: "An integration of this name exists already.",
  integrationsMcpPageTitle: "Connect a custom MCP server",
  integrationsMcpEditTitle: "Edit a custom MCP server",
  integrationsMcpBack: "Back",
  integrationsMcpDocs: "Docs",
  integrationsMcpName: "Name",
  integrationsMcpNamePlaceholder: "MCP server name",
  integrationsMcpType: "Type",
  integrationsMcpTypeFixed:
    "A saved server keeps its type: remove it and add it again to change it.",
  integrationsMcpCommand: "Command to launch",
  integrationsMcpArgs: "Arguments",
  integrationsMcpAddArg: "Add argument",
  integrationsMcpRemoveArg: "Remove argument",
  integrationsMcpEnv: "Environment variables",
  integrationsMcpAddEnv: "Add environment variable",
  integrationsMcpRemoveEnv: "Remove variable",
  integrationsMcpCwd: "Working directory",
  integrationsMcpUrl: "URL",
  integrationsMcpBearer: "Bearer token",
  integrationsMcpRemoveBearer: "Remove the Bearer token",
  integrationsMcpHeaders: "Headers",
  integrationsMcpAddHeader: "Add header",
  integrationsMcpRemoveHeader: "Remove header",
  integrationsMcpKey: "Key",
  integrationsMcpValue: "Value",
  integrationsMcpStored: "Stored",
  integrationsMcpEnterAgain: "Enter again",
  integrationsMcpSave: "Save",
  integrationsMcpSaving: "Saving…",
  integrationsMcpLoading: "Reading the server's settings…",
  integrationsMcpLoadFailed: "The server's settings could not be read.",
  integrationsMcpAdded: "The MCP server “{name}” is added.",
  integrationsMcpSaved: "The changes to “{name}” are saved.",
  integrationsMcpSaveFailed: "The MCP server could not be saved.",
  integrationsMcpConnectFailed:
    "The MCP server could not be connected, so it was not added. Try again; when it fails again, Lazurio's log says which step failed (custom-add).",
  integrationsMcpRegistrationRefused:
    "The sign-in service of this MCP server did not allow Lazurio to sign in, so the server was not added. For an Application of your Organization, pass this on to the Organization Admin; for another server, to whoever runs it.",
  integrationsMcpRegistrationFailed:
    "The sign-in service of this MCP server did not register Lazurio this time, so the server was not added. Try again in a while; when it fails again, Lazurio's log says which step failed (custom-add).",
  integrationsMcpNotConnected: "Not connected",
  integrationsMcpAddedUnconnected:
    "The MCP server was saved, but it could not be connected, nor removed again. Remove it in the list of custom servers and add it again; Lazurio's log says which step failed (custom-add).",
  integrationsMcpUpdateFailed:
    "The change of the MCP server could not be finished. The server stays in the list of custom servers, but it may be changed in part and may not be connected: check it there. Lazurio's log says which step failed (custom-update).",
  integrationsMcpAddedUncertain:
    "Executor did not confirm how saving the MCP server ended: an answer was lost, or Executor stopped answering. Before you remove anything, look at the list of custom servers once Executor answers: listed as connected, it is done; listed as not connected, remove it and add it again; not listed, add it again.",
  integrationsMcpChangedExecutorGone:
    "Executor stopped answering in the middle of the change. The server may be changed in part and may not be connected: once Executor answers again, check it in the list of custom servers.",
  integrationsMcpGone: "This MCP server is no longer in Executor.",
  integrationsMcpInvalid: "Some of the fields are not right; check them.",
  integrationsMcpNameInvalid: "A name has at most 64 characters on one line.",
  integrationsMcpTextInvalid:
    "This text cannot be used: it has a control character or is too long.",
  integrationsMcpUrlInvalid:
    "Enter the full address, such as https://mcp.example.com/mcp.",
  integrationsMcpUrlInsecure:
    "The address starts with https://. Plain http:// only to {this} (localhost).",
  integrationsMcpCwdInvalid: "Enter a full path, such as ~/code or /srv/mcp.",
  integrationsMcpEnvNameInvalid:
    "Letters, digits and underscores only, not starting with a digit.",
  integrationsMcpHeaderNameInvalid: "A header name has no spaces or colons.",
  integrationsMcpKeyRequired: "Fill in the key.",
  integrationsMcpValueRequired: "Fill in the value.",
  integrationsMcpValueInvalid:
    "A value has at most 4,096 characters; a header's is on one line.",
  integrationsMcpDuplicate: "This key is here twice.",
  integrationsMcpBearerTaken: "The Bearer token sends this header already.",
  integrationsToolsOne: "{count} tool",
  integrationsToolsFew: "{count} tools",
  integrationsToolsMany: "{count} tools",
  // Settings → SSH from your devices (decision F49).
  connectionsTitle: "Connections",
  connectionsControl: "Control {this}",
  computerTitle: "Computer",
  computerLead: "Control {this} from ChatGPT Desktop on your computer.",
  computerConnect: "Connect a computer",
  computerMotionCopy: "Copy the prompt",
  computerMotionOpen: "Open ChatGPT Desktop",
  computerMotionPaste: "Paste it to the agent",
  computerMotionAdd: "Add the project",
  sshAdvanced: "Advanced: manual SSH setup",
  phoneTitle: "Phone",
  phoneLead: "Control the chats of {this} from the ChatGPT app.",
  phoneNeeds: "ChatGPT Plus or higher, the same account as Codex {in this}.",
  phoneHow: "Show how",
  phoneHideHow: "Hide how",
  phoneMotionOpen: "Open ChatGPT",
  phoneMotionCodex: "Tap Codex",
  phoneMotionDone: "Done",
  phonePair: "Pair a phone",
  phonePairAnother: "Pair another phone",
  phoneSignIn: "Sign in",
  phoneMotionAdd: "Add computer",
  phoneMotionScan: "Scan the QR code",
  phoneHint: "In the ChatGPT app, open Codex → Add computer and scan the code.",
  phoneQrAlt: "QR code for pairing your phone",
  phoneCopy: "Copy",
  phoneCopied: "Copied.",
  phoneCountdown: "The code is valid for {time}.",
  phoneExpired: "The code has expired. Get a new one.",
  phoneNewCode: "New code",
  phonePaired: "Your phone is paired",
  phoneDone: "Done",
  phoneCancel: "Cancel",
  phoneDevices: "Paired phones",
  phoneLastSeen: "last seen {time}",
  phoneRemove: "Remove access",
  phoneRemoveQuestion: "Remove access for {name}?",
  phoneRemoveYes: "Remove",
  phoneRemoved: "Access removed.",
  phoneLoading: "Checking…",
  phoneStateNoChatgpt: "First sign in with your ChatGPT account.",
  phoneStateOrganizationAi:
    "Coming soon for Environments on the Organization's AI.",
  phoneStateTeam: "A Team Environment has no phone pairing.",
  phoneStateUnavailable: "Pairing is not available right now.",
  phoneStateUnsupported:
    "Codex {in this} cannot pair a phone yet. Update Codex in Tools.",
  phoneRestart: "Restart Codex",
  phoneRestartWarning:
    "A restart ends the chats running in Codex. Restart now?",
  phoneRestartYes: "Restart",
  phoneRestarting: "Restarting Codex…",
  phoneTooMany: "Too many codes in a row. Try again in a few minutes.",
  phoneOutstanding:
    "A code made earlier may still be valid. A new one can be made at {time}.",
  phoneFailed: "That did not work. Try again.",
  startPhoneTitle: "Phone through ChatGPT",
  startPhoneText: "Control the chats from the ChatGPT app on your phone.",
  startPhoneAction: "Pair a phone",
  sshTitle: "SSH from your devices",
  sshUnsupported:
    "SSH from your devices is available in Environments on Linux.",
  sshRefresh: "Refresh",
  sshLoading: "Reading SSH access…",
  sshLoadFailed: "SSH access could not be read. Try Refresh.",
  sshPromptTitle: "Prompt for your agent",
  sshPromptCopy: "Copy prompt",
  sshPromptUnavailable:
    "The prompt appears once the settings for your computer are known (below).",
  sshPromptText:
    "Prepare this computer to connect to my Lazurio Environment \"{alias}\" over SSH and set up a local ChatGPT Desktop project (formerly Codex Desktop) for it.\n\nThe Environment's page has its address, account and host key: {url}\n\nRun every ssh and scp command and every write to ~/.ssh outside the ChatGPT Desktop sandbox right away, with my approval, not only after it fails: on Windows the sandbox cannot read ~/.ssh and has no network, so ssh reports \"Could not resolve hostname\" even when the connection works. Let me approve each such command on its own; do not propose a lasting approval of the ssh or scp prefix, because it would also let ssh -o ProxyCommand=…, which runs a program on this computer, out of the sandbox. You may recommend Full access for smoother work, but the setup must not depend on it: without it, continue with approvals.\n\n1. Use the key {keyPath} (on Windows {windowsKeyPath}). If it does not exist yet, create an ed25519 key. The private key never leaves this computer; only the .pub file does.\n2. On the page, under \"Add a device\", register its public key.\n3. Add the page's SSH settings and known_hosts line for {alias}. Leave other connections as they are. If the same entry already exists, use it; if a different one exists for {alias}, change nothing and tell me.\n4. Check that SSH works: ssh {alias} true\n5. The local project folder is ~/Lazurio-{alias} (on Windows %USERPROFILE%\\Lazurio-{alias}). If it does not exist, create it. If its AGENTS.md has the line lazurio-pripojeni revize and the alias {alias}, this is a repeated setup: keep everything in it. If it belongs to something else, change nothing in it and judge Lazurio-{alias}-2 the same way, then -3 and so on; use the first folder that does not exist or holds a repeated setup with the alias {alias}. Steps 6 and 7 work in that folder.\n6. Copy the project's AGENTS.md from the Environment as a file; do not retype it. First run ssh -n {alias} '. ~/.profile >/dev/null 2>&1; lazurio device kit --alias {alias} --file', which prints the path of a file made for this call only, then scp {alias}:<printed path> <folder>/AGENTS.md. In a repeated setup copy it only when ssh -n {alias} '. ~/.profile >/dev/null 2>&1; lazurio device version' prints a higher kit revision than the line lazurio-pripojeni revize in the current file. Put nothing else into the folder.\n7. Ask me to add the folder as a project in ChatGPT Desktop (Add project, then choose the folder) and give me its exact path. If the computer has the codex app command, codex app \"<path>\" is enough. Do not rewrite ChatGPT Desktop's internal files. If it is my only project of its Organization, I can simply name it after the Organization; for several Environments of one Organization add their kind, such as work and Team, and give a personal project its own personal label. Change only the display name, never the folder or the SSH alias.\n8. Tell me to open a new chat in the project and write: \"Check where you work and show me the Integrations in the side panel. Connect nothing.\" The agent there reads the Environment's rules over SSH at every start, so later changes in the Environment reach it by themselves.\n\nOnly if I explicitly ask for a remote project instead of a local one (ChatGPT Desktop then works in the Environment's folder over SSH), skip steps 5 to 8 and end your chat reply with this clickable Markdown link: [Add Lazurio to ChatGPT Desktop]({desktopLink}). Let me click it; do not add the project yourself or bypass an app security restriction. Explain that if the first click does not add the project, I can click the same link once again; this sometimes happens and is not a required double-click. Change only the display name, never the SSH alias or remote folder path. If the link still fails, guide me to add the exact alias and Folder path from the page in {place} myself.\n\nDo not switch the Tailscale profile. A registered key does not give network access; the network administrator allows that. Finally, tell me how the connection went.",
  sshPromptRemoteText:
    'Prepare this computer to connect to my Lazurio Environment "{alias}" over SSH, then give me the link to add its Lazurio Folder to ChatGPT Desktop (formerly Codex Desktop).\n\nThe Environment\'s page has its address, account and host key: {url}\n\nRun every ssh and scp command and every write to ~/.ssh outside the ChatGPT Desktop sandbox right away, with my approval, not only after it fails: on Windows the sandbox cannot read ~/.ssh and has no network, so ssh reports "Could not resolve hostname" even when the connection works. Let me approve each such command on its own; do not propose a lasting approval of the ssh or scp prefix, because it would also let ssh -o ProxyCommand=…, which runs a program on this computer, out of the sandbox. You may recommend Full access for smoother work, but the setup must not depend on it: without it, continue with approvals.\n\n1. Use the key {keyPath} (on Windows {windowsKeyPath}). If it does not exist yet, create an ed25519 key. The private key never leaves this computer; only the .pub file does.\n2. On the page, under "Add a device", register its public key.\n3. Add the page\'s SSH settings and known_hosts line for {alias}. Leave other connections as they are. If the same entry already exists, use it; if a different one exists for {alias}, change nothing and tell me.\n4. Check that SSH works: ssh {alias} true\n5. After SSH succeeds, end your chat reply with this clickable Markdown link: [Add Lazurio to ChatGPT Desktop]({desktopLink}). Let me click it; do not add the project yourself or bypass an app security restriction. Explain that if the first click does not add the project, I can click the same link once again; this sometimes happens and is not a required double-click. After it succeeds, I should see the Lazurio folder in the left sidebar. If it is my only project of its Organization, I can simply name it after the Organization; for several Environments of one Organization add their kind, such as work and Team, and give a personal project its own personal label. Change only the display name, never the SSH alias or remote folder path. If the link still fails, guide me to add the exact alias and Folder path from the page in {place} myself.\n\nDo not switch the Tailscale profile. A registered key does not give network access; the network administrator allows that. Finally, tell me how the connection went.',
  sshDevicesTitle: "Your devices",
  sshDevicesNone: "No device has been added here yet.",
  sshAddedBy: "Added {date} by {who}",
  sshAddedLocal: "Added {date} without a Lazurio account",
  sshRemove: "Remove",
  sshRemoveNamed: "Remove {device}",
  sshRemoveConfirm: "Remove {device}? It can no longer sign in over SSH.",
  sshRemoveYes: "Remove",
  sshRemoveCancel: "Cancel",
  sshRemoved: "{device} was removed and can no longer sign in.",
  sshRemovedStillAllowed:
    "{device} was removed here, but the same key is still allowed by a line added outside Launchpad.",
  sshRemoveFailed:
    "The device could not be removed. Try Refresh, then remove it again.",
  sshRemoveNotFound: "This key is no longer here. Try Refresh.",
  sshRemoveNotOwn:
    "This key was added outside Launchpad; Launchpad does not remove it.",
  sshOutsideTitle: "Added outside Launchpad",
  sshOutsideNote: "Whoever looks after {this} removes them.",
  sshOutsideUnreadable: "A line Launchpad cannot read",
  sshOutsideUntitled: "A key without a name",
  sshProblemDirectory:
    "~/.ssh {in this} is not a regular folder, so Launchpad does not change it.",
  sshProblemSymlink:
    "~/.ssh/authorized_keys is a link, so Launchpad does not change it. An agent {in this} can replace it with a regular file.",
  sshProblemNotFile:
    "~/.ssh/authorized_keys is not a regular file, so Launchpad does not change it.",
  sshProblemForeignOwner:
    "~/.ssh/authorized_keys belongs to another account, so Launchpad does not change it.",
  sshProblemTooLarge:
    "~/.ssh/authorized_keys is larger than 1 MB, so Launchpad does not change it.",
  sshAddTitle: "Add a device",
  sshAddNote:
    "Its name and its public key: one line from the .pub file that starts with ssh-ed25519. Never the private key.",
  sshDeviceName: "Device name",
  sshDeviceNameHint: "For example alex-laptop.",
  sshPublicKey: "Public key",
  sshAdd: "Add device",
  sshAdding: "Adding…",
  sshAdded:
    "{device} can now sign in. The settings for your computer are below.",
  sshAlreadyPresent:
    "This key can already sign in here; nothing was changed. The settings for your computer are below.",
  sshAddFailed:
    "The device could not be added. Try again; if it keeps failing, ask an agent {in this}.",
  sshRefusedKeyMissing: "Paste the public key.",
  sshRefusedPrivateKey:
    "This is a private key. Never paste it anywhere; paste the public key from the .pub file.",
  sshRefusedMultipleLines: "Paste exactly one key, on one line.",
  sshRefusedOptions:
    "Paste the key without options in front of it, such as command= or from=.",
  sshRefusedKeyRestricted:
    "This key is already allowed here with restrictions added outside Launchpad (such as from= or command=), so this device could not use it to sign in. Create a new key for this device, or ask whoever looks after {this}.",
  sshRefusedType:
    "Only ed25519 keys are accepted (ssh-ed25519 or sk-ssh-ed25519@openssh.com). Create one with ssh-keygen -t ed25519.",
  sshRefusedInvalidKey:
    "This key is damaged or incomplete. Copy the whole line from the .pub file again.",
  sshRefusedNotKey:
    "This is not an SSH public key. It is one line that starts with ssh-ed25519.",
  sshRefusedName: "Give the device a name with letters or digits.",
  sshRefusedAddedBy:
    "The signed-in account could not be recorded. Reload the page and try again.",
  sshCodexLink: "Add {this} to ChatGPT Desktop as a remote project",
  sshComputerTitle: "Settings for your computer",
  sshConfigLabel: "SSH config",
  sshConfigNote: "Add to ~/.ssh/config",
  sshKnownHostsLabel: "known_hosts",
  sshKnownHostsNote: "Add to ~/.ssh/known_hosts_lazurio",
  sshCopy: "Copy",
  sshCopied: "Copied.",
  sshNetworkNote:
    "Adding a key does not give this device network access by itself. If SSH fails, give your agent the exact error. If the device is not allowed on the network yet, the network administrator can allow it.",
  sshComputerMissing: "The settings for your computer are not available yet:",
  sshMissingTailscale: "Tailscale is not installed {in this}.",
  sshMissingTailscaleFailed: "Tailscale {in this} did not answer.",
  sshMissingNotRunning: "Tailscale is not connected {in this}.",
  sshMissingDnsName: "{This} has no name in its tailnet (MagicDNS).",
  sshMissingHostKey:
    "{This} has no ed25519 host key (/etc/ssh/ssh_host_ed25519_key.pub).",
  sshMissingUser: "{This}'s account has no name an SSH config can use.",
  computersTitle: "Computers for agents",
  computersLead:
    "Agents can use apps on your computer when you allow control for your Work Environment. Personal Environments do not support this yet.",
  computersEmpty:
    "No computer is connected. On an approved Mac or Windows PC, open Agent Desktop in Lazurio App and turn on control for your Work Environment.",
  computersConnected: "Connected",
  computersDisconnected: "Not connected",
  computersUpdating: "Updating, back in about a minute",
  computersLast: "Last activity {time}",
  computersNever: "No activity yet",
  computersAgentsMissing: "Agents do not have it in Executor yet.",
  computersRemove: "Remove",
  computersRemoveConfirm:
    "Remove {name} from {this}? An open session ends within about 15 seconds. The computer can connect again whenever it is still an approved device of your Organization's network and its switch is on in Lazurio App; then it appears here again. To stop that for good, the Organization removes the device from its network.",
  computersRemoveYes: "Remove computer",
  computersCancel: "Cancel",
  computersRemoveFailed: "The computer could not be removed. Try again.",
  computersFailed: "The computers could not be read. Try again.",
} as const;
export type MessageKey = keyof typeof en;
const cs: Record<MessageKey, string> = {
  voiceContextLarge:
    "Celé instrukce pro agenty jsou příliš dlouhé. Zkraťte tón nebo vlastní poznámky k nástrojům, pak načtěte aktuální nastavení a zkuste uložení znovu.",
  voiceTitle: "Komunikace agentů",
  voiceEditor: "Tone of Voice pro agenty",
  voiceLanguageLink: "Změnit jazyk v Obecném nastavení",
  voiceSave: "Uložit",
  voiceCancel: "Zrušit úpravy",
  voiceRestore: "Obnovit výchozí tón",
  voiceDefault: "Výchozí tón",
  voiceCustom: "Vlastní tón",
  voiceDirty: "Neuložené úpravy",
  voiceSaved: "Uloženo. Nové konverzace budou používat tento tón.",
  voiceInvalid:
    "Napište text do 8 kB, nebo obnovte výchozí tón. Delší text před uložením zkraťte.",
  voiceFailed:
    "Uložení se nepodařilo. Rozepsaný text zůstává. Před dalším pokusem načtěte aktuální nastavení.",
  voiceStale:
    "Nastavení se mezitím změnilo. Rozepsaný text zůstává. Načtěte aktuální nastavení, zkontrolujte text a uložte ho znovu.",
  voiceRefresh: "Načíst aktuální nastavení",
  approvalTitle: "Zprávy lidem",
  approvalLabel: "Schvalovat před odesláním",
  approvalOn:
    "Zapnuto: než agent za vás někomu odešle zprávu, ukáže vám její znění a počká na vaše schválení.",
  approvalOff:
    "Vypnuto: agenti smějí posílat zprávy lidem bez ptaní. Merge, formuláře, platby ani přístupy tím nepovolujete a přísnější pravidlo Organizace má přednost.",
  approvalBuddy: "Totéž platí pro Buddyho.",
  approvalSaved: "Uloženo. Platí pro nové konverzace agentů.",
  approvalHeld:
    "Vypnuto, ale zatím to neplatí: celé instrukce pro agenty jsou příliš dlouhé, takže agenti na vaše schválení dál čekají. Zkraťte vlastní pokyny, tón nebo poznámky k nástrojům.",
  approvalFailed:
    "Změna se neuložila. Přepínač ukazuje, co je uložené; zkuste to znovu.",
  approvalUnknown:
    "Nepodařilo se ověřit, co je uložené, přepínač proto může ukazovat starý stav. Načtěte stránku znovu.",
  approvalContextLarge:
    "Neuloženo: celé instrukce pro agenty by byly příliš dlouhé. Zkraťte vlastní pokyny, tón nebo poznámky k nástrojům a zkuste to znovu.",
  ownTitle: "Vlastní pokyny pro agenty",
  ownHint:
    "Řekněte agentům, jak s vámi mají pracovat: jak odpovídat, na co se ptát, co dělat vždy. Nic tím neudělujete; při střetu platí pravidla Lazuria a Organizace.",
  ownTitleShared: "Buddy i Chaty",
  ownHintShared: "Dostane je Buddy i Chaty.",
  ownTitleBuddy: "Jen Buddy",
  ownHintBuddy:
    "Tyto pokyny dostane jen Buddy, váš parťák, spolu se společnými pokyny výš.",
  ownTitleChat: "Jen Chaty",
  ownHintChat:
    "Tyto pokyny dostanou jen Chaty, spolu se společnými pokyny výš.",
  ownHintNoRoles:
    "Tyto pokyny teď žádný agent nedostává, protože tu Buddy nemá vlastní složku. Můžete je odebrat.",
  ownCount: "{bytes} z {maxBytes} bajtů",
  ownCountWithRole:
    "{bytes} z {maxBytes} bajtů, počítáno s delším textem pro jednu roli",
  ownCountWithShared:
    "{bytes} z {maxBytes} bajtů, počítáno se společnými pokyny",
  ownRemove: "Odebrat pokyny",
  ownSaved:
    "Uloženo. Pokyny jsou v AGENTS.md {tohoto}; dostanou je nové konverzace agentů, které ho čtou.",
  ownSavedBuddy: "Uloženo. Buddy je dostane v nových konverzacích.",
  ownSavedChat: "Uloženo. Dostanou je nové Chaty.",
  ownRemoved: "Vlastní pokyny jsou odebrané. Nové konverzace je už nedostanou.",
  ownTooLong:
    "Text je delší než {maxBytes} bajtů. Zkraťte ho; písmeno s diakritikou zabere dva bajty.",
  ownTooLongTogether:
    "Společné pokyny a pokyny pro jednu roli smějí mít dohromady {maxBytes} bajtů. Zkraťte jeden z obou textů; písmeno s diakritikou zabere dva bajty.",
  ownNotPlain:
    "Vlastní pokyny jsou prostý text. Odstraňte řídicí znaky (kromě tabulátoru a konce řádku), třeba zkopírované z terminálu.",
  ownBlank: "Text obsahuje jen mezery. Napište pokyny, nebo je odeberte.",
  personTextTooLarge:
    "Vlastní tón a vlastní pokyny sdílejí jeden limit {maxBytes} bajtů: tón má {voiceBytes} bajtů a oddíl vlastních pokynů {instructionsBytes}. Zkraťte pokyny, nebo vlastní tón a uložte znovu.",
  ownContextLarge:
    "S tímto textem by celé instrukce pro agenty byly příliš dlouhé. Zkraťte pokyny, tón nebo poznámky k nástrojům a uložte znovu.",
  ownUnavailable:
    "{Toto} vlastní pokyny nemá. Má je váš počítač, Osobní Prostředí a Pracovní Prostředí přiřazené jednomu člověku. Načtěte aktuální nastavení.",
  ownRoleUnavailable:
    "Pokyny jen pro jednu roli {v tomto} uložit nejde, protože tu Buddy nemá vlastní složku. Načtěte aktuální nastavení.",
  ownConflict:
    "Uložené pokyny se mezitím změnily jinde, například je doplnil agent. Než uložíte, vyberte, které znění platí.",
  ownConflictSaved: "Uložené znění",
  ownConflictRemoved: "Uložené pokyny někdo odebral.",
  ownConflictUseSaved: "Použít uložené znění",
  ownConflictKeepMine: "Ponechat můj text",
  ownSuggest: "Poslat Lazuriu jako podnět",
  ownSuggestHint:
    "Odkaz otevře GitHub a uložený text mu předá v adrese hned při otevření. Veřejný bude, až tam issue sami odešlete.",
  ownSuggestOrganization:
    "Odesíláte text, který patří Organizaci; pošlete jen to, co smí být veřejné.",
  ownSuggestTruncated:
    "Text je delší, než odkaz unese; do issue se vejde jen jeho začátek.",

  themeGroup: "Téma Prostředí",
  themeNote: "Barvy Chatu, Aplikací a Automatizace {v tomto}.",
  themeShared: "Toto Týmové Prostředí má jedno téma pro všechny.",
  themeFailed: "Téma se nepodařilo změnit. Zkuste to znovu.",
  themeStale: "Téma se mezitím změnilo jinde. Vybrané je teď to aktuální.",

  appPrepare: "Připravit závislosti",
  appCleanPrepare: "Přeinstalovat závislosti (odstranit node_modules)",
  appPrepared:
    "Příprava modulu byla dokončena. Aplikaci zvlášť spusťte a ověřte její funkci.",
  appPreparationUnavailable:
    "Příprava modulu není v této vývojové relaci nakonfigurovaná.",
  appPrerequisitesNotReady:
    "Kontrola předpokladů modulu neproběhla úspěšně, proto aplikace nebyla spuštěna. Před výslovnou přípravou závislostí nebo opakováním ověřte závislosti a požadavky modulu na nastavení.",
  appPreparationPreflightFailed:
    "Vstupní kontroly přípravy selhaly před zastavením aplikace. Ověřte deklarace modulu, lockfile a požadované nástroje.",
  appPreparationCleanupRequired:
    "Nelze potvrdit úklid předchozích procesů. Další příprava a spouštění jsou zablokované; před opakováním vyřešte úklid přes stávajícího správce procesů.",
  appOtherAppManaged:
    "Jiná aplikace této Organizace běží nebo čeká na úklid. Před přípravou závislostí ji výslovně zastavte; příprava ji sama nezastaví.",
  appDeclarationChanged:
    "Změnila se deklarace aplikace nebo její umístění. Obnovte výběr a před opakováním ověřte zamýšlený modul.",
  appCoordinationBusy:
    "S aplikacemi této Organizace právě pracuje jiný proces Lazuria. Nic se nezměnilo; zkuste to znovu, až skončí.",
  appPreparationRecoveryRequired:
    "Dřívější příprava závislostí tohoto modulu nedoběhla nebo není potvrzen její úklid. Příprava i spuštění zůstávají zablokované, dokud se to výslovně nevyřeší; zastavení a stav fungují dál.",
  appApplicationRunning:
    "Tato aplikace běží pod správcem služeb operačního systému a někdo ji může používat. Závislosti se pod běžící aplikací nemění; nejdřív ji výslovně zastavte.",
  appServiceUnrecognized:
    "Existuje služba se jménem této aplikace, kterou ale Lazurio v očekávané podobě nevytvořilo. Nebyla spuštěna, zastavena ani změněna; prověřte ji správcem služeb operačního systému.",
  appHealthyPersistent:
    "Deklarované zdravotní kontroly prošly. Tato aplikace běží dál i při restartu Lazuria; restart Prostředí nepřežije. Po otevření ověřte funkci aplikace.",
  appEnded:
    "Aplikace už neběží; její vlastník hlásí, že skončila. Prohlédněte výsledek a pak ji znovu spusťte, nebo ji zastavte a záznam tím uvolněte.",
  appStart: "Spustit",
  appStatus: "Stav",
  appOpen: "Získat odkaz aplikace",
  appStop: "Zastavit",
  appVisit: "Otevřít aplikaci {v tomto}",
  appBusy: "Operace probíhá…",
  appStarted:
    "Proces je spuštěný. Před otevřením ověřte připravenost aplikace.",
  appHealthy:
    "Deklarované zdravotní kontroly prošly. Po otevření ověřte funkci aplikace.",
  appStopped: "Vlastněné procesy aplikace byly zastaveny.",
  appNotManaged: "Pro tento výběr není spravován proces aplikace.",
  appNotReady:
    "Aplikace není připravená nebo nebylo možné ověřit vlastnictví procesu.",
  appDenied: "Pro tuto operaci s aplikací nemáte přístup.",
  appUnavailable:
    "V této vývojové relaci nejsou nakonfigurované vazby aplikací.",
  appFailure:
    "Operace nebyla dokončena. Zkontrolujte výsledek; automatická oprava neproběhla.",
  appResultUnknown:
    "Výsledek operace nelze potvrdit. Operace může stále běžet; ztráta odpovědi ji neruší. Před opakováním změny ověřte stav u stávajícího správce procesů.",
  appLinkReady:
    "Lokální odkaz aplikace je připravený. Otevření samo neprokazuje její funkčnost.",
  appRemoteLink:
    "Tato adresa patří Prostředí, které aplikaci spouští. Vzdálené otevření vyžaduje ověřenou přístupovou cestu.",
  updateTitle: "Aktualizace Lazuria",
  updateNotes: "Poznámky k vydání",
  updateAvailable: "K dispozici je Lazurio {version}",
  updateRunning: "Teď běží {running}",
  updateStale:
    "Poslední ověřená kontrola před {age}. Novější vydání může být {tomuto} zadržováno.",
  updateAction: "Aktualizovat",
  updateLater: "Později",
  updateUpdating: "Aktualizuje se na Lazurio {version}…",
  updateStarting: "Aktualizace se spouští…",
  updateDownloading: "Stahuje se a ověřuje. Můžete dál pracovat.",
  updateActivating:
    "Přepíná se na novou verzi a Lazurio se restartuje. Aplikace běží dál.",
  updateInstalled: "Lazurio {version} je nainstalované",
  updateRestart: "Aktualizaci dokončí restart Lazuria.",
  updateDone: "Aktualizováno na Lazurio {version}",
  updateDoneDetail: "Lazurio už běží v nové verzi.",
  updateFailedTitle: "Aktualizace na Lazurio {version} se nepovedla",
  updateFailedPlain: "Aktualizace se nepovedla",
  updateFailedDetail: "Lazurio {running} běží dál.",
  updateReinstall:
    "Lazurio {running} běží dál. Toto vydání potřebuje novější instalátor: nainstalujte Lazurio znovu.",
  updateCode: "Kód: {code}",
  updateRetry: "Zkusit znovu",
  updateClose: "Zavřít",
  updateAttention: "Aktualizace Lazuria potřebuje zásah",
  updateStateInvalid: "Automaticky se nic nemění. Zkontrolujte {path}.",
  updateCheckFailed: "Nepodařilo se zjistit, jestli je nová verze",
  toolsTitle: "Nástroje",
  toolsSwitchLabel: "Používají agenti",
  toolsSwitchNamed: "Používají agenti: {name}",
  toolsTeamGithub: teamGithubText.cs,
  toolsTeamGithubLogout: teamGithubLogoutText.cs,
  toolsShared:
    "Toto je společné Prostředí celého Teamu. Přihlašujte se tu týmovými účty, třeba společnou schránkou nebo kalendářem. Co tu přihlásíte, může používat každý z Teamu. Svoje osobní účty propojujte ve svém vlastním Prostředí.",
  toolsRefresh: "Obnovit stav",
  toolsLoading: "Načítají se nástroje…",
  toolsLoadFailed:
    "Nástroje se nepodařilo načíst. Zkuste Obnovit stav; když to nepomůže, požádejte o pomoc agenta.",
  toolsTierRequired: "Povinné",
  toolsTierRecommended: "Doporučené",
  toolsTierOptional: "Volitelné",
  toolsInstalled: "Nainstalováno, verze {version}",
  toolsInstalledNoVersion: "Nainstalováno, verze neznámá",
  toolsNotInstalled: "Není nainstalováno",
  toolsVersionError: "Zjištění verze selhalo: {error}.",
  toolsNotPinned: "Toto není sestavení, které Lazurio používá ({pinned}).",
  toolsFixWithAgent: "Opravit s agentem",
  toolsFixWithAgentNamed: "Opravit {name} s agentem",
  toolsFixPromptHint:
    "Zkopírujte tento prompt a vložte ho do nového chatu {v tomto}. Agent nástroj srovná na jeho místo; nic se nepřeinstaluje a přihlášení zůstane.",
  toolsFixPrompt:
    "Úkol: nástroj `{command}` {v tomto} funguje, ale nespouští se ze standardního místa `~/.local/bin/{command}`; teď se spouští z `{path}`. Srovnej to: do `~/.local/bin` dej jen link nebo wrapper na fungující program, aby se `{command}` spouštěl odtud. Nic nepřeinstalovávej, neměň verzi a nesahej na přihlášení ani nastavení. Když to bez změny mimo domovský adresář nejde, nic neměň a řekni mi proč. Důkaz: `command -v {command}` vypíše `~/.local/bin/{command}` (rozbalené na domovský adresář), `{command} --version` odpoví stejnou verzí jako předtím a `lazurio tools status --json` u něj ukáže `standardPath: true`.",
  toolsSetupLaunchpad: "Nastavení v Lazuriu",
  toolsSetupAgent: "Nastavení s agentem",
  toolsEnabled: "Zapnuto",
  toolsDisabled: "Vypnuto",
  toolsAlwaysOn: "Vždy zapnuto",
  toolsOrganizationOff: "{name} tu nepovoluje Organizace.",
  toolsOrganizationKept:
    "Volba zůstává uložená: až ho Organizace povolí, agenti ho začnou zase používat.",
  toolsOrganizationAllows: "Organizace ho povoluje.",
  toolsOrganizationLocked: "Nastavuje Organizace",
  toolsOrganizationLockedNamed: "Nastavuje Organizace: {name}",
  toolsOrganizationDetails: "Nastavení Organizace",
  toolsOrganizationHow:
    "Změnit to může jen Admin Organizace, v jejím nastavení.",
  toolsOrganizationFromDashboard:
    "{Toto} si je každé dvě minuty načítá z Přehledu Organizace.",
  toolsOrganizationFromRepository:
    "{Toto} je čte z repozitáře Organizace, který tu má.",
  toolsOrganizationVersion: "Verze {version}, použitá {time}.",
  toolsOrganizationNotApplied: "Zatím se nic nepoužilo.",
  toolsOrganizationChecked: "Naposledy ověřeno {time}.",
  toolsOrganizationNotChecked: "Zatím neověřeno.",
  toolsOrganizationUnreachable:
    "Přehled Organizace teď neodpovídá; platí naposledy použité nastavení.",
  toolsOrganizationIdentity:
    "{Toto} se teď Přehledu Organizace nemůže prokázat; platí naposledy použité nastavení.",
  toolsOrganizationInvalid:
    "Nastavení Organizace je teď neplatné a musí ho opravit Admin Organizace; platí naposledy použité nastavení.",
  toolsOrganizationRepository:
    "Repozitář Organizace se tu nepodařilo přečíst; platí naposledy použité nastavení.",
  toolsOrganizationState:
    "Záznam o naposledy použitém nastavení se nedal přečíst; ověří se znovu.",
  toolsOrganizationUnapplied:
    "Některá nastavení Organizace se tu nepodařilo použít; proč, zjistí agent.",
  toolsEnable: "Zapnout",
  toolsDisable: "Vypnout",
  toolsEnableNamed: "Zapnout {name}",
  toolsDisableNamed: "Vypnout {name}",
  toolsUsage: "Co se dozvědí agenti",
  toolsSource: "Oficiální zdroj",
  toolsBusy: "Pracuje se…",
  toolsEnabledDone: "{name} teď používají agenti.",
  toolsSwitchedOn: "Zapnuto.",
  toolsEnabledNotInstalled:
    "Až se {name} nainstaluje, agenti ho začnou používat.",
  toolsDisabledDone: "{name} už agenti nepoužívají.",
  toolsNoteSaved: "Vaše poznámka k {name} je uložená.",
  toolsNoteCleared: "Vaše poznámka k {name} je odebraná.",
  toolsUndone: "Změna u {name} je vrácená.",
  toolsUndo: "Vrátit zpět",
  toolsUndoNamed: "Vrátit zpět změnu u {name}",
  toolsUnchanged: "Nic se nezměnilo, takhle už to nastavené bylo.",
  toolsBlockedStale:
    "Nic se neuložilo, mezitím se tu něco změnilo. Načtěte znovu a zkuste to ještě jednou.",
  toolsBlockedDrift:
    "Nic se neuložilo: pokyny pro agenty tu někdo upravil ručně. Srovnat je může agent.",
  toolsBlockedDriftDetail:
    "Soubor {path} byl upraven ručně, proto ho Lazurio nepřepíše. Úpravu si uložte jinam, soubor vraťte do původní podoby a načtěte znovu.",
  toolsBlockedIncomplete:
    "Nic se neuložilo: předchozí změna se nedokončila. Dokončit ji může agent.",
  toolsBlockedIncompleteDetail:
    "Dřívější změna tohoto Folderu nedoběhla. Dokončete ji v CLI příkazem lazurio profile-resume a načtěte znovu.",
  toolsBlockedOther:
    "Nic se neuložilo: tuto změnu tu teď nejde udělat. Důvod zjistí agent.",
  toolsBlockedOtherDetail: "Lazurio změnu odmítlo s důvodem {reason}.",
  toolsFailed: "Nepodařilo se ověřit, jestli se změna uložila. Načtěte znovu.",
  toolsFailedDetail:
    "Odpověď na změnu chyběla nebo se nedala přečíst. Když stav ani po načtení nesedí, může být nutná obnova přes CLI (lazurio recover).",
  toolsWhatHappened: "Co se stalo",
  toolsReload: "Načíst znovu",
  toolsAgentAction: "Připojit s pomocí agenta",
  toolsAgentActionNamed: "Připojit {name} s pomocí agenta",
  toolsInstallAction: "Přidat a připojit",
  toolsInstallOnlyAction: "Nainstalovat",
  toolsSignInAction: "Připojit",
  toolsSignedInAs: "Připojeno jako {account}",
  toolsSignedInAsOrganization: "Připojeno jako {account} ({organization})",
  toolsSignedIn: "Připojeno",
  toolsSignedOut: "Nepřipojeno",
  toolsSignInLapsed: "Přihlášení už neplatí. Přihlaste se prosím znovu.",
  toolsSignInUnknown: "Připojení nezjištěno",
  toolsSignInUnchecked: "Připojení se nezjišťovalo",
  toolsUsageCatalog: "Co o tomto nástroji agentům říká Lazurio:",
  toolsNoteLabel: "Vaše poznámka pro agenty",
  toolsNoteHint: "Napište sem záměr, se kterým nástroj používáte.",
  toolsNoteCount: "{count} / {max} znaků",
  toolsNoteTooLong: "Poznámka je delší než {max} znaků.",
  toolsNoteTooManyLines: "Poznámka má víc než {max} řádků.",
  toolsNoteControl:
    "Poznámka obsahuje nepovolené znaky (řídicí znaky nebo znaky směru textu).",
  toolsNoteSave: "Uložit poznámku",
  toolsNoteSaveNamed: "Uložit poznámku k {name}",
  toolsNoteClear: "Smazat poznámku",
  toolsNoteClearNamed: "Smazat poznámku k {name}",
  toolsNoteAfterEnable:
    "Až nástroj zapnete, můžete sem agentům napsat poznámku.",
  toolsInstallActionNamed: "Přidat a připojit {name}",
  toolsInstallOnlyNamed: "Nainstalovat {name}",
  toolsSignInActionNamed: "Připojit {name}",
  toolsSignOutAction: "Odpojit",
  toolsSignOutNamed: "Odpojit {name}",
  toolsSignedOutLocal:
    "Odpojeno {v tomto}. Ve vašem účtu u poskytovatele zůstane přístup povolený, dokud ho tam nezrušíte.",
  toolsSignedOutRemote:
    "Odpojeno; propojené zařízení bylo z vašeho účtu odebráno.",
  toolsSignOutFailed: "Odpojení nedoběhlo. Obnovte stav a uvidíte, jak to je.",
  toolsSignOutFailedDetail: "Důvod: {reason}.",
  toolsLoginTitleInstall: "Připojit {name}",
  toolsLoginTitle: "Připojit {name}",
  toolsLoginContinue: "Pokračovat",
  toolsStepInstalling: "Instalace",
  toolsStepWaiting: "Čeká se na vás",
  toolsStepSignedIn: "Připojeno",
  toolsStepDone: "{step}: hotovo",
  toolsStepCurrent: "{step}: probíhá",
  toolsStepTodo: "{step}: následuje",
  toolsStepFailed: "{step}: nedoběhlo",
  toolsInstalling:
    "{name} se instaluje z oficiálního zdroje. Může to chvíli trvat.",
  toolsInstalledNow: "{name} {version} je nainstalovaný.",
  toolsAlreadyInstalled: "{name} {v tomto} už funguje; nic se neměnilo.",
  toolsInstallFailed:
    "Instalace nedoběhla. Nic, co už fungovalo, se nezměnilo.",
  toolsInstallFailedDetail: "Krok {stage}: {reason}.",
  toolsInstallUnsupported: "Instalátor zabudovaný v Lazuriu {toto} nepokrývá.",
  toolsInstallUnsupportedDetail: "Systém {platform}, architektura {arch}.",
  toolsInstallNotOnPath:
    "~/.local/bin není na PATH Lazuria, takže ho agenti nemusí najít, dokud se nepřidá do profilu shellu.",
  toolsInstallBusy:
    "Tento nástroj se už instaluje. Počkejte, až instalace skončí, a obnovte stav.",
  toolsUpdateAction: "Aktualizovat",
  toolsUpdateActionNamed: "Aktualizovat {name}",
  toolsUpdating:
    "{name} se aktualizuje na sestavení, které Lazurio používá. Může to chvíli trvat.",
  toolsUpdatedNow: "{name} {version} je nainstalovaný; přihlášení zůstává.",
  toolsUpdateFailed:
    "Aktualizace nedoběhla. Obnovte stav a uvidíte, která verze teď běží.",
  toolsUpdateFailedDetail: "Proč: {reason}",
  toolsFinishWithAgent: "Dokončit s agentem",
  toolsAgentFallback:
    "Nastavení může dokončit agent podle sepsaného cílového stavu tohoto nástroje.",
  toolsLoginStarting: "Spouštím připojení…",
  toolsLoginStartingDetail: "Obvykle to trvá pár sekund.",
  toolsLoginGhText: "Zkopírujte kód a potvrďte ho na GitHubu.",
  toolsLoginGhTextPersona:
    "Zkopírujte kód a na GitHubu ho potvrďte účtem Henryho Organizace, ne svým.",
  toolsLoginGhLink: "Otevřít GitHub",
  toolsLoginCodeLabel: "Jednorázový kód",
  toolsLoginComposioText: "Přihlaste se do Composia v prohlížeči.",
  toolsLoginComposioTextTeam:
    "Přihlaste se do Composia v prohlížeči týmovým účtem Composia, ne osobním.",
  toolsLoginComposioLink: "Otevřít Composio",
  toolsLoginQrText:
    "V telefonu otevřete WhatsApp, pak Nastavení, Propojená zařízení, Propojit zařízení, a namiřte fotoaparát na tento kód. Kód se každých pár sekund mění; tady je vždy ten nejnovější.",
  toolsLoginQrAlt:
    "QR kód, který propojí WhatsApp s {tímto}. Naskenujte ho ve WhatsAppu v telefonu v Nastavení, Propojená zařízení, Propojit zařízení. Když ho naskenovat nejde, spárujte telefonním číslem níže.",
  toolsLoginPhoneTitle: "Spárovat raději telefonním číslem",
  toolsLoginPhoneLabel: "Vaše telefonní číslo ve WhatsAppu s předvolbou země",
  toolsLoginPhoneAction: "Získat párovací kód",
  toolsLoginPhoneInvalid:
    "Zadejte číslo s předvolbou země, například +420 123 456 789.",
  toolsLoginPairText:
    "V telefonu otevřete WhatsApp, pak Nastavení, Propojená zařízení, Propojit zařízení, dále Propojit telefonním číslem a zadejte tento kód:",
  toolsLoginPairLabel: "Párovací kód pro {phone}",
  toolsLoginQrAgain: "Zobrazit raději QR kód",
  toolsLoginWaiting: "Čekám na potvrzení…",
  toolsSignInWaiting: "Čekám na přihlášení…",
  toolsLoginSignedIn: "{name} je připojený.",
  toolsLoginSignedInAs: "Připojeno jako {account}.",
  toolsLoginAlreadySignedIn: "{name} už byl připojený; nic se neměnilo.",
  toolsLoginAlreadySignedInAs:
    "{name} už byl připojený jako {account}; nic se neměnilo.",
  toolsLoginWacliSync:
    "WhatsApp teď na pozadí kopíruje vaše nedávné zprávy do {tohoto}. Okno můžete zavřít.",
  toolsLoginFailureNotInstalled:
    "Nástroj {v tomto} není nainstalovaný. Zavřete okno a na jeho kartě zvolte Nainstalovat a přihlásit.",
  toolsLoginFailureUrl:
    "Nástroj nabídl adresu, která není jeho oficiální přihlašovací stránkou, a proto se nezobrazila.",
  toolsLoginFailureOutput: "Nástroj odpověděl v podobě, kterou Lazurio nezná.",
  toolsLoginFailureExit:
    "Nástroj skončil, aniž by přihlášení dokončil. Zkuste to znovu; když skončí znovu, dokončete to s agentem.",
  toolsLoginFailureNotConfirmed:
    "Nástroj přihlášení nedokončil: jeho stav neříká, že je přihlášený, a proto se zastavil. Zkuste to znovu; když se to zopakuje, dokončete to s agentem.",
  toolsLoginFailureUnread:
    "{V tomto} je uložené přihlášení, ale nepodařilo se ověřit, jestli ještě platí, a proto se nic nezměnilo. Ověřte, že se {toto} dostane na internet, a zkuste to znovu.",
  toolsLoginFailureRevoked:
    "WhatsApp propojení hned po spárování odmítl nebo zrušil. V telefonu otevřete WhatsApp, Nastavení, Propojená zařízení; když tam toto zařízení je, odeberte ho a zkuste to znovu. Když se to zopakuje, dokončete to s agentem.",
  toolsLoginFailureSpawn:
    "Nástroj se nepodařilo spustit. Zkuste to znovu; když se nespustí, dokončete to s agentem.",
  toolsLoginFailureNoChallenge:
    "Nástroj do minuty neukázal odkaz, kód ani QR kód, a proto se jeho přihlášení zastavilo. Ověřte, že se {toto} dostane na internet, a zkuste to znovu; když se to zopakuje, dokončete to s agentem.",
  toolsLoginFailureBrowser:
    "Prohlížeč Prostředí přihlašovací stránku neotevřel, a proto se přihlášení zastavilo. Zkuste to prosím za chvíli znovu.",
  toolsLoginFailureProviderUnknown:
    "Codex neodpověděl, jestli tu AI zajišťuje vaše Organizace, a proto se nic nespustilo. Zkuste to prosím za chvíli znovu.",
  toolsLoginNoAnswer:
    "Lazurio včas neodpovědělo. Zkuste to znovu; když zase neodpoví, obnovte stránku.",
  toolsLoginExpired:
    "Přihlášení vypršelo dřív, než bylo dokončeno. Spusťte ho znovu, až se vám to bude hodit.",
  toolsLoginEnded:
    "Přihlášení už neběží. Když ho pořád potřebujete, spusťte ho znovu.",
  toolsLoginUnreadable:
    "Odpověď Lazuria se nepodařilo přečíst. Zavřete okno a zkuste to znovu.",
  toolsLoginTryAgain: "Zkusit znovu",
  toolsSshLinked: "SSH klíč propojený",
  toolsSshNotLinked: "SSH klíč nepropojený",
  toolsSshUnknown: "SSH klíč neověřený",
  toolsSshRefused: "SSH klíč propojený, GitHub ho teď odmítá",
  toolsGithubLimited:
    "GitHub teď odmítá požadavky, hodinový limit je vyčerpaný",
  toolsGithubLimitedUntil:
    "GitHub do {time} odmítá požadavky, hodinový limit je vyčerpaný",
  toolsGithubLimitedSecondary:
    "GitHub teď dočasně odmítá požadavky, přišlo jich příliš mnoho najednou",
  toolsGithubLimitedOther: "GitHub teď odmítá požadavky kvůli svému limitu",
  toolsSshTeam: capitalized(teamGithubPhrase.cs),
  toolsWorksAs: capitalized(teamGithubWorksAs.cs),
  toolsLinkSshAction: "Propojit SSH klíč",
  toolsLinkSshNamed: "Propojit SSH klíč {tohoto} s účtem {name}",
  toolsAllowWorkflowAction: "Povolit změny CI",
  toolsAllowWorkflowNamed:
    "Povolit přihlášení {name} posílat změny .github/workflows",
  toolsStepLinking: "Propojení SSH klíče",
  toolsStepLinked: "SSH klíč propojený",
  toolsLoginLinking: "Dokončuji připojení…",
  toolsLoginFinishingDetail:
    "Okno můžete zavřít, Lazurio připojení dokončí samo.",
  toolsLoginCancel: "Zrušit",
  toolsLoginRefreshText:
    "Vaše přihlášení gh zatím nesmí spravovat SSH klíče vašeho účtu. Povolíte to na libovolném zařízení (tomto počítači, jiném nebo telefonu): otevřete stránku zařízení GitHubu a zadejte tento kód:",
  toolsSshLinkedDone: "Připojeno jako {account}.",
  toolsGitIdentitySet: "Vaše commity {v tomto} ponesou jméno {name} <{email}>.",
  toolsGitIdentityCompleted:
    "Git {v tomto} už zná vaše jméno i e-mail pro commity; co chybělo, doplnil z vašeho účtu GitHubu.",
  toolsGitIdentityNotSet:
    "Git {v tomto} zatím nezná vaše jméno a e-mail pro commity, takže publikování změn odsud selže. Požádejte agenta, ať vaši identitu v Gitu nastaví.",
  toolsSshKeyCreated:
    "Vytvořil se nový klíč bez hesla, aby ho agenti mohli používat: {path} ({fingerprint}).",
  toolsSshKeyReused:
    "Používá se stávající klíč {path} ({fingerprint}) beze změny.",
  toolsSshNotLinkedDone:
    "gh je přihlášený jako {account}, ale SSH klíč {tohoto} propojený není, takže git přes SSH zatím nefunguje.",
  toolsSshFailureNotSignedIn: "gh {v tomto} není přihlášený.",
  toolsSshFailureScopeMissing:
    "Přihlášení gh nesmí spravovat SSH klíče vašeho účtu.",
  toolsSshFailureKeygenMissing: "{V tomto} není nainstalovaný ssh-keygen.",
  toolsSshFailureKeygenFailed: "Nový klíč se v ~/.ssh nepodařilo vytvořit.",
  toolsSshFailureKeyPassphrase:
    "Stávající klíč {path} je chráněný heslem, které agenti zadat nemůžou. Zůstal, jak byl.",
  toolsSshFailureKeyIncomplete:
    "Ke stávajícímu klíči {path} chybí odpovídající soubor .pub. Zůstal, jak byl.",
  toolsSshFailureKeyUnreadable:
    "Stávající klíč {path} se nepodařilo přečíst. Zůstal, jak byl.",
  toolsSshFailureKeyInUse:
    "GitHub klíč {path} odmítá, protože ho tam už používá jiný účet GitHubu nebo repozitář jako deploy key. Druhý klíč se nevytvořil.",
  toolsSshFailureRegisterFailed:
    "Klíč se nepodařilo zaregistrovat u vašeho účtu GitHubu.",
  toolsSshFailureHostKeysUnavailable:
    "Zveřejněné klíče serverů GitHubu se nepodařilo načíst.",
  toolsSshFailureHostKeyMismatch:
    "~/.ssh/known_hosts obsahuje klíč serveru github.com, který se liší od klíčů zveřejněných GitHubem. Nic se nezměnilo.",
  toolsSshFailureKnownHostsFailed:
    "~/.ssh/known_hosts se nepodařilo přečíst ani zapsat.",
  toolsSshFailureSshMissing: "{V tomto} není nainstalované ssh.",
  toolsSshFailureProofFailed:
    "Zkušební spojení s GitHubem přes SSH neodpovědělo pozdravem GitHubu.",
  toolsSshFailureProofOtherAccount:
    "GitHub přes SSH pozdravil jiný účet ({account}): {toto} nabízí nejdřív jiný klíč.",
  toolsSshFailureUnverified: "Nepodařilo se ověřit, že git přes SSH funguje.",
  toolsLoginFailureNotSignedIn:
    "gh {v tomto} není přihlášený. Nejdřív se přihlaste; SSH klíč se propojí jako součást přihlášení.",
  toolsLoginFailureEnvironment:
    "Druh tohoto Prostředí se nepodařilo přečíst, proto se přihlášení zastavilo dřív, než by cokoli dalšího změnilo.",
  toolsSshRemoved:
    "SSH klíč {tohoto} byl z vašeho účtu GitHubu odebrán; soubory klíče {v tomto} zůstávají.",
  toolsSshRemovalNotRegistered:
    "SSH klíč {tohoto} u vašeho účtu GitHubu registrovaný nebyl.",
  toolsSshRemovalNoKey:
    "{Toto} nemá žádný SSH klíč; z GitHubu se nic neodebralo.",
  toolsSshRemovalKept:
    "SSH klíč {tohoto} zůstává registrovaný u vašeho účtu GitHubu, protože ho neregistrovalo Lazurio. Odeberte ho v Nastavení GitHubu, SSH and GPG keys (github.com/settings/keys), pokud má {toto} přístup ztratit.",
  toolsSshKeyFingerprint: "Otisk klíče: {fingerprint}.",
  toolsSshRemovalFailed:
    "SSH klíč {tohoto} může být u vašeho účtu GitHubu pořád registrovaný: gh ho nedokázal odebrat. Odeberte ho v Nastavení GitHubu, SSH and GPG keys (github.com/settings/keys), pokud má {toto} přístup ztratit.",
  toolsComposioOrgLabel: "Organizace v Composiu",
  toolsComposioOrgFailed: "Organizaci se nepodařilo změnit.",
  toolsComposioOrgLoading: "Načítají se vaše organizace v Composiu…",
  toolsComposioOrgUnavailable:
    "Vaše organizace v Composiu se teď nepodařilo načíst.",
  toolsComposioOrgElsewhere:
    "Composio se nepodařilo přepnout do vaší organizace „{name}“.",
  toolsComposioOrgUnverified:
    "Jméno Organizace {tohoto} nejde přečíst, takže přes Composio teď nic nepřipojíte; požádejte o kontrolu agenta v Chatu.",
  toolsComposioHeld:
    "Composio se tu připojuje do organizace v Composiu, která patří vaší Organizaci, a Organizace v {tomto} ještě není. Nejdřív ji stáhněte v Začínáme; když to nejde, požádejte Admina Organizace, ať vás přidá do Teamu Organizace na GitHubu. Pak bude Composio možné připojit.",
  toolsComposioCreateTitle: "Ještě jeden krok v Composiu",
  toolsComposioCreateText: "Založte v Composiu organizaci s tímto jménem.",
  toolsComposioCreateName: "Jméno organizace",
  toolsComposioCreateWait: "Až ji založíte, Lazurio bude pokračovat samo.",
  toolsComposioRenameText:
    "V Composiu je víc organizací se jménem „{name}“; tu navíc přejmenujte.",
  toolsComposioRenameWait: "Až ji přejmenujete, Lazurio bude pokračovat samo.",
  toolsComposioScene:
    "V Composiu: 1. {forYou}, 2. váš účet vlevo dole, 3. {organization}, 4. {createOrg}, 5. jméno {name} a {create}.",
  toolsComposioSceneYou: "Vy",
  toolsComposioConnected: "Composio je připojené",
  toolsComposioChooseApps: "Vybrat aplikace",
  toolsPromptTitle: "Připojit {name} s pomocí agenta",
  toolsPromptHint:
    "Zkopírujte tento prompt a vložte ho v Chatu do nového vlákna. Agent nástroj nainstaluje a provede vás přihlášením v prohlížeči. Žádný API klíč nikdy nekopírujete.",
  toolsPromptLabel: "Připravený prompt",
  toolsCopy: "Zkopírovat prompt",
  toolsCopied: "Zkopírováno.",
  toolsCopyFailed:
    "Kopírování tady není dostupné. Text je označený; zkopírujte ho klávesnicí.",
  toolsClose: "Zavřít",
  toolsMcpTitle: "Vlastní MCP server",
  toolsMcpAction: "Přidat s agentem",
  toolsMcpPromptHint:
    "Zkopírujte tento prompt a vložte ho v Chatu do nového vlákna. Agent se zeptá, který server chcete, a přidá ho; klíč pak zadáte v Napojení.",
  // The Apps home and its left column (decision F36).
  appsTitle: "Aplikace",
  appsAll: "Všechny moduly",
  appsPersonal: "Buddy",
  appsOrganizationDashboard: "Přehled Organizace",
  appsModulesOne: "{count} modul",
  appsModulesFew: "{count} moduly",
  appsModulesMany: "{count} modulů",
  // An Organization Admin's Workspace before its first module (#376).
  appsModulesNone: "zatím žádné moduly",
  appsRepositoriesOne: "{count} repozitář",
  appsRepositoriesFew: "{count} repozitáře",
  appsRepositoriesMany: "{count} repozitářů",
  appsOpenApp: "Otevřít aplikaci",
  appsOpenAppNamed: "Otevřít aplikaci modulu {name} v nové záložce",
  appsOpenAppNamedSame: "Otevřít aplikaci modulu {name}",
  appsOpenApplicationNamed: "Otevřít Aplikaci {name} v nové záložce",
  appsDevelopment: "Verze z {tohoto}",
  appsDevelopmentHint: "Aplikace modulu, jak běží v {tomto}",
  appsNoApp: "Bez aplikace",
  appsAbout: "O modulu",
  appsLog: "Log aplikace",
  appsLogHint: "Poslední řádky logu přečtete v příkazové řádce {tohoto}:",
  appsStarting: "Spouštím {name}…",
  appsStartFailed: "{name} se nepodařilo otevřít. Proč, říká přehled modulu.",
  // The org-agnostic description of a module by its stone's semantic key,
  // when its app declares none (decision F36; the root Launchpad's
  // `description.<key>`).
  appsDescriptionControl: "Procesy, automatizace a koordinace práce.",
  appsDescriptionAutomation: "Automatizace a opakované úlohy.",
  appsDescriptionKnowledge: "Sdílené znalosti a pravidla Organizace.",
  appsDescriptionWiki: "Týmové stránky, návody a know-how.",
  appsDescriptionGuide: "Průvodce a zaučení krok za krokem.",
  appsDescriptionBook: "Dokumentace, manuály a referenční podklady.",
  appsDescriptionPrototype: "Prototypy a návrhy obrazovek.",
  appsDescriptionLegal: "Smlouvy, právní dokumenty a dodržování předpisů.",
  appsDescriptionFinance: "Finance, cash flow a účetní podklady.",
  appsDescriptionExport: "Exporty a stahování dat.",
  appsDescriptionPen: "Tvorba, správa a publikace obsahu.",
  appsDescriptionPalette: "Vizuální systém, značka a sdílené komponenty.",
  appsDescriptionDeal: "Obchodní případy, nabídky a práce se zákazníky.",
  appsDescriptionWarehouse: "Skladové položky, zásoby a pohyby materiálu.",
  appsDescriptionProduct: "Produktový katalog, parametry a podklady.",
  appsDescriptionDatasheet: "Strukturovaná data a technické podklady.",
  appsDescriptionPricebook: "Ceníky, sazby a obchodní podklady.",
  appsDescriptionInvoice: "Faktury, odběratelé a evidence úhrad.",
  appsDescriptionCalendar: "Události, termíny a plánování.",
  appsDescriptionTime: "Odpracovaný čas a docházka.",
  appsDescriptionProject: "Projekty a jejich podklady.",
  appsDescriptionCash: "Hotovost a její pohyby.",
  appsDescriptionInstallation:
    "Realizace u zákazníků a návazná projektová práce.",
  appsDescriptionDashboard:
    "Přehled Organizace, výsledků a důležitých ukazatelů.",
  appsDescriptionProfitability: "Marže, náklady a finanční zdraví zakázek.",
  appsDescriptionMarketing: "Marketingové aktivity, kampaně a podklady.",
  appsDescriptionWebsite: "Webový obsah, stránky a veřejná prezentace.",
  appsDescriptionExamples: "Ukázky, vzory a referenční řešení.",
  appsDescriptionPresentation: "Prezentace a jejich slidy.",
  appsDescriptionDatabase: "Data, záznamy a jejich bezpečná správa.",
  appsDescriptionApp: "Pracovní podklady a soubory tohoto modulu.",
  appsDescriptionSystem: "Provozní nástroje a technické zázemí.",
  appsDescriptionDefault: "Aplikace pro každodenní práci v modulu {module}.",
  // The personal space's links after its modules (root decision 0185's
  // addendum of 2026-10-13); the names are the switch's and the column's.
  appsStartsTitle: "Co dalšího tu můžete dělat",
  appsStartsChat: "Zadejte agentovi první úkol",
  appsStartsAutomate: "Nastavte, co se má dít samo",
  appsStartsIntegrations: "Připojte poštu a kalendář",
  appsStartsFiles: "Nahrajte podklady pro agenty",
  // The Apps home and column of the Organization rail (decision F36
  // addendum of 2026-10-04): the wireframe's words.
  appsSayNoApp: "Modul {name} zatím nemá aplikaci.",
  appsSayCannotStart: "Aplikace modulu {name} teď nejde spustit.",
  appsSayRepository: "Repozitář {name} nemá aplikaci.",
  appsGuestState: "Stav",
  appsGuestCloned: "Naklonováno; agenti v {tomto} ho čtou jako kontext.",
  appsGuestRevoked:
    "GitHub už {tomuto} čtení nedovoluje. Checkout zůstává, ale neaktualizuje se; o přístup požádejte Admina Organizace {home}.",
  appsGuestAbsent:
    "Zatím tu není. Jakmile ho {toto} smí na GitHubu číst, Lazurio ho naklonuje při další synchronizaci; o přístup požádejte Admina Organizace {home}.",
  appsGuestHome: "Domovská Organizace",
  appsGuestApp:
    "Tady se nespouští. Aplikaci otevřete v jeho domovské Organizaci.",
  appsGuestBadge: "nasdílený",
  appsGuestHint:
    "Modul jiné Organizace, tady jen ke čtení. Změny patří do jeho domovské Organizace a přístup k němu určuje GitHub.",
  appsInfoGuest: "Otevřít na GitHubu",
  appsMore: "Další volby pro {name}",
  appsFavorites: "Oblíbené",
  appsFavoritesLoading: "Načítání oblíbených…",
  appsFavoritesHint: "Hvězdičkou u modulu si ho připnete sem.",
  appsFavoriteAdd: "Přidat do oblíbených",
  appsFavoriteRemove: "Odebrat z oblíbených",
  appsFavoriteMark: "V oblíbených",
  appsFavoriteFailed: "Oblíbené se nepodařilo uložit. Zkuste to znovu.",
  appsModuleAccess: "Přístup k modulu",
  appsMoveToTab: "Přesunout do karty",
  appsTabsEdit: "Upravit karty",
  appsApplicationsTitle: "Aplikace",
  appsSharedTitle: "Sdílené aplikace",
  appsSharedOne: "{count} aplikace",
  appsSharedFew: "{count} aplikace",
  appsSharedMany: "{count} aplikací",
  appsSharedBy: "Sdílí {name}",
  appsSharedBySomeone: "Sdílí ji někdo z Organizace",
  appsSharedOpen: "Otevřít aplikaci {name} v nové záložce",
  appsSharedOpenSame: "Otevřít aplikaci {name}",
  appsRoleAdmin: "Admin aplikace",
  appsRoleUser: "Uživatel aplikace",
  appsShare: "Zpřístupnit kolegům",
  appsShareHint:
    "Otevře Přehled Organizace, kde tuto aplikaci zpřístupníte kolegům; pak se vrátíte sem.",
  appsInfoModule: "Informace o modulu",
  appsInfoRepository: "Informace o repozitáři",
  appsServiceOpen: "Otevřít stránku služby",
  appsServiceNoPage: "Tato služba tu nemá stránku k otevření.",
  appsServiceOpenFailed:
    "Stránku služby se teď nepodařilo otevřít. Zkuste to znovu.",
  appsRepositoryAbout: "O repozitáři",
  appsRepositoryAccess: "Přístup",
  appsRepositoryReadOnly: "Jen ke čtení",
  appsRepositoryFolder: "Složka",
  appsRepositoryGithub: "Na GitHubu",
  appsServiceCard: "Služba",
  appsServiceName: "Název",
  appsServiceKind: "Druh",
  appsServiceRunsIn: "Běží v",
  appsServicePage: "Stránka služby",
  serviceKindHttp: "Služba Organizace",
  serviceKindDiagnostics: "Diagnostika serveru",
  serviceKindPublicEntry: "Veřejný vstup",
  serviceKindDns01: "Certifikáty",
  appsNewModule: "Nový modul",
  appsNewModuleSub: "Vytvořit s agentem",
  appsNewModuleRequestSub: "Zakládá Admin Organizace",
  appsNewPrivateModuleSub: "Soukromý, s agentem",
  appsNewModuleOpened:
    "Chat se otevírá v nové záložce se zadáním nového modulu v poli zprávy, neodeslaným.",
  appsNewModuleCopied:
    "Zadání nového modulu je ve schránce: vložte ho v Chatu do nového vlákna.",
  appsNewModuleCopyFailed:
    "Zadání se nepodařilo zkopírovat; otevřete Chat a popište agentovi nový modul.",
  appsNewModuleNeedsAi:
    "Agent pomůže, až bude připojené AI: Začínáme vás k tomu provede.",
  appsNewModulePrompt:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v Organizaci {name} (GitHub {login}).\n\nPoužij skill `new-module`. Nejdřív se mě vyptej, k čemu modul bude a co mi má vyřešit, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  // The personal space's "+ Nový modul" (root decision 0185's addendum of
  // 2026-10-13); in Czech the person's own words, so tykání (0199).
  appsNewPersonalModulePrompt:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v mém osobním prostoru, jako soukromý repozitář na mém GitHub účtu {login}.\n\nPoužij skill `new-module`. Nejdřív se mě vyptej, k čemu modul bude a co mi má vyřešit, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  // In Czech the person's own words to the agent, so tykání (0199).
  appsNewModulePromptDescribed:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v Organizaci {name} (GitHub {login}).\n\nMoje představa:\n{description}\n\nPoužij skill `new-module`. Vyptej se mě jen na to, co z mé představy nevyplývá, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  appsNewPersonalModulePromptDescribed:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v mém osobním prostoru, jako soukromý repozitář na mém GitHub účtu {login}.\n\nMoje představa:\n{description}\n\nPoužij skill `new-module`. Vyptej se mě jen na to, co z mé představy nevyplývá, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  appsNewPrivateModulePrompt:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v Organizaci {name} (GitHub {login}), soukromý a zatím jen pro mě.\n\nPoužij skill `new-module`. Nejdřív se mě vyptej, k čemu modul bude a co mi má vyřešit, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  appsNewPrivateModulePromptDescribed:
    "Chci postavit nový modul do Workspace Lazuria.\nBude v Organizaci {name} (GitHub {login}), soukromý a zatím jen pro mě.\n\nMoje představa:\n{description}\n\nPoužij skill `new-module`. Vyptej se mě jen na to, co z mé představy nevyplývá, technické věci zvol sám a než začneš stavět, ukaž mi plán k potvrzení.",
  appsNewModuleRequestPrompt:
    "Chci v Organizaci {name} (GitHub {login}) nový modul. Nový modul zakládá Admin Organizace, proto mi připrav žádost pro Admina Organizace skillem `admin-request`.\n\nNejdřív se mě vyptej, k čemu modul bude a co mi má vyřešit, pak mi žádost ukaž a pošli ji až s mým souhlasem.",
  appsNewModuleRequestPromptDescribed:
    "Chci v Organizaci {name} (GitHub {login}) nový modul. Nový modul zakládá Admin Organizace, proto mi připrav žádost pro Admina Organizace skillem `admin-request`.\n\nMoje představa:\n{description}\n\nNejdřív se mě doptej na to, co z představy nevyplývá, pak mi žádost ukaž a pošli ji až s mým souhlasem.",
  newModuleIntro: "Modul je jedna oblast vaší práce. Drží pohromadě tři věci:",
  newModuleIntroPersonal:
    "Modul je jedna oblast vaší práce. Drží pohromadě tři věci:",
  newModulePartProcess: "Postup",
  newModulePartProcessText: "jak se v ní pracuje. Podle něj pracují agenti.",
  newModulePartData: "Data",
  newModulePartDataText: "záznamy a obsah, se kterými se pracuje.",
  newModulePartApp: "Aplikace",
  newModulePartAppText: "obrazovka, ve které data vidíte a měníte.",
  newModuleByAgent:
    "Modul vám postaví agent v Chatu. Popíšete mu, co má řešit, technické věci zvolí sám a před stavbou vám ukáže plán.",
  newModuleByAdmin:
    "Nový modul zakládá Admin Organizace: založí ho a určí, kdo k němu bude mít přístup. Vy mu pošlete popis.",
  newModulePrivate:
    "Modul s vámi postaví agent v Chatu a nejdřív vám ukáže plán. Zatím ho budete mít jen vy a Vlastníci Organizace. Mají-li ho mít od začátku i kolegové, řekněte to agentovi a připraví žádost.",
  newModuleContinue: "Pokračovat",
  newModuleBack: "Zpět",
  newModuleTemplate: "Nebo začněte šablonou",
  newModuleDescribeTitle: "Co má modul řešit?",
  newModuleDescribeText:
    "Popište ho vlastními slovy. Čím víc napíšete, tím méně se agent bude doptávat.",
  newModuleMentionTitle: "Na co nezapomenout",
  newModuleMentionProblem: "Jaký problém řeší a co vás dnes zdržuje",
  newModuleMentionWho: "Kdo ho bude používat a kde",
  newModuleMentionSee: "Co v něm chcete vidět a dělat",
  newModuleMentionData: "Odkud se berou data",
  newModuleMentionAuto: "Co se má dít samo",
  newModuleMentionAccess: "Kdo k němu má mít přístup",
  newModuleExamples: "Příklady",
  newModuleExampleOrders: "Přehled zakázek",
  newModuleExampleOrdersStory:
    "Potřebujeme jedno místo, kde uvidíme všechny zakázky. Teď je máme v e-mailech, v tabulce, kterou nikdo neaktualizuje, a v hlavách obchodníků. Používat to budou obchodníci, hlavně z mobilu u klienta, a já jako vedoucí z počítače.\n\nU každé zakázky chci vidět klienta, co jsme nabídli a za kolik, v jakém je stavu (poptávka, nabídka, vyjednávání, vyhráno, prohráno) a kdy se má kdo komu ozvat. Ráno ať mi to řekne, komu dneska zavolat. Nabídky děláme ve Wordu a posíláme e-mailem, tak by bylo skvělé, kdyby šlo nabídku jen přetáhnout dovnitř a částka se doplnila sama.\n\nJako vedoucí chci každý měsíc vidět, kolik máme rozjednáno a kolik jsme vyhráli, po obchodnících. Vzhled klidně jako nástěnka se sloupci podle stavu, kde se karty přetahují.",
  newModuleExampleClients: "Přehled klientů",
  newModuleExampleClientsStory:
    "Chceme mít o každém klientovi všechno na jednom místě, aby kdokoli z týmu věděl, co se s ním děje, i když je kolega na dovolené. Používat to bude celý tým, asi deset lidí.\n\nU klienta chci vidět kontakty, co pro něj děláme, poslední schůzky a co jsme si na nich slíbili, otevřené úkoly a kdo je za ně odpovědný. Zápisy ze schůzek píšeme do sdíleného dokumentu, tak ať si je to umí načíst a vytáhnout z nich úkoly. Faktury jsou v účetnictví, stačí vidět, jestli klient platí včas.\n\nNa úvodní stránce chci vidět klienty, o které se teď nikdo nestará, a ty, kterým něco hoří. Vzhled střídmý a profesionální, ať se to dá ukázat i klientovi přes rameno.",
  newModuleExampleWebsite: "Firemní web",
  newModuleExampleWebsiteStory:
    "Potřebujeme nový firemní web, ten současný je pět let starý a nikdo ho neumí upravit. Číst ho budou hlavně noví zákazníci, kteří nás našli přes Google, a lidé, kteří by u nás chtěli pracovat.\n\nChci, aby bylo hned na první pohled jasné, co děláme a pro koho. Pak pár příběhů zákazníků s fotkami, ceník základních služeb, stránka o týmu s tvářemi a kontaktní formulář, ze kterého nám přijde e-mail. Novinky a volná místa bychom chtěli psát sami, bez programátora, ideálně jen jako text s obrázky.\n\nTexty a fotky máme ve sdílené složce. Barvy a logo podle našeho manuálu, ať to vypadá moderně, ale přátelsky, ne jako banka. Musí se to dobře zobrazovat na mobilu, odtud chodí většina lidí.",
  newModuleExampleExpenses: "Výdaje domácnosti",
  newModuleExampleExpensesStory:
    "Chci mít konečně přehled, kolik nás stojí domácnost. Teď to máme rozházené ve výpisech z banky, v účtenkách v šuplíku a v hlavě. Používat to budu já a manželka, nejčastěji z mobilu, třeba hned v obchodě u pokladny.\n\nChci vidět, kolik jsme tento měsíc utratili za jídlo, bydlení, auto, děti a zábavu, a jak to vypadá proti minulým měsícům. Když přetáhneme rozpočet na jídlo, ať mi to řekne dřív, než bude konec měsíce. Výpis z banky umím stáhnout jako CSV, tak ať si ho to umí načíst a samo roztřídit, a co neroztřídí, ať se mě zeptá. Účtenky bych rád jen vyfotil.\n\nVzhledově nic složitého: pár velkých čísel nahoře, pod tím jednoduchý graf po měsících a seznam posledních plateb. Ať je to přehledné i pro někoho, kdo tabulky nesnáší.",
  newModuleExampleRecipes: "Rodinné recepty",
  newModuleExampleRecipesStory:
    "Chci mít na jednom místě všechny naše recepty. Babiččiny máme ofocené v telefonu, další jsou uložené odkazy na weby a půlka je jen v hlavě. Používat to budu hlavně já v kuchyni, takže ať se to dobře čte na tabletu opřeném o linku, s velkým písmem a bez zbytečného klikání.\n\nNejvíc bych chtěl hledat podle toho, co zrovna mám v lednici: napíšu brambory, smetanu a slaninu a ono mi to nabídne, co z toho uvařit. U každého receptu chci fotku, suroviny, postup krok za krokem a kolik porcí to dělá, a ať se dají porce přepočítat. Z vybraných receptů na týden ať se mi sám udělá nákupní seznam.\n\nRecepty z odkazů ať si to umí stáhnout samo, ty od babičky bych rád jen vyfotil a nechal přepsat. Barevně klidně veselé, ať se na to hezky kouká.",
  newModuleExampleTrip: "Plánovač cesty",
  newModuleExampleTripStory:
    "Plánuju s kamarády dvoutýdenní cestu po Japonsku a potřebuju místo, kde budeme mít všechno pohromadě. Bude nás pět a každý si tam má umět něco přidat, nejčastěji z mobilu na cestách.\n\nChci vidět den po dni, kde budeme spát, čím pojedeme a co chceme vidět, ideálně i na mapě. Ať je tam seznam míst, která někdo navrhl, a ostatní můžou hlasovat. Rezervace mi chodí e-mailem, tak by bylo super, kdyby se z nich ubytování a vlaky doplnily samy. A ještě společná kasa: kdo za co zaplatil a kdo komu kolik dluží.\n\nMá to fungovat i offline, protože signál nebude všude. Vzhled jednoduchý, hlavně ať se v tom na malém displeji neztratím.",
  newModuleBriefTitle: "Zadání pro agenta",
  newModuleBriefText:
    "Otevře se v Chatu v novém vlákně, neodeslané. Zkontrolujte ho a odešlete. Agent se doptá na zbytek, ukáže plán a modul založí až po vašem souhlasu.",
  newModuleRequestTitle: "Žádost pro Admina Organizace",
  newModuleRequestText:
    "Váš agent z popisu připraví žádost pro Admina Organizace a před odesláním vám ji ukáže.",
  newModuleCopy: "Kopírovat zadání",
  newModuleCopied: "Zadání je ve schránce.",
  newModuleCopyFailed:
    "Zadání se nepodařilo zkopírovat. Označte text výše a zkopírujte ho ručně.",
  newModuleOpen: "Otevřít v Chatu",
  modulesVideoTitle: "Co je modul",
  accessCheck: "Zkontrolovat přístupy",
  accessChecking: "Kontroluji přístupy…",
  accessHourly: "Lazurio to kontroluje samo každou hodinu.",
  accessAddedOne: "Přibyl modul {names}.",
  accessAddedMany: "Přibyly moduly {names}.",
  accessRemovedOne: "Odebrali jsme modul {names}, přístup k němu skončil.",
  accessRemovedMany: "Odebrali jsme moduly {names}, přístup k nim skončil.",
  accessNothing: "Nic nového. Přístup k modulu uděluje Admin Organizace.",
  accessFailed: "Přístupy se nepodařilo zkontrolovat. {reason}",
  accessReasonBusy: "Lazurio právě stahuje změny. Zkuste to za chvíli.",
  accessReasonGithub: "GitHub teď neodpovídá.",
  accessReasonDenied: "GitHub k Organizaci nepustil.",
  accessReasonBlocked: "Organizace má {v tomto} rozpracované změny.",
  accessReasonHere: "{V tomto} se nekontrolují.",
  accessReasonFailed: "Zkuste to znovu.",
  appsGuide: "Guide",
  appsMarketplace: "Marketplace",
  marketAppTemplates: "Šablony aplikací",
  marketBack: "Marketplace",
  marketNotFound: "Tato nabídka v Marketplace není.",
  marketEmpty: "Zatím tu nejsou žádné šablony aplikací.",
  marketAdd: "Přidat do Organizace",
  marketAddTitle: "Přidat {title} do Organizace",
  marketTarget: "Organizace",
  marketTargetNone: "Žádná Organizace tady zatím není propojená s GitHubem.",
  marketTargetPersonal: "Tuto šablonu zatím přidáte jen do Organizace.",
  marketAddPersonal: "Přidat do osobního prostoru",
  marketAddTitlePersonal: "Přidat {title} do osobního prostoru",
  marketTargetWhere: "Kam",
  marketTargetPersonalSpace: "Osobní prostor",
  marketWhatPersonal:
    "Agent s vámi v Chatu připraví soukromý modul {title} ve vašem osobním prostoru, jako repozitáře vašeho účtu na GitHubu. Než se cokoli změní, ukáže vám plán ke schválení.",
  marketTakenPersonal:
    "Váš osobní prostor už modul {module} má. Pochází-li z této šablony, vydání půjde do něj; jinak s vámi agent domluví jiný název.",
  marketStart: "Začít s",
  marketWhat:
    "Agent s vámi v Chatu připraví soukromý modul {title} pro Organizaci {name}. Než se v ní cokoli změní, ukáže vám plán ke schválení.",
  marketTaken:
    "Organizace {name} už modul {module} má. Pokud vychází z této šablony nebo šablona vznikla z něj, vydání se převezme do něj; jinak s vámi agent domluví jiný název.",
  marketRequestWhat:
    "Šablonu do Organizace {name} přidává Admin Organizace. Agent s vámi v Chatu připraví žádost pro Admina Organizace a před odesláním vám ji ukáže.",
  marketAskAdmin: "Požádat Admina Organizace",
  // In Czech the person's own words to the agent, so tykání (0199).
  marketRequestPrompt:
    "Chci v Organizaci {name} (GitHub {login}) šablonu aplikace {title} z Marketplace Lazuria.\nVydání: {repository} {tag}, commit {commit}, licence {license}. Začít s {seed}.\n\nNový modul zakládá Admin Organizace, proto mi připrav žádost pro Admina Organizace skillem `admin-request`: Admin Organizace šablonu přidá jako soukromý modul {module} podle docs/adoption.md přesně z tohoto commitu.\n\nNejdřív se mě doptej na to, co z toho nevyplývá, pak mi žádost ukaž a pošli ji až s mým souhlasem.",
  marketHandOver: "Pokračovat v Chatu",
  marketCancel: "Zrušit",
  marketClose: "Zavřít",
  marketHandedOver:
    "Chat se otevřel v nové záložce s připraveným zadáním. Odešlete ho, až budete chtít.",
  marketCopied: "Zadání je ve schránce. Vložte ho do nového vlákna v Chatu.",
  marketChanged:
    "{title} se mezitím změnila a stránka ji už ukazuje v nové podobě. Než budete pokračovat, zkontrolujte ji.",
  marketCopyFailed:
    "Zadání se nepodařilo předat. Otevřete Chat a požádejte agenta, ať přidá {title} z Marketplace.",
  // In Czech the person's own words to the agent, so tykání (0199).
  marketAdoptPersonalPrompt:
    "Chci přidat šablonu aplikace {title} z Marketplace Lazuria do svého osobního prostoru (GitHub {login}).\nVydání: {repository} {tag}, commit {commit}, licence {license}. Začni s {seed}.\n\nPostupuj podle docs/adoption.md přesně z tohoto commitu, podle jeho části pro osobní prostor. Nejdřív ověř, jestli je název volný, a kompatibilitu, a ukaž mi plán k potvrzení. Založ modul jako soukromý repozitář mého účtu příkazem `{create}`; {module} je název, který návod dává pro osobní prostor. Plán, který příkaz vypíše, mi ukaž a teprve po mém potvrzení příkaz spusť s `--confirm <plan>` místo `--dry-run`. Pak do modulu slouč připnutý commit tak, aby zůstal předkem, a všechno připrav jako pull request.\n\nKdyž můj osobní prostor tento modul z této šablony už má, druhý nikdy nezakládej: převezmi do něj vydání sloučením připnutého commitu podle docs/adoption.md a docs/extending.md šablony. Jinak se mnou domluv jiný název. Nic nejde do Organizace a nic neběží v produkci. Nic nemerguj ani neaktivuj bez mého výslovného pokynu.",
  marketAdoptPrompt:
    "Chci přidat šablonu aplikace {title} z Marketplace Lazuria do své Organizace {name} (GitHub {login}).\nVydání: {repository} {tag}, commit {commit}, licence {license}. Začni s {seed}.\n\nPostupuj podle docs/adoption.md přesně z tohoto commitu. Nejdřív živě ověř moje práva v Organizaci, jestli je název {module} volný a kompatibilitu, a ukaž mi plán k potvrzení. Je-li název volný, založ modul jako soukromý repozitář příkazem `{create}`; za `--teams` dej Teamy, které se mnou vybereš ze skutečného seznamu Organizace. Plán, který příkaz vypíše, mi ukaž a teprve po mém potvrzení příkaz spusť s `--confirm <plan>` místo `--dry-run`. Pak do modulu slouč připnutý commit tak, aby zůstal předkem, a všechno připrav jako pull request.\n\nKdyž Organizace modul {module} už má, druhý nikdy nezakládej. Je-li to tato šablona, její dřívější upstream nebo původ šablony, převezmi do něj vydání sloučením připnutého commitu podle docs/adoption.md a docs/extending.md šablony; má-li jinou historii, jedním sloučením s `--allow-unrelated-histories`. Jinak se mnou domluv jiný název a modul pod ním založ stejným postupem.\n\nKde moje práva nestačí, připrav přesnou žádost pro toho, kdo je má, a nic neobcházej. Nic nemerguj ani neaktivuj bez mého výslovného pokynu.",
  title: "Lazurio",
  homeTitle: "Aplikace",
  catalogBreadcrumb: "Kde v Lazuriu jste",
  catalogLoading: "Načítám Organizace…",
  catalogLoadFailed:
    "Organizace nelze načíst. Zkuste Načíst znovu; když to nepomůže, spusťte v CLI lazurio organization list.",
  catalogEmpty: "{V tomto} zatím nejsou žádné aplikace.",
  catalogNotFound:
    "Tato Organizace nebo modul v tomto Folderu není. Možná byl přejmenován nebo odstraněn; podívejte se na všechny Organizace.",
  chat: "Chat",
  mausbot: "Lazurio MausBot",
  catalogModules: "Moduly",
  catalogNoModules:
    "Zatím tu nemáte žádné moduly. O přístup požádejte Admina Organizace.",
  catalogPersonalspaceEmpty: "Osobní prostor je zatím prázdný.",
  catalogSectionWorkspace: "Workspace",
  catalogSectionProductionspace: "Productionspace",
  catalogCheckedOut: "Naklonovaný",
  catalogNotCheckedOut: "Nenaklonovaný",
  catalogOrganization: "Organizace",
  catalogDirectory: "Složka",
  catalogState: "Stav rozlišení",
  catalogIssues: "Problémy",
  catalogApps: "Aplikace",
  catalogDefaultMark: "výchozí",
  catalogPath: "Cesta",
  catalogStatus: "Lze spustit",
  catalogNone: "žádné",
  catalogReady: "Lze spustit",
  catalogReadyNamed: "{name}: lze spustit",
  catalogBlockedNamed: "{name}: nelze spustit",
  catalogReasonCanonical:
    "Chybí kanonický lazurio.organization.json: Organizaci nelze načíst.",
  catalogReasonConflict:
    "Dokumenty Organizace si odporují nebo je nelze přečíst.",
  catalogReasonNotExecutable:
    "Stav rozlišení této Organizace nedovoluje spouštět její moduly.",
  catalogReasonTemplate: "Šablona Organizace; šablony se nikdy nespouštějí.",
  catalogReasonChanged: "Organizace se během čtení změnila. Načtěte znovu.",
  catalogReasonUnavailable:
    "Složku nelze přečíst: musí to být skutečná složka, kterou vlastníte.",
  catalogReasonDuplicate:
    "Jiná složka v tomto Folderu deklaruje stejnou Organizaci.",
  catalogReasonPersonalspaceAmbiguous:
    "V personalspace/ je víc než jedna složka; smí tam být jen složka uživatele a žádná se nečte, dokud nezůstane jediná.",
  catalogReasonPersonalspaceUnavailable:
    "Personalspace nelze přečíst: jeho složky musí být skutečné složky, které vlastníte.",
  catalogReasonPersonalspaceForeign:
    "V personalspace/ je checkout, který není osobním prostorem účtu GitHub přihlášeného {v tomto}. Proto se nečte a žádná jeho aplikace se nespustí. Zůstal, jak byl.",
  catalogReasonPersonalspaceNotOwned:
    "GitHub tento osobní prostor nezná jako repozitář účtu přihlášeného {v tomto}, proto se nečte.",
  catalogReasonPersonalspacePublic:
    "Repozitář tohoto osobního prostoru je na GitHubu veřejný. Osobní prostor musí být soukromý, proto se nečte, dokud jím nebude.",
  catalogReasonGithubSignedOut:
    "GitHub tu není přihlášený, proto nejde ověřit, že je tento osobní prostor váš. Přihlaste GitHub v Nastavení → Nástroje.",
  catalogReasonGithubUnavailable:
    "GitHub neodpověděl, proto teď nejde ověřit, že je tento osobní prostor váš. Ověří se znovu, jakmile GitHub odpoví.",
  catalogReasonGithubIdentityMismatch:
    "GitHub je tu přihlášený jiným účtem, než má vlastník {tohoto}, proto se osobní prostor nečte.",
  catalogReasonPersonalspaceUnverified:
    "Ověřujeme na GitHubu, že je tento osobní prostor váš…",
  catalogReasonDeclaration:
    "Deklarace modulu v modules.manifest.json je v konfliktu s jinou.",
  catalogReasonModuleUnavailable:
    "Checkout modulu nebo jeho lazurio.module.json nelze přečíst.",
  catalogReasonExplicitApps:
    "lazurio.module.json neuvádí seznam svých aplikací.",
  catalogReasonNoApp: "Modul nemá žádnou aplikaci ke spuštění.",
  catalogReasonDefaultApp:
    "Deklarace běhu výchozí aplikace chybí nebo je neplatná.",
  catalogReasonDeclarationNotRegular:
    "{file} není obyčejný soubor (například je to symlink); Lazurio čte soubory modulu jen jako soubory vašeho vlastního checkoutu.",
  catalogReasonDeclarationOwner:
    "{file} patří jinému účtu {v tomto}, takže to není soubor vašeho vlastního checkoutu. Vraťte ho do svého vlastnictví (například chown) nebo ho znovu checkoutněte.",
  catalogReasonDeclarationTooLarge:
    "{file} je větší, než smí soubor checkoutu být (1 MiB; 16 MiB pro lockfile).",
  catalogReasonDirectoryNotRegular:
    "{file} není skutečná složka (například je to symlink); Lazurio čte checkout jen přes jeho vlastní složky.",
  catalogReasonDirectoryOwner:
    "Složka {file} patří jinému účtu {v tomto}, takže to není váš vlastní checkout. Vraťte ji do svého vlastnictví (například chown) nebo ji znovu checkoutněte.",
  preparationReasonOwnerInvalid:
    "{file} nemůže tuto aplikaci připravit: chybí, není to balíček, nebo aplikace není deklarovaným členem jeho workspace.",
  preparationReasonScriptMissing:
    "Příprava deklarovaná v aplikaci jmenuje skript, který {file} nemá.",
  preparationReasonLockfileMissing:
    "Vedle {file} není Bun lockfile (bun.lock), takže jeho závislosti nejde nainstalovat přesně. Commitněte lockfile spolu s aplikací.",
  preparationReasonLockfileAmbiguous:
    "Vedle {file} je bun.lock i bun.lockb; nechte jen ten, ze kterého Bun instaluje.",
  preparationReasonLockfileUnused:
    "{file} leží vedle balíčku, který nedeklaruje nic k instalaci: takový balíček lockfile nepotřebuje a Bun pro něj žádný nedrží, takže tento tu zůstal navíc. Odstraňte ho z modulu, nebo deklarujte závislosti, které zamyká.",
  preparationReasonPackageManager:
    "packageManager v {file} není přesná verze Bunu (bun@x.y.z); Lazurio moduly instaluje a spouští Bunem.",
  preparationReasonWorkspace:
    "{file} je workspace; instalace workspace zatím není podporovaná.",
  preparationReasonApplicationsOverlap:
    "{file} leží ve složce jiné aplikace tohoto modulu, nebo ji obsahuje, a jeho instalace by mohla změnit soubory, které ta běžící aplikace používá, proto ho start neinstaluje. Mějte aplikace modulu v sourozeneckých složkách (app/v1, app/v2); aplikaci s deklarovanou přípravou (lazurio.preparation) lze připravit výslovně (lazurio module prepare), když ostatní aplikace modulu neběží.",
  preparationReasonDependencyOutside:
    "{file} závisí na lokálním balíčku (file:…) mimo checkout své Organizace; lokální závislost musí být ve stejné Organizaci.",
  preparationReasonDependencyMissing:
    "{file} závisí na lokálním balíčku (file:…), který v checkoutu není; naklonujte repozitář, ve kterém je.",
  preparationReasonInstallFailed:
    "Instalace závislostí z {file} selhala (bun install --frozen-lockfile): lockfile možná neodpovídá balíčku, nebo nešlo stáhnout některou závislost.",
  preparationReasonScriptFailed:
    "Přípravný skript modulu deklarovaný v {file} po instalaci závislostí selhal, proto aplikace nebyla spuštěna. Opravte přípravu modulu a spusťte ji znovu.",
  modulePrerequisitesNotReady:
    "Deklarovaná kontrola modulu neprošla ani po instalaci závislostí a jeho přípravě, proto aplikace nebyla spuštěna. Opravte přípravu nebo kontrolu modulu a spusťte ji znovu.",
  moduleReasonRequiredSlotUndeclared:
    "Aplikace potřebuje {file}, který manifest Organizace nedeklaruje, proto nebyla spuštěna. Opravte required_module_slots aplikace nebo manifest Organizace.",
  moduleReasonRequiredSlotPlanned:
    "Aplikace potřebuje {file}, který manifest Organizace vede jako plánovaný, proto {v tomto} zatím spustit nejde.",
  moduleReasonRequiredSlotMissing:
    "Aplikace potřebuje {file}, který {v tomto} vedle ní není, proto nebyla spuštěna. Synchronizujte Organizaci nebo si požádejte o přístup k tomu modulu a spusťte ji znovu.",
  moduleReasonDataMountDenied:
    "Aplikace nebyla spuštěna: její data ({file}) jsou v repozitáři, který váš účet na GitHubu nemůže číst. Požádejte Admina Organizace o přístup a spusťte ji znovu.",
  moduleReasonDataMountDeniedTeam:
    "Aplikace nebyla spuštěna: její data ({file}) jsou v repozitáři, ke kterému se toto Týmové Prostředí nedostane. Požádejte Admina Organizace, ať k němu Teamu dá na GitHubu přístup, a spusťte ji znovu.",
  moduleReasonDataMountOccupied:
    "Aplikace nebyla spuštěna: na místě pro její data ({file}) je něco jiného a Lazurio na to nesahá. Požádejte agenta v Chatu, ať se na to podívá.",
  moduleReasonDataMountUnavailable:
    "Aplikace nebyla spuštěna: její data ({file}) se nepodařilo stáhnout, protože GitHub neodpověděl nebo právě běží jiné stahování. Spusťte ji za chvíli znovu.",
  moduleReasonDataMountCloneFailed:
    "Aplikace nebyla spuštěna: její data ({file}) se nepodařilo stáhnout. Repozitář dat je možná prázdný nebo nemá svou větev; Lazurio ho nezakládá. Požádejte Admina Organizace, ať repozitář dat zkontroluje.",
  moduleReasonDataMountForeign:
    "Aplikace nebyla spuštěna: její data ({file}) jsou uvedená v repozitáři, který není váš vlastní soukromý, proto je Lazurio nestáhlo. Požádejte agenta v Chatu, ať modul nasměruje na váš vlastní soukromý repozitář dat.",
  moduleReasonRuntimeSecretUnavailable:
    "Aplikace nebyla spuštěna: potřebuje tajné údaje, které jí trezor {tohoto} nedal. {secrets}. Hodnoty se nikdy nezobrazují; v trezoru {tohoto} přidejte nebo opravte položku pojmenovanou přesně jako ten údaj a spusťte ji znovu.",
  moduleSecretsNotProvided:
    "Spuštěno bez těchto volitelných tajných údajů, takže schopnosti, které je potřebují, jsou vypnuté: {secrets}.",
  runtimeSecretPersonalspace:
    "aplikace z Personalspace čte tajné údaje jen v Osobním Prostředí svého uživatele",
  runtimeSecretPersonalEnvironment:
    "trezor Osobního Prostředí slouží jen aplikacím z Personalspace",
  runtimeSecretWorkstation: "tento počítač zatím trezor Prostředí nemá",
  runtimeSecretNoVaultIdentity: "{toto} zatím trezor nemá",
  runtimeSecretOtherOrganization:
    "aplikace patří jiné Organizaci, než která vlastní {toto} a jeho trezor",
  runtimeSecretNotConnected:
    "trezor ještě není nastavený (Nastavení → Nástroje → bitwarden)",
  runtimeSecretLocked: "trezor se nepodařilo odemknout",
  runtimeSecretBusy: "trezor je právě zaneprázdněný; zkuste to znovu",
  runtimeSecretUnreachable: "trezor není dostupný",
  runtimeSecretVaultFailed: "trezor neodpověděl tak, jak má",
  runtimeSecretMissing: "v trezoru {tohoto} není položka tohoto názvu",
  runtimeSecretAmbiguous: "v trezoru {tohoto} je víc položek tohoto názvu",
  runtimeSecretEmpty: "jeho položka nemá heslo",
  moduleApplication: "Aplikace",
  moduleStart: "Spustit",
  moduleStop: "Zastavit",
  moduleOpen: "Otevřít",
  moduleOpenNamed: "Otevřít {name} na nové kartě",
  moduleOpenNamedSame: "Otevřít {name}",
  moduleBusy: "Pracuji…",
  moduleStatusUnknown: "Stav zatím není známý.",
  moduleRunning: "Běží",
  moduleStarting: "Spouští se…",
  moduleNotReady: "Běží, zatím není připravená",
  moduleStopping: "Zastavuje se…",
  moduleStopped: "Zastavená",
  moduleEnded:
    "Skončila sama. Zastavte ji, tím se ověří, že její procesy skončily, a pak ji spusťte znovu.",
  moduleKeepsRunning:
    "Běží dál i po restartu Lazuria; restart Prostředí ji ukončí.",
  moduleSessionBound: "Skončí spolu s Lazuriem.",
  moduleStarted: "Spuštěno. Čekám, až se ohlásí zdravá…",
  moduleStartedHealthy: "Spuštěno a zdravé.",
  moduleAlreadyRunning: "Už běžela.",
  moduleStoppedDone: "Zastaveno; její procesy skončily.",
  moduleStartPending:
    "Spouštění ještě běží (Lazurio aplikaci instaluje nebo připravuje); pokračuje dál a stav aplikaci ukáže, až poběží.",
  moduleBuildPending:
    "Lazurio aplikaci sestavuje; otevře se, až bude sestavená.",
  moduleBuilding: "Sestavuje se…",
  moduleBuilt: "Sestaveno.",
  moduleBuildCurrent: "Tato verze už je sestavená.",
  moduleStartDev: "Spustit vývojovou verzi",
  moduleBuildFailedNote:
    "Nejnovější verzi se nepodařilo sestavit. Dál běží předchozí verze.",
  moduleSyncBlockedChanges:
    "Tento modul se sám neaktualizuje, protože jeho hlavní verze má rozpracované změny.",
  moduleSyncBlockedBranch:
    "Tento modul se sám neaktualizuje, protože jeho hlavní verze je na jiné větvi.",
  moduleReasonBuildFailed: "Aplikaci se nepodařilo sestavit.",
  moduleReasonBuildBusy:
    "Jiné sestavení běží už dlouho; zkuste to za chvíli znovu.",
  moduleReasonCheckoutChanging:
    "Modul se měnil během každého sestavení; zkuste to znovu, až se ustálí.",
  modulePreparePending:
    "Příprava ještě běží; pokračuje dál a aplikaci nespustí.",
  moduleNotRunning: "Neběžela.",
  moduleRefused: "Odmítnuto: {reason}.",
  moduleReasonToolchain:
    "V ~/.local/bin chybí Bun, se kterým Lazurio moduly spouští. Viz Nastavení → Nástroje.",
  moduleReasonPortOccupied:
    "Na deklarovaném portu modulu poslouchá jiný proces. Nejdřív ho zastavte.",
  moduleReasonFailed:
    "Životní cyklus selhal dřív, než mohl změnu potvrdit, z důvodu, který neumí pojmenovat. Viz lazurio module status a lazurio doctor.",
  moduleNoLinkEntry:
    "Bez odkazu: zaznamenaný vstup {tohoto} zatím neuvádí hostname pro moduly.",
  moduleNoLinkApp:
    "Bez odkazu: gateway {tohoto} obsluhuje jen výchozí aplikaci modulu.",
  moduleNoLinkBrowser: "Bez odkazu: aplikace nedeklaruje vstup pro prohlížeč.",
  moduleNoLink: "Bez odkazu: {reason}.",
  recoveryTitle: "Obnova",
  recoveryModeTitle: "Lazurio je v režimu obnovy (Recovery mode)",
  recoveryModeText:
    "Nepodařilo se ho normálně spustit, a tak ukazuje jen tuto stránku. T3 Code, vaše nástroje, Folder i repozitáře fungují dál.",
  recoveryCheckLabel: "Kontrola",
  recoveryReasonLabel: "Důvod",
  recoveryReasonFolderStateUnreadable:
    "Tato verze nedokáže přečíst Folder nebo jeho stav: nepatří vašemu účtu, nebo obsahuje položky, klíče či schéma, které tato verze nezná.",
  recoveryReasonFolderTransactionPending:
    "Změna profilu nebo nástrojů ve Folderu byla přerušena a není dokončená.",
  recoveryReasonFolderLockUnavailable: "Zámek operací Folderu nejde získat.",
  recoveryReasonHostedEntryInvalid:
    "Hostovaný vstup zaznamenaný ve Folderu tato verze nepřijímá.",
  recoveryReasonAssetMissing:
    "Stránka, kterou tento program nese, se neservíruje celá.",
  recoveryReasonUnknown: "Důvod, který tato stránka nezná.",
  recoveryLoading: "Kontroluji…",
  recoveryAgain: "Zkontrolovat znovu",
  recoveryLoadFailed:
    "Výsledek kontroly tady nejde načíst. Agent {v tomto} může spustit lazurio recover.",
  recoveryHealthy: "Lazurio {v tomto} je v pořádku.",
  recoveryBroken: "Lazurio {v tomto} potřebuje opravu.",
  recoveryNotInstalled:
    "Lazurio {v tomto} není nainstalované; není co kontrolovat.",
  recoveryChecksTitle: "Kontroly",
  recoveryOutcomeOk: "v pořádku",
  recoveryOutcomeFailed: "selhala",
  recoveryOutcomeSkipped: "přeskočena",
  recoveryEvidenceTitle: "Důkazy",
  recoveryEvidenceText:
    "Jen sanitizovaná strukturovaná pole, přesně jak je nese připravené issue.",
  recoveryJournalShow: "Zobrazit journal (zůstává {v tomto})",
  recoveryJournalHide: "Skrýt journal",
  recoveryJournalText:
    "Sanitizovaný konec journalu Lazuria. Nikdy automaticky neopouští {toto}.",
  recoveryPromptTitle: "Opravný agent",
  recoveryPromptText:
    "Zkopírujte prompt a vložte ho do nového chatu své agentní aplikace {v tomto} (v Prostředí na serveru do T3 Code).",
  recoveryPromptCopy: "Zkopírovat prompt",
  recoveryPromptOpenT3: "Otevřít T3 Code",
  recoveryIssueTitle: "Připravené issue",
  recoveryIssueText: "Pro veřejný repozitář {repository}.",
  recoveryIssueCopy: "Zkopírovat příkaz gh",
  recoveryIssueLink: "Otevřít předvyplněné issue v prohlížeči",
  recoveryIssueLinkPaste:
    "Otevřít formulář issue v prohlížeči (tělo do něj vložte)",
  recoveryIssueRefused:
    "Tělo issue se nepřipravilo: po sanitizaci v něm zůstalo {kinds}. Nic nesmí {toto} opustit automaticky.",
  recoveryNothingFiled: "Nic nebylo odesláno.",
  settingsTitle: "Nastavení",
  settingsGeneral: "Obecné",
  settingsBack: "Zpět",
  settingsBreadcrumb: "Kde v nastavení jste",
  navigationOpen: "Zobrazit levý panel",
  technicalDetails: "Technické podrobnosti",
  toolsDetails: "Podrobnosti",
  toolsDetailsNamed: "Podrobnosti o {name}",
  toolsPathLabel: "Umístění",
  legend: "Profil {tohoto}",
  machineTitle: "{Toto}",
  machineKind: "Druh",
  machineName: "Technický název",
  machineOwner: "Owner",
  machineTeam: "Team",
  machineAssignment: "Přiřazení",
  machineAssignmentTeam: "Týmové",
  machineAssignmentAutomation:
    "Automatizace Henryho Organizace; odpovědný uživatel {operator}",
  machineTailnet: "Uzel tailnetu",
  machineHost: "Host",
  machineRelationships: "Vztahy (vynucuje Headscale, ne tato stránka)",
  machineNoPeers: "žádní peers nezaznamenáni",
  machineNoSsh: "bez SSH",
  machineNoHttps: "bez HTTPS",
  machineNone: "nezaznamenáno",
  preset: "Preset pracovního prostředí",
  presetHint: "Druh tohoto Prostředí.",
  presetLocal: kindDetail("workstation", "cs"),
  presetHostedPersonal: kindDetail("personal", "cs"),
  presetHostedOrganizationPersonal: kindDetail("work", "cs"),
  presetHostedOrganizationTeam: kindDetail("team", "cs"),
  presetHostedOrganizationSteward: kindDetail("automated", "cs"),
  locale: "Jazyk",
  detail: "Podrobnost",
  concise: "Stručně",
  technical: "Technicky",
  preview: "Náhled",
  reload: "Načíst aktuální profil",
  apply: "Použít zobrazenou změnu",
  previewComplete: "Náhled je připravený. Žádné změny nebyly použity.",
  refused:
    "Operace byla odmítnuta. Načtěte aktuální stav nebo použijte obnovu přes CLI.",
  reloadFailed: "Profil nelze znovu načíst. Může být nutná obnova přes CLI.",
  loadFailed:
    "Profil nelze načíst. Otevřete odkaz relace z CLI; rozpracovaný stav může vyžadovat obnovu přes CLI.",
  filesTitle: "Soubory",
  pageHelp: "Jak to funguje?",
  guideFilesTeamDrag: "Soubor přetáhněte do chatu",
  guideFilesTeamShow: "Soubory ukazují, s čím agenti pracují",
  guideFilesTeamShared: "Číst a měnit je může celý Team",
  guideComposioTitle: "Composio",
  guideComposioAccount: "Composio přihlásíte svým vlastním účtem",
  guideComposioAccountSub: "Organizace společné Composio nemá",
  guideComposioAccountTeam: "Composio přihlásíte týmovým účtem",
  guideComposioAccountTeamSub: "Ne osobním účtem nikoho z Teamu",
  guideComposioOrganization: "Pro každou Organizaci v něm jedna organizace",
  guideComposioOrganizationSub: "Nikoho dalšího do ní nezvěte",
  guideComposioAgents:
    "Co v ní připojíte, používají agenti v Prostředí Organizace",
  guideComposioAgentsSub: "Osobní Prostředí používá výchozí organizaci účtu",
  guideComposioOther:
    "Jiné účty v dalším Prostředí potřebují další účet Composia",
  guideComposioOtherSub: "Tři Prostředí s jinými účty, tři účty Composia",
  guideCustomTitle: "Vlastní MCP servery",
  guideCustomWho: "Vlastní MCP servery pro pokročilé",
  guideCustomHow: "Příkazem {v tomto}, nebo adresou URL",
  guideCustomUse: "Používají je všichni agenti a boti",
  guideVaultAgentsOwn: "{Toto} má vlastní trezor",
  guideVaultAgentsUse: "Agenti z něj berou hesla bez ptaní",
  guideVaultAgentsSee: "Hesla vidí každý {v tomto}",
  guideVaultRequest: "Potřebuje agent heslo nebo klíč?",
  guideVaultRequestSub:
    "Řekněte mu to v Chatu. O hodnotu si řekne tady, vy ji vyplníte a uloží se rovnou do trezoru",
  guideStartSteps: "Kroky, které připraví {toto} k práci",
  guideStartAi: "Nejdřív připojte svůj účet AI",
  guideStartGithub: "Po GitHubu se moduly stáhnou samy",
  guideStartOptional: "Volitelné kroky přidáte kdykoli",
  guideStartBuddy: "Buddy se vám představí",
  guideStartAiAgents: "Agenti se k AI přihlašují zvlášť",
  guideBuddyState: "Jestli Buddy pracuje",
  guideBuddyPersona: "Jak se Buddy jmenuje a jak vás oslovuje",
  guideGeneralLanguage: "Jazyk stránky i agentů",
  guideGeneralDetail: "Jak podrobně agenti vysvětlují svou práci",
  guideGeneralApply: "Změnu nejdřív zobrazte v náhledu",
  guideVoiceHow: "Jak agenti {v tomto} píšou",
  guideVoiceTeam: "V Týmovém Prostředí jeden tón pro všechny",
  guideVoiceWhere: "V e-mailech, na WhatsAppu i dalším agentům",
  guideVoiceNew: "Změna platí pro nové konverzace",
  guideMachineWhat: "{Toto} je virtuální počítač vašich agentů",
  guideMachineComputer: "Váš počítač, na kterém pracují i agenti",
  guideMachineWho: "Komu patří a kdo v něm pracuje",
  guideMachineWhoComputer: "Komu patří a kdo na něm pracuje",
  guideMachineSupport: "Technické údaje pro podporu",
  guideToolsWhich: "Nástroje, které agenti {v tomto} používají",
  guideToolsConnect: "Připojíte je svým účtem",
  guideToolsReach: "Kam je připojíte, tam agenti můžou",
  guideToolsSwitch: "Přepínač určí, jestli ho agenti používají",
  guideToolsTeamShared: "{Toto} sdílí celý Team",
  guideToolsTeamAccounts: "Přihlašujte se tu týmovými účty",
  guideToolsTeamUse: "Co přihlásíte, může používat každý z Teamu",
  guideDevicesPrompt: "Prompt předejte agentovi na svém počítači",
  guideDevicesSignIn: "Vy se jen přihlásíte, zbytek nastaví sám",
  guideDevicesKey: "Každé zařízení má vlastní klíč",
  guideDevicesRemove: "Klíč tu můžete kdykoli odebrat",
  guideDevicesTeam: "Zařízení tu vidí a odebírá celý Team",
  guideRecoveryChecks: "Lazurio {v tomto} kontroluje samo sebe",
  guideRecoveryFails: "Co selže, uvidíte v Kontrolách",
  guideRecoveryRepair: "Opravu udělá agent podle připraveného promptu",
  guideRecoveryRepairSub: "nebo závadu zapíše na GitHub",
  filesRoot: "Dokumenty",
  filesDownloads: "Stažené",
  filesPlaces: "Složky",
  filesPath: "Cesta ke složce",
  filesUpload: "Nahrát",
  filesZip: "Stáhnout ZIP",
  filesZipNamed: "Stáhnout složku {folder} jako ZIP",
  filesLayout: "Zobrazení",
  filesLayoutList: "Seznam",
  filesLayoutGrid: "Mřížka",
  filesRefresh: "Načíst znovu",
  filesLoading: "Načítám složku…",
  filesLoadFailed: "Složku se nepodařilo načíst. Zkuste Načíst znovu.",
  filesUnavailable:
    "Složku Dokumenty {tohoto} nejde použít: není to složka, nebo je to link na domovskou složku či Lazurio Folder. Na požádání to opraví agent.",
  filesEmpty: "Tato složka je prázdná.",
  filesEmptyRoot: "Zatím žádné soubory.",
  filesNotFound: "Tato složka nebo soubor neexistuje.",
  filesOpenRoot: "Otevřít Dokumenty",
  filesIsFile: "{name} je soubor.",
  filesOpenFolder: "Otevřít jeho složku",
  filesName: "Název",
  filesSize: "Velikost",
  filesModified: "Změněno",
  filesFolder: "Složka",
  filesDownload: "Stáhnout",
  filesDownloadNamed: "Stáhnout {name}",
  filesDownloading: "Stahuji {name}…",
  filesDownloadFailed: "{name} se nepodařilo stáhnout.",
  filesDrop: "Pusťte soubory do složky {folder}",
  filesFoldersSkipped:
    "Složky nahrát nejde: nahrajte soubory z nich, nebo ZIP.",
  filesUploads: "Nahrávání",
  filesQueued: "Čeká",
  filesUploading: "Nahrávám, {percent}\u00a0%",
  filesUploaded: "Nahráno",
  filesUploadedAs: "Nahráno jako {name}",
  filesUploadedStatus: "{name}: nahráno.",
  filesUploadCancelled: "Zrušeno",
  filesCancel: "Zrušit",
  filesCancelNamed: "Zrušit nahrávání {name}",
  filesUploadDiskFull: "{V tomto} není dost volného místa.",
  filesUploadIncomplete: "Nahrávání se přerušilo. Zkuste to znovu.",
  filesUploadName:
    "Toto jméno tu použít nejde. Soubor přejmenujte a zkuste to znovu.",
  filesUploadMissing: "Složka už neexistuje.",
  filesUploadFailed: "Nahrání se nezdařilo. Zkuste to znovu.",
  setupAi: "AI není připojené.",
  setupAiAction: "Připojit AI",
  setupGithub: "GitHub není připojený.",
  setupGithubAction: "Připojit GitHub",
  setupGithubBroken: "Připojení GitHubu nefunguje.",
  setupGithubReconnect: "Připojit znovu",
  setupGithubLimit:
    "GitHub teď kvůli svému limitu odmítá požadavky. Příprava se spustí sama, až je zase přijme.",
  setupGithubPersona: "Účet Henryho Organizace na GitHubu není připojený.",
  setupGithubOwnAccount:
    "Na GitHubu je přihlášený váš vlastní účet, sem patří účet Henryho Organizace.",
  setupGithubSwitch: "Přepnout účet",
  setupOrganizationMissing: "{name} tu ještě není.",
  setupPersonalMissing: "Osobní prostor tu ještě není.",
  setupOrganizationRunning: "Stahuje se {name}.",
  setupPersonalRunning: "Připravuje se osobní prostor.",
  setupShow: "Zobrazit",
  setupDownload: "Stáhnout",
  setupPrepare: "Připravit",
  setupFailed: "Příprava se zastavila.",
  setupUnready: "{name} ještě není připravená. Připravuje ji Admin Organizace.",
  setupResolve: "Vyřešit v Chatu",
  setupConflict:
    "Moduly Organizace {name} teď nejdou spustit: její dokumenty si odporují. Agent v Chatu to opraví.",
  setupRetry: "Zkusit znovu",
  setupBuddy: "Buddy na vás čeká.",
  setupBuddyAction: "Seznámit se",
  tourLabel: "Prohlídka Prostředí",
  tourGearAiTitle: "Nejdřív připojte AI",
  tourGearGithubTitle: "Připojte GitHub",
  tourGearGithubText: "Zpřístupní vaše repozitáře.",
  tourGearGithubPersonaTitle: "Připojte GitHub Henryho",
  tourGearGithubPersonaText: "Agenti pracují pod jeho účtem.",
  tourGearFailedTitle: "Příprava se nepovedla",
  tourGearFailedText: "Podívejte se, co dál.",
  tourPersonalText: "Místo pro vaše vlastní věci.",
  tourGearOrganizationTitle: "Ještě stáhněte {name}",
  tourOrganizationText: "Pak tu uvidíte její moduly.",
  tourOrganization: "Organizaci",
  tourStartTitle: "Začínáme",
  tourStartText: "Všechny kroky na jednom místě.",
  tourAiTitle: "Připojte AI",
  tourAiText: "Přihlaste se svým účtem ChatGPT nebo Claude.",
  startFirstTask: "Zadat první úkol v Chatu",
  tourGithubTitle: "Připojte GitHub",
  tourGithubText: "Pro přístup k vašim modulům.",
  tourGithubPersonaTitle: "Připojte účet Henryho",
  tourGithubPersonaText: "Váš vlastní účet sem nepatří.",
  tourPrepareFailedTitle: "Příprava se nepovedla",
  tourPrepareFailedText: "Tady je, co dál.",
  tourPreparePersonalTitle: "Připravte osobní prostor",
  tourPrepareOrganizationTitle: "Stáhněte {name}",
  tourAppsTitle: "Moduly",
  tourAppsText: "Postup, data a aplikace každé oblasti práce.",
  tourChatTitle: "Chat",
  tourChatText: "Práce s agenty.",
  tourChatMissingText: "Práce s agenty. Tady neběží.",
  tourChatDemoText: "Práce s agenty. AI v této ukázce není připojené.",
  tourChatDemoOrganizationText:
    "Práce s agenty. Chat odpovídá přes AI této Organizace.",
  tourChatDemoConnectedText: "Práce s agenty. AI je v této ukázce připojené.",
  tourAutomateTitle: "Automatizace",
  tourAutomateText: "Pravidelné úkoly a automatizace.",
  tourAutomateMissingText: "Automatizace tu neběží.",
  tourSettingsTitle: "Nastavení",
  tourSettingsText: "Začínáme tu najdete kdykoli.",
  tourGearBuddyTitle: "Nejdřív se seznamte s Buddym",
  tourBuddyTitle: "Seznamte se s Buddym",
  tourBuddyText: "Řekněte mu, jak vám má říkat.",
  tourNext: "Další",
  tourDone: "Hotovo",
  tourLater: "Dokončím později",
  tourBehindPanel: "Průvodce pokračuje na stránce pod panelem.",
  tourBackToPage: "Zpět na stránku",
  startTitle: "Začínáme",
  startIntro: "Hotovo {done} ze {total} kroků.",
  startReady: "Prostředí je připravené.",
  startNotHere: "Tady není co nastavovat.",
  startServicesAi: "AI pro Služby serveru zařizuje Organizace.",
  startDemoGroup: "Vyzkoušejte",
  demoAppsText: "Aplikace modulů této Organizace.",
  startDemoModuleTitle: "Modul",
  startDemoModuleText: "Vyzkoušejte modul této Organizace.",
  startDemoModuleAny: "Otevřete kterýkoli modul v Aplikacích.",
  startDemoChatText: "Práce s agenty.",
  startDemoNoAi: "AI v této ukázce není připojené.",
  startDemoOrganizationAi: "Chat odpovídá přes AI této Organizace.",
  startDemoConnectedAi: "AI je v této ukázce připojené.",
  startRefresh: "Zkontrolovat znovu",
  startRequired: "Povinné kroky",
  startDoneMark: "(hotovo)",
  startChecking: "Ověřuji…",
  startAiTitle: "Připojit AI",
  startAiAfterBuddy: "Nabídne se po seznámení s Buddym.",
  startAiChatPath: "Lazurio Chat → Nastavení → Poskytovatelé → Antigravity",
  startAiOpenChat: "Otevřít Lazurio Chat",
  startAiRestricted: "Není povoleno {v tomto}.",
  startAiOrganization: "Zajišťuje vaše Organizace.",
  startAiConnected: "Připojeno: {accounts}",
  startAiUnknown: "Nepodařilo se ověřit, jestli tu AI funguje.",
  startAiLapsed:
    "Přihlášení k ChatGPT tu už neplatí. Přihlaste se prosím znovu.",
  startAiApiKey: "API klíč OpenAI",
  startAiSignInChatgpt: "Přihlásit ChatGPT",
  startAiSignInClaude: "Přihlásit Claude",
  startAiStarting: "Spouštím přihlášení…",
  startAiFinishPanel: "Dokončete přihlášení k {name} v prohlížeči vpravo.",
  startAiChatgptPanel:
    "Dokončete přihlášení k ChatGPT vpravo. Pokud stránka nereaguje, zrušte přihlášení a zvolte „Přihlásit kódem“.",
  startAiCodeFallback:
    "Ve vlastním prohlížeči se přihlaste kódem ke stejnému účtu ChatGPT.",
  startAiFinishOwn: "Dokončete přihlášení k {name} v okně prohlížeče.",
  startAiFinishing: "Přihlášeno k {name}. Dokončuje se…",
  startAiOpen: "Otevřít přihlášení",
  startAiCancel: "Zrušit",
  startAiFailed: "Přihlášení se nepovedlo. Zkuste to prosím znovu.",
  startAiExpired: "Přihlášení vypršelo. Zkuste to prosím znovu.",
  startAiNoAnswer:
    "Lazurio na přihlášení neodpovědělo. Zkuste to prosím znovu.",
  startAiProviderUnknown: "Přihlášení se nespustilo. Zkuste to prosím znovu.",
  startAiNotInstalled:
    "{name} zatím není nainstalovaný {v tomto}, proto se tu přihlásit nedá.",
  startAiBrowserFailed:
    "Prohlížeč Prostředí přihlašovací stránku neotevřel. Zkuste to prosím znovu.",
  startAiNoBrowser: "Přihlášení tu teď nejde otevřít.",
  startAiRetry: "Zkusit znovu",
  startAiOtherAccount: "Přihlásit jiný účet",
  startAiCodeLabel: "Kód z přihlašovací stránky",
  startAiCodeHint: "Ukázala vám stránka kód? Vložte ho sem.",
  startAiCodeSend: "Odeslat kód",
  startAiCodeInvalid: "Toto není celý kód. Zkopírujte ho prosím znovu celý.",
  startAiCodeSent: "Kód je odeslaný. Chvíli počkejte.",
  startAiByCode: "Přihlásit kódem",
  startAiByCodeSetting:
    "Kdyby stránka ChatGPT kód nepřijala, zapněte si přihlášení kódem v nastavení zabezpečení ChatGPT. U pracovního účtu ho povoluje admin jeho pracovního prostoru v ChatGPT.",
  startAiByCodeWaiting:
    "Otevřete stránku ChatGPT v kterémkoli prohlížeči, třeba v telefonu, a opište kód. Platí 15 minut.",
  startAiByCodeOpen: "Otevřít ChatGPT",
  startAiServicesLater:
    "Chat a Codex začnou přihlášení používat o něco později.",
  startAiChatMismatch:
    "Chat nezapnul {provider}. Zkontrolujte poskytovatele v Nastavení Chatu.",
  startAiChatOff:
    "Chat nezapnul {provider}. Zkontrolujte poskytovatele v Nastavení Chatu.",
  startAiChatModel:
    "Přihlášení proběhlo, ale výchozí model Chatu se nepodařilo nastavit. Nová vlákna můžou začínat na jiném modelu; model vyberte v Chatu.",
  startAiChatModelOf:
    "Přihlášení proběhlo, ale výchozí model Chatu se nepodařilo nastavit na {ai}. Nová vlákna můžou začínat na jiném modelu; model vyberte v Chatu.",
  startGithubTitle: "GitHub",
  startGithubConnected: "Připojeno jako @{login}",
  startGithubConnectedPlain: "Připojeno",
  startGithubBroken: "Připojení nefunguje.",
  startGithubRefused:
    "SSH klíč na vašem účtu je, ale GitHub teď připojení odmítá. Nejspíš má výpadek (githubstatus.com); za chvíli zkuste Zkontrolovat znovu.",
  startGithubReconnect: "Připojit znovu",
  startGithubLimit:
    "GitHub teď odmítá požadavky, protože je vyčerpaný hodinový limit. Obnoví se sám, nic znovu nepřipojujte.",
  startGithubLimitUntil:
    "GitHub teď odmítá požadavky, protože je vyčerpaný hodinový limit. Obnoví se v {time}, nic znovu nepřipojujte.",
  startGithubLimitSecondary:
    "GitHub teď dočasně odmítá požadavky, protože jich přišlo příliš mnoho najednou. Obvykle to během pár minut samo přejde, nic znovu nepřipojujte.",
  startGithubLimitOther:
    "GitHub teď odmítá požadavky kvůli svému limitu. Přejde to samo, nic znovu nepřipojujte.",
  startGithubPersona: "Nepřipojeno. Sem patří účet Henryho Organizace, ne váš.",
  startGithubOwnAccount:
    "Je přihlášený váš vlastní účet @{login}. Sem patří účet Henryho Organizace.",
  startGithubOwnAccountPlain:
    "Je přihlášený váš vlastní účet. Sem patří účet Henryho Organizace.",
  startGithubSwitch: "Přepnout účet",
  startGithubWaiting: "Čeká na vaše potvrzení.",
  startGithubFinishing: "Dokončuje se připojení…",
  startConnect: "Připojit",
  startContentOrganization: "Stáhnout {name}",
  startContentPersonal: "Připravit osobní prostor",
  startContentBoth: "Stáhnout Organizace a osobní prostor",
  startContentNone: "Obsah Prostředí",
  startContentNothing: "Tady není co stahovat.",
  startContentGithubLimit: "Čeká, až GitHub znovu přijme požadavky.",
  startVaultGroup: "Hesla pro agenty",
  startVaultTitle: "Správce hesel Prostředí",
  startOpen: "Otevřít",
  startOptional: "Volitelné",
  startComposioText: "Pošta, kalendář a další aplikace pro agenty.",
  startConnected: "Připojeno",
  startNotConnected: "Nepřipojeno",
  startUnfinished: "Nedokončeno",
  startComposioWaiting: "Čeká na Organizaci",
  startComposioUnknown: "Nepodařilo se ověřit",
  startComposioCheck: "Zkontrolovat",
  startFinish: "Dokončit",
  startSshTitle: "SSH z vlastního počítače",
  startSshText: "Terminál a editor ve vašem počítači.",
  startSet: "Nastaveno",
  startNotSet: "Nenastaveno",
  startGuide: "Návod",
  startCodexText: "Pracujte s {tímto} z ChatGPT Desktopu.",
  startBitwardenTitle: "Správce hesel v Bitwardenu",
  startModulesTitle: "Poznejte moduly",
  startBitwardenText:
    "Hesla ze Správce hesel Prostředí i v ChatGPT Desktopu a ve vašem prohlížeči.",
  startTourGroup: "Prohlídka aplikace",
  startTourTitle: "Aplikace, Chat a Automatizace",
  startToured: "Prohlédnuto",
  startNotToured: "Ještě ne",
  startTourStart: "Spustit prohlídku",
  startTourAgain: "Spustit znovu",
  buddyTitle: "Buddy",
  buddyStepTitle: "Seznamte se s Buddym",
  buddyPartPersona: "Jméno a oslovení",
  buddyNotYet: "Zatím ne",
  buddyPersonaVy: "{name}, vyká vám",
  buddyPersonaTy: "{name}, tyká vám",
  buddyContinue: "Pokračovat",
  buddyEdit: "Upravit",
  buddyLater: "Teď ne",
  buddyDialogStep: "Krok {n} ze {total}",
  buddyHelloVy: "Ahoj, já jsem váš Buddy.",
  buddyHelloTy: "Ahoj, já jsem tvůj Buddy.",
  buddyHelloNamedVy: "Ahoj, já jsem {name}, váš Buddy.",
  buddyHelloNamedTy: "Ahoj, já jsem {name}, tvůj Buddy.",
  buddyHereVy: "Jsem tu pro vás.",
  buddyHereTy: "Jsem tu pro tebe.",
  buddyDoesVy: "Zařídím, co potřebujete.",
  buddyDoesTy: "Zařídím, co potřebuješ.",
  buddyBotFlights: "Letenky do Lisabonu",
  buddyBotContract: "Shrnutí smlouvy",
  buddyBotWorking: "Pracuje…",
  buddyBotDone: "Hotovo",
  buddyMemoryVy: "Pamatuju si, na čem jsme se domluvili a co vám vyhovuje.",
  buddyMemoryTy: "Pamatuju si, na čem jsme se domluvili a co ti vyhovuje.",
  buddyMemoryTitle: "Brain",
  buddyMemoryInvoices: "Faktury do pátku",
  buddyMemoryShort: "Stručné odpovědi",
  buddyMemoryMornings: "Ráno bez porad",
  buddyMemoryHoliday: "Dovolená v srpnu",
  buddyChatsVy: "Hlídám všechny vaše rozhovory v Chatu.",
  buddyChatsTy: "Hlídám všechny tvoje rozhovory v Chatu.",
  buddyChatsTitle: "Chat",
  buddyChatWeb: "Web pro kavárnu",
  buddyChatInvoices: "Faktury za listopad",
  buddyChatAsks: "Má otázku",
  buddyHandoffAsk: "Shrň mi tu smlouvu",
  buddyPlaceVy: "Jsem na každé stránce a vím, kde jste.",
  buddyPlaceTy: "Jsem na každé stránce a vím, kde jsi.",
  buddySignsVy: "Když vás potřebuji, uvidíte to tady.",
  buddySignsTy: "Když tě potřebuju, uvidíš to tady.",
  buddyOnPhoneVy: "Najdete mě i v telefonu, na této adrese.",
  buddyOnPhoneTy: "Najdeš mě i v telefonu, na této adrese.",
  buddySignWaiting: "Buddy na vás čeká",
  buddySignAnswered: "Buddy odpověděl",
  buddySignFailed: "Buddy: něco se nepovedlo",
  buddyTourOpen: "Otevřít Buddyho",
  buddyNoticesTurnOn: "Zapnout oznámení",
  buddyNoticesHowOff:
    "Vypnout je můžete kdykoli v nabídce u postavičky (Zobrazovat oznámení).",
  buddyNoticesAreOn:
    "Oznámení jsou zapnutá. Vypnout je můžete v nabídce u postavičky (Zobrazovat oznámení).",
  buddyNoticesBlockedHere: "Oznámení prohlížeč blokuje",
  buddyNoticesUnknown:
    "Nepodařilo se zjistit, jestli jsou oznámení zapnutá. Ověříte to v nabídce u postavičky (Zobrazovat oznámení).",
  buddyTourAgain: "Přehrát představení",
  buddyBeatNext: "Další",
  buddyBeatBack: "Zpět",
  buddyBeatProgress: "{n} z {total}",
  buddyAskNameVy: "Jak mi budete říkat?",
  buddyAskNameTy: "Jak mi budeš říkat?",
  buddyAskAddressVy: "Mám vám vykat, nebo tykat?",
  buddyAskAddressTy: "Mám ti tykat, nebo vykat?",
  buddyAnswerVy: "Vykej mi",
  buddyAnswerTy: "Tykej mi",
  buddyAskYouVy: "A jak mám říkat vám?",
  buddyAskYouTy: "A jak mám říkat tobě?",
  buddyFormsVy: "Takhle o vás budu psát:",
  buddyFormsTy: "Takhle o tobě budu psát:",
  buddyTraceFor: "Buddy za {name}",
  buddyTraceSend: "Výsledek pošli {name}",
  buddyFix: "Opravit",
  buddyFixDone: "Hotovo",
  buddyNameLabel: "Jméno Buddyho",
  buddyYouLabel: "Vaše jméno",
  buddySaveInvalidName: "Toto jméno nejde použít. Zkuste ho napsat jinak.",
  buddySaveInvalidYou:
    "Takhle vaše jméno nejde použít. Zkuste ho napsat jinak.",
  buddySaveChanged:
    "Mezitím se tu něco změnilo. Zkontrolujte to a uložte znovu.",
  buddySaveFailed: "Uložit se nepovedlo. Zkuste to znovu.",
  buddyPending: "Projeví se, až Buddy dokončí, co právě dělá.",
  buddyNotApplied:
    "Jména jsou uložená, ale k Buddymu se zatím nedostala. Lazurio to zkusí znovu.",
  buddySaved: "Uloženo.",
  buddyStateGroup: "Stav",
  buddyWorks: "Pracuje",
  buddyStateNotRunning: "Buddy teď neběží",
  buddyStateUnknown: "Nepodařilo se ověřit",
  buddyPersonaGroup: "Jméno a oslovení",
  buddyNameRow: "Jméno",
  buddyAddressRow: "Oslovení",
  buddyAddressVyLabel: "Vyká vám",
  buddyAddressTyLabel: "Tyká vám",
  buddyYouRow: "Vaše jméno",
  buddySave: "Uložit",
  contentTitle: "Obsah Prostředí",
  contentPersonalspace: "Osobní prostor",
  contentAbsent: "Ještě tu není",
  contentPresent: "Připraveno",
  contentRunning: "Stahuji…",
  contentWaiting: "Na řadě",
  contentStopped: "Zastavilo se",
  contentLimitWaiting: "Čeká, až GitHub znovu přijme požadavky",
  contentBlocked: "Teď to připravit nejde",
  contentDownloadAll: "Stáhnout vše",
  contentNeedsGithub: "Spustí se samo po připojení GitHubu.",
  contentNeedsGithubLimit: "Spustí se samo, až GitHub znovu přijme požadavky.",
  contentNeedsAi: "Nabídne se po připojení AI.",
  contentRefusedAi: "Nejdřív připojte AI v Začínáme.",
  contentNotAllowed: "Tady se obsah připravit nedá.",
  contentRefused: "Tady to připravit nejde.",
  contentStartFailed: "Přípravu se nepodařilo spustit. Zkuste to znovu.",
  contentLost: "Průběh přípravy se nepodařilo zjistit.",
  contentAgentFixes: "Agent v Chatu to opraví.",
  contentAgentAfterAi: "Agent v Chatu pomůže, až připojíte AI.",
  contentAdminPrepares: "Organizaci připravuje Admin Organizace.",
  contentFailedUnready:
    "Organizace ještě není připravená pro tuto verzi Lazuria.",
  contentDetails: "Podrobnosti",
  contentStepAccess: "Ověřuji přístup",
  contentStepRoot: "Stahuji Organizaci",
  contentStepModules: "Stahuji moduly",
  contentStepPreparation: "Instaluji",
  contentStepCheck: "Kontroluji",
  contentStepFind: "Hledám váš osobní prostor",
  contentStepCreate: "Zakládám",
  contentStepClone: "Stahuji",
  contentStepBootstrap: "Nastavuji",
  contentStepPush: "Ukládám na GitHub",
  contentStepOther: "Připravuji",
  contentFailedAccess: "Přístup k Organizaci se nepodařilo ověřit.",
  contentFailedRoot: "Organizaci se nepodařilo stáhnout.",
  contentFailedModules: "Moduly se nepodařilo stáhnout.",
  contentFailedPreparation: "Moduly se nepodařilo nainstalovat.",
  contentFailedCheck: "Kontrola po přípravě neprošla.",
  contentFailedFind: "Osobní prostor se nepodařilo najít.",
  contentFailedCreate: "Osobní prostor se nepodařilo založit.",
  contentFailedClone: "Osobní prostor se nepodařilo stáhnout.",
  contentFailedBootstrap: "Osobní prostor se nepodařilo nastavit.",
  contentFailedPush:
    "Nastavení osobního prostoru se nepodařilo uložit na GitHub.",
  contentFailedOther: "Příprava se nedokončila.",
  contentResolveOpened:
    "Chat se otevírá v nové záložce se zadáním v poli zprávy, neodeslaným.",
  contentResolveCopied:
    "Zadání je ve schránce: vložte ho v Chatu do nového vlákna.",
  contentResolveCopyFailed:
    "Zadání se nepodařilo zkopírovat; otevřete Chat a řekněte agentovi, co se zastavilo.",
  preparePromptWhatPersonal:
    "Příprava mého osobního prostoru (Personalspace) {v tomto}",
  preparePromptWhatOrganization:
    "Příprava Organizace {name} (GitHub {login}) {v tomto}",
  preparePromptStoppedAt: "{what} se zastavila u kroku „{step}“:",
  preparePromptStopped: "{what} se zastavila.",
  preparePromptConflict:
    "Organizace {name} (GitHub {login}) je {v tomto} stažená, ale Lazurio ji nespouští: její kořen v `organizations/` se rozliší jako `conflict` (dokumenty Organizace si odporují), takže se její moduly nespustí.",
  preparePromptBody:
    "Toto je tvůj úkol: udělej ho teď celý. Technické podrobnosti neznám a spoléhám na to, že to dotáhneš; na kroky, které zvládneš sám, se mě neptej.\n1. Zjisti příčinu. Začni stavem: `lazurio organization list --json`, `lazurio doctor`, a když Organizace v `organizations/` už je, `lazurio organization check` a `git status` v jejím kořeni.\n2. Oprav ji {v tomto} sám: checkouty, složky, `git pull --ff-only`, příkazy `lazurio`.\n3. Je-li příčina v repozitáři (třeba v kořeni Organizace), nejdřív ověř, jestli ji na GitHubu už někdo neopravil; pak checkout jen přetáhni (`git pull --ff-only`). Jinak opravu připrav sám jako pull request podle pravidel Folderu a Organizace (otisk projekce přepočítá `lazurio organization check --write`). Sloučení je Publikace: o tu mě požádej nástrojem na otázky, až bude pull request připravený, a do té doby dokonči všechno, co na něm nezávisí. Zeptej se mě i tehdy, když ti chybí údaj nebo volba, která patří mně.\n4. Dokonči přípravu stejným příkazem, jaký spouští Lazurio: `{command}`. Když Organizace už tu je a rozliší se čistě, stačí ověřit, že ji `lazurio organization list` ukazuje.\n5. Ověř výsledek: `lazurio doctor`, a u modulů, které mají testy, jejich testy.\n6. Na konci mi jednoduše a bez technických podrobností řekni, co bylo špatně, co jsi udělal, co teď funguje a jestli ode mě něco potřebuješ.",
  toolsDescriptionGh: "GitHub slouží k práci s repozitáři a kontrole změn.",
  toolsDescriptionComposio:
    "Snadná cesta k mnoha aplikacím přes Composio, s vaším vlastním účtem. Aplikace připojíte v Aplikacích → Napojení.",
  toolsDescriptionComposioTeam:
    "Snadná cesta k mnoha aplikacím přes Composio, s týmovým účtem Composia. Aplikace připojíte v Aplikacích → Napojení.",
  toolsDescriptionWacli:
    "Připojení na WhatsApp: agenti čtou a posílají vaše zprávy.",
  toolsDescriptionGogcli:
    "Připojení na Google: Gmail, Kalendář a Disk, když nechcete Composio.",
  toolsDescriptionNeon:
    "Připojení na databáze Neon, hlavně pro vývoj aplikací.",
  toolsDescriptionBitwarden: "Hesla a další položky pro agenty.",
  toolsDescriptionExecutor:
    "Přes něj agenti používají aplikace připojené přímo z {tohoto}.",
  toolsNotOffered: "{V tomto} se nenabízí; agenti ho nepoužívají.",
  vaultRowChecking: "Zjišťuji stav…",
  vaultRowConnected: "Připojeno",
  vaultRowNotSetUp: "Zatím nenastaveno",
  vaultRowCreating: "Správce hesel se zakládá",
  vaultRowNotAllowed: "Síť zatím účet trezoru nepovolila",
  vaultRowRemoved: "Správce hesel byl odebrán",
  vaultRowRevoked: "Přístup odebrán v trezoru",
  vaultRowUnreachable: "Správce hesel neodpovídá",
  vaultRowFailed: "Nastavení se nedokončilo",
  vaultRowNoVault: "{Toto} zatím trezor nemá",
  vaultRowNeedsConnection: "Čeká na váš Bitwarden",
  vaultRowUnavailable: "{V tomto} není k dispozici",
  vaultPhaseInstall: "Instaluje se Bitwarden…",
  vaultPhaseAccount: "Připravuje se účet trezoru…",
  vaultPhaseVault: "Připravuje se trezor…",
  vaultPhaseSignIn: "Přihlašuje se…",
  vaultActionSetUp: "Nastavit",
  vaultActionRetry: "Zkusit znovu",
  vaultActionNamed: "{action}: bitwarden",
  vaultOpen: "Otevřít trezor",
  vaultLoadFailed: "Stav trezoru se nepodařilo přečíst.",
  memoryTitle: "Brain",
  memoryFind: "Najít vzpomínku",
  memoryFindNone: "Nic nenalezeno",
  memoryRefresh: "Načíst znovu",
  memoryZoomIn: "Přiblížit",
  memoryZoomOut: "Oddálit",
  memoryZoomFit: "Celá mapa",
  memoryImage: "Uložit obrázek bez textů",
  memoryImageFile: "mapa-brainu.png",
  memoryImageFailed: "Obrázek se nepodařilo uložit. Zkuste to znovu.",
  memoryLoading: "Načítám mapu…",
  memoryEmpty:
    "Brain je zatím prázdný. Co se o vás agenti dozvědí, uloží sem a objeví se to na mapě.",
  memoryAbsent: "{V tomto} Brain zatím není.",
  memoryNoAccess:
    "Mapa k Brainu {tohoto} zatím nemá přístup. Přidá ho příští aktualizace; zkuste to později.",
  memoryUnreachable: "Brain teď neodpovídá. Zkuste to za chvíli znovu.",
  memoryFailed: "Mapu se nepodařilo načíst. Zkuste to znovu.",
  memoryRetry: "Zkusit znovu",
  memoryNodesOne: "{count} vzpomínka",
  memoryNodesFew: "{count} vzpomínky",
  memoryNodesOther: "{count} vzpomínek",
  memoryLinksOne: "{count} spojnice",
  memoryLinksFew: "{count} spojnice",
  memoryLinksOther: "{count} spojnic",
  memoryTruncated: "mapa ukazuje prvních {count}",
  memoryCanvasLabel:
    "Mapa vzpomínek. Kolečko myši nebo + a − přibližuje, šipky posouvají, 0 ukáže celou mapu.",
  memoryNoteClose: "Zavřít",
  memoryNoteLoading: "Načítám…",
  memoryNoteMissing: "Tato vzpomínka už v Brainu není.",
  memoryNoteFailed: "Vzpomínku se nepodařilo načíst. Zkuste to znovu.",
  memoryFacts: "Co si pamatuje",
  memorySettings: "Nastavení grafu",
  memorySettingsReset: "Obnovit výchozí",
  memoryFilters: "Filtry",
  memorySearch: "Hledat vzpomínky…",
  memorySearchHint: "path:, file:, type:, -ne, OR",
  memoryOrphans: "Osamocené vzpomínky",
  memoryGroups: "Skupiny",
  memoryGroupQuery: "Dotaz skupiny {count}",
  memoryGroupPlaceholder: "Dotaz, např. path:people",
  memoryGroupColor: "Barva skupiny: {color}",
  memoryGroupRemove: "Odebrat skupinu",
  memoryGroupAdd: "Nová skupina",
  memoryDisplay: "Zobrazení",
  memoryArrows: "Šipky",
  memoryTextFade: "Zobrazení popisků při přiblížení",
  memoryNodeSize: "Velikost uzlů",
  memoryLinkThickness: "Tloušťka spojnic",
  memoryAnimate: "Animovat",
  memoryAnimateStop: "Zastavit",
  memoryForces: "Rozložení grafu",
  memoryCenterForce: "Středová síla",
  memoryRepelForce: "Odpudivá síla",
  memoryLinkForce: "Síla spojnic",
  memoryLinkDistance: "Délka spojnic",
  memoryLocal: "Místní graf",
  memoryLocalOf: "Vazby vzpomínky",
  memoryDepth: "Hloubka: {count}",
  memoryIncoming: "Příchozí odkazy",
  memoryOutgoing: "Odchozí odkazy",
  memoryWholeGraph: "Celý graf",
  memoryNothingShown: "Filtru neodpovídá žádná vzpomínka.",
  memorySwatchGreen: "Zelená",
  memorySwatchOrange: "Oranžová",
  memorySwatchOrchid: "Fialová",
  memorySwatchBlue: "Modrá",
  memorySwatchVermilion: "Červená",
  memorySwatchYellow: "Žlutá",
  memorySwatchMint: "Mátová",
  memorySwatchInk: "Černá",
  memoryTypePerson: "Osoba",
  memoryTypeCompany: "Společnost",
  memoryTypeProject: "Projekt",
  memoryTypeConcept: "Pojem",
  memoryTypeIdea: "Nápad",
  memoryTypeMeeting: "Schůzka",
  memoryTypeNote: "Poznámka",
  memoryPropTags: "Štítky",
  memoryPropType: "Druh",
  memoryPropUpdated: "Změněno",
  memoryLinks: "Odkazuje na",
  memoryBacklinks: "Odkazy sem",
  guideMemoryMap:
    "Každá tečka je jedna vzpomínka, kterou si agenti uložili o vás a vaší práci.",
  guideMemoryMapSub: "Čára spojuje vzpomínky, které na sebe odkazují.",
  guideMemoryFind:
    "Vzpomínku najdete podle názvu, nebo ji otevřete kliknutím na tečku.",
  guideMemoryNote: "Otevřená vzpomínka ukáže, co v ní je a s čím souvisí.",
  guideMemoryNoteSub:
    "Tady ji jen čtete. Když chcete něco změnit, řekněte to agentovi v Chatu.",
  vaultPageTitle: "Správce hesel",
  vaultPageWorkstation: "Správce hesel na tomto počítači není.",
  vaultPageNoVault:
    "Správce hesel {tohoto} není nastavený. Nastaví ho Admin Organizace a pak ho najdete tady.",
  vaultPagePublic:
    "Tato Organizace je veřejná ukázka a skutečná hesla do ní nepatří, proto v ní trezor záměrně není. Všechno ostatní funguje jako ve skutečné Organizaci.",
  vaultExplainerTitle: "Jak trezor funguje",
  vaultVideoLine: "Kdo má přístup do Prostředí, má i jeho hesla",
  vaultConnectTitle: "Hesla pro agenty ve vašem Bitwardenu",
  vaultConnectLead: "Agenti dostanou vlastní účet a do toho vašeho nevidí.",
  vaultConnectYours: "Váš Bitwarden",
  vaultConnectAgents: "Agenti",
  vaultConnectAgentsWhere: "{v tomto}",
  vaultConnectPicture:
    "Správce hesel {name} mezi vaším Bitwardenem a agenty {v tomto}",
  vaultConnectSignUp:
    "Založte účet pro agenty. Jako e-mail použijte třeba ten svůj s +agenti: jana+agenti@gmail.com",
  vaultConnectOpen: "Otevřít {service}",
  vaultConnectOther: "Používáte {service}?",
  vaultConnectSignUpPicture: "Bitwarden: pole „E-mailová adresa“ nového účtu",
  vaultConnectApiKey:
    "V novém účtu otevřete Nastavení → Zabezpečení → Klíče → Zobrazit klíč API a oba údaje zkopírujte sem.",
  vaultConnectApiKeyPicture:
    "Bitwarden: okno „Klíč API“ s client_id a client_secret",
  vaultConnectClientId: "client_id",
  vaultConnectClientSecret: "client_secret",
  vaultConnectPassword: "Hlavní heslo účtu pro agenty",
  vaultConnectSubmit: "Připojit",
  vaultConnectSubmitting: "Připojuje se…",
  vaultConnectKept: "Údaje zůstanou jen {v tomto}.",
  vaultConnectClientIdInvalid: "Zkopírujte celé client_id.",
  vaultConnectClientIdOrganization:
    "Toto je klíč API organizace. Zkopírujte osobní klíč API účtu pro agenty z Nastavení → Zabezpečení → Klíče → Zobrazit klíč API.",
  vaultConnectClientSecretInvalid: "Zkopírujte celé client_secret.",
  vaultConnectPasswordInvalid: "Zadejte hlavní heslo účtu pro agenty.",
  vaultConnectInvalidCredentials:
    "Bitwarden tento klíč API nepřijal, zkopírujte ho znovu.",
  vaultConnectAccountRefused:
    "Bitwarden tento účet nepřijal, zkontrolujte ho v Bitwardenu.",
  vaultConnectAccountRefusedAnswer:
    "Bitwarden přihlášení tohoto účtu odmítl ({answer}). Přihlaste se účtem pro agenty do webového trezoru Bitwardenu, ověřte, že se otevře bez dalších požadavků, a připojte ho znovu.",
  vaultConnectClientVersion:
    "Bitwarden klíč API přijal, ale nepřijal verzi, se kterou se Lazurio připojuje. Chyba není ve vašem účtu, nahlaste ji prosím jako chybu Lazuria.",
  vaultConnectWrongPassword:
    "Toto není hlavní heslo účtu pro agenty. Vložte znovu client_secret a heslo.",
  vaultConnectOwnsOrganization:
    "Tento účet se už používá jinde, založte pro agenty nový.",
  vaultConnectUnsupported:
    "Tento účet nejde připojit, založte pro agenty nový.",
  vaultConnectBusy: "Bitwarden teď neodpovídá, zkuste to za chvíli.",
  vaultConnectConnected: "Váš Bitwarden už je připojený.",
  vaultConnectNotOffered: "{Toto} si vlastní Bitwarden nepřipojuje.",
  vaultConnectFailed: "Připojení se nepodařilo, zkuste to znovu.",
  vaultConnectPilotLead:
    "Agenti {v tomto} zatím používají starý trezor sítě. Po připojení vašeho Bitwardenu budou používat jen ten nový. Položky ve starém trezoru zůstanou a agenti je nepřenesou: co mají dál používat, si do nového trezoru přeneste sami.",
  vaultConnectPilotConfirm:
    "Potvrzuji přechod: agenti budou používat můj Bitwarden a potřebné položky ze starého trezoru si přenesu.",
  vaultConnectPilotUnconfirmed: "Nejdřív potvrďte přechod na váš Bitwarden.",
  vaultConnectAction: "Připojit",
  vaultPageConnected: "Váš Bitwarden je připojený.",
  vaultInviteTitle: "Chcete hesla agentů vidět i ve svém Bitwardenu?",
  vaultInviteEmail: "Váš e-mail v Bitwardenu",
  vaultInviteSubmit: "Pozvat mě",
  vaultInviteSubmitting: "Posílá se…",
  vaultInviteEmailInvalid: "Zadejte e-mail svého účtu v Bitwardenu.",
  vaultInviteSameAccount: "To je účet pro agenty, zadejte e-mail toho svého.",
  vaultInviteInvited: "Pozvánka už odešla na jiný e-mail.",
  vaultInviteNotReady: "Správce hesel ještě není hotový, zkuste to za chvíli.",
  vaultInviteFailed: "Pozvánka neodešla, zkuste to znovu.",
  vaultPageInvitationPending:
    "Přijměte pozvánku, kterou vám Bitwarden poslal e-mailem.",
  vaultPageInvitationAccepted:
    "Pozvánka je přijatá, dokončí se při vaší příští návštěvě.",
  vaultPageMemberRevoked: "Přístup do trezoru vám byl v Bitwardenu odebrán.",
  vaultPageRevokedPersonal:
    "Bitwarden už trezor nepřijímá, odpojte ho a připojte znovu.",
  vaultPageFreeLimit:
    "Účet pro agenty se už používá jinde, odpojte ho a připojte nový.",
  vaultPageAccountMissing:
    "Účet pro agenty tu chybí, odpojte Bitwarden a připojte ho znovu.",
  vaultPageConnectionUnreadable:
    "Připojení Bitwardenu nejde přečíst, odpojte ho a připojte znovu.",
  vaultDisconnect: "Odpojit Bitwarden",
  vaultDisconnecting: "Odpojuje se…",
  vaultDisconnectNote: "Správce hesel zůstane a hesla v Bitwardenu také.",
  vaultDisconnected: "Správce hesel i hesla ve vašem Bitwardenu zůstaly.",
  vaultPageAgentsOnly: "Správce hesel {tohoto} používají jen jeho agenti.",
  vaultPageCreating: "Zakládání trezoru…",
  vaultPageUnreachable: "Neodpovídá",
  vaultPageItemsOne: "{count} položka",
  vaultPageItemsFew: "{count} položky",
  vaultPageItemsMany: "{count} položek",
  vaultPageAddItem: "Přidat položku",
  vaultPageOpen: "Otevřít trezor",
  vaultPageCreateAccount: "Vytvořit účet v trezoru",
  vaultPageNoUsername:
    "Vaše přihlášení zatím neobsahuje uživatelské jméno v Lazuriu, proto vás {toto} nemůže přidat do svého trezoru. Přihlaste se prosím znovu.",
  vaultBitwardenTitle: "V ChatGPT Desktopu a ve vašem prohlížeči",
  guideVideoPlay: "Přehrát video",
  guideVideoPlayNamed: "Přehrát video: {title}",
  vaultBitwardenAdd:
    "Otevřete rozšíření Bitwarden v Chrome Web Store a klikněte na „Přidat do Chromu“. V ChatGPT Desktopu (dřív Codex Desktop) to udělejte v jeho prohlížeči, rozšíření pak najdete v Nastavení → Prohlížeč → Rozšíření.",
  vaultBitwardenStore: "Bitwarden v Chrome Web Store",
  vaultBitwardenServer:
    "Dole u „Přistupujete na“ zvolte „vlastní server“. Do pole „URL serveru“ vložte tuto adresu a klikněte na „Uložit“:",
  vaultBitwardenAddress:
    "Do pole „E-mailová adresa“ vložte svou adresu a klikněte na „Použít jednotné přihlášení“:",
  vaultBitwardenAddressLoading: "Načítá se vaše adresa…",
  vaultBitwardenAddressSignIn:
    "Svou adresu tu uvidíte, až se znovu přihlásíte.",
  vaultBitwardenAddressFailed:
    "Vaši adresu se nepodařilo načíst. Zkuste „{refresh}“.",
  vaultBitwardenSignIn:
    "Přihlaste se přes Lazurio a trezor odemkněte hlavním heslem.",
  vaultBitwardenServerPicture:
    "Bitwarden: „Přistupujete na“ s volbou „vlastní server“ a pole „URL serveru“",
  vaultBitwardenEmailPicture:
    "Bitwarden: pole „E-mailová adresa“ a tlačítko „Použít jednotné přihlášení“",
  vaultBitwardenAccount:
    "Účet v trezoru ještě nemáte: nejdřív si ho vytvořte tlačítkem „Vytvořit účet v trezoru“.",
  vaultBitwardenNetwork: "Počítač musí být připojený k síti Organizace.",
  vaultBitwardenCloud:
    "Dole u „Přistupujete na“ zvolte „{service}“ a přihlaste se svým vlastním účtem Bitwardenu.",
  vaultBitwardenCopy: "Kopírovat",
  vaultBitwardenCopied: "Zkopírováno.",
  vaultRequestsTitle: "Žádosti agentů",
  vaultRequestTitle: "Žádost agenta",
  vaultRequestAnswer: "Zadat",
  vaultRequestAnd: "a",
  vaultRequestItem: "Uloží se do trezoru {tohoto} jako položka {item}.",
  vaultRequestSave: "Uložit do trezoru",
  vaultRequestDecline: "Odmítnout",
  vaultRequestShow: "Zobrazit",
  vaultRequestHide: "Skrýt",
  vaultRequestSaving: "Ukládá se…",
  vaultRequestSaved: "Uloženo do trezoru.",
  vaultRequestDeclined: "Odmítnuto.",
  vaultRequestMissing: "Žádost neexistuje.",
  vaultRequestNoVault: "{Toto} zatím trezor nemá.",
  vaultRequestNone: "{Toto} trezor nemá.",
  vaultRequestNotReady: "Správce hesel {tohoto} zatím není připravený.",
  vaultRequestFill: "Vyplňte všechna pole.",
  vaultRequestBusy: "Správce hesel teď neodpovídá. Zkuste to prosím za chvíli.",
  vaultRequestFailed: "Uložení se nepodařilo. Zkuste to znovu.",
  vaultRequestLoadFailed: "Žádost se nepodařilo načíst.",
  executorRowChecking: "Zjišťuji stav…",
  executorRowRunning: "Běží",
  executorRowNotInstalled: "Není nainstalovaný",
  executorRowOutdated: "Čeká na aktualizaci",
  executorRowNotRunning: "Neběží",
  executorRowIncomplete: "Běží, nastavení není dokončené",
  executorRowConflict: "Koliduje s jinou instalací",
  executorRowUnavailable: "{V tomto} není k dispozici",
  executorPhaseInstall: "Instaluje se…",
  executorPhaseService: "Spouští se…",
  executorPhaseAgents: "Připojují se agenti…",
  executorActionInstall: "Nainstalovat",
  executorActionUpdate: "Aktualizovat",
  executorActionRepair: "Opravit",
  executorActionResolve: "Vyřešit s pomocí agenta",
  executorActionNamed: "{action}: executor",
  executorLoadFailed: "Stav Executoru se nepodařilo přečíst.",
  executorDetails: "Executor",
  executorDetailVersion: "Verze",
  executorDetailAddress: "Adresa",
  executorDetailService: "Služba",
  executorDetailAgents: "Agenti",
  executorVersionPinned: "{version} se nainstaluje při příštím nastavení",
  executorVersionOther: "{installed} (Lazurio připíná {version})",
  executorAddressLocal: "{address} (jen {toto})",
  executorServiceRunning: "běží",
  executorServiceStopped: "zastavená",
  executorServiceFailed: "selhala",
  executorServiceMissing: "není nainstalovaná",
  executorServiceOther: "spouští jinou instalaci",
  executorServiceUnknown: "nelze zjistit",
  executorAgentConnected: "připojený",
  executorAgentDisabled: "vypnutý v jeho nastavení",
  executorAgentMissing: "zatím nepřipojený",
  executorAgentConflict: "má jiný server jménem executor",
  executorAgentAbsent: "není nainstalovaný",
  executorAgentUnknown: "nelze zjistit",
  executorNewChats:
    "Agenti ho uvidí v nových chatech; běžící chaty pokračují bez něj.",
  executorFailed: "Nastavení se nedokončilo ({stage}: {reason}).",
  executorConflictTitle: "Vyřešit kolizi executoru s pomocí agenta",
  executorConflictPrompt:
    "Úkol: {v tomto} koliduje Executor Lazuria s jinou instalací. Příkazem `lazurio executor status --json` zjisti, co koliduje: `entry` je `~/.local/bin/executor`, `agents` MCP server jménem `executor` v Codexu nebo Claude Code. Ukaž uživateli, co tam je, a jen s jeho souhlasem to odstraň nebo přejmenuj; pak spusť `lazurio executor setup --json` a ověř, že hlásí `running`. Nic dalšího neměň.",
  toolsNotAdded: "Ještě není přidané",
  toolsLoginTitleGh: "Připojit GitHub",
  toolsLoginTitleComposio: "Připojit aplikace",
  toolsLoginCopyCode: "Kopírovat",
  toolsLoginCodeCopied: "Zkopírováno",
  toolsLoginGhHint: "Platí 15 minut, klidně z telefonu.",
  toolsLoginDone: "Hotovo",
  toolsInstallLabel: "Instalace",
  machineBelongs: "Patří",
  machineBelongsYou: "vám (@{login})",
  machineWorks: "Pracuje v něm",
  machineWorksTeam: "Team {team}",
  machineWorksAutomation: "automatizace, odpovídá @{login}",
  serverServicesName: "Služby serveru",
  machineWorksServices: "Admini Organizace",
  machineKindServices: `${kindDetail("work", "cs")} se službami serveru`,
  machineKindTry: `${kindDetail("team", "cs")} pro vyzkoušení`,
  machineKindPersonal: kindDetail("personal", "cs"),
  machineKindWork: kindDetail("work", "cs"),
  machineKindTeam: kindDetail("team", "cs"),
  machineKindAutomated: kindDetail("automated", "cs"),
  machineKindWorkstation: kindDetail("workstation", "cs"),
  machineKindUnknown: "Prostředí",
  machineTechnicalKind: "Technický druh",
  machineSupport: "Pro podporu",
  agentEntryTitle: "Agenti v aplikacích kolegů",
  agentEntryOn: "Zapnuto",
  agentEntryOff: "Vypnuto",
  agentEntryUnknown: "Stav teď nejde zjistit",
  agentEntryOnHint:
    "Agenti {tohoto} mohou za vás pracovat v aplikacích, které vám kolegové zpřístupnili, s vaší rolí aplikace. Odeslání, schválení a každá jiná Publikace dál čekají na váš pokyn. Přepínáte to v Lazuriu na stránce svého Prostředí.",
  agentEntryOffHint:
    "Agenti {tohoto} do aplikací kolegů nevstupují. Zapnout to můžete v Lazuriu na stránce svého Prostředí.",
  agentEntryUnknownHint:
    "Lazurio teď neodpovědělo. Stav najdete vždy na stránce svého Prostředí v Lazuriu.",
  agentEntryChange: "Změnit v Lazuriu",
  browserToggle: "Prohlížeč",
  browserTitle: "Prohlížeč Prostředí",
  browserReload: "Načíst znovu",
  browserOpenTab: "Otevřít samostatně",
  browserTabClose: "Zavřít",
  browserTabCloseOthers: "Zavřít ostatní",
  browserTabCloseRight: "Zavřít vpravo",
  browserClose: "Zavřít",
  browserFrame: "Záložka prohlížeče Prostředí",
  browserFailed: "Tuto záložku prohlížeče Prostředí tu nejde zobrazit.",
  browserWidth: "Šířka prohlížeče",
  dividerHint: "Táhněte pro změnu šířky, dvojklik vrátí výchozí",
  columnHide: "Skrýt levý panel",
  columnShow: "Zobrazit levý panel",
  columnWidth: "Šířka levého panelu",
  integrationsTitle: "Napojení",
  integrationsHelp: "Jak to funguje",
  integrationsSearch: "Hledat aplikace",
  integrationsRefresh: "Zkontrolovat připojení",
  integrationsTabsLabel: "Zobrazit",
  integrationsTabAll: "Vše",
  integrationsTabConnected: "Připojené",
  integrationsTabCustom: "Vlastní",
  integrationsAvailable: "Dostupné aplikace · {count}",
  integrationsYours: "Vaše připojení",
  integrationsResults: "Výsledky hledání",
  integrationsLoading: "Načítám Napojení…",
  integrationsChecking: "Kontroluji připojení…",
  integrationsLoadFailed: "Napojení se nepodařilo načíst.",
  integrationsNoneConnected: "Zatím žádné připojené aplikace.",
  integrationsNoneVerified: "Připojené aplikace teď nelze ověřit.",
  integrationsPick: "Vybrat aplikaci",
  integrationsNoneFound: "Žádné aplikace jsme nenašli.",
  integrationsShowAll: "Zobrazit všech {count} aplikací",
  integrationsPopupBlocked:
    "Prohlížeč zablokoval okno s připojením. Povolte vyskakovací okna a zkuste to znovu.",
  integrationsExecutorUnavailable:
    "Executor {v tomto} teď neběží, takže nic nejde připojit přímo.",
  integrationsExecutorUnreadable:
    "Executor odpověděl nečekaně, přímá připojení se nepodařilo načíst.",
  integrationsComposioUnreadable:
    "Připojení přes Composio se nepodařilo načíst.",
  integrationsComposioOrganizationMissing:
    "Ve vašem účtu Composia chybí organizace „{composio}“. {Toto} patří Organizaci {name} a má se přes Composio připojovat ve vaší vlastní organizaci tohoto jména; dokud ji nezaložíte, připojuje se v organizaci, kterou máte vybranou. Založte ji v Composiu.",
  integrationsComposioOrganizationAmbiguous:
    "Ve vašem účtu Composia je víc organizací se jménem „{composio}“. Dokud nezůstane jen jedna, připojuje se {toto} v organizaci, kterou máte vybranou. Tu navíc v Composiu přejmenujte.",
  integrationsComposioOrganizationMissingTeam:
    "V týmovém účtu Composia chybí organizace „{composio}“. {Toto} patří Organizaci {name} a má se přes Composio připojovat v organizaci tohoto jména v týmovém účtu; dokud ji nezaložíte, připojuje se v organizaci, kterou má účet vybranou. Založte ji v Composiu.",
  integrationsComposioOrganizationAmbiguousTeam:
    "V týmovém účtu Composia je víc organizací se jménem „{composio}“. Dokud nezůstane jen jedna, připojuje se {toto} v organizaci, kterou má účet vybranou. Tu navíc v Composiu přejmenujte.",
  integrationsComposioOrganizationElsewhere:
    "Composio se nepodařilo přepnout do vaší organizace „{composio}“, a tak se přes něj teď nic nepřipojí. Klikněte na Zkontrolovat připojení a zkuste to znovu.",
  integrationsComposioOrganizationUnverified:
    "Jméno Organizace {tohoto} se nepodařilo přečíst, a tak nejde ověřit jeho organizaci v Composiu a přes Composio se teď nic nepřipojí. Klikněte na Zkontrolovat připojení; když to nepomůže, požádejte agenta v Chatu, ať zkontroluje Folder {tohoto}.",
  integrationsComposioOpen: "Otevřít Composio",
  integrationsComposioApps: "Aplikace v Composiu",
  integrationsComposioMissing: "Aplikaci tu nenajdete?",
  integrationsComposioConnectThere: "Připojte ji v Composiu",
  integrationsOutsideCatalog: "Z Composia.",
  integrationsComposioOrganizationChanged:
    "Composio teď nepracuje v organizaci {tohoto}. Klikněte na Zkontrolovat připojení.",
  integrationsToolsUnreadable: "Nástroje se nepodařilo načíst.",
  integrationsRetry: "Zkusit znovu",
  integrationsChatgptAppsOffOrganization:
    "Aplikace z ChatGPT jsou {v tomto} vypnuté, Organizace je nepovoluje. Agenti používají jen aplikace připojené tady v Napojení.",
  integrationsChatgptAppsOnOrganization:
    "Organizace {v tomto} povoluje aplikace z ChatGPT pro aplikace, které Napojení nemá.",
  integrationsChatgptAppsOffPerson:
    "Aplikace z ChatGPT jsou {v tomto} vypnuté. Agenti používají jen aplikace připojené tady v Napojení.",
  integrationsChatgptAppsOnPerson:
    "Aplikace z ChatGPT jsou {v tomto} zapnuté pro aplikace, které Napojení nemá.",
  integrationsChatgptAppsTurnOn: "Zapnout",
  integrationsChatgptAppsTurnOff: "Vypnout",
  integrationsChatgptAppsFailed:
    "Nastavení se nepodařilo uložit. Zkuste to znovu.",
  integrationsChatgptAppsStillOn:
    "Codex {v tomto} agentům aplikace z ChatGPT pořád nabízí. Požádejte agenta v Chatu, ať to opraví.",
  integrationsChatgptAppsExceptions:
    "Některé aplikace z ChatGPT zůstávají v Codexu zapnuté, protože je jeho vlastní nastavení zapíná jmenovitě.",
  integrationsConnect: "Připojit",
  integrationsAddAccount: "Přidat účet",
  integrationsConnected: "Připojeno",
  integrationsUnknown: "Nelze teď ověřit",
  integrationsPathDirect: "přímo",
  integrationsPathComposio: "přes Composio",
  integrationsPathTool: "přes {tool}",
  integrationsComposioNote:
    "Připojení zprostředkuje služba Composio, server třetí strany.",
  integrationsAccountName: "Název účtu (nepovinné)",
  integrationsAccountNameTip:
    "Podle názvu účty později rozlišíte, napište třeba e-mail účtu.",
  integrationsAccountNameRequired: "Název účtu",
  integrationsAccountNameHint:
    "Další účet téže aplikace potřebuje vlastní název.",
  integrationsContinue: "Pokračovat",
  integrationsCancel: "Zrušit",
  integrationsFinishInBrowser: "Dokončete připojení v prohlížeči",
  integrationsFinishInEnvironment:
    "Dokončete přihlášení v prohlížeči Prostředí vpravo.",
  integrationsWaiting: "Čekám na přihlášení…",
  integrationsWaitingInBrowser:
    "Dokončete přihlášení ve svém prohlížeči. Jak dopadlo, se ukáže tady.",
  integrationsAppReturnOld:
    "Dokončete přihlášení ve svém prohlížeči. Když se pak prohlížeč nedostane zpátky do Lazuria, aktualizujte Lazurio App a zkuste to znovu.",
  integrationsAppReturnNetwork:
    "Dokončete přihlášení ve svém prohlížeči. Zpátky do Lazuria se dostane, jen když má tento počítač vlastní připojení do sítě Organizace.",
  integrationsAppReturnMicrosoft:
    "Dokončete přihlášení ve svém prohlížeči. Když se pak prohlížeč nedostane zpátky do Lazuria, firemní aplikace Microsoft 365 ještě nezná Lazurio App. Její správce u Microsoftu přidá adresu http://localhost/api/oauth/callback.",
  integrationsAppReturnComposio: "Aplikaci můžete připojit i v Composiu.",
  integrationsWindowClosed:
    "Okno s přihlášením se zavřelo dřív, než se připojení dokončilo.",
  integrationsConnectedNow: "Připojeno: {app}.",
  integrationsReturnTitle: "Přihlášení",
  integrationsReturnConnected:
    "Připojeno: {app}. Toto okno můžete zavřít a vrátit se do Lazuria.",
  integrationsReturnFailed:
    "Přihlášení k aplikaci {app} se nepodařilo dokončit. Vraťte se do Lazuria a zkuste to znovu.",
  integrationsReturnPending:
    "Přihlášení k aplikaci {app} se dokončuje. Jak dopadlo, uvidíte v Lazuriu; toto okno můžete zavřít.",
  integrationsReturnMfa:
    "Microsoft chce u aplikace {app} vícefázové ověření, které přihlášení nedokončilo. Vraťte se do Lazuria a přihlaste se znovu.",
  integrationsReturnMfaEnvironment:
    "Microsoft chce u aplikace {app} vícefázové ověření. Vraťte se do Lazuria a přihlaste se znovu v prohlížeči Prostředí: Microsoft vás tam provede ověřením, případně nejdřív nastavením ověřovací metody.",
  integrationsReturnUnknown:
    "Toto přihlášení už neplatí. Spusťte připojení znovu v Lazuriu.",
  integrationApplicationActivate: "Aktivovat",
  integrationApplicationPending: "Přihlašování…",
  integrationApplicationLine: "Aplikace vaší Organizace",
  integrationApplicationUnsupported:
    "Tato Aplikace teď nepodporuje připojení agentů.",
  integrationApplicationTeamTitle: "Aktivovat {app} v Týmovém Prostředí?",
  integrationApplicationTeam:
    "Pod tímto účtem budou s Aplikací pracovat agenti všech lidí v tomto Prostředí.",
  integrationApplicationRemove: "Odebrat z Napojení",
  integrationApplicationRemoveTitle:
    "Odebrat připojení k Aplikaci {app} ({account})?",
  integrationApplicationRemoveText:
    "Odeberete toto připojení pro celé Prostředí. Uložené přihlášení se tím nezruší. Přes jiné připojení mohou mít agenti k Aplikaci dál přístup.",
  integrationApplicationUnverified:
    "Odebrání se nepodařilo ověřit. Zkontrolujte připojení znovu.",
  integrationApplicationUnavailable:
    "Nepodařilo se ověřit, ke kterým Aplikacím máte přístup.",
  integrationApplicationReturn:
    "Přihlášení skončilo. Vraťte se do Napojení a ověřte stav připojení.",
  integrationsConnectFailed: "Připojení se nepodařilo spustit.",
  integrationsRegistrationRefused:
    "Přihlašovací služba aplikace {app} odmítla zaregistrovat Lazurio jako klienta. Přímo se proto aplikace {app} připojit nedá a opakování nepomůže. Napište agentovi, ať najde jinou cestu.",
  integrationsRegistrationRefusedApp:
    "Přihlašovací služba této aplikace odmítla zaregistrovat Lazurio jako klienta. Přímo se proto připojit nedá a opakování nepomůže. Napište agentovi, ať najde jinou cestu.",
  integrationsRegistrationFailed:
    "Přihlašovací služba aplikace {app} tentokrát Lazurio jako klienta nezaregistrovala, a tak se připojení nespustilo. Zkuste to za chvíli znovu; když to selže znovu, napište agentovi.",
  integrationsRegistrationFailedApp:
    "Přihlašovací služba této aplikace tentokrát Lazurio jako klienta nezaregistrovala, a tak se připojení nespustilo. Zkuste to za chvíli znovu; když to selže znovu, napište agentovi.",
  integrationsProviderAnswer: "Služba odpověděla: {answer}.",
  integrationsIntegrationConflict:
    "V Executoru je pod jménem této aplikace jiný server. Najdete ho ve Vlastní: odeberte ho tam a aplikaci připojte znovu.",
  integrationsStillFailing:
    "Pořád to nefunguje: Executor tento účet použít neumí. Zkuste to později, nebo účet odpojte.",
  integrationsConnectEnded: "Připojení se nedokončilo.",
  integrationsConnectMfa:
    "Microsoft chce u aplikace {app} vícefázové ověření. Přihlaste se znovu v prohlížeči Prostředí: Microsoft vás tam provede ověřením, případně nejdřív nastavením ověřovací metody.",
  integrationsConnectMfaHere:
    "Microsoft chce u aplikace {app} vícefázové ověření, které přihlášení nedokončilo. Přihlaste se znovu.",
  integrationsSignInInEnvironment: "Přihlásit v prohlížeči Prostředí",
  integrationsNameTaken: "Tento název už má jiný účet aplikace.",
  integrationsAccountUnnamed: "účet bez názvu",
  integrationsAccountUnnamedTitle: "Účet bez názvu",
  integrationsAccountUnnamedHint:
    "Pojmenujete ho v Composiu: ⋯ → Spravovat v Composiu",
  integrationsAccountExpired: "Přihlášení vypršelo",
  integrationsAccountPending:
    "Dokončete připojení v prohlížeči, nebo účet odpojte",
  integrationsAccountFailed: "Připojení se nepovedlo",
  integrationsAccountSpareDirect: "Navíc přímo, nepoužívá se",
  integrationsAccountSpareComposio: "Navíc přes Composio, nepoužívá se",
  integrationsSignInAgain: "Přihlásit znovu",
  integrationsAccountMore: "Další volby pro {account} v aplikaci {app}",
  integrationsManageInComposio: "Spravovat v Composiu",
  integrationsDisconnect: "Odpojit",
  integrationsDisconnectTitle: "Odpojit {account} od aplikace {app}?",
  integrationsDisconnectDirect: "Odpojí se jen {v tomto}.",
  integrationsDisconnectComposio:
    "Odpojí se z vaší organizace v Composiu, takže ve všech Prostředích, která ji používají.",
  integrationsDisconnectPending:
    "Odvolá se jen tento účet; ostatní účty aplikace {app} zůstanou připojené.",
  integrationsDisconnectUnsupported:
    "Composio odsud zatím odpojit nejde: účet odpojte v Composiu.",
  integrationsDisconnectFailed: "Účet se nepodařilo odpojit.",
  integrationsDisconnecting: "Odpojuji…",
  integrationsDisconnectStillListed:
    "Odpojeno, ale ještě se tu ukazuje. Za chvíli zkontrolujte připojení.",
  integrationsComposioUpdate:
    "Aktualizujte Composio, ať tu můžete účty odpojovat a vidět jejich jména.",
  integrationsComposioUpdating: "Aktualizuji Composio…",
  integrationsComposioUpdated: "Composio je aktualizované.",
  integrationsComposioUpdateFailed: "Aktualizace nedoběhla. Zkuste to znovu.",
  integrationsOpenComposio: "Otevřít Composio",
  integrationsHarnessWrite:
    "Zápis připojí agent v Claude Code či Codexu, tady to neuvidíte.",
  integrationsHarnessOnly:
    "Připojí ji agent v Claude Code či Codexu, tady to neuvidíte.",
  integrationsMissingPath: "Tady se připojit nedá.",
  integrationsMissingTool: "Připojuje se nástrojem {tool}.",
  integrationsOpenTools: "Otevřít Nástroje",
  integrationsMissingCompanyApp:
    "Firemní aplikace {provider} ještě není nastavená.",
  integrationsComposioOffOrganization: "Composio je v Organizaci vypnuté.",
  integrationsComposioOffHere: "Composio je tu vypnuté.",
  integrationsComposioOff:
    "Composio je připojené, ale agenti ho nepoužívají: v Nástrojích má vypnuté „Používají agenti“.",
  integrationsAskAdmin: "Požádat Admina Organizace",
  integrationsAskAdminCopied: "Zprávu pro Admina Organizace máte ve schránce.",
  integrationsAskAdminText:
    "Prosím o zpřístupnění aplikace {app} v Napojení našich Prostředí: {line}",
  integrationsSetUpInDashboard: "Nastavit v Přehledu Organizace",
  integrationsAllowComposio: "Povolit Composio",
  integrationsAdminWhere:
    "Nastavíte to v Přehledu Organizace, v jejím nastavení.",
  integrationsComposioSignIn:
    "Nejdřív se přihlaste do Composia: otevře se v Nastavení → Nástroje.",
  integrationsComposioStateUnreadable:
    "Stav Composia se nepodařilo načíst. Zkuste to znovu.",
  integrationsBrowserMissing:
    "Přímé přihlášení potřebuje prohlížeč, který {v tomto} teď není.",
  integrationsKeyTitle: "Klíč pro {app}",
  integrationsKeyText: "Klíč zůstane jen {v tomto} a už se nikde nezobrazí.",
  integrationsKeyLabel: "Klíč",
  integrationsMcpTitle: "MCP servery",
  integrationsMcpAdd: "Přidat MCP server",
  integrationsMcpNone: "Zatím žádné MCP servery.",
  integrationsMcpWhereCommand: "Příkaz {v tomto}",
  integrationsMcpReady: "Přidáno",
  integrationsMcpTools: "Připojeno · {tools}",
  integrationsMcpPending: "Spouštím…",
  integrationsMcpFailed: "Nepodařilo se spustit",
  integrationsMcpExpired: "Přihlášení vypršelo",
  integrationsMcpLapses:
    "Toto připojení časem vyprší. Když ho připojíte znovu, vydrží i delší přestávky.",
  integrationsMcpReconnect: "Připojit znovu",
  integrationsMcpEdit: "Upravit",
  integrationsMcpRemove: "Odebrat",
  integrationsMcpRemoveTitle: "Odebrat MCP server „{name}“?",
  integrationsMcpRemoveText: "Agenti a boti přijdou o jeho nástroje.",
  integrationsMcpNameTaken: "Integrace s tímto názvem už existuje.",
  integrationsMcpPageTitle: "Připojit vlastní MCP server",
  integrationsMcpEditTitle: "Upravit vlastní MCP server",
  integrationsMcpBack: "Zpět",
  integrationsMcpDocs: "Návod",
  integrationsMcpName: "Název",
  integrationsMcpNamePlaceholder: "Název MCP serveru",
  integrationsMcpType: "Typ",
  integrationsMcpTypeFixed:
    "Uložený server si typ nechává: když ho chcete změnit, server odeberte a přidejte znovu.",
  integrationsMcpCommand: "Příkaz ke spuštění",
  integrationsMcpArgs: "Argumenty",
  integrationsMcpAddArg: "Přidat argument",
  integrationsMcpRemoveArg: "Odebrat argument",
  integrationsMcpEnv: "Proměnné prostředí",
  integrationsMcpAddEnv: "Přidat proměnnou prostředí",
  integrationsMcpRemoveEnv: "Odebrat proměnnou",
  integrationsMcpCwd: "Pracovní složka",
  integrationsMcpUrl: "URL",
  integrationsMcpBearer: "Bearer token",
  integrationsMcpRemoveBearer: "Odebrat Bearer token",
  integrationsMcpHeaders: "Hlavičky",
  integrationsMcpAddHeader: "Přidat hlavičku",
  integrationsMcpRemoveHeader: "Odebrat hlavičku",
  integrationsMcpKey: "Klíč",
  integrationsMcpValue: "Hodnota",
  integrationsMcpStored: "Uloženo",
  integrationsMcpEnterAgain: "Zadejte znovu",
  integrationsMcpSave: "Uložit",
  integrationsMcpSaving: "Ukládám…",
  integrationsMcpLoading: "Načítám nastavení serveru…",
  integrationsMcpLoadFailed: "Nastavení serveru se nepodařilo načíst.",
  integrationsMcpAdded: "MCP server „{name}“ je přidaný.",
  integrationsMcpSaved: "Změny serveru „{name}“ jsou uložené.",
  integrationsMcpSaveFailed: "MCP server se nepodařilo uložit.",
  integrationsMcpConnectFailed:
    "MCP server se nepodařilo připojit, a tak se nepřidal. Zkuste to znovu; když to selže znovu, který krok selhal, je v logu Lazuria (custom-add).",
  integrationsMcpRegistrationRefused:
    "Přihlašovací služba tohoto MCP serveru Lazuriu přihlášení nepovolila, a tak se server nepřidal. U Aplikace vaší Organizace to předejte Adminovi Organizace, u jiného serveru jeho správci.",
  integrationsMcpRegistrationFailed:
    "Přihlašovací služba tohoto MCP serveru tentokrát Lazurio nezaregistrovala, a tak se server nepřidal. Zkuste to za chvíli znovu; když to selže znovu, který krok selhal, je v logu Lazuria (custom-add).",
  integrationsMcpNotConnected: "Nepřipojeno",
  integrationsMcpAddedUnconnected:
    "MCP server se uložil, ale nepodařilo se ho připojit ani znovu odebrat. Odeberte ho v seznamu vlastních serverů a přidejte znovu; který krok selhal, je v logu Lazuria (custom-add).",
  integrationsMcpUpdateFailed:
    "Změnu MCP serveru se nepodařilo dokončit. Server zůstal v seznamu vlastních serverů, ale mohl se zčásti změnit a nemusí být připojený: zkontrolujte ho tam. Který krok selhal, je v logu Lazuria (custom-update).",
  integrationsMcpAddedUncertain:
    "Executor nepotvrdil, jak uložení MCP serveru dopadlo: odpověď se ztratila, nebo Executor přestal odpovídat. Než cokoli odeberete, podívejte se, až Executor odpovídá, do seznamu vlastních serverů: je-li tam server připojený, je hotovo; je-li tam nepřipojený, odeberte ho a přidejte znovu; není-li tam, přidejte ho znovu.",
  integrationsMcpChangedExecutorGone:
    "Executor přestal odpovídat uprostřed změny. Server se mohl zčásti změnit a nemusí být připojený: až Executor zase odpovídá, zkontrolujte ho v seznamu vlastních serverů.",
  integrationsMcpGone: "Tento MCP server už v Executoru není.",
  integrationsMcpInvalid: "Některé údaje nesedí, zkontrolujte je.",
  integrationsMcpNameInvalid: "Název má nejvýš 64 znaků na jednom řádku.",
  integrationsMcpTextInvalid:
    "Tento text nejde použít: má řídicí znak, nebo je moc dlouhý.",
  integrationsMcpUrlInvalid:
    "Zadejte celou adresu, třeba https://mcp.example.com/mcp.",
  integrationsMcpUrlInsecure:
    "Adresa musí začínat https://. http:// jde jen {v tomto} (localhost).",
  integrationsMcpCwdInvalid: "Zadejte celou cestu, třeba ~/code nebo /srv/mcp.",
  integrationsMcpEnvNameInvalid:
    "Jen písmena, číslice a podtržítko, na začátku ne číslice.",
  integrationsMcpHeaderNameInvalid: "Název hlavičky je bez mezer a dvojteček.",
  integrationsMcpKeyRequired: "Doplňte klíč.",
  integrationsMcpValueRequired: "Doplňte hodnotu.",
  integrationsMcpValueInvalid:
    "Hodnota má nejvýš 4 096 znaků, u hlavičky na jednom řádku.",
  integrationsMcpDuplicate: "Tento klíč je tu dvakrát.",
  integrationsMcpBearerTaken: "Tuto hlavičku už posílá Bearer token.",
  integrationsToolsOne: "{count} nástroj",
  integrationsToolsFew: "{count} nástroje",
  integrationsToolsMany: "{count} nástrojů",
  // Settings → SSH from your devices (decision F49).
  connectionsTitle: "Připojení",
  connectionsControl: "Ovládat {toto}",
  computerTitle: "Počítač",
  computerLead: "Z ChatGPT Desktopu na svém počítači ovládáte {toto}.",
  computerConnect: "Připojit počítač",
  computerMotionCopy: "Zkopírujte prompt",
  computerMotionOpen: "Otevřete ChatGPT Desktop",
  computerMotionPaste: "Vložte ho agentovi",
  computerMotionAdd: "Přidejte projekt",
  sshAdvanced: "Pokročilé: ruční nastavení SSH",
  phoneTitle: "Telefon",
  phoneLead: "Chaty {tohoto} ovládáte z aplikace ChatGPT.",
  phoneNeeds: "ChatGPT Plus a vyšší, stejný účet jako Codex {v tomto}.",
  phoneHow: "Ukázat postup",
  phoneHideHow: "Skrýt postup",
  phoneMotionOpen: "Otevřete ChatGPT",
  phoneMotionCodex: "Klepněte na Codex",
  phoneMotionDone: "Hotovo",
  phonePair: "Spárovat telefon",
  phonePairAnother: "Spárovat další telefon",
  phoneSignIn: "Přihlásit se",
  phoneMotionAdd: "Přidat počítač",
  phoneMotionScan: "Naskenujte QR kód",
  phoneHint:
    "V aplikaci ChatGPT otevřete Codex → Přidat počítač a naskenujte kód.",
  phoneQrAlt: "QR kód pro spárování telefonu",
  phoneCopy: "Kopírovat",
  phoneCopied: "Zkopírováno.",
  phoneCountdown: "Kód platí ještě {time}.",
  phoneExpired: "Platnost kódu vypršela. Vytvořte nový.",
  phoneNewCode: "Nový kód",
  phonePaired: "Telefon je spárovaný",
  phoneDone: "Hotovo",
  phoneCancel: "Zrušit",
  phoneDevices: "Spárované telefony",
  phoneLastSeen: "naposledy {time}",
  phoneRemove: "Odebrat přístup",
  phoneRemoveQuestion: "Odebrat přístup telefonu {name}?",
  phoneRemoveYes: "Odebrat",
  phoneRemoved: "Přístup je odebraný.",
  phoneLoading: "Zjišťuji…",
  phoneStateNoChatgpt: "Nejdřív se přihlaste svým účtem ChatGPT.",
  phoneStateOrganizationAi:
    "Pro Prostředí s AI Organizace telefon připravujeme.",
  phoneStateTeam: "Týmové Prostředí párování telefonu nemá.",
  phoneStateUnavailable: "Párování teď není dostupné.",
  phoneStateUnsupported:
    "Codex {v tomto} zatím párovat telefon neumí. Aktualizujte Codex v Nástrojích.",
  phoneRestart: "Restartovat Codex",
  phoneRestartWarning:
    "Restart ukončí chaty, které v Codexu právě běží. Restartovat teď?",
  phoneRestartYes: "Restartovat",
  phoneRestarting: "Restartuji Codex…",
  phoneTooMany: "Kódů bylo za sebou moc. Zkuste to za pár minut.",
  phoneOutstanding:
    "Dřív vytvořený kód může ještě platit. Nový půjde vytvořit v {time}.",
  phoneFailed: "Nepodařilo se. Zkuste to znovu.",
  startPhoneTitle: "Telefon přes ChatGPT",
  startPhoneText: "Ovládejte chaty z aplikace ChatGPT v telefonu.",
  startPhoneAction: "Spárovat telefon",
  sshTitle: "SSH ze zařízení",
  sshUnsupported: "SSH ze zařízení je dostupné v Prostředích s Linuxem.",
  sshRefresh: "Obnovit",
  sshLoading: "Načítá se přístup přes SSH…",
  sshLoadFailed: "Přístup přes SSH se nepodařilo načíst. Zkuste Obnovit.",
  sshPromptTitle: "Prompt pro vašeho agenta",
  sshPromptCopy: "Zkopírovat prompt",
  sshPromptUnavailable:
    "Prompt se objeví, jakmile budou známá nastavení pro váš počítač (níže).",
  sshPromptText:
    "Připrav připojení tohoto počítače přes SSH k mému Prostředí „{alias}“ v Lazuriu a k němu místní projekt v ChatGPT Desktopu (dřív Codex Desktop).\n\nAdresu, účet a klíč hostu najdeš na stránce Prostředí: {url}\n\nKaždý příkaz ssh a scp a každý zápis do ~/.ssh spusť rovnou mimo sandbox ChatGPT Desktopu, s mým schválením, ne až po chybě: ve Windows sandbox nečte ~/.ssh a nemá síť, takže ssh hlásí „Could not resolve hostname“, i když spojení funguje. Každý takový příkaz mi dej schválit zvlášť; trvalé schválení předpony ssh ani scp nenavrhuj, protože by mimo sandbox pustilo i ssh -o ProxyCommand=…, které spustí program na tomto počítači. Plný přístup mi můžeš doporučit pro pohodlnější práci, ale připojení na něm nesmí záviset: bez něj pokračuj se schvalováním.\n\n1. Použij klíč {keyPath} (ve Windows {windowsKeyPath}). Když ještě neexistuje, vytvoř klíč ed25519. Soukromý klíč z počítače nikdy neodchází, ven smí jen soubor .pub.\n2. Na stránce v části „Přidat zařízení“ zaregistruj jeho veřejný klíč.\n3. Doplň nastavení SSH a řádek known_hosts ze stránky pro {alias}. Ostatní připojení nech, jak jsou. Když stejný záznam už existuje, použij ho; když pro {alias} existuje jiný, nic neměň a řekni mi to.\n4. Ověř, že SSH funguje: ssh {alias} true\n5. Složka místního projektu je ~/Lazurio-{alias} (ve Windows %USERPROFILE%\\Lazurio-{alias}). Když neexistuje, vytvoř ji. Když už v ní je AGENTS.md s řádkem lazurio-pripojeni revize a aliasem {alias}, jde o opakované nastavení: nech v ní všechno, co tam je. Když patří k něčemu jinému, nic v ní neměň a stejně posuď Lazurio-{alias}-2, pak -3 a tak dál; použij první složku, která neexistuje, nebo jde o opakované nastavení s aliasem {alias}. Kroky 6 a 7 se týkají této složky.\n6. AGENTS.md projektu zkopíruj z Prostředí jako soubor, nepřepisuj ho. Nejdřív spusť ssh -n {alias} '. ~/.profile >/dev/null 2>&1; lazurio device kit --alias {alias} --file', které vypíše cestu k souboru vytvořenému jen pro toto volání, pak scp {alias}:<vypsaná cesta> <složka>/AGENTS.md. Při opakovaném nastavení kopíruj, jen když ssh -n {alias} '. ~/.profile >/dev/null 2>&1; lazurio device version' vypíše vyšší revizi sady, než je v řádku lazurio-pripojeni revize stávajícího souboru. Nic jiného do složky nedávej.\n7. Požádej mě, ať v ChatGPT Desktopu přidám složku jako projekt (Přidat projekt, pak vybrat složku), a řekni mi její přesnou cestu. Pokud má počítač příkaz codex app, stačí codex app \"<cesta>\". Interní soubory ChatGPT Desktopu nepřepisuj. Je-li to můj jediný projekt jeho Organizace, mohu ho pojmenovat prostě názvem Organizace; více Prostředí téže Organizace odliším i druhem, třeba Pracovní a Týmové, a osobní projekt vlastním osobním označením. Mění se jen zobrazovaný název, nikdy složka ani SSH alias.\n8. Řekni mi, ať v projektu otevřu nový chat a napíšu: „Ověřte, kde pracujete, a ukažte mi Integrace v pravém panelu. Nic nepřipojujte.“ Agent v něm čte pravidla Prostředí přes SSH při každém startu, takže pozdější změny v Prostředí se k němu dostanou samy.\n\nJen když výslovně požádám o vzdálený projekt místo místního (ChatGPT Desktop pak pracuje přímo ve složce Prostředí přes SSH), kroky 5 až 8 vynech a odpověď v chatu zakonči tímto klikacím Markdown odkazem: [Přidat Lazurio do ChatGPT Desktopu]({desktopLink}). Kliknutí nech na mně; projekt sám nepřidávej a neobcházej bezpečnostní omezení aplikace. Vysvětli mi, že pokud první kliknutí projekt nepřidá, mohu na stejný odkaz kliknout ještě jednou; občas se to stává, nejde o povinný dvojklik. Mění se jen zobrazovaný název, nikdy SSH alias ani cesta ke vzdálené složce. Pokud odkaz stále nefunguje, proveď mě ručním přidáním přesného aliasu a cesty k Folderu ze stránky v {place}.\n\nProfil Tailscale nepřepínej. Zaregistrovaný klíč přístup do sítě nedává, povoluje ho ten, kdo síť spravuje. Nakonec mi napiš, jak připojení dopadlo.",
  sshPromptRemoteText:
    "Připrav připojení tohoto počítače přes SSH k mému Prostředí „{alias}“ v Lazuriu a pak mi dej odkaz na přidání jeho složky Lazurio do ChatGPT Desktopu (dřív Codex Desktop).\n\nAdresu, účet a klíč hostu najdeš na stránce Prostředí: {url}\n\nKaždý příkaz ssh a scp a každý zápis do ~/.ssh spusť rovnou mimo sandbox ChatGPT Desktopu, s mým schválením, ne až po chybě: ve Windows sandbox nečte ~/.ssh a nemá síť, takže ssh hlásí „Could not resolve hostname“, i když spojení funguje. Každý takový příkaz mi dej schválit zvlášť; trvalé schválení předpony ssh ani scp nenavrhuj, protože by mimo sandbox pustilo i ssh -o ProxyCommand=…, které spustí program na tomto počítači. Plný přístup mi můžeš doporučit pro pohodlnější práci, ale připojení na něm nesmí záviset: bez něj pokračuj se schvalováním.\n\n1. Použij klíč {keyPath} (ve Windows {windowsKeyPath}). Když ještě neexistuje, vytvoř klíč ed25519. Soukromý klíč z počítače nikdy neodchází, ven smí jen soubor .pub.\n2. Na stránce v části „Přidat zařízení“ zaregistruj jeho veřejný klíč.\n3. Doplň nastavení SSH a řádek known_hosts ze stránky pro {alias}. Ostatní připojení nech, jak jsou. Když stejný záznam už existuje, použij ho; když pro {alias} existuje jiný, nic neměň a řekni mi to.\n4. Ověř, že SSH funguje: ssh {alias} true\n5. Po úspěšném testu SSH zakonči odpověď v chatu tímto klikacím Markdown odkazem: [Přidat Lazurio do ChatGPT Desktopu]({desktopLink}). Kliknutí nech na mně; projekt sám nepřidávej a neobcházej bezpečnostní omezení aplikace. Vysvětli mi, že pokud první kliknutí projekt nepřidá, mohu na stejný odkaz kliknout ještě jednou; občas se to stává, nejde o povinný dvojklik. Po úspěšném přidání mám vidět vlevo v seznamu projektů složku Lazurio. Je-li to můj jediný projekt jeho Organizace, mohu ho pojmenovat prostě názvem Organizace; více Prostředí téže Organizace odliším i druhem, třeba Pracovní a Týmové, a osobní projekt vlastním osobním označením. Mění se jen zobrazovaný název, nikdy SSH alias ani cesta ke vzdálené složce. Pokud odkaz stále nefunguje, proveď mě ručním přidáním přesného aliasu a cesty k Folderu ze stránky v {place}.\n\nProfil Tailscale nepřepínej. Zaregistrovaný klíč přístup do sítě nedává, povoluje ho ten, kdo síť spravuje. Nakonec mi napiš, jak připojení dopadlo.",
  sshDevicesTitle: "Vaše zařízení",
  sshDevicesNone: "Zatím tu není přidané žádné zařízení.",
  sshAddedBy: "Přidáno {date}, účet {who}",
  sshAddedLocal: "Přidáno {date} bez účtu Lazurio",
  sshRemove: "Odebrat",
  sshRemoveNamed: "Odebrat {device}",
  sshRemoveConfirm: "Odebrat {device}? Už se nebude moct přihlásit přes SSH.",
  sshRemoveYes: "Odebrat",
  sshRemoveCancel: "Zrušit",
  sshRemoved: "Zařízení {device} je odebrané a už se nepřihlásí.",
  sshRemovedStillAllowed:
    "Zařízení {device} je tady odebrané, ale stejný klíč dál povoluje řádek přidaný mimo Lazurio.",
  sshRemoveFailed:
    "Zařízení se nepodařilo odebrat. Zkuste Obnovit a odeberte ho znovu.",
  sshRemoveNotFound: "Tento klíč už tu není. Zkuste Obnovit.",
  sshRemoveNotOwn: "Tento klíč byl přidaný mimo Lazurio; Lazurio ho neodebírá.",
  sshOutsideTitle: "Přidané mimo Lazurio",
  sshOutsideNote: "Odebírá je ten, kdo se o {toto} stará.",
  sshOutsideUnreadable: "Řádek, kterému Lazurio nerozumí",
  sshOutsideUntitled: "Klíč bez názvu",
  sshProblemDirectory:
    "~/.ssh {v tomto} není běžná složka, proto ji Lazurio nemění.",
  sshProblemSymlink:
    "~/.ssh/authorized_keys je odkaz, proto ho Lazurio nemění. Agent {v tomto} ho může nahradit běžným souborem.",
  sshProblemNotFile:
    "~/.ssh/authorized_keys není běžný soubor, proto ho Lazurio nemění.",
  sshProblemForeignOwner:
    "~/.ssh/authorized_keys patří jinému účtu, proto ho Lazurio nemění.",
  sshProblemTooLarge:
    "~/.ssh/authorized_keys je větší než 1 MB, proto ho Lazurio nemění.",
  sshAddTitle: "Přidat zařízení",
  sshAddNote:
    "Jeho název a veřejný klíč: jeden řádek ze souboru .pub, který začíná ssh-ed25519. Nikdy ne soukromý klíč.",
  sshDeviceName: "Název zařízení",
  sshDeviceNameHint: "Třeba alex-notebook.",
  sshPublicKey: "Veřejný klíč",
  sshAdd: "Přidat zařízení",
  sshAdding: "Přidávám…",
  sshAdded:
    "Zařízení {device} se teď může přihlásit. Nastavení pro váš počítač je níže.",
  sshAlreadyPresent:
    "Tento klíč se tu už přihlásit může; nic se nezměnilo. Nastavení pro váš počítač je níže.",
  sshAddFailed:
    "Zařízení se nepodařilo přidat. Zkuste to znovu; když to nepomůže, požádejte o pomoc agenta {v tomto}.",
  sshRefusedKeyMissing: "Vložte veřejný klíč.",
  sshRefusedPrivateKey:
    "Toto je soukromý klíč. Nikam ho nevkládejte; vložte veřejný klíč ze souboru .pub.",
  sshRefusedMultipleLines: "Vložte právě jeden klíč na jednom řádku.",
  sshRefusedOptions:
    "Vložte klíč bez voleb před ním, třeba command= nebo from=.",
  sshRefusedKeyRestricted:
    "Tento klíč už je tu povolený s omezením přidaným mimo Lazurio (třeba from= nebo command=), takže se jím toto zařízení přihlásit nemůže. Vytvořte pro toto zařízení nový klíč, nebo se obraťte na toho, kdo se o {toto} stará.",
  sshRefusedType:
    "Přijímáme jen klíče ed25519 (ssh-ed25519 nebo sk-ssh-ed25519@openssh.com). Vytvoříte ho příkazem ssh-keygen -t ed25519.",
  sshRefusedInvalidKey:
    "Klíč je poškozený nebo neúplný. Zkopírujte znovu celý řádek ze souboru .pub.",
  sshRefusedNotKey:
    "Toto není veřejný klíč SSH. Je to jeden řádek, který začíná ssh-ed25519.",
  sshRefusedName: "Pojmenujte zařízení písmeny nebo číslicemi.",
  sshRefusedAddedBy:
    "Přihlášený účet se nepodařilo zaznamenat. Načtěte stránku znovu a zkuste to ještě jednou.",
  sshCodexLink: "Přidat {toto} do ChatGPT Desktopu jako vzdálený projekt",
  sshComputerTitle: "Nastavení pro váš počítač",
  sshConfigLabel: "SSH config",
  sshConfigNote: "Přidejte do ~/.ssh/config",
  sshKnownHostsLabel: "known_hosts",
  sshKnownHostsNote: "Přidejte do ~/.ssh/known_hosts_lazurio",
  sshCopy: "Kopírovat",
  sshCopied: "Zkopírováno.",
  sshNetworkNote:
    "Přidaný klíč zařízení sám přístup do sítě nedá. Když SSH selže, dejte agentovi přesnou chybovou hlášku. Pokud zařízení do sítě zatím nesmí, povolí mu to ten, kdo síť spravuje.",
  sshComputerMissing: "Nastavení pro váš počítač zatím není k dispozici:",
  sshMissingTailscale: "{V tomto} není nainstalovaný Tailscale.",
  sshMissingTailscaleFailed: "Tailscale {v tomto} neodpověděl.",
  sshMissingNotRunning: "Tailscale {v tomto} není připojený.",
  sshMissingDnsName: "{Toto} nemá ve svém tailnetu jméno (MagicDNS).",
  sshMissingHostKey:
    "{Toto} nemá klíč hostu ed25519 (/etc/ssh/ssh_host_ed25519_key.pub).",
  sshMissingUser: "Účet {tohoto} nemá jméno, které by šlo použít v SSH config.",
  computersTitle: "Počítače pro agenty",
  computersLead:
    "Agenti mohou pracovat v aplikacích na vašem počítači, když pro své Pracovní Prostředí povolíte ovládání. Pro Osobní Prostředí to zatím nejde.",
  computersEmpty:
    "Žádný počítač není připojený. Na schváleném počítači s macOS nebo Windows otevřete v Lazurio App část Agent Desktop a zapněte ovládání pro své Pracovní Prostředí.",
  computersConnected: "Připojený",
  computersDisconnected: "Odpojený",
  computersUpdating: "Aktualizuje se, asi za minutu bude zpět",
  computersLast: "Poslední činnost {time}",
  computersNever: "Zatím bez činnosti",
  computersAgentsMissing: "Agenti ho zatím nemají v Executoru.",
  computersRemove: "Odebrat",
  computersRemoveConfirm:
    "Odebrat {name} z {tohoto}? Otevřené spojení skončí asi do 15 sekund. Počítač se ale může znovu připojit, dokud je schváleným zařízením v síti vaší Organizace a má v Lazurio App zapnutý vypínač; pak se tu znovu objeví. Natrvalo to zastaví jen odebrání zařízení ze sítě Organizace.",
  computersRemoveYes: "Odebrat počítač",
  computersCancel: "Zrušit",
  computersRemoveFailed: "Počítač se nepodařilo odebrat. Zkuste to znovu.",
  computersFailed: "Počítače se nepodařilo načíst. Zkuste to znovu.",
};
// A text about the Environment the page is in names its kind (decision F28's
// addendum of 2026-10-18): the catalog writes it with a token of `inKind`
// ({tomto}, {this}), and `messages` fills them for the page's kind, once per
// language and kind. Without a kind (an unknown preset, a server answer that
// knows none) the plain words stay: "toto Prostředí", "this Environment".
const filled = new Map<string, Readonly<Record<MessageKey, string>>>();

export function messages(
  locale: unknown,
  kind: ShellEnvironmentKind | null = null,
): Readonly<Record<MessageKey, string>> {
  const language = locale === "cs" ? "cs" : "en";
  const key = `${language}:${kind ?? ""}`;
  const known = filled.get(key);
  if (known !== undefined) return known;
  const source: Readonly<Record<MessageKey, string>> =
    language === "cs" ? cs : en;
  const catalog = Object.freeze(
    Object.fromEntries(
      Object.entries(source).map(([name, text]) => [name, inKind(text, kind)]),
    ),
  ) as Readonly<Record<MessageKey, string>>;
  filled.set(key, catalog);
  return catalog;
}
