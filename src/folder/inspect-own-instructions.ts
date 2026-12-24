import { join } from "node:path";
import { withFolderReadLock } from "./lock";
import {
  type InstructionRole,
  instructionRoles,
  joinedInstructions,
  maxOwnInstructionsBytes,
  ownInstructionsAllowed,
  ownInstructionsOfOrganization,
  roleInstructionsAllowed,
} from "./own-instructions";
import { inspectOwnedDirectory } from "./owned-directory";
import { readFolderState } from "./read-state";
import type { FolderPreferences } from "./state";

/** The text for one role: its size alone, and joined with the shared text as
 * the role's AGENTS.md holds it, which is what the bound counts. */
export type RoleOwnInstructions = Readonly<{
  text: string;
  bytes: number;
  totalBytes: number;
  undone?: readonly string[];
}>;

/** The person's own instructions as recorded preferences state them: what
 * `lazurio folder instructions show` and the Launchpad's Settings read. */
export function ownInstructionsOf(
  preferences: Pick<
    FolderPreferences,
    | "preset"
    | "machine"
    | "customInstructions"
    | "undoneOwnInstructions"
    | "roleInstructions"
  >,
) {
  const preset = preferences.preset.name;
  const text = preferences.customInstructions;
  const size = (value: string) => new TextEncoder().encode(value).length;
  const rolesAllowed = roleInstructionsAllowed(preset, preferences.machine);
  const roles = Object.freeze(
    Object.fromEntries(
      instructionRoles.map((role) => {
        const recorded = preferences.roleInstructions?.[role];
        const own = recorded?.text ?? "";
        return [
          role,
          Object.freeze({
            text: own,
            bytes: size(own),
            totalBytes: size(joinedInstructions(text, own)),
            ...(recorded?.undone === undefined
              ? {}
              : { undone: recorded.undone }),
          }),
        ] as const;
      }),
    ) as Record<InstructionRole, RoleOwnInstructions>,
  );
  return Object.freeze({
    /** Whether this Environment has own instructions at all; a text
     * recorded where it does not is kept and renders nothing. */
    allowed: ownInstructionsAllowed(preset, preferences.machine),
    /** A Work Environment: they belong to the Organization with the
     * Environment and its Admins may read them. */
    ofOrganization: ownInstructionsOfOrganization(preset),
    text,
    bytes: size(text),
    maxBytes: maxOwnInstructionsBytes,
    /** Lines that left the text, which an agent does not save again on its
     * own (#1477). */
    ...(preferences.undoneOwnInstructions === undefined
      ? {}
      : { undone: preferences.undoneOwnInstructions }),
    /** Whether a text for one role can be saved here (#1710). */
    rolesAllowed,
    /** Each role's own text, beside the shared one above; absent where there
     * is one role only and no such text is recorded. */
    ...(rolesAllowed || preferences.roleInstructions !== undefined
      ? { roles }
      : {}),
  });
}

// The person's own instructions for agents as one Folder records them (root
// decision 0233): the read-only twin of `updateOwnInstructions`, as
// `readFolderTools` is of `updateTools`. Under the common lock; nothing is
// written but the ephemeral lock.
export async function readFolderOwnInstructions(folder: string) {
  await inspectOwnedDirectory(folder);
  const stateDirectory = join(folder, ".lazurio");
  return withFolderReadLock(stateDirectory, async () => {
    const { preferences } = await readFolderState(stateDirectory);
    return Object.freeze({
      revision: preferences.revision,
      locale: preferences.profile.locale,
      ...ownInstructionsOf(preferences),
    });
  });
}
