import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { classifySlotAccess } from "../content/role";
import { withFolderReadLock } from "../folder/lock";
import {
  inspectCheckoutDirectory,
  inspectOwnedDirectory,
} from "../folder/owned-directory";
import { readFolderState } from "../folder/read-state";
import {
  type MachineContext,
  type MachineContextSource,
  type MachineService,
  type OrganizationWorkspaceContext,
  type PersonalMachineContext,
  productionMachineContextSource,
  readMachineContext,
} from "../machine/context";
import { inspectPreparationShape } from "../modules/preparation-binding";
import {
  type PreparationReason,
  preparationRefusal,
} from "../modules/preparation-refusal";
import {
  declaredSecretsFinding,
  type RuntimeSecretFinding,
  type SecretEnvironment,
} from "../modules/runtime-secrets";
import {
  type CheckoutReason,
  checkoutRefusal,
} from "../providers/checkout-custody";
import {
  catalogGroups,
  selectCatalogOrganization,
  selectOwnerOrganization,
} from "./catalog-selection";
import {
  organizationSettings,
  type WorkspaceTab,
} from "./organization-settings";
import {
  observePersonalspaceModule,
  type PersonalspaceBlockedReason,
  type PersonalspaceHolderRead,
  personalspaceModuleIds,
  personalspaceName,
  personalspaceWorkspaceTabs,
  unverifiedPersonalspace,
} from "./personalspace";
import {
  type AppDisplay,
  observeOrganizationApplications,
  observeSharedModuleDisplay,
  type SharedModuleDisplay,
} from "./read-applications";
import { readOrganizationDocuments } from "./read-documents";
import type { OrganizationRootState } from "./root-resolution";
import { type CatalogService, servicePage } from "./server-services";

// The catalog of a Lazurio Folder (launchpad-parity B1): every directory in
// `<Folder>/organizations/` is one candidate, resolved by the canonical reader
// of `read-applications` and `root-resolution`. No allowlist, no planned slots,
// no `launchpad.gen3*.json`, no state: it is recomputed on every read. A
// candidate that cannot be read is isolated with its typed reason and never
// breaks the list. Executable here means the declarations admit a start of the
// module's default app; it is not provider permission, readiness or a lease,
// and every operation resolves its selection again.

/** Why an Organization's modules cannot run. */
export type OrganizationReason =
  /** Neither canonical nor legacy documents, or only the legacy projection. */
  | "canonical-documents-required"
  /** Unreadable, malformed or divergent documents (root state `conflict`). */
  | "organization-conflict"
  /** Resolved, but the admission rule does not execute this state. */
  | "organization-not-executable"
  /** A template root is never runtime. */
  | "template-not-runtime"
  /** The documents changed during the observation; read again. */
  | "organization-changed"
  /** Not a real, caller-owned, stable directory (decision F23: write bits
   * are not a reason), or unreadable. */
  | "organization-unavailable"
  /** Another candidate declares the same Organization slug (GitHub slugs are
   * case-insensitive): `<Org>/<Module>` would be ambiguous. */
  | "organization-duplicate"
  /** One of its documents is not a file of the operator's checkout: not a
   * regular file, another account's or too large (decision F23); `file`
   * names it. */
  | CheckoutReason;

/** Why the Personalspace group's modules cannot be listed (launchpad-parity
 * B11): the holder decision's reasons (#186). More than one directory in
 * `personalspace/` is `personalspace-ambiguous`: which one is the
 * Operator's is not guessed, and none of them is read (decision 0091);
 * `personalspace/` or its owner directory that is not a caller-owned, stable
 * directory (decision F23), or unreadable, is `personalspace-unavailable`;
 * an owner directory that is not the Personalspace of this Environment's
 * GitHub account, or cannot be verified as it, has the reason why. */
export type PersonalspaceReason = PersonalspaceBlockedReason;

/** Why one module cannot run, when its Organization can. */
export type ModuleReason =
  | "declaration-conflict"
  | "module-unavailable"
  | "explicit-apps-required"
  | "no-app"
  | "default-app-invalid"
  /** `lazurio.module.json` or the default app's `package.json` is not a file
   * of the operator's checkout (decision F23); `file` names it. */
  | CheckoutReason
  /** The default app's preparation cannot run for a reason known without
   * running anything (decision F25); `file` names the package it concerns. */
  | PreparationReason
  /** A secret the default app requires cannot come from this Environment's
   * vault, as known without the vault (decision F46): a Personalspace
   * module, a workstation, an app of another Organization; `secrets`
   * names them. */
  | "runtime-secret-unavailable";

/** What the default app of a module says of itself for a page (decision
 * F36): its id, title, description, semantic icon key and tags, bounded and
 * display-only. The Module's own manifest stays the authority. */
export type { AppDisplay, SharedModuleDisplay } from "./read-applications";

export type CatalogApp = Readonly<{
  package: string;
  kind: "runtime-declared" | "invalid-runtime";
  /** Why an `invalid-runtime` app's declaration was refused, and which
   * module-relative file (decision F23). */
  reason?: CheckoutReason;
  file?: string;
}>;

/** Where a module's Team membership comes from: the canonical
 * `module_slots[].teams`, the legacy alias (`workspaces`, then the singular
 * `workspace`) read for compatibility, or neither (the default Team). A
 * Personalspace module has no Teams at all (`none`). */
export type TeamsSource = "teams" | "legacy-alias" | "default" | "none";

/** The Team of a workspace module that declares none (decision 0041). */
export const defaultTeam = "workspace";

