import type { FolderProfile } from "@lazurio/platform/folder/profile";
import {
  messageApprovalHeld,
  parseMessageApproval,
} from "@lazurio/platform/launchpad/message-approval-panel";
import { parseOwnInstructionsView } from "@lazurio/platform/launchpad/own-instructions-view";
import { settingsPath } from "@lazurio/platform/launchpad/routes";
import { useGT } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { voiceProblem } from "./agentsView";
import { useHere } from "./environmentAtoms";
import { OwnInstructions } from "./OwnInstructions";
import { profileAtom } from "./profileAtoms";
import type { Profile } from "./profileView";
import { ReadingRow } from "./ReadingRow";
import { type Reading, useReading } from "./readings";
import { type Saving, useSaving } from "./saving";
import { Said, TextForm, useText } from "./TextForm";

/** How agents write and work with the person in this Environment. A choice
 * is saved at once, a text once the person says so. */
export function AgentsSection() {
  const gt = useGT();
  const reading = useReading(profileAtom);
  if (reading.state !== "read")
    return (
      <SettingsSection title={gt`How agents work`}>
        <ReadingRow title={gt`How agents work`} reading={reading}>
          {() => null}
        </ReadingRow>
      </SettingsSection>
    );
  return <Profiled reading={reading} />;
}

function Profiled({
  reading,
}: Readonly<{ reading: Extract<Reading<Profile>, { state: "read" }> }>) {
  const gt = useGT();
  const saving = useSaving(reading);
  return (
    <>
      <Choices reading={reading} saving={saving} />
      <Voice key={reading.value.voice.locale} saving={saving} />
      <MessageApproval saving={saving} />
      <OwnInstructions saving={saving} />
      <p className="px-3 text-xs text-muted-foreground sm:px-4">
        {gt`Applies to new conversations. Permissions and open threads stay as they are.`}
      </p>
    </>
  );
}

type Part = Readonly<{ saving: Saving }>;

type Chosen = Pick<FolderProfile, "locale" | "detail" | "coordination">;

function Choices({
  reading,
  saving,
}: Part & Readonly<{ reading: Reading<Profile> }>) {
  const gt = useGT();
  const { profile } = saving.profile;
  const here = useHere();
  const team = here.state === "read" && here.value.environment.kind === "team";
  const scope = team
    ? gt`Shared by the whole Team`
    : gt`Only in this Environment`;

  const choice = <K extends keyof Chosen>(
    name: K,
    title: string,
    description: string,
    options: Readonly<Record<Chosen[K], string>>,
  ) => {
    const saved = saving.saved(name, profile[name]) as Chosen[K];
    return (
      <SettingsRow
        title={title}
        description={
          <>
            {description}
            <Said at={name} saving={saving} saved={saved} />
          </>
        }
        control={
          <Select<Chosen[K]>
            items={options}
            value={saved}
            onValueChange={(value) => {
              if (value === null || value === saved) return;
              void saving.save(name, value, "/api/update", {
                profile: { ...profile, [name]: value },
              });
            }}
            // Not disabled: the focus stays on it while it saves.
            readOnly={saving.busy || saving.stale}
          >
            <SelectTrigger size="sm" aria-label={title}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {(Object.keys(options) as Chosen[K][]).map((value) => (
                <SelectItem key={value} value={value}>
                  {options[value]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
    );
  };

  return (
    <SettingsSection
      title={gt`How agents work`}
      description={
        here.state === "read" ? `${here.value.name} · ${scope}` : undefined
      }
    >
      <ReadingRow title={gt`How agents work`} reading={reading}>
        {() => null}
      </ReadingRow>
      {choice(
        "locale",
        gt`Language`,
        gt`The language of the agents and of Lazurio's pages. Each language has a tone of its own.`,
        { cs: "Čeština", en: "English" },
      )}
      {choice(
        "detail",
        gt`Detail`,
        gt`How closely agents explain their work.`,
        { concise: gt`Concise`, technical: gt`Technical` },
      )}
      {choice(
        "coordination",
        gt`Coordination`,
        gt`Direct work: the agent does the task alone. Coordinator: it may hand parts of the work to other agents, checks the result and finishes the job.`,
        { direct: gt`Direct work`, coordinator: gt`Coordinator` },
      )}
    </SettingsSection>
  );
}

function Voice({ saving }: Part) {
  const gt = useGT();
  const { voice, profile } = saving.profile;
  const text = useText(saving, `voice:${voice.locale}`, voice.text);
  const problem = text.dirty ? voiceProblem(text.text, voice) : null;
  const problems = {
    blank: gt`Write a tone, or restore the default one.`,
    "too-long": gt`The tone is longer than ${voice.maxBytes} bytes. Shorten it; a letter with a diacritic takes two bytes.`,
    "not-plain-text": gt`The tone is plain text. Remove the control characters, for example those copied from a terminal.`,
  };
  const isDefault = text.text === voice.defaultText;
  const language = voice.locale === "cs" ? "Čeština" : "English";
  return (
    <SettingsSection title={gt`Tone of communication`}>
      <TextForm
        name={gt`How agents write`}
        hint={gt`In chat, e-mails, messages, documents and instructions for other agents.`}
        count={`${language} · ${isDefault ? gt`Default tone` : gt`Custom tone`}`}
        rows={10}
        lang={voice.locale}
        text={text}
        problem={problem === null ? null : problems[problem]}
        save={() =>
          text.save("/api/update", {
            profile,
            voice: {
              locale: voice.locale,
              text: isDefault ? null : text.text,
            },
          })
        }
        preset={{
          text: voice.defaultText,
          label: gt`Restore the default tone`,
        }}
      />
    </SettingsSection>
  );
}

/** Whether agents may send a message without showing it first. Letting them
 * is a consent, so the switch is on the Launchpad's page alone. */
function MessageApproval({ saving }: Part) {
  const gt = useGT();
  const { ownInstructions } = saving.profile;
  const required = parseMessageApproval(ownInstructions);
  if (required === null) return null;
  const buddy =
    parseOwnInstructionsView(ownInstructions)?.rolesAllowed === true;
  const state = required
    ? gt`On: before an agent sends someone a message for you, it shows you the wording and waits for your approval.`
    : messageApprovalHeld(ownInstructions)
      ? gt`Off, but not in effect yet: the whole instructions for agents are too long, so agents still wait for your approval. Shorten your own instructions, the tone or the notes on tools.`
      : gt`Off: agents may send messages to people without asking. This allows no merge, form, payment or access, and a stricter rule of the Organization comes first.`;
  return (
    <SettingsSection title={gt`Messages to people`}>
      <SettingsRow
        title={gt`Approve before sending`}
        description={
          buddy ? `${state} ${gt`The same holds for Buddy.`}` : state
        }
        control={
          <OwnTab size="sm" href={settingsPath("communication")}>
            {gt`Change in Lazurio`}
          </OwnTab>
        }
      />
    </SettingsSection>
  );
}
