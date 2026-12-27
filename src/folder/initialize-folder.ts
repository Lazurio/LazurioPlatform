import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { writeAntigravitySkillsLocked } from "./antigravity-skills";
import { checkBuddyLocked, writeBuddyLocked } from "./buddy-folder";
import {
  FolderAdoptionError,
  handoverDirectories,
  inspectHandoverLayout,
  requireAdoptableLayout,
  verifyHandoverLayout,
} from "./handover-layout";
import {
  initializationReceipts,
  manualDirectoryReceipt,
  recordInitializationCreation,
} from "./initialization-receipt";
import { withFolderOperationLock, withFolderReadLock } from "./lock";
import {
  type MachineBinding,
  ownerOrganizationCorrection,
  sameMachine,
} from "./machine-binding";
import {
  createManualDirectory,
  verifyManualDirectory,
} from "./manual-directory";
import {
  ensureOutputDirectories,
  outputDirectoriesInnermostFirst,
} from "./output-directories";
import {
  isOutputPath,
  manualPaths,
  outputFile,
  recordedOutputEntries,
  recordedOutputPaths,
} from "./outputs";
import { inspectOwnedDirectory } from "./owned-directory";
import { executionOs } from "./platform";
import {
  type PresetName,
  presetReference,
  presetVersion,
  selectablePresets,
  workspacePreset,
} from "./presets";
import { desiredOutputs, outputDigests } from "./preview";
import { readFolderState, readOwnedStateFile } from "./read-state";
import { instructionSource, instructionTemplateRevision } from "./render";
import {
  instructionManifestSchema,
  parseFolderPreferences,
  parseInstructionManifest,
} from "./state";

export type InitializationStep =
  | "folder"
  | "journal"
  | "manual-directory"
  | "instructions"
  | "manual"
  | "skills"
  | "preferences"
  | "manifest"
  | "layout";

// What a hosted initialization records: the preset chosen against the handover
// and the immutable binding projected from it. A workstation has neither.
export type HandoverSource = Readonly<{
  preset: PresetName;
  machine: MachineBinding;
  profile: unknown;
  /** The live handover's `owner.organization_key`, which the binding does
   * not record: the adoption check needs it to recognize the one correction
   * of the identity a refresh records (`ownerOrganizationCorrection`). */
  organizationKey?: string;
}>;

// Fresh-path development initialization only. Never adopts an existing directory.
// Failed attempts remain in place; no implicit retry, recursive cleanup or migration.
export async function initializeFolder(
  folder: string,
  profile: unknown,
  checkpoint: (step: InitializationStep) => Promise<void> = async () => {},
) {
  return initialize(
    folder,
    { preset: presetReference("local", null), machine: null, profile },
    checkpoint,
    false,
  );
}

// Adopts the operator-owned Folder delivered by Machines: organizations/ and
// personalspace/ may already hold work and are never entered; the two legacy
// launchpad files are tolerated by name; anything else fails closed by name.
// An already adopted Folder is reported as such and left unchanged. Rerunning
// the command that adopted it is no new preset choice: a preset the handover
// allows but no longer offers (issue #107) reaches the adoption check, and
// only a Folder that is not adopted yet is refused.
export async function initializeHandoverFolder(
  folder: string,
  source: HandoverSource,
  checkpoint: (step: InitializationStep) => Promise<void> = async () => {},
) {
  const newChoice = selectablePresets(source.machine).includes(source.preset);
  return initialize(
    folder,
    {
      preset: newChoice
        ? presetReference(source.preset, source.machine)
        : {
            name: source.preset,
            version: presetVersion,
            selection: "explicit",
          },
      machine: source.machine,
      profile: source.profile,
      ...(source.organizationKey === undefined
        ? {}
        : { organizationKey: source.organizationKey }),
    },
    checkpoint,
    true,
    newChoice,
  );
}

// The generated outputs in creation order, then the two state files. The
// manual follows AGENTS.md and the skills follow the manual, each skill's
// directories created right before its file; the last manual file carries the
// `manual` step and the last skill file the `skills` step.
type Planned = Readonly<{
  directory: string;
  name: string;
  content: string;
  receipt: keyof typeof initializationReceipts;
  step: InitializationStep | null;
}>;