export type CatalogModule = Readonly<{
  organization: string;
  module: string;
  path: string;
  /** Team slugs, N:M, in declaration order; never empty for an Organization
   * module (see `teamsSource`), empty for a Personalspace module. */
  teams: readonly string[];
  teamsSource: TeamsSource;
  apps: readonly CatalogApp[];
  defaultApp: string | null;
  /** What the default app's declaration says of it for a page: present only
   * when that declaration was read (decision F36). */
  display?: AppDisplay;
  /** The Organization root's state; null for a Personalspace module, which
   * has no Organization documents. */
  state: OrganizationRootState | null;
  executable: boolean;
  reason?: OrganizationReason | ModuleReason;
  /** With a refused declaration: the file, relative to the module (or to the
   * Organization root for an Organization document). Never absolute. */
  file?: string;
  /** Set when `reason` is the default app's preparation (decision F25), or
   * its required runtime secrets (F46): the module's declarations admit it,
   * so its running app is still read, logged and stopped; only a start (and
   * `ensure` that would start) is refused. */
  preparationRefused?: true;
  /** `runtime-secret-unavailable`: each required secret, by name, and why
   * (decision F46). Never a value. */
  secrets?: readonly RuntimeSecretFinding[];
  /** The default app's optional secrets it would start without, as known
   * without the vault, and why: a note, not a refusal (root decision 0196,
   * decision F46). */
  secretsNotProvided?: readonly RuntimeSecretFinding[];
  /** `teams-invalid` when the declared membership is not a list of slugs. */
  issues?: readonly string[];
  /** Its repository's GitHub page, read from the slot's `git.url` (or the
   * legacy `repo` or `repository`) when that names a github.com repository;
   * absent otherwise. Nothing is fetched. */
  url?: string;
  /** Set when the declared slot's directory is not on this Environment: it
   * was never materialized here, because this Environment's GitHub identity
   * cannot read the repository, it has not been synchronized yet, or the
   * slot is planned. The catalog and the CLI keep the module, so an agent
   * learns that it is declared; the Launchpad lists only the modules that
   * are here (F32 addendum of 2026-10-15, root decision 0179 point 5). A
   * directory that is there but cannot be read is not absent: its reason
   * says why. Never on a Personalspace module, which is found on disk. */
  absent?: true;
  /** With `absent`, when the Organization's own declaration says why it is
   * not here and no one needs to act on this Environment (issue #946):
   * `restricted`, its slot (or one above it) is for the Organization Admin
   * only, which content installation and synchronization leave out for any
   * other role (`excluded_by_role_scope`); `no-repository`, its slot names
   * no repository, so it is materialized for no one yet. `access-unknown`
   * is the opposite: its access declaration (or one above it) cannot be
   * classified, which installation blocks for every role, so it asks for
   * attention whatever GitHub answered. Read from the declaration only;
   * nothing is asked of GitHub. */
  absence?: "restricted" | "no-repository" | "access-unknown";
}>;

export type CatalogTeam = Readonly<{ slug: string; displayName: string }>;

/** A declared repository of the Organization's `productionspace/` (root
 * decision 0041), which the Launchpad lists read-only in its Productionspace
 * section: never a module, never started, opened or given a page of its own
 * (F32 addendum of 2026-10-03, final). The Organization's `infra` is neither
 * a module nor a production repository and is not listed (decision F24). In
 * Služby serveru the services of this Environment are productionspace
 * repositories too (root decision 0209 point 6, F32's addendum of
 * 2026-10-24): a declared one carries the services that run from it, and a
 * repository only a service names follows the declared ones. */
export type CatalogRepository = Readonly<{
  /** The slot's id: its `slug`, else the last segment of its path; for a
   * repository only a service names, the repository's name. */
  slug: string;
  /** The slot path, relative to the Organization root; null for a
   * repository only a service names, which has no place in the Folder. */
  path: string | null;
  /** Whether its directory is a Git checkout of the operator's (a real,
   * caller-owned directory holding `.git`, decision F23); anything else,
   * a missing directory included, is not checked out. */
  checkedOut: boolean;
  /** Its GitHub page, read from the slot's `git.url` (or the legacy `repo`
   * or `repository`) when that names a github.com repository; null
   * otherwise. Nothing is fetched. */
  url: string | null;
  /** The services of this Environment that run from it, in the handover's
   * order: only in Služby serveru (root decision 0209 point 6) and in the
   * Personalspace group of a Personal Environment with its own AI pool (root
   * decision 0181, addendum of 2026-11-05), never empty where present. */
  services?: readonly CatalogService[];
}>;

/** A guest Module (root decision 0221, DEV-6694): a Module of another
 * Organization, its home Organization, mounted in this Organization's
 * `workspace/<Home>_GEN3/<module>` for context and kept up to date with the
 * rest of its content. Listed read-only, like a productionspace repository:
 * never a module of this Organization, never started, opened, prepared or
 * given a port, a secret or a hosted name. Of its declaration only its name
 * and icon are used, read as an own module's (decision F67, addendum of
 * 2026-11-22; `observeSharedModuleDisplay`). Its home Organization's rules,
 * review and Publication apply to it; a change goes as a pull request to its
 * home repository. */
export type CatalogGuestModule = Readonly<{
  /** The host Organization's slug, the one it is listed under. */
  organization: string;
  /** The slot's id: its `slug`, else the last segment of its path. */
  module: string;
  /** The slot path, relative to the host Organization's root. */
  path: string;
  /** The home Organization's GitHub login, as the slot declares it
   * (`home_organization`). */
  homeOrganization: string;
  guest: true;
  /** Whether its directory is a Git checkout of the operator's, as a
   * repository's `checkedOut`; not checked out when this Environment's
   * GitHub identity cannot read it or it was never installed here. */
  checkedOut: boolean;
  /** Its GitHub page, as a repository's `url`; null otherwise. */
  url: string | null;
  /** Its default app's title and icon, as an own module's `display`:
   * present only when it is checked out and its declaration stands as an own
   * module's would (decision F67, addendum of 2026-11-22). Without it the
   * shared Module is named by `module`, its slot's id. */
  display?: SharedModuleDisplay;
  /** Set by the Launchpad's catalog only, from the last synchronization:
   * GitHub refused this Environment's identity for a guest that is still
   * checked out (access lost). The checkout stays; Apps hides it (decision
   * F67's addendum of 2026-11-01). */
  revoked?: true;
}>;

export type CatalogOrganization = Readonly<{
  /** The candidate's directory name under `organizations/`; for the
   * Personalspace group the literal `personalspace`, never the owner's
   * directory. */
  directory: string;
  /** The canonical slug; null when the root could not be read. */
  organization: string | null;
  displayName: string | null;
  /** The GitHub login the canonical manifest binds the Organization to
   * (`organization.forge_binding.locator` with `forge: "github"`), present
   * only when it is one. Never the slug: the two may differ. */
  forgeLogin?: string;
  /** The GitHub Organization's immutable id the same binding records
   * (`organization.forge_binding.organization_id`, verified binding only):
   * what still names the Organization after a GitHub rename changed its
   * login (#1281). */
  forgeOrganizationId?: number;
  state: OrganizationRootState | null;
  issues: readonly string[];
  executable: boolean;
  reason?: OrganizationReason | PersonalspaceReason;
  /** With a refused Organization document: its file, relative to the
   * Organization root. */
  file?: string;
  teams: readonly CatalogTeam[];
  modules: readonly CatalogModule[];
  /** Its declared productionspace repositories, read-only, in declaration
   * order, and in Služby serveru after them the repositories only its
   * services name (root decision 0209 point 6); empty for an Organization
   * that could not be read. The Personalspace group has none but the
   * repository of a Personal Environment's own AI pool (root decision 0181,
   * addendum of 2026-11-05). */
  repositories: readonly CatalogRepository[];
  /** Its declared guest Modules, read-only, in declaration order; present
   * only when it declares one. */
  guests?: readonly CatalogGuestModule[];
  /** The inventory issues that implicate a slot declaring
   * `home_organization`, whatever their code; present only when there is
   * one (DEV-6694). */
  guestIssues?: readonly string[];
  /** The Organization's own tabs in Apps' Workspace, in its order: its
   * setting `workspace.tabs` (decision F32's addendum of 2026-10-16, root
   * decision 0194) as this Folder's root of it declares it. Present only
   * when its settings section is valid and declares them; a module named in
   * no tab belongs to the first. On the Personalspace group, the same tabs
   * from its own root's `lazurio.personalspace.json` (root decision 0261).
   * Navigation and context only: a tab grants no access. */
  workspaceTabs?: readonly WorkspaceTab[];
}>;

