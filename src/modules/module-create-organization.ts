import { join } from "node:path";
import type { TeamPermission } from "../content/github";
import { repositoryPattern, sameRepository } from "../content/model";
import { inspectCheckoutDirectory } from "../folder/owned-directory";
import type { PresetName } from "../folder/presets";
import { readStateJson } from "../folder/read-state";
import { parseFolderPreferences } from "../folder/state";
import { type Catalog, readFolderCatalog } from "../organizations/catalog";
import {
  type CatalogOrganizationSelection,
  selectCatalogOrganization,
} from "../organizations/catalog-selection";
import { organizationDocumentFiles } from "../organizations/read-documents";
import { rootApplicationPaths } from "../organizations/repository-slots";
import { githubRemoteCoordinate } from "../providers/git-checkout";
import { readCheckoutFileBytes } from "../providers/owned-json";
import { carriedBun } from "../tools/environment-bun";
import {
  absent,
  confirmCommand,
  folderLeasePorts,
  locateTaskWorktree,
  type ModuleCreateHost,
  ModuleCreateRefusal,
  type ModuleCreateReport,
  type ModuleCreateRequest,
  occupied,
  planData,
  planDigest,
  type TaskWorktree,
} from "./module-create";
import { type MemberFounding, membersMayFound } from "./module-create-private";
import {
  type FoundedRepository,
  foundedState,
  foundingPage,
} from "./module-create-service";
import {
  declareOrganizationSlots,
  type OrganizationDocumentTexts,
} from "./organization-declaration";
import {
  assertSlug,
  assertStack,
  defaultScaffoldVersions,
  environmentPorts,
  type ModulePlacement,
  ModuleScaffoldError,
  type ModuleScaffoldPlan,
  type PortPool,
  personalModulePortPool,
  planModuleScaffold,
  type SlotDeclaration,
} from "./scaffold";
import { moduleTemplates } from "./scaffold-templates";

// `lazurio module create <Organization>/<slug>` (decision F52's addendum of
// 2026-10-14; Lazurio/LazurioPlatform#267): a module of an Organization of
// this Folder, in a private repository `<GitHub login>/<slug>` of that
// Organization, granted to the Teams the person names, checked out in the
// Organization root's `workspace/<slug>` and declared by a pull request into
// the Organization root from its task worktree. The plan, as for a personal
// module: every check reads only, and GitHub is asked only GETs. Who may:
// only an active Owner of the Organization, by GitHub's own live answer, the
// rule of the "+ Nový modul" tile (F36 addendum of 2026-10-04, root 0185
// point 6); a Team Environment never.
//
// `--private` founds a module of its creator alone (root decision 0254,
// "Member creation"; Lazurio/LazurioPlatform#675): no Teams, and the run
// verifies who reaches the repository before it pushes. An active Member may
// do it too where the root's `main` on GitHub says so
// (`membersMayFound`) and GitHub lets them create the repository, or where
// it says that the Organization's overview founds the repositories for them
// (`module-create-service.ts`): then the command creates none. Its slot is not declared: every reader takes a slot without Teams for the
// default Team's, so the report says the declaration is still missing.
//
// An Organization's root-level application slot (`rootApplicationPaths`:
// `mission-control`, `design-system`; Lazurio/LazurioPlatform#1436) is no
// workspace module: Mission Control and the design system are the
// Organization's shared ground beside its workspace (root decisions 0034 and
// 0236, `docs/organization-root-standard.md`), and the root declares their
// slots (the Organization template as planned slots). `module create
// <Organization>/mission-control` founds such a declared slot: the
// repository `<login>/mission-control`, placed at the root's
// `mission-control/` (never `workspace/`), with `--data` its data repository
// `<login>/mission-control-data` at the declared `mission-control/db`; the
// declaration updates the declared slots (status `active`, the remote, the
// Teams, the data mount, each only where the slot does not say it yet) and
// never adds a second slot of a path. A slot that already says something
// else (another repository, slug, branch, mount, or other Teams) is refused,
// never rewritten: the root's declaration is the Organization's own. A name
// of a root slot the root does not declare stays `reserved_slug`, and a
// person's module never takes one.

/** The permission each named Team gets on the new repository: Write, so its
 * Builders work through pull requests (root decision 0186 point 1: the
 * Teams on the module are its initial grant). */
export const moduleTeamPermission: TeamPermission = "push";

/** A Team the run grants the new repository: its slug in the Organization's
 * manifest, its slug on GitHub and the permission. */
export type TeamGrant = Readonly<{
  team: string;
  github: string;
  permission: TeamPermission;
}>;

