import { parseRelativePath, placeFolder } from "@lazurio/platform/files/rules";
import type { FilesEntry } from "@lazurio/platform/launchpad/files-view";

// Pure rules of the Files screen. What the server answers and how a request
// for it is written is the Launchpad's (src/launchpad/files-view.ts).

export type Locale = "cs" | "en";
export const localeOf = (tag: string): Locale => (tag === "cs" ? "cs" : "en");

/** The folder a place names: its names joined by `/`, the empty place the
 * Documents folder. Null for one no folder can have. */
export function folderOf(at: string): readonly string[] | null {
  const parsed = parseRelativePath(at, "linux");
  return "segments" in parsed ? parsed.segments : null;
}

export const placeOf = (folder: readonly string[]): string => folder.join("/");

/** Where an agent of the Environment finds it: from the home of the account. */
export const pathOnDisk = (path: readonly string[]): string =>
  ["~", placeFolder.documents, ...path].join("/");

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
export type FilesView = "grid" | "list";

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
  locale: Locale,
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

/** When something changed, as short as it stays clear: the time today,
 * "yesterday", the day this year, the date before it. */
export function shortTime(iso: string, locale: Locale, now: Date): string {
  const at = new Date(iso);
  const day = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = (day(now) - day(at)) / 86_400_000;
  if (days === 0)
    return new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(at);
  if (days === 1) {
    const text = new Intl.RelativeTimeFormat(locale, {
      numeric: "auto",
    }).format(-1, "day");
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: locale === "cs" ? "numeric" : "short",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(at);
}
