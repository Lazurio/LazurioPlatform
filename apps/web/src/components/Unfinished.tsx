import { useGT } from "gt-react";
import { Badge } from "~/components/ui/badge";

/** Marks what a screen does not do yet, beside its disabled control: a part
 * that is missing is seen, never pretended. */
export function Unfinished() {
  const gt = useGT();
  return (
    <Badge variant="outline" className="text-muted-foreground">
      {gt`Not finished yet`}
    </Badge>
  );
}