export type PlannedOrganizationModule = Readonly<{
  scope: "organization";
  folder: string;
  organization: Readonly<{
    /** `company.slug`: the module's `company`. */
    slug: string;
    /** The GitHub login the repository is created under. */
    github: string;
    /** Its directory under `organizations/`. */
    directory: string;
    /** The Organization root's primary checkout. */
    root: string;
  }>;
  worktree: TaskWorktree | null;
  /** The documents the slot goes into, in the task worktree (or, without
   * one, the primary checkout), with their texts as the plan read them. */
  documents: Readonly<{
    directory: string;
    texts: OrganizationDocumentTexts;
  }>;
  /** `modules.manifest.json` of `documents`, for the report. */
  manifestPath: string;
  pool: PortPool;
  addsPool: false;
  plan: ModuleScaffoldPlan;
  moduleRoot: string;
  grants: readonly TeamGrant[];
  /** With `--private`: the creator's GitHub login, whose module alone it is
   * and beside whom only the Organization's Owners may reach it. */
  creator: string | null;
  /** With `creator`, where the Organization's overview founds the module's
   * repositories for its Members: each of them, and its page. Null where the
   * run creates them itself. */
  service: Readonly<{
    source: FoundedRepository;
    data: FoundedRepository | null;
  }> | null;
  /** A declared root-level application slot the module founds (#1436): the
   * slot as the run declares it, and its data slot's with `--data`; null for
   * a workspace module. */
  founding: Founding | null;
}>;

/** The declared root-level slots a module founds, as the run writes them
 * over the declared ones. */
export type Founding = Readonly<{
  slot: SlotDeclaration;
  data: SlotDeclaration | null;
}>;

type Data = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Data =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The descriptions of the repositories of an Organization's module. */
export const organizationModuleDescription = "Modul Lazuria.";
export const dataRepositoryDescription = "Data Modulu Lazuria (repository-db).";

/** The plan of an Organization's module (see the module comment). Throws a
 * refusal with its code. */
