import { useAtomValue } from "@effect/atom-react";
import {
  downloadPath,
  formatSize,
} from "@lazurio/platform/launchpad/files-view";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import type { Ref } from "react";
import { Page } from "~/components/Page";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Skeleton } from "~/components/ui/skeleton";
import { Icon } from "~/icons/Icon";
import { FileGlyph } from "./FileGlyphs";
import { FilesPath } from "./FilesPath";
import { folderAtom, previewAtom } from "./filesAtoms";
import { fileType, localeOf, placeOf, shortTime } from "./filesView";

/** One file: what it shows of itself, and its download. */
export function FileView({
  path,
  nameRef,
}: Readonly<{ path: readonly string[]; nameRef: Ref<HTMLHeadingElement> }>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const name = path.at(-1) ?? "";
  const beside = useAtomValue(folderAtom(placeOf(path.slice(0, -1))));
  const entry =
    AsyncResult.isSuccess(beside) && beside.value.state.kind === "loaded"
      ? beside.value.state.listing.entries.find((each) => each.name === name)
      : undefined;
  return (
    <Page title={name} titleRef={nameRef} above={<FilesPath path={path} />}>
      <p className="mt-1 min-h-4.5 text-muted-foreground text-xs leading-4.5">
        {entry === undefined
          ? null
          : `${formatSize(entry.size ?? 0, locale)} · ${shortTime(entry.modifiedAt, locale, new Date())}`}
      </p>
      <Preview at={placeOf(path)} name={name} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          render={
            <a href={downloadPath(path)}>
              <Icon name="download" />
              {gt`Download`}
            </a>
          }
        />
      </div>
    </Page>
  );
}

function Preview({ at, name }: Readonly<{ at: string; name: string }>) {
  const gt = useGT();
  const result = useAtomValue(previewAtom(at));
  if (!AsyncResult.isSuccess(result))
    return <Skeleton className="mt-4 h-40 animate-late rounded-xl" />;
  const preview = result.value;
  if (preview.kind === "text" && preview.text !== "")
    return (
      <figure className="mt-4 overflow-hidden rounded-xl border bg-card">
        <ScrollArea className="max-h-[60vh]">
          <pre className="w-max min-w-full p-5 font-mono text-xs leading-5">
            {preview.text}
          </pre>
        </ScrollArea>
        {preview.whole ? null : (
          <figcaption className="border-t px-5 py-2.5 text-muted-foreground text-xs">
            {gt`Only the beginning is shown. Download the file to see all of it.`}
          </figcaption>
        )}
      </figure>
    );
  if (preview.kind === "image")
    return (
      <figure className="mt-4 grid place-items-center overflow-hidden rounded-xl border bg-card p-3">
        <img
          src={preview.url}
          alt={name}
          className="max-h-[60vh] max-w-full rounded-md object-contain"
        />
      </figure>
    );
  return (
    <div className="mt-4 grid place-items-center gap-3 rounded-xl border bg-card px-5 py-10 text-center text-muted-foreground text-sm">
      <FileGlyph type={fileType(name)} />
      {preview.kind === "text"
        ? gt`The file is empty.`
        : gt`This file has no preview here.`}
    </div>
  );
}
