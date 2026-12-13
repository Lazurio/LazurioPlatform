import { createHash } from "node:crypto";
import { array, object, text } from "../modules/manifest";
import { canonicalJson } from "../modules/scaffold";
import { parseCanonicalOrganization } from "./canonical-manifest";
import { organizationDocumentFiles } from "./read-documents";
import { resolveOrganizationRootDocuments } from "./root-resolution";

// `lazurio organization create <Login> --plan` (LZD-0045 Z1, first round):
// the plan of founding a new Organization from one founding source and one
// released Organization root template, without writing anything anywhere.
//
// What this file does and what it does not:
// - It generates the Organization's canonical manifest and its modules
//   manifest from the template's own manifests, and accepts them only when
//   the readers every Lazurio uses accept them (`parseCanonicalOrganization`,
//   `resolveOrganizationRootDocuments`): there is no second generator to
//   drift from the reader (the lesson of LazurioPlatform#1094).
// - It names the root's initial content file by file, verified against the
//   template's `lazurio.template.json`, and gives the whole plan a digest, so
//   the same source and the same release always give the same plan.
// - It compares the plan with an observed state of GitHub and names every
//   deviation, and it lists what only the Organization's Owner can do.
// - It never creates, grants, installs or applies: `--apply` is a later
//   round, and nothing here decides who may run it.
//
// Decision 0254 sets two boundaries this plan keeps. A GitHub Organization
// for Lazurio is created new; an existing one that holds historical source
// code is not connected (point 11), so an observed Organization with
// repositories the plan does not create is refused, never adopted. And
// ordinary work in Chat needs no GitHub, only direct work with source code
// does (point 15), so the plan asks for the GitHub accounts of the Owners
// only, never of every member.

export const foundingSourceSchema = "lazurio.organization-founding.v1";
export const foundingPlanSchema = "lazurio.organization-founding-plan.v1";
export const observedStateSchema = "lazurio.organization-observed.v1";
const templateSchema = "lazurio.template.v1";

const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const teamSlug = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;
const repositoryName = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const release = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const commit = /^[0-9a-f]{40}$/;
const sha256 = /^[0-9a-f]{64}$/;
const displayText = /^\S(?:.{0,198}\S)?$/;
const relativePath = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\0\\]+$/;

/** A source, template or observed state Lazurio refuses, with a stable code
 * (the `--json` answer and the tests name it). */
export class FoundingRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const refuse = (code: string, message: string): never => {
  throw new FoundingRefusal(code, message);
};

/** Runs a structural reader and turns its error into one refusal code. */
function read<T>(code: string, what: string, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof FoundingRefusal) throw error;
    return refuse(code, `${what}: ${(error as Error).message}`);
  }
}

export type FoundingTeam = Readonly<{
  slug: string;
  display_name: string;
  default: boolean;
  description?: string;
}>;

/** The founding source: who the Organization is, who owns it, its Teams and
 * the exact template release it is founded from. */
export type FoundingSource = Readonly<{
  login: string;
  display_name: string;
  owners: readonly string[];
  teams: readonly FoundingTeam[];
  template: Readonly<{ repository: string; release: string; commit: string }>;
}>;