export async function planOrganizationModule(
  request: ModuleCreateRequest,
  host: ModuleCreateHost,
  report: ModuleCreateReport,
  scope: string,
  name: string,
): Promise<PlannedOrganizationModule> {
  report.scope = "organization";
  report.module.name = `${scope}/${name}`;
  report.module.slug = name;
  assertStack(request.stack);
  // A root-level application slot is founded only where the Organization's
  // root declares it, which is read below (step 4).
  // One is the Organization's shared ground, so never its creator's alone.
  const creatorOnly = request.private === true;
  const rootSlot = !creatorOnly && rootApplicationPaths.has(name);
  const slug = rootSlot ? name : assertSlug(name);
  const teams = [...(request.teams ?? [])];
  if (creatorOnly && teams.length > 0)
    throw new ModuleCreateRefusal(
      "private-with-teams",
      "A private module is its creator's alone, so it names no Teams.",
      "Choose with the user: --private for them alone, or --teams for the Teams that work on it.",
    );
  if (!creatorOnly && teams.length === 0)
    throw new ModuleCreateRefusal(
      "teams-required",
      "An Organization's module names its Teams: they are its slot's teams and its first grants on GitHub.",
      "Ask the user which Teams work on the module and name them with --teams <team,team>.",
    );

  // 1. Not a Team Environment: it acts under the Team's brokered identity
  // and never founds modules (root 0185 point 6, F36 addendum).
  // Fail closed: a Folder whose preset cannot be read might be one.
  const preset = await folderPreset(request.folder);
  if (preset === null)
    throw new ModuleCreateRefusal(
      "folder-unavailable",
      "This Folder's preferences cannot be read, so it is not known whether this is a Team Environment, which never creates modules.",
      "Repair the Folder (lazurio doctor shows how), then run the command again.",
    );
  if (preset === "hosted-organization-team")
    throw new ModuleCreateRefusal(
      "team-environment",
      "A Team Environment does not create modules: it acts under its Team's identity, which founds no repository of the Organization.",
      "Stop and prepare a request with the skill admin-request: an active Organization Owner creates the module from their own Environment.",
    );

  // 2. The Organization: one of this Folder's, resolving cleanly.
  const catalog = await readFolderCatalog(request.folder).catch(() => null);
  const selection =
    catalog === null
      ? ({ kind: "missing" } as const)
      : byGitHubLogin(
          catalog,
          scope,
          selectCatalogOrganization(catalog, scope),
        );
  if (selection.kind === "ambiguous")
    throw new ModuleCreateRefusal(
      "organization_ambiguous",
      `More than one Organization of this Folder is ${scope}.`,
      "Leave one checkout of the Organization in organizations/; lazurio organization list shows them.",
    );
  if (
    selection.kind === "missing" ||
    selection.organization === catalog?.personalspace
  )
    throw new ModuleCreateRefusal(
      "organization_not_found",
      `No Organization of this Folder is ${scope}.`,
      "Name the Organization by its slug as lazurio organization list shows it; an Organization that is not installed here is installed with lazurio organization install.",
    );
  const entry = selection.organization;
  if (entry.organization === null || !entry.executable)
    throw new ModuleCreateRefusal(
      "organization_manifest_not_mutation_safe",
      `The Organization root organizations/${entry.directory} resolves ${entry.state ?? "unreadable"}${entry.issues.length > 0 ? ` (${entry.issues.join(", ")})` : ""}; a module is declared only in a root that resolves cleanly.`,
      "Repair the Organization root first (see lazurio organization list --json), then run the command again.",
    );
  if (entry.forgeLogin === undefined)
    throw new ModuleCreateRefusal(
      "organization-not-bound",
      `The Organization ${entry.organization} names no GitHub login in lazurio.organization.json.`,
      "The Organization Admin binds the Organization to its GitHub Organization first.",
    );
  const github = entry.forgeLogin;
  const root = join(request.folder, "organizations", entry.directory);
  report.organization = {
    slug: entry.organization,
    github,
    directory: entry.directory,
  };

  // 3. Who asks: an active Owner of the Organization, by GitHub's answer.
  const viewer = await host.github.viewer();
  if (viewer.kind === "signed-out")
    throw new ModuleCreateRefusal(
      "github-signed-out",
      "gh is not signed in on this Environment.",
      "Sign in to GitHub here (gh auth login), then run the command again.",
    );
  if (viewer.kind === "unavailable")
    throw new ModuleCreateRefusal(
      "github-unavailable",
      "GitHub did not say who gh is signed in as.",
      "GitHub did not answer; run the command again in a moment.",
    );
  const membership = await host.github.membership(github);
  if (membership.kind === "unavailable")
    throw new ModuleCreateRefusal(
      "github-unavailable",
      `GitHub did not answer the membership of ${viewer.viewer.login} in ${github}.`,
      "GitHub did not answer; run the command again in a moment.",
    );
  const active = membership.kind === "member" && membership.state === "active";
  const owner = active && membership.role === "admin";
  const member =
    active && !owner && creatorOnly
      ? await memberAdmitted(root, github, host)
      : false;
  if (!owner && member === false)
    throw new ModuleCreateRefusal(
      "organization-owner-required",
      `${viewer.viewer.login}, as whom gh is signed in here, is no active Owner of ${github}: the command requires GitHub ownership.`,
      `Stop and prepare a request with the skill admin-request: any active Owner of ${github} can create the module, and lazurio organization role ${github} lists them.`,
    );

  // 4. The layout: the task worktree and the documents the slot goes into.
  // A private module declares nothing, so it needs no worktree.
  const worktree = creatorOnly
    ? null
    : await locateTaskWorktree(request.cwd, root, host.git);
  report.worktree =
    worktree === null ? null : { path: worktree.path, branch: worktree.branch };
  const documentsDirectory = worktree === null ? root : worktree.path;
  const texts = await readOrganizationDocumentTexts(documentsDirectory);
  const manifestPath = join(
    documentsDirectory,
    organizationDocumentFiles.modules,
  );
  // The documents resolve cleanly where the slot goes (the task branch may
  // differ from the primary checkout the catalog read).
  try {
    declareOrganizationSlots(texts, []);
  } catch (error) {
    if (!(error instanceof ModuleScaffoldError)) throw error;
    throw new ModuleCreateRefusal(
      "organization_manifest_not_mutation_safe",
      `${documentsDirectory}: ${error.message}`,
      "Repair the Organization's documents in the task branch (or rebase it on main), then run the command again.",
    );
  }
  const canonical = JSON.parse(texts.canonical) as Data;
  const pool = organizationPool(canonical.module_port_pool);
  report.manifest =
    pool === null
      ? null
      : { path: manifestPath, module_port_pool: pool, adds_pool: false };
  const declaredTeams = (
    Array.isArray(canonical.teams) ? canonical.teams : []
  ).filter(isRecord);
  // A workspace slot the root declares as planned is founded in place too
  // (the Organization template plans `workspace/knowledgebase`).
  const placement: ModulePlacement = rootSlot ? "root" : "workspace";
  const slotPath = rootSlot ? slug : `workspace/${slug}`;
  const declaredRoot =
    rootSlot || (!creatorOnly && plannedSlot(texts.modules, slotPath))
      ? declaredSlots(texts.modules, slotPath, request.data === true)
      : null;
  const workspace = join(root, "workspace");
  const parent = placement === "root" ? root : workspace;
  const moduleRoot = join(parent, slug);
  report.module_root = moduleRoot;
  if (placement === "workspace" && !(await absent(workspace)))
    try {
      await inspectCheckoutDirectory(workspace);
    } catch {
      throw new ModuleCreateRefusal(
        "organization-workspace-unavailable",
        `${workspace} is not a real directory of your own account.`,
        "workspace/ of the Organization root must be a real directory of your account.",
      );
    }
  // As a directory (`workspace/<slug>/`, `mission-control/`): roots ignore
  // `/workspace/*/` and `/mission-control/`, which Git applies only to a
  // directory, and this one does not exist yet.
  const ignored = await host.git.ignored(root, `${slotPath}/`);
  if (ignored === null)
    throw new ModuleCreateRefusal(
      "organization-workspace-unavailable",
      `Git could not say whether the Organization root ignores ${placement === "root" ? slug : "workspace/<slug>"}.`,
      "Check that the Organization root is a Git checkout and git runs here, then run the command again.",
    );
  if (!ignored)
    throw placement === "root"
      ? new ModuleCreateRefusal(
          "organization-root-slot-tracked",
          `The Organization root's Git does not ignore ${slug}/: the module there would become part of the Organization root repository.`,
          `Let the Organization root's .gitignore ignore /${slug}/ (as the Organization template does) in a pull request, then run the command again.`,
        )
      : new ModuleCreateRefusal(
          "organization-workspace-tracked",
          `The Organization root's Git does not ignore workspace/${slug}: a module there would become part of the Organization root repository.`,
          "Let the Organization root's .gitignore ignore workspace/*/ (as the Organization template does) in a pull request, then run the command again.",
        );
  if (await occupied(parent, slug))
    throw new ModuleCreateRefusal(
      "directory_exists",
      `${moduleRoot} already exists (letter case ignored); a module is never written over an existing directory.`,
      placement === "root"
        ? `Work in the existing ${slug}; the Organization's ${slug} is founded once.`
        : "Choose another slug, or work in the existing module.",
    );

  // 5. The plan (the generator, F52): slug, Teams of the roster, slot, lease.
  // The declared root slots it founds are its own, not another's.
  const founded = (item: unknown) =>
    declaredRoot !== null &&
    isRecord(item) &&
    (item.path === slotPath || item.path === `${slotPath}/db`);
  const primarySlots = (await primaryModuleSlots(root)).filter(
    (item) => !founded(item),
  );
  const planned = planModuleScaffold({
    owner: {
      kind: "organization",
      slug: entry.organization,
      githubOrg: github,
      teams: declaredTeams
        .map((team) => team.slug)
        .filter((team): team is string => typeof team === "string"),
    },
    slug,
    stack: request.stack,
    displayName: request.name,
    teams,
    port: request.port ?? null,
    pool,
    existingSlots: [
      ...primarySlots,
      ...(
        (JSON.parse(texts.modules) as { module_slots: unknown[] })
          .module_slots ?? []
      ).filter((item) => !founded(item)),
    ],
    takenPorts: [
      ...(await folderLeasePorts(request.folder, null)),
      ...environmentPorts,
    ],
    templates: host.templates ?? moduleTemplates,
    versions: { bun: carriedBun, ...defaultScaffoldVersions },
    data: request.data,
    placement,
  });
  const founding =
    declaredRoot === null
      ? null
      : planFounding(texts, declaredRoot, planned, `${github}/${slug}`);

  // 6. Each Team on GitHub: by its bound slug and id, else by its slug.
  const grants: TeamGrant[] = [];
  for (const team of planned.slot.teams ?? []) {
    const declared = declaredTeams.find((item) => item.slug === team);
    const binding = isRecord(declared?.forge_binding)
      ? declared.forge_binding
      : null;
    const bound = isRecord(binding?.team) ? binding.team : null;
    const githubSlug =
      typeof bound?.asserted_slug === "string" ? bound.asserted_slug : team;
    const answer = await host.github.team(github, githubSlug);
    if (answer.kind === "unavailable")
      throw new ModuleCreateRefusal(
        "github-unavailable",
        `GitHub did not answer whether ${github} has the Team ${githubSlug}.`,
        "GitHub did not answer; run the command again in a moment.",
      );
    if (answer.kind === "missing")
      throw new ModuleCreateRefusal(
        "team-not-on-github",
        `${github} has no Team ${githubSlug} on GitHub that ${viewer.viewer.login} can see, for the Team ${team} of the Organization's manifest.`,
        "Choose Teams that exist on GitHub, or ask the Organization Admin to create the Team (and bind it in lazurio.organization.json).",
      );
    if (
      typeof bound?.id === "string" &&
      bound.id !== String(answer.team.databaseId)
    )
      throw new ModuleCreateRefusal(
        "team-binding-mismatch",
        `The Team ${team} is bound to the GitHub Team id ${bound.id}, but ${github}'s Team ${githubSlug} is ${answer.team.databaseId}.`,
        "The Organization Admin corrects the Team's binding in lazurio.organization.json first.",
      );
    grants.push(
      Object.freeze({
        team,
        github: answer.team.slug,
        permission: moduleTeamPermission,
      }),
    );
  }

  // 7. The repository `<login>/<slug>`: never one that exists.
  const fullName = `${github}/${slug}`;
  const service =
    member === "service"
      ? await planService(
          entry.organization,
          github,
          slug,
          planned,
          viewer.viewer.login,
          host,
        )
      : null;
  const existing =
    service === null
      ? await host.github.repository(github, slug)
      : ({ kind: "missing" } as const);
  if (existing.kind === "observed")
    throw new ModuleCreateRefusal(
      "repository-exists",
      `GitHub already has ${existing.repository.fullName} (names are compared ignoring letter case); an existing repository is never taken over.`,
      "Ask the user for another name of the module (its slug).",
    );
  if (existing.kind === "unavailable")
    throw new ModuleCreateRefusal(
      "github-unavailable",
      `GitHub did not answer whether ${fullName} exists.`,
      "GitHub did not answer; run the command again in a moment.",
    );
  await planData(
    report,
    planned,
    github,
    moduleRoot,
    host.github,
    service !== null,
  );
  if (report.data !== null && founding?.data) report.data.slot = founding.data;

  const resolvedPool = pool as PortPool;
  report.status = "actionable";
  report.reason = "scaffold_planned";
  report.module.display_name = planned.displayName;
  report.repository = {
    full_name: fullName,
    private: true,
    create: service === null,
  };
  if (service !== null)
    report.founding = [
      service.source,
      ...(service.data === null ? [] : [service.data]),
    ].map(({ owner, name, page }) => ({
      repository: `${owner}/${name}`,
      page,
    }));
  report.teams = grants.map((grant) => ({
    slug: grant.team,
    github_slug: grant.github,
    permission: grant.permission,
  }));
  report.slot = founding?.slot ?? planned.slot;
  report.lease = planned.lease;
  report.files = planned.files.map((file) => ({
    path: file.path,
    bytes: Buffer.byteLength(file.content),
    ...(file.mode === undefined ? {} : { mode: file.mode }),
  }));
  report.generated_by_install = [...planned.generatedByInstall];
  report.tree_hash = planned.treeHash;
  report.warnings.push(...planned.warnings);
  if (creatorOnly) {
    report.access = "creator";
    if (service === null)
      report.warnings.push(
        `GitHub makes ${viewer.viewer.login} an admin of the repository. Sharing it or making it public there is a decision of its own, which this plan does not contain.`,
        `GitHub Apps that ${github} installed on all its repositories reach this one too, and GitHub does not list them to a Member.`,
      );
  }
  report.manifest = {
    path: manifestPath,
    module_port_pool: resolvedPool,
    adds_pool: false,
  };
  report.plan = planDigest({
    repository: fullName,
    plan: planned,
    pool: resolvedPool,
    addsPool: false,
    organization: { slug: entry.organization, github },
    grants,
    ...(creatorOnly ? { access: "creator" as const } : {}),
    ...(service === null ? {} : { service: true as const }),
    ...(founding === null ? {} : { founding }),
  });
  return Object.freeze({
    scope: "organization" as const,
    folder: request.folder,
    organization: Object.freeze({
      slug: entry.organization,
      github,
      directory: entry.directory,
      root,
    }),
    worktree,
    documents: Object.freeze({ directory: documentsDirectory, texts }),
    manifestPath,
    pool: resolvedPool,
    addsPool: false as const,
    plan: planned,
    moduleRoot,
    grants: Object.freeze(grants),
    creator: creatorOnly ? viewer.viewer.login : null,
    service,
    founding,
  });
}

