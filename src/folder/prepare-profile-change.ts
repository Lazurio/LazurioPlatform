import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import {
  planChatgptAppsChange,
  planFolderChange,
  planMessageApprovalChange,
  planOrganizationSettingsChange,
  planOwnInstructionsChange,
  planProfileChange,
  planToolsChange,
} from "./change-profile";
import { inspectOutput } from "./inventory";
import { withFolderOperationLock } from "./lock";
import type { MachineBinding } from "./machine-binding";
import {
  changedOutputPaths,
  type OutputPath,
  outputFile,
  ownedOutputPaths,
  recordedOutputEntries,
  stagedName,
} from "./outputs";
import { inspectOwnedDirectory } from "./owned-directory";
import { executionOs } from "./platform";
import { derivePreset, type PresetName } from "./presets";
import { readFolderState, readOwnedStateFile } from "./read-state";
import {
  enabledTools,
  folderOrganizationSettings,
  personalChatgptApps,
  toolNotes,
} from "./state";
import {
  type FileIdentity,
  transactionSchemaVersion,
} from "./validate-preparation";

export type PreparationStep =
  | "directory"
  | "before"
  | "preferences"
  | "manifest"
  | "instructions"
  | "manual"
  | "prepared";

// Development-only preparation, not activation. Existing bytes are never replaced.
// Incomplete state is retained and blocks subsequent operations. checkpoint exists
// for interruption tests; no CLI or installed mutation surface exposes this yet.
export async function prepareProfileChange(
  folder: string,
  expectedRevision: number,
  requested: unknown,
  checkpoint: (step: PreparationStep) => Promise<void> = async () => {},
) {
  await inspectOwnedDirectory(folder);
  return withFolderOperationLock(join(folder, ".lazurio"), (assertHeld) =>
    prepareFolderChangeLocked(
      folder,
      { kind: "profile", expectedRevision, requested },
      assertHeld,
      checkpoint,
    ),
  );
}

type FolderState = Awaited<ReturnType<typeof readFolderState>>;
type Inspect = (path: OutputPath) => ReturnType<typeof inspectOutput>;

// What a change of the generated Folder is planned from: a requested profile
// change at the expected revision, a requested selection of enabled catalog
// tools at the expected revision with, optionally, the operator's notes on
// them (decision F18 and its addendum; absent notes keep the recorded ones of
// the tools that stay on), a refresh from the current handover that keeps
// the recorded profile, tools and notes and the recorded preset unless the
// operator names the one the new handover offers (issue #107), or the
// Organization settings the Launchpad applies (root decision 0194, F45),
// which keep everything else, or the person's own instructions for agents
// at the expected revision (root decision 0233), which keep everything else
// too. All run the one planner and the one transaction below; only the
// input differs.
export type FolderChangeRequest =
  | Readonly<{
      kind: "profile";
      expectedRevision: number;
      requested: unknown;
    }>
  | Readonly<{
      kind: "tools";
      expectedRevision: number;
      tools: unknown;
      notes?: unknown;
    }>
  | Readonly<{
      kind: "handover";
      machine: MachineBinding;
      preset?: PresetName;
      /** The live handover's `owner.organization_key`: lets the planner
       * record the one correction of the identity (`ownerOrganizationKey`
       * of `FolderChange`). */
      organizationKey?: string;
    }>
  | Readonly<{ kind: "organization-settings"; settings: unknown }>
  | Readonly<{
      kind: "chatgpt-apps";
      expectedRevision: number;
      allowed: unknown;
    }>
  | Readonly<{
      kind: "own-instructions";
      expectedRevision: number;
      /** `{ text }`: the whole next text, or null to remove them. */
      edit: unknown;
    }>
  | Readonly<{
      kind: "message-approval";
      expectedRevision: number;
      required: unknown;
    }>;

