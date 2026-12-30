import { useGT } from "gt-react";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";

/** Beside a text that is being written while the saved one changed elsewhere:
 * shows the saved one, and the person says which of the two holds. */
export function TextConflict({
  saved,
  takeSaved,
  keepMine,
}: Readonly<{
  /** Empty where it was removed. */
  saved: string;
  takeSaved: () => void;
  keepMine: () => void;
}>) {
  const gt = useGT();
  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/8 p-3 text-xs"
    >
      <p>{gt`The saved text changed elsewhere meanwhile, for example an agent added to it. Choose which one holds before you save.`}</p>
      {saved === "" ? (
        <p className="text-muted-foreground">{gt`The saved text was removed.`}</p>
      ) : (
        <Textarea
          readOnly
          size="sm"
          rows={3}
          aria-label={gt`The saved text`}
          value={saved}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={takeSaved}>
          {gt`Use the saved text`}
        </Button>
        <Button size="sm" variant="outline" onClick={keepMine}>
          {gt`Keep my text`}
        </Button>
      </div>
    </div>
  );
}
