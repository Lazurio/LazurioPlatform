import { join } from "node:path";
import {
  acquireFileLock,
  type FileLock,
  FileLockError,
} from "../platform/flock";

// Two kernel locks on files of the workshop, which stay there; the kernel
// frees them when their holder ends.

async function lock(path: string, timeoutMs: number): Promise<FileLock | null> {
  try {
    return await acquireFileLock(path, { timeoutMs, pollMs: 100 });
  } catch (error) {
    if (error instanceof FileLockError && error.reason === "busy") return null;
    throw error;
  }
}

/** Held while a copy is made and while the clean-up decides about one task,
 * so that neither sees the other half done. Null when the other did not end
 * in time. */
export const lockWorkshop = (workshop: string, timeoutMs = 5_000) =>
  lock(join(workshop, ".lazurio-workshop.lock"), timeoutMs);

/** One clean-up at a time. */
export const lockClean = (workshop: string) =>
  lock(join(workshop, ".lazurio-clean.lock"), 0);
