import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { restartingAtom } from "./lazurioAtoms";
import type { Reading } from "./readings";

/** How soon what could not be read is tried again while Lazurio restarts. */
const againMs = 3_000;
/** How long a failure may be that restart, which takes seconds and has half a
 * minute to succeed. */
const restartMs = 2 * 60_000;

/** The rows of one reading, or the one row that says it is still being read
 * or could not be. Where reading it again failed, that row stands above what
 * was read before. While Lazurio restarts for its update it reads again by
 * itself instead, and what it asked last may answer after that. Each row
 * counts from its own first failure: what else the Launchpad answers
 * meanwhile, the progress of the update too, says nothing of this one. */
export function ReadingRow<A>({
  title,
  reading,
  children,
}: Readonly<{
  /** What was to be read, for the row of a failure. */
  title: string;
  reading: Reading<A>;
  children: (value: A) => ReactNode;
}>) {
  const gt = useGT();
  const restarting = useAtomValue(restartingAtom);
  const failed =
    reading.state === "failed" || (reading.state === "read" && reading.stale);
  const asking = reading.state === "read" && reading.asking;
  // Only an answer ends a failure, not that it is being asked for again.
  const [failure, setFailure] = useState<"new" | "old" | null>(null);
  const known =
    reading.state === "loading" ? failure : failed ? (failure ?? "new") : null;
  if (known !== failure) setFailure(known);
  const fails = known !== null;
  useEffect(() => {
    if (!fails) return;
    const timer = setTimeout(() => setFailure("old"), restartMs);
    return () => clearTimeout(timer);
  }, [fails]);
  const [waited, setWaited] = useState(false);
  const waits = failed && known === "new" && (restarting || (waited && asking));
  if (waits !== waited) setWaited(waits);
  // A slow answer is waited for, not asked for anew.
  const again = useEffectEvent(() => {
    if (reading.state !== "loading" && !asking) reading.retry();
  });
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(again, againMs);
    return () => clearInterval(timer);
  }, [waits]);
  if (reading.state === "loading" || (reading.state === "failed" && waits))
    return (
      <div className="px-4 py-3.5 phone:px-4.5 phone:py-3" aria-busy="true">
        <Skeleton className="h-9 animate-late" />
      </div>
    );
  return (
    <>
      {failed && !waits ? (
        <SettingsRow
          role="alert"
          title={title}
          description={
            reading.state === "failed"
              ? gt`This could not be read.`
              : gt`The current state could not be read. This is what was read last.`
          }
          control={
            <Button size="sm" variant="outline" onClick={reading.retry}>
              {gt`Try again`}
            </Button>
          }
        />
      ) : null}
      {reading.state === "read" ? children(reading.value) : null}
    </>
  );
}
