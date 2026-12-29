import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import type { CardView } from "@lazurio/platform/launchpad/update-view";

// Pure rules of Lazurio's own version in Settings. What an update comes to
// and its words are the Launchpad's one card (update-view.ts); here is only
// what that card does not say: that all is well, and when a Launchpad that
// does not answer is no news.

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

/** How long a Launchpad may be silent while it is being updated: its restart
 * takes seconds and has half a minute to succeed. */
export const silentForMs = 2 * 60_000;

/** Whether an update may be restarting the Launchpad now: the last it said is
 * that one is under way, and it has not been silent for long since. True
 * before the first question fails, for any of them may meet the restart
 * first. */
export const restarts = (
  card: CardView | null,
  silentSince: number | null,
  now: number,
): boolean =>
  card?.progress === true &&
  (silentSince === null || now - silentSince < silentForMs);
