import {
  countedListPath,
  downloadPath,
  type FilesState,
  filesState,
} from "@lazurio/platform/launchpad/files-view";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { placeAtom } from "~/host/host";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import {
  type FilesOrder,
  type FilesView,
  fileType,
  folderOf,
} from "./filesView";

/** A folder as it was last read. */
export type FolderRead = Readonly<{
  at: string;
  folder: readonly string[];
  state: FilesState;
}>;

async function readFolder(
  at: string,
  signal: AbortSignal,
): Promise<FolderRead> {
  const folder = folderOf(at);
  if (folder === null) return { at, folder: [], state: { kind: "missing" } };
  const response = await askLaunchpad(countedListPath(folder), { signal });
  return {
    at,
    folder,
    state: filesState(folder, response.ok, await response.json()),
  };
}

/** A folder of the Documents. */
export const folderAtom = Atom.family((at: string) =>
  launchpadAtom(`files:folder:${at}`, (signal) =>
    readFolder(at, signal).catch(
      (): FolderRead => ({
        at,
        folder: folderOf(at) ?? [],
        state: { kind: "failed" },
      }),
    ),
  ),
);

/** The folder Chat's place names; while it is being read, the one shown
 * before it. */
export const shownFolderAtom = Atom.make((get): FolderRead | null => {
  const at = get(placeAtom);
  if (at === null) return null;
  const result = get(folderAtom(at));
  return AsyncResult.isSuccess(result)
    ? result.value
    : Option.getOrNull(get.self<FolderRead | null>());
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

/** What a file shows of itself. */
export const previewAtom = Atom.family((at: string) =>
  Atom.make((get) => {
    let url: string | null = null;
    get.addFinalizer(() => {
      if (url !== null) URL.revokeObjectURL(url);
    });
    return Effect.tryPromise({
      try: async (signal) => {
        const preview = await readPreview(at, signal);
        if (preview.kind === "image") url = preview.url;
        return preview;
      },
      catch: (cause) => cause,
    }).pipe(Effect.orElseSucceed((): FilePreview => ({ kind: "none" })));
  }).pipe(Atom.setIdleTTL("1 minute"), Atom.withLabel(`files:preview:${at}`)),
);
