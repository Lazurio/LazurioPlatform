import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { useEffect, useRef } from "react";
import { Page } from "~/components/Page";
import { Stale } from "~/components/Stale";
import { Skeleton } from "~/components/ui/skeleton";
import { placeAtom } from "~/host/host";
import { FilesNotice, OldList } from "./FilesNotice";
import { FilesPath } from "./FilesPath";
import { FileView } from "./FileView";
import { FolderView } from "./FolderView";
import { shownFolderAtom } from "./filesAtoms";
import { keepReading } from "./readingAgain";
import { DropTarget, Uploads } from "./Uploads";

/** Files: the Environment's Documents (decision F35), over the Launchpad's
 * `/api/files/*`. The place is a path in them: a folder's shows what it
 * holds, a file's the file. */
export default function FilesScreen() {
  const gt = useGT();
  const place = useAtomValue(placeAtom);
  const shown = useAtomValue(shownFolderAtom);
  const at = shown?.at;
  const stale = place !== at;
  // What the place is called: the last name of the path, or the page's.
  const current = useRef<HTMLHeadingElement & HTMLElement>(null);
  const before = useRef(at);

  useEffect(() => {
    // The link that led here is gone, so the place's name takes the focus.
    if (before.current !== undefined && before.current !== at) {
      current.current?.focus();
      current.current?.scrollIntoView({ block: "end" });
    }
    before.current = at;
  }, [at]);

  const failed = shown?.failed === true;
  useEffect(
    () => (failed && at !== undefined ? keepReading(at) : undefined),
    [failed, at],
  );

  const root = shown === null || shown.folder.length === 0;
  return (
    <>
      <DropTarget
        folder={!stale && shown?.state.kind === "loaded" ? shown.folder : null}
      />
      {shown?.state.kind === "file" ? (
        <FileView path={shown.folder} nameRef={current} stale={stale} />
      ) : (
        <Page title={gt`Files`} titleRef={root ? current : undefined}>
          {root ? null : (
            <FilesPath
              path={shown.folder}
              currentRef={current}
              className="mt-5"
            />
          )}
          <Uploads />
          <Stale stale={stale} className="mt-6 flex flex-1 flex-col">
            {shown === null ? (
              <Skeleton className="h-8.5 animate-late rounded-lg" />
            ) : shown.state.kind === "loaded" ? (
              <>
                {failed ? <OldList at={shown.at} /> : null}
                <FolderView
                  key={at}
                  folder={shown.folder}
                  entries={shown.state.listing.entries}
                />
              </>
            ) : (
              <FilesNotice at={shown.at} kind={shown.state.kind} />
            )}
          </Stale>
        </Page>
      )}
    </>
  );
}
