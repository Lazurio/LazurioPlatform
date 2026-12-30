import { useAtomValue } from "@effect/atom-react";
import type { StepView } from "@lazurio/platform/launchpad/content-view";
import type { TourFacts } from "@lazurio/platform/launchpad/first-run";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent } from "react";
import { OwnTab } from "~/components/OwnTab";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "~/components/ui/collapsible";
import { Spinner } from "~/components/ui/spinner";
import { compose, composeAtom } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { useCopy } from "../connections/step/copy";
import {
  type ContentReading,
  contentRows,
  installProblem,
  type PreparedRow,
} from "./contentView";
import { install, installingAtom, startByItself } from "./installing";
import type { Reading } from "./readings";
import { stepHref } from "./step/stepView";

/** What lives in this Environment, its preparation and what stopped it: the
 * same in the first steps and on the page of the Environment. */
export function ContentRows({
  reading,
  facts,
}: Readonly<{
  reading: Extract<Reading<ContentReading>, { state: "read" }>;
  /** Null until they are known. */
  facts: TourFacts | null;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const { starting, answer } = useAtomValue(installingAtom);
  const { rows, action, note } = contentRows(reading.value, facts, copy);
  const running = reading.value.job?.state === "running";
  const { retry } = reading;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(retry, 3_000);
    return () => clearInterval(timer);
  }, [running, retry]);
  // On every new reading, as the rule asks.
  const follow = useEffectEvent(() => {
    if (facts !== null && !reading.stale) startByItself(facts, running);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: what it follows
  useEffect(() => follow(), [facts?.ai, facts?.github, reading.value]);
  const problem = answer === null ? null : installProblem(answer, copy);

  return rows.map((row, index) => (
    <SettingsRow
      key={`${row.item.kind}:${row.item.login}`}
      title={
        row.item.kind === "personalspace"
          ? gt`Personal space`
          : gt`Organization ${{ name: row.item.name ?? row.item.login }}`
      }
      description={
        row.conflict
          ? gt`Its Applications cannot run now: the Organization's documents disagree. An agent in Chat can fix it.`
          : row.status
      }
      status={
        index === 0 ? (
          <span role="status">{problem ?? (running ? null : note)}</span>
        ) : undefined
      }
      control={
        index === 0 && action !== null ? (
          <Button
            size="sm"
            disabled={action.disabled || starting || reading.stale}
            onClick={() => void install()}
          >
            {starting ? <Spinner /> : null}
            {action.label}
          </Button>
        ) : undefined
      }
    >
      {hasProgress(row) ? <Progress row={row} /> : null}
    </SettingsRow>
  ));
}

const hasProgress = ({ steps, failure, reason, prompt }: PreparedRow) =>
  steps !== null || failure !== null || reason !== null || prompt !== null;

function Progress({ row }: Readonly<{ row: PreparedRow }>) {
  const copy = useCopy();
  const composes = useAtomValue(composeAtom);
  const { steps, failure, reason, prompt } = row;
  const details = failure?.details ?? reason;
  return (
    <div className="grid justify-items-start gap-3 pt-2 pb-2.5 text-xs leading-4.5">
      {steps === null ? null : <Steps steps={steps} />}
      {failure === null ? null : <p>{failure.sentence}</p>}
      {details === null ? null : (
        <Collapsible className="w-full">
          <CollapsibleTrigger className="group/details flex items-center gap-1 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {copy.contentDetails}
            <Icon
              name="down"
              className="size-3.5 transition-transform group-data-panel-open/details:rotate-180 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <pre className="wrap-anywhere mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border bg-background px-3 py-2 font-mono">
              {details}
            </pre>
          </CollapsiblePanel>
        </Collapsible>
      )}
      {prompt !== null && composes ? (
        <Button size="sm" variant="outline" onClick={() => compose(prompt)}>
          {copy.setupResolve}
        </Button>
      ) : null}
      {failure?.resolve === "ai" ? (
        <OwnTab size="sm" href={stepHref("ai")}>
          {copy.setupAiAction}
        </OwnTab>
      ) : null}
    </div>
  );
}

function Steps({ steps }: Readonly<{ steps: readonly StepView[] }>) {
  const copy = useCopy();
  const words = {
    done: copy.toolsStepDone,
    running: copy.toolsStepCurrent,
    failed: copy.toolsStepFailed,
    next: copy.toolsStepTodo,
  };
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1.5">
      {steps.map(({ key, label, mark }) => (
        <li
          key={key}
          aria-current={mark === "running" ? "step" : undefined}
          className={`flex items-center gap-1.5 ${mark === "next" ? "text-muted-foreground" : ""}`}
        >
          {mark === "running" ? (
            <Spinner className="size-3.5" />
          ) : mark === "next" ? (
            <span aria-hidden className="mx-1 size-1.5 rounded-full border" />
          ) : (
            <Icon
              name={mark === "done" ? "check" : "close"}
              className={`size-3.5 ${mark === "done" ? "text-success-foreground" : "text-destructive-foreground"}`}
            />
          )}
          <span aria-hidden>{label}</span>
          <span className="sr-only">
            {words[mark].replace("{step}", label)}
          </span>
        </li>
      ))}
    </ol>
  );
}
