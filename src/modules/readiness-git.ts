import { execFile } from "node:child_process";
import { checkoutFileBytesMax } from "../providers/owned-json";
import { parseUniqueJson } from "../providers/unique-json";

export type TreeEntry = Readonly<{
  regular: boolean;
  oid: string;
  size: number;
  path: string;
}>;

// Keep Git off Bun 1.4.2's synchronous child wait loop (#240, #247).
// Drain stdout while sending the batch, and close stdin so cat-file sees EOF.
function git(moduleDirectory: string, args: string[], input?: string) {
  return new Promise<Buffer | null>((resolve) => {
    let writeFailed = false;
    const child = execFile(
      "git",
      args,
      {
        cwd: moduleDirectory,
        encoding: "buffer",
        timeout: 20_000,
        maxBuffer: 64 * 1024 * 1024,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          GIT_TERMINAL_PROMPT: "0",
          GIT_NO_LAZY_FETCH: "1",
          GIT_NO_REPLACE_OBJECTS: "1",
        },
      },
      (error, stdout) => resolve(error || writeFailed ? null : stdout),
    );
    child.stdin?.on("error", () => {
      writeFailed = true;
    });
    child.stdin?.end(input);
  });
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Resolve HEAD only here. Batch reads use these object IDs even if a
 * checkout changes underneath us. A partial listing is never a smaller app. */
export async function committedTree(
  directory: string,
): Promise<TreeEntry[] | null> {
  const out = await git(directory, ["ls-tree", "-r", "-z", "--long", "HEAD"]);
  if (!out) return null;
  let records: string[];
  try {
    records = utf8.decode(out).split("\0");
  } catch {
    return null;
  }
  if (records.pop() !== "") return null;
  const entries: TreeEntry[] = [];
  for (const record of records) {
    // ls-tree --long can succeed with BAD in place of a missing blob's size.
    const match =
      /^(100644|100755|120000|160000) (blob|commit) ([0-9a-f]{40}|[0-9a-f]{64}) +(-|BAD|\d+)\t(.+)$/s.exec(
        record,
      );
    if (!match || (match[1] === "160000") !== (match[2] === "commit"))
      return null;
    entries.push({
      regular: match[1]?.startsWith("100") === true,
      oid: match[3] as string,
      size: Number(match[4]),
      path: match[5] as string,
    });
  }
  return entries;
}

/** Never send path names through Git's line protocol. Check every frame
 * before attributing bytes to a file, including its trailing newline. */
async function blobs(
  directory: string,
  entries: readonly TreeEntry[],
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  if (!entries.length) return files;
  const out = await git(
    directory,
    ["cat-file", "--batch"],
    entries.map((e) => `${e.oid}\n`).join(""),
  );
  if (!out) return files;
  let offset = 0;
  for (const entry of entries) {
    const header = Buffer.from(`${entry.oid} blob ${entry.size}\n`);
    if (!out.subarray(offset, offset + header.length).equals(header)) break;
    offset += header.length;
    const end = offset + entry.size;
    if (out[end] !== 10) break;
    try {
      files.set(entry.path, utf8.decode(out.subarray(offset, end)));
    } catch {
      /* Invalid UTF-8 is missing evidence too. */
    }
    offset = end + 1;
  }
  return files;
}

export async function declarationText(
  directory: string,
  files: readonly TreeEntry[],
  path: string,
): Promise<string> {
  const entry = files.find((e) => e.path === path);
  if (
    !entry?.regular ||
    !Number.isSafeInteger(entry.size) ||
    entry.size < 0 ||
    entry.size > checkoutFileBytesMax
  )
    throw new Error("Missing or unreadable committed declaration");
  const text = (await blobs(directory, [entry])).get(path);
  if (text === undefined)
    throw new Error("Git could not read the committed declaration");
  return text;
}

export async function declaration(
  directory: string,
  files: readonly TreeEntry[],
  path: string,
): Promise<unknown> {
  return parseUniqueJson(await declarationText(directory, files, path));
}

const MiB = 1024 * 1024;
const MAX_SOURCE_BYTES = 4 * MiB;
const MAX_BLOB_BYTES = MiB;

/** One budget for the complete traversal, including optional evidence last. */
export function sourceReader(directory: string) {
  const files = new Map<string, string>();
  const skipped = new Map<string, string>();
  let remaining = MAX_SOURCE_BYTES;
  async function read(entries: readonly TreeEntry[]) {
    const picked: TreeEntry[] = [];
    for (const entry of entries) {
      const { path, size } = entry;
      if (files.has(path) || skipped.has(path)) continue;
      if (!Number.isSafeInteger(size) || size < 0)
        skipped.set(path, "Git could not read the object size");
      else if (size > MAX_BLOB_BYTES)
        skipped.set(path, "exceeds the 1 MiB file limit");
      else if (size > remaining)
        skipped.set(path, "exceeds the 4 MiB total source limit");
      else {
        picked.push(entry);
        remaining -= size;
      }
    }
    const batch = await blobs(directory, picked);
    for (const { path } of picked) {
      const text = batch.get(path);
      if (text === undefined)
        skipped.set(path, "Git source could not be read as UTF-8");
      else files.set(path, text);
    }
  }
  return { files, skipped, read };
}
