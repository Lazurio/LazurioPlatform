import { join } from "node:path";
import {
  outputDirectories,
  outputFile,
  recordedOutputEntries,
  recordedOutputPaths,
} from "../../src/folder/outputs";
import { outputDigests, previewFolder } from "../../src/folder/preview";
import { mkdirOwnedFixture, writeOwnedFixture } from "./owned-files";

// A hand-built Folder at revision 1 as the initializer would leave it: every
// generated output at its place, `.lazurio/` with preferences and manifest.
// Tests that exercise the transaction directly start from this.
export async function writeRenderedFolder(
  folder: string,
  source: {
    preset: string;
    machine: unknown;
    profile: unknown;
    tools?: readonly string[];
  },
) {
  const state = join(folder, ".lazurio");
  const preview = await previewFolder(source, null, async () => ({
    kind: "absent",
  }));
  for (const directory of new Set(
    recordedOutputPaths(preview.desired).flatMap(outputDirectories),
  ))
    await mkdirOwnedFixture(join(folder, directory));
  for (const [path, output] of recordedOutputEntries(preview.desired)) {
    const { directory, name } = outputFile(folder, path);
    await writeOwnedFixture(join(directory, name), output.content);
  }
  const preferences = JSON.stringify({
    schemaVersion: 2,
    revision: 1,
    preset: { name: source.preset, version: 1, selection: "derived" },
    machine: source.machine,
    profile: source.profile,
    customInstructions: "",
    // Present only when something is enabled (decision F18).
    ...(source.tools?.length ? { tools: source.tools } : {}),
  });
  const manifest = JSON.stringify({
    schemaVersion: 10,
    preferenceRevision: 1,
    templateRevision: preview.templateRevision,
    outputs: outputDigests(preview.desired),
  });
  await writeOwnedFixture(join(state, "preferences.json"), preferences);
  await writeOwnedFixture(join(state, "instructions.json"), manifest);
  return { preview, preferences, manifest };
}