/** The repositories the Organization's overview founds for the Member, with
 * their pages. Each is absent, or founded there and still empty, or the
 * plan's own data an earlier run put in; any other is never taken over. */
async function planService(
  organization: string,
  github: string,
  slug: string,
  planned: ModuleScaffoldPlan,
  creator: string,
  host: ModuleCreateHost,
): Promise<NonNullable<PlannedOrganizationModule["service"]>> {
  const target = (name: string, data: boolean): FoundedRepository => ({
    owner: github,
    name,
    creator,
    page: foundingPage(organization, {
      name,
      description: data
        ? dataRepositoryDescription
        : organizationModuleDescription,
      data,
    }),
    ...(data && planned.data !== null
      ? { continues: planned.data.branch }
      : {}),
  });
  const source = target(slug, false);
  const data =
    planned.data === null ? null : target(planned.data.repository, true);
  for (const each of data === null ? [source] : [source, data]) {
    const state = await foundedState(host.github, each);
    if (state.kind === "unavailable")
      throw new ModuleCreateRefusal(
        "github-unavailable",
        `GitHub did not answer about ${each.owner}/${each.name}.`,
        "GitHub did not answer; run the command again in a moment.",
      );
    if (state.kind === "other")
      throw new ModuleCreateRefusal(
        each === data ? "data-repository-exists" : "repository-exists",
        `GitHub already has ${each.owner}/${each.name}, and ${state.detail}; an existing repository is never taken over.`,
        `If ${creator} founded this module before and the command was interrupted after it put the content in, clone it into the Organization root's workspace/${slug}${data === null ? "" : ` and mount its data as its db/ with repository-db init`}. Otherwise ask the user for another name of the module (its slug).`,
      );
  }
  return Object.freeze({ source, data });
}

