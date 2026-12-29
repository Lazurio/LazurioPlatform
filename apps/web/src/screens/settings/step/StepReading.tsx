import { useGT } from "gt-react";
import { StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import type { Reading } from "../readings";

/** The page of a step while what it is about is read, or could not be. */
export function StepReading({
  title,
  reading,
}: Readonly<{
  title: string;
  reading: Exclude<Reading<unknown>, { state: "read" }>;
}>) {
  const gt = useGT();
  return (
    <StepPage title={title}>
      {reading.state === "loading" ? (
        <StepWaits>{gt`Reading what is set…`}</StepWaits>
      ) : (
        <>
          <p role="status">
            {gt`What is set could not be read, so nothing can be changed here now.`}
          </p>
          <Button onClick={reading.retry}>{gt`Try again`}</Button>
        </>
      )}
    </StepPage>
  );
}
