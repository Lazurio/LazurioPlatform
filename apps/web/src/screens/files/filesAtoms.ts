import {
  countedListPath,
  downloadPath,
  type FilesEntry,
  type FilesState,
  filesState,
} from "@lazurio/platform/launchpad/files-view";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { leftAtom, placeAtom } from "~/host/host";
import { askLaunchpad, launchpadAtom, reading } from "~/host/launchpad";
import {
  type FilesOrder,
  type FilesView,
  fileType,
  folderOf,
  placeOf,
} from "./filesView";

/** A folder as it was last read. */
export type FolderRead = Readonly<{
  at: string;
  folder: readonly string[];
  state: FilesState;
  /** That the last reading failed: the state is what one before it said, or
   * that there is none. */
  failed?: true;
}>;

async function readFolder(
  at: string,
  signal: AbortSignal,
): Promise<FolderRead> {
  const folder = folderOf(at);
  if (folder === null) return { at, folder: [], state: { kind: "missing" } };
  const response = await askLaunchpad(countedListPath(folder), { signal });
  const state = filesState(folder, response.ok, await response.json());
  // The Launchpad's own refusal says what holds now. An error of it or of
  // what stands before it says nothing about the folder.
  const refused = response.status >= 400 && response.status < 500;
  if (state.kind === "failed" && !refused)
    throw new Error("The folder was not read");
  return { at, folder, state };
}

/** A folder of the Documents. */
export const folderAtom = Atom.family((at: string) =>
  launchpadAtom(`files:folder:${at}`, (signal) => readFolder(at, signal)),
);

/** The folder Chat's place names; while it is being read, the one shown
 * before it. A list stays when reading it again fails, unless the person was
 * turned away. */
export const shownFolderAtom = Atom.make((get): FolderRead | null => {
  const at = get(placeAtom);
  if (at === null) return null;
  const result = get(folderAtom(at));
  const read = Option.getOrNull(AsyncResult.value(result));
  const unread: FolderRead = {
    at,
    folder: folderOf(at) ?? [],
    state: { kind: "failed" },
  };
  if (get(leftAtom)) return unread;
  if (AsyncResult.isFailure(result))
    return {
      ...(read?.state.kind === "loaded" ? read : unread),
      failed: true,
    };
  return read ?? Option.getOrNull(get.self<FolderRead | null>());
}).pipe(Atom.withLabel("files:shown"));

/** How folders are ordered, for as long as the screen is open. */
export const orderAtom = Atom.make<FilesOrder>("recent").pipe(
  Atom.keepAlive,
  Atom.withLabel("files:order"),
);

// The view is this browser's; without its storage it lasts as the page does.
const viewKey = "lazurio.files.view";
const storedView = (): FilesView => {
  try {
    return localStorage.getItem(viewKey) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
};
export const viewAtom = Atom.writable<FilesView, FilesView>(
  storedView,
  (context, view) => {
    try {
      localStorage.setItem(viewKey, view);
    } catch {}
    context.setSelf(view);
  },
).pipe(Atom.keepAlive, Atom.withLabel("files:view"));

/** A file as its folder lists it: null while that is read, undefined where it
 * is not there. */
export const listedFileAtom = Atom.family((at: string) =>
  Atom.make((get): FilesEntry | null | undefined => {
    const path = folderOf(at) ?? [];
    const beside = get(folderAtom(placeOf(path.slice(0, -1))));
    const read = Option.getOrNull(AsyncResult.value(beside));
    if (read === null) return AsyncResult.isFailure(beside) ? undefined : null;
    const { state } = read;
    return state.kind === "loaded"
      ? state.listing.entries.find(({ name }) => name === path.at(-1))
      : undefined;
  }).pipe(Atom.withLabel(`files:file:${at}`)),
);

export type FilePreview =
  /** The start of a text, and whether it is all of it. */
  | Readonly<{ kind: "text"; text: string; whole: boolean }>
  | Readonly<{ kind: "image"; url: string }>
  | Readonly<{ kind: "none" }>;

const previewedText = 256 * 1024;
const previewedImage = 32 * 1024 * 1024;
const imageTypes = new Set(["PNG", "JPG", "JPEG", "GIF", "WEBP"]);

/** Text, unless the bytes are none; the last character may be cut off. */
export function previewText(bytes: Uint8Array, whole: boolean): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
      stream: !whole,
    });
  } catch {
    return null;
  }
}

async function readPreview(
  at: string,
  signal: AbortSignal,
): Promise<FilePreview> {
  const path = folderOf(at);
  if (path === null) return { kind: "none" };
  const image = imageTypes.has(fileType(path.at(-1) ?? ""));
  const limit = image ? previewedImage : previewedText;
  const response = await askLaunchpad(downloadPath(path), {
    headers: { Range: `bytes=0-${limit - 1}` },
    signal,
  });
  // An empty file has no first byte to give, and says that its size is zero.
  if (
    response.status === 416 &&
    response.headers.get("content-range") === "bytes */0"
  )
    return { kind: "text", text: "", whole: true };
  if (!response.ok) return { kind: "none" };
  // `bytes 0-9/10`: whether the part is all there is.
  const size = Number(response.headers.get("content-range")?.split("/")[1]);
  const whole = response.status === 200 || size <= limit;
  if (image)
    return whole
      ? { kind: "image", url: URL.createObjectURL(await response.blob()) }
      : { kind: "none" };
  const text = previewText(new Uint8Array(await response.arrayBuffer()), whole);
  return text === null ? { kind: "none" } : { kind: "text", text, whole };
}

/** What a file shows of itself: read each time the file is opened, and again
 * when its folder lists another version of it. Nothing of a file is kept for
 * later, so nobody sees one without being let in to it. */
export const previewAtom = Atom.family((at: string) => {
  const version = Atom.map(listedFileAtom(at), (file) =>
    file === null ? null : `${file?.modifiedAt} ${file?.size}`,
  );
  return Atom.make((get) => {
    if (get(version) === null) return Effect.never;
    let url: string | null = null;
    get.addFinalizer(() => {
      if (url !== null) URL.revokeObjectURL(url);
    });
    return reading(async (signal) => {
      const preview = await readPreview(at, signal);
      if (preview.kind === "image") url = preview.url;
      return preview;
    }).pipe(Effect.orElseSucceed((): FilePreview => ({ kind: "none" })));
  }).pipe(Atom.withLabel(`files:preview:${at}`));
});
