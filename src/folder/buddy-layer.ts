import { rm } from "node:fs/promises";
import { join } from "node:path";
import { inspectOutput } from "./inventory";
import { type BuddyLayerPath, buddyLayerPaths } from "./outputs";

// Lazurio before 0.1.39 wrote the files of `buddyLayerPaths` into every
// Folder without Buddy's own folder, and nothing reads them. Lazurio owned
// exactly those files and nothing else in `.agents/buddy/`, so a change of
// the Folder removes them where they are regular files of this account; a
// path that is anything else (a link, a directory) and every other file there
// is left as it is. Runs under the Folder's operation lock, after the change
// transaction or when it found nothing to change. It can go once no Folder is
// left at a release before 0.1.39.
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
