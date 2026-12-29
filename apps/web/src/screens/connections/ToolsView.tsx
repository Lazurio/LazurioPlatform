import { useAtomValue } from "@effect/atom-react";
import { settingsPath } from "@lazurio/platform/launchpad/routes";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { type Ref, useEffect, useId, useState } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Page } from "~/components/Page";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import { Switch } from "~/components/ui/switch";
import { chatAddress } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { BackToList } from "./AppView";
import { State } from "./ConnectionRow";
import { HandOver } from "./HandOver";
import { InPlaceOutcome } from "./InPlaceNotes";
import {
  doingAtom,
  installTool,
  letAgentsUse,
  setUpExecutor,
  updateTool,
} from "./inPlace";
import { ServiceMark } from "./ServiceMark";
import { useCopy } from "./step/copy";
import { stepHref } from "./step/stepView";
import { type ToolRow, toolRows } from "./toolRows";
import { checkTools, executorAtom, readTools, toolsAtom } from "./toolsAtoms";

/** How soon a setup of Executor that runs is asked about again. */
const setupMs = 2_000;

/** The tools of this Environment that agents work with: who is signed in,
 * their updates, and which of them agents use. */
export function ToolsView({
  nameRef,
}: Readonly<{ nameRef: Ref<HTMLHeadingElement> }>) {
  const gt = useGT();
  const copy = useCopy();
  const reading = useAtomValue(toolsAtom);
  const asked = useAtomValue(executorAtom);
  const overview = Option.getOrNull(AsyncResult.value(reading));
  const executor = Option.getOrNull(AsyncResult.value(asked));

  const setsUp = executor?.phase != null;
  useEffect(() => {
    if (!setsUp) return;
    const timer = setInterval(readTools, setupMs);
    return () => clearInterval(timer);
  }, [setsUp]);

  const failed = AsyncResult.isFailure(reading) && !reading.waiting;
  const again = (
    <Button variant="outline" disabled={reading.waiting} onClick={checkTools}>
      {gt`Try again`}
    </Button>
  );
  return (
    <Page title={gt`Tools`} titleRef={nameRef} above={<BackToList />}>
      <div className="mt-1.5 flex items-start justify-between gap-3">
        <p className="max-w-[68ch] text-pretty text-muted-foreground text-sm leading-5">
          {gt`What agents of this Environment work with. You decide which of them they use.`}
        </p>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={gt`Check the tools`}
          title={gt`Check the tools`}
          disabled={reading.waiting}
          onClick={checkTools}
        >
          <Icon
            name="refresh"
            className={cn(reading.waiting && "motion-safe:animate-spin")}
          />
        </Button>
      </div>
      <div className="mt-6 flex flex-1 flex-col">
        <InPlaceOutcome />
        {overview === null ? (
          failed ? (
            <Notice action={again}>
              {gt`The tools of this Environment could not be read.`}
            </Notice>
          ) : (
            <Skeleton className="h-80 animate-late rounded-xl" />
          )
        ) : (
          <>
            {failed ? (
              <div
                role="status"
                className="mb-4 flex flex-wrap items-center gap-3 text-muted-foreground text-sm"
              >
                {gt`The tools could not be read again. You see how they stood before.`}
                {again}
              </div>
            ) : null}
            <ul className="divide-y rounded-xl border bg-card">
              {toolRows(overview, executor, gt`Manage`, copy).map((row) => (
                <Row key={row.tool.name} row={row} reads={reading.waiting} />
              ))}
            </ul>
            <p className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 text-muted-foreground text-xs leading-4.5">
              <span className="min-w-0 flex-[1_1_16rem] text-pretty">
                {gt`Versions, where each tool is, and your notes on them for agents are on a page of their own.`}
              </span>
              <OwnTab
                size="sm"
                variant="ghost-muted"
                href={settingsPath("tools")}
              >
                {gt`Details and notes`}
              </OwnTab>
            </p>
          </>
        )}
      </div>
    </Page>
  );
}