export type Catalog = Readonly<{
  kind: "catalog";
  organizations: readonly CatalogOrganization[];
  /** The Personalspace group (launchpad-parity B11), in the shape of an
   * Organization named `personalspace`: only on a preset that has a
   * Personalspace, and only when `personalspace/` holds an owner directory;
   * its modules only when this Environment's GitHub account holds it (#186),
   * otherwise none and the reason. Kept apart from `organizations` so that
   * no reader of Organizations (the Doctor, `organization list`) ever lists
   * its modules by accident. */
  personalspace?: CatalogOrganization;
  /** Služby serveru's services where this Folder holds no Organization that
   * owns this Machine (root decision 0209 point 6, decision F32's addendum
   * of 2026-10-24): they run here whether or not the Organization is
   * installed in the Folder, so they are listed in the shape of an
   * Organization named as the handover names its owner
   * (`owner.organization_key`, else its login). It has no root here: its
   * directory is empty, and it has no state, Teams, modules or GitHub
   * binding; its repositories are the service repositories. Kept apart from
   * `organizations`, as the Personalspace group is, so that no reader of
   * Organizations (module start and creation, Organization settings,
   * Composio, the Doctor, the Owner question) ever takes it for an
   * installed one. */
  serverServices?: CatalogOrganization;
}>;

type Data = Readonly<Record<string, unknown>>;
// The declared-secret fields of a module finding, when it has them.
const secretFields = (finding: ModuleFinding) => ({
  ...(finding.secrets === undefined ? {} : { secrets: finding.secrets }),
  ...(finding.secretsNotProvided === undefined
    ? {}
    : { secretsNotProvided: finding.secretsNotProvided }),
});

const isRecord = (value: unknown): value is Data =>
  !!value && typeof value === "object" && !Array.isArray(value);
const teamSlug = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;

// Declared Teams of the canonical manifest, in declaration order. The parser
// already validated them; anything else is skipped rather than guessed.
function declaredTeams(canonical: Data): CatalogTeam[] {
  if (!Array.isArray(canonical.teams)) return [];
  return canonical.teams.flatMap((team: unknown) =>
    isRecord(team) &&
    typeof team.slug === "string" &&
    typeof team.display_name === "string"
      ? [Object.freeze({ slug: team.slug, displayName: team.display_name })]
      : [],
  );
}

// Team membership of one slot, resolved as the resident's read model does
// (`organizationSlotTeams`, legacy root `lazurio/core/organization-slot-scope-lib.mjs`):
// the canonical `teams` array; without it the legacy alias, the `workspaces`
// array, then the singular `workspace`; blank, non-text and `productionspace`
// entries are dropped, and nothing left means the default Team. Display only:
// a value that is not a list of Team slugs is reported on the module
// (`teams-invalid`), never guessed and never blocks it.
function slotTeams(slot: unknown): {
  teams: string[];
  source: TeamsSource;
  invalid: boolean;
} {
  const value = isRecord(slot) ? slot : {};
  const canonical = Array.isArray(value.teams);
  const plural = !canonical && Array.isArray(value.workspaces);
  const declared: unknown[] = canonical
    ? (value.teams as unknown[])
    : plural
      ? (value.workspaces as unknown[])
      : value.workspace === undefined
        ? []
        : [value.workspace];
  const teams = [
    ...new Set(
      declared.flatMap((team) =>
        typeof team === "string" &&
        team.trim() !== "" &&
        team.trim() !== "productionspace"
          ? [team.trim()]
          : [],
      ),
    ),
  ];
  const invalid =
    (value.teams !== undefined && !canonical) ||
    (!canonical &&
      value.workspaces !== undefined &&
      !Array.isArray(value.workspaces)) ||
    declared.some(
      (team) =>
        typeof team !== "string" ||
        !teamSlug.test(team) ||
        team === "productionspace",
    );
  return teams.length === 0
    ? { teams: [defaultTeam], source: "default", invalid }
    : { teams, source: canonical ? "teams" : "legacy-alias", invalid };
}

// Whether the default app's preparation can run as far as is known without
// running anything (decision F25): the preparation in effect, its owner's
// package, Bun and lockfile (none for a package that declares nothing to
// install, issue #253), its own local dependencies and declared scripts.
// The install inputs' contents are the start's to refuse (decision F23
// point 6). A refusal is marked `preparationRefused`: the module's
// declarations admit it, so its running app is still read and stopped.
// Never throws.
async function preparationReason(
  moduleDirectory: string,
  app: string,
  organizationDirectory: string,
  secrets: SecretCheck,
): Promise<ModuleFinding> {
  let runtime: Awaited<ReturnType<typeof inspectPreparationShape>>["runtime"];
  try {
    ({ runtime } = await inspectPreparationShape(
      moduleDirectory,
      app,
      organizationDirectory,
    ));
  } catch (error) {
    // Named relative to the module, else to the Organization root, as the
    // start names them (a dependency may lie in the Organization's root
    // repository, decision F25).
    const bases = [moduleDirectory, organizationDirectory];
    return {
      ...(preparationRefusal(error, bases) ??
        checkoutRefusal(error, bases) ?? { reason: "module-unavailable" }),
      preparationRefused: true,
    };
  }
  // Its declared secrets, as far as the Folder tells (decision F46).
  const found = await secrets(runtime).catch(() => ({}));
  return "reason" in found && found.reason !== undefined
    ? { ...found, preparationRefused: true }
    : found;
}

type ModuleFinding = Readonly<{
  reason?: ModuleReason;
  file?: string;
  preparationRefused?: true;
  secrets?: readonly RuntimeSecretFinding[];
  secretsNotProvided?: readonly RuntimeSecretFinding[];
}>;

/** The catalog's check of an app's declared secrets (decision F46). */
type SecretCheck = (
  runtime: Parameters<typeof declaredSecretsFinding>[0],
) => ReturnType<typeof declaredSecretsFinding>;

/** What the Folder records of the Environment, read at most once per
 * catalog and only when an app declares a secret. */
