import { demoOnboarding } from "@lazurio/platform/launchpad/first-run";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Unfinished } from "~/components/Unfinished";
import { Button } from "~/components/ui/button";
import { navigate } from "~/host/host";
import { useCopy } from "../connections/step/copy";
import { stepHref as connectionHref } from "../connections/step/stepView";
import { vaultAtom } from "../vault/vaultAtoms";
import { BuddyNames } from "./BuddyNames";
import { ContentRows } from "./ContentRows";
import { keysAtom, phonesAtom } from "./devicesAtoms";
import { type Here, useHere } from "./environmentAtoms";
import {
  answerOf,
  type BasicStep,
  basicSteps,
  type StepState,
} from "./firstSteps";
import { profileAtom } from "./profileAtoms";
import { ReadingRow } from "./ReadingRow";
import { type Reading, together, useReading } from "./readings";
import { devicesStep, onboarding, vaultStep } from "./startView";
import { stepHref } from "./step/stepView";
import { useFirstSteps } from "./useFirstSteps";

/** What the Environment still lacks before the person can work in it, from
 * its own state, and what else they may set up. Which of it the Environment
 * has at all is known before any of it is read. */
export function StartSection() {
  const here = useHere();
  if (here.state === "read" && demoOnboarding(here.value.shell))
    return <Demo />;
  return <Steps here={here} />;
}

function Demo() {
  const gt = useGT();
  return (
    <SettingsSection title={gt`Try it`}>
      <SettingsRow
        title={gt`Public demonstration`}
        description={gt`There is nothing to set up here. Open the apps in Apps and work with agents in Chat.`}
      />
    </SettingsSection>
  );
}

function Steps({ here }: Readonly<{ here: Reading<Here> }>) {
  const gt = useGT();
  const reading = together(here, useReading(profileAtom));
  if (reading.state !== "read")
    return (
      <SettingsSection title={gt`First steps`}>
        <ReadingRow title={gt`First steps`} reading={reading}>
          {() => null}
        </ReadingRow>
      </SettingsSection>
    );
  const [{ shell }, { preset }] = reading.value;
  if (onboarding(shell, preset) === "none")
    return (
      <SettingsSection title={gt`First steps`}>
        <SettingsRow
          title={gt`Nothing to set up`}
          description={
            preset === null
              ? gt`This Environment has no first steps.`
              : gt`This Environment has no first steps. Its Organization prepares it.`
          }
        />
      </SettingsSection>
    );
  return (
    <>
      <Required />
      <Optional />
    </>
  );
}

function Step({
  title,
  description,
  state,
  optional = false,
  children,
  below,
}: Readonly<{
  title: string;
  description: string;
  state: StepState;
  /** Nothing waits for it. */
  optional?: boolean;
  /** What the person can do about it. */
  children?: ReactNode;
  /** The step itself, where it is done here. */
  below?: ReactNode;
}>) {
  const gt = useGT();
  const words: Readonly<Record<StepState, string>> = {
    done: gt`Done`,
    missing: optional ? gt`Not set` : gt`Not finished`,
    failed: gt`It stopped`,
    unknown: gt`Could not be checked`,
    loading: gt`Checking…`,
  };
  return (
    <SettingsRow
      title={title}
      description={description}
      control={
        <>
          <span
            className={`text-xs ${state === "done" ? "text-success-foreground" : state === "failed" ? "text-destructive-foreground" : "text-muted-foreground"}`}
          >
            {words[state]}
          </span>
          {children}
        </>
      }
    >
      {below}
    </SettingsRow>
  );
}

/** The way to another section of this dialog. */
function ToSection({
  at,
  children,
}: Readonly<{ at: string; children: ReactNode }>) {
  return (
    <Button size="sm" variant="outline" onClick={() => navigate(at)}>
      {children}
    </Button>
  );
}

