import { memoryPath, settingsPath } from "@lazurio/platform/launchpad/routes";
import { kindDetail } from "@lazurio/platform/shell/kind-name";
import { useGT } from "gt-react";
import { Fragment, useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { useCopy } from "../connections/step/copy";
import { BuddyNames } from "./BuddyNames";
import { ContentRows } from "./ContentRows";
import {
  agentEntryAtom,
  buddyAtom,
  useHere,
  useLanguage,
} from "./environmentAtoms";
import { type BuddyState, buddyState, supportFacts } from "./environmentView";
import { profileAtom } from "./profileAtoms";
import { ReadingRow } from "./ReadingRow";
import { useReading } from "./readings";
import { useFirstSteps } from "./useFirstSteps";

/** The Environment the person is in: what it is, what lives in it, and where
 * to go when something is wrong. */
export function EnvironmentSection() {
  return (
    <>
      <Current />
      <Content />
      <AgentEntry />
      <Support />
      <Elsewhere />
    </>
  );
}

function Current() {
  const gt = useGT();
  const locale = useLanguage();
  const here = useHere();
  const buddy = useReading(buddyAtom);
  const [naming, setNaming] = useState(false);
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
                <Button
                  size="sm"
                  variant="outline"
                  aria-expanded={naming}
                  onClick={() => setNaming(!naming)}
                >
                  {naming ? gt`Close` : gt`Name and form of address`}
                </Button>
              )
            }
          >
            {naming && own !== null && buddy.state === "read" ? (
              <BuddyNames reading={buddy} />
            ) : null}
          </SettingsRow>
        )}
      </ReadingRow>
    </SettingsSection>
  );
}

function Content() {
  const gt = useGT();
  const { facts, readings } = useFirstSteps();
  const { content } = readings;
  // Nothing of it is this Environment's to prepare.
  if (
    content.state === "read" &&
    (!content.value.list.allowed || content.value.list.items.length === 0)
  )
    return null;
  return (
    <SettingsSection title={gt`Content of the Environment`}>
      <ReadingRow title={gt`Content of the Environment`} reading={content}>
        {() =>
          content.state === "read" ? (
            <ContentRows reading={content} facts={facts} />
          ) : null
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
  const copy = useCopy();
  const profile = useReading(profileAtom);
  const [open, setOpen] = useState(false);
  return (
    <SettingsSection title={gt`Support and recovery`}>
      <ReadingRow title={gt`Environment's designation`} reading={profile}>
        {(value) => {
          const { machine } = value;
          const facts = supportFacts(value, copy);
          return machine === null ? null : (
            <SettingsRow
              title={gt`Environment's designation`}
              description={gt`${{ name: machine }} · name it when you report a problem`}
              control={
                facts.length === 0 ? undefined : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                  >
                    {open ? gt`Close` : gt`Details for support`}
                  </Button>
                )
              }
            >
              {open && facts.length > 0 ? (
                <dl className="grid gap-x-6 gap-y-2 pt-2 pb-2.5 text-xs leading-4.5 @min-[32rem]/settings-row:grid-cols-[auto_minmax(0,1fr)]">
                  {facts.map(([name, text]) => (
                    <Fragment key={name}>
                      <dt className="text-muted-foreground">{name}</dt>
                      <dd className="wrap-anywhere select-text">
                        {typeof text === "string"
                          ? text
                          : text.map((line) => <p key={line}>{line}</p>)}
                      </dd>
                    </Fragment>
                  ))}
                </dl>
              ) : null}
            </SettingsRow>
          );
        }}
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

/** What only the Launchpad's own pages have, so that it stays within reach:
 * their address alone leads back here. */
function Elsewhere() {
  const gt = useGT();
  const here = useHere();
  const rows = [
    {
      title: gt`Update of Lazurio`,
      description: gt`Whether a newer version of Lazurio waits for this Environment.`,
      href: settingsPath("machine"),
    },
    {
      title: gt`Tour of Lazurio`,
      description: gt`A walk through Lazurio, which you can start again.`,
      href: settingsPath("start"),
    },
    ...(here.state === "read" && here.value.environment.kind === "personal"
      ? [
          {
            title: gt`Memory map`,
            description: gt`What the agents of this Environment remember, as a map.`,
            href: memoryPath,
          },
        ]
      : []),
  ];
  return (
    <SettingsSection title={gt`On pages of their own`}>
      {rows.map(({ title, description, href }) => (
        <SettingsRow
          key={href}
          title={title}
          description={description}
          control={
            <OwnTab
              size="sm"
              href={href}
              aria-description={title}
            >{gt`Open`}</OwnTab>
          }
        />
      ))}
    </SettingsSection>
  );
}
