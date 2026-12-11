import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { inspectOutput } from "./inventory";
import { withFolderOperationLock } from "./lock";
import {
  ensureOutputDirectories,
  outputDirectoriesInnermostFirst,
} from "./output-directories";
import {
  changedOutputPaths,
  isOutputPath,
  type OutputPath,
  outputFile,
  stagedName,
} from "./outputs";
import { inspectOwnedDirectory } from "./owned-directory";
import { executionOs } from "./platform";
import { renderOutputs } from "./preview";
import {
  inspectStateLayout,
  readOwnedStateFile,
  readStateJson,
} from "./read-state";
import { instructionSource } from "./render";
import { parseFolderPreferences, parseInstructionManifest } from "./state";
import { validatePreparation } from "./validate-preparation";

type StateName = "preferences.json" | "instructions.json";
type ReplacedName = OutputPath | StateName;
export type ApplicationStep = ReplacedName | `renamed:${ReplacedName}`;

// The fixed replacement order: every generated output first, the two state
// files last, so the manifest that claims the new digests is the final rename.
type Replacement = Readonly<{
  name: ReplacedName;
  staged: string;
  directory: string;
  file: string;
}>;
function replacements(
  folder: string,
  paths: readonly OutputPath[],
): readonly Replacement[] {
  const state = join(folder, ".lazurio");
  return [
    ...paths.map((path) => {
      const { directory, name } = outputFile(folder, path);
      return { name: path, staged: stagedName(path), directory, file: name };
    }),
    {
      name: "preferences.json" as const,
      staged: "preferences.json",
      directory: state,
      file: "preferences.json",
    },
    {
      name: "instructions.json" as const,
      staged: "instructions.json",
      directory: state,
      file: "instructions.json",
    },
  ];
}

// Development-only existing-file activation. The journal remains pending even
// after all replacements; retirement and stale-lock recovery are separate gates.
// Requires a cooperative, stable owner filesystem, not hostile same-user writers.
export async function applyPreparation(
  folder: string,
  checkpoint: (step: ApplicationStep) => Promise<void> = async () => {},
) {
  await inspectOwnedDirectory(folder);
  return withFolderOperationLock(join(folder, ".lazurio"), (assertHeld) =>
    applyPreparationLocked(folder, assertHeld, checkpoint),
  );
}

// Internal entry for a caller retaining the same operation lock.
export async function applyPreparationLocked(
  folder: string,
  assertHeld: () => Promise<void>,
  checkpoint: (step: ApplicationStep) => Promise<void> = async () => {},
) {
  await assertHeld();
  const state = join(folder, ".lazurio");
  const transaction = join(state, "transaction");
  const initial = await inspectProgress(folder);
  for (const item of initial.items) {
    const current = await inspectProgress(folder);
    if (current.applied.includes(item.name)) {
      await assertHeld();
      await syncDirectory(item.directory);
      await syncDirectory(transaction);
      continue;
    }
    // A top-level entry the Folder does not own is never read, written or
    // moved here, and it does not stop a replacement (decision F10's
    // addendum of 2026-11-03): the outputs are owned paths only.
    // A skill's directories are created by the rename that first writes into
    // them (an upgrade from manifest schema 2); existing ones are checked.
    const destination = join(item.directory, item.file);
    if (isOutputPath(item.name) && current.desired[item.name] === undefined) {
      await assertHeld();
      await unlink(destination);
    } else {
      if (isOutputPath(item.name))
        await ensureOutputDirectories(folder, item.name);
      await assertHeld();
      await rename(join(transaction, item.staged), destination);
    }
    await checkpoint(`renamed:${item.name}`);
    await syncDirectory(item.directory);
    await syncDirectory(transaction);
    await checkpoint(item.name);
  }
  // Resume may observe a rename whose directory sync previously failed.
  for (const directory of outputDirectoriesInnermostFirst(initial.paths))
    await syncDirectory(join(folder, directory));
  await syncDirectory(folder);
  await syncDirectory(state);
  await syncDirectory(transaction);
  const verified = await inspectProgress(folder);
  await assertHeld();
  return {
    kind: "applied-journal-retained" as const,
    revision: verified.revision,
  };
}

