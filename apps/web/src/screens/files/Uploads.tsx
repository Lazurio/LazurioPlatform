import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { memo, useEffect, useEffectEvent, useState } from "react";
import { SectionLabel } from "~/components/Page";
import { Button } from "~/components/ui/button";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import {
  cancelUpload,
  closeUploads,
  foldersRefusedAtom,
  pending,
  type Upload,
  uploadDropped,
  uploadsAtom,
} from "./uploadAtoms";

const holdsFiles = (
  event: DragEvent,
): event is DragEvent & {
  dataTransfer: DataTransfer;
} => event.dataTransfer?.types.includes("Files") ?? false;

/** The whole screen as the target of a drop into `folder`. Without one, over
 * a file or while the place is read, a drop is refused: the browser would
 * open the file in the screen's place. */
export function DropTarget({
  folder,
}: Readonly<{ folder: readonly string[] | null }>) {
  const gt = useGT();
  const [over, setOver] = useState(false);
  const hovered = useEffectEvent((transfer: DataTransfer) => {
    transfer.dropEffect = folder === null ? "none" : "copy";
  });
  const dropped = useEffectEvent((transfer: DataTransfer) => {
    if (folder !== null) uploadDropped(transfer, folder);
  });

  useEffect(() => {
    const { signal, abort } = abortable();
    // Entering a child comes before leaving its parent.
    let depth = 0;
    const listen = (
      type: "dragenter" | "dragover" | "dragleave" | "drop",
      act: (transfer: DataTransfer) => void,
    ) =>
      window.addEventListener(
        type,
        (event) => {
          if (!holdsFiles(event)) return;
          event.preventDefault();
          act(event.dataTransfer);
        },
        { signal },
      );
    listen("dragenter", () => {
      depth += 1;
      setOver(true);
    });
    listen("dragover", (transfer) => hovered(transfer));
    listen("dragleave", () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    });
    listen("drop", (transfer) => {
      depth = 0;
      setOver(false);
      dropped(transfer);
    });
    return abort;
  }, []);

  return over && folder !== null ? (
    <div className="pointer-events-none fixed inset-2 z-50 grid place-items-center rounded-2xl border-2 border-primary border-dashed bg-background/85">
      <p className="px-6 text-center font-medium">
        {folder.length === 0
          ? gt`Drop files to upload them here`
          : gt`Drop files to upload them to ${{ folder: folder[folder.length - 1] ?? "" }}`}
      </p>
    </div>
  ) : null;
}

function abortable() {
  const controller = new AbortController();
  return { signal: controller.signal, abort: () => controller.abort() };
}

/** The uploads since the screen opened, above what the folder holds. */
export function Uploads() {
  const gt = useGT();
  const uploads = useAtomValue(uploadsAtom);
  const refused = useAtomValue(foldersRefusedAtom);
  const stored = uploads.findLast(({ state }) => state.kind === "stored");
  const shown = uploads.length > 0 || refused;
  return (
    <>
      <p role="status" className="sr-only">
        {stored?.state.kind === "stored"
          ? gt`${{ name: stored.state.name }} uploaded.`
          : ""}
      </p>
      {shown ? (
        <section
          aria-labelledby="uploads"
          className="mt-6 rounded-xl border bg-card"
        >
          <header className="flex min-h-10 items-center justify-between gap-2 ps-3.5 pe-1.5">
            <SectionLabel id="uploads">{gt`Uploads`}</SectionLabel>
            {uploads.some(pending) ? null : (
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={gt`Close the uploads`}
                onClick={closeUploads}
              >
                <Icon name="close" />
              </Button>
            )}
          </header>
          {refused ? (
            <p role="alert" className="px-3.5 pb-3 text-sm">
              {gt`Folders cannot be uploaded: upload the files inside, or a ZIP.`}
            </p>
          ) : null}
          <ul className="max-h-60 overflow-y-auto overscroll-contain">
            {uploads.map((each) => (
              <UploadRow key={each.id} upload={each} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** Drawn again only when its own upload changes: thousands may be listed, and
 * each of them changes a few times. */
const UploadRow = memo(function UploadRow({
  upload,
}: Readonly<{ upload: Upload }>) {
  const gt = useGT();
  const { name, state } = upload;
  const percent = state.kind === "sending" ? state.percent : 0;
  const said = (): string => {
    switch (state.kind) {
      case "queued":
        return gt`Waiting`;
      case "sending":
        return gt`Uploading, ${{ percent }}%`;
      case "stored":
        return state.name === name.normalize("NFC")
          ? gt`Uploaded`
          : gt`Uploaded as ${{ name: state.name }}`;
      case "cancelled":
        return state.begun
          ? gt`Cancelled. If the file was uploaded in time, it is in the folder.`
          : gt`Cancelled`;
      case "failed":
        switch (state.reason) {
          case "disk-full":
            return gt`There is not enough free space.`;
          case "interrupted":
            return gt`The upload was interrupted. Try again.`;
          case "unanswered":
            return gt`It could not be verified that the file was uploaded. Look in the folder before you upload it again.`;
          case "name":
            return gt`This name cannot be used here. Rename the file and try again.`;
          case "folder":
            return gt`The folder no longer exists.`;
          case "other":
            return gt`The upload failed. Try again.`;
        }
    }
  };
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t px-3.5 py-2">
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate font-medium text-[0.8125rem] leading-4.5">
          {name}
        </span>
        <span
          className={cn(
            "text-xs leading-4 tabular-nums",
            state.kind === "failed"
              ? "text-destructive-foreground"
              : "text-muted-foreground",
          )}
        >
          {said()}
        </span>
      </span>
      {pending(upload) ? (
        <Button
          variant="ghost-muted"
          size="sm"
          aria-label={gt`Cancel the upload of ${{ name }}`}
          onClick={() => cancelUpload(upload.id)}
        >
          {gt`Cancel`}
        </Button>
      ) : null}
      {state.kind === "sending" ? (
        <div
          role="progressbar"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="col-span-full mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-200 ease-linear motion-reduce:transition-none"
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        </div>
      ) : null}
    </li>
  );
});