function planRequestedChange(
  state: FolderState,
  request: FolderChangeRequest,
  inspect: Inspect,
) {
  if (request.kind === "profile")
    return planProfileChange(
      state.preferences,
      state.manifest,
      request.expectedRevision,
      request.requested,
      inspect,
    );
  if (request.kind === "tools")
    return planToolsChange(
      state.preferences,
      state.manifest,
      request.expectedRevision,
      request.tools,
      inspect,
      request.notes,
    );
  if (request.kind === "organization-settings")
    return planOrganizationSettingsChange(
      state.preferences,
      state.manifest,
      request.settings,
      inspect,
    );
  if (request.kind === "chatgpt-apps")
    return planChatgptAppsChange(
      state.preferences,
      state.manifest,
      request.expectedRevision,
      request.allowed,
      inspect,
    );
  if (request.kind === "message-approval")
    return planMessageApprovalChange(
      state.preferences,
      state.manifest,
      request.expectedRevision,
      request.required,
      inspect,
    );
  if (request.kind === "own-instructions")
    return planOwnInstructionsChange(
      state.preferences,
      state.manifest,
      request.expectedRevision,
      request.edit,
      inspect,
    );
  // No caller-held revision: the refresh re-renders the recorded choices under
  // the lock from the current handover. Its one choice is the preset a changed
  // assignment now derives (`preset-derivation-changed`): the profile change
  // plans against the recorded binding and cannot offer it, so the operator
  // names it here. Only the derived preset is taken; every other preset change
  // stays with the profile change.
  if (
    request.preset !== undefined &&
    request.preset !== derivePreset(request.machine)
  )
    return { kind: "blocked", reason: "preset-not-allowed" } as const;
  return planFolderChange(
    state.preferences,
    state.manifest,
    state.preferences.revision,
    {
      preset: request.preset ?? state.preferences.preset.name,
      profile: state.preferences.profile,
      machine: request.machine,
      tools: enabledTools(state.preferences),
      notes: toolNotes(state.preferences),
      organizationSettings: folderOrganizationSettings(state.preferences),
      chatgptAppsAllowed: personalChatgptApps(state.preferences),
      ...(request.organizationKey === undefined
        ? {}
        : { ownerOrganizationKey: request.organizationKey }),
    },
    inspect,
  );
}

