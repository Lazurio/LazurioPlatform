import type { NewModuleOffer } from "@lazurio/platform/launchpad/apps-view";
import {
  type AdoptionSeed,
  adoptionPrompt,
  adoptionRequestPrompt,
  type MarketplaceOffer,
  personalModuleOf,
} from "@lazurio/platform/launchpad/marketplace";
import {
  newModuleDescription,
  newModuleDescriptionLength,
} from "@lazurio/platform/launchpad/new-module-view";
import { fill } from "@lazurio/platform/launchpad/update-view";
import { searchable } from "../files/filesView";
import type { AppsGroup, Copy } from "./appsView";
import { targetOf } from "./newAppPlace";

// Pure rules of New app: whom it is for and which of the Launchpad's briefs
// it hands to Chat. Who may start an application, and every word of a brief,
// is the Launchpad's (apps-view.ts, new-module-view.ts and marketplace.ts of
// src/launchpad).

/** The group a new application goes to, with what the person may do there;
 * without a target, the first one that takes any. */
export function offering(
  groups: readonly AppsGroup[],
  target: string | null,
): Readonly<{ group: AppsGroup; offer: NewModuleOffer }> | null {
  for (const group of groups)
    if (
      group.offer !== null &&
      (target === null ||
        targetOf(group.offer).toLowerCase() === target.toLowerCase())
    )
      return { group, offer: group.offer };
  return null;
}

/** Why a description cannot be handed over: nothing in it, or more than a
 * brief takes, which would go out without it. */
export function descriptionProblem(text: string): "empty" | "long" | null {
  if (text.trim() === "") return "empty";
  return newModuleDescription(text) === null ? "long" : null;
}
export const descriptionLength = newModuleDescriptionLength;

/** The same person over a template: an Organization Owner takes one over, so
 * whoever may found only a private application asks for it. */
export function overTemplate<
  To extends Readonly<{ group: AppsGroup; offer: NewModuleOffer }>,
>(to: To): To {
  return to.offer.variant === "private"
    ? {
        ...to,
        offer: { ...to.offer, id: "new-module-request", variant: "member" },
      }
    : to;
}

/** The brief that adds a template where the offer is for; null where it
 * cannot be added there. Anyone but an Owner asks the Organization Admin. */
export function templateBrief(
  template: MarketplaceOffer,
  seed: AdoptionSeed,
  { group, offer }: Readonly<{ group: AppsGroup; offer: NewModuleOffer }>,
  copy: Copy,
  locale: "cs" | "en",
): string | null {
  if (offer.variant === "personal")
    return adoptionPrompt(
      template,
      seed,
      { kind: "personal", login: offer.organization },
      copy,
      locale,
    );
  const slug = group.group?.organization.organization ?? null;
  if (slug === null) return null;
  const organization = {
    name: offer.name ?? offer.organization,
    login: offer.organization,
    slug,
  };
  return offer.variant === "admin"
    ? adoptionPrompt(template, seed, organization, copy, locale)
    : adoptionRequestPrompt(template, seed, organization, copy, locale);
}

/** What follows once the template's brief is sent, and whether its module
 * is there already. */
export function templateWords(
  template: MarketplaceOffer,
  { group, offer }: Readonly<{ group: AppsGroup; offer: NewModuleOffer }>,
  copy: Copy,
  locale: "cs" | "en",
): Readonly<{ what: string; taken: string | null }> {
  const own = offer.variant === "personal";
  const module = own ? personalModuleOf(template) : template.module;
  const values = {
    title: template.title[locale],
    name: offer.name ?? offer.organization,
    module,
  };
  return {
    what: fill(
      own
        ? copy.marketWhatPersonal
        : offer.variant === "admin"
          ? copy.marketWhat
          : copy.marketRequestWhat,
      values,
    ),
    taken:
      group.group?.organization.modules.some(
        (each) => each.module === module,
      ) === true
        ? fill(own ? copy.marketTakenPersonal : copy.marketTaken, values)
        : null,
  };
}

/** The templates with every word of the search in their name, their summary
 * or their id. */
export function templatesFound(
  offers: readonly MarketplaceOffer[],
  search: string,
  locale: "cs" | "en",
): readonly MarketplaceOffer[] {
  const words = searchable(search).split(/\s+/).filter(Boolean);
  return offers.filter(({ id, title, summary }) => {
    const text = searchable(`${title[locale]} ${summary[locale]} ${id}`);
    return words.every((word) => text.includes(word));
  });
}
