import type { BuddyReading } from "@lazurio/platform/launchpad/buddy-view";
import {
  type ContentItem,
  type ContentJob,
  type ContentList,
  refersTo,
} from "@lazurio/platform/launchpad/content-client";
import {
  contentFact,
  jobStops,
} from "@lazurio/platform/launchpad/content-view";

/** Where one item of the Environment's content stands. */
export type ContentState =
  | "present"
  /** It is here, but its documents disagree, so its Applications do not
   * run. */
  | "conflict"
  | "running"
  | "waiting"
  | "stopped"
  | "blocked"
  | "absent";

export function contentStates(
  list: ContentList,
  job: ContentJob | null,
): readonly Readonly<{ item: ContentItem; state: ContentState }>[] {
  const fact = contentFact(list, job);
  const stops = job === null ? [] : jobStops(job);
  const stateOf = (item: ContentItem): ContentState => {
    if (item.state === "present")
      return item.reason === "organization-conflict" ? "conflict" : "present";
    if (
      stops.some((stop) => refersTo(stop.item, item)) ||
      (fact.state === "failed" && fact.item === item)
    )
      return "stopped";
    if (job?.state === "running")
      return job.steps.some((step) => refersTo(step.item, item))
        ? "running"
        : "waiting";
    return item.state;
  };
  return list.items.map((item) => ({ item, state: stateOf(item) }));
}

export type BuddyState = "available" | "not-running" | "unknown" | "none";

/** Whether Buddy answers here: the Environment's own, else the person's,
 * whom the account names. */
export function buddyState(
  own: BuddyReading | null,
  account: boolean,
): BuddyState {
  if (own === null) return account ? "available" : "none";
  if (own.state === "works") return "available";
  return own.reason === "not-running" ? "not-running" : "unknown";
}