/** Whether and how the Organization lets its Members found private modules
 * (`membersMayFound`). The checkout's own locator only says which repository
 * to expect among the published roots; it decides nothing. */
async function memberAdmitted(
  root: string,
  organization: string,
  host: ModuleCreateHost,
): Promise<MemberFounding | false> {
  const { root_repository: declared } = JSON.parse(
    (await readOrganizationDocumentTexts(root)).canonical,
  ) as { root_repository?: { locator?: unknown } | null };
  if (typeof declared?.locator !== "string") return false;
  const answer = await membersMayFound(
    host.github,
    organization,
    declared.locator,
  );
  if (answer === "unavailable")
    throw new ModuleCreateRefusal(
      "github-unavailable",
      `GitHub gave no whole answer about the root of ${organization}, which says whether its Members may found private modules.`,
      `Run the command again in a moment. If it stays, check that ${declared.locator}, which the checkout names as the root, is the Organization's root on GitHub.`,
    );
  return answer;
}

// ---- a declared root-level application slot (#1436) ------------------------

/** The statuses of a declared slot a module may found: planned, or declared
 * active (or without a status) with no repository yet. */
const foundable = (status: unknown) =>
  status === undefined ||
  status === "planned_slot" ||
  status === "planned" ||
  status === "active";

type DeclaredRoot = Readonly<{ slot: Data; data: Data | null }>;