async function initialize(
  folder: string,
  source: Readonly<{
    preset: unknown;
    machine: MachineBinding | null;
    profile: unknown;
    organizationKey?: string;
  }>,
  checkpoint: (step: InitializationStep) => Promise<void>,
  handover: boolean,
  newChoice = true,
) {
  if (!isAbsolute(folder) || resolve(folder) !== folder)
    throw new Error("Canonical new Folder path required");
  await inspectOwnedDirectory(dirname(folder));
  const preferences = parseFolderPreferences({
    schemaVersion: 2,
    revision: 1,
    preset: source.preset,
    machine: source.machine,
    profile: source.profile,
    customInstructions: "",
  });
  const desired = desiredOutputs(instructionSource(preferences));
  if (preferences.profile.os !== executionOs(process.platform))
    throw new Error("Initialization OS mismatch");
  const manifest = parseInstructionManifest({
    schemaVersion: instructionManifestSchema,
    preferenceRevision: 1,
    templateRevision: instructionTemplateRevision,
    outputs: outputDigests(desired),
  });
  const state = join(folder, ".lazurio");
  const personalspace = workspacePreset(preferences.preset.name).personalspace;
  if (handover) {
    const adopted = await adoptedHandoverFolder(
      folder,
      preferences.machine,
      adoptionReadWaitMs,
      source.organizationKey,
    );
    if (adopted) return adopted;
  }
  if (!newChoice)
    throw new Error("Workspace preset is not allowed by the Machine handover");
  const layout = handover ? await inspectHandoverLayout(folder) : null;
  if (layout) await requireAdoptableLayout(folder, personalspace);
  else await mkdir(folder, { mode: 0o700 }); // Exclusive fresh-path initialization.
  await checkpoint("folder");
  await mkdir(state, { mode: 0o700 });
  const directories = layout
    ? handoverDirectories(layout)
    : (["organizations", "personalspace"] as const);
  return withFolderOperationLock(state, async (assertHeld) => {
    if (layout) {
      await verifyHandoverLayout(folder, layout);
      await requireAdoptableLayout(folder, personalspace, true);
    }
    // Buddy GEN4's folder can take his instructions, or nothing starts.
    await checkBuddyLocked(folder, preferences.machine);
    const transaction = join(state, "transaction");
    await mkdir(transaction, { mode: 0o700 });
    const journal = JSON.stringify({
      schemaVersion: layout ? 3 : 2,
      kind: layout
        ? "handover-folder-initialization"
        : "fresh-folder-initialization",
      preferences,
      manifest,
      ...(layout ? { layout } : {}),
    });
    const lastManual = manualPaths[manualPaths.length - 1];
    const paths = recordedOutputPaths(desired);
    const lastSkill = paths.at(-1);
    const planned: Planned[] = [
      ...recordedOutputEntries(desired).map(([path, output]) => ({
        ...outputFile(folder, path),
        content: output.content,
        receipt: path,
        step:
          path === "AGENTS.md"
            ? ("instructions" as const)
            : path === lastManual
              ? ("manual" as const)
              : path === lastSkill
                ? ("skills" as const)
                : null,
      })),
      {
        directory: state,
        name: "preferences.json",
        content: JSON.stringify(preferences),
        receipt: "preferences.json",
        step: "preferences",
      },
      {
        directory: state,
        name: "instructions.json",
        content: JSON.stringify(manifest),
        receipt: "instructions.json",
        step: "manifest",
      },
    ];
    await assertHeld();
    const journalIdentity = await createFile(
      join(transaction, "before.json"),
      journal,
    );
    await checkpoint("journal");
    // The owned manual directory is created exclusively, sealed with a nonce
    // marker and receipted before any output is written: on recovery only the
    // recorded directory is ours; any other is foreign and refused by name.
    const identities: Record<string, { dev: string; ino: string }> = {
      [manualDirectoryReceipt]: await createManualDirectory(
        folder,
        transaction,
      ),
    };
    await checkpoint("manual-directory");
    for (const file of planned) {
      await assertHeld();
      if (isOutputPath(file.receipt))
        await ensureOutputDirectories(folder, file.receipt);
      const identity = await createFile(
        join(file.directory, file.name),
        file.content,
      );
      identities[file.receipt] = identity;
      await recordInitializationCreation(transaction, file.receipt, identity);
      if (file.step) await checkpoint(file.step);
    }
    if (!layout)
      for (const name of ["organizations", "personalspace"])
        await mkdir(join(folder, name), { mode: 0o700 });
    await checkpoint("layout");
    for (const name of directories)
      await inspectOwnedDirectory(join(folder, name));
    await verifyManualDirectory(folder, transaction);
    if (layout) await verifyHandoverLayout(folder, layout);
    const transactionEntries = await readdir(transaction);
    const receipts = [
      initializationReceipts[manualDirectoryReceipt],
      ...planned.map((file) => initializationReceipts[file.receipt]),
    ];
    if (
      transactionEntries.length !== receipts.length + 1 ||
      transactionEntries.some(
        (name) => !["before.json", ...receipts].includes(name),
      )
    )
      throw new Error("Unrecognized initialization journal");
    const observedJournal = await readOwnedStateFile(
      transaction,
      "before.json",
    );
    if (
      observedJournal.content !== journal ||
      JSON.stringify(observedJournal.identity) !==
        JSON.stringify(journalIdentity)
    )
      throw new Error("Initialization files changed");
    for (const file of planned) {
      const observed = await readOwnedStateFile(file.directory, file.name);
      if (
        observed.content !== file.content ||
        JSON.stringify(observed.identity) !==
          JSON.stringify(identities[file.receipt])
      )
        throw new Error("Initialization files changed");
    }
    const entries = await readdir(state);
    if (
      entries.length !== 4 ||
      entries.some(
        (n) =>
          ![
            "transaction",
            "preferences.json",
            "instructions.json",
            ".operation-lock",
          ].includes(n),
      )
    )
      throw new Error("Unrecognized initialization state");
    const history = join(state, "history");
    await mkdir(history, { mode: 0o700 });
    await assertHeld();
    await rename(transaction, join(history, "initialization"));
    for (const directory of [
      join(history, "initialization"),
      history,
      state,
      ...outputDirectoriesInnermostFirst(recordedOutputPaths(desired)).map(
        (relative) => join(folder, relative),
      ),
      folder,
      dirname(folder),
    ])
      await syncDirectory(directory);
    await assertHeld();
    if (layout) await verifyHandoverLayout(folder, layout);
    // Buddy's Lazurio layer and Antigravity's global skills follow the
    // initialized state, outside its journal: neither carries an ownership
    // digest (`buddy-layer.ts`, `antigravity-skills.ts`).
    const buddy = await writeBuddyLocked(folder, assertHeld);
    const antigravitySkills = await writeAntigravitySkillsLocked(
      folder,
      assertHeld,
    );
    return {
      kind: "initialized" as const,
      revision: 1,
      preset: preferences.preset,
      ...(buddy === undefined ? {} : { buddyFolder: buddy }),
      ...(antigravitySkills === undefined ? {} : { antigravitySkills }),
    };
  });
}

