import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import type { Reading } from "./readings";

/** The rows of one reading, or the one row that says it is still being read
 * or could not be. Where reading it again failed, that row stands above what
 * was read before. */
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
  if (reading.state === "loading")
    return (
      <div className="px-4 py-3.5 phone:px-4.5 phone:py-3" aria-busy="true">
        <Skeleton className="h-9 animate-late" />
      </div>
    );
  return (
    <>
      {reading.state === "failed" || reading.stale ? (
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