// Caller holds the common lock. Only a prefix of the fixed replacement order is
// accepted; each consumed stage must be the recorded inode now at its destination.
async function inspectProgress(folder: string, archivedRevision?: number) {
  const state = join(folder, ".lazurio");
  const transaction =
    archivedRevision === undefined
      ? join(state, "transaction")
      : join(state, "history", `revision-${archivedRevision}`);
  const root = await inspectOwnedDirectory(folder);
  const metadata = await inspectOwnedDirectory(state);
  const stage = await inspectOwnedDirectory(transaction);
  const manual = await inspectOwnedDirectory(join(folder, "manual"));
  if (
    root.dev !== metadata.dev ||
    root.dev !== stage.dev ||
    root.dev !== manual.dev
  )
    throw new Error("Cross-filesystem transaction is unsupported");
  await inspectStateLayout(state, archivedRevision === undefined);
  const before = await readStateJson(transaction, "before.json");
  const marker = await readStateJson(transaction, "prepared.json");
  const previous = parseInstructionManifest(before.manifest).outputs;
  const desired = parseInstructionManifest(marker.manifest).outputs;
  const paths = changedOutputPaths(previous, desired);
  const items = replacements(folder, paths);
  const stagedEntries = await readdir(transaction);
  if (
    !stagedEntries.includes("before.json") ||
    !stagedEntries.includes("prepared.json") ||
    stagedEntries.some(
      (n) =>
        ![
          ...items
            .filter(
              (item) =>
                !isOutputPath(item.name) || desired[item.name] !== undefined,
            )
            .map((item) => item.staged),
          "before.json",
          "prepared.json",
        ].includes(n),
    )
  )
    throw new Error("Incomplete or unrecognized transaction");
  const preferences = parseFolderPreferences(marker.preferences);
  const stagedContents: Partial<Record<OutputPath, string>> = {};
  const rendered = renderOutputs(instructionSource(preferences));
  for (const path of paths) {
    const content = stagedEntries.includes(stagedName(path))
      ? (await readOwnedStateFile(transaction, stagedName(path))).content
      : rendered[path];
    if (content !== undefined) stagedContents[path] = content;
  }
  const validated = await validatePreparation(
    before,
    preferences,
    marker.manifest,
    marker,
    stagedContents,
  );
  if (preferences.profile.os !== executionOs(process.platform))
    throw new Error("Transaction execution OS mismatch");
  // A generated output is compared by its digest: the one the previous
  // manifest records before the replacement (after a template upgrade this
  // product cannot render those bytes again), the planned one after it. An
  // output the previous manifest does not own has no identity before: the
  // transaction creates it, and nothing may be at its path until then.
  const expected = (name: ReplacedName, side: "before" | "after") => {
    if (name === "preferences.json")
      return {
        content: JSON.stringify(
          side === "before"
            ? validated.previousPreferences
            : validated.plan.preferences,
        ),
        identity:
          side === "before"
            ? validated.previousPreferencesIdentity
            : validated.stagedPreferencesIdentity,
      };
    if (name === "instructions.json")
      return {
        content: JSON.stringify(
          side === "before"
            ? validated.previousManifest
            : validated.plan.manifest,
        ),
        identity:
          side === "before"
            ? validated.previousManifestIdentity
            : validated.stagedManifestIdentity,
      };
    return {
      content:
        side === "before"
          ? validated.previousManifest.outputs[name]
          : validated.plan.desired[name]?.digest,
      identity:
        side === "before"
          ? validated.previousIdentities[name]
          : (validated.stagedIdentities[name] ?? null),
    };
  };
  const applied: ReplacedName[] = [];
  let pending = false;
  for (const item of items) {
    const staged = stagedEntries.includes(item.staged)
      ? await readOwnedStateFile(transaction, item.staged)
      : null;
    const before = expected(item.name, "before");
    const after = expected(item.name, "after");
    // A removal has no staged file. Its applied state is the absence of the
    // old file, and a still-present file must match the recorded identity.
    const removing =
      isOutputPath(item.name) && desired[item.name] === undefined;
    const removal = removing ? await inspectOutput(folder, item.name) : null;
    if (removal?.kind === "unsafe")
      throw new Error("Transaction conflicts with active state");
    const removalPending = removal?.kind === "regular";
    const current = staged || removalPending ? before : after;
    if (current.identity === null) {
      if (await exists(join(item.directory, item.file)))
        throw new Error("Transaction conflicts with active state");
    } else {
      const active = await readOwnedStateFile(item.directory, item.file);
      if (
        JSON.stringify(active.identity) !== JSON.stringify(current.identity) ||
        normalize(item.name, active.content) !== current.content
      )
        throw new Error("Transaction conflicts with active state");
    }
    if (staged) {
      pending = true;
      if (
        JSON.stringify(staged.identity) !== JSON.stringify(after.identity) ||
        normalize(item.name, staged.content) !== after.content
      )
        throw new Error("Transaction conflicts with staged state");
    } else if (removalPending) {
      pending = true;
    } else {
      if (pending)
        throw new Error("Unrecognized transaction replacement order");
      applied.push(item.name);
    }
  }
  return {
    applied,
    items,
    paths,
    desired,
    revision: preferences.revision,
    total: items.length,
    // The binding before and after is the same Machine (the planner refuses
    // another), so either side decides whether the Folder is hosted.
    machine: validated.previousPreferences.machine,
  };
}

