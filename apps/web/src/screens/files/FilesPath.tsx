import { filesPlaces } from "@lazurio/platform/files/rules";
import { useGT } from "gt-react";
import type { ComponentProps, Ref } from "react";
import { Button } from "~/components/ui/button";
import { chatAddress } from "~/host/host";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { above, placeOf, type Spot } from "./filesView";

/** A link to a folder or a file. A tab of its own shows it in Chat. */
export const PathLink = ({
  at,
  ...props
}: Omit<ComponentProps<typeof PlaceLink>, "page">) => {
  const place = at === "" ? "" : `?at=${encodeURIComponent(at)}`;
  return (
    <PlaceLink
      {...props}
      at={at}
      page={chatAddress(`/lazurio/files${place}`) ?? ""}
    />
  );
};

/** The way back up from a folder, whose name ends it, or from a file, whose
 * name stands below. */
export function FilesPath({
  spot,
  currentRef,
  className,
}: Readonly<{
  spot: Spot;
  /** Given where the path itself names the place. */
  currentRef?: Ref<HTMLElement>;
  className?: string;
}>) {
  const gt = useGT();
  const { root, path } = spot;
  const up = [
    root === "downloads" ? gt`Downloads` : gt`Files`,
    ...path.slice(0, -1),
  ];
  const link =
    "wrap-anywhere rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <nav
      aria-label={gt`Folder path`}
      className={cn("-ms-2 flex min-w-0 items-center gap-1", className)}
    >
      <Button
        variant="ghost-muted"
        size="icon-sm"
        render={
          <PathLink
            at={placeOf(above(spot))}
            aria-label={gt`Back to ${{ folder: up[up.length - 1] ?? "" }}`}
          >
            <Icon name="back" />
          </PathLink>
        }
      />
      <ol className="flex min-w-0 flex-wrap items-center text-[0.8125rem] leading-5 *:not-first:before:px-1.5 *:not-first:before:text-icon-muted *:not-first:before:content-['/']">
        {up.map((name, index) => (
          <li key={placeOf(above(spot, index))} className="flex min-w-0">
            <PathLink
              at={placeOf(above(spot, index))}
              className={cn(
                link,
                "text-muted-foreground hover:text-foreground",
              )}
            >
              {name}
            </PathLink>
          </li>
        ))}
        {currentRef === undefined ? null : (
          <li className="flex min-w-0">
            <span
              ref={currentRef}
              tabIndex={-1}
              aria-current="page"
              className={cn(link, "font-semibold")}
            >
              {path.at(-1)}
            </span>
          </li>
        )}
      </ol>
    </nav>
  );
}

/** The two folders of the Environment's account that Files show: what is
 * worked with, and what a browser saved. */
export function Roots({ root }: Readonly<{ root: Spot["root"] }>) {
  const gt = useGT();
  const names = { documents: gt`Documents`, downloads: gt`Downloads` };
  return (
    <nav
      aria-label={gt`Where to look`}
      className="mt-5 flex w-fit gap-0.5 rounded-lg bg-input/40 p-0.5"
    >
      {filesPlaces.map((each) => (
        <PathLink
          key={each}
          at={placeOf({ root: each, path: [] })}
          aria-current={each === root ? "page" : undefined}
          className={cn(
            "inline-flex h-7.5 items-center rounded-md px-3 font-medium text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-9",
            each === root &&
              "bg-background text-foreground shadow-xs/5 dark:bg-input",
          )}
        >
          {names[each]}
        </PathLink>
      ))}
    </nav>
  );
}