// Internal entry for an application use case retaining the common lock.
export async function prepareFolderChangeLocked(
  folder: string,
  request: FolderChangeRequest,
  assertHeld: () => Promise<void>,
  checkpoint: (step: PreparationStep) => Promise<void> = async () => {},
) {
  await assertHeld();
  const root = await inspectOwnedDirectory(folder);
  const stateDirectory = join(folder, ".lazurio");
  const stateRoot = await inspectOwnedDirectory(stateDirectory);
  if (stateRoot.dev !== root.dev)
    throw new Error("Cross-filesystem preparation is unsupported");
  const state = await readFolderState(stateDirectory);
  if (state.preferences.profile.os !== executionOs(process.platform))
    throw new Error("Stored profile does not match execution Machine");
  const plan = await planRequestedChange(state, request, (path) =>
    inspectOutput(folder, path),
  );
  if (plan.kind !== "profile-change") return plan;
  // A top-level entry the Folder does not own never stops a change, hosted
  // or not: it is neither read nor written (decision F10's addendum of
  // 2026-11-03), and a hosted Folder reports it through `lazurio update`,
  // `update status` and `doctor`.
  const expectedRevision = plan.expectedRevision;
  // Every generated output is staged and replaced, changed or not: one
  // transaction with one fixed file list, whose identities are all recorded.
  // An output the previous manifest does not own (an upgrade from manifest
  // schema 2) is created: its previous identity is recorded as null, and the
  // planner has already required that nothing is at its path.
  const before: Partial<Record<OutputPath, FileIdentity | null>> = {};
  for (const path of ownedOutputPaths) {
    if (plan.previous[path] === undefined) {
      before[path] = null;
      continue;
    }
    const { directory, name } = outputFile(folder, path);
    const stat = await lstat(join(directory, name));
    before[path] = { dev: String(stat.dev), ino: String(stat.ino) };
  }
  const previousPreferences = await readOwnedStateFile(
    stateDirectory,
    "preferences.json",
  );
  const previousManifest = await readOwnedStateFile(
    stateDirectory,
    "instructions.json",
  );
  const directory = join(stateDirectory, "transaction");
  await assertHeld();
  await mkdir(directory, { mode: 0o700 }); // Exclusive; never adopt an existing directory.
  await syncDirectory(stateDirectory);
  await checkpoint("directory");
  await writeNew(
    join(directory, "before.json"),
    JSON.stringify({
      schemaVersion: transactionSchemaVersion,
      ...state,
      outputIdentities: before,
      preferencesIdentity: previousPreferences.identity,
      manifestIdentity: previousManifest.identity,
    }),
  );
  await checkpoint("before");
  const stagedPreferences = await writeNew(
    join(directory, "preferences.json"),
    JSON.stringify(plan.preferences),
  );
  await checkpoint("preferences");
  const stagedManifest = await writeNew(
    join(directory, "instructions.json"),
    JSON.stringify(plan.manifest),
  );
  await checkpoint("manifest");
  const staged: Partial<Record<OutputPath, FileIdentity>> = {};
  for (const [path, output] of recordedOutputEntries(plan.desired)) {
    const stat = await writeNew(
      join(directory, stagedName(path)),
      output.content,
    );
    staged[path] = { dev: String(stat.dev), ino: String(stat.ino) };
    if (path === "AGENTS.md") await checkpoint("instructions");
  }
  await checkpoint("manual");
  for (const path of changedOutputPaths(plan.previous, plan.desired)) {
    const observed = await inspectOutput(folder, path);
    const previous = before[path];
    if (previous === null || previous === undefined) {
      await assertHeld();
      if (observed.kind !== "absent")
        throw new Error(
          "Instructions changed during preparation; recovery required",
        );
      continue;
    }
    const { directory: outputDirectory, name } = outputFile(folder, path);
    const current = await lstat(join(outputDirectory, name));
    await assertHeld();
    if (
      observed.kind !== "regular" ||
      observed.digest !== plan.previous[path] ||
      String(current.dev) !== previous.dev ||
      String(current.ino) !== previous.ino
    )
      throw new Error(
        "Instructions changed during preparation; recovery required",
      );
  }
  // Marker means only staging completed. Later activation/recovery must validate
  // every staged input, expected revision and file identity again under the lock.
  await writeNew(
    join(directory, "prepared.json"),
    JSON.stringify({
      schemaVersion: transactionSchemaVersion,
      expectedRevision,
      nextRevision: plan.preferences.revision,
      outputIdentities: staged,
      preferences: plan.preferences,
      manifest: plan.manifest,
      preferencesIdentity: {
        dev: String(stagedPreferences.dev),
        ino: String(stagedPreferences.ino),
      },
      manifestIdentity: {
        dev: String(stagedManifest.dev),
        ino: String(stagedManifest.ino),
      },
    }),
  );
  await syncDirectory(directory);
  await checkpoint("prepared");
  return {
    kind: "prepared" as const,
    expectedRevision,
    nextRevision: plan.preferences.revision,
    ...(plan.bindingCorrected === undefined
      ? {}
      : { bindingCorrected: plan.bindingCorrected }),
    ...(plan.bindingRebound === undefined
      ? {}
      : { bindingRebound: plan.bindingRebound }),
    ...(plan.personTextWithheld === true
      ? { personTextWithheld: true as const }
      : {}),
  };
}

async function writeNew(path: string, content: string) {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(content, "utf8");
    await file.sync();
    return await file.stat();
  } finally {
    await file.close();
  }
}

async function syncDirectory(path: string) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}
