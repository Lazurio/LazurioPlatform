import { mkdir, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  type DocumentsHost,
  documentAt,
  isRefused,
  keepDownload,
  openDocuments,
} from "../../files/documents";
import { downloadName, filesUrlPath } from "../../files/rules";

// The files the Environment browser downloads (F39's addendum of 2026-12-01,
// LZD-0025 B12). The hub of the people's view, the one client that stays
// connected to the browser, has Chrome save every download into a hidden
// folder of `~/Documents/Downloads` under its GUID (`allowAndName`). When a
// download completes it moves the file next to that folder under the name
// the page gave it, never over another file, and offers it to whoever views
// the tab through the Files page, which serves `~/Documents`. Chrome itself
// cannot be left to name the files: with `allow` it writes over a file of
// the same name, and the folder a client sets lasts only while that client
// is connected (measured on Chrome 156).

/** The folder of `~/Documents` the downloads are kept in. */
export const downloadsFolder = "Downloads";
/** The folder inside it Chrome saves into: hidden, so the Files page never
 * serves a file that is still being written or not yet named. */
export const incomingFolder = ".incoming";

/** A download kept in the Documents folder: its name there, its size, and
 * the link of the Files page that downloads it in the person's own browser;
 * null where this Environment has no Files page. */
export type KeptDownload = Readonly<{
  name: string;
  size: number;
  url: string | null;
}>;

export type DownloadSeams = Readonly<{
  /** The folder Chrome saves into, made when it is missing; null where
   * there is no usable Documents folder, and then the hub leaves the
   * browser's downloads as they are. */
  incoming: () => Promise<string | null>;
  /** Keeps a completed download under `name` (as the page suggested it):
   * moves it when it lies in `incoming` (`own`), copies it from anywhere
   * else. Null when it could not be kept. */
  keep: (
    file: string,
    name: string,
    own: boolean,
  ) => Promise<KeptDownload | null>;
  /** What lies in `incoming`, by the GUIDs Chrome names the files with:
   * downloads it completed (`<guid>`) and those it is still writing
   * (`<guid>.crdownload`). A download whose end the hub did not hear of
   * (it was disconnected, and Chrome tells the end only to the client
   * connected then) is found here. */
  sweep: (incoming: string) => Promise<IncomingFiles>;
}>;

export type IncomingFiles = Readonly<{
  completed: readonly string[];
  running: readonly string[];
}>;

const guidName =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.crdownload)?$/i;

/** The downloads in a listing of `incoming` (F39's addendum of
 * 2026-12-01): a name that is a GUID is a completed one, the same with
 * `.crdownload` one Chrome still writes (measured on Chrome 156); anything
 * else is no download of the browser's. */
export function incomingFiles(names: readonly string[]): IncomingFiles {
  const completed: string[] = [];
  const running: string[] = [];
  for (const name of names) {
    const found = guidName.exec(name);
    if (found === null) continue;
    (found[2] === undefined ? completed : running).push(
      (found[1] as string).toLowerCase(),
    );
  }
  return Object.freeze({ completed, running });
}

/** The downloads of this account's Documents folder. `filesOrigin` is the
 * origin of this Environment's Launchpad, whose Files page serves the
 * folder (the handover's `entry.launchpad`), or null without one. */
export function documentsDownloads(
  host: DocumentsHost,
  filesOrigin: () => Promise<string | null>,
): DownloadSeams {
  /** `~/Documents/Downloads` by its real path, made when missing, and the
   * Documents folder it lies in; null when either is not usable. */
  const folder = async () => {
    const documents = await openDocuments(host, { create: true });
    if (isRefused(documents)) return null;
    const path = join(documents.real, downloadsFolder);
    await mkdir(path, { recursive: true, mode: 0o700 });
    const entry = await documentAt(documents, await realpath(path));
    if (isRefused(entry) || entry.kind !== "directory") return null;
    return { documents, real: entry.real };
  };
  return Object.freeze({
    incoming: async () => {
      const found = await folder();
      if (found === null) return null;
      const incoming = join(found.real, incomingFolder);
      await mkdir(incoming, { recursive: true, mode: 0o700 });
      return incoming;
    },
    keep: async (file, name, own) => {
      const found = await folder();
      if (found === null) return null;
      const kept = await keepDownload(
        host,
        found.real,
        file,
        downloadName(name, host.platform),
        own,
      );
      if (kept === null) return null;
      const origin = await filesOrigin().catch(() => null);
      const entry = await documentAt(
        found.documents,
        join(found.real, kept.name),
      );
      return Object.freeze({
        ...kept,
        url:
          origin === null || isRefused(entry)
            ? null
            : `${origin}${filesUrlPath(entry.segments)}`,
      });
    },
    sweep: async (incoming) =>
      incomingFiles(await readdir(incoming).catch(() => [])),
  });
}
