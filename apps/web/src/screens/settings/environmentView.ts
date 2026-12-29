import type { BuddyReading } from "@lazurio/platform/launchpad/buddy-view";
import {
  environmentFacts,
  type Fact,
} from "@lazurio/platform/launchpad/machine-view";
import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import type { Profile } from "./profileView";

/** What support asks for, as the Launchpad says it; nothing of a record it
 * does not know. */
export function supportFacts(
  { preset, binding }: Pick<Profile, "preset" | "binding">,
  copy: Readonly<Record<MessageKey, string>>,
): readonly Fact[] {
  try {
    return environmentFacts(
      {
        preset: preset ?? "",
        machine: binding,
        organization: () => null,
        team: null,
      },
      copy,
    ).support;
  } catch {
    return [];
  }
}

export type BuddyState = "available" | "not-running" | "unknown" | "none";

/** Whether Buddy answers here: the Environment's own, else the person's,
 * whom the account names. Without the account nobody knows of him. */
export function buddyState(
  own: BuddyReading | null,
  account: Readonly<{ read: boolean; buddy: boolean }>,
): BuddyState {
  if (own === null)
    return account.buddy ? "available" : account.read ? "none" : "unknown";
  if (own.state === "works") return "available";
  return own.reason === "not-running" ? "not-running" : "unknown";
}
