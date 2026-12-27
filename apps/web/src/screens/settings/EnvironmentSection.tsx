import { settingsPath } from "@lazurio/platform/launchpad/routes";
import { kindDetail } from "@lazurio/platform/shell/kind-name";
import { useGT } from "gt-react";
import { useEffect } from "react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import {
  agentEntryAtom,
  buddyAtom,
  contentAtom,
  useHere,
  useLanguage,
} from "./environmentAtoms";
import {
  type BuddyState,
  buddyState,
  type ContentState,
  contentStates,
} from "./environmentView";
import { profileAtom } from "./profileAtoms";
import { ReadingRow } from "./ReadingRow";
import { useReading } from "./readings";

/** The Environment the person is in: what it is, what lives in it, and where
 * to go when something is wrong. */
export function EnvironmentSection() {
  return (
    <>
      <Current />
      <Content />
      <AgentEntry />
      <Support />
    </>
  );
}

function Current() {
  const gt = useGT();
  const locale = useLanguage();
  const here = useHere();
  const buddy = useReading(buddyAtom);
  const states: Readonly<Record<BuddyState, string>> = {
    available: gt`Buddy is available.`,
    "not-running": gt`Buddy is not running now.`,
    unknown: gt`Whether Buddy is running could not be checked.`,
    none: gt`Buddy is not available here.`,
  };
  return (
    <SettingsSection title={gt`Current Environment`}>
      <ReadingRow title={gt`Current Environment`} reading={here}>
        {({ shell, environment, name }) => (
          <SettingsRow
            title={name}
            description={[
              kindDetail(environment.kind, locale),
              ...environment.organizations.map(
                (slug) =>
                  shell.organizations.find((each) => each.slug === slug)
                    ?.name ?? slug,
              ),
            ].join(" · ")}
          />
        )}
      </ReadingRow>
      <ReadingRow title={gt`Buddy`} reading={buddy}>
        {(own) => (
          <SettingsRow
            title={own?.persona?.buddyName ?? gt`Buddy`}
            description={
              states[
                buddyState(own, {
                  read: here.state === "read" && here.value.account,
                  buddy:
                    here.state === "read" &&
                    here.value.shell.buddy !== undefined,
                })
              ]
            }
            control={
              own === null ? undefined : (
                <OwnTab size="sm" href={settingsPath("buddy")}>
                  {gt`Name and form of address`}
                </OwnTab>
              )
            }
          />
        )}
      </ReadingRow>
    </SettingsSection>
  );
}

function Content() {
  const gt = useGT();
  const content = useReading(contentAtom);
  const running =
    content.state === "read" && content.value.job?.state === "running";
  const retry = content.state === "read" ? content.retry : undefined;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => retry?.(), 3_000);
    return () => clearInterval(timer);
  }, [running, retry]);
  // Nothing of it is this Environment's to prepare.
  if (
    content.state === "read" &&
    (!content.value.list.allowed || content.value.list.items.length === 0)
  )
    return null;
  const states: Readonly<Record<ContentState, string>> = {
    present: gt`Ready`,
    conflict: gt`Its Applications cannot run now: the Organization's documents disagree. An agent in Chat can fix it.`,
    running: gt`Downloading…`,
    waiting: gt`Next in line`,
    limit: gt`It waits until GitHub's limit is renewed, then it goes on by itself.`,
    stopped: gt`The preparation stopped.`,
    blocked: gt`It cannot be prepared now.`,
    absent: gt`Not here yet`,
  };
  return (
    <SettingsSection title={gt`Content of the Environment`}>
      <ReadingRow title={gt`Content of the Environment`} reading={content}>
        {({ list, job, github }) =>
          contentStates(list, job, github).map(({ item, state }) => (
            <SettingsRow
              key={`${item.kind}:${item.login}`}
              title={
                item.kind === "personalspace"
                  ? gt`Personal space`
                  : gt`Organization ${{ name: item.name ?? item.login }}`
              }
              description={states[state]}
              control={
                state === "stopped" ||
                state === "blocked" ||
                state === "absent" ? (
                  <OwnTab size="sm" href={settingsPath("machine")}>
                    {gt`Finish in Lazurio`}
                  </OwnTab>
                ) : undefined
              }
            />
          ))
        }
      </ReadingRow>
    </SettingsSection>
  );
}

function AgentEntry() {
  const gt = useGT();
  const entry = useReading(agentEntryAtom);
  // Only a person's own Environment has the switch.
  if (
    entry.state === "loading" ||
    (entry.state === "read" && !entry.value.available)
  )
    return null;
  const title = gt`Agents in colleagues' applications`;
  return (
    <SettingsSection title={title}>
      <ReadingRow title={title} reading={entry}>
        {(answer) =>
          !answer.available ? null : (
            <SettingsRow
              title={
                answer.agentEntry === "on"
                  ? gt`On`
                  : answer.agentEntry === "off"
                    ? gt`Off`
                    : gt`The state is not known now`
              }
              description={
                answer.agentEntry === "on"
                  ? gt`Agents of this Environment may work for you in applications colleagues share with you, with your role there. Sending, approving and every other Publication still wait for your word.`
                  : answer.agentEntry === "off"
                    ? gt`Agents of this Environment do not enter colleagues' applications. You can turn it on in Lazurio, on the page of your Environment.`
                    : gt`Lazurio did not answer now. The page of your Environment always says the state.`
              }
              control={
                <OwnTab
                  size="sm"
                  href={answer.page}
                >{gt`Change in Lazurio`}</OwnTab>
              }
            />
          )
        }
      </ReadingRow>
    </SettingsSection>
  );
}

function Support() {
  const gt = useGT();
  const profile = useReading(profileAtom);
  return (
    <SettingsSection title={gt`Support and recovery`}>
      <ReadingRow title={gt`Environment's designation`} reading={profile}>
        {({ machine }) =>
          machine === null ? null : (
            <SettingsRow
              title={gt`Environment's designation`}
              description={gt`${{ name: machine }} · name it when you report a problem`}
              control={
                <OwnTab size="sm" href={settingsPath("machine")}>
                  {gt`Details for support`}
                </OwnTab>
              }
            />
          )
        }
      </ReadingRow>
      <SettingsRow
        title={gt`Recovery`}
        description={gt`Lazurio's emergency page for when Chat does not run. It stays in Lazurio.`}
        control={
          <OwnTab
            size="sm"
            href={settingsPath("recovery")}
          >{gt`Open Recovery`}</OwnTab>
        }
      />
    </SettingsSection>
  );
}
