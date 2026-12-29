import { stepUrl } from "@lazurio/platform/shell/screen-protocol";

/** The steps of Settings, each in a tab of its own (`/step/settings?at=…`):
 * what signs in or lets something in, what lets agents do something without
 * asking, and what takes a device its way in. */
const places = ["ai", "messages", "phone", "computer", "key"] as const;
/** What is removed; its id follows after a slash. */
const removals = ["phone-remove", "key-remove", "computer-remove"] as const;

export type StepPlace =
  | Readonly<{ kind: (typeof places)[number] }>
  | Readonly<{ kind: (typeof removals)[number]; id: string }>;

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:+/=-]{0,199}$/;

export function stepPlace(at: string | null): StepPlace | null {
  const [first = "", ...rest] = (at ?? "").split("/");
  const id = rest.join("/");
  const place = places.find((each) => each === at);
  if (place !== undefined) return { kind: place };
  const removal = removals.find((each) => each === first);
  return removal !== undefined && idPattern.test(id)
    ? { kind: removal, id }
    : null;
}

export const stepHref = (
  ...[kind, id]:
    | readonly [(typeof places)[number]]
    | readonly [(typeof removals)[number], string]
): string => stepUrl("settings", id === undefined ? kind : `${kind}/${id}`);
