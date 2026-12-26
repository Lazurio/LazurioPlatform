import {
  type InstructionRole,
  ownInstructionsNotice,
} from "@lazurio/platform/folder/own-instructions";
import type { FolderProfile } from "@lazurio/platform/folder/profile";
import {
  messageApprovalHeld,
  parseMessageApproval,
} from "@lazurio/platform/launchpad/message-approval-panel";
import {
  type OwnInstructionsView,
  parseOwnInstructionsView,
} from "@lazurio/platform/launchpad/own-instructions-view";
import { useGT } from "gt-react";
import { type ReactNode, useId, useRef } from "react";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import {
  type Draft,
  instructionForms,
  instructionsCheck,
  type Refusal,
  voiceProblem,
  written,
} from "./agentsView";
import { useHere, useLanguage } from "./environmentAtoms";
import { profileAtom } from "./profileAtoms";
import type { Profile } from "./profileView";
import { ReadingRow } from "./ReadingRow";
import { useReading } from "./readings";
import { type Saving, useDraft, useSaving } from "./saving";

/** How agents write and work with the person in this Environment. A choice
 * is saved at once, a text once the person says so. */
export function AgentsSection() {
  const gt = useGT();
  const reading = useReading(profileAtom);
  const saving = useSaving();
  if (reading.state !== "read")
    return (
      <SettingsSection title={gt`How agents work`}>
        <ReadingRow title={gt`How agents work`} reading={reading}>
          {() => null}
        </ReadingRow>
      </SettingsSection>
    );
  const profile = reading.value;
  return (
    <>
      <Choices profile={profile} saving={saving} />
      <Voice key={profile.voice.locale} profile={profile} saving={saving} />
      <MessageApproval profile={profile} saving={saving} />
      <OwnInstructions profile={profile} saving={saving} />
      <p className="px-3 text-xs text-muted-foreground sm:px-4">
        {gt`Applies to new conversations. Permissions and open threads stay as they are.`}
      </p>
    </>
  );
}

type Part = Readonly<{ profile: Profile; saving: Saving }>;

type Chosen = Pick<FolderProfile, "locale" | "detail" | "coordination">;

