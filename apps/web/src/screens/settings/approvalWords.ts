import { useGT } from "gt-react";
import type { Approval } from "./agentsView";

/** Whether agents wait for the person before they send a message, in words:
 * the same in Settings and on the step that changes it. */
export function useApprovalWords() {
  const gt = useGT();
  return ({ required, held, buddy }: Approval) => {
    const state = required
      ? gt`On: before an agent sends someone a message for you, it shows you the wording and waits for your approval.`
      : held
        ? gt`Off, but not in effect yet: the whole instructions for agents are too long, so agents still wait for your approval. Shorten your own instructions, the tone or the notes on tools.`
        : gt`Off: agents may send messages to people without asking. This allows no merge, form, payment or access, and a stricter rule of the Organization comes first.`;
    return buddy ? `${state} ${gt`The same holds for Buddy.`}` : state;
  };
}
