import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
  ContentGitHub,
  ReadAnswer,
  TeamPermission,
} from "../content/github";
import { keepsData, type MarketplaceCatalog } from "../launchpad/marketplace";
import {
  folderLeasePorts,
  ModuleCreateRefusal,
} from "../modules/module-create";
import {
  foundSlot,
  moduleTeamPermission,
} from "../modules/module-create-organization";
import { declareOrganizationSlots } from "../modules/organization-declaration";
import {
  canonicalJson,
  defaultScaffoldVersions,
  environmentPorts,
  ModuleScaffoldError,
  type PortPool,
  planModuleScaffold,
  type SlotDeclaration,
} from "../modules/scaffold";
import { moduleTemplates } from "../modules/scaffold-templates";
import { parseUniqueJson } from "../providers/unique-json";
import { carriedBun } from "../tools/environment-bun";
import { parseCanonicalOrganization } from "./canonical-manifest";
import { runOrganizationCheck } from "./check-cli";
import {
  organizationDocumentFiles,
  readOrganizationDocuments,
} from "./read-documents";
import { legacyManifestIssues } from "./root-resolution";

// The plan of founding an Organization (LZD-0045 Z1, docs/organization-
// founding.md): what GitHub holds now, by GET only, the published release of
// the root template, the app templates the Marketplace offers, and the end
// state that follows from them. Nothing is created here or on GitHub. The
// root's manifests come from the template's own and from the generator of
// `lazurio module create`, and the whole root passes the very check its CI
// runs, so there is no second generator and no second rule.

/** The root template by GitHub's id, as the shared check names it
 * (`.github/workflows/organization-check.yml`): a rename or a look-alike
 * repository never takes its place. */
export const rootTemplate = Object.freeze({
  repository: "TemplatesRozjedeme-ai/OrganizationTemplate_GEN4",
  id: 1467800861,
});

/** Where an Organization's ports lie and how many it gets. */
export const organizationPorts = Object.freeze({
  first: 24_000,
  last: 32_767,
  size: 100,
});

/** Why there is no plan. `unknown` is a state that could not be read: it
 * never means that nothing is there. */
export class FoundingStop extends Error {
  constructor(
    readonly status: "refused" | "unknown",
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "FoundingStop";
  }
}
const refused = (code: string, message: string) =>
  new FoundingStop("refused", code, message);
const unknown = (code: string, message: string) =>
  new FoundingStop("unknown", code, message);

export type FoundingRequest = Readonly<{
  login: string;
  name: string;
  /** The default Team's name; GitHub derives its slug from it. */
  team: string;
  /** The first of the Organization's ports; without it the first free range. */
  firstPort?: number | undefined;
  /** The root template's version; without it the latest release. */
  templateVersion?: string | undefined;
  folder: string;
}>;

export type FoundingHost = Readonly<{
  github: Required<
    Pick<ContentGitHub, "read" | "viewer" | "membership" | "owners">
  >;
  offers: () => Promise<MarketplaceCatalog>;
}>;

type Release = Readonly<{
  repository: string;
  version: string;
  tag: string;
  commit: string;
}>;
type Data = Readonly<Record<string, unknown>>;
type Files = Map<string, string>;

export type FoundingRepository = Readonly<{
  repository: string;
  private: true;
  /** Where the root places it; `.` is the root itself. */
  path: string;
  branch: string;
  /** Null for a data repository, which starts empty. */
  template: Release | null;
  stack: string | null;
  port: number | null;
}>;

export type FoundingPlan = Readonly<{
  organization: Readonly<{
    login: string;
    name: string;
    /** GitHub's id; null until an Owner creates the Organization. */
    id: number | null;
    githubPlan: string | null;
    owners: readonly string[] | null;
    /** What membership alone gives: no private repository. */
    basePermission: "none";
  }>;
  /** The Teams, each with its access to every repository of the plan. */
  teams: readonly Readonly<{
    slug: string;
    name: string;
    permission: TeamPermission;
  }>[];
  ports: PortPool;
  /** The root first. */
  repositories: readonly FoundingRepository[];
  settings: typeof repositorySettings;
  /** Whether GitHub's plan has branch rules for the root; null until GitHub
   * names the plan. */
  rootRules: typeof rootRuleset & Readonly<{ enforced: boolean | null }>;
  /** The root's files, without the two ids GitHub assigns at the founding. */
  files: readonly Readonly<{ path: string; content: string }>[];
}>;

