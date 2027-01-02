import { resolve } from "node:path";
import type { Catalog, CatalogOrganization } from "../organizations/catalog";
import type { PersonalspaceHolder } from "../organizations/personalspace";
import {
  newModulePrompt,
  newModuleRequestPrompt,
  newPersonalModulePrompt,
  newPrivateModulePrompt,
} from "./apps-view";
import { organizationName } from "./catalog-view";
import { type PrepareTarget, preparePrompt } from "./content-view";
import {
  type AdoptionPromptId,
  type AdoptionRequestPromptId,
  adoptionOf,
  adoptionPrompt,
  adoptionRequestOf,
  adoptionRequestPrompt,
  type MarketplaceCatalog,
  type MarketplaceLocale,
} from "./marketplace";
import type { MessageKey } from "./messages";
import type { OrganizationRole } from "./organization-owner";

type Copy = Readonly<Record<MessageKey, string>>;

// The prepared prompts a link may open in Chat (`GET /.lazurio/prompts/<id>
// ?org=<login>`, Lazurio/t3code#35). A link carries only a prompt's id and a
// GitHub login, never text: the T3 Code fork fetches the text from its own
// origin, where the gateway proxies `/.lazurio/*` to this Launchpad behind
// the same admission as every read, and puts it in a new thread's composer
// without sending it. Each prompt names who may get it; anyone else, and
// every id or Organization this Launchpad does not know, gets the same 404,
// so the answer never says more than the page already showed.
//
// Two scopes. An Organization's prompt ("+ Nový modul") names one
// Organization of the Folder by its login; like every prompt it opens in the
// Lazurio Folder's root (root decision 0189), where the Folder's skills are
// found (F36 addendum of 2026-10-14), and its text names the Organization. The
// Folder's prompt `prepare-content` ("Vyřešit v Chatu", root decision 0188)
// is about this Environment's content, which may not be here yet, so it
// opens in the Lazurio Folder's root; its `org`, when the link carries one,
// is the login of the content that stopped (the Organization, or the person
// for the Personalspace), and the text comes from the last installation the
// content routes report. The personal space's prompt `new-personal-module`
// ("+ Nový modul" there, root decision 0185's addendum of 2026-10-13) opens
// in the Folder's root too (root decision 0189): its `org` is the login of
// the person who holds the Personalspace.

export const promptSchema = "lazurio.prompt.v1";

/** Who may get a prompt. `organization-owner`: only where this Environment's
 * GitHub identity is an Organization Owner, GitHub's own live answer
 * (organization-owner.ts), the same rule as the "+ Nový modul" tile; a Team
 * Environment never is. `organization-member`: only where it is an active
 * Organization Member and no Organization Owner, by the same answer, the
 * rule of the muted tile; an Organization Owner founds the module, and a Team Environment is
 * neither. `organization-founder`: such a Member where the Organization offers
 * its Members to found private modules. `environment-operator`: the person behind this
 * Environment's admission, only where its preset has the onboarding
 * (first-run.ts `hasOnboarding`): the person a personal or work Environment
 * or a computer signs in to GitHub as, and the responsible user of an
 * Automated Environment (decision F27's addendum of 2026-10-30); never a
 * Team one. `personalspace-holder`: only where this
 * Environment's GitHub account holds the Folder's Personalspace (the holder
 * decision of #186: its own, private `<login>/<login>_GEN3`, and on a
 * personal Remote Environment the handover's Owner), and the link's `org` is
 * that account's login, letter case ignored. */
export type PromptAudience =
  | "organization-owner"
  | "organization-member"
  | "organization-founder"
  | "environment-operator"
  | "personalspace-holder";

const prompts = {
  // "+ Nový modul" (decision F36 addendum of 2026-10-04): the wireframe's
  // brief for founding a module with an agent.
  "new-module": { who: "organization-owner", scope: "organization" },
  // An Organization Member's "+ Nový modul" (F36 addendum of 2026-11-05): the Organization Admin founds
  // the module, so the agent prepares a request with the skill
  // `admin-request`. It asks; it founds nothing.
  "new-module-request": { who: "organization-member", scope: "organization" },
  // The same Member's "+ Nový modul" where the Organization lets its Members
  // found private modules (F36 addendum of 2027-01-02): the agent founds it
  // with `lazurio module create <Organization>/<slug> --private`.
  "new-private-module": { who: "organization-founder", scope: "organization" },
  // "Vyřešit v Chatu" when preparing the content stopped (root decision
  // 0188): the wireframe's `preparePrompt`.
  "prepare-content": { who: "environment-operator", scope: "folder" },
  // "+ Nový modul" in the personal space (root decision 0185's addendum of
  // 2026-10-13): the wireframe's `newPersonalModulePrompt`, founding the
  // person's own module with `lazurio module create personalspace/<slug>`
  // (decision F52).
  "new-personal-module": { who: "personalspace-holder", scope: "folder" },
} as const satisfies Readonly<
  Record<
    string,
    Readonly<{ who: PromptAudience; scope: "organization" | "folder" }>
  >
