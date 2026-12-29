import { useAtom } from "@effect/atom-react";
import {
  downloadPath,
  type FilesEntry,
  formatSize,
  zipPath,
} from "@lazurio/platform/launchpad/files-view";
import { part, plural, useGT, useLocale } from "gt-react";
import {
  memo,
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { SectionLabel } from "~/components/Page";
import { SearchField } from "~/components/SearchField";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { DownloadLink } from "./DownloadLink";
import { FileGlyph, FileType, FolderGlyph } from "./FileGlyphs";
import { PathLink } from "./FilesPath";
import { orderAtom, viewAtom } from "./filesAtoms";
import {
  above,
  type FilesOrder,
  type FilesView,
  filesShown,
  fileType,
  inside,
  localeOf,
  placeOf,
  type Spot,
  shortTimes,
  spotOf,
} from "./filesView";
import { upload } from "./uploadAtoms";

/** The rows of folders and of files a folder shows at once when it opens: more
 * than a screen holds. */
const firstRows = 100;

/* What stands over the files is small, so that the files stay the main thing. A
   finger gets more room. The width does not tell: beside Chat the frame is
   narrow on a computer too. */
const small = "h-8 text-xs pointer-coarse:h-9 sm:text-xs";
const viewSize = "h-7 w-8 px-0 pointer-coarse:h-8 pointer-coarse:w-9";

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** What a folder holds. The search and the type start again in each folder;
 * the order and the view stay. */
export function FolderView({
  folder,
  entries,
}: Readonly<{
  folder: Spot;
  entries: readonly FilesEntry[];
}>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [order, setOrder] = useAtom(orderAtom);
  const [view, setView] = useAtom(viewAtom);
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  // The field answers each key at once; a long list follows it.
  const found = useDeferredValue(search);
  const shown = useMemo(
    () => filesShown(entries, { search: found, type, order }, locale),
    [entries, found, type, order, locale],
  );
  // A folder just opened draws its first rows, and then all of them.
  const rows = useDeferredValue(Number.POSITIVE_INFINITY, firstRows);
  const orders: Readonly<Record<FilesOrder, string>> = {
    recent: gt`Last modified`,
    name: gt`Name`,
  };
  const list = view === "list";
  const items = useMemo(() => {
    /** What a folder holds: its files, else its folders. */
    const holds = (contents: FilesEntry["contents"]): string => {
      if (!contents) return "";
      const { files, folders } = contents;
      if (files > 0)
        return gt`${plural(
          { files },
          {
            one: part`${{ files }} file`,
            other: part`${{ files }} files`,
          },
        )}`;
      if (folders > 0)
        return gt`${plural(
          { folders },
          {
            one: part`${{ folders }} folder`,
            other: part`${{ folders }} folders`,
          },
        )}`;
      return gt`Empty`;
    };
    const changed = shortTimes(locale, new Date());
    return {
      folders: shown.folders
        .slice(0, rows)
        .map((entry) => (
          <FolderItem
            key={entry.name}
            at={placeOf(inside(folder, entry.name))}
            name={entry.name}
            about={[holds(entry.contents), changed(entry.modifiedAt)]
              .filter(Boolean)
              .join(" · ")}
            list={list}
          />
        )),
      files: shown.files
        .slice(0, rows)
        .map((entry) => (
          <FileItem
            key={entry.name}
            at={placeOf(inside(folder, entry.name))}
            name={entry.name}
            about={`${formatSize(entry.size ?? 0, locale)} · ${changed(entry.modifiedAt)}`}
            list={list}
          />
        )),
    };
  }, [shown, rows, folder, list, locale, gt]);

  return (
    <div className="@container flex flex-col gap-4.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <SearchField
          label={gt`Search this folder`}
          value={search}
          onChange={setSearch}
          className="h-8 flex-1 rounded-lg max-sm:basis-full"
        />
        <Select
          items={orders}
          value={order}
          onValueChange={(value) => setOrder(value as FilesOrder)}
        >
          <SelectTrigger
            aria-label={gt`Sort by`}
            className="min-h-8 w-auto text-xs pointer-coarse:min-h-9 pointer-coarse:text-base sm:text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {Object.entries(orders).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <ToggleGroup
          aria-label={gt`View`}
          value={[view]}
          onValueChange={([value]) => {
            if (value !== undefined) setView(value as FilesView);
          }}
          className="ms-auto"
        >
          <Toggle value="grid" aria-label={gt`Grid`} className={viewSize}>
            <Icon name="apps" />
          </Toggle>
          <Toggle value="list" aria-label={gt`List`} className={viewSize}>
            <Icon name="menu" />
          </Toggle>
        </ToggleGroup>
      </div>

      {shown.folders.length === 0 ? null : (
        <section aria-labelledby={`${ids}folders`}>
          <SectionLabel id={`${ids}folders`} count={shown.folders.length}>
            {gt`Folders`}
          </SectionLabel>
          <ul
            className={cn(
              "mt-2.5 mb-1.5",
              list ? listOf : `${gridOf} @max-[20rem]:grid-cols-1`,
            )}
          >
            {items.folders}
          </ul>
        </section>
      )}

      <section aria-labelledby={`${ids}files`}>
        <SectionLabel id={`${ids}files`} count={shown.files.length}>
          {gt`Files`}
        </SectionLabel>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5">
          {shown.types.length === 0 ? null : (
            <ToggleGroup
              variant="default"
              aria-label={gt`File type`}
              value={[shown.type || "all"]}
              onValueChange={([value]) =>
                setType(value === undefined || value === "all" ? "" : value)
              }
              className="flex-wrap gap-1.5"
            >
              {["all", ...shown.types].map((each) => (
                <Toggle
                  key={each}
                  value={each}
                  className={cn(
                    "border-border bg-popover px-2.5 data-pressed:border-muted-foreground data-pressed:bg-foreground/4",
                    small,
                  )}
                >
                  {each === "all" ? gt`All` : each}
                </Toggle>
              ))}
            </ToggleGroup>
          )}
          <div className="ms-auto flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              className={small}
              render={
                <DownloadLink
                  at={placeOf(folder)}
                  href={zipPath(folder.path, folder.root)}
                >
                  <Icon name="download" />
                  {gt`Download as ZIP`}
                </DownloadLink>
              }
            />
            <Button
              className={cn(
                "border-foreground bg-foreground text-background shadow-none [:hover,[data-pressed]]:bg-foreground/90",
                small,
              )}
              onClick={() => input.current?.click()}
            >
              <Icon name="up" />
              {gt`Upload files`}
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              onChange={({ currentTarget }) => {
                upload([...(currentTarget.files ?? [])], folder);
                currentTarget.value = "";
              }}
            />
          </div>
        </div>
        {shown.files.length === 0 ? (
          <p role="status" className="mt-4 text-muted-foreground text-sm">
            {found.trim() !== ""
              ? gt`No file matches the search.`
              : folder.path.length > 0 && entries.length === 0
                ? gt`This folder is empty.`
                : gt`No files yet.`}
          </p>
        ) : (
          <ul className={cn("mt-3", list ? listOf : `${gridOf} gap-y-5`)}>
            {items.files}
          </ul>
        )}
      </section>
    </div>
  );
}

const gridOf =
  "grid grid-cols-[repeat(auto-fill,minmax(min(100%,11.125rem),1fr))] gap-2.5 @max-[31.25rem]:grid-cols-2";
const listOf = "divide-y overflow-hidden rounded-[0.625rem] border bg-card";

function EntryName({
  name,
  about,
  className,
}: Readonly<{ name: string; about: string; className?: string }>) {
  return (
    <span className={cn("grid min-w-0 gap-0.5", className)}>
      <span
        title={name}
        className="wrap-anywhere line-clamp-2 font-medium text-[0.8125rem] leading-4.5"
      >
        {name}
      </span>
      <span className="text-muted-foreground text-xs leading-4">{about}</span>
    </span>
  );
}

type ItemProps = Readonly<{
  at: string;
  name: string;
  about: string;
  list: boolean;
}>;

// A row is given only text, so one that says the same is not drawn again when
// the folder is read anew or another key is pressed in the search.

const FolderItem = memo(function FolderItem({
  at,
  name,
  about,
  list,
}: ItemProps) {
  return (
    <li className="min-w-0">
      <PathLink
        at={at}
        className={cn(
          "flex min-h-14 min-w-0 items-center gap-2.5 px-3 py-2 hover:bg-accent/50",
          focusRing,
          !list && "h-full rounded-lg border bg-card",
        )}
      >
        <FolderGlyph />
        <EntryName name={name} about={about} />
      </PathLink>
    </li>
  );
});

const FileItem = memo(function FileItem({ at, name, about, list }: ItemProps) {
  const gt = useGT();
  const spot = spotOf(at);
  const type = fileType(name);
  if (spot === null) return null;
  return (
    <li className="group relative min-w-0">
      <PathLink
        at={at}
        className={cn(
          "min-w-0",
          focusRing,
          list
            ? "flex min-h-13 items-center gap-2.5 py-2 ps-3 pe-12 hover:bg-accent/50"
            : "grid gap-2 rounded-xl text-center",
        )}
      >
        {list ? (
          <FileType type={type} className="w-9 shrink-0 empty:invisible" />
        ) : (
          <span className="grid h-38 place-items-center rounded-xl bg-foreground/4 ring-1 ring-border ring-inset group-hover:ring-foreground/24 dark:bg-foreground/9 @max-[31.25rem]:h-30">
            <FileGlyph type={type} />
          </span>
        )}
        <EntryName name={name} about={about} />
      </PathLink>
      <Button
        variant="ghost-muted"
        size="icon-sm"
        className={cn(
          "absolute end-1.5",
          list ? "top-1/2 -translate-y-1/2" : "top-1.5",
        )}
        render={
          <DownloadLink
            at={placeOf(above(spot))}
            href={downloadPath(spot.path, spot.root)}
            aria-label={gt`Download ${{ name }}`}
            title={gt`Download`}
          >
            <Icon name="download" />
          </DownloadLink>
        }
      />
    </li>
  );
});
