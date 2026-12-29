import {
  type InstructionRole,
  type OwnInstructionsProblem,
  ownInstructionsProblem,
} from "@lazurio/platform/folder/own-instructions";
import {
  messageApprovalHeld,
  parseMessageApproval,
} from "@lazurio/platform/launchpad/message-approval-panel";
import {
  draftBytes,
  type OwnInstructionsView,
  parseOwnInstructionsView,
  utf8Bytes,
} from "@lazurio/platform/launchpad/own-instructions-view";
import type { VoiceView } from "@lazurio/platform/launchpad/voice-panel";
import type { Answer } from "./readings";

// Pure rules of „Komunikace agentů“: whether a text can be saved, and what a
// save answered.

/** Whether agents wait for the person before they send a message. `held`:
 * turned off, and not in effect yet; `buddy`: he has a folder of his own
 * here, so it holds for him too. */
export type Approval = Readonly<{
  required: boolean;
  held: boolean;
  buddy: boolean;
}>;

/** What the profile says of it; null where the Environment has no such
 * setting. */
export function approvalOf(ownInstructions: unknown): Approval | null {
  const required = parseMessageApproval(ownInstructions);
  return required === null
    ? null
    : {
        required,
        held: messageApprovalHeld(ownInstructions),
        buddy: parseOwnInstructionsView(ownInstructions)?.rolesAllowed === true,
      };
}

export type VoiceProblem = "blank" | "too-long" | "not-plain-text";

/** Why a tone cannot be saved as it is, by the bounds the save itself has. */
export function voiceProblem(
  text: string,
  { maxBytes }: Pick<VoiceView, "maxBytes">,
): VoiceProblem | null {
  if (text.trim() === "") return "blank";
  if (utf8Bytes(text) > maxBytes) return "too-long";
  // The bound of the instructions is another one; the characters are not.
  return ownInstructionsProblem(text) === "not-plain-text"
    ? "not-plain-text"
    : null;
}

/** How long a draft of the instructions is, as their bound counts it, and
 * why it cannot be saved as it is. An empty one is saved as a removal. */
export function instructionsCheck(
  saved: OwnInstructionsView,
  text: string,
): Readonly<{
  bytes: number;
  /** The count holds another text too, which shares the bound. */
  shared: boolean;
  problem: Exclude<OwnInstructionsProblem, "not-text"> | "together" | null;
}> {
  const bytes = draftBytes({ saved, text, conflict: null });
  const found = ownInstructionsProblem(text);
  const alone = utf8Bytes(text);
  return {
    bytes,
    shared: bytes > alone,
    problem:
      alone > saved.maxBytes
        ? "too-long"
        : text !== "" && bytes > saved.maxBytes
          ? "together"
          : found === "not-text"
            ? null
            : found,
  };
}

/** Why a change was not saved. The sizes are those of the refusal. */
export type Refusal = Readonly<
  | { why: "stale" | "context" | "unavailable" | "together" | "failed" }
  | {
      why: "budget";
      voiceBytes: number;
      instructionsBytes: number;
      maxBytes: number;
    }
>;

/** What a save answered; null is a save that went through. No answer at all
 * is `failed`. */
export function refusal(answer: Answer | null): Refusal | null {
  const value = (
    typeof answer?.value === "object" && answer.value !== null
      ? answer.value
      : {}
  ) as Readonly<Record<string, unknown>>;
  if (
    answer?.ok === true &&
    (value.kind === "updated" || value.kind === "unchanged")
  )
    return null;
  switch (value.reason) {
    case "stale-revision":
      return { why: "stale" };
    case "voice-context-too-large":
      return { why: "context" };
    case "role-instructions-too-large":
      return { why: "together" };
    case "own-instructions-unavailable":
    case "role-instructions-unavailable":
      return { why: "unavailable" };
    case "person-text-too-large": {
      const { voiceBytes, instructionsBytes, maxBytes } = value;
      if (
        typeof voiceBytes === "number" &&
        typeof instructionsBytes === "number" &&
        typeof maxBytes === "number"
      )
        return { why: "budget", voiceBytes, instructionsBytes, maxBytes };
    }
  }
  return { why: "failed" };
}

/** The forms of the person's instructions: the shared one, and one for each
 * role an agent has here. */
export const instructionForms: readonly (InstructionRole | undefined)[] = [
  undefined,
  "buddy",
  "chat",
];