export type FoundingAnswer = Readonly<{
  kind: "organization-create-plan";
  /** `waiting`: an Owner creates the GitHub Organization first. */
  status: "ready" | "waiting";
  /** Whether an earlier run of a founding already created something. */
  begun: boolean;
  digest: string;
  plan: FoundingPlan;
  ownerSteps: readonly string[];
  personSteps: readonly string[];
}>;

/** For every repository: merge commits, by which a Module takes its
 * template's releases (0174), and a workflow token that only reads. */
export const repositorySettings = Object.freeze({
  allow_merge_commit: true,
  delete_branch_on_merge: true,
  default_workflow_permissions: "read",
  can_approve_pull_request_reviews: false,
});
/** The rules of the root's `main` (OR-17), as GitHub takes them. A new
 * Module stays open until an Organization Admin locks it (0103, 0232), and
 * data is published straight to its branch. */
const rootRuleset = Object.freeze({
  name: "Lazurio: main",
  target: "branch",
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [
    { type: "deletion" },
    { type: "non_fast_forward" },
    {
      type: "pull_request",
      parameters: {
        required_approving_review_count: 1,
        require_code_owner_review: true,
        dismiss_stale_reviews_on_push: true,
        required_review_thread_resolution: true,
        require_last_push_approval: false,
      },
    },
  ],
});

/** The description of every repository and Team a founding creates. An
 * interrupted founding knows its own by it, never by the name alone. */
export const foundingMark = "Založilo Lazurio při založení Organizace.";

/** The Team through which the Organization's reviewing agent and stewards
 * act (0169). Founding leaves it without members. */
const steward = Object.freeze({
  slug: "steward",
  name: "Steward",
  permission: "maintain" as const,
});

const isRecord = (value: unknown): value is Data =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const record = (value: unknown): Data => (isRecord(value) ? value : {});
export const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

export async function planOrganizationFounding(
  request: FoundingRequest,
  host: FoundingHost,
): Promise<FoundingAnswer> {
  const team = { slug: teamSlug(request.team), name: request.team };
  if (team.slug === steward.slug)
    throw refused(
      "team-name-invalid",
      "The default Team cannot be named Steward: founding creates that Team for the stewards.",
    );
  const organization = await observeOrganization(request.login, host.github);
  const login = organization?.login ?? request.login;
  const template = await publishedRelease(
    host.github,
    `repositories/${rootTemplate.id}`,
    rootTemplate.repository,
    request.templateVersion === undefined
      ? null
      : `v${request.templateVersion}`,
  );
  const [files, catalog, taken] = await Promise.all([
    releaseFiles(host.github, template.commit),
    currentOffers(host),
    takenPorts(request.folder, login),
  ]);
  const plan = await compose(
    organization,
    {
      login,
      name: request.name,
      team,
      ports: choosePorts(taken, request.firstPort),
    },
    template,
    files,
    catalog,
    taken.leases,
    host,
  );
  const founded = plan.repositories.slice(1);

  const planned = new Set([
    `${login}_GEN4`,
    ...founded.map(({ repository }) => repository.split("/")[1]),
  ]);
  const strange = organization?.repositories.filter(
    (name) => !planned.has(name),
  );
  if (strange !== undefined && strange.length > 0)
    throw notEmpty(login, strange, strange.length);
  return {
    kind: "organization-create-plan",
    status: organization === null ? "waiting" : "ready",
    begun: organization?.begun ?? false,
    digest: `sha256:${createHash("sha256").update(canonicalJson(plan)).digest("hex")}`,
    plan,
    ownerSteps: [
      ...(organization === null
        ? [
            `Create the GitHub Organization ${login} at https://github.com/organizations/plan (GitHub Free is enough) and run this command again: GitHub then says its id and its plan.`,
          ]
        : []),
      `Install the GitHub App Lazurio for GitHub in ${login} for all repositories, so that it also reaches infra and every later one (decision 0150).`,
      `Decide every access no role gives, through the Organization's Deployment Repo: who is a member, who is in the Teams ${team.name} and ${steward.name}, who is Admin, whose Devices.`,
      "Have Lazurio Machines found infra, the Deployment Repo, after this command. Its slot stays planned here.",
    ],
    personSteps: [
      ...plan.files.flatMap(({ path, content }) =>
        placeholders(path, content).map((text) => `Write in ${text}`),
      ),
      ...founded.flatMap(({ repository, template }) =>
        template === null
          ? []
          : [
              `Finish ${repository} by docs/adoption.md of ${template.repository} ${template.tag}: it starts as the template is, and its language, look, name and first content are the Organization's.`,
            ],
      ),
    ],
  };
}

