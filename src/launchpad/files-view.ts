import { archiveName, type FilesPlace, filesUrlPath } from "../files/rules";
import type { MessageKey } from "./messages";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;
type Locale = "cs" | "en";

// Pure presentation of the Files page (decision F35); the DOM lives in
// files-panel.ts. Every value from the server is shown as text, never as
// markup, and every request path is built here from the folder's names.

export type FilesEntry = Readonly<{
  name: string;
  kind: "file" | "directory";
  size: number | null;
  modifiedAt: string;
  /** What a folder holds, where the listing was asked for it; null where it
   * is not known. */
  contents?: Readonly<{ files: number; folders: number }> | null;
}>;

export type FilesListing = Readonly<{
  path: string;
  entries: readonly FilesEntry[];
}>;

const isCount = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function isContents(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== "object" || value === undefined) return false;
  const { files, folders } = value as Record<string, unknown>;
  return isCount(files) && isCount(folders);
}

function isEntry(value: unknown): value is FilesEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  const counted = Object.hasOwn(entry, "contents");
  return (
    Object.keys(entry).length === (counted ? 5 : 4) &&
    (!counted || isContents(entry.contents)) &&
    typeof entry.name === "string" &&
    entry.name !== "" &&
    (entry.kind === "directory"
      ? entry.size === null
      : entry.kind === "file" && isCount(entry.size)) &&
    typeof entry.modifiedAt === "string" &&
    !Number.isNaN(Date.parse(entry.modifiedAt))
  );
}

/** The answer of `GET /api/files/list` in its exact shape, or null. */
export function parseFilesListing(value: unknown): FilesListing | null {
  if (typeof value !== "object" || value === null) return null;
  const answer = value as Record<string, unknown>;
  if (
    Object.keys(answer).length !== 2 ||
    typeof answer.path !== "string" ||
    !Array.isArray(answer.entries) ||
    !answer.entries.every(isEntry)
  )
    return null;
  return { path: answer.path, entries: answer.entries };
}

/** The refusal code of an answer (`{ error }`), or null. */
export function filesError(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const error = (value as Record<string, unknown>).error;
  return typeof error === "string" ? error : null;
}

/** Whether two readings say the same of an entry: its row stands. */
export const sameEntry = (one: FilesEntry, other: FilesEntry): boolean =>
  one.name === other.name &&
  one.kind === other.kind &&
  one.size === other.size &&
  one.modifiedAt === other.modifiedAt;

// The Documents need no `place`: their requests stay as they always were.
const query = (path: readonly string[], place: FilesPlace) =>
  `path=${encodeURIComponent(path.join("/"))}${place === "documents" ? "" : `&place=${place}`}`;
export const listPath = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => `/api/files/list?${query(path, place)}`;
/** The same listing with what each folder in it holds. */
export const countedListPath = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => `${listPath(path, place)}&contents=1`;
export const downloadPath = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => `/api/files/download?${query(path, place)}`;
export const zipPath = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => `/api/files/zip?${query(path, place)}`;
export const uploadPath = (
  path: readonly string[],
  name: string,
  place: FilesPlace = "documents",
) => `/api/files/upload?${query(path, place)}&name=${encodeURIComponent(name)}`;
/** The page of a folder, and the download of a file behind a gateway: the
 * same link `lazurio files link` prints. */
export const filesHref = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => filesUrlPath(path, place);
/** The name a folder's archive is saved under. */
export const zipName = (
  path: readonly string[],
  place: FilesPlace = "documents",
) => `${archiveName(path, place)}.zip`;

const numberLocale = (locale: Locale) => (locale === "cs" ? "cs-CZ" : "en-US");
// Making a formatter costs far more than using one, and a listing writes a
// size in every row. Two languages with none or one decimal: four at most.
const sizeFormats = new Map<string, Intl.NumberFormat>();
function sizeFormat(locale: Locale, digits: 0 | 1): Intl.NumberFormat {
  const key = `${locale} ${digits}`;
  let format = sizeFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(numberLocale(locale), {
      maximumFractionDigits: digits,
    });
    sizeFormats.set(key, format);
  }
  return format;
}
const units = ["B", "kB", "MB", "GB", "TB"] as const;

/** Bytes in decimal units, as people read sizes: `107 MB`, `1.5 GB`;
 * Czech with a decimal comma. Number and unit never wrap apart. */
export function formatSize(bytes: number, locale: Locale): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  const number = sizeFormat(locale, digits).format(value);
  return `${number} ${units[unit]}`;
}

