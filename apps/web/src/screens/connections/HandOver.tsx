import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { compose, composeAtom } from "~/host/host";

/** What somebody else does for the person, an agent or an Admin of the
 * Organization: why, and the message that asks for it. */
export function HandOver({
  label,
  about,
  title,
  children,
  text,
}: Readonly<{
  label: string;
  /** What it is about, for a screen reader. */
  about: string;
  title: string;
  children: ReactNode;
  /** The message; read once it is asked for, null where that failed. */
  text: () => Promise<string | null>;
}>) {
  const gt = useGT();
  const composes = useAtomValue(composeAtom);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null | undefined>();
  const read = () => {
    setMessage(undefined);
    void text().then(setMessage, () => setMessage(null));
  };
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        aria-description={about}
        onClick={() => {
          setOpen(true);
          read();
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <DialogPanel className="text-pretty text-sm">
            {children}
            {message === null ? (
              <p role="status">
                {gt`The message could not be prepared. Try again.`}
              </p>
            ) : composes ? (
              <p className="text-muted-foreground">
                {gt`A message opens in a new conversation, not sent yet. You can still change it there.`}
              </p>
            ) : (
              <>
                <p>{gt`Copy this message to a new conversation in Chat:`}</p>
                <p className="wrap-anywhere max-h-50 select-all overflow-auto whitespace-pre-wrap rounded-lg border bg-card px-3 py-2 text-xs leading-4.5">
                  {message ?? gt`Preparing the message…`}
                </p>
              </>
            )}
          </DialogPanel>
          <DialogFooter variant="bare">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {gt`Close`}
            </Button>
            {message === null ? (
              <Button onClick={read}>{gt`Try again`}</Button>
            ) : composes ? (
              <Button
                disabled={message === undefined}
                onClick={() => {
                  if (message) compose(`${message}\n\n`);
                }}
              >
                {gt`Open in Chat`}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