function folderSecretEnvironment(
  folder: string,
): () => Promise<SecretEnvironment> {
  let read: Promise<SecretEnvironment> | undefined;
  return () => {
    read ??= (async (): Promise<SecretEnvironment> => {
      try {
        const state = join(folder, ".lazurio");
        const machine = await withFolderReadLock(
          state,
          async () => (await readFolderState(state)).preferences.machine,
        );
        if (machine === null) return { kind: "workstation" };
        return {
          kind: "hosted",
          organization:
            machine.owner.kind === "organization"
              ? machine.owner.organization
              : null,
        };
      } catch {
        return { kind: "unknown" };
      }
    })();
    return read;
  };
}

// Whether a module's own declaration admits a start of its default app: the
// reader's kind, then a default app that is declared with a valid runtime,
// then its preparation. A refused declaration keeps its rule and file
// (decision F23).
async function moduleReason(
  observed: Readonly<{ kind: ModuleReason | "module-observed"; file?: string }>,
  defaultApp: string | null,
  apps: readonly CatalogApp[],
  moduleDirectory: string,
  organizationDirectory: string,
  secrets: SecretCheck,
): Promise<ModuleFinding> {
  if (observed.kind !== "module-observed")
    return observed.file === undefined
      ? { reason: observed.kind }
      : { reason: observed.kind, file: observed.file };
  if (defaultApp === null) return { reason: "no-app" };
  const app = apps.find((entry) => entry.package === defaultApp);
  if (app?.kind === "runtime-declared")
    return preparationReason(
      moduleDirectory,
      defaultApp,
      organizationDirectory,
      secrets,
    );
  return app?.reason !== undefined && app.file !== undefined
    ? { reason: app.reason, file: app.file }
    : { reason: "default-app-invalid" };
}

// The GitHub login of the canonical manifest's forge binding, when it is
// one; the same field the legacy projection and the inventory read.
function forgeLogin(
  organization: Data,
): Readonly<{ forgeLogin?: string; forgeOrganizationId?: number }> {
  const binding = organization.forge_binding;
  if (!isRecord(binding) || binding.forge !== "github") return {};
  const locator = binding.locator;
  if (
    typeof locator !== "string" ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(locator)
  )
    return {};
  const id = binding.organization_id;
  const number =
    binding.binding_state === "verified" &&
    typeof id === "string" &&
    /^[1-9][0-9]{0,15}$/.test(id)
      ? Number(id)
      : undefined;
  return number !== undefined && Number.isSafeInteger(number)
    ? { forgeLogin: locator, forgeOrganizationId: number }
    : { forgeLogin: locator };
}

/** The issues under which a root's declared identity is still certain: its
 * projection digest is stale (`canonical_projection_hash_invalid`), its
 * legacy projection drifted with parity proven (`legacy_projection_drift`),
 * or the generated `company.gen3.json` diverges from what the canonical
 * manifest projects (`normalized_semantics_conflict`). The resolution
 * reaches each of them only after the canonical manifest parsed and its
 * GitHub login agreed with the modules manifest's (`inspectCanonicalInventory`;
 * otherwise `canonical_manifest_invalid`), so under these issues the two
 * authored documents agree on who the Organization is; only the generated
 * projection or its digest is out of date. Since LZD-0041 phase A a stale
 * digest no longer makes a root `conflict`, so the edit of #1094 in a
 * `transition` root (the canonical manifest edited, `company.gen3.json` not
 * regenerated) is `normalized_semantics_conflict` next to it; without this
 * the root would lose its name and send its Environment back to Začínáme.
 * Under each of them `heldIdentity` still requires a present
 * company.gen3.json to name the same slug and GitHub login, so a projection
 * that names another Organization is never trusted (Pablo's review of
 * #1114). Every other issue (an unreadable or invalid document, a legacy document
 * that is malformed or names another Organization, a missing inventory)
 * leaves the identity unknown, so the catalog never names, binds or hands to
 * Composio an Organization it cannot be sure of (Pablo's review of LZD-0041). */
const identityIssues: readonly string[] = Object.freeze([
  "canonical_projection_hash_invalid",
  "legacy_projection_drift",
  "normalized_semantics_conflict",
]);

export const identityTrusted = (issues: readonly string[]): boolean =>
  issues.length > 0 && issues.every((issue) => identityIssues.includes(issue));

/** Whether a present company.gen3.json names the same Organization as the
 * canonical manifest: the same slug and the same GitHub login (ignoring
 * letter case, as the canonical contract does). An absent one agrees. */
function legacyAgrees(
  legacy: Readonly<{ kind: string; value?: unknown }>,
  slug: string | undefined,
  login: string | undefined,
): boolean {
  if (legacy.kind !== "present") return true;
  const company = isRecord(legacy.value) ? legacy.value.company : undefined;
  if (!isRecord(company)) return false;
  return (
    company.slug === slug &&
    typeof company.github_org === "string" &&
    typeof login === "string" &&
    company.github_org.toLowerCase() === login.toLowerCase()
  );
}

/** The identity a root that resolves but does not run still declares: its
 * slug, display name and GitHub login from `lazurio.organization.json`,
 * whatever else in its documents disagrees (LazurioPlatform#1094). Without
 * it the catalog listed such a root as nameless and unbound, so the
 * Launchpad took the Organization for content not prepared and sent a
 * long-working Environment back to Začínáme, Composio could not name it and
 * `lazurio update` never fast-forwarded the root, not even to its repair.
 * Identity only: the entry stays not executable, with no modules. */
async function heldIdentity(
  directory: string,
): Promise<
  Readonly<{ organization?: string; displayName?: string; forgeLogin?: string }>
> {
  const documents = await readOrganizationDocuments(directory).catch(
    () => null,
  );
  if (
    documents?.kind !== "documents-observed" ||
    documents.canonical.kind !== "present"
  )
    return {};
  const organization = documents.canonical.value.organization;
  if (!isRecord(organization)) return {};
  const slug =
    typeof organization.slug === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(organization.slug)
      ? organization.slug
      : undefined;
  const bound = forgeLogin(organization);
  // A root that declares neither is no Organization this Folder can name.
  if (slug === undefined && bound.forgeLogin === undefined) return {};
  // A company.gen3.json that names another Organization (another slug or
  // GitHub login) leaves the identity unknown: the documents do not agree
  // on who the Organization is, whatever else differs (Pablo's review of
  // #1114). Only a projection that agrees on both may differ elsewhere.
  if (!legacyAgrees(documents.legacy, slug, bound.forgeLogin)) return {};
  return {
    ...(slug === undefined ? {} : { organization: slug }),
    ...(typeof organization.display_name === "string"
      ? { displayName: organization.display_name }
      : slug === undefined
        ? {}
        : { displayName: slug }),
    ...bound,
  };
}

