import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";
import { StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";

/** What removes or allows something: what it does, said before it is done. */
export function Confirm({
  children,
  action,
  variant = "destructive",
  unanswered,
  run,
}: Readonly<{
  children: ReactNode;
  action: string;
  variant?: "destructive" | "default";
  /** What to say where no answer came; of the connections when left out. */
  unanswered?: string;
  /** Does it; answers why it did not, and never where it did. */
  run: () => Promise<string | null>;
}>) {
  const gt = useGT();
  const [failure, setFailure] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <>
      <div className="grid gap-2">{children}</div>
      {running ? (
        <StepWaits>{gt`Working on it…`}</StepWaits>
      ) : (
        <>
          <p role="alert" className="text-destructive-foreground empty:hidden">
            {failure}
          </p>
          <Button
            variant={variant}
            onClick={async () => {
              setRunning(true);
              const why = await run().catch(
                () =>
                  unanswered ??
                  gt`Lazurio did not answer, so what came of it is not known. Check the connections in Chat before you try again.`,
              );
              setFailure(why);
              setRunning(false);
            }}
          >
            {action}
          </Button>
        </>
      )}
      <p className="text-muted-foreground">
        {gt`To leave it as it is, close this tab.`}
      </p>
    </>
  );
}