/** Writes modification times in the browser's time zone (or `timeZone`).
 * Made once for a drawing of the list, not once a row, and never kept
 * longer: it holds the time zone as it was when it was made. */
export function modifiedFormat(
  locale: Locale,
  timeZone?: string,
): (iso: string) => string {
  const format = new Intl.DateTimeFormat(numberLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  return (iso) => format.format(new Date(iso));
}

/** How the folder is drawn: rows, or a grid of coloured icons. */
export type FilesLayout = "list" | "grid";
/** Where this browser keeps the person's choice of layout. */
export const filesLayoutKey = "lazurio.files.layout";
/** A stored layout, or the list where nothing (valid) is stored. */
export const parseFilesLayout = (value: string | null): FilesLayout =>
  value === "grid" ? "grid" : "list";

/** What a file is, as its icon and colour say it: by extension only. */
export type FileKind =
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "text"
  | "other";

const kinds: Readonly<Record<string, FileKind>> = {
  pdf: "pdf",
  doc: "document",
  docx: "document",
  odt: "document",
  rtf: "document",
  pages: "document",
  xls: "spreadsheet",
  xlsx: "spreadsheet",
  ods: "spreadsheet",
  csv: "spreadsheet",
  numbers: "spreadsheet",
  ppt: "presentation",
  pptx: "presentation",
  odp: "presentation",
  key: "presentation",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  heic: "image",
  svg: "image",
  mp4: "video",
  mov: "video",
  webm: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  zip: "archive",
  txt: "text",
  md: "text",
  json: "text",
};

/** The lower-case extension of a name, `""` without one (or a dotfile). */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function fileKind(name: string): FileKind {
  const extension = fileExtension(name);
  return Object.hasOwn(kinds, extension)
    ? (kinds[extension] ?? "other")
    : "other";
}

export type FilesCrumb = Readonly<{
  label: string;
  href: string;
  current: boolean;
}>;

/** The folder's path as links: the Documents folder, then each folder
 * below it; the last one is the current page. */
export function filesCrumbs(
  path: readonly string[],
  copy: Copy,
  place: FilesPlace = "documents",
): readonly FilesCrumb[] {
  return [placeLabel(place, copy), ...path].map((label, index) => ({
    label,
    href: filesHref(path.slice(0, index), place),
    current: index === path.length,
  }));
}

/** A place's name on the page: Dokumenty, Stažené. */
export const placeLabel = (place: FilesPlace, copy: Copy) =>
  place === "downloads" ? copy.filesDownloads : copy.filesRoot;

export type FilesState =
  | Readonly<{ kind: "loaded"; listing: FilesListing }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "file"; name: string }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "failed" }>;

/** What a listing answer means for the page. A name refused by the rules,
 * or a link out of the folder, is reported like a missing one. */
export function filesState(
  path: readonly string[],
  ok: boolean,
  value: unknown,
): FilesState {
  if (ok) {
    const listing = parseFilesListing(value);
    return listing === null ? { kind: "failed" } : { kind: "loaded", listing };
  }
  const error = filesError(value);
  if (error === "not-directory" && path.length > 0)
    return { kind: "file", name: path.at(-1) as string };
  if (error === "documents-unavailable") return { kind: "unavailable" };
  if (
    error === "not-found" ||
    error === "path-hidden" ||
    error === "path-invalid" ||
    error === "outside-documents" ||
    error === "not-regular"
  )
    return { kind: "missing" };
  return { kind: "failed" };
}

/** The sentence of a finished upload: done, renamed, or why it failed. */
export function uploadOutcome(
  requested: string,
  status: number,
  value: unknown,
  copy: Copy,
): Readonly<{ ok: boolean; text: string; name: string }> {
  if (status === 201 && typeof value === "object" && value !== null) {
    const saved = (value as Record<string, unknown>).name;
    if (typeof saved === "string")
      return {
        ok: true,
        name: saved,
        text:
          saved === requested.normalize("NFC")
            ? copy.filesUploaded
            : fill(copy.filesUploadedAs, { name: saved }),
      };
  }
  const error = filesError(value);
  const text =
    error === "disk-full"
      ? copy.filesUploadDiskFull
      : error === "upload-incomplete"
        ? copy.filesUploadIncomplete
        : error === "path-invalid" ||
            error === "path-hidden" ||
            error === "name-unavailable"
          ? copy.filesUploadName
          : error === "not-found" ||
              error === "not-directory" ||
              error === "outside-documents"
            ? copy.filesUploadMissing
            : copy.filesUploadFailed;
  return { ok: false, name: requested, text };
}