async function currentOffers(host: FoundingHost): Promise<MarketplaceCatalog> {
  const catalog = await host.offers();
  if (catalog.source !== "registry")
    throw unknown(
      "offers-unknown",
      "The Marketplace registry did not answer, so the current releases of the app templates are not known. Run the command again in a moment.",
    );
  return catalog;
}

/** The end state of a founding with these choices. `files` are the root
 * template's and become the root's. */
async function compose(
  organization: Observed | null,
  chosen: Readonly<{
    login: string;
    name: string;
    team: Readonly<{ slug: string; name: string }>;
    ports: PortPool;
  }>,
  template: Release,
  files: Files,
  catalog: MarketplaceCatalog,
  leases: readonly number[],
  host: FoundingHost,
): Promise<FoundingPlan> {
  const { login, name, team, ports } = chosen;
  let founded: FoundingRepository[];
  try {
    fillRoot(files, login, name, team, ports);
    founded = await foundRepositories(files, host.github, catalog, {
      login,
      team: team.slug,
      ports,
      leases,
    });
  } catch (error) {
    if (
      error instanceof ModuleScaffoldError ||
      error instanceof ModuleCreateRefusal
    )
      throw refused(error.code, error.message);
    throw error;
  }
  await checkRoot(files);
  return {
    organization: {
      login,
      name,
      id: organization?.id ?? null,
      githubPlan: organization?.githubPlan ?? null,
      owners: organization?.owners ?? null,
      basePermission: "none",
    },
    teams: [{ ...team, permission: moduleTeamPermission }, steward],
    ports,
    repositories: [
      {
        repository: `${login}/${login}_GEN4`,
        private: true,
        path: ".",
        branch: "main",
        template,
        stack: null,
        port: null,
      },
      ...founded,
    ],
    settings: repositorySettings,
    rootRules: {
      ...rootRuleset,
      enforced:
        organization?.githubPlan == null
          ? null
          : organization.githubPlan !== "free",
    },
    files: [...files]
      .map(([path, content]) => ({ path, content }))
      .sort((left, right) => (left.path < right.path ? -1 : 1)),
  };
}

/** What a founding would have made of an Organization that is there: the
 * choices are its root's, everything else is what this Lazurio founds now. */
export async function planFoundedOrganization(
  login: string,
  host: FoundingHost,
): Promise<
  Readonly<{
    plan: FoundingPlan;
    /** How its Modules name it: the slug of its root's manifest. */
    company: string;
    /** Every released commit of a template, by its repository. */
    releases: ReadonlyMap<string, readonly string[]>;
  }>
> {
  const organization = await observeOrganization(login, host.github, true);
  if (organization === null)
    throw refused("organization-missing", `GitHub shows no ${login}.`);
  const root = `${organization.login}/${organization.login}_GEN4`;
  const files = await rootFilesOnGitHub(host.github, root);
  const text = files.get(organizationDocumentFiles.canonical);
  let manifest: Data;
  try {
    manifest = parseCanonicalOrganization(parseUniqueJson(text ?? ""));
  } catch {
    throw refused(
      "root-unreadable",
      `${root} declares no Organization this Lazurio can read.`,
    );
  }
  const declared = list(manifest.teams).map(record);
  const team = declared.find((each) => each.default === true) ?? declared[0];
  const { start, end } = record(manifest.module_port_pool);
  if (
    team === undefined ||
    typeof start !== "number" ||
    typeof end !== "number"
  )
    throw refused(
      "root-incomplete",
      `${root} declares no default Team or no module_port_pool.`,
    );
  const template = await publishedRelease(
    host.github,
    `repositories/${rootTemplate.id}`,
    rootTemplate.repository,
    null,
  );
  const [planned, catalog] = await Promise.all([
    releaseFiles(host.github, template.commit),
    currentOffers(host),
  ]);
  const chosen = {
    login: organization.login,
    name: String(record(manifest.organization).display_name),
    team: { slug: String(team.slug), name: String(team.display_name) },
    ports: { start, end },
  };
  return {
    plan: await compose(
      organization,
      chosen,
      template,
      planned,
      catalog,
      [],
      host,
    ),
    company: String(record(manifest.organization).slug),
    releases: new Map(
      catalog.offers.map(({ repository, releases }) => [
        repository,
        releases.flatMap(({ commit }) => commit ?? []),
      ]),
    ),
  };
}

