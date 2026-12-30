import {
  type FolderProfile,
  parseFolderProfile,
} from "@lazurio/platform/folder/profile";
import type { MachineView } from "@lazurio/platform/launchpad/machine-view";
import {
  type VoiceView,
  voiceForEditor,
} from "@lazurio/platform/launchpad/voice-panel";

/** What `POST /api/profile` says of this Environment that Settings show. */
export type Profile = Readonly<{
  /** The revision a change has to name. */
  revision: number;
  profile: FolderProfile;
  /** The Environment's preset, which says whether it has first steps. */
  preset: string | null;
  /** The Environment's technical name; null where none is recorded. */
  machine: string | null;
  /** Its record, whole, as the Launchpad's own rules take it. */
  binding: MachineView | null;
  voice: VoiceView;
  /** The person's own instructions, for `parseOwnInstructionsView` and
   * `parseMessageApproval`. */
  ownInstructions: unknown;
}>;

type Data = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Data =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseProfile(value: unknown): Profile | null {
  if (!isRecord(value) || !isRecord(value.voice)) return null;
  const { revision, voice, machine, preset } = value;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    (voice.locale !== "cs" && voice.locale !== "en") ||
    (voice.mode !== "default" && voice.mode !== "custom") ||
    typeof voice.text !== "string" ||
    typeof voice.defaultText !== "string" ||
    typeof voice.maxBytes !== "number"
  )
    return null;
  try {
    return {
      revision,
      profile: parseFolderProfile(value.profile),
      preset:
        isRecord(preset) && typeof preset.name === "string"
          ? preset.name
          : null,
      machine:
        isRecord(machine) && typeof machine.name === "string"
          ? machine.name
          : null,
      binding:
        isRecord(machine) && isRecord(machine.owner)
          ? (machine as MachineView)
          : null,
      voice: voiceForEditor({
        locale: voice.locale,
        mode: voice.mode,
        text: voice.text,
        defaultText: voice.defaultText,
        maxBytes: voice.maxBytes,
      }),
      ownInstructions: value.ownInstructions,
    };
  } catch {
    return null;
  }
}
