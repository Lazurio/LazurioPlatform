import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import type { CardView } from "@lazurio/platform/launchpad/update-view";

// A pure rule of Lazurio's own version in Settings. What an update comes to
// and its words are the Launchpad's one card (update-view.ts); here is only
// what that card does not say: that all is well, and how well that is known.

/** What is said of the version where no update is offered, under way or
 * failed. */
export type Standing =
  | "checking"
  | "check-failed"
  | "stale"
  | "unchecked"
  | "current";

/** Null where the card itself says how it stands. */
export function standing(
  status: PillStatus,
  card: CardView | null,
): Standing | null {
  if (card !== null && card.state !== "check") return null;
  if (card !== null) return "check-failed";
  if (status.stale) return "stale";
  if (status.checkedAt !== null) return "current";
  return status.state === "checking" ? "checking" : "unchecked";
}