const slotAt = (modulesText: string) => {
  const slots = (JSON.parse(modulesText) as { module_slots?: unknown })
    .module_slots;
  const declared = (Array.isArray(slots) ? slots : []).filter(isRecord);
  return (path: string) => declared.find((item) => item.path === path);
};

/** Whether the root declares `path` as a place kept for a module. An active
 * slot is a module that is there, whose slug stays taken. */
const plannedSlot = (modulesText: string, path: string): boolean =>
  ["planned_slot", "planned"].includes(
    String(slotAt(modulesText)(path)?.status),
  );

/** The root's declared slot at `slug`, a root-level application's name or
 * `workspace/<slug>` (and its `/db` with `--data`), or the refusal:
 * `reserved_slug` where the root does not declare the slot,
 * `root-slot-data-undeclared` where it declares no data slot below it. */
function declaredSlots(
  modulesText: string,
  slug: string,
  data: boolean,
): DeclaredRoot {
  const at = slotAt(modulesText);
  const slot = at(slug);
  if (slot === undefined || !foundable(slot.status))
    throw new ModuleCreateRefusal(
      "reserved_slug",
      `${slug} is a root-level application slot of an Organization, founded only where the Organization root declares it (path ${slug} in modules.manifest.json, planned or active); ${slot === undefined ? "this root does not declare it" : `this root declares it ${JSON.stringify(slot.status)}`}.`,
      `Declare the slot ${slug} in the Organization root's modules.manifest.json (as the Organization template does) in a pull request, then run the command again.`,
    );
  if (!data) return Object.freeze({ slot, data: null });
  const database = at(`${slug}/db`);
  if (database === undefined || !foundable(database.status))
    throw new ModuleCreateRefusal(
      "root-slot-data-undeclared",
      `--data mounts the module's data at ${slug}/db, which the Organization root does not declare (planned or active).`,
      `Declare the slot ${slug}/db in the Organization root's modules.manifest.json in a pull request first (as the Organization template does for mission-control/db), or leave out --data.`,
    );
  return Object.freeze({ slot, data: database });
}

/** The declared slots as the run writes them (`founding`), verified to
 * resolve with the root's documents before anything is created. */
function planFounding(
  texts: OrganizationDocumentTexts,
  declared: DeclaredRoot,
  planned: ModuleScaffoldPlan,
  repository: string,
): Founding {
  const slot = foundSlot(declared.slot, planned.slot, repository);
  const data =
    declared.data === null || planned.data === null
      ? null
      : foundSlot(declared.data, planned.data.slot, `${repository}-data`);
  try {
    declareOrganizationSlots(
      texts,
      data === null ? [slot] : [slot, data],
      "replace",
    );
  } catch (error) {
    if (!(error instanceof ModuleScaffoldError)) throw error;
    throw new ModuleCreateRefusal(
      "root-slot-mismatch",
      `With the founded slot ${slot.path} the Organization root would not resolve: ${error.message}`,
      "Correct the slot in the Organization root's modules.manifest.json in a pull request, then run the command again.",
    );
  }
  return Object.freeze({ slot, data });
}

/**
 * A declared slot founded by a new module: its own members kept in their
 * order, `status` `active`, and each member of the generated slot it does not
 * declare yet added (one level deep in `git` and `repository_db`). What it
 * declares already must agree with the module: the same repository in
 * every remote, the same slug (the module's id), branch and mount, and the
 * same Teams; anything else is refused (`root-slot-mismatch`,
 * `root-slot-teams-differ`), never rewritten.
 */