function Required() {
  const gt = useGT();
  const copy = useCopy();
  const vault = useReading(vaultAtom);
  const { facts, readings } = useFirstSteps();
  const basics = facts === null ? null : basicSteps(facts, readings, copy);
  const { buddy, content } = readings;
  const one = ({ basic, state, status }: BasicStep) => {
    switch (basic) {
      case "buddy":
        return (
          <Buddy
            key={basic}
            state={state}
            reading={buddy.state === "loading" ? null : buddy}
          />
        );
      case "ai":
        return (
          <Step
            key={basic}
            title={gt`AI`}
            description={status ?? gt`The account agents work with`}
            state={state}
          >
            {state === "loading" || facts?.ai === "organization" ? null : (
              <OwnTab size="sm" href={stepHref("ai")}>
                {state === "done"
                  ? gt`Change`
                  : state === "missing"
                    ? gt`Complete`
                    : gt`Open`}
              </OwnTab>
            )}
          </Step>
        );
      case "github": {
        const action = basics?.github ?? null;
        return (
          <Step
            key={basic}
            title={gt`GitHub`}
            description={[
              status ?? gt`Access to your modules`,
              action !== null && !action.enabled
                ? gt`It comes once AI is connected.`
                : null,
            ]
              .filter((line) => line !== null)
              .join(" ")}
            state={state}
          >
            {action?.enabled || state === "unknown" ? (
              <OwnTab
                size="sm"
                href={connectionHref({ kind: "tool", tool: "gh" })}
              >
                {state === "unknown"
                  ? gt`Open`
                  : action?.kind === "switch"
                    ? copy.startGithubSwitch
                    : action?.kind === "reconnect"
                      ? copy.startGithubReconnect
                      : gt`Complete`}
              </OwnTab>
            ) : null}
          </Step>
        );
      }
      case "content":
        // One answer lost while it runs does not end the progress, which asks
        // for the next one.
        return content.state === "read" &&
          (!content.stale || content.value.job?.state === "running") &&
          state !== "done" ? (
          <ContentRows key={basic} reading={content} facts={facts} />
        ) : (
          <Step
            key={basic}
            title={gt`Content`}
            description={
              status ?? gt`The Organization or your personal space here`
            }
            state={state}
          >
            {state === "unknown" && content.state !== "loading" ? (
              <Again retry={content.retry} />
            ) : null}
          </Step>
        );
    }
  };
  return (
    <SettingsSection title={gt`Required steps`}>
      {basics?.steps.map(one)}
      <ReadingRow title={gt`Vault`} reading={vault}>
        {({ model, person }) => {
          const state = vaultStep(model, person);
          return state === null ? null : (
            <Step
              title={gt`Vault`}
              description={gt`Passwords and keys for agents`}
              state={state}
            >
              <ToSection at="vault">
                {state === "done" ? gt`Open` : gt`Complete`}
              </ToSection>
            </Step>
          );
        }}
      </ReadingRow>
    </SettingsSection>
  );
}

const Again = ({ retry }: Readonly<{ retry: () => void }>) => {
  const gt = useGT();
  return (
    <Button size="sm" variant="outline" onClick={retry}>
      {gt`Try again`}
    </Button>
  );
};

/** His step is the names, taken right here. */
function Buddy({
  state,
  reading,
}: Readonly<{
  state: StepState;
  /** Null while he is being asked. */
  reading: Exclude<
    ReturnType<typeof useFirstSteps>["readings"]["buddy"],
    { state: "loading" }
  > | null;
}>) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const read =
    reading?.state === "read" && reading.value !== null ? reading : null;
  // Without him nobody would keep the names.
  const here = read?.value?.signIn === "not-needed";
  return (
    <Step
      title={gt`Meet Buddy`}
      description={
        reading !== null && !here && state !== "done"
          ? gt`Buddy does not answer now, so his name cannot be set.`
          : gt`His name and how he addresses you`
      }
      state={state}
      below={
        open && read !== null && here ? <BuddyNames reading={read} /> : null
      }
    >
      {here ? (
        <Button
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? gt`Close` : state === "done" ? gt`Change` : gt`Complete`}
        </Button>
      ) : reading === null ? null : (
        <Again retry={reading.retry} />
      )}
    </Step>
  );
}

function Optional() {
  const gt = useGT();
  const phones = useReading(phonesAtom);
  const keys = useReading(keysAtom);
  const waits = phones.state === "loading" || keys.state === "loading";
  return (
    <SettingsSection title={gt`Optional`}>
      <ReadingRow
        title={gt`Phone and computer`}
        reading={
          waits
            ? { state: "loading" }
            : {
                state: "read",
                value: devicesStep(answerOf(phones), answerOf(keys)),
                stale: false,
                asking: false,
                retry: () => {},
              }
        }
      >
        {(state) => (
          <Step
            title={gt`Phone and computer`}
            description={gt`Control this Environment from ChatGPT on your phone or computer.`}
            state={state}
            optional
          >
            <ToSection at="devices">{gt`Set up`}</ToSection>
          </Step>
        )}
      </ReadingRow>
      <SettingsRow
        title={gt`First run`}
        description={gt`From the sign-in to the first task, through the eyes of a new colleague`}
        control={<Unfinished />}
      />
    </SettingsSection>
  );
}