// Explicit close operation: preserve the verified journal by moving it to a
// revision-keyed archive. Never delete or overwrite an existing history entry.
export async function finalizePreparation(
  folder: string,
  revision: number,
  checkpoint: (step: "history" | "archived") => Promise<void> = async () => {},
) {
  await inspectOwnedDirectory(folder);
  return withFolderOperationLock(join(folder, ".lazurio"), (assertHeld) =>
    finalizePreparationLocked(folder, revision, assertHeld, checkpoint),
  );
}

// Internal entry for a caller retaining the same operation lock.
export async function finalizePreparationLocked(
  folder: string,
  revision: number,
  assertHeld: () => Promise<void>,
  checkpoint: (step: "history" | "archived") => Promise<void> = async () => {},
) {
  await assertHeld();
  if (!Number.isSafeInteger(revision) || revision < 2)
    throw new Error("Invalid finalized revision");
  await inspectOwnedDirectory(folder);
  const state = join(folder, ".lazurio");
  const history = join(state, "history");
  const transaction = join(state, "transaction");
  const archive = join(history, `revision-${revision}`);
  const pending = await exists(transaction);
  const verified = await inspectProgress(
    folder,
    pending ? undefined : revision,
  );
  if (
    verified.revision !== revision ||
    verified.applied.length !== verified.total
  )
    throw new Error("Transaction is not fully applied at requested revision");
  if (pending) {
    if (!(await exists(history))) await mkdir(history, { mode: 0o700 });
    await inspectStateLayout(state, true);
    await syncDirectory(state);
    await checkpoint("history");
    if (await exists(archive))
      throw new Error("History destination already exists");
    // Revalidate after the test interruption boundary and immediately before move.
    const current = await inspectProgress(folder);
    if (
      current.revision !== revision ||
      current.applied.length !== current.total
    )
      throw new Error("Transaction changed before finalization");
    await assertHeld();
    await rename(transaction, archive);
    await checkpoint("archived");
  }
  await syncDirectory(history);
  await syncDirectory(state);
  const final = await inspectProgress(folder, revision);
  if (final.revision !== revision || final.applied.length !== final.total)
    throw new Error("Finalized transaction no longer matches active state");
  await assertHeld();
  return { kind: "finalized" as const, revision };
}

// Internal recovery entry; caller retains the common lock. Check the intended
// target before applying any remaining replacement, not merely after success.
export async function resumePreparationLocked(
  folder: string,
  targetRevision: number,
  assertHeld: () => Promise<void>,
) {
  await assertHeld();
  if (!Number.isSafeInteger(targetRevision) || targetRevision < 2)
    throw new Error("Invalid recovery target revision");
  const pending = await exists(join(folder, ".lazurio", "transaction"));
  const current = await inspectProgress(
    folder,
    pending ? undefined : targetRevision,
  );
  if (current.revision !== targetRevision)
    throw new Error("Recovery target revision mismatch");
  // A top-level entry the Folder does not own does not stop recovery either:
  // it is left exactly as it is (decision F10's addendum of 2026-11-03).
  if (pending) await applyPreparationLocked(folder, assertHeld);
  await finalizePreparationLocked(folder, targetRevision, assertHeld);
  return { kind: "recovered" as const, revision: targetRevision };
}

async function exists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

// The comparable form of a replaced file: parsed state, or an output's digest.
function normalize(name: ReplacedName, content: string) {
  if (name === "preferences.json")
    return JSON.stringify(parseFolderPreferences(JSON.parse(content)));
  if (name === "instructions.json")
    return JSON.stringify(parseInstructionManifest(JSON.parse(content)));
  return createHash("sha256").update(content).digest("hex");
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