>;

export type PromptId = keyof typeof prompts;

/** The prompts about one Organization of the Folder. */
export type OrganizationPromptId = {
  [Id in PromptId]: (typeof prompts)[Id]["scope"] extends "organization"
    ? Id
    : never;
}[PromptId];

export const isPromptId = (id: string): id is PromptId =>
  Object.hasOwn(prompts, id);

/** Who may get the prompt `id`. */
export const promptAudience = (id: PromptId): PromptAudience => prompts[id].who;

/** Whether the prompt `id` is about one Organization or the Folder. */
export const promptScope = (id: PromptId): "organization" | "folder" =>
  prompts[id].scope;

export const isOrganizationPrompt = (
  id: PromptId,
): id is OrganizationPromptId => prompts[id].scope === "organization";

/** Whether GitHub's live answer `role` lets this identity get a prompt of an
 * Organization's audience; no role gets none. `founds`: whether the
 * Organization offers its Members to found private modules
 * (`checkoutOffersFounding`). */
export const audienceAdmits = (
  audience: PromptAudience,
  role: OrganizationRole | null,
  founds = false,
): boolean =>
  (audience === "organization-owner" && role === "admin") ||
  (audience === "organization-member" && role === "member") ||
  (audience === "organization-founder" && role === "member" && founds);

/** The answer of the route, and what the fork accepts. */
export type PromptDocument = Readonly<{
  schema: typeof promptSchema;
  /** The id it was asked by: a prompt's, a brief's (prompt-briefs.ts) or an
   * adoption's. */
  id: PromptId | AdoptionPromptId | AdoptionRequestPromptId | (string & {});
  text: string;
  /** Where Chat opens the new thread, absolute: the Lazurio Folder's root,
   * for an Organization's prompt too (root decision 0189); the text names
   * the Organization. */
  cwd: string;
}>;

const githubLogin = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/** An Organization of the Folder whose manifest binds a GitHub login. */
export type BoundOrganization = CatalogOrganization & { forgeLogin: string };

/** The one Organization of the Folder bound to a GitHub login (compared
 * case-insensitively, as GitHub does), or null: a malformed login, none, or
 * more than one candidate bound to it. The Personalspace group is never one. */
export function promptOrganization(
  catalog: Catalog,
  login: string,
): BoundOrganization | null {
  if (!githubLogin.test(login)) return null;
  const key = login.toLowerCase();
  const bound = catalog.organizations.filter(
    (organization) => organization.forgeLogin?.toLowerCase() === key,
  );
  const [organization] = bound;
  return bound.length === 1 && organization?.forgeLogin !== undefined
    ? (organization as BoundOrganization)
    : null;
}

/** What a brief adds to a prompt (prompt-briefs.ts): the person's description
 * and the brief's id the document answers with. */
export type PromptBrief = Readonly<{ id: string; description: string }>;

/** The document of the prompt `id` for one Organization of the Folder at
 * `folder`, in the person's language, with a brief's description where the
 * link named one. Who may get it is the caller's to check first
 * (`promptAudience`). */
export function promptDocument(
  id: OrganizationPromptId,
  folder: string,
  organization: BoundOrganization,
  copy: Copy,
  brief: PromptBrief | null = null,
): PromptDocument {
  const prompt = {
    "new-module": newModulePrompt,
    "new-module-request": newModuleRequestPrompt,
    "new-private-module": newPrivateModulePrompt,
  }[id];
  return Object.freeze({
    schema: promptSchema,
    id: brief?.id ?? id,
    text: prompt(
      organizationName(organization),
      organization.forgeLogin,
      copy,
      brief?.description ?? null,
    ),
    cwd: resolve(folder),
  });
}

/** The document of `prepare-content`: the brief that finishes this
 * Environment's content after its preparation stopped, in the Lazurio
 * Folder's root (the Organization may not be here yet). */
export function prepareContentDocument(
  folder: string,
  context: Readonly<{
    target: PrepareTarget;
    failure: Readonly<{ step: string; detail: string }> | null;
  }>,
  copy: Copy,
): PromptDocument {
  return Object.freeze({
    schema: promptSchema,
    id: "prepare-content",
    text: preparePrompt(context.target, context.failure, copy),
    cwd: resolve(folder),
  });
}

