import { join } from "node:path";
import { writeAntigravitySkillsLocked } from "./antigravity-skills";
import {
  applyPreparationLocked,
  finalizePreparationLocked,
  resumePreparationLocked,
} from "./apply-preparation";
import { checkBuddyLocked, writeBuddyLocked } from "./buddy-folder";
import { withFolderOperationLock } from "./lock";
import type { MachineBinding } from "./machine-binding";
import { inspectOwnedDirectory } from "./owned-directory";
import {
  type FolderChangeRequest,
  prepareFolderChangeLocked,
} from "./prepare-profile-change";
import type { PresetName } from "./presets";
import { readFolderState } from "./read-state";
import { instructionSource, renderInstructionsResult } from "./render";

export type UpdateStep = "prepared" | "applied" | "finalized";

/** Whether the Folder's recorded voice and own instructions are set aside
 * because they do not fit next to this product's template (#755): computed
 * from the preferences, as the renderer decides, so every answer that leaves
 * the Folder current can report it until the person shortens the text. */
export async function personTextWithheldIn(folder: string): Promise<boolean> {
  try {
    const { preferences } = await readFolderState(join(folder, ".lazurio"));
    return renderInstructionsResult(instructionSource(preferences))
      .personTextWithheld;
  } catch {
    return false;
  }
}

const withheldNote = async (folder: string) =>
  (await personTextWithheldIn(folder))
    ? { personTextWithheld: true as const }
    : {};

export async function resumeProfileUpdate(
  folder: string,
  targetRevision: number,
) {
  await inspectOwnedDirectory(folder);
  const result = await withFolderOperationLock(
    join(folder, ".lazurio"),
    async (assertHeld) => {
      const resumed = await resumePreparationLocked(
        folder,
        targetRevision,
        assertHeld,
      );
      if (resumed.kind !== "recovered") return resumed;
      const antigravitySkills = await writeAntigravitySkillsLocked(
        folder,
        assertHeld,
      );
      return {
        ...resumed,
        ...(antigravitySkills === undefined ? {} : { antigravitySkills }),
      };
    },
  );
  return result.kind === "recovered"
    ? { ...result, ...(await withheldNote(folder)) }
    : result;
}

// One application use case for CLI/Launchpad adapters. Holds exclusion across
// planning, staging, activation and archive; never adopts a pre-existing attempt.
// This is still an explicit existing-state development API, not initialization.
export async function updateProfile(
  folder: string,
  expectedRevision: number,
  requested: unknown,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    { kind: "profile", expectedRevision, requested },
    checkpoint,
  );
}

// Records the requested selection of enabled catalog tools (decision F18)
// and, when given, the full next set of the operator's notes on them (F18
// addendum; without it the recorded notes of the tools that stay on are kept)
// and re-renders the generated Folder: the same planner, transaction, archive
// and recovery (`profile-resume`) as a profile change.
export async function updateTools(
  folder: string,
  expectedRevision: number,
  tools: unknown,
  notes: unknown = undefined,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    notes === undefined
      ? { kind: "tools", expectedRevision, tools }
      : { kind: "tools", expectedRevision, tools, notes },
    checkpoint,
  );
}

// Re-renders the generated Folder from the current handover of the same
// Machine with the recorded preset and profile: the same planner, transaction,
// archive and recovery (`profile-resume`) as a profile change. Edited or
// removed owned files are refused by path exactly as there; a binding that
// renders the same bytes from the same handover digest is `unchanged` and
// nothing is written. A rewritten handover that changes nothing else is
// recorded by its digest alone, and the answer says so, `bindingRebound:
// "handover-digest"` (issue #111). `preset`,
// when given, is the preset a changed assignment now derives, recorded with
// the new binding in the same revision (issue #107). The one correction of
// the identity, a rename of the Owner Organization under the same recorded
// id (`ownerOrganizationCorrection`), is recorded and named in the answer,
// `bindingCorrected: "owner-renamed"`. `organizationKey`, the live
// handover's `owner.organization_key`, is passed on but no longer decides.
export async function refreshFolder(
  folder: string,
  machine: MachineBinding,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
  preset: PresetName | undefined = undefined,
  organizationKey: string | undefined = undefined,
) {
  const result = await changeFolder(
    folder,
    {
      kind: "handover",
      machine,
      ...(preset === undefined ? {} : { preset }),
      ...(organizationKey === undefined ? {} : { organizationKey }),
    },
    checkpoint,
  );
  if (result.kind === "unchanged")
    return { ...result, ...(await withheldNote(folder)) };
  if (result.kind !== "updated") return result;
  return {
    kind: "refreshed" as const,
    revision: result.revision,
    ...("buddyFolder" in result && result.buddyFolder !== undefined
      ? { buddyFolder: result.buddyFolder }
      : {}),
    ...("antigravitySkills" in result && result.antigravitySkills !== undefined
      ? { antigravitySkills: result.antigravitySkills }
      : {}),
    ...(result.bindingCorrected === undefined
      ? {}
      : { bindingCorrected: result.bindingCorrected }),
    ...(result.bindingRebound === undefined
      ? {}
      : { bindingRebound: result.bindingRebound }),
    // The person's voice and own instructions did not fit next to this
    // template and are set aside whole (#755): the refresh goes through and
    // says so, for the person to shorten them in Settings.
    ...("personTextWithheld" in result && result.personTextWithheld === true
      ? { personTextWithheld: true as const }
      : {}),
  };
}

