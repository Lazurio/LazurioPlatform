import { filesHref } from "@lazurio/platform/launchpad/files-view";
import { useGT } from "gt-react";
import type { ReactNode, Ref } from "react";
import { Button } from "~/components/ui/button";
import { navigate } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { placeOf } from "./filesView";

/** A link to a folder or a file: Chat goes there, and a new tab opens the
 * same path on the Launchpad's own page. */
export function PlaceLink({
  path,
  className,
  children,
  label,
}: Readonly<{
  path: readonly string[];
  className?: string;
  children: ReactNode;
  label?: string;
}>) {
  return (
    <a
      href={filesHref(path)}
      aria-label={label}
      className={className}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        navigate(placeOf(path));
      }}
    >
      {children}
    </a>
  );
}

/** The way back up from a folder, whose name ends it, or from a file, whose
 * name stands below. */
export function FilesPath({
  path,
  currentRef,
  className,
}: Readonly<{
  path: readonly string[];
  /** Given where the path itself names the place. */
  currentRef?: Ref<HTMLElement>;
  className?: string;
}>) {
  const gt = useGT();
  const up = [gt`Files`, ...path.slice(0, -1)];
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
          <PlaceLink
            path={path.slice(0, -1)}
            label={gt`Back to ${{ folder: up[up.length - 1] ?? "" }}`}
          >
            <Icon name="back" />
          </PlaceLink>
        }
      />
      <ol className="flex min-w-0 flex-wrap items-center text-[0.8125rem] leading-5 *:not-first:before:px-1.5 *:not-first:before:text-icon-muted *:not-first:before:content-['/']">
        {up.map((name, index) => (
          <li key={placeOf(path.slice(0, index))} className="flex min-w-0">
            <PlaceLink
              path={path.slice(0, index)}
              className={cn(
                link,
                "text-muted-foreground hover:text-foreground",
              )}
            >
              {name}
            </PlaceLink>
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
