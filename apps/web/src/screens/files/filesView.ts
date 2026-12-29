import {
  type FilesPlace,
  parseRelativePath,
  placeFolder,
  placePrefix,
} from "@lazurio/platform/files/rules";
import type { FilesEntry } from "@lazurio/platform/launchpad/files-view";

// Pure rules of the Files screen. What the server answers and how a request
// for it is written is the Launchpad's (src/launchpad/files-view.ts).

export type Locale = "cs" | "en";
export const localeOf = (tag: string): Locale => (tag === "cs" ? "cs" : "en");

/** A folder or a file: in the Documents or in the Downloads, and its path
 * there. */
export type Spot = Readonly<{ root: FilesPlace; path: readonly string[] }>;

// No path in the Documents begins with a slash.
const downloads = placePrefix.downloads;

/** What a place of the screen names: a path in the Documents, the empty place
 * the folder itself, or `/downloads` and one in the Downloads. Null for a
 * path nothing can have. */
export function spotOf(at: string): Spot | null {
  const root =
    at === downloads || at.startsWith(`${downloads}/`)
      ? "downloads"
      : "documents";
  const parsed = parseRelativePath(
    root === "downloads" ? at.slice(downloads.length + 1) : at,
  );
  return "segments" in parsed ? { root, path: parsed.segments } : null;
}

export const placeOf = ({ root, path }: Spot): string =>
  (root === "downloads" ? [downloads, ...path] : path).join("/");

export const inside = ({ root, path }: Spot, name: string): Spot => ({
  root,
  path: [...path, name],
});
/** The folder it lies in, or one `depth` names from the root. */
export const above = ({ root, path }: Spot, depth = path.length - 1): Spot => ({
  root,
  path: path.slice(0, Math.max(0, depth)),
});

/** Where an agent of the Environment finds it: from the home of the account. */
export const pathOnDisk = ({ root, path }: Spot): string =>
  ["~", placeFolder[root], ...path].join("/");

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

/** Writes when something changed, as short as it stays clear: the time today,
 * "yesterday", the day this year, the date before it. Made once for a drawing
 * of the list and not once a row, since making a formatter costs far more than
 * using one; never kept longer, since it holds the time zone it was made in. */
export function shortTimes(locale: Locale, now: Date): (iso: string) => string {
  const day = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const today = day(now);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  const parts = {
    day: "numeric",
    month: locale === "cs" ? "numeric" : "short",
  } as const;
  const thisYear = new Intl.DateTimeFormat(locale, parts);
  const before = new Intl.DateTimeFormat(locale, { ...parts, year: "numeric" });
  const word = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
    -1,
    "day",
  );
  const yesterday = word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
  return (iso) => {
    const at = new Date(iso);
    const days = (today - day(at)) / 86_400_000;
    if (days === 0) return time.format(at);
    if (days === 1) return yesterday;
    return (at.getFullYear() === now.getFullYear() ? thisYear : before).format(
      at,
    );
  };
}
