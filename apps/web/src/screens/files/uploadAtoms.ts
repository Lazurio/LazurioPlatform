import { filesError, uploadPath } from "@lazurio/platform/launchpad/files-view";
import { pacedReading } from "@lazurio/platform/launchpad/paced-reading";
import { nextUpload } from "@lazurio/platform/launchpad/upload-turns";
import { Atom } from "effect/reactivity";
import { leaveToHost, placeAtom } from "~/host/host";
import { keep, kept } from "~/host/tab";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { folderAtom } from "./filesAtoms";
import { placeOf } from "./filesView";

// Uploads of the Files screen. They go a few small files or one large at a
// time, each with its own progress, and never replace a file: the server
// picks a free name.

export type UploadState =
  | Readonly<{ kind: "queued" }>
  | Readonly<{ kind: "sending"; percent: number }>
  /** Stored, under this name. */
  | Readonly<{ kind: "stored"; name: string }>
  /** Called off. Nobody here knows how much of an upload that had begun
   * went out: the file may be stored too. */
  | Readonly<{ kind: "cancelled"; begun: boolean }>
  | Readonly<{ kind: "failed"; reason: UploadFailure }>;
export type UploadFailure =
  | "disk-full"
  | "interrupted"
  /** Nobody said what became of it: it may be stored too. */
  | "unanswered"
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

// The screen's frame goes away with the page Chat leaves, and an upload under
// way loses its answer. The tab remembers the names of those, one a line, so
// that the screen says it when it opens again.
const underWayKey = "lazurio:files:under-way";
let ids = 0;

function unanswered(): readonly Upload[] {
  const names = kept(underWayKey)?.split("\n") ?? [];
  keep(underWayKey, null);
  return names.map((name) => {
    ids += 1;
    return {
      id: ids,
      name,
      folder: [],
      state: { kind: "failed", reason: "unanswered" },
    };
  });
}

/** Every upload since the screen opened, the oldest first, after those it
 * left without an answer the last time. */
export const uploadsAtom = Atom.make(unanswered()).pipe(
  Atom.keepAlive,
  Atom.withLabel("files:uploads"),
);

function rememberUnderWay() {
  const names = appAtomRegistry
    .get(uploadsAtom)
    .filter(pending)
    .map(({ name }) => name);
  keep(underWayKey, names.length === 0 ? null : names.join("\n"));
}

type Job = Readonly<{
  id: number;
  file: File;
  folder: readonly string[];
}>;
const queue: Job[] = [];
const running = new Map<Job, XMLHttpRequest>();

function say(id: number, state: UploadState) {
  appAtomRegistry.update(uploadsAtom, (uploads) =>
    uploads.map((each) => (each.id === id ? { ...each, state } : each)),
  );
}

/** The Launchpad's refusals beside its 4xx, each with its status: it gives
 * them before the file gets a name. */
const refusals: Readonly<Record<string, number>> = {
  closing: 503,
  "documents-unavailable": 503,
  "disk-full": 507,
};

/** What an answer says of an upload. A refusal means that nothing is
 * stored. Behind any other answer the file may be there: a gateway's 502, an
 * error of the Launchpad after the last byte, or a success that cannot be
 * read. */
export function uploadResult(status: number, answer: unknown): UploadState {
  if (status === 201 && typeof answer === "object" && answer !== null) {
    const { name } = answer as Record<string, unknown>;
    if (typeof name === "string") return { kind: "stored", name };
  }
  const error = filesError(answer);
  if (!(status >= 400 && status < 500) && refusals[error ?? ""] !== status)
    return { kind: "failed", reason: "unanswered" };
  switch (error) {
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

/** Reads again the folders that uploads went to. */
const readings = new Map<string, (more: boolean) => void>();
function readAgain(folder: readonly string[]) {
  const at = placeOf(folder);
  let paced = readings.get(at);
  if (paced === undefined) {
    const read = folderAtom(at);
    paced = pacedReading({
      read: () => appAtomRegistry.refresh(read),
      // Looking at a folder that is not shown would read it.
      reading: () =>
        appAtomRegistry.get(placeAtom) === at &&
        appAtomRegistry.get(read).waiting,
    });
    readings.set(at, paced);
  }
  paced(
    appAtomRegistry
      .get(uploadsAtom)
      .some((each) => pending(each) && placeOf(each.folder) === at),
  );
}

/** Begins what may go now; each one that ends makes room for the next. */
function next() {
  for (;;) {
    const job = nextUpload(queue, [...running.keys()]);
    if (job === undefined) return;
    queue.splice(queue.indexOf(job), 1);
    send(job);
  }
}

function send(job: Job) {
  const { id, file, folder } = job;
  const request = new XMLHttpRequest();
  running.set(job, request);
  say(id, { kind: "sending", percent: 0 });
  const finish = (state: UploadState) => {
    running.delete(job);
    say(id, state);
    if (state.kind === "stored") rememberUnderWay();
    // Some browsers end the upload of a closing page before the page itself,
    // which then never gets to a timer: what had no answer stays known.
    else setTimeout(rememberUnderWay);
    // The folder says what became of an upload, whatever this one heard.
    readAgain(folder);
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
    finish({ kind: "failed", reason: "unanswered" }),
  );
  request.addEventListener("abort", () =>
    finish({ kind: "cancelled", begun: true }),
  );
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
  rememberUnderWay();
  queue.push(...jobs);
  next();
}

export function cancelUpload(id: number) {
  for (const [job, request] of running)
    if (job.id === id) {
      request.abort();
      return;
    }
  const place = queue.findIndex((job) => job.id === id);
  if (place === -1) return;
  queue.splice(place, 1);
  say(id, { kind: "cancelled", begun: false });
  rememberUnderWay();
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
