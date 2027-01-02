import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { OwnTab } from "~/components/OwnTab";
import { Stale } from "~/components/Stale";
import { Button } from "~/components/ui/button";
import { PlaceLink } from "~/host/PlaceLink";
import { cn } from "~/lib/utils";
import {
  type AccountShown,
  byAgent,
  type Entry,
  placeOf,
  saysItself,
  toolOf,
} from "./connectionsView";
import { HandOver } from "./HandOver";
import {
  agentPrompt,
  type Doing,
  doingAtom,
  letAgentsUse,
  updateTool,
} from "./inPlace";
import { chatPlace } from "./places";
import { ServiceMark } from "./ServiceMark";
import { type StepPlace, stepHref } from "./step/stepView";
import { type Said, type Tone, useAccountWords, useEntryWords } from "./words";

const tones: Readonly<Record<Tone, string>> = {
  good: "text-success-foreground",
  warning: "text-warning-foreground",
  bad: "text-destructive-foreground",
  quiet: "text-muted-foreground",
};

/** How something stands, in words; the colour and the dot only repeat it. */
export function State({
  said,
  dot,
  className,
}: Readonly<{ said: Said; dot: boolean; className?: string }>) {
  return (
    <span
      className={cn(
        "flex min-w-0 items-baseline gap-1.5 text-xs leading-4.5",
        tones[said.tone],
        className,
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="size-1.25 shrink-0 -translate-y-px rounded-full bg-current"
        />
      ) : null}
      <span className="wrap-anywhere min-w-0">{said.text}</span>
    </span>
  );
}

/** What can be done with one account. Every step has a page of its own, in a
 * tab of its own. */
export function AccountActions({
  entry,
  account,
}: Readonly<{ entry: Entry; account: AccountShown }>) {
  const gt = useGT();
  const about = `${entry.name} · ${account.label ?? gt`Account without a name`}`;
  const again =
    account.again === "sign-in"
      ? gt`Sign in again`
      : account.again === "retry"
        ? gt`Try again`
        : account.again === "finish"
          ? gt`Finish`
          : null;
  return (
    <>
      {again === null ? null : (
        <OwnTab size="sm" href={account.href} aria-description={about}>
          {again}
        </OwnTab>
      )}
      {account.leave === null ? null : (
        <OwnTab
          size="sm"
          variant="ghost-muted"
          href={account.leave.href}
          aria-description={about}
        >
          {account.leave.kind === "disconnect" ? gt`Disconnect` : gt`Manage`}
        </OwnTab>
      )}
    </>
  );
}

/** The next step of the whole entry: to connect it, to add an account, or to
 * manage what is not an account. `whole` on the page of the entry, which says
 * what the list only leads to. */
export function EntryActions({
  entry,
  whole = false,
}: Readonly<{ entry: Entry; whole?: boolean }>) {
  const gt = useGT();
  const doing = useAtomValue(doingAtom);
  const step = (
    label: string,
    variant: "outline" | "ghost-muted",
    place: StepPlace,
  ) => (
    <OwnTab
      size="sm"
      variant={variant}
      href={stepHref(place)}
      aria-description={entry.name}
    >
      {label}
    </OwnTab>
  );
  const inPlace = (
    label: string,
    running: string,
    what: Doing,
    run: () => void,
  ) => (
    <Button
      size="sm"
      variant="outline"
      disabled={doing !== null}
      aria-description={entry.name}
      onClick={run}
    >
      {doing === what ? running : label}
    </Button>
  );
  const letAgents = inPlace(
    gt`Let agents use Composio`,
    gt`Saving…`,
    "agents composio",
    () => void letAgentsUse("composio", "Composio", true),
  );
  const composio: StepPlace = { kind: "tool", tool: "composio" };
  switch (entry.kind) {
    case "app": {
      const { path, step: next } = entry;
      const tool = toolOf(entry);
      if (tool !== null && entry.standing !== "unknown") {
        const label = path.path === "tool" ? gt`Manage` : gt`Connect`;
        return byAgent(tool) ? (
          <HandOver
            label={label}
            about={entry.name}
            title={gt`An agent connects ${{ name: entry.name }}`}
            text={() => agentPrompt(tool)}
          >
            <p>
              {gt`An agent prepares what is needed, leads you through the sign-in and changes it later. You type no password or key into Chat.`}
            </p>
          </HandOver>
        ) : (
          step(label, path.path === "tool" ? "ghost-muted" : "outline", {
            kind: "tool",
            tool,
          })
        );
      }
      if (entry.more)
        return step(gt`+ Account`, "ghost-muted", {
          kind: "add",
          app: entry.id,
        });
      // Whether it is connected is not known: nothing offers to connect it.
      if (entry.standing !== "none" || entry.accounts.length > 0) return null;
      if (next === "connect")
        return step(gt`Connect`, "outline", { kind: "connect", app: entry.id });
      if (next === "tools") return letAgents;
      if (next !== "ask") return null;
      return whole ? (
        <HandOver
          label={gt`Ask an Admin`}
          about={entry.name}
          title={gt`Ask an Admin of the Organization`}
          text={async () =>
            gt`Prepare a request to the Admin of our Organization, and show it to me before you send it: I ask for ${{ name: entry.name }} to be made available in Integrations of our Environments.`
          }
        >
          <p>
            {gt`Only an Admin of the Organization makes ${{ name: entry.name }} available, once for everybody. An agent prepares the request with you.`}
          </p>
        </HandOver>
      ) : (
        <Button
          size="sm"
          variant="ghost-muted"
          aria-description={entry.name}
          render={
            <PlaceLink
              at={placeOf(entry.id)}
              page={chatPlace(placeOf(entry.id))}
            >
              {gt`What it needs`}
            </PlaceLink>
          }
        />
      );
    }
    case "application": {
      const place = {
        kind: "application",
        id: entry.id,
        account: null,
      } as const;
      if (entry.state === "off") return step(gt`Connect`, "outline", place);
      if (entry.state === "pending")
        return step(gt`Manage`, "ghost-muted", place);
      return null;
    }
    case "server":
      return (
        <>
          {entry.reconnect
            ? step(gt`Connect again`, "outline", {
                kind: "server-again",
                id: entry.id,
              })
            : null}
          {step(gt`Edit`, "ghost-muted", { kind: "server", id: entry.id })}
        </>
      );
    case "composio":
      switch (entry.state) {
        case "signed-out":
          return step(gt`Connect`, "outline", { kind: "composio" });
        case "lapsed":
          return step(gt`Sign in again`, "outline", { kind: "composio" });
        case "not-allowed":
        case "unreadable":
          return null;
        case "organization":
          return step(gt`Finish`, "outline", { kind: "composio" });
        case "off":
          return (
            <>
              {letAgents}
              {step(gt`Manage`, "ghost-muted", composio)}
            </>
          );
        case "ready":
          return (
            <>
              {entry.update
                ? inPlace(
                    gt`Update`,
                    gt`Updating…`,
                    "update composio",
                    () => void updateTool("composio", "Composio"),
                  )
                : null}
              {step(gt`Manage`, "ghost-muted", composio)}
            </>
          );
      }
  }
}