// The display of a module's default app, when its declaration was read.
function defaultDisplay(
  observed: object,
  defaultApp: string | null,
): Readonly<{ display?: AppDisplay }> {
  const apps = "apps" in observed ? observed.apps : undefined;
  const display = Array.isArray(apps)
    ? (
        apps as readonly Readonly<{ package: string; display?: AppDisplay }>[]
      ).find((app) => app.package === defaultApp)?.display
    : undefined;
  return display === undefined ? {} : { display };
}

// An app of the catalog: its package, its kind and, when its declaration was
// refused, the rule and file (decision F23).
const catalogApp = (app: CatalogApp): CatalogApp =>
  Object.freeze({
    package: app.package,
    kind: app.kind,
    ...(app.reason === undefined || app.file === undefined
      ? {}
      : { reason: app.reason, file: app.file }),
  });

function failed(
  directory: string,
  reason: OrganizationReason,
  resolution?: Readonly<{
    state: OrganizationRootState;
    issues: readonly string[];
  }>,
  file?: string,
): CatalogOrganization {
  return Object.freeze({
    directory,
    organization: null,
    displayName: null,
    state: resolution?.state ?? null,
    issues: Object.freeze([...(resolution?.issues ?? [])]),
    executable: false,
    reason,
    ...(file === undefined ? {} : { file }),
    teams: Object.freeze([]),
    modules: Object.freeze([]),
    repositories: Object.freeze([]),
  });
}

const githubRepository =
  /^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/i;

/** The GitHub page of a declared repository remote, or null when the remote
 * is not a github.com repository. */
export function repositoryPage(remote: unknown): string | null {
  if (typeof remote !== "string") return null;
  const match = githubRepository.exec(remote.trim());
  return match === null || /^\.+$/.test(match[2] ?? ".")
    ? null
    : `https://github.com/${match[1]}/${match[2]}`;
}

/** The services of Služby serveru that name a repository, as the catalog
 * lists them (root decision 0209 point 6, Machines docs/server-services.md
 * §2.1), and the owning Organization as the handover names it: its GitHub
 * login (`owner.organization`) and its own slug (`owner.organization_key`),
 * where it gives one. On a Personal Environment with an AI pool of its own
 * (root decision 0181, addendum of 2026-11-05) `owner` is null: the pool is
 * the person's, and the catalog lists it in the Personalspace group. */
export type ServerServices = Readonly<{
  owner: Readonly<{ login: string; key: string | null }> | null;
  services: readonly Readonly<
    CatalogService & {
      /** Its repository's GitHub page, as a declared slot's `url` reads. */
      url: string;
    }
  >[];
}>;

/** What a handover gives the catalog: on an Organization's work VM whose
 * assignment is `services`, Služby serveru, and on a Personal Environment
 * whose handover names its own AI pool (root decision 0181, addendum of
 * 2026-11-05), since only there is a page's port this Environment's own
 * loopback; only the services that name a repository GitHub can have, in
 * the handover's order. Null anywhere else, and on a Personal Environment
 * whose handover names no `services`, so every other Environment's catalog
 * stays as it was. */
export function serverServicesOf(
  context: MachineContext,
): ServerServices | null {
  if (context.machine.kind === "personal-vm") {
    const personal = context as PersonalMachineContext;
    return personal.services === undefined
      ? null
      : Object.freeze({
          owner: null,
          services: catalogServices(personal.services),
        });
  }
  if (
    context.machine.kind !== "workspace-vm" ||
    context.owner.kind !== "organization" ||
    context.owner.assignment?.kind !== "services"
  )
    return null;
  const work = context as OrganizationWorkspaceContext;
  return Object.freeze({
    owner: Object.freeze({
      login: work.owner.organization,
      key: work.owner.organization_key ?? null,
    }),
    services: catalogServices(work.services ?? []),
  });
}

// The services of a handover that name a repository GitHub can have, in its
// order, each with its page and its repository's GitHub page.
function catalogServices(
  services: readonly Pick<
    MachineService,
    "id" | "kind" | "repository" | "page_port"
  >[],
): ServerServices["services"] {
  return Object.freeze(
    services.flatMap((service) => {
      const url =
        service.repository === undefined
          ? null
          : repositoryPage(`https://github.com/${service.repository}`);
      return url === null
        ? []
        : [
            Object.freeze({
              id: service.id,
              kind: service.kind,
              page: servicePage(service),
              url,
            }),
          ];
    }),
  );
}

/** This Environment's services from its root-custodied handover; none where
 * there is no readable handover (a workstation) or it is neither Služby
 * serveru's nor a Personal Environment's with its own AI pool. Never
 * throws. */
export async function handoverServerServices(
  source: MachineContextSource = productionMachineContextSource,
): Promise<ServerServices | null> {
  try {
    return serverServicesOf((await readMachineContext(source)).context);
  } catch {
    return null;
  }
}

/** No services: every reader of the catalog but the Launchpad and `lazurio
 * organization list`, which name the handover's. */
export const noServerServices = async (): Promise<ServerServices | null> =>
  null;

/** Productionspace with this Environment's services (root decision 0209
 * point 6): a declared repository carries the services that run from it,
 * matched by its GitHub page whatever the letter case (as GitHub names
 * repositories); a repository only services name follows the declared ones,
 * in the handover's order, without a path. One entry per repository. */
export function withServiceRepositories(
  declared: readonly CatalogRepository[],
  services: ServerServices["services"],
): readonly CatalogRepository[] {
  const byRepository = new Map<
    string,
    { url: string; services: CatalogService[] }
  >();
  for (const { url, ...service } of services) {
    const key = url.toLowerCase();
    const group = byRepository.get(key) ?? { url, services: [] };
    group.services.push(Object.freeze(service));
    byRepository.set(key, group);
  }
  const taken = new Set<string>();
  const merged = declared.map((repository) => {
    const key = repository.url?.toLowerCase();
    const group = key === undefined ? undefined : byRepository.get(key);
    if (key === undefined || group === undefined || taken.has(key))
      return repository;
    taken.add(key);
    return Object.freeze({
      ...repository,
      services: Object.freeze(group.services),
    });
  });
  const named = [...byRepository]
    .filter(([key]) => !taken.has(key))
    .map(([, group]) =>
      Object.freeze({
        slug: group.url.slice(group.url.lastIndexOf("/") + 1),
        path: null,
        checkedOut: false,
        url: group.url,
        services: Object.freeze(group.services),
      }),
    );
  return Object.freeze([...merged, ...named]);
}

