import { useGT } from "gt-react";
import { useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import { Stale } from "~/components/Stale";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import type { ComposioEntry } from "./connectionsView";
import { ServiceMark } from "./ServiceMark";
import { stepHref } from "./step/stepView";
import { useEntryWords } from "./words";

/** Composio opens the way to other apps, so it stands before them, with the
 * answer to what everybody asks first: what it is and that nobody has to. */
export function ComposioCard({
  entry,
  apps,
}: Readonly<{
  entry: ComposioEntry;
  /** How many apps of the list go through it. */
  apps: number;
}>) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const said = useEntryWords()(entry);
  const connect =
    entry.state === "signed-out"
      ? (size: "sm" | "default") => (
          <Stale stale={entry.checking} className="grid">
            <OwnTab
              size={size}
              href={stepHref({ kind: "composio" })}
              aria-description={entry.name}
            >
              {gt`Connect`}
            </OwnTab>
          </Stale>
        )
      : null;
  const points: readonly (readonly [IconName, string])[] = [
    [
      "link",
      gt`You sign in to it once and then connect further apps from here.`,
    ],
    [
      "lock",
      gt`Another company runs it. It holds the sign-ins of the apps you connect through it.`,
    ],
    [
      "check",
      gt`You do not have to have it. The other apps connect without it.`,
    ],
  ];
  return (
    <section
      aria-label={entry.name}
      className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl border bg-card px-3.5 py-3"
    >
      <ServiceMark entry={entry} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h3 className="font-medium text-[0.8125rem] leading-4.5">
          {entry.name}
        </h3>
        <p className="text-pretty text-muted-foreground text-xs leading-4.5">
          {said?.text}
        </p>
      </div>
      <div className="flex gap-1.5 max-sm:w-full max-sm:*:flex-1">
        <Button
          size="sm"
          variant="ghost-muted"
          aria-description={entry.name}
          onClick={() => setOpen(true)}
        >
          {gt`What is it?`}
        </Button>
        {connect?.("sm")}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{gt`What is Composio?`}</DialogTitle>
          </DialogHeader>
          <DialogPanel className="text-pretty text-sm">
            <p>
              {apps > 0
                ? gt`A service that joins Lazurio with apps it cannot connect by itself. Apps of this list that go through it: ${{ count: apps }}.`
                : gt`A service that joins Lazurio with apps it cannot connect by itself, such as Outlook, Slack or Trello.`}
            </p>
            <ul className="grid gap-2.5">
              {points.map(([icon, text]) => (
                <li key={icon} className="flex gap-2.5">
                  <Icon
                    name={icon}
                    className="mt-0.5 size-4 shrink-0 text-icon-muted"
                  />
                  {text}
                </li>
              ))}
            </ul>
            {entry.state === "not-allowed" ? (
              <p>{gt`It is off here. In an Organization its Admin allows it.`}</p>
            ) : null}
          </DialogPanel>
          <DialogFooter variant="bare">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {gt`Close`}
            </Button>
            {connect?.("default")}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </section>
  );
}
