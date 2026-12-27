import { lstat, readFile } from "node:fs/promises";

// A T3 Code server's `settings.json`, read without writing: the links
// between T3 Code servers read the Chat's beta switch through it
// (`src/t3-links/settings.ts`), and the AI probe the Chat's providers
// (`src/tools/ai-probe.ts`).

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";

/** `settings.json` as it is now: absent (`raw` null), or plain JSON, an
 * object whose `providerInstances` is absent or an object. Anything else is
 * left as it is: a file T3 Code cannot decode stays for the user to repair,
 * as T3 Code keeps it, and one with comments, which T3 Code reads but a
 * rewrite would drop, stays the person's. So does a link or another kind of
 * file on the way. */
export type Settings = Readonly<{ raw: string | null; document: Json }>;

export async function readSettings(
  directories: readonly string[],
  path: string,
): Promise<Settings | "unsafe"> {
  for (const directory of directories) {
    try {
      if (!(await lstat(directory)).isDirectory()) return "unsafe";
    } catch (error) {
      if (missing(error)) return { raw: null, document: {} };
      return "unsafe";
    }
  }
  let raw: string;
  try {
    if (!(await lstat(path)).isFile()) return "unsafe";
    raw = await readFile(path, "utf8");
  } catch (error) {
    return missing(error) ? { raw: null, document: {} } : "unsafe";
  }
  if (raw.trim() === "") return { raw, document: {} };
  try {
    const document: unknown = JSON.parse(raw);
    if (
      !isObject(document) ||
      (document.providerInstances !== undefined &&
        !isObject(document.providerInstances))
    )
      return "unsafe";
    return { raw, document };
  } catch {
    return "unsafe";
  }
}