function Row({ row, reads }: Readonly<{ row: ToolRow; reads: boolean }>) {
  const gt = useGT();
  const { tool, name, state } = row;
  return (
    <li
      data-tool={tool.name}
      className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5"
    >
      <div className="flex min-w-0 flex-[1_1_18rem] gap-3">
        <ServiceMark
          entry={{
            kind: tool.name === "composio" ? "composio" : "app",
            name,
            icon: row.icon,
          }}
        />
        <div className="grid min-w-0 gap-0.5">
          <h2 className="flex flex-wrap items-baseline gap-x-1.5 font-medium text-sm leading-4.5 sm:text-[0.8125rem]">
            {name}
            {row.command === null ? null : (
              <code className="font-normal text-muted-foreground text-xs">
                {row.command}
              </code>
            )}
          </h2>
          <p className="text-pretty text-muted-foreground text-xs leading-4.5">
            {tool.name === "composio"
              ? gt`An easy way to many apps. You connect them in Connections.`
              : row.about}
          </p>
          {state === null ? null : (
            <State said={state} dot={state.tone !== "quiet"} />
          )}
          {row.notes.map((note) => (
            <p
              key={note}
              className="text-pretty text-muted-foreground text-xs leading-4.5"
            >
              {note}
            </p>
          ))}
          {row.astray === null ? null : (
            <p className="wrap-anywhere text-muted-foreground text-xs leading-4.5">
              {gt`It is not where Lazurio installs it: ${{ path: row.astray }}`}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 max-sm:w-full max-sm:ps-10.5 sm:justify-end">
        <Actions row={row} />
        <Agents row={row} reads={reads} />
      </div>
    </li>
  );
}

/** What can be done with the tool now: signing in on a page of its own, the
 * rest right here. */
function Actions({ row }: Readonly<{ row: ToolRow }>) {
  const gt = useGT();
  const doing = useAtomValue(doingAtom);
  const { tool, name, step, act } = row;
  const runs = {
    update: gt`Updating…`,
    install: gt`Installing…`,
    setup: gt`Preparing…`,
  };
  const vault =
    tool.name === "bitwarden" && tool.offered
      ? chatAddress("/settings/lazurio/vault")
      : null;
  const begin = () => {
    if (act?.kind === "update") void updateTool(tool.name, name);
    else if (act?.kind === "install") void installTool(tool.name, name);
    else if (act?.kind === "setup") void setUpExecutor(name);
  };
  return (
    <>
      {act === null ? null : (
        <Button
          size="sm"
          variant="outline"
          disabled={doing !== null}
          aria-description={name}
          onClick={begin}
        >
          {doing === `${act.kind} ${tool.name}` ? runs[act.kind] : act.label}
        </Button>
      )}
      {step === null ? null : (
        <OwnTab
          size="sm"
          variant={step.first ? "outline" : "ghost-muted"}
          href={stepHref({ kind: "tool", tool: tool.name })}
          aria-description={name}
        >
          {step.label}
        </OwnTab>
      )}
      {vault === null ? null : (
        <OwnTab
          size="sm"
          variant="ghost-muted"
          href={vault}
          aria-description={name}
        >
          {gt`Open the vault`}
        </OwnTab>
      )}
      {row.byAgent.map(({ label, text }) => (
        <HandOver
          key={label}
          label={label}
          about={name}
          title={`${name}: ${label}`}
          text={async () => text}
        >
          <p>
            {gt`An agent does it with you. You type no password or key into Chat.`}
          </p>
        </HandOver>
      ))}
    </>
  );
}

function Agents({
  row,
  reads,
}: Readonly<{
  row: ToolRow;
  /** Whether the tools are being read. */
  reads: boolean;
}>) {
  const copy = useCopy();
  const doing = useAtomValue(doingAtom);
  const id = useId();
  const { tool, name, agents } = row;
  // As the person has just set it, until the tools say how it stands.
  const [set, setSet] = useState<boolean | null>(null);
  const settled = doing === null && !reads;
  useEffect(() => {
    if (settled) setSet(null);
  }, [settled]);
  if (agents === null) return null;
  const line = "flex items-center gap-2 text-xs";
  if (agents === "always")
    return (
      <span className={cn(line, "text-muted-foreground")}>
        <Icon name="check" className="size-3.5" />
        {copy.toolsAlwaysOn}
      </span>
    );
  return (
    <span className={line}>
      <Label htmlFor={id} className="text-xs sm:text-xs">
        {agents.locked ? copy.toolsOrganizationLocked : copy.toolsSwitchLabel}
      </Label>
      <Switch
        id={id}
        size="sm"
        checked={set ?? agents.on}
        disabled={doing !== null || agents.locked}
        aria-description={name}
        onCheckedChange={(on) => {
          setSet(on);
          void letAgentsUse(tool.name, name, on);
        }}
      />
    </span>
  );
}
