import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import type { Reading } from "./readings";

/** The rows of one reading, or the one row that says it is still being read
 * or could not be. */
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
  switch (reading.state) {
    case "loading":
      return (
        <div className="px-3 py-3 sm:px-4" aria-busy="true">
          <Skeleton className="h-9 animate-late" />
        </div>
      );
    case "failed":
      return (
        <SettingsRow
          role="alert"
          title={title}
          description={gt`This could not be read.`}
          control={
            <Button size="sm" variant="outline" onClick={reading.retry}>
              {gt`Try again`}
            </Button>
          }
        />
      );
    case "read":
      return children(reading.value);
  }
}