// ---- GitHub, by GET only ---------------------------------------------------

type Observed = Readonly<{
  login: string;
  id: number;
  githubPlan: string | null;
  owners: readonly string[];
  /** The repositories an earlier run of a founding left here. */
  repositories: readonly string[];
  begun: boolean;
}>;

const notEmpty = (login: string, seen: readonly string[], count: number) =>
  refused(
    "organization-not-empty",
    `${login} already has ${count} ${count === 1 ? "repository" : "repositories"} no founding created${seen.length === 0 ? ", which this account cannot see" : ` (${seen.slice(0, 5).join(", ")}${count > 5 ? ", …" : ""})`}. An Organization is founded only in a new, empty GitHub Organization and an existing one is never taken over (decision 0254, point 11).`,
  );

/** The GitHub Organization when it holds nothing but what an interrupted
 * founding left, null when GitHub knows no such account. One that holds
 * anything else is refused, never taken over (0254, point 11): a
 * repository's name does not prove whose it is. */
async function observeOrganization(
  login: string,
  github: FoundingHost["github"],
  /** Whether it is founded already, so that it may hold anything. */
  founded = false,
): Promise<Observed | null> {
  const viewer = await github.viewer();
  if (viewer.kind !== "signed-in")
    throw unknown(
      viewer.kind === "signed-out" ? "github-signed-out" : "github-unavailable",
      viewer.kind === "signed-out"
        ? "gh is not signed in here, so nothing on GitHub is known. Sign in, then run the command again."
        : "GitHub did not say who gh is signed in as. Run the command again in a moment.",
    );
  const unread = (what: string) =>
    unknown("github-unavailable", `GitHub did not answer ${what} of ${login}.`);
  const answer = await github.read(`orgs/${login}`);
  if (answer.kind === "unavailable") throw unread("the Organization");
  if (answer.kind === "missing") {
    const account = await github.read(`users/${login}`);
    if (account.kind === "unavailable") throw unread("the account");
    if (account.kind === "read")
      throw refused(
        "login-taken",
        `${login} is an account on GitHub that is no Organization this sign-in can see. Choose another login.`,
      );
    return null;
  }
  const value = record(answer.value);
  const { id, login: spelled } = value;
  if (
    typeof id !== "number" ||
    typeof spelled !== "string" ||
    spelled.toLowerCase() !== login.toLowerCase()
  )
    throw unread("the Organization in a readable form");

  // What is seen refuses whoever asks. That nothing is seen counts only for
  // an Owner, and only when GitHub's own totals say the same.
  const repositories = await github.read(
    `orgs/${login}/repos?per_page=20&type=all`,
  );
  const seen = list(body(repositories)).map(record);
  const totals = [value.public_repos, value.total_private_repos];
  const count = Math.max(
    seen.length,
    totals.reduce<number>(
      (sum, total) => sum + (typeof total === "number" ? total : 0),
      0,
    ),
  );
  const own = seen.filter(
    (entry) =>
      typeof entry.name === "string" &&
      entry.private === true &&
      entry.description === foundingMark,
  );
  if (!founded && count > own.length)
    throw notEmpty(
      spelled,
      seen
        .filter((entry) => !own.includes(entry))
        .map((entry) => String(entry.name)),
      count - own.length,
    );
  const membership = await github.membership(login);
  if (membership.kind === "unavailable") throw unread("the membership");
  if (
    membership.kind !== "member" ||
    membership.state !== "active" ||
    membership.role !== "admin"
  )
    throw unknown(
      "organization-owner-required",
      `${viewer.viewer.login} is no active Owner of ${spelled}, and only an Owner sees everything in it. What it holds is not known. An Owner runs the command.`,
    );
  if (
    !Array.isArray(body(repositories)) ||
    totals.some((total) => typeof total !== "number")
  )
    throw unread("all repositories");
  const teams = body(await github.read(`orgs/${login}/teams?per_page=30`));
  if (!Array.isArray(teams)) throw unread("the Teams");
  const others = teams
    .map(record)
    .filter((entry) => entry.description !== foundingMark);
  if (!founded && others.length > 0)
    throw refused(
      "teams-exist",
      `${spelled} already has Teams no founding created (${others.map((entry) => String(entry.slug)).join(", ")}). Founding creates its Teams itself, because a Team that is there may already hold people. An Owner deletes them first.`,
    );
  const owners = await github.owners(login);
  if (owners === "unavailable" || owners.length === 0)
    throw unread("the Owners");
  const { name } = record(value.plan);
  return {
    login: spelled,
    id,
    githubPlan: typeof name === "string" ? name : null,
    owners: [...owners].sort(),
    repositories: own.map((entry) => String(entry.name)),
    begun: own.length + teams.length > 0,
  };
}

