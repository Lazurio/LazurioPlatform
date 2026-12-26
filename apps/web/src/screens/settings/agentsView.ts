import {
  type InstructionRole,
  type OwnInstructionsProblem,
  ownInstructionsProblem,
} from "@lazurio/platform/folder/own-instructions";
import {
  draftBytes,
  type OwnInstructionsView,
  utf8Bytes,
} from "@lazurio/platform/launchpad/own-instructions-view";
import type { VoiceView } from "@lazurio/platform/launchpad/voice-panel";
import type { Answer } from "./readings";

// Pure rules of „Komunikace agentů“: a text being written against the saved
// one, and what a save answered.

/** A text the person is writing: `base` is the saved text it was started
 * from. */
export type Draft = Readonly<{ base: string; text: string }>;

/** What a form shows of a draft. The saved text can change while the person
 * writes, in another tab or by an agent's own hand; the draft is then in
 * `conflict` and is not saved before the person chooses, so a save never
 * replaces a text they have not seen. */
export function written(
  saved: string,
  draft: Draft | undefined,
): Readonly<{ text: string; base: string; dirty: boolean; conflict: boolean }> {
  if (draft === undefined || draft.text === saved || draft.text === draft.base)
    return { text: saved, base: saved, dirty: false, conflict: false };
  return { ...draft, dirty: true, conflict: draft.base !== saved };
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