export function foundSlot(
  declared: Data,
  generated: SlotDeclaration,
  repository: string,
): SlotDeclaration {
  const mismatch = (member: string, value: unknown, wanted: unknown) =>
    new ModuleCreateRefusal(
      "root-slot-mismatch",
      `The Organization root declares the slot ${generated.path} with ${member} ${JSON.stringify(value)}, but the module founds it with ${JSON.stringify(wanted)}.`,
      `Correct ${member} of the slot ${generated.path} in the Organization root's modules.manifest.json in a pull request (or remove it there to let the run write it), then run the command again.`,
    );
  const merged: Record<string, unknown> = { ...declared };
  for (const [key, value] of Object.entries(generated)) {
    const own = merged[key];
    if (!Object.hasOwn(merged, key)) merged[key] = value;
    else if (isRecord(own) && isRecord(value))
      merged[key] = {
        ...own,
        ...Object.fromEntries(
          Object.entries(value).filter(
            ([member]) => !Object.hasOwn(own, member),
          ),
        ),
      };
  }
  merged.status = "active";
  // The slug names the repository the slot holds: the module's, and its
  // data slot's (`<slug>-data`) alike (#1473 review).
  if (merged.slug !== generated.slug)
    throw mismatch("slug", merged.slug, generated.slug);
  const git = isRecord(merged.git) ? merged.git : {};
  const database = isRecord(merged.repository_db) ? merged.repository_db : {};
  const wanted = isRecord(generated.git) ? generated.git : {};
  if (git.branch !== wanted.branch)
    throw mismatch("git.branch", git.branch, wanted.branch);
  if (merged.materialization !== generated.materialization)
    throw mismatch(
      "materialization",
      merged.materialization,
      generated.materialization,
    );
  const generatedDatabase = isRecord(generated.repository_db)
    ? generated.repository_db
    : null;
  if (
    generatedDatabase !== null &&
    database.branch !== generatedDatabase.branch
  )
    throw mismatch(
      "repository_db.branch",
      database.branch,
      generatedDatabase.branch,
    );
  for (const [member, remote] of [
    ["git.url", git.url],
    ["repo", merged.repo],
    ["repository", merged.repository],
    ["repository_db.url", database.url],
    ["repository_db.repo", database.repo],
  ] as const) {
    if (remote === undefined) continue;
    const text = typeof remote === "string" ? remote.trim() : "";
    const coordinate =
      githubRemoteCoordinate(text) ??
      (repositoryPattern.test(text) ? text.replace(/\.git$/, "") : null);
    if (coordinate === null || !sameRepository(coordinate, repository))
      throw mismatch(member, remote, repository);
  }
  const teams = Array.isArray(generated.teams) ? generated.teams : [];
  if (Array.isArray(declared.teams)) {
    const same =
      declared.teams.length === teams.length &&
      teams.every((team) => (declared.teams as unknown[]).includes(team));
    if (!same)
      throw new ModuleCreateRefusal(
        "root-slot-teams-differ",
        `The Organization root declares the slot ${generated.path} for the Teams ${JSON.stringify(declared.teams)}, not ${JSON.stringify(teams)} of --teams; the root's Teams are not changed by founding it.`,
        `Name the Teams the root declares: --teams ${declared.teams.join(",")}; another set of Teams is a pull request into the Organization root first.`,
      );
  }
  return Object.freeze(merged as SlotDeclaration);
}

/** Where an Organization root's task worktrees live: beside its own files,
 * in `.worktrees/root/<task>` (the root's worktree discipline). */
export const organizationTaskWorktrees = (root: string) =>
  join(root, ".worktrees", "root");