/** Služby serveru's services where the Folder holds no Organization of
 * theirs (`Catalog.serverServices`): in the shape of an Organization named
 * as the handover names its owner, its own slug where it gives one (as the
 * shell document names the owner it does not hold), with no root here. */
function serverServicesGroup(
  owner: NonNullable<ServerServices["owner"]>,
  services: ServerServices["services"],
): CatalogOrganization {
  return Object.freeze({
    directory: "",
    organization: owner.key ?? owner.login,
    displayName: null,
    state: null,
    issues: Object.freeze([]),
    executable: false,
    teams: Object.freeze([]),
    modules: Object.freeze([]),
    repositories: withServiceRepositories([], services),
  });
}

// Služby serveru's services in the catalog (root decision 0209 point 6),
// under the Organization that owns this Machine by the one rule Organization
// settings and Composio read it by (`selectOwnerOrganization`): merged into
// its Productionspace where the Folder holds it; in a group of their own
// where it holds none, as on a services Environment whose Organization was
// not installed (`serverServices`); and where two or more candidates answer,
// nowhere, since which one is the owner is never guessed. A Personal
// Environment's own pool (no owner) is never an Organization's.
function withServerServices(
  organizations: readonly CatalogOrganization[],
  served: ServerServices | null,
): Readonly<{
  organizations: readonly CatalogOrganization[];
  serverServices?: CatalogOrganization;
}> {
  if (served === null || served.owner === null || served.services.length === 0)
    return { organizations };
  const owner = selectOwnerOrganization(
    { kind: "catalog", organizations },
    served.owner.login,
  );
  if (owner.kind === "ambiguous") return { organizations };
  if (owner.kind === "missing")
    return {
      organizations,
      serverServices: serverServicesGroup(served.owner, served.services),
    };
  return {
    organizations: organizations.map((entry) =>
      entry === owner.organization
        ? Object.freeze({
            ...entry,
            repositories: withServiceRepositories(
              entry.repositories,
              served.services,
            ),
          })
        : entry,
    ),
  };
}

// A Personal Environment's own AI pool (root decision 0181, addendum of
// 2026-11-05; decision F32's addendum of 2026-11-05) in the Personalspace
// group, as Služby serveru's services are in their Organization's
// Productionspace: one read-only repository entry carrying its services,
// without a path. The pool runs on this Environment whatever the
// Personalspace's state, so a group listed with a reason carries it too; a
// Folder without a Personalspace group lists it nowhere, since the pool is
// the person's and no Organization's. Services with an owner are not here.
function withPersonalServices(
  personalspace: CatalogOrganization,
  served: ServerServices | null,
): CatalogOrganization {
  if (served === null || served.owner !== null || served.services.length === 0)
    return personalspace;
  return Object.freeze({
    ...personalspace,
    repositories: withServiceRepositories(
      personalspace.repositories,
      served.services,
    ),
  });
}

// The declared remote of a slot, as the legacy projection reads it.
function slotRemote(slot: unknown): unknown {
  if (!isRecord(slot)) return undefined;
  const git = isRecord(slot.git) ? slot.git : undefined;
  return git?.url ?? slot.repo ?? slot.repository;
}

// Whether a repository slot is checked out: every directory down to it
// passes the checkout rule (decision F23) and it holds `.git` (a directory,
// or the file of a linked worktree). Never throws.
async function isCheckedOut(root: string, path: string): Promise<boolean> {
  try {
    let directory = root;
    for (const segment of path.split("/")) {
      directory = join(directory, segment);
      await inspectCheckoutDirectory(directory);
    }
    const git = await lstat(join(directory, ".git"));
    return git.isDirectory() || git.isFile();
  } catch {
    return false;
  }
}

// Whether a declared slot's directory is not there at all: some directory
// down to it does not exist. Anything that exists, a link or a file in the
// way included, is there, and the reader's reason names what it refuses.
// Never throws.
async function isAbsent(root: string, path: string): Promise<boolean> {
  let directory = root;
  for (const segment of path.split("/")) {
    directory = join(directory, segment);
    try {
      if (!(await lstat(directory)).isDirectory()) return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT";
    }
  }
  return false;
}

// Why an absent module's slot is meant to be absent, by the declaration
// alone (issue #946): restricted when the slot or any declared slot above it
// is, as content installation scopes it (`declaredChildren`); else
// no-repository when the slot names no remote. A slot whose access cannot be
// classified is access-unknown: installation blocks it, and that asks for
// attention even when a synchronization recorded a denial for it.
function absenceOf(
  slots: readonly unknown[],
  path: string,
): CatalogModule["absence"] {
  let restricted = false;
  let own: unknown;
  for (const slot of slots) {
    if (!isRecord(slot) || typeof slot.path !== "string") continue;
    const at = slot.path;
    if (at !== path && !path.startsWith(`${at}/`)) continue;
    const access = classifySlotAccess(slot);
    if (access === "unknown") return "access-unknown";
    if (access === "restricted") restricted = true;
    if (at === path && own === undefined) own = slot;
  }
  if (restricted) return "restricted";
  const remote = slotRemote(own);
  return own !== undefined &&
    (remote === undefined ||
      remote === null ||
      (typeof remote === "string" && remote.trim() === ""))
    ? "no-repository"
    : undefined;
}