const actions = "flex shrink-0 items-center gap-0.5 *:max-sm:text-[0.8125rem]";

/** One service of the list. On a phone the line under its name takes the
 * width below the actions too; a sign-in to repeat goes below that line, as
 * its two actions would leave no room for the name. */
export function ConnectionRow({ entry }: Readonly<{ entry: Entry }>) {
  const accountWords = useAccountWords();
  const entryWords = useEntryWords();
  const { accounts } = entry;
  const [only] = accounts;
  const single = accounts.length === 1 ? only : undefined;
  const said = saysItself(entry) ? entryWords(entry) : null;
  const below = single !== undefined && single.again !== null;
  const line: ReactNode =
    single === undefined && said === null ? null : (
      <>
        {single === undefined ? null : (
          <State said={accountWords(single)} dot />
        )}
        {said === null ? null : (
          <State said={said} dot={said.tone !== "quiet"} />
        )}
      </>
    );
  return (
    <Stale
      stale={entry.checking}
      className="grid min-h-13 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] content-center items-center gap-x-2.5 px-2 py-2"
    >
      <ServiceMark
        entry={entry}
        className={line === null ? "" : "sm:row-span-2"}
      />
      <EntryName entry={entry} />
      <div
        className={cn(
          actions,
          "col-start-3",
          line !== null && "sm:row-span-2",
          below &&
            "max-sm:col-start-2 max-sm:col-end-4 max-sm:row-start-3 max-sm:mt-1.5",
        )}
      >
        <EntryActions entry={entry} />
        {single === undefined ? null : (
          <AccountActions entry={entry} account={single} />
        )}
      </div>
      {line === null ? null : (
        <div className="col-start-2 min-w-0 max-sm:col-end-4">{line}</div>
      )}
      {accounts.length < 2 ? null : (
        <ul className="col-start-2 col-end-4 min-w-0">
          {accounts.map((account) => (
            <li
              key={account.key}
              className="flex min-w-0 flex-wrap items-center justify-between gap-x-2"
            >
              <State
                said={accountWords(account)}
                dot
                className="flex-[1_1_11rem] py-1.5"
              />
              <div className={actions}>
                <AccountActions entry={entry} account={account} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Stale>
  );
}

/** The name; of an app also the way to its own page. */
function EntryName({ entry }: Readonly<{ entry: Entry }>) {
  const name = "truncate font-medium text-sm leading-4.5 sm:text-[0.8125rem]";
  if (entry.kind !== "app" && entry.kind !== "application")
    return (
      <span title={entry.name} className={name}>
        {entry.name}
      </span>
    );
  return (
    <PlaceLink
      at={placeOf(entry.id)}
      page={chatPlace(placeOf(entry.id))}
      data-entry={entry.id}
      title={entry.name}
      className={cn(
        name,
        "w-fit max-w-full rounded-sm underline-offset-3 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {entry.name}
    </PlaceLink>
  );
}
