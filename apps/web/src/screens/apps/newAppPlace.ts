import type { NewModuleOffer } from "@lazurio/platform/launchpad/apps-view";

// Where New app is in the screen Apps.

/** `new/<target>` is the choice of the way, `new/<target>/describe` the
 * person's own words and `new/<target>/template/<id>` one template. */
export type NewAppPlace = Readonly<{
  target: string;
  step: "way" | "describe" | "template";
  template: string | null;
}>;

/** The personal space in a place. No GitHub login has this character. */
const personal = "~";

/** Whom an offer is for, as its places name it. */
export const targetOf = (offer: NewModuleOffer): string =>
  offer.variant === "personal" ? personal : offer.organization;

export const newAppAt = (target: string, ...step: readonly string[]): string =>
  ["new", target, ...step].join("/");

/** What a place of New app shows; null for none of them. */
export function newAppPlace(at: string): NewAppPlace | null {
  const [name, target = "", step, template, ...more] = at.split("/");
  if (name !== "new" || target === "" || more.length > 0) return null;
  if (step === undefined) return { target, step: "way", template: null };
  if (step === "describe" && template === undefined)
    return { target, step, template: null };
  return step === "template" && template !== undefined && template !== ""
    ? { target, step, template }
    : null;
}