function Choices({ profile: saved, saving }: Part) {
  const gt = useGT();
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
  ) => (
    <SettingsRow
      title={title}
      description={
        <>
          {description}
          <Said at={name} saving={saving} />
        </>
      }
      control={
        <Select<Chosen[K]>
          items={options}
          value={saved.profile[name] as Chosen[K]}
          onValueChange={(value) => {
            if (value === null || value === saved.profile[name]) return;
            void saving.save(name, "/api/update", {
              expectedRevision: saved.revision,
              profile: { ...saved.profile, [name]: value },
            });
          }}
          // Not disabled: the focus stays on it while it saves.
          readOnly={saving.busy}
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

  return (
    <SettingsSection
      title={gt`How agents work`}
      description={
        here.state === "read" ? `${here.value.name} · ${scope}` : undefined
      }
    >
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

function Voice({ profile, saving }: Part) {
  const gt = useGT();
  const { voice, revision } = profile;
  const at = `voice:${voice.locale}`;
  const [draft, setDraft] = useDraft(at);
  const state = written(voice.text, draft);
  const { text, dirty, conflict } = state;
  const problem = dirty ? voiceProblem(text, voice) : null;
  const problems = {
    blank: gt`Write a tone, or restore the default one.`,
    "too-long": gt`The tone is longer than ${voice.maxBytes} bytes. Shorten it; a letter with a diacritic takes two bytes.`,
    "not-plain-text": gt`The tone is plain text. Remove the control characters, for example those copied from a terminal.`,
  };
  const isDefault = text === voice.defaultText;
  const language = voice.locale === "cs" ? "Čeština" : "English";
  return (
    <SettingsSection title={gt`Tone of communication`}>
      <TextForm
        name={gt`How agents write`}
        hint={gt`In chat, e-mails, messages, documents and instructions for other agents.`}
        count={`${language} · ${isDefault ? gt`Default tone` : gt`Custom tone`}`}
        rows={10}
        lang={voice.locale}
        at={at}
        saving={saving}
        saved={voice.text}
        state={state}
        problem={problem === null ? null : problems[problem]}
        setDraft={setDraft}
        save={() =>
          saving.save(at, "/api/update", {
            expectedRevision: revision,
            profile: profile.profile,
            voice: { locale: voice.locale, text: isDefault ? null : text },
          })
        }
        extra={(write) => (
          <Button
            size="sm"
            variant="ghost"
            disabled={saving.busy || conflict || isDefault}
            onClick={() => write(voice.defaultText)}
          >
            {gt`Restore the default tone`}
          </Button>
        )}
      />
    </SettingsSection>
  );
}

function MessageApproval({ profile, saving }: Part) {
  const gt = useGT();
  const required = parseMessageApproval(profile.ownInstructions);
  if (required === null) return null;
  const buddy =
    parseOwnInstructionsView(profile.ownInstructions)?.rolesAllowed === true;
  const state = required
    ? gt`On: before an agent sends someone a message for you, it shows you the wording and waits for your approval.`
    : messageApprovalHeld(profile.ownInstructions)
      ? gt`Off, but not in effect yet: the whole instructions for agents are too long, so agents still wait for your approval. Shorten your own instructions, the tone or the notes on tools.`
      : gt`Off: agents may send messages to people without asking. This allows no merge, form, payment or access, and a stricter rule of the Organization comes first.`;
  return (
    <SettingsSection title={gt`Messages to people`}>
      <SettingsRow
        title={gt`Approve before sending`}
        description={
          <>
            {buddy ? `${state} ${gt`The same holds for Buddy.`}` : state}
            <Said at="approval" saving={saving} />
          </>
        }
        control={
          <Switch
            aria-label={gt`Approve before sending`}
            checked={required}
            readOnly={saving.busy}
            onCheckedChange={(next) =>
              void saving.save("approval", "/api/message-approval/update", {
                expectedRevision: profile.revision,
                required: next,
              })
            }
          />
        }
      />
    </SettingsSection>
  );
}

function OwnInstructions({ profile, saving }: Part) {
  const gt = useGT();
  const locale = useLanguage();
  const forms = instructionForms
    .map((role) => parseOwnInstructionsView(profile.ownInstructions, role))
    .filter((view) => view?.allowed === true);
  const shared = forms[0];
  if (!shared) return null;
  return (
    <SettingsSection
      title={gt`Your instructions for agents`}
      description={
        shared.ofOrganization ? ownInstructionsNotice[locale] : undefined
      }
    >
      {forms.map(
        (view) =>
          view && (
            <Instructions
              key={view.role ?? "shared"}
              view={view}
              revision={profile.revision}
              saving={saving}
            />
          ),
      )}
    </SettingsSection>
  );
}

function Instructions({
  view,
  revision,
  saving,
}: Readonly<{ view: OwnInstructionsView; revision: number; saving: Saving }>) {
  const gt = useGT();
  const { role, maxBytes } = view;
  const at = `own:${role ?? "shared"}`;
  const [draft, setDraft] = useDraft(at);
  const state = written(view.text, draft);
  const { text, dirty, conflict } = state;
  const { bytes, shared, problem } = instructionsCheck(view, text);
  const names: Readonly<Record<InstructionRole, string>> = {
    buddy: gt`For Buddy only`,
    chat: gt`For the threads of Lazurio Chat only`,
  };
  const hint = () => {
    if (role === undefined)
      return gt`Tell agents how to work with you: how to answer, what to ask about, what to do always. This grants nothing; where they conflict, the rules of Lazurio and of the Organization hold.`;
    if (view.rolesAllowed !== true)
      return gt`No agent gets these instructions now, because Buddy has no folder of his own here. You can remove them.`;
    return role === "buddy"
      ? gt`Only Buddy gets these, together with the shared ones above.`
      : gt`Only the threads of Lazurio Chat get these, together with the shared ones above.`;
  };
  const problems = {
    blank: gt`There are only spaces. Write the instructions, or remove them.`,
    "too-long": gt`The text is longer than ${maxBytes} bytes. Shorten it; a letter with a diacritic takes two bytes.`,
    together: gt`The shared instructions and those for one role may have ${maxBytes} bytes together. Shorten one of the two texts; a letter with a diacritic takes two bytes.`,
    "not-plain-text": gt`The instructions are plain text. Remove the control characters, for example those copied from a terminal.`,
  };
  const save = (next: string) =>
    saving.save(at, "/api/own-instructions/update", {
      expectedRevision: revision,
      text: next === "" ? null : next,
      ...(role === undefined ? {} : { for: role }),
    });
  return (
    <TextForm
      name={
        role === undefined
          ? view.rolesAllowed
            ? gt`For Buddy and the threads of Lazurio Chat`
            : gt`For all agents`
          : names[role]
      }
      hint={hint()}
      count={
        shared
          ? gt`${bytes} of ${maxBytes} bytes, counted with the text beside it`
          : gt`${bytes} of ${maxBytes} bytes`
      }
      rows={role === undefined ? 6 : 3}
      at={at}
      saving={saving}
      saved={view.text}
      state={state}
      problem={dirty && problem !== null ? problems[problem] : null}
      setDraft={setDraft}
      save={() => save(text)}
      extra={(write) => (
        <Button
          size="sm"
          variant="ghost"
          disabled={saving.busy || conflict || text === ""}
          onClick={() => write("")}
        >
          {gt`Clear the instructions`}
        </Button>
      )}
    />
  );
}

/** A text with its own Save. What the person wrote stays whatever the save
 * answered, and also while they look elsewhere. */
function TextForm({
  name,
  hint,
  count,
  rows,
  lang,
  at,
  saving,
  saved,
  state: { text, base, dirty, conflict },
  problem,
  setDraft,
  save,
  extra,
}: Readonly<{
  name: string;
  hint: string;
  count: string;
  rows: number;
  lang?: string;
  at: string;
  saving: Saving;
  saved: string;
  state: ReturnType<typeof written>;
  problem: string | null;
  setDraft: (next: Draft | undefined) => void;
  save: () => Promise<boolean>;
  extra: (write: (text: string) => void) => ReactNode;
}>) {
  const gt = useGT();
  const ids = { hint: useId(), problem: useId() };
  const field = useRef<HTMLTextAreaElement>(null);
  // A button that has done its work goes grey: the text takes the focus.
  const write = (next: string) => {
    setDraft({ base: saved, text: next });
    field.current?.focus();
  };
  const take = (next: Draft | undefined) => {
    setDraft(next);
    field.current?.focus();
  };
  return (
    <SettingsRow title={name} description={<span id={ids.hint}>{hint}</span>}>
      <form
        className="space-y-2 pt-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.busy || !dirty || conflict || problem !== null) return;
          void save().then((done) => {
            if (done) setDraft(undefined);
            field.current?.focus();
          });
        }}
      >
        <Textarea
          ref={field}
          aria-label={name}
          aria-describedby={`${ids.hint} ${ids.problem}`}
          aria-invalid={problem !== null}
          rows={rows}
          lang={lang}
          readOnly={saving.busy}
          value={text}
          onChange={(event) => setDraft({ base, text: event.target.value })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={saving.busy || !dirty || conflict || problem !== null}
          >
            {gt`Save`}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving.busy || !dirty}
            onClick={() => take(undefined)}
          >
            {gt`Discard changes`}
          </Button>
          {extra(write)}
          <span className="ms-auto text-xs text-muted-foreground">{count}</span>
        </div>
        <div
          id={ids.problem}
          role="status"
          className="text-xs text-muted-foreground empty:hidden"
        >
          {problem !== null ? (
            <span className="text-destructive-foreground">{problem}</span>
          ) : conflict ? null : dirty && saving.said?.at !== at ? (
            gt`Unsaved changes`
          ) : (
            <SaidWords at={at} saving={saving} />
          )}
        </div>
        {conflict ? (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-warning/40 bg-warning/8 p-3 text-xs"
          >
            <p>{gt`The saved text changed elsewhere meanwhile, for example an agent added to it. Choose which one holds before you save.`}</p>
            {saved === "" ? (
              <p className="text-muted-foreground">{gt`The saved text was removed.`}</p>
            ) : (
              <Textarea
                readOnly
                size="sm"
                rows={3}
                aria-label={gt`The saved text`}
                value={saved}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => take(undefined)}
              >
                {gt`Use the saved text`}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => take({ base: saved, text })}
              >
                {gt`Keep my text`}
              </Button>
            </div>
          </div>
        ) : null}
      </form>
    </SettingsRow>
  );
}

/** In the page before its words, so that a screen reader hears them. */
function Said(props: Readonly<{ at: string; saving: Saving }>) {
  return (
    <span role="status" className="block not-empty:pt-1">
      <SaidWords {...props} />
    </span>
  );
}

function SaidWords({ at, saving }: Readonly<{ at: string; saving: Saving }>) {
  const gt = useGT();
  const { said } = saving;
  if (said?.at !== at) return null;
  if (said.refused === null) return gt`Saved. New conversations will use it.`;
  return (
    <span className="text-destructive-foreground">
      <RefusalWords refused={said.refused} />
    </span>
  );
}

function RefusalWords({ refused }: Readonly<{ refused: Refusal }>) {
  const gt = useGT();
  switch (refused.why) {
    case "stale":
      return gt`Not saved: the settings changed elsewhere meanwhile and were read again. Check them and try again.`;
    case "context":
      return gt`Not saved: the whole instructions for agents would be too long. Shorten the tone, your instructions or the notes on tools and try again.`;
    case "together":
      return gt`Not saved: the shared instructions and those for one role are too long together. Shorten one of the two texts.`;
    case "unavailable":
      return gt`Not saved: this Environment does not have these instructions.`;
    case "budget":
      return gt`Not saved: the custom tone and your instructions share one limit of ${refused.maxBytes} bytes. The tone takes ${refused.voiceBytes} and the instructions ${refused.instructionsBytes}. Shorten one of them.`;
    case "failed":
      return gt`The change could not be saved. Try again.`;
  }
}