// Exclusive creation with the bytes made durable; returns the file identity
// the journal receipt records.
async function createFile(path: string, content: string) {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(content, "utf8");
    await file.sync();
    const stat = await file.stat();
    return { dev: String(stat.dev), ino: String(stat.ino) };
  } finally {
    await file.close();
  }
}

async function syncDirectory(directory: string) {
  const handle = await open(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** How long the adoption check waits for another holder of the Folder's
 * lock. The check is a read, and right after an upgrade it runs beside the
 * restarted Launchpad, whose own short reads hold the lock for moments
 * (issue #655); a lock still held after this is a busy Folder. */
export const adoptionReadWaitMs = 30_000;

// Idempotent re-run: valid state recorded for the same Machine reports the
// adopted Folder (with the preset and the binding it already has); another
// Machine's handover or unrecognized state is refused by name. Only the
// ephemeral operation lock is written. `null` means no Folder state exists yet.
// A binding that differs only by the one correction a refresh records (the
// Owner Organization renamed on GitHub under the same recorded id,
// `ownerOrganizationCorrection`) is the same Machine: it is reported adopted
// with `bindingCorrection`, and nothing is written here; `machine
// folder-refresh` records the correction.
export async function adoptedHandoverFolder(
  folder: string,
  machine: MachineBinding | null,
  waitMs = adoptionReadWaitMs,
  organizationKey: string | undefined = undefined,
) {
  const state = join(folder, ".lazurio");
  try {
    await lstat(state);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  let current: Awaited<ReturnType<typeof readFolderState>>;
  try {
    await inspectOwnedDirectory(state);
    current = await withFolderReadLock(
      state,
      () => readFolderState(state),
      waitMs,
    );
  } catch (error) {
    if (error instanceof Error && /busy/.test(error.message)) throw error;
    throw new FolderAdoptionError("state-unrecognized", ".lazurio");
  }
  const recorded = current.preferences.machine;
  const same = sameMachine(recorded, machine);
  const correction = same
    ? null
    : ownerOrganizationCorrection(recorded, machine, organizationKey);
  if (!same && correction === null)
    throw new FolderAdoptionError("binding-changed", ".lazurio");
  return {
    kind: "already-adopted" as const,
    revision: current.preferences.revision,
    preset: current.preferences.preset,
    ...(correction === null
      ? {}
      : {
          bindingCorrection: correction,
          next: "Run lazurio machine folder-refresh: it records the Owner Organization's new GitHub login, which the handover names with the same Organization id.",
        }),
  };
}
