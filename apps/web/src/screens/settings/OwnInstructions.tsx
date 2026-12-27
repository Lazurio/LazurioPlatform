import {
  type InstructionRole,
  ownInstructionsNotice,
} from "@lazurio/platform/folder/own-instructions";
import {
  type OwnInstructionsView,
  parseOwnInstructionsView,
} from "@lazurio/platform/launchpad/own-instructions-view";
import { useGT } from "gt-react";
import { SettingsSection } from "~/components/settings/settingsLayout";
import { instructionForms, instructionsCheck } from "./agentsView";
import { useLanguage } from "./environmentAtoms";
import type { Saving } from "./saving";
import { TextForm, useText } from "./TextForm";

/** The person's own instructions for agents: the shared text and, where there
 * are two roles, one for each. Drawn in Settings and in Apps alike; nothing
 * where the Environment keeps none. */
export function OwnInstructions({ saving }: Readonly<{ saving: Saving }>) {
  const gt = useGT();
  const locale = useLanguage();
  const { ownInstructions } = saving.profile;
  const forms = instructionForms
    .map((role) => parseOwnInstructionsView(ownInstructions, role))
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
              saving={saving}
            />
          ),
      )}
    </SettingsSection>
  );
}

function Instructions({
  view,
  saving,
}: Readonly<{ view: OwnInstructionsView; saving: Saving }>) {
  const gt = useGT();
  const { role, maxBytes } = view;
  const at = `own:${role ?? "shared"}`;
  const text = useText(saving, at, view.text);
  const { bytes, shared, problem } = instructionsCheck(view, text.text);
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
      text={text}
      problem={text.dirty && problem !== null ? problems[problem] : null}
      save={() =>
        text.save("/api/own-instructions/update", {
          text: text.text === "" ? null : text.text,
          ...(role === undefined ? {} : { for: role }),
        })
      }
      preset={{ text: "", label: gt`Clear the instructions` }}
    />
  );
}
