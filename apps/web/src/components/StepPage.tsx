import { useAtomValue } from "@effect/atom-react";
import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { shellMessages } from "@lazurio/platform/shell/messages";
import { environmentIdentity } from "@lazurio/platform/shell/view";
import { useGT, useLocale } from "gt-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { leftAtom } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";

const shell = parseBoot(
  document.getElementById(bootElementId)?.textContent,
)?.shell;
const environment = shell ? currentEnvironment(shell) : null;

/** One step in a tab of its own (F36's addendum of 2026-12-29): which
 * Environment it is, what is done here, and nothing else. `title` says how it
 * stands, so it takes the focus whenever it changes. */
export function StepPage({
  title,
  mark,
  children,
  wide = false,
}: Readonly<{
  title: string;
  /** The picture of what the step is about. */
  mark?: ReactNode;
  children: ReactNode;
  /** The step shows a page of the Environment browser. */
  wide?: boolean;
}>) {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const left = useAtomValue(leftAtom);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = left ? gt`Your sign-in to Lazurio ended` : title;
  useEffect(() => {
    document.title = `${shown} · Lazurio`;
    heading.current?.focus({ preventScroll: true });
  }, [shown]);
  const name =
    shell && environment
      ? environmentIdentity(shell, environment.id, shellMessages(locale))?.name
      : undefined;
  return (
    <ScrollArea className="h-full">
      <main
        className={cn(
          "mx-auto flex min-h-full w-full flex-col px-4 py-6 sm:px-6",
          wide ? "max-w-257" : "max-w-120 sm:pt-[14vh]",
        )}
      >
        <p className="grid gap-0.5 text-xs leading-4.5">
          <span className="font-medium">{name ?? gt`This Environment`}</span>
          <span className="wrap-anywhere text-muted-foreground">
            {environment?.id ?? location.hostname}
          </span>
        </p>
        <div className="mt-6 flex items-center gap-3">
          {mark}
          <h1
            ref={heading}
            tabIndex={-1}
            className="wrap-anywhere min-w-0 text-balance font-[585] font-heading text-2xl leading-8 tracking-[-0.035em] outline-none"
          >
            {shown}
          </h1>
        </div>
        <div className="mt-3 flex flex-1 flex-col items-start gap-4 text-pretty text-sm leading-5.5">
          {left ? (
            <>
              <p>{gt`Sign in again and the step starts from the beginning.`}</p>
              <Button onClick={() => location.reload()}>
                {gt`Sign in again`}
              </Button>
            </>
          ) : (
            children
          )}
        </div>
      </main>
    </ScrollArea>
  );
}

/** What the step waits for. */
export function StepWaits({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Spinner className="size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** How long a person sees that the step is done before its tab closes. */
const closeMs = 2_000;

/** The step is done: the tab closes by itself where the browser lets it, and
 * says that it can be closed where it does not. */
export function StepDone({ children }: Readonly<{ children?: ReactNode }>) {
  const gt = useGT();
  useEffect(() => {
    const timer = setTimeout(() => window.close(), closeMs);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="flex items-start gap-2">
      <Icon
        name="check"
        className="mt-0.5 size-4.5 shrink-0 text-success-foreground"
      />
      <span>
        {children} {gt`You can close this tab and go back to Chat.`}
      </span>
    </p>
  );
}