export const body = (answer: ReadAnswer): unknown =>
  answer.kind === "read" ? answer.value : undefined;

const exactVersion = /^v(\d+\.\d+\.\d+)$/;
const fullCommit = /^[0-9a-f]{40}$/;

/** A published release (`tag`, else the latest) and the commit its tag names
 * on GitHub now, through the tag's own object when it is annotated. */
async function publishedRelease(
  github: FoundingHost["github"],
  base: string,
  repository: string,
  tag: string | null,
): Promise<Release> {
  const read = async (path: string, what: string) => {
    const answer = await github.read(`${base}/${path}`);
    if (answer.kind === "read") return record(answer.value);
    throw unknown(
      "template-unknown",
      answer.kind === "missing"
        ? `GitHub shows this account no ${what} of ${repository}: it is not there, or the account may not read it.`
        : `GitHub did not answer the ${what} of ${repository}.`,
    );
  };
  const release = await read(
    tag === null ? "releases/latest" : `releases/tags/${tag}`,
    tag === null ? "latest release" : `release ${tag}`,
  );
  const name = String(release.tag_name);
  const version = exactVersion.exec(name)?.[1];
  if (
    version === undefined ||
    (tag !== null && name !== tag) ||
    release.draft !== false ||
    release.prerelease !== false
  )
    throw refused(
      "template-not-published",
      `${name} of ${repository} is no published release.`,
    );
  let target = record(
    (await read(`git/ref/tags/${name}`, `tag ${name}`)).object,
  );
  if (target.type === "tag")
    target = record(
      (await read(`git/tags/${String(target.sha)}`, `tag ${name}`)).object,
    );
  const commit = String(target.sha);
  if (target.type !== "commit" || !fullCommit.test(commit))
    throw refused(
      "template-not-published",
      `The tag ${name} of ${repository} names no commit.`,
    );
  return { repository, version, tag: name, commit };
}

/** Git's id of a file's content. */
const gitBlobId = (content: string | Uint8Array): string => {
  const bytes = Buffer.from(content);
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
};

/** The root template's files at `commit`, each compared with Git's own id of
 * its content. */
async function releaseFiles(
  github: FoundingHost["github"],
  commit: string,
): Promise<Files> {
  return filesAt(
    github,
    `repositories/${rootTemplate.id}/git`,
    rootTemplate.repository,
    commit,
    ["100644"],
  );
}

/** The files the check of a root looks at, as they are on its `main`. */
export async function rootFilesOnGitHub(
  github: FoundingHost["github"],
  repository: string,
): Promise<Files> {
  return filesAt(
    github,
    `repos/${repository}/git`,
    repository,
    "main",
    ["100644", "100755"],
    (path) =>
      path.startsWith(".agents/skills/") ||
      [
        "AGENTS.md",
        "CLAUDE.md",
        ...Object.values(organizationDocumentFiles),
      ].includes(path),
  );
}

