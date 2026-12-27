import { demoOnboarding } from "@lazurio/platform/launchpad/first-run";
import { settingsPath, vaultPath } from "@lazurio/platform/launchpad/routes";
import { useGT } from "gt-react";
import type { ReactNode } from "react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Unfinished } from "~/components/Unfinished";
import { Button } from "~/components/ui/button";
import { PlaceLink } from "~/host/PlaceLink";
import { vaultAtom } from "../vault/vaultAtoms";
import { keysAtom, phonesAtom } from "./devicesAtoms";
import { type Here, useHere } from "./environmentAtoms";
import { profileAtom } from "./profileAtoms";
import { ReadingRow } from "./ReadingRow";
import { type Reading, together, useReading } from "./readings";
import {
  type Basic,
  basicSteps,
  devicesStep,
  onboarding,
  type StepState,
  vaultStep,
} from "./startView";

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
        control={
          <OwnTab size="sm" href={settingsPath("start")}>
            {gt`Open the tour`}
          </OwnTab>
        }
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
      <Required here={here} />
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
}: Readonly<{
  title: string;
  description: string;
  state: StepState;
  /** Nothing waits for it. */
  optional?: boolean;
  children?: ReactNode;
}>) {
  const gt = useGT();
  const words: Readonly<Record<StepState, string>> = {
    done: gt`Done`,
    missing: optional ? gt`Not set` : gt`Not finished`,
    failed: gt`It stopped`,
    unknown: gt`Could not be checked`,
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
    />
  );
}

/** The way to another section of this dialog. */
function ToSection({
  at,
  page,
  children,
}: Readonly<{ at: string; page: string; children: ReactNode }>) {
  return (
    <Button
      size="sm"
      variant="outline"
      render={
        <PlaceLink at={at} page={page}>
          {children}
        </PlaceLink>
      }
    />
  );
}

function Required({ here }: Readonly<{ here: Reading<Here> }>) {
  const gt = useGT();
  const vault = useReading(vaultAtom);
  const names: Readonly<Record<Basic, readonly [string, string]>> = {
    buddy: [gt`Meet Buddy`, gt`His name and how he addresses you`],
    ai: [gt`AI`, gt`The account agents work with`],
    github: [gt`GitHub`, gt`Access to your modules`],
    content: [gt`Content`, gt`The Organization or your personal space here`],
  };
  return (
    <SettingsSection title={gt`Required steps`}>
      <ReadingRow title={gt`Required steps`} reading={here}>
        {({ shell }) => {
          const steps = basicSteps(shell.setup);
          if (steps === null)
            return (
              <SettingsRow
                title={gt`First steps`}
                description={gt`How far they are could not be checked.`}
                control={
                  <OwnTab size="sm" href={settingsPath("start")}>
                    {gt`Open`}
                  </OwnTab>
                }
              />
            );
          return steps.map(({ step, state }) => (
            <Step
              key={step}
              title={names[step][0]}
              description={names[step][1]}
              state={state}
            >
              {state === "done" ? null : (
                <OwnTab size="sm" href={settingsPath("start")}>
                  {gt`Complete`}
                </OwnTab>
              )}
            </Step>
          ));
        }}
      </ReadingRow>
      <ReadingRow title={gt`Vault`} reading={vault}>
        {({ model, person }) => {
          const state = vaultStep(model, person);
          return state === null ? null : (
            <Step
              title={gt`Vault`}
              description={gt`Passwords and keys for agents`}
              state={state}
            >
              <ToSection at="vault" page={vaultPath}>
                {state === "done" ? gt`Open` : gt`Complete`}
              </ToSection>
            </Step>
          );
        }}
      </ReadingRow>
    </SettingsSection>
  );
}

/** What holds now, as far as it could be read. */
const answerOf = <A,>(reading: Reading<A>): A | null =>
  reading.state === "read" && !reading.stale ? reading.value : null;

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
            <ToSection at="devices" page={settingsPath("connections")}>
              {gt`Set up`}
            </ToSection>
          </Step>
        )}
      </ReadingRow>
      <SettingsRow
        title={gt`Tour of the app`}
        description={gt`Apps, Chat and Automation. It starts on the page that opens.`}
        control={
          <OwnTab size="sm" href={settingsPath("start")}>
            {gt`Open`}
          </OwnTab>
        }
      />
      <SettingsRow
        title={gt`First run`}
        description={gt`From the sign-in to the first task, through the eyes of a new colleague`}
        control={<Unfinished />}
      />
    </SettingsSection>
  );
}
