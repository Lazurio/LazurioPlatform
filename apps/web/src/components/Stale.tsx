import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/** What still stands while the place Chat already names is read: it dims
 * after a moment and is out of reach, so that nothing in it acts on a place
 * it does not show. */
export function Stale({
  stale,
  className,
  children,
}: Readonly<{ stale: boolean; className?: string; children: ReactNode }>) {
  return (
    <div
      aria-busy={stale}
      inert={stale}
      className={cn(
        "transition-opacity aria-busy:opacity-60 aria-busy:delay-300",
        className,
      )}
    >
      {children}
    </div>
  );
}