async function filesAt(
  github: FoundingHost["github"],
  base: string,
  repository: string,
  commit: string,
  modes: readonly string[],
  wanted: (path: string) => boolean = () => true,
): Promise<Files> {
  const unread = () =>
    unknown(
      "template-unknown",
      `The files of ${repository} at ${commit} could not be read whole.`,
    );
  const tree = record(
    body(await github.read(`${base}/trees/${commit}?recursive=1`)),
  );
  if (tree.truncated !== false || !Array.isArray(tree.tree)) throw unread();
  const entries = tree.tree
    .map(record)
    .filter((entry) => entry.type !== "tree" && wanted(String(entry.path)));
  const files = await Promise.all(
    entries.map(async ({ path, mode, sha }) => {
      if (
        typeof path !== "string" ||
        !modes.includes(String(mode)) ||
        path.split("/").some((part) => ["", ".", "..", ".git"].includes(part))
      )
        throw unsupported(`${String(path)} is no plain file`);
      const blob = record(body(await github.read(`${base}/blobs/${sha}`)));
      const bytes = Buffer.from(String(blob.content), "base64");
      if (blob.encoding !== "base64" || gitBlobId(bytes) !== sha)
        throw unread();
      return [path, bytes.toString("utf8")] as const;
    }),
  );
  return new Map(files);
}

// ---- ports -----------------------------------------------------------------

type Taken = Readonly<{
  pools: readonly Readonly<{ directory: string; pool: PortPool }>[];
  leases: readonly number[];
}>;

/** The ranges the Organizations of this Folder declare and the ports their
 * Modules lease. A Folder, an Organization or a Module that cannot be read
 * stops the plan: its ports are not known to be free. The Organization being
 * founded, once a person has its root here, does not stand in its own way. */
async function takenPorts(folder: string, login: string): Promise<Taken> {
  const parent = join(folder, "organizations");
  const directories = await readdir(parent, { withFileTypes: true }).catch(
    () => {
      throw unknown(
        "ports-unknown",
        `${parent} cannot be read, so it is not known which port ranges are free. Name the Lazurio Folder with --folder.`,
      );
    },
  );
  const pools: { directory: string; pool: PortPool }[] = [];
  let own: string | undefined;
  for (const { name: directory } of directories.filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith("."),
  )) {
    const unread = () =>
      unknown(
        "ports-unknown",
        `The port range of organizations/${directory} cannot be read, so it is not known which ranges are free.`,
      );
    const documents = await readOrganizationDocuments(join(parent, directory));
    if (documents.kind !== "documents-observed") throw unread();
    const { canonical, legacy } = documents;
    if (canonical.kind === "invalid" || legacy.kind === "invalid")
      throw unread();
    // Each document by its own reader, which also judges the range.
    if (canonical.kind === "present")
      try {
        const { organization } = parseCanonicalOrganization(canonical.value);
        const { locator } = record(record(organization).forge_binding);
        if (String(locator).toLowerCase() === login.toLowerCase()) {
          own = directory;
          continue;
        }
      } catch {
        throw unread();
      }
    if (
      legacy.kind === "present" &&
      legacyManifestIssues(legacy.value).length > 0
    )
      throw unread();
    for (const document of [canonical, legacy])
      if (
        document.kind === "present" &&
        document.value.module_port_pool !== undefined
      )
        pools.push({
          directory,
          pool: document.value.module_port_pool as PortPool,
        });
  }
  const leases = await folderLeasePorts(
    folder,
    null,
    (path) => {
      throw unknown(
        "ports-unknown",
        `The ports ${path} leases cannot be read, so it is not known which ranges are free.`,
      );
    },
    own,
  );
  return { pools, leases };
}

function choosePorts(taken: Taken, first: number | undefined): PortPool {
  const { size, last } = organizationPorts;
  const range = (start: number) => ({ start, end: start + size - 1 });
  const holder = ({ start, end }: PortPool) =>
    taken.pools.find(({ pool }) => pool.start <= end && pool.end >= start)
      ?.directory ??
    (taken.leases.some((port) => port >= start && port <= end)
      ? "a Module of this Environment"
      : null);
  if (first !== undefined) {
    const chosen = range(first);
    if (first < organizationPorts.first || chosen.end > last)
      throw refused(
        "ports-outside",
        `${chosen.start}-${chosen.end} does not lie in ${organizationPorts.first}-${last}.`,
      );
    const held = holder(chosen);
    if (held !== null)
      throw refused(
        "ports-taken",
        `${chosen.start}-${chosen.end} is used by ${held}. Leave out --ports for the first free range.`,
      );
    return chosen;
  }
  for (let start = organizationPorts.first; start + size - 1 <= last; ) {
    if (holder(range(start)) === null) return range(start);
    start += size;
  }
  throw refused(
    "ports-taken",
    `No ${size} free ports are left in ${organizationPorts.first}-${last}.`,
  );
}

