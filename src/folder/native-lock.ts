import { dlopen } from "bun:ffi";

// Pinned Bun; tested on local ext4. Keep the library alive with locks.
let library: ReturnType<typeof load> | undefined;
function load() {
  if (process.platform !== "linux")
    throw new Error("Unqualified lock platform");
  return dlopen("libc.so.6", {
    flock: { args: ["i32", "i32"], returns: "i32" },
  });
}

/** Another holder has the Folder operation lock right now (or, for an
 * unmarked lock, is creating it or left it for recovery). The message is the
 * one every caller has always seen. */
export class FolderOperationBusyError extends Error {}

export function lockDirectoryDescriptor(fd: number) {
  library ??= load();
  // LOCK_EX | LOCK_NB. Any failure refuses entry, never guesses from PID/age.
  if (library.symbols.flock(fd, 2 | 4) !== 0)
    throw new FolderOperationBusyError(
      "Folder operation busy or requires recovery",
    );
}

// O_CLOEXEC, which node:fs constants do not carry.
export const closeOnExecFlag = 0x80000;