/** The dry run's next steps for an Organization's module. */
export function organizationDryRunSteps(
  report: ModuleCreateReport,
  module: PlannedOrganizationModule,
  request: ModuleCreateRequest,
): string[] {
  const steps: string[] = [];
  const worktree = module.worktree?.linked ? module.worktree.path : null;
  const { root } = module.organization;
  if (module.service !== null)
    return [
      `Show the user this plan in the thread: the private repository ${report.repository?.full_name} of the Organization${report.data === null ? "" : ` and its data in ${report.data.repository.full_name}`}, reached only by ${module.creator}, the Organization's Owners and the GitHub Apps they confirmed, the stack ${module.plan.stack}, the files and the port ${module.plan.lease?.port ?? "(none, no app)"}, and that the Organization's list will not show it yet. Go on only after they confirm it.`,
      `Then start, in the background, because it waits for the user: ${confirmCommand(request, report.plan as string)}`,
      `While it runs, give the user ${report.founding?.length === 1 ? "this page" : "these pages, to go through in this order"}: ${report.founding?.map(({ page }) => page).join(" then ")}. There they sign in themselves and press Create; each page then checks who can get in and lets the command put the content in. Never press it for them.`,
    ];
  if (module.creator !== null)
    return [
      `Show the user this plan in the thread: the private repository ${report.repository?.full_name} of the Organization${report.data === null ? "" : ` and its data in ${report.data.repository.full_name}`}, reached only by ${module.creator} and the Organization's Owners, the stack ${module.plan.stack}, the files and the port ${module.plan.lease?.port ?? "(none, no app)"}, and that the Organization's list will not show it yet. Create it only after they confirm it.`,
      `Then: ${confirmCommand(request, report.plan as string)}`,
    ];
  if (worktree === null)
    steps.push(
      `The real run needs a task worktree of the Organization root in ${organizationTaskWorktrees(root)}: git -C '${root}' worktree add -b <branch> '${join(organizationTaskWorktrees(root), "<task>")}' main.`,
    );
  steps.push(
    `Show the user this plan in the thread: the private repository ${report.repository?.full_name} of the Organization${module.founding === null ? "" : `, founding the Organization root's declared slot ${module.founding.slot.path}${module.founding.data === null ? "" : ` and ${module.founding.data.path}`}`}, the Teams ${module.grants.map((grant) => `${grant.team} (${grant.permission})`).join(", ")}, the stack ${module.plan.stack}, the files and the port ${module.plan.lease?.port ?? "(none, no app)"}. Create it only after they confirm it.`,
    `Then, from ${worktree === null ? "the task worktree" : worktree}: ${confirmCommand(request, report.plan as string)}`,
  );
  return steps;
}

/** The Launchpad's selection (the slug, else the directory), and where it
 * finds none, the one Organization bound to that GitHub login: the "+ Nový
 * modul" prompt names an Organization by its login, which may differ from
 * its slug. */
function byGitHubLogin(
  catalog: Catalog,
  name: string,
  selection: CatalogOrganizationSelection,
): CatalogOrganizationSelection {
  if (selection.kind !== "missing") return selection;
  const bound = catalog.organizations.filter(
    (entry) => entry.forgeLogin?.toLowerCase() === name.toLowerCase(),
  );
  if (bound.length > 1) return { kind: "ambiguous", candidates: bound };
  const [only] = bound;
  return only === undefined ? selection : { kind: "found", organization: only };
}

// ---- reads -------------------------------------------------------------------

/** The Folder's recorded preset; null when the Folder's state cannot be
 * read. */
async function folderPreset(folder: string): Promise<PresetName | null> {
  try {
    return parseFolderPreferences(
      await readStateJson(join(folder, ".lazurio"), "preferences.json"),
    ).preset.name;
  } catch {
    return null;
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      await readCheckoutFileBytes(path),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw new ModuleCreateRefusal(
      "manifest_invalid",
      `${path} cannot be read as a file of your own checkout.`,
    );
  }
}

/** The texts of an Organization root's three documents in `directory`. */
export async function readOrganizationDocumentTexts(
  directory: string,
): Promise<OrganizationDocumentTexts> {
  const [canonical, modules, legacy] = await Promise.all([
    readText(join(directory, organizationDocumentFiles.canonical)),
    readText(join(directory, organizationDocumentFiles.modules)),
    readText(join(directory, organizationDocumentFiles.legacy)),
  ]);
  if (modules === null)
    throw new ModuleCreateRefusal(
      "modules_manifest_missing",
      `${join(directory, organizationDocumentFiles.modules)} is missing: the Organization declares its modules there.`,
      "Run the command from a task worktree of the Organization root.",
    );
  if (canonical === null)
    throw new ModuleCreateRefusal(
      "organization_manifest_not_mutation_safe",
      `${join(directory, organizationDocumentFiles.canonical)} is missing.`,
      "Run the command from a task worktree of the Organization root.",
    );
  return Object.freeze({ canonical, modules, legacy });
}

// The slots of the primary checkout, which the task branch may lack.
async function primaryModuleSlots(root: string): Promise<readonly unknown[]> {
  const text = await readText(join(root, organizationDocumentFiles.modules));
  try {
    const slots = (JSON.parse(text ?? "{}") as { module_slots?: unknown })
      .module_slots;
    return Array.isArray(slots) ? slots : [];
  } catch {
    return [];
  }
}

/** The Organization's `module_port_pool`, which never overlaps the reserved
 * personal range (HumanAndMachines/Lazurio#545); null without one (the
 * generator refuses `pool_missing` for a module with an app). */
function organizationPool(value: unknown): PortPool | null {
  if (!isRecord(value)) return null;
  const { start, end } = value as { start?: unknown; end?: unknown };
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (
    start <= personalModulePortPool.end &&
    end >= personalModulePortPool.start
  )
    throw new ModuleCreateRefusal(
      "organization-pool-invalid",
      `The Organization's module_port_pool ${start}-${end} overlaps ${personalModulePortPool.start}-${personalModulePortPool.end}, the range reserved for personal modules.`,
      "The Organization Admin moves the module_port_pool out of the reserved range (100 ports disjoint from every other Organization's).",
    );
  return { start, end };
}
