import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { keepsAtom } from "~/host/tab";

/** Beside a text that is being written: says when it would be lost. */
export function Unkept() {
  const gt = useGT();
  return useAtomValue(keepsAtom) ? null : (
    <p role="alert" className="text-warning-foreground text-xs">
      {gt`The browser does not keep what you write here. When you leave, it is lost.`}
    </p>
  );
}
