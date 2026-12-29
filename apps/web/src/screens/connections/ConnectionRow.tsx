import { settingsPath } from "@lazurio/platform/launchpad/routes";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { OwnTab } from "~/components/OwnTab";
import { Stale } from "~/components/Stale";
import { PlaceLink } from "~/host/PlaceLink";
import { cn } from "~/lib/utils";
import {
  type AccountShown,
  type Entry,
  placeOf,
  saysItself,
} from "./connectionsView";
import { chatPlace } from "./places";
import { ServiceMark } from "./ServiceMark";
import { stepHref } from "./step/stepView";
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

/** What can be done with one account. Every step leads to the page that takes
 * it, in a tab of its own. */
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
        <OwnTab
          size="sm"
          href={account.href ?? entry.page}
          aria-description={about}
        >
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
 * manage what is not an account. */
export function EntryActions({ entry }: Readonly<{ entry: Entry }>) {
  const gt = useGT();
  const step = (
    label: string,
    variant: "outline" | "ghost-muted",
    href = entry.page,
  ) => (
    <OwnTab
      size="sm"
      variant={variant}
      href={href}
      aria-description={entry.name}
    >
      {label}
    </OwnTab>
  );
  const tools = (label: string) => (
    <OwnTab
      size="sm"
      variant="ghost-muted"
      href={settingsPath("tools")}
      aria-description={entry.name}
    >
      {label}
    </OwnTab>
  );
  switch (entry.kind) {
    case "app":
      if (entry.path.path === "tool") return tools(gt`Manage`);
      if (entry.more)
        return step(
          gt`+ Account`,
          "ghost-muted",
          stepHref({ kind: "add", app: entry.id }),
        );
      // Whether it is connected is not known: nothing offers to connect it.
      if (entry.standing !== "none" || entry.accounts.length > 0) return null;
      return entry.step === "connect"
        ? step(
            gt`Connect`,
            "outline",
            entry.path.path === null
              ? entry.page
              : stepHref({ kind: "connect", app: entry.id }),
          )
        : entry.step === "tools"
          ? tools(gt`Open the tools`)
          : entry.step === "ask"
            ? step(gt`What it needs`, "ghost-muted")
            : null;
    case "application":
      if (entry.state === "off") return step(gt`Connect`, "outline");
      // The sign-in ends where it began; its page can only cancel it.
      if (entry.state === "pending") return step(gt`Manage`, "ghost-muted");
      return null;
    case "server":
      return (
        <>
          {entry.reconnect ? (
            <OwnTab
              size="sm"
              href="/integrations/custom"
              aria-description={entry.name}
            >
              {gt`Connect again`}
            </OwnTab>
          ) : null}
          {step(gt`Edit`, "ghost-muted")}
        </>
      );
    case "composio":
      if (entry.state === "signed-out")
        return step(gt`Connect`, "outline", stepHref({ kind: "composio" }));
      if (entry.state === "not-allowed" || entry.state === "unreadable")
        return null;
      if (entry.state === "ready" && entry.update)
        return (
          <OwnTab
            size="sm"
            href="/integrations"
            aria-description={entry.name}
          >{gt`Update`}</OwnTab>
        );
      return step(
        gt`Manage`,
        entry.state === "ready" ? "ghost-muted" : "outline",
      );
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
