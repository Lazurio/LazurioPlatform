import type { FilesPlace } from "../files/rules";
import { uploadOutcome, uploadPath } from "./files-view";
import type { MessageKey } from "./messages";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;

export type Upload = {
  readonly file: File;
  readonly place: FilesPlace;
  readonly folder: readonly string[];
  state: "queued" | "uploading" | "done" | "failed" | "cancelled";
  percent: number;
  text: string;
  request: XMLHttpRequest | null;
};

/** What an upload's row says about its state. */
export const uploadText = (upload: Upload, copy: Copy): string =>
  upload.state === "queued"
    ? copy.filesQueued
    : upload.state === "uploading"
      ? fill(copy.filesUploading, { percent: String(upload.percent) })
      : upload.state === "cancelled"
        ? copy.filesUploadCancelled
        : upload.text;

/** The uploads of a page that shows Files: the Launchpad's Files page and the
 * screen an app frames (F36's addendum of 2026-12-26). They go one at a
 * time, each with its own progress, and never replace a file: the server
 * picks a free name. The page draws the rows. */
export function createUploads(
  options: Readonly<{
    /** The page's credential headers: the token locally, none hosted. */
    credential: () => Record<string, string>;
    /** Called with the status of every answer. */
    denied: (status: number) => void;
    copy: () => Copy;
    /** An upload's state or progress changed. */
    changed: (upload: Upload) => void;
    /** An upload is stored, under this name. */
    stored: (upload: Upload, name: string) => void;
  }>,
) {
  const uploads: Upload[] = [];
  let sending = false;

  function send(upload: Upload): Promise<void> {
    return new Promise((done) => {
      const request = new XMLHttpRequest();
      upload.request = request;
      upload.state = "uploading";
      options.changed(upload);
      request.open(
        "POST",
        uploadPath(upload.folder, upload.file.name, upload.place),
      );
      for (const [name, value] of Object.entries(options.credential()))
        request.setRequestHeader(name, value);
      request.setRequestHeader("Content-Type", "application/octet-stream");
      request.upload.addEventListener("progress", (event) => {
        if (!event.lengthComputable || event.total === 0) return;
        upload.percent = Math.min(
          99,
          Math.floor((event.loaded / event.total) * 100),
        );
        options.changed(upload);
      });
      const finish = () => {
        upload.request = null;
        options.changed(upload);
        done();
      };
      request.addEventListener("load", () => {
        options.denied(request.status);
        let value: unknown = null;
        try {
          value = JSON.parse(request.responseText);
        } catch {}
        const outcome = uploadOutcome(
          upload.file.name,
          request.status,
          value,
          options.copy(),
        );
        upload.state = outcome.ok ? "done" : "failed";
        upload.text = outcome.text;
        finish();
        if (outcome.ok) options.stored(upload, outcome.name);
      });
      request.addEventListener("error", () => {
        upload.state = "failed";
        upload.text = options.copy().filesUploadIncomplete;
        finish();
      });
      request.addEventListener("abort", () => {
        upload.state = "cancelled";
        finish();
      });
      request.send(upload.file);
    });
  }

  async function pump() {
    if (sending) return;
    sending = true;
    try {
      for (;;) {
        const next = uploads.find((upload) => upload.state === "queued");
        if (next === undefined) break;
        await send(next);
      }
    } finally {
      sending = false;
    }
  }

  return {
    /** Every upload since the page opened, the oldest first. */
    all: uploads as readonly Upload[],
    add(
      files: readonly File[],
      place: FilesPlace,
      folder: readonly string[],
    ): readonly Upload[] {
      const added = files.map(
        (file): Upload => ({
          file,
          place,
          folder,
          state: "queued",
          percent: 0,
          text: "",
          request: null,
        }),
      );
      uploads.push(...added);
      void pump();
      return added;
    },
    cancel(upload: Upload) {
      if (upload.request !== null) upload.request.abort();
      else if (upload.state === "queued") {
        upload.state = "cancelled";
        options.changed(upload);
      }
    },
  };
}

/** The files of a drop, and whether it also held a folder, which cannot be
 * uploaded. */
export function droppedFiles(
  event: DragEvent,
): Readonly<{ files: readonly File[]; folders: boolean }> {
  const files: File[] = [];
  let folders = false;
  for (const item of event.dataTransfer?.items ?? []) {
    if (item.kind !== "file") continue;
    if (item.webkitGetAsEntry()?.isDirectory) {
      folders = true;
      continue;
    }
    const file = item.getAsFile();
    if (file !== null) files.push(file);
  }
  return { files, folders };
}
