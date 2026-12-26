import { filesError, uploadPath } from "@lazurio/platform/launchpad/files-view";
import { Atom } from "effect/reactivity";
import { leaveToHost } from "~/host/host";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { folderAtom } from "./filesAtoms";
import { placeOf } from "./filesView";

// Uploads of the Files screen. They go one at a time, each with its own
// progress, and never replace a file: the server picks a free name.

export type UploadState =
  | Readonly<{ kind: "queued" }>
  | Readonly<{ kind: "sending"; percent: number }>
  /** Stored, under this name. */
  | Readonly<{ kind: "stored"; name: string }>
  | Readonly<{ kind: "cancelled" }>
  | Readonly<{ kind: "failed"; reason: UploadFailure }>;
export type UploadFailure =
  | "disk-full"
  | "interrupted"
  | "name"
  | "folder"
  | "other";

export type Upload = Readonly<{
  id: number;
  name: string;
  folder: readonly string[];
  state: UploadState;
}>;

/** Whether an upload is still under way. */
export const pending = ({ state }: Upload): boolean =>
  state.kind === "queued" || state.kind === "sending";

/** Every upload since the screen opened, the oldest first. */
export const uploadsAtom = Atom.make<readonly Upload[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("files:uploads"),
);

type Job = Readonly<{
  id: number;
  file: File;
  folder: readonly string[];
}>;
const queue: Job[] = [];
let running: Readonly<{ id: number; request: XMLHttpRequest }> | null = null;
let ids = 0;

function say(id: number, state: UploadState) {
  appAtomRegistry.update(uploadsAtom, (uploads) =>
    uploads.map((each) => (each.id === id ? { ...each, state } : each)),
  );
}

export function uploadResult(status: number, answer: unknown): UploadState {
  if (status === 201 && typeof answer === "object" && answer !== null) {
    const { name } = answer as Record<string, unknown>;
    if (typeof name === "string") return { kind: "stored", name };
  }
  switch (filesError(answer)) {
    case "disk-full":
      return { kind: "failed", reason: "disk-full" };
    case "upload-incomplete":
      return { kind: "failed", reason: "interrupted" };
    case "path-invalid":
    case "path-hidden":
    case "name-unavailable":
      return { kind: "failed", reason: "name" };
    case "not-found":
    case "not-directory":
    case "outside-documents":
      return { kind: "failed", reason: "folder" };
    default:
      return { kind: "failed", reason: "other" };
  }
}

function next() {
  const job = running === null ? queue.shift() : undefined;
  if (job === undefined) return;
  const { id, file, folder } = job;
  const request = new XMLHttpRequest();
  running = { id, request };
  say(id, { kind: "sending", percent: 0 });
  const finish = (state: UploadState) => {
    running = null;
    say(id, state);
    if (state.kind === "stored")
      appAtomRegistry.refresh(folderAtom(placeOf(folder)));
    next();
  };
  request.open("POST", uploadPath(folder, file.name));
  request.setRequestHeader("Content-Type", "application/octet-stream");
  request.upload.addEventListener("progress", (event) => {
    if (event.lengthComputable && event.total > 0)
      say(id, {
        kind: "sending",
        percent: Math.min(99, Math.floor((event.loaded / event.total) * 100)),
      });
  });
  request.addEventListener("load", () => {
    if (request.status === 401 || request.status === 403) leaveToHost();
    let answer: unknown = null;
    try {
      answer = JSON.parse(request.responseText);
    } catch {}
    finish(uploadResult(request.status, answer));
  });
  request.addEventListener("error", () =>
    finish({ kind: "failed", reason: "interrupted" }),
  );
  request.addEventListener("abort", () => finish({ kind: "cancelled" }));
  request.send(file);
}

export function upload(files: readonly File[], folder: readonly string[]) {
  const jobs = files.map((file): Job => {
    ids += 1;
    return { id: ids, file, folder };
  });
  appAtomRegistry.update(uploadsAtom, (uploads) => [
    ...uploads,
    ...jobs.map(
      ({ id, file }): Upload => ({
        id,
        name: file.name,
        folder,
        state: { kind: "queued" },
      }),
    ),
  ]);
  queue.push(...jobs);
  next();
}

export function cancelUpload(id: number) {
  if (running?.id === id) {
    running.request.abort();
    return;
  }
  const place = queue.findIndex((job) => job.id === id);
  if (place === -1) return;
  queue.splice(place, 1);
  say(id, { kind: "cancelled" });
}

/** Whether the last drop held a folder, which cannot be uploaded. */
export const foldersRefusedAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("files:folders-refused"),
);

/** Puts the finished uploads away. */
export function closeUploads() {
  appAtomRegistry.set(foldersRefusedAtom, false);
  appAtomRegistry.update(uploadsAtom, (uploads) => uploads.filter(pending));
}

/** Uploads the files of a drop. */
export function uploadDropped(
  transfer: DataTransfer,
  folder: readonly string[],
) {
  const files: File[] = [];
  let folders = false;
  for (const item of transfer.items) {
    if (item.kind !== "file") continue;
    if (item.webkitGetAsEntry()?.isDirectory) {
      folders = true;
      continue;
    }
    const file = item.getAsFile();
    if (file !== null) files.push(file);
  }
  appAtomRegistry.set(foldersRefusedAtom, folders);
  upload(files, folder);
}
