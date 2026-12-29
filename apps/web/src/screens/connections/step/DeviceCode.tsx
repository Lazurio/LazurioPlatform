import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import { useCopy } from "./copy";

/** A code the person types somewhere else. */
export function CodeToRead({
  code,
  name,
}: Readonly<{ code: string; name: string }>) {
  return (
    <div className="grid gap-1">
      <p className="text-muted-foreground text-xs leading-4.5">{name}</p>
      <p className="select-all rounded-lg border bg-card px-4 py-2.5 font-medium font-mono text-xl leading-7 tracking-widest">
        {code}
      </p>
    </div>
  );
}

/** The one-time code of a sign-in, with the way to the page that asks for
 * it (`children`). */
export function DeviceCode({
  code,
  children,
}: Readonly<{ code: string; children: ReactNode }>) {
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <CodeToRead code={code} name={copy.toolsLoginCodeLabel} />
      <div className="flex flex-wrap gap-2">
        {children}
        <Button
          variant="outline"
          onClick={() =>
            void navigator.clipboard.writeText(code).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? copy.toolsLoginCodeCopied : copy.toolsLoginCopyCode}
        </Button>
      </div>
    </>
  );
}