export function parseFoundingSource(input: unknown): FoundingSource {
  const value = read("source_invalid", "Founding source", () =>
    object(
      input,
      ["schema_version", "login", "display_name", "owners", "template"],
      ["teams"],
    ),
  );
  if (value.schema_version !== foundingSourceSchema)
    refuse(
      "source_schema_unsupported",
      `The founding source must declare schema_version ${foundingSourceSchema}.`,
    );
  const name = read("source_login_invalid", "login", () =>
    text(value.login, login),
  );
  const display = read("source_display_name_invalid", "display_name", () =>
    text(value.display_name, displayText),
  );
  const owners = read("source_owners_invalid", "owners", () =>
    array(value.owners).map((owner) => text(owner, login)),
  );
  if (!owners.length)
    refuse("source_owners_missing", "The founding source names no Owner.");
  const ownerKeys = owners.map((owner) => owner.toLowerCase());
  if (new Set(ownerKeys).size !== ownerKeys.length)
    refuse("source_owner_duplicate", "An Owner is named twice.");
  if (ownerKeys.includes(name.toLowerCase()))
    refuse(
      "source_owner_is_organization",
      "An Owner is a person's GitHub account, never the Organization's login.",
    );
  const template = read("source_template_invalid", "template", () => {
    const entry = object(value.template, ["repository", "release", "commit"]);
    return {
      repository: text(entry.repository, repositoryName),
      release: text(entry.release, release),
      commit: text(entry.commit, commit),
    };
  });
  const teams =
    value.teams === undefined
      ? [{ slug: "workspace", display_name: display, default: true }]
      : read("source_teams_invalid", "teams", () =>
          array(value.teams).map((input) => {
            const team = object(
              input,
              ["slug", "display_name"],
              ["default", "description"],
            );
            if (team.default !== undefined && typeof team.default !== "boolean")
              throw new Error("default must be true or false");
            if (
              team.description !== undefined &&
              typeof team.description !== "string"
            )
              throw new Error("description must be text");
            return {
              slug: text(team.slug, teamSlug),
              display_name: text(team.display_name, displayText),
              default: team.default === true,
              ...(team.description === undefined
                ? {}
                : { description: team.description as string }),
            };
          }),
        );
  if (!teams.length) refuse("source_teams_missing", "No Team is declared.");
  if (new Set(teams.map((team) => team.slug)).size !== teams.length)
    refuse("source_team_duplicate", "A Team slug is declared twice.");
  if (teams.filter((team) => team.default).length !== 1)
    refuse("source_default_team", "Exactly one Team must be the default Team.");
  return Object.freeze({
    login: name,
    display_name: display,
    owners: Object.freeze(owners),
    teams: Object.freeze(teams.map((team) => Object.freeze(team))),
    template: Object.freeze(template),
  });
}

/** One template release as read from a clean checkout: its commit, every
 * tracked file, the local tags that point at the commit and the GitHub
 * repository its locally configured `origin` names (null when it names
 * none). Tags and the remote are local: anyone can create them without
 * GitHub, so they only make a checkout agree with the source, catching a
 * wrong checkout; they prove neither that the commit belongs to that
 * repository on GitHub nor that the tag is a published Release. That needs
 * a trusted read of GitHub (a later round), and the plan says so. */
export type TemplateRelease = Readonly<{
  commit: string;
  files: ReadonlyMap<string, Uint8Array>;
  tags: readonly string[];
  origin: string | null;
}>;

const digest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

