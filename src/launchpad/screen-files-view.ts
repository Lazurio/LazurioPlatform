import { parseRelativePath } from "../files/rules";
import type { FilesEntry } from "./files-view";

// Pure rules of the Files screen (F36's addendum of 2026-12-26); the DOM
// lives in screen-files-page.ts, what it shares with the Launchpad's Files
// page in files-view.ts and files-uploads.ts.

/** The folder a place names: its names joined by `/`, the empty place the
 * Documents folder. Null for one no folder can have. */
export function screenFolder(at: string): readonly string[] | null {
  const parsed = parseRelativePath(at, "linux");
  return "segments" in parsed ? parsed.segments : null;
}

/** A file's type as its badge says it: a short extension, else nothing. */
export function fileType(name: string): string {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1) : "";
  return /^[\p{L}\p{N}]{1,5}$/u.test(extension) ? extension.toUpperCase() : "";
}

/** Text as the search compares it: without case and diacritics. */
export const searchable = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase();

export type FilesOrder = "recent" | "name";

export type FilesShown = Readonly<{
  folders: readonly FilesEntry[];
  files: readonly FilesEntry[];
  /** The types to filter by, none where there is nothing to choose. */
  types: readonly string[];
  /** The chosen type, or the empty one where no file shown has it. */
  type: string;
}>;

/** What the screen shows of a folder. */
export function filesShown(
  entries: readonly FilesEntry[],
  choice: Readonly<{ search: string; type: string; order: FilesOrder }>,
  locale: "cs" | "en",
): FilesShown {
  const { compare } = new Intl.Collator(locale, { numeric: true });
  const byName = (a: FilesEntry, b: FilesEntry) => compare(a.name, b.name);
  const search = searchable(choice.search.trim());
  const found = entries
    .filter((entry) => searchable(entry.name).includes(search))
    .sort(
      choice.order === "name"
        ? byName
        : (a, b) =>
            Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt) || byName(a, b),
    );
  const files = found.filter((entry) => entry.kind === "file");
  const types = [
    ...new Set(files.map((entry) => fileType(entry.name)).filter(Boolean)),
  ].sort(compare);
  const type = types.includes(choice.type) ? choice.type : "";
  return {
    folders: found.filter((entry) => entry.kind === "directory"),
    files:
      type === ""
        ? files
        : files.filter((entry) => fileType(entry.name) === type),
    types: types.length > 1 ? types : [],
    type,
  };
}
