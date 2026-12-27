import type { BuddyReading } from "@lazurio/platform/launchpad/buddy-view";
import type {
  ContentItem,
  ContentJob,
  ContentList,
} from "@lazurio/platform/launchpad/content-client";
import { contentView } from "@lazurio/platform/launchpad/content-view";
import type { GithubFact } from "@lazurio/platform/launchpad/first-run";
import type { MessageKey } from "@lazurio/platform/launchpad/messages";

/** Where one item of the Environment's content stands, by the Launchpad's
 * own rule (`contentView`), under the names of the words it chooses from. */
const contentWords = {
  contentPresent: "present",
  contentRunning: "running",
  contentWaiting: "waiting",
  /** GitHub's limit stopped it, and it goes on by itself once that ends. */
  contentLimitWaiting: "limit",
  contentStopped: "stopped",
  contentBlocked: "blocked",
  contentAbsent: "absent",
} as const satisfies Partial<Record<MessageKey, string>>;

export type ContentState =
  | (typeof contentWords)[keyof typeof contentWords]
  /** It is here, but its documents disagree, so its Applications do not
   * run. */
  | "conflict";

export const contentStates = (
  list: ContentList,
  job: ContentJob | null,
  github: GithubFact,
): readonly Readonly<{ item: ContentItem; state: ContentState }>[] =>
  contentView(
    list,
    job,
    // Of the row only its status is read, which is always one of these.
    contentWords as Partial<Record<MessageKey, string>> as Readonly<
      Record<MessageKey, string>
    >,
    { github },
  ).rows.map(({ item, status }) => ({
    item,
    state:
      item.state === "present" && item.reason === "organization-conflict"
        ? "conflict"
        : (status as ContentState),
  }));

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