const json = (files: TemplateRelease["files"], path: string): unknown => {
  const bytes = files.get(path);
  if (bytes === undefined)
    return refuse("template_file_missing", `The template has no ${path}.`);
  return read("template_file_invalid", path, () =>
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
};

type TemplateManifest = Readonly<{
  release: string;
  managed: ReadonlyMap<string, string>;
  templateOnly: readonly string[];
}>;

function verifyTemplate(
  source: FoundingSource,
  template: TemplateRelease,
): TemplateManifest {
  if (template.commit !== source.template.commit)
    refuse(
      "template_commit_mismatch",
      `The template checkout is at ${template.commit}, the source names ${source.template.commit}.`,
    );
  const value = read("template_manifest_invalid", "lazurio.template.json", () =>
    object(
      json(template.files, "lazurio.template.json"),
      ["schema_version", "template", "release", "managed_files"],
      ["managed_prefixes", "managed_blocks", "template_only"],
    ),
  );
  if (value.schema_version !== templateSchema)
    refuse(
      "template_manifest_invalid",
      `lazurio.template.json must declare ${templateSchema}.`,
    );
  if (value.release !== source.template.release)
    refuse(
      "template_release_mismatch",
      `The template checkout is release ${String(value.release)}, the source names ${source.template.release}.`,
    );
  const tag = `v${source.template.release}`;
  if (!template.tags.includes(tag))
    refuse(
      "template_release_untagged",
      `The template checkout's commit carries no tag ${tag}: it is not the release the source names.`,
    );
  if (template.origin === null)
    refuse(
      "template_origin_unknown",
      "The template checkout's origin names no GitHub repository, so it cannot even be matched with the source.",
    );
  else if (
    template.origin.toLowerCase() !== source.template.repository.toLowerCase()
  )
    refuse(
      "template_repository_mismatch",
      `The template checkout names ${template.origin} as its origin, the source names ${source.template.repository}.`,
    );
  const declaredName = source.template.repository.split("/")[1];
  if (value.template !== declaredName)
    refuse(
      "template_name_mismatch",
      `The template checkout is ${String(value.template)}, the source names ${source.template.repository}.`,
    );
  const managed = new Map<string, string>();
  for (const [path, hash] of Object.entries(
    read("template_manifest_invalid", "managed_files", () =>
      object(value.managed_files, [], Object.keys(value.managed_files ?? {})),
    ),
  )) {
    if (
      !relativePath.test(path) ||
      typeof hash !== "string" ||
      !sha256.test(hash)
    )
      refuse("template_manifest_invalid", `Invalid managed file ${path}.`);
    const bytes = template.files.get(path);
    if (bytes === undefined)
      refuse(
        "template_managed_file_missing",
        `The managed file ${path} is not in the template checkout.`,
      );
    else if (digest(bytes) !== hash)
      refuse(
        "template_managed_file_changed",
        `The managed file ${path} differs from the release's lazurio.template.json.`,
      );
    managed.set(path, hash as string);
  }
  const templateOnly =
    value.template_only === undefined
      ? []
      : read("template_manifest_invalid", "template_only", () =>
          array(value.template_only).map((path) => text(path, relativePath)),
        );
  return { release: value.release as string, managed, templateOnly };
}

type Data = Record<string, unknown>;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The Organization's two manifests, generated from the template's and
 * accepted only by the readers. */
function generateManifests(
  source: FoundingSource,
  template: TemplateRelease,
): { canonical: Data; modules: Data } {
  const templateCanonical = json(
    template.files,
    organizationDocumentFiles.canonical,
  );
  const parsed = read(
    "template_canonical_invalid",
    organizationDocumentFiles.canonical,
    () => parseCanonicalOrganization(templateCanonical),
  );
  if (parsed.kind !== "template")
    refuse(
      "template_not_template",
      "The template's lazurio.organization.json is not kind template.",
    );
  const canonical = clone(templateCanonical) as Data;
  canonical.kind = "organization";
  const organization = canonical.organization as Data;
  organization.slug = source.login;
  organization.display_name = source.display_name;
  organization.forge_binding = {
    forge: "github",
    locator: source.login,
    binding_state: "unverified",
  };
  canonical.root_repository = {
    forge: "github",
    locator: `${source.login}/${source.login}_GEN4`,
    default_branch: "main",
    binding_state: "unverified",
  };
  canonical.teams = source.teams.map((team) => ({ ...team }));
  read("generated_canonical_invalid", "Generated manifest", () =>
    parseCanonicalOrganization(canonical),
  );

  const modules = clone(
    json(template.files, organizationDocumentFiles.modules),
  ) as Data;
  if (!Array.isArray(modules.module_slots))
    refuse(
      "template_modules_invalid",
      "The template's modules.manifest.json declares no module_slots.",
    );
  modules.company = source.login;
  modules.github_org = source.login;
  modules.teams = source.teams.map((team) => ({ ...team }));
  const defaultTeam = source.teams.find((team) => team.default)?.slug;
  const known = new Set(source.teams.map((team) => team.slug));
  // The template's own default Team, by its slug in the template's manifest:
  // a slot that names it means "the default Team", whatever the
  // Organization calls its default, also where the Organization has a
  // non-default Team of the same name.
  const templateDefault = (
    (templateCanonical as { teams?: unknown }).teams as
      | { slug?: unknown; default?: unknown }[]
      | undefined
  )?.find((team) => team?.default === true)?.slug;
  for (const slot of modules.module_slots as Data[]) {
    if (!Array.isArray(slot.teams)) continue;
    // A slot never names an undeclared Team either: it takes the default.
    slot.teams = [
      ...new Set(
        (slot.teams as unknown[]).map((team) =>
          typeof team === "string" &&
          team !== templateDefault &&
          known.has(team)
            ? team
            : defaultTeam,
        ),
      ),
    ];
  }

  const resolution = resolveOrganizationRootDocuments({
    kind: "documents-observed",
    canonical: { kind: "present", value: canonical },
    legacy: { kind: "missing" },
    modules: { kind: "present", value: modules },
  });
  if (resolution.state !== "current" || !resolution.executable)
    refuse(
      "generated_root_not_running",
      `The generated root resolves as ${resolution.state} (${resolution.issues.join(", ") || "no issue named"}).`,
    );
  return { canonical, modules };
}

/** How a slot of the template is founded. */
export type SlotFounding = Readonly<{
  path: string;
  slug: string;
  repository: string;
  /** `module`: `lazurio module create`; `data`: with its parent's `--data`;
   * `owner`: a restricted repository only the Owner founds. */
  by: "module" | "data" | "owner";
  /** For `module`: the Teams `--teams` names and whether it founds its data
   * slot with `--data`. */
  teams?: readonly string[];
  data?: boolean;
  /** For `module`: the dry run a person starts the founding of the slot
   * with. Not runnable as it stands: its `--stack` is the stack of the
   * slot's template's Marketplace release, which this plan does not read
   * yet, so it says `<stack>`; the run itself is `--confirm` with the dry
   * run's digest, after the person confirms it. */
  dry_run?: string;
}>;

function slotFoundings(source: FoundingSource, modules: Data): SlotFounding[] {
  const slots = (modules.module_slots as Data[]).filter(
    (slot) => slot.status === "planned_slot",
  );
  const paths = new Set(slots.map((slot) => slot.path as string));
  const withData = new Set(
    slots
      .map((slot) => slot.path as string)
      .filter((path) => paths.has(`${path}/db`)),
  );
  return slots
    .map((slot): SlotFounding => {
      const path = slot.path as string;
      const slug = slot.slug as string;
      const repository = `${source.login}/${slug}`;
      const parent = path.endsWith("/db") ? path.slice(0, -3) : null;
      if (parent !== null && paths.has(parent))
        return { path, slug, repository, by: "data" };
      if (slot.default_access === "restricted")
        return { path, slug, repository, by: "owner" };
      const teams =
        Array.isArray(slot.teams) && slot.teams.length
          ? (slot.teams as string[])
          : source.teams
              .filter((team) => team.default)
              .map((team) => team.slug);
      const data = withData.has(path);
      return {
        path,
        slug,
        repository,
        by: "module",
        teams,
        data,
        dry_run: `lazurio module create ${source.login}/${slug} --stack <stack> --teams ${teams.join(",")}${data ? " --data" : ""} --dry-run`,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export type PlannedFile = Readonly<{
  path: string;
  sha256: string;
  source: "managed" | "template" | "generated";
}>;

/** A step only the Organization's Owner can take, with why. */
export type OwnerStep = Readonly<{ id: string; text: string }>;

export type FoundingPlan = Readonly<{
  schema_version: typeof foundingPlanSchema;
  organization: Readonly<{ login: string; display_name: string }>;
  owners: readonly string[];
  template: FoundingSource["template"] &
    Readonly<{
      /** What the checkout agrees with locally, and what is not verified:
       * a local tag and origin are no evidence of provenance. */
      provenance: Readonly<{
        local_tag: string;
        local_origin: string;
        repository_association: "not-verified";
        published_release: "not-verified";
      }>;
    }>;
  root: Readonly<{
    repository: string;
    private: true;
    default_branch: "main";
    content_digest: string;
    files: readonly PlannedFile[];
  }>;
  teams: readonly FoundingTeam[];
  slots: readonly SlotFounding[];
  /** What a later `--apply` would do, in order. Nothing here runs it. */
  lazurio_steps: readonly string[];
  owner_steps: readonly OwnerStep[];
  /** What a founded Organization needs that this plan does not yet state. */
  not_yet_planned: readonly string[];
  manifests: Readonly<{ canonical: Data; modules: Data }>;
}>;

const encoder = new TextEncoder();
/** A generated manifest as `lazurio organization create` would commit it. */
export const manifestText = (value: unknown) =>
  `${JSON.stringify(value, null, 2)}\n`;

/** The plan of founding (see the file comment). Pure: the template is
 * already read, nothing is fetched or written. Throws `FoundingRefusal`. */
export function planOrganizationFounding(
  source: FoundingSource,
  template: TemplateRelease,
): FoundingPlan {
  const manifest = verifyTemplate(source, template);
  const { canonical, modules } = generateManifests(source, template);
  const generated = new Map<string, Uint8Array>([
    [
      organizationDocumentFiles.canonical,
      encoder.encode(manifestText(canonical)),
    ],
    [organizationDocumentFiles.modules, encoder.encode(manifestText(modules))],
  ]);
  const files: PlannedFile[] = [];
  for (const [path, bytes] of template.files) {
    if (manifest.templateOnly.includes(path) || generated.has(path)) continue;
    files.push({
      path,
      sha256: digest(bytes),
      source: manifest.managed.has(path) ? "managed" : "template",
    });
  }
  for (const [path, bytes] of generated)
    files.push({ path, sha256: digest(bytes), source: "generated" });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const rootRepository = `${source.login}/${source.login}_GEN4`;
  const slots = slotFoundings(source, modules);
  const owners = [...source.owners];
  return Object.freeze({
    schema_version: foundingPlanSchema,
    organization: {
      login: source.login,
      display_name: source.display_name,
    },
    owners,
    template: {
      ...source.template,
      provenance: {
        local_tag: `v${source.template.release}`,
        // The source's spelling: the check above compares without letter
        // case, as GitHub does, so a checkout whose origin is spelled
        // otherwise gives the same plan and digest.
        local_origin: source.template.repository,
        repository_association: "not-verified" as const,
        published_release: "not-verified" as const,
      },
    },
    root: {
      repository: rootRepository,
      private: true as const,
      default_branch: "main" as const,
      content_digest: `sha256:${digest(canonicalJson(files))}`,
      files,
    },
    teams: source.teams,
    slots,
    lazurio_steps: [
      `Create the private repository ${rootRepository} with the default branch main.`,
      `Commit the root's initial content (${files.length} files, ${`sha256:${digest(canonicalJson(files)).slice(0, 12)}`}…) as its first commit: the template's files of release ${source.template.release} (${source.template.commit}) and the two generated manifests.`,
      ...source.teams.map(
        (team) =>
          `Create the Team ${team.slug} (${team.display_name})${team.default ? ", the default Team" : ""}.`,
      ),
      ...slots
        .filter((slot) => slot.by === "module")
        .map(
          (slot) =>
            `Found ${slot.path} as ${slot.repository} from its template's Marketplace release: ${slot.dry_run}, where <stack> is that release's stack (not in this plan yet), then --confirm with the dry run's digest once a person confirms it.`,
        ),
    ],
    owner_steps: [
      {
        id: "github-organization",
        text: `Create the GitHub Organization ${source.login} new, on the Free plan (GitHub asks the person to solve a CAPTCHA). Lazurio never creates it, and an existing GitHub Organization that holds historical source code is not connected (decision 0254, point 11).`,
      },
      {
        id: "owners-active",
        text: `Each Owner (${owners.join(", ")}) is an active Owner of ${source.login} on GitHub: an invitation that is still pending is not enough.`,
      },
      {
        id: "confirm-plan",
        text: "An Owner reads this plan and confirms its digest before anything is created. The confirmation and the run are a later round (--apply); this plan writes nothing.",
      },
      {
        id: "github-app",
        text: `An Owner installs Lazurio's GitHub application on ${source.login} and selects its repositories, and admits it to the data repositories (decision 0254, point 12).`,
      },
      ...slots
        .filter((slot) => slot.by === "owner")
        .map((slot) => ({
          id: `restricted-${slot.slug}`,
          text: `The restricted repository ${slot.repository} (${slot.path}) is founded by an Owner, not by this plan.`,
        })),
    ],
    not_yet_planned: [
      "the repository settings of each repository (merge methods, Actions)",
      "the ruleset of the root's default branch, where the GitHub plan allows it",
      "the Teams' grants on the root repository",
      "the stack of each standard slot's module, from its template's Marketplace release",
      "a live read of GitHub's state (this round compares with a recorded state)",
      `that the commit ${source.template.commit} and the tag v${source.template.release} belong to ${source.template.repository} on GitHub and the tag is a published GitHub Release (the checkout's local tag and origin agree with the source but prove neither)`,
    ],
    manifests: { canonical, modules },
  });
}

/** The plan's digest: what an Owner confirms. The same source and template
 * release always give the same digest. */
export function foundingPlanDigest(plan: FoundingPlan): string {
  return `sha256:${digest(canonicalJson(plan))}`;
}

/** GitHub's state of the Organization's login as observed, in the form a
 * live read records it. */
export type ObservedState = Readonly<{
  login: string;
  exists: boolean;
  owners: readonly string[];
  pending_owners: readonly string[];
  repositories: readonly string[];
  teams: readonly string[];
}>;

export function parseObservedState(input: unknown): ObservedState {
  const value = read("observed_invalid", "Observed state", () =>
    object(
      input,
      ["schema_version", "login", "exists"],
      ["owners", "pending_owners", "repositories", "teams"],
    ),
  );
  if (value.schema_version !== observedStateSchema)
    refuse(
      "observed_schema_unsupported",
      `The observed state must declare schema_version ${observedStateSchema}.`,
    );
  if (typeof value.exists !== "boolean")
    refuse("observed_invalid", "exists must be true or false.");
  // An Organization that exists is observed whole: a list that was not read
  // is unknown, never empty, and an unknown list never lets founding go on.
  const lists = ["owners", "pending_owners", "repositories", "teams"];
  const unobserved = lists.filter((key) => value[key] === undefined);
  if (value.exists === true && unobserved.length)
    refuse(
      "observed_incomplete",
      `An existing Organization must be observed whole; not observed: ${unobserved.join(", ")}.`,
    );
  const list = (key: string, pattern: RegExp) =>
    value[key] === undefined
      ? []
      : read("observed_invalid", key, () =>
          array(value[key]).map((item) => text(item, pattern)),
        );
  const observed = {
    login: read("observed_invalid", "login", () => text(value.login, login)),
    exists: value.exists as boolean,
    owners: list("owners", login),
    pending_owners: list("pending_owners", login),
    repositories: list("repositories", /^[A-Za-z0-9_.-]+$/),
    teams: list("teams", teamSlug),
  };
  if (
    !observed.exists &&
    (observed.owners.length ||
      observed.pending_owners.length ||
      observed.repositories.length ||
      observed.teams.length)
  )
    refuse(
      "observed_invalid",
      "An Organization that does not exist has no Owners, repositories or Teams.",
    );
  return Object.freeze(observed);
}

export type Deviation = Readonly<{
  code: string;
  /** `refused`: founding must not go on; `owner`: an Owner's step is still
   * open. */
  severity: "refused" | "owner";
  text: string;
}>;

export type FoundingComparison = Readonly<{
  status: "refused" | "waiting-for-owner" | "ready";
  deviations: readonly Deviation[];
}>;

/** The plan against GitHub's observed state: every deviation, and whether
 * founding may go on. Pure. */
export function compareFoundingPlan(
  plan: FoundingPlan,
  observed: ObservedState,
): FoundingComparison {
  const deviations: Deviation[] = [];
  const add = (code: string, severity: Deviation["severity"], text: string) =>
    deviations.push({ code, severity, text });
  const name = plan.organization.login;
  if (observed.login.toLowerCase() !== name.toLowerCase()) {
    // The observation belongs to another Organization: stop at the refusal
    // instead of attributing that Organization's repositories, Teams, Owners,
    // invitations or absence to the target Organization.
    add(
      "login_mismatch",
      "refused",
      `The observed state is of ${observed.login}, the plan founds ${name}.`,
    );
    return Object.freeze({
      status: "refused",
      deviations: Object.freeze(deviations),
    });
  }
  if (observed.login !== name)
    add(
      "login_case_mismatch",
      "refused",
      `GitHub spells the login ${observed.login}; the source must name it exactly so, not ${name}.`,
    );
  if (!observed.exists)
    add(
      "organization_missing",
      "owner",
      `The GitHub Organization ${name} does not exist yet; an Owner creates it.`,
    );
  else {
    // Before founding, a new GitHub Organization holds nothing. A repository
    // or a Team that exists is not proof that it belongs to this founding,
    // not even under a planned name (an old `infra` stays an old `infra`), so
    // founding never goes on over it (decision 0254, point 11). Evidence
    // that something was created by this very founding is the later
    // `--apply`'s to record, never inferred from a name.
    const root = plan.root.repository.split("/")[1]?.toLowerCase();
    if (
      observed.repositories.some(
        (repository) => repository.toLowerCase() === root,
      )
    )
      add(
        "root_exists",
        "refused",
        `${plan.root.repository} already exists: this Organization is founded. Check it with \`lazurio organization check\` in its root instead.`,
      );
    const others = observed.repositories.filter(
      (repository) => repository.toLowerCase() !== root,
    );
    if (others.length)
      add(
        "existing_organization",
        "refused",
        `${name} already holds repositories (${others.join(", ")}). Nothing proves they belong to this founding, even where a name matches a planned one, and an existing GitHub Organization with its own source code is not connected as an Organization of Lazurio (decision 0254, point 11); found a new one.`,
      );
    if (observed.teams.length)
      add(
        "existing_teams",
        "refused",
        `${name} already has Teams (${observed.teams.join(", ")}); a new Organization has none, and a Team's name is no proof that it belongs to this founding.`,
      );
    const active = new Set(observed.owners.map((owner) => owner.toLowerCase()));
    const pending = new Set(
      observed.pending_owners.map((owner) => owner.toLowerCase()),
    );
    for (const owner of plan.owners)
      if (!active.has(owner.toLowerCase()))
        add(
          pending.has(owner.toLowerCase())
            ? "owner_invitation_pending"
            : "owner_not_active",
          "owner",
          pending.has(owner.toLowerCase())
            ? `${owner} has not accepted the invitation to own ${name} yet.`
            : `${owner} is not an Owner of ${name} on GitHub.`,
        );
    const listed = new Set(plan.owners.map((owner) => owner.toLowerCase()));
    for (const owner of observed.owners)
      if (!listed.has(owner.toLowerCase()))
        add(
          "owner_not_in_source",
          "owner",
          `${owner} owns ${name} on GitHub but the founding source does not name them: an Owner either adds them to the source or removes them on GitHub before founding goes on.`,
        );
    // An invitation is ownership waiting to be accepted: one for a person the
    // source does not name is the Owner's to resolve, never ready.
    for (const owner of observed.pending_owners)
      if (!listed.has(owner.toLowerCase()))
        add(
          "pending_owner_not_in_source",
          "owner",
          `${owner} is invited to own ${name} on GitHub but the founding source does not name them: accepting would make them an Owner outside the agreed list, so an Owner either adds them to the source or withdraws the invitation before founding goes on.`,
        );
  }
  const status = deviations.some((item) => item.severity === "refused")
    ? "refused"
    : deviations.some((item) => item.severity === "owner")
      ? "waiting-for-owner"
      : "ready";
  return Object.freeze({ status, deviations: Object.freeze(deviations) });
}