/** The document of `new-personal-module` for the holder decision `holder`
 * and the link's `login`, or null: only where this Environment's GitHub
 * account holds the Personalspace and `login` is that account's (letter case
 * ignored, as GitHub does). The text names the login as GitHub spells it;
 * the thread opens in the Lazurio Folder's root (root decision 0189), where
 * the prompt's commands run. */
export function personalModuleDocument(
  folder: string,
  holder: PersonalspaceHolder,
  login: string,
  copy: Copy,
  brief: PromptBrief | null = null,
): PromptDocument | null {
  if (
    holder.kind !== "held" ||
    !githubLogin.test(login) ||
    holder.login.toLowerCase() !== login.toLowerCase()
  )
    return null;
  return Object.freeze({
    schema: promptSchema,
    id: brief?.id ?? "new-personal-module",
    text: newPersonalModulePrompt(
      holder.login,
      copy,
      brief?.description ?? null,
    ),
    cwd: resolve(folder),
  });
}

/** The document of a member's request for a Marketplace adoption
 * (`request-<offer>-<seed>-<catalog>`, decision F36's addendum of 2026-11-05):
 * the offer as `adoptionDocument` finds it, asked of the Organization Admin. Whether the
 * person is a member of the Organization is the caller's to check first. */
export function adoptionRequestDocument(
  catalogs: readonly MarketplaceCatalog[],
  id: string,
  folder: string,
  organization: BoundOrganization,
  copy: Copy,
  locale: MarketplaceLocale,
): PromptDocument | null {
  const adoption = adoptionRequestOf(catalogs, id);
  if (adoption === null) return null;
  const text = adoptionRequestPrompt(
    adoption.offer,
    adoption.seed,
    { name: organizationName(organization), login: organization.forgeLogin },
    copy,
    locale,
  );
  return text === null
    ? null
    : Object.freeze({ schema: promptSchema, id, text, cwd: resolve(folder) });
}

/** The document of a Marketplace adoption (`marketplace-<offer>-<seed>-<catalog>`,
 * plan DEV-6593) for one Organization of the Folder bound to a GitHub login:
 * the offer exactly as the catalog the id names showed it, while the
 * Launchpad still serves that catalog. Null for an id no offer and seed of
 * those catalogs make, which also covers an offer whose release has no
 * recorded commit yet. Anyone admitted to
 * this Launchpad may get it, as anyone may open the Marketplace: the brief
 * says nothing the page did not show, and grants nothing. The agent checks
 * the person's live rights in the Organization before anything changes, and
 * prepares a request where they do not reach. It opens in the Lazurio
 * Folder's root (root decision 0189); the text names the Organization. */
export function adoptionDocument(
  catalogs: readonly MarketplaceCatalog[],
  id: string,
  folder: string,
  organization: BoundOrganization,
  copy: Copy,
  locale: MarketplaceLocale,
): PromptDocument | null {
  const adoption = adoptionOf(catalogs, id);
  // The brief's command names the Organization by its slug, which the
  // page's targets have too (marketplace-panel.ts); one without is no target.
  if (adoption === null || organization.organization === null) return null;
  const text = adoptionPrompt(
    adoption.offer,
    adoption.seed,
    {
      kind: "organization",
      name: organizationName(organization),
      login: organization.forgeLogin,
      slug: organization.organization,
    },
    copy,
    locale,
  );
  return text === null
    ? null
    : Object.freeze({
        schema: promptSchema,
        // The id the adoption was found by: it names that catalog.
        id: id as AdoptionPromptId,
        text,
        cwd: resolve(folder),
      });
}

/** The document of a Marketplace adoption into the personal space (root
 * decision 0261, F36's addendum of 2026-12-05): the same id and brief as an
 * Organization's, for the account that holds the Personalspace and by its
 * own login, as `new-personal-module` is (`personalModuleDocument`), and only
 * for an offer whose release `adoptsPersonally`. Null otherwise. The holder
 * founds the module; there is no request to anyone. */
export function personalAdoptionDocument(
  catalogs: readonly MarketplaceCatalog[],
  id: string,
  folder: string,
  holder: PersonalspaceHolder,
  login: string,
  copy: Copy,
  locale: MarketplaceLocale,
  since?: Readonly<Record<string, string>>,
): PromptDocument | null {
  if (
    holder.kind !== "held" ||
    !githubLogin.test(login) ||
    holder.login.toLowerCase() !== login.toLowerCase()
  )
    return null;
  const adoption = adoptionOf(catalogs, id);
  if (adoption === null) return null;
  const text = adoptionPrompt(
    adoption.offer,
    adoption.seed,
    { kind: "personal", login: holder.login },
    copy,
    locale,
    since,
  );
  return text === null
    ? null
    : Object.freeze({
        schema: promptSchema,
        id: id as AdoptionPromptId,
        text,
        cwd: resolve(folder),
      });
}
