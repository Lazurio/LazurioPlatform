import { rm } from "node:fs/promises";
import { join } from "node:path";
import { inspectOutput } from "./inventory";
import { type BuddyLayerPath, buddyLayerPaths } from "./outputs";

// Buddy GEN3's Lazurio layer in the Folder (root decision 0210 with its
// addendum of 2026-10-20 evening, point 1; decision F14's addendum of
// 2026-10-21) was written by every change of a Folder whose binding named no
// Buddy GEN4: his rules (`.agents/buddy/.hermes.md`) and his three Lazurio
// skills, which his Hermes loaded. Buddy GEN3 is gone (plan LZD-0033 R9), so
// nothing loads them and Lazurio writes them no more. Lazurio owned exactly
// the files of `buddyLayerPaths` and nothing else in `.agents/buddy/`, so a
// change of the Folder now removes those files where they are regular files
// of this account; a path that is anything else (a link, a directory) and
// every other file there is left as it is. Runs under the Folder's operation
// lock, after the change transaction or when it found nothing to change.
export async function removeBuddyLayerLocked(
  folder: string,
  assertHeld: () => Promise<void>,
): Promise<readonly BuddyLayerPath[]> {
  const removed: BuddyLayerPath[] = [];
  for (const path of buddyLayerPaths) {
    const observed = await inspectOutput(folder, path);
    if (observed.kind !== "regular") continue;
    await assertHeld();
    await rm(join(folder, path), { force: true });
    removed.push(path);
  }
  return Object.freeze(removed);
}
