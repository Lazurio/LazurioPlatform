import { createHash } from "node:crypto";
import { renderManual } from "./manual";
import {
  changedOutputPaths,
  type OutputPath,
  outputPaths,
  type RequiredOutputPath,
  recordedOutputEntries,
} from "./outputs";
import { type FolderPlan, type ObservedFile, planOutputs } from "./reconcile";
import {
  type InstructionSource,
  instructionSource,
  instructionTemplateRevision,
  parseInstructionSource,
  renderInstructions,
} from "./render";
import { renderSkills } from "./skills";
import {
  isDigest,
  type OutputDigests,
  parseFolderPreferences,
  parseInstructionManifest,
} from "./state";

type OutputMap<T> = Readonly<
  Record<RequiredOutputPath, T> & Partial<Record<OutputPath, T>>
>;
export type RenderedOutputs = OutputMap<string>;
export type DesiredOutputs = OutputMap<
  Readonly<{ content: string; digest: string }>
>;

// Every generated file of the Folder from one validated composition: AGENTS.md,
// the manual and the skills, all in the profile locale (decision F14 and its
// addendum of 2026-10-14).
export function renderOutputs(input: unknown): RenderedOutputs {
  const source = parseInstructionSource(input);
  return Object.freeze({
    "AGENTS.md": renderInstructions(source),
    ...renderManual(source),
    ...renderSkills(source),
  });
}

export function desiredOutputs(source: InstructionSource): DesiredOutputs {
  const rendered = renderOutputs(source);
  const desired: Partial<
    Record<OutputPath, { content: string; digest: string }>
  > = {};
  for (const [path, content] of recordedOutputEntries(rendered)) {
    desired[path] = Object.freeze({
      content,
      digest: createHash("sha256").update(content).digest("hex"),
    });
  }
  return Object.freeze(desired) as DesiredOutputs;
}

export function outputDigests(desired: DesiredOutputs): OutputDigests {
  return Object.freeze(
    Object.fromEntries(
      recordedOutputEntries(desired).map(([path, output]) => [
        path,
        output.digest,
      ]),
    ),
  ) as OutputDigests;
}

// Adapter-supplied state must come from the trusted local owner, not arbitrary
// imported JSON. This validates coherence, not authenticity or writer custody.
export async function previewConfiguredFolder(
  preferencesInput: unknown,
  manifestInput: unknown | null,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const preferences = parseFolderPreferences(preferencesInput);
  const manifest =
    manifestInput === null ? null : parseInstructionManifest(manifestInput);
  if (manifest && manifest.preferenceRevision !== preferences.revision)
    throw new Error("Incomplete or mismatched Folder state");
  return previewFolder(
    instructionSource(preferences),
    manifest?.outputs ?? null,
    inspect,
  );
}

// Shared read-only use case. Callers bind an owned-directory inventory adapter;
// this operation never discovers a home folder or installs/activates anything.
// `previous` holds the recorded digest of every owned output, or of a subset
// (a file without a recorded digest has no prior ownership), or null.
export async function previewFolder(
  input: unknown,
  previous: Readonly<Partial<Record<OutputPath, string>>> | null,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const source = parseInstructionSource(input);
  const recorded = previous ?? {};
  for (const path of outputPaths) {
    const digest = recorded[path];
    if (digest !== undefined && !isDigest(digest))
      throw new Error("Invalid previous output digest");
  }
  const desired = desiredOutputs(source);
  const observed: Partial<Record<OutputPath, ObservedFile>> = {};
  for (const path of changedOutputPaths(recorded, desired))
    observed[path] = await inspect(path);
  const plan: FolderPlan = planOutputs(
    recorded,
    outputDigests(desired),
    observed as Readonly<Record<OutputPath, ObservedFile>>,
  );
  return {
    kind: "folder-preview" as const,
    templateRevision: instructionTemplateRevision,
    source,
    desired,
    observed: Object.freeze(observed) as Readonly<
      Record<OutputPath, ObservedFile>
    >,
    plan,
  };
}