// ---- the root --------------------------------------------------------------

const unsupported = (what: string) =>
  refused(
    "template-unsupported",
    `This Lazurio cannot fill in this release of the root template: ${what}.`,
  );

/** GitHub's slug of a Team's name, for the names where it is certain. */
function teamSlug(name: string): string {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "");
  if (!/^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/.test(plain))
    throw refused(
      "team-name-invalid",
      `${JSON.stringify(name)} is no name of a Team here: use letters, digits and single spaces or hyphens.`,
    );
  return plain.toLowerCase().replaceAll(" ", "-");
}

/** Fills in what the template's own list "Po založení" asks for and removes
 * that list. A release that asks for it elsewhere is refused, never half
 * filled. */
function fillRoot(
  files: Files,
  login: string,
  name: string,
  team: Readonly<{ slug: string; name: string }>,
  ports: PortPool,
): void {
  const edit = (path: string, change: (text: string) => string | null) => {
    const text = files.get(path);
    const next = text === undefined ? null : change(text);
    if (next === null) throw unsupported(`${path} is not as expected`);
    files.set(path, next);
  };
  const json = (path: string, change: (value: Data) => Data | null) =>
    edit(path, (text) => {
      try {
        const next = change(record(parseUniqueJson(text)));
        return next === null ? null : `${JSON.stringify(next, null, 2)}\n`;
      } catch {
        return null;
      }
    });
  const heading = "# [Název Organizace]\n";
  const headed = (text: string) =>
    text.startsWith(heading)
      ? `# ${name}\n${text.slice(heading.length)}`
      : null;

  edit("AGENTS.md", headed);
  edit("README.md", (text) => {
    const [before, after, ...more] = text.split("\n## Po založení\n");
    if (before === undefined || after === undefined || more.length > 0)
      return null;
    const next = after.indexOf("\n## ");
    return headed(`${before}${next < 0 ? "" : after.slice(next)}`);
  });
  edit(".github/CODEOWNERS", (text) =>
    text.split("\n").every((line) => line === "" || line.startsWith("#"))
      ? `* @${login}/${team.slug} @${login}/${steward.slug}\n`
      : null,
  );
  let placeholder: unknown;
  json(organizationDocumentFiles.canonical, (value) => {
    const organization = record(value.organization);
    const [first, ...others] = list(value.teams).map(record);
    if (value.kind !== "template" || first?.default !== true || others.length)
      return null;
    placeholder = first.slug;
    return {
      ...value,
      kind: "organization",
      organization: {
        ...organization,
        slug: login,
        display_name: name,
        forge_binding: {
          ...record(organization.forge_binding),
          locator: login,
        },
      },
      root_repository: {
        ...record(value.root_repository),
        locator: `${login}/${login}_GEN4`,
      },
      teams: [{ ...first, slug: team.slug, display_name: team.name }],
      module_port_pool: ports,
    };
  });
  json(organizationDocumentFiles.modules, (value) => ({
    ...value,
    company: login,
    github_org: login,
    module_slots: list(value.module_slots).map((slot) => {
      const teams = record(slot).teams;
      return Array.isArray(teams)
        ? {
            ...record(slot),
            teams: teams.map((slug) =>
              slug === placeholder ? team.slug : slug,
            ),
          }
        : slot;
    }),
  }));
  for (const [path, content] of files)
    if (/vyplnit-github-login|<VYPLNIT/i.test(content))
      throw unsupported(`${path} keeps a value nobody fills in`);
}

/** The Applications the root declares, each from the release the Marketplace
 * offers, and their slots as `lazurio module create` declares them. */
