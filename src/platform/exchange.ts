import { dlopen } from "bun:ffi";

/** Linux's `renameat2` with `RENAME_EXCHANGE`: two paths of one filesystem
 * trade places in one step, so whoever looks at any instant, also after a loss
 * of power, finds a whole directory under each name. Two plain renames would
 * leave a moment without the first one. ext4, XFS, Btrfs and tmpfs have it;
 * where it is missing nothing changes and this throws. */
let library: ReturnType<typeof load> | undefined;
function load() {
  if (process.platform !== "linux")
    throw new Error("Unqualified exchange platform");
  return dlopen("libc.so.6", {
    renameat2: {
      args: ["i32", "ptr", "i32", "ptr", "u32"],
      returns: "i32",
    },
  } as const);
}

const currentDirectory = -100; // AT_FDCWD; both paths are absolute
const exchange = 2; // RENAME_EXCHANGE

export function exchangePaths(first: string, second: string): void {
  for (const path of [first, second])
    if (!path.startsWith("/") || path.includes("\0"))
      throw new Error("Absolute path required");
  library ??= load();
  const text = (path: string) => Buffer.from(`${path}\0`);
  if (
    library.symbols.renameat2(
      currentDirectory,
      text(first),
      currentDirectory,
      text(second),
      exchange,
    ) !== 0
  )
    throw new Error("The two paths could not trade places");
}