/** One candidate directory, resolved read-only. Never throws. */
export async function readCatalogOrganization(
  directory: string,
  name: string,
  /** What the Folder records of the Environment, for the declared secrets
   * (decision F46); unknown without a Folder. */
  environment: () => Promise<SecretEnvironment> = async () => ({
    kind: "unknown",
  }),
): Promise<CatalogOrganization> {
  const { result, documents } = await observeOrganizationApplications(
    directory,
  ).catch(() => ({
    result: { kind: "unavailable" as const },
    documents: null,
  }));
  if (result.kind !== "applications-observed" || documents === null) {
    if (
      result.kind === "unavailable" ||
      result.kind === "applications-observed"
    )
      return failed(name, "organization-unavailable");
    if (result.kind === "organization-changed")
      return failed(name, "organization-changed");
    if (result.kind === "checkout-refused")
      return failed(
        name,
        result.refused.reason,
        undefined,
        result.refused.file,
      );
    if (result.kind === "organization-conflict" && "refused" in result)
      return failed(
        name,
        result.refused.reason,
        result.resolution,
        result.refused.file,
      );
    // A root that resolves but does not run keeps its identity: the
    // Organization is here, only its modules do not start
    // (LazurioPlatform#1094).
    const entry = failed(name, result.kind, result.resolution);
    return (result.kind === "organization-conflict" ||
      result.kind === "organization-not-executable") &&
      identityTrusted(result.resolution.issues)
      ? Object.freeze({ ...entry, ...(await heldIdentity(directory)) })
      : entry;
  }
  const canonical = documents.canonical as Data;
  const organization = canonical.organization as Data;
  const slots = Array.isArray(documents.modules.module_slots)
    ? (documents.modules.module_slots as unknown[])
    : [];
  const bySlotPath = new Map<string, unknown>();
  for (const slot of slots)
    if (isRecord(slot) && typeof slot.path === "string")
      if (!bySlotPath.has(slot.path))
        // A duplicated path is a declaration conflict already; the first wins
        // for display only.
        bySlotPath.set(slot.path, slot);
  const executable = result.admission === "executable";
  const state = result.resolution.state;
  const modules = (
    await Promise.all(
      result.entries.map(async (entry) => {
        if (entry.module === null) return [];
        const { teams, source, invalid } = slotTeams(
          bySlotPath.get(entry.path),
        );
        const apps =
          entry.kind === "module-observed" ? entry.apps.map(catalogApp) : [];
        const defaultApp =
          entry.kind === "module-observed" ? entry.defaultApp : null;
        // The Organization's gate comes first: it applies before any module,
        // and its modules' preparation is not inspected.
        const own: ModuleFinding = executable
          ? await moduleReason(
              entry,
              defaultApp,
              apps,
              join(directory, entry.path),
              directory,
              (runtime) => declaredSecretsFinding(runtime, false, environment),
            )
          : {};
        const reason = executable ? own.reason : "organization-not-executable";
        const file = executable ? own.file : undefined;
        const preparation = executable && own.preparationRefused === true;
        const url = repositoryPage(slotRemote(bySlotPath.get(entry.path)));
        // A module that was read is there; anything else may never have been
        // materialized here.
        const absent =
          entry.kind !== "module-observed" &&
          (await isAbsent(directory, entry.path));
        const absence = absent ? absenceOf(slots, entry.path) : undefined;
        return [
          Object.freeze({
            organization: result.company,
            module: entry.module,
            path: entry.path,
            teams: Object.freeze(teams),
            teamsSource: source,
            apps: Object.freeze(apps),
            defaultApp,
            ...defaultDisplay(entry, defaultApp),
            state,
            executable: reason === undefined,
            ...(reason === undefined ? {} : { reason }),
            ...(file === undefined ? {} : { file }),
            ...(preparation ? { preparationRefused: true } : {}),
            ...secretFields(executable ? own : {}),
            ...(invalid ? { issues: Object.freeze(["teams-invalid"]) } : {}),
            ...(url === null ? {} : { url }),
            ...(absent ? { absent: true as const } : {}),
            ...(absence === undefined ? {} : { absence }),
          } satisfies CatalogModule),
        ];
      }),
    )
  ).flat();
  const repositories = await Promise.all(
    result.repositories.map(
      async (slot): Promise<CatalogRepository> =>
        Object.freeze({
          slug: slot.id,
          path: slot.path,
          checkedOut: await isCheckedOut(directory, slot.path),
          url: repositoryPage(slotRemote(bySlotPath.get(slot.path))),
        }),
    ),
  );
  const guests = await Promise.all(
    (result.guests ?? []).map(async (slot): Promise<CatalogGuestModule> => {
      const checkedOut = await isCheckedOut(directory, slot.path);
      const display = checkedOut
        ? await observeSharedModuleDisplay(join(directory, slot.path))
        : undefined;
      return Object.freeze({
        organization: result.company,
        module: slot.id,
        path: slot.path,
        homeOrganization: slot.home,
        guest: true,
        checkedOut,
        url: repositoryPage(slotRemote(bySlotPath.get(slot.path))),
        ...(display === undefined ? {} : { display }),
      });
    }),
  );
  return Object.freeze({
    directory: name,
    organization: result.company,
    displayName:
      typeof organization.display_name === "string"
        ? organization.display_name
        : result.company,
    ...forgeLogin(organization),
    state,
    // The root's issues, then the inventory's (a slot without a usable id is
    // not a module row, but its conflict stays visible here).
    issues: Object.freeze([
      ...new Set([
        ...result.resolution.issues,
        ...result.issues.map((issue) => issue.code),
      ]),
    ]),
    executable,
    ...(executable ? {} : { reason: "organization-not-executable" as const }),
    teams: Object.freeze(declaredTeams(canonical)),
    modules: Object.freeze(modules),
    repositories: Object.freeze(repositories),
    ...(guests.length === 0 ? {} : { guests: Object.freeze(guests) }),
    ...(result.guestIssues === undefined
      ? {}
      : { guestIssues: Object.freeze([...result.guestIssues]) }),
    ...workspaceTabsOf(canonical),
  });
}

// The Organization's Workspace tabs, read only through its settings' one
// reader: an invalid section declares none.
function workspaceTabsOf(
  canonical: Data,
): Readonly<{ workspaceTabs?: readonly WorkspaceTab[] }> {
  const settings = organizationSettings(canonical);
  const tabs =
    settings.status === "valid" ? settings.values.workspace?.tabs : undefined;
  return tabs === undefined ? {} : { workspaceTabs: tabs };
}

