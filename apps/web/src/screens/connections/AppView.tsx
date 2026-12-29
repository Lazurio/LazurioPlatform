import { useGT } from "gt-react";
import type { ReactNode, Ref } from "react";
import { Page, SectionLabel } from "~/components/Page";
import { Stale } from "~/components/Stale";
import { Button } from "~/components/ui/button";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import { AccountActions, EntryActions, State } from "./ConnectionRow";
import type { AppEntry, ApplicationEntry } from "./connectionsView";
import { chatPlace } from "./places";
import { ServiceMark } from "./ServiceMark";
import { useAccountWords, useEntryWords, useFieldNames } from "./words";

/** The way back to the whole list. */
export function BackToList() {
  const gt = useGT();
  return (
    <Button
      variant="ghost-muted"
      size="sm"
      className="-ms-2.5 self-start"
      render={
        <PlaceLink at="" page={chatPlace("")}>
          <Icon name="back" />
          {gt`Integrations`}
        </PlaceLink>
      }
    />
  );
}

/** One app: what it is, whether it is connected and with which accounts, how
 * it connects, and its steps. */
export function AppView({
  entry,
  nameRef,
  status,
  trouble,
}: Readonly<{
  entry: AppEntry | ApplicationEntry;
  nameRef: Ref<HTMLHeadingElement>;
  /** What is being done with the connections, while it is. */
  status: string;
  /** What of it could not be read. */
  trouble: ReactNode;
}>) {
  const gt = useGT();
  const accountWords = useAccountWords();
  const said = useEntryWords()(entry);
  const field = useFieldNames().whole[entry.field];
  const { accounts } = entry;
  const about = entry.kind === "app" ? entry.about : null;
  return (
    <Page
      title={entry.name}
      titleRef={nameRef}
      above={
        <div className="flex items-center justify-between gap-3">
          <BackToList />
          <p role="status" className="text-muted-foreground text-xs">
            {status}
          </p>
        </div>
      }
    >
      <div className="mt-4 empty:hidden">{trouble}</div>
      <Stale stale={entry.checking}>
        <div className="mt-4 rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3.5">
            <ServiceMark entry={entry} className="size-10 rounded-[0.625rem]" />
            <div className="grid min-w-0 flex-1 gap-0.5">
              <p className="text-pretty text-sm leading-5">{about ?? field}</p>
              {about === null ? null : (
                <p className="text-muted-foreground text-xs leading-4.5">
                  {field}
                </p>
              )}
            </div>
            <div className="flex gap-0.5 max-sm:w-full max-sm:*:flex-1">
              <EntryActions entry={entry} whole />
            </div>
          </div>
          {said === null || said.text === about ? null : (
            <div className="border-t px-4 py-3">
              <State
                said={said}
                dot={said.tone !== "quiet"}
                className="text-sm leading-5"
              />
            </div>
          )}
        </div>
        {accounts.length === 0 ? null : (
          <section aria-labelledby="accounts" className="mt-6">
            <SectionLabel id="accounts" count={accounts.length}>
              {gt`Accounts`}
            </SectionLabel>
            <ul className="mt-2.5 divide-y rounded-xl border bg-card">
              {accounts.map((account) => (
                <li
                  key={account.key}
                  className="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2"
                >
                  <State
                    said={accountWords(account)}
                    dot
                    className="flex-[1_1_12rem] text-sm leading-5"
                  />
                  <div className="flex shrink-0 items-center gap-0.5">
                    <AccountActions entry={entry} account={account} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Stale>
      <section aria-labelledby="how" className="mt-6">
        <SectionLabel id="how">{gt`How it works`}</SectionLabel>
        <ul className="mt-2.5 grid max-w-[68ch] gap-2 text-pretty text-muted-foreground text-sm leading-5">
          <How entry={entry} />
        </ul>
      </section>
    </Page>
  );
}

function How({ entry }: Readonly<{ entry: AppEntry | ApplicationEntry }>) {
  const gt = useGT();
  const { name } = entry;
  const shared = gt`All agents of this Environment use the connected account.`;
  const lines: string[] = [];
  if (entry.kind === "application")
    lines.push(
      gt`You sign in to the Application with your Lazurio account. The sign-in stays in this Environment.`,
      shared,
    );
  else {
    const { path } = entry;
    if (path.path === "direct")
      lines.push(
        gt`It connects directly: you sign in at ${{ name }}. The sign-in stays in this Environment.`,
        shared,
      );
    else if (path.path === "composio")
      lines.push(
        path.signIn && entry.step !== "tools"
          ? gt`It connects through Composio, a service of another company, which holds the sign-in. You sign in to Composio first.`
          : gt`It connects through Composio, a service of another company, which holds the sign-in.`,
        shared,
      );
    else if (path.path === "tool")
      lines.push(
        gt`The tool ${{ tool: path.tool }} of this Environment serves it and holds the sign-in.`,
        shared,
      );
    else if (path.missing === "tool")
      lines.push(
        gt`It connects with the tool ${{ tool: path.tool }} of this Environment.`,
        shared,
      );
    else if (path.missing === "company-app")
      lines.push(
        gt`It signs in through a company app, which an Admin of the Organization sets up once for everybody.`,
      );
    else if (path.missing === "composio")
      lines.push(
        gt`Composio is a service of another company. In an Organization its Admin allows it.`,
      );
    else if (!entry.harness)
      lines.push(gt`Nothing in this Environment connects it.`);
    if (entry.harness)
      lines.push(
        path.path === null
          ? gt`It lets in only selected programs. Ask an agent in Claude Code or Codex to connect it; it is not shown here.`
          : gt`Writing works only when an agent connects it in Claude Code or Codex. That is not shown here.`,
      );
  }
  return lines.map((line) => <li key={line}>{line}</li>);
}
