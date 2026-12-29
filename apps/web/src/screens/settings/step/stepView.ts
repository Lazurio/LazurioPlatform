import { stepUrl } from "@lazurio/platform/shell/screen-protocol";

/** The steps of Settings, each in a tab of its own (`/step/settings?at=…`):
 * what signs in, and what lets agents do something without asking. */
const places = ["ai", "messages"] as const;
export type StepPlace = (typeof places)[number];

export const stepPlace = (at: string | null): StepPlace | null =>
  places.find((place) => place === at) ?? null;

export const stepHref = (place: StepPlace): string =>
  stepUrl("settings", place);