// Records the Organization settings the Launchpad applies (root decision
// 0194 point 4, decision F45) and re-renders the generated Folder with what
// they allow: the same planner, transaction, archive and recovery
// (`profile-resume`) as a profile change, at the current revision. The same
// settings are `unchanged` and nothing is written.
export async function recordOrganizationSettings(
  folder: string,
  settings: unknown,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    { kind: "organization-settings", settings },
    checkpoint,
  );
}

// Records the person's choice of their ChatGPT account's apps (decision
// F42's addendum of 2026-10-27) and re-renders the generated Folder with what
// it allows: the same planner, transaction, archive and recovery
// (`profile-resume`) as a profile change. Refused where an Organization
// governs (`organization-governed`); the same choice is `unchanged`.
export async function updateChatgptApps(
  folder: string,
  expectedRevision: number,
  allowed: boolean,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    { kind: "chatgpt-apps", expectedRevision, allowed },
    checkpoint,
  );
}

// Records the person's own instructions for agents (root decision 0233,
// decision F14's addendum of 2026-11-06) and re-renders the generated Folder
// with their section: the same planner, transaction, archive and recovery
// (`profile-resume`) as a profile change, never `drift`. `edit` is
// `{ text }`, the whole next text or null to remove them, and with
// `for: "chat" | "buddy"` the text of that role alone (#1710); nothing else
// of the Folder can change through it. Refused where a person has none
// (`own-instructions-unavailable`) and where the text does not fit next to
// the voice (`person-text-too-large`); the same text is `unchanged`.
// A role's text is also refused where Buddy has no folder
// (`role-instructions-unavailable`), and either text where the shared and a
// role's no longer fit together (`role-instructions-too-large`).
export async function updateOwnInstructions(
  folder: string,
  expectedRevision: number,
  edit: unknown,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    { kind: "own-instructions", expectedRevision, edit },
    checkpoint,
  );
}

// Records whether agents ask the person before they send a message to people
// (root decision 0233's addendum of 2026-12-24) and re-renders the generated
// Folder and Buddy's: the same planner, transaction, archive and recovery
// (`profile-resume`) as a profile change. Settings alone calls it: turning
// the approval off is the person's standing consent, and `lazurio folder
// instructions message-approval` only reads it.
export async function updateMessageApproval(
  folder: string,
  expectedRevision: number,
  required: boolean,
  checkpoint: (step: UpdateStep) => Promise<void> = async () => {},
) {
  return changeFolder(
    folder,
    { kind: "message-approval", expectedRevision, required },
    checkpoint,
  );
}

async function changeFolder(
  folder: string,
  request: FolderChangeRequest,
  checkpoint: (step: UpdateStep) => Promise<void>,
) {
  await inspectOwnedDirectory(folder);
  return withFolderOperationLock(
    join(folder, ".lazurio"),
    async (assertHeld) => {
      // Buddy GEN4's folder can take the instructions of the Folder this
      // change leads to, or nothing changes (`checkBuddyLocked`).
      await checkBuddyLocked(
        folder,
        request.kind === "handover"
          ? request.machine
          : (await readFolderState(join(folder, ".lazurio"))).preferences
              .machine,
      );
      const prepared = await prepareFolderChangeLocked(
        folder,
        request,
        assertHeld,
      );
      // Buddy's Lazurio layer and Antigravity's global skills are written
      // after every change of the Folder and also when nothing else changed,
      // never after a refusal (`buddy-layer.ts`, `antigravity-skills.ts`).
      if (prepared.kind === "unchanged") {
        const buddy = await writeBuddyLocked(folder, assertHeld);
        const antigravitySkills = await writeAntigravitySkillsLocked(
          folder,
          assertHeld,
        );
        return {
          ...prepared,
          ...(buddy === undefined ? {} : { buddyFolder: buddy }),
          ...(antigravitySkills === undefined ? {} : { antigravitySkills }),
        };
      }
      if (prepared.kind !== "prepared") return prepared;
      await checkpoint("prepared");
      const applied = await applyPreparationLocked(folder, assertHeld);
      if (applied.revision !== prepared.nextRevision)
        throw new Error("Profile transaction revision changed");
      await checkpoint("applied");
      await finalizePreparationLocked(folder, applied.revision, assertHeld);
      await checkpoint("finalized");
      // Buddy GEN4's folder and Antigravity's global skills, after the change:
      // a write that fails here is reported, never thrown, so the change and
      // its entry stand and the Launchpad follows them; the next refresh
      // writes them again.
      const buddy = await writeBuddyLocked(folder, assertHeld);
      const antigravitySkills = await writeAntigravitySkillsLocked(
        folder,
        assertHeld,
      );
      await assertHeld();
      return {
        kind: "updated" as const,
        revision: applied.revision,
        ...(buddy === undefined ? {} : { buddyFolder: buddy }),
        ...(antigravitySkills === undefined ? {} : { antigravitySkills }),
        ...(prepared.bindingCorrected === undefined
          ? {}
          : { bindingCorrected: prepared.bindingCorrected }),
        ...(prepared.bindingRebound === undefined
          ? {}
          : { bindingRebound: prepared.bindingRebound }),
        ...("personTextWithheld" in prepared &&
        prepared.personTextWithheld === true
          ? { personTextWithheld: true as const }
          : {}),
      };
    },
  );
}