async function foundRepositories(
  files: Files,
  github: FoundingHost["github"],
  catalog: MarketplaceCatalog,
  input: Readonly<{
    login: string;
    team: string;
    ports: PortPool;
    leases: readonly number[];
  }>,
): Promise<FoundingRepository[]> {
  const { login, team, ports } = input;
  const texts = {
    canonical: files.get(organizationDocumentFiles.canonical) as string,
    modules: files.get(organizationDocumentFiles.modules) as string,
    legacy: null,
  };
  const slots = list(record(JSON.parse(texts.modules)).module_slots).map(
    record,
  );
  const repositories: FoundingRepository[] = [];
  const declared: SlotDeclaration[] = [];
  const held = [...input.leases, ...environmentPorts];
  for (const slot of slots) {
    const path = String(slot.path);
    // `infra` is Lazurio Machines', and a data slot comes with its Module.
    if (path === "infra" || path.endsWith("/db")) continue;
    const slug = String(slot.slug);
    const offer = catalog.offers.find((entry) => entry.module === slug);
    if (offer === undefined)
      throw refused(
        "template-not-offered",
        `The Marketplace offers no released template for ${path}.`,
      );
    const { tag, commit, stack } = offer.release;
    const template = await publishedRelease(
      github,
      `repos/${offer.repository}`,
      offer.repository,
      tag,
    );
    if (template.commit !== commit)
      throw refused(
        "template-commit-differs",
        `The Marketplace records ${tag} of ${offer.repository} at ${commit}, but GitHub has it at ${template.commit}.`,
      );
    const dataSlot = slots.find((entry) => entry.path === `${path}/db`);
    const data = keepsData(offer.release);
    if (data !== (dataSlot !== undefined))
      throw unsupported(
        `${path} ${data ? "keeps data and has no slot for it" : "has a slot for data it does not keep"}`,
      );
    const planned = planModuleScaffold({
      owner: {
        kind: "organization",
        slug: login,
        githubOrg: login,
        teams: [team],
      },
      slug,
      stack,
      displayName: offer.title.cs,
      teams: [team],
      pool: ports,
      existingSlots: slots.filter((entry) => ![slot, dataSlot].includes(entry)),
      takenPorts: held,
      templates: moduleTemplates,
      versions: { bun: carriedBun, ...defaultScaffoldVersions },
      data,
      placement: path === slug ? "root" : "workspace",
    });
    const repository = `${login}/${slug}`;
    const port = planned.lease?.port ?? null;
    if (port !== null) held.push(port);
    declared.push(foundSlot(slot, planned.slot, repository));
    repositories.push({
      repository,
      private: true,
      path,
      branch: planned.slot.git.branch,
      template,
      stack,
      port,
    });
    if (dataSlot !== undefined && planned.data !== null) {
      const name = `${login}/${planned.data.repository}`;
      declared.push(foundSlot(dataSlot, planned.data.slot, name));
      repositories.push({
        repository: name,
        private: true,
        path: `${path}/db`,
        branch: planned.data.branch,
        template: null,
        stack: null,
        port: null,
      });
    }
  }
  files.set(
    organizationDocumentFiles.modules,
    declareOrganizationSlots(texts, declared, "replace").modules,
  );
  return repositories;
}

/** Refuses a root `lazurio organization check` does not pass clean. Stricter
 * than for a root people already work in: a new one must run and leaves no
 * finding, not even a warning. */
async function checkRoot(files: ReadonlyMap<string, string>) {
  const found = await rootFindings(files);
  if (found.length > 0)
    throw unsupported(
      `the root would not pass lazurio organization check clean (${found.join(", ")})`,
    );
}

/** What `lazurio organization check` finds in a root of these files, in a
 * directory of its own that is gone afterwards; empty for a clean one. */
export async function rootFindings(
  files: ReadonlyMap<string, string>,
): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-founding-"));
  try {
    for (const [path, content] of files) {
      await mkdir(dirname(join(directory, path)), {
        recursive: true,
        mode: 0o700,
      });
      await writeFile(join(directory, path), content, { mode: 0o600 });
    }
    const { executable, findings } = await runOrganizationCheck(
      directory,
      false,
      {},
    );
    const found = (findings ?? []).map(
      ({ code, path, pointer = "" }) => `${code} ${path}${pointer}`,
    );
    return found.length === 0 && (!executable || findings === undefined)
      ? ["it does not run"]
      : found;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** What only a person can write: each text the template leaves in brackets,
 * with its section. A Markdown link is none. */
function placeholders(path: string, content: string): string[] {
  if (!path.endsWith(".md")) return [];
  return [...content.matchAll(/\[([^[\]]+)\](?!\()/g)].map((match) => {
    const section = [
      ...content.slice(0, match.index).matchAll(/^## (.+)$/gm),
    ].at(-1)?.[1];
    return `${path}${section === undefined ? "" : `, ${section}`}: ${match[1]?.replace(/\s+/g, " ")}`;
  });
}