// Two candidates declaring one slug make `<Org>/<Module>` ambiguous: both stay
// listed with their modules and neither executes.
function isolateDuplicates(
  organizations: CatalogOrganization[],
): CatalogOrganization[] {
  const counts = new Map<string, number>();
  for (const entry of organizations)
    if (entry.organization !== null) {
      const key = entry.organization.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return organizations.map((entry) =>
    entry.organization === null ||
    (counts.get(entry.organization.toLowerCase()) ?? 0) < 2
      ? entry
      : Object.freeze({
          ...entry,
          executable: false,
          reason: "organization-duplicate" as const,
          modules: Object.freeze(
            entry.modules.map((module) =>
              Object.freeze({
                ...module,
                executable: false,
                reason: "organization-duplicate" as const,
              }),
            ),
          ),
        }),
  );
}

// The Personalspace group, in the shape of an Organization named
// `personalspace` (launchpad-parity B11): no Organization documents, so no
// state, Teams or issues; executable means the module's own declaration
// admits a start of its default app. Its modules are read only from the
// Personalspace this Environment's GitHub account holds (#186): any other
// owner directory is listed with the reason and nothing of it is read.
// Never throws.
async function readCatalogPersonalspace(
  folder: string,
  holder: PersonalspaceHolderRead,
  /** What the Folder records of the Environment, for the declared secrets
   * (decision F46 as F53 amends it). */
  environment: () => Promise<SecretEnvironment>,
): Promise<CatalogOrganization | undefined> {
  const decided = await holder(folder).catch(() => ({
    kind: "blocked" as const,
    reason: "personalspace-unavailable" as const,
  }));
  if (decided.kind === "absent") return undefined;
  const group = (
    modules: readonly CatalogModule[],
    reason?: PersonalspaceReason,
    workspaceTabs?: readonly WorkspaceTab[],
  ): CatalogOrganization =>
    Object.freeze({
      directory: personalspaceName,
      organization: personalspaceName,
      displayName: "Personalspace",
      state: null,
      issues: Object.freeze([]),
      executable: reason === undefined,
      ...(reason === undefined ? {} : { reason }),
      teams: Object.freeze([]),
      modules: Object.freeze(modules),
      repositories: Object.freeze([]),
      ...(workspaceTabs === undefined ? {} : { workspaceTabs }),
    });
  if (decided.kind === "blocked") return group([], decided.reason);
  const space = decided.directory;
  let ids: string[];
  try {
    ids = await personalspaceModuleIds(space);
  } catch {
    return group([], "personalspace-unavailable");
  }
  const modules = await Promise.all(
    ids.map(async (id): Promise<CatalogModule> => {
      const moduleDirectory = join(space, "workspace", id);
      const observed = await observePersonalspaceModule(space, id)
        .then((read) => read.observed)
        .catch((error: unknown) => {
          // A refused directory of the module (decision F23), by its rule.
          const refused = checkoutRefusal(error, [moduleDirectory, space]);
          return refused === null
            ? { kind: "module-unavailable" as const }
            : { kind: refused.reason, file: refused.file };
        });
      const apps =
        observed.kind === "module-observed"
          ? observed.apps.map(catalogApp)
          : [];
      const defaultApp =
        observed.kind === "module-observed" ? observed.defaultApp : null;
      const own = await moduleReason(
        observed,
        defaultApp,
        apps,
        moduleDirectory,
        space,
        // A Personalspace module: the personal Environment's vault serves it
        // (decision F53 point 4), no other.
        (runtime) => declaredSecretsFinding(runtime, true, environment),
      );
      const { reason, file, preparationRefused } = own;
      return Object.freeze({
        organization: personalspaceName,
        module: id,
        path: `workspace/${id}`,
        teams: Object.freeze([]),
        teamsSource: "none",
        apps: Object.freeze(apps),
        defaultApp,
        ...defaultDisplay(observed, defaultApp),
        state: null,
        executable: reason === undefined,
        ...(reason === undefined ? {} : { reason }),
        ...(file === undefined ? {} : { file }),
        ...(preparationRefused ? { preparationRefused } : {}),
        ...secretFields(own),
      });
    }),
  );
  // Its own arrangement, in the shape of an Organization's tabs (root
  // decision 0261): read only from the held owner directory, like its modules.
  return group(modules, undefined, await personalspaceWorkspaceTabs(space));
}

/** The catalog of one Folder. Throws only when the Folder itself is not a
 * caller-owned, non-shared directory; a Folder without `organizations/` has
 * no Organizations, and every candidate below it fails on its own. On a
 * preset that has a Personalspace the catalog also carries its group, read
 * by `holder`'s decision whose Personalspace this Environment holds (#186):
 * a reader that cannot ask GitHub takes no owner directory for the
 * Operator's (`unverifiedPersonalspace`). In Služby serveru the catalog
 * also lists the services `services` reads from the handover (root decision
 * 0209 point 6): in the Productionspace of the Organization that owns this
 * Machine, or in a group of their own where the Folder holds none
 * (`serverServices`). On a Personal Environment with an AI pool of its own
 * the Personalspace group lists it (root decision 0181, addendum of
 * 2026-11-05). The Launchpad and `lazurio organization list` name
 * `handoverServerServices`, so both answer the same; every other reader
 * lists none. */
export async function readFolderCatalog(
  folder: string,
  holder: PersonalspaceHolderRead = unverifiedPersonalspace,
  services: () => Promise<ServerServices | null> = noServerServices,
): Promise<Catalog> {
  await inspectOwnedDirectory(folder);
  const root = join(folder, "organizations");
  const present = await lstat(root).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );
  const environment = folderSecretEnvironment(folder);
  const [personalspace, served] = await Promise.all([
    readCatalogPersonalspace(folder, holder, environment),
    services().catch(() => null),
  ]);
  const withPersonalspace =
    personalspace === undefined
      ? {}
      : { personalspace: withPersonalServices(personalspace, served) };
  // The Organizations with this Environment's services where they run: in
  // the owning Organization, or beside the Organizations in a group of
  // their own.
  const catalogOf = (
    organizations: readonly CatalogOrganization[],
  ): Catalog => {
    const listed = withServerServices(organizations, served);
    return Object.freeze({
      kind: "catalog",
      organizations: Object.freeze(listed.organizations),
      ...(listed.serverServices === undefined
        ? {}
        : { serverServices: listed.serverServices }),
      ...withPersonalspace,
    });
  };
  if (!present) return catalogOf([]);
  // `organizations/` holds the operator's checkouts and is the operator's own
  // (decision F23); the Folder above keeps the strict rule.
  await inspectCheckoutDirectory(root);
  const names = (await readdir(root, { withFileTypes: true }))
    // A directory, or a link that may name one (the reader refuses links and
    // so isolates it); files are not candidates. Hidden entries are not
    // candidates, as the resident's glob `organizations/*` never matched them;
    // `.cache`, `.git` and editor folders are the normal case.
    .filter(
      (entry) =>
        !entry.name.startsWith(".") &&
        (entry.isDirectory() || entry.isSymbolicLink()),
    )
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const organizations = await Promise.all(
    names.map((name) =>
      readCatalogOrganization(join(root, name), name, environment),
    ),
  );
  return catalogOf(isolateDuplicates(organizations));
}

/** Every module of the catalog, the Personalspace's last, optionally of one
 * Organization or of the Personalspace group. */
export function catalogModules(
  catalog: Catalog,
  organization?: CatalogOrganization,
): readonly CatalogModule[] {
  return (organization ? [organization] : catalogGroups(catalog)).flatMap(
    (entry) => entry.modules,
  );
}

/** The guest Modules of one Organization, or of every one, in catalog
 * order: never modules, listed beside them (DEV-6694). */
export function catalogGuests(
  catalog: Catalog,
  organization?: CatalogOrganization,
): readonly CatalogGuestModule[] {
  return (organization ? [organization] : catalog.organizations).flatMap(
    (entry) => entry.guests ?? [],
  );
}

/** The Organization a person names, under the one rule the Launchpad's routes
 * share (`selectCatalogOrganization`): its slug (case-insensitive, as GitHub),
 * otherwise its directory name exactly; undefined when neither matches or the
 * slug is ambiguous. */
export function findCatalogOrganization(
  catalog: Catalog,
  name: string,
): CatalogOrganization | undefined {
  const selection = selectCatalogOrganization(catalog, name);
  return selection.kind === "found" ? selection.organization : undefined;
}
