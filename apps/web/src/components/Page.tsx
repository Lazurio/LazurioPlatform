import type { ReactNode, Ref } from "react";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";

/** A screen's page: one column under Chat's own bar, with its name on top.
 * Chat draws the way back to the conversation. */
export function Page({
  title,
  titleRef,
  above,
  aside,
  head,
  children,
}: Readonly<{
  title: string;
  titleRef?: Ref<HTMLHeadingElement> | undefined;
  /** The way up from a page inside the screen; its name is then smaller. */
  above?: ReactNode;
  /** What stands beside the name: the page's search. Under it on a phone. */
  aside?: ReactNode;
  /** What stands around the name: a picture before it, a line over or under
   * it. */
  head?: (name: ReactNode) => ReactNode;
  children: ReactNode;
}>) {
  const name = (
    <h1
      ref={titleRef}
      tabIndex={-1}
      className={cn(
        "wrap-anywhere min-w-0 text-balance font-[585] font-heading tracking-[-0.035em] outline-none",
        above === undefined
          ? "text-[1.625rem] leading-9 panel:text-lg panel:leading-7 sm:text-3xl sm:leading-10"
          : "text-2xl leading-8",
      )}
    >
      {title}
    </h1>
  );
  return (
    <ScrollArea className="h-full">
      <main className="mx-auto flex min-h-full w-full max-w-257 flex-col px-4 pt-6 pb-16 sm:px-6 sm:pt-13">
        {above}
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-6 gap-y-3",
            above !== undefined && "mt-3",
          )}
        >
          {head === undefined ? name : head(name)}
          {aside === undefined ? null : (
            <div className="w-full sm:w-70.5">{aside}</div>
          )}
        </div>
        {children}
      </main>
    </ScrollArea>
  );
}

/** The name of a part of a page, with how many things it holds. */
export function SectionLabel({
  id,
  children,
  count,
}: Readonly<{ id?: string; children: ReactNode; count?: number }>) {
  return (
    <h2
      id={id}
      className="flex items-baseline gap-1.5 font-semibold text-2xs text-secondary-label uppercase tracking-[0.065em]"
    >
      {children}
      {count === undefined ? null : (
        <span className="font-medium tabular-nums">{count}</span>
      )}
    </h2>
  );
}
