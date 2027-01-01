import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { githubCommitIdentity } from "../content/commit-identity";
import type { ContentGit } from "../content/git";
import type {
  ContentGitHub,
  GitHubViewer,
  WriteAnswer,
} from "../content/github";
import { tryContentLock } from "../content/lock";
import { sameRepository } from "../content/model";
import { parseModuleManifest } from "../modules/manifest";
import { runtimeOwner } from "../modules/scaffold";
import { githubRemoteCoordinate } from "../providers/git-checkout";
import { parseUniqueJson } from "../providers/unique-json";
import { embeddedIdentity } from "../update/identity";
import {
  body,
  type FoundingHost,
  type FoundingPlan,
  type FoundingRepository,
  type FoundingRequest,
  FoundingStop,
  foundingMark,
  list,
  planFoundedOrganization,
  planOrganizationFounding,
  record,
  repositorySettings,
  rootFilesOnGitHub,
  rootFindings,
} from "./founding-plan";
import { organizationDocumentFiles } from "./read-documents";

// Carrying out the founding plan a person confirmed (LZD-0045 Z1, docs/
// organization-founding.md). The state of a founding is what GitHub holds and
// nothing else: each part is read, written only where it is missing and read
// again, so an interrupted run is finished by running the command again and a
// finished one changes nothing. What is there and is not this founding's own
// stops the run. Nothing is taken over, overwritten or deleted.

export type FoundingApplyHost = FoundingHost &
  Readonly<{
    github: Required<
      Pick<
        ContentGitHub,
        | "write"
        | "tokenScopes"
        | "branchRules"
        | "createRepository"
        | "grantTeam"
        | "remote"
      >
    >;
    git: Pick<
      ContentGit,
      "clone" | "startAt" | "commitAll" | "push" | "inspect" | "tree"
    >;
    /** The directory of the per-Folder content locks. */
    lockDirectory: string;
    /** Test seam: the wait before GitHub is asked again for a fresh write. */
    sleep?: ((ms: number) => Promise<void>) | undefined;
  }>;

export type FoundingApplied = Readonly<{
  kind: "organization-create-applied";
  /** `stopped`: a part is missing; the same command goes on from it. */
  status: "founded" | "stopped";
  digest: string;
  created: readonly string[];
  /** What was there already: from an earlier run, or as GitHub sets it up. */
  kept: readonly string[];
  /** What this Organization goes without, and why. */
  without: readonly string[];
  stopped?: Readonly<{ part: string; reason: string }>;
  /** What is left for people, in order. */
  left: readonly string[];
}>;

/** A founded Organization compared with what a founding makes. */
export type FoundingChecked = Readonly<{
  kind: "organization-create-checked";
  /** `unknown`: nothing differs, but not everything could be read. */
  status: "same" | "differs" | "unknown";
  same: readonly string[];
  differs: readonly string[];
  unknown: readonly string[];
  without: readonly string[];
}>;

type State =
  /** Not there, or a setting that says something else. */
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "present" }>
  /** GitHub does not offer it to this Organization. */
  | Readonly<{ kind: "unoffered"; reason: string }>
  /** There, and not what this founding makes. */
  | Readonly<{ kind: "other"; reason: string }>
  | Readonly<{ kind: "unknown" }>;
const missing: State = { kind: "missing" };
const present: State = { kind: "present" };
const unknown: State = { kind: "unknown" };
const other = (reason: string): State => ({ kind: "other", reason });

/** One thing a founding makes, in the order they depend on each other. */
type Part = Readonly<{
  name: string;
  read: () => Promise<State>;
  /** Absent for what only follows from the other parts. */
  write?: () => Promise<WriteAnswer>;
  /** Whether what an earlier run left is what this plan writes. A run may
   * have ended before it could compare that itself. */
  verify?: () => Promise<State>;
}>;

const neededScopes = ["admin:org", "repo", "workflow"];

/** Why a part that is not as it should be is not. */
const reasonOf = (state: State): string =>
  state.kind === "other"
    ? state.reason
    : state.kind === "unknown"
      ? "GitHub did not say what is there"
      : "it is not there, or it is set otherwise";

/** Founds the plan whose digest the person confirmed. Throws `FoundingStop`
 * where nothing was written; after the first write every end is an answer. */
export async function applyOrganizationFounding(
  request: FoundingRequest,
  confirmed: string,
  host: FoundingApplyHost,
  onPart: (name: string, state: "created" | "kept") => void = () => {},
): Promise<FoundingApplied> {
  const sleep = host.sleep ?? ((ms: number) => Bun.sleep(ms));
  const lock = await tryContentLock(host.lockDirectory, request.folder);
  if (lock === null)
    throw new FoundingStop(
      "unknown",
      "content-busy",
      "Another content operation runs on this Folder. Run the command again when it has ended.",
    );
  try {
    const { status, digest, plan, ownerSteps, personSteps } =
      await planOrganizationFounding(request, host);
    if (status === "waiting")
      throw new FoundingStop(
        "refused",
        "organization-missing",
        `GitHub shows no Organization ${request.login}. An Owner creates it first, then shows and confirms the plan again.`,
      );
    if (digest !== confirmed)
      throw new FoundingStop(
        "refused",
        "plan-changed",
        `The plan is not the one confirmed: ${confirmed} was confirmed, now it is ${digest}. Show the person the plan again and confirm its own digest.`,
      );
    const viewer = await writer(plan.organization.login, host.github);
    const parts = foundingParts(plan, host, viewer);
    const created: string[] = [];
    const kept: string[] = [];
    const without: string[] = [];
    const left = [...ownerSteps, ...personSteps];
    const stop = (part: string, reason: string): FoundingApplied => ({
      kind: "organization-create-applied",
      status: "stopped",
      digest,
      created,
      kept,
      without,
      stopped: { part, reason },
      left,
    });
    for (const part of parts) {
      const before = await part.read();
      if (before.kind === "other" || before.kind === "unknown")
        return stop(part.name, reasonOf(before));
      if (before.kind === "unoffered") {
        without.push(`${part.name}: ${before.reason}`);
        continue;
      }
      if (part.write === undefined) {
        if (before.kind === "missing") return stop(part.name, reasonOf(before));
        continue;
      }
      if (before.kind === "present") {
        const left = (await part.verify?.()) ?? before;
        if (left.kind !== "present") return stop(part.name, reasonOf(left));
        kept.push(part.name);
        onPart(part.name, "kept");
        continue;
      }
      const written = await part.write();
      if (written.kind === "refused") return stop(part.name, written.detail);
      // An unanswered write may have happened, and GitHub may show a fresh
      // one only after a while. Only reading tells.
      let after = await part.read();
      for (let wait = 1; after.kind === "missing" && wait <= 5; wait += 1) {
        await sleep(wait * 1_000);
        after = await part.read();
      }
      if (after.kind !== "present")
        return stop(
          part.name,
          after.kind === "missing"
            ? "GitHub does not show it after the write"
            : reasonOf(after),
        );
      created.push(part.name);
      onPart(part.name, "created");
    }
    // Everything once more: a later write may have changed an earlier part.
    for (const part of parts) {
      const state = await part.read();
      if (state.kind !== "present" && state.kind !== "unoffered")
        return stop(part.name, reasonOf(state));
    }
    left.unshift(...(await strangers(plan, host.github)));
    return {
      kind: "organization-create-applied",
      status: "founded",
      digest,
      created,
      kept,
      without,
      left,
    };
  } finally {
    await lock.release();
  }
}

/** Compares an Organization with what a founding makes, by the very reads the
 * end of a founding uses. Reads only, repairs nothing. */
export async function checkOrganizationFounding(
  login: string,
  host: FoundingApplyHost,
): Promise<FoundingChecked> {
  const { plan, ...founded } = await planFoundedOrganization(login, host);
  const same: string[] = [];
  const differs: string[] = [];
  const unread: string[] = [];
  const without: string[] = [];
  for (const part of foundingParts(plan, host, null, founded)) {
    const state = await part.read();
    if (state.kind === "present") same.push(part.name);
    else
      (state.kind === "unoffered"
        ? without
        : state.kind === "unknown"
          ? unread
          : differs
      ).push(
        `${part.name}: ${state.kind === "unoffered" ? state.reason : reasonOf(state)}`,
      );
  }
  return {
    kind: "organization-create-checked",
    status:
      differs.length > 0 ? "differs" : unread.length > 0 ? "unknown" : "same",
    same,
    differs,
    unknown: unread,
    without,
  };
}

/** Who writes: an active Owner now, with a sign-in GitHub lets write all of
 * it. Read right before the first write, whatever the plan saw. */
async function writer(
  login: string,
  github: FoundingApplyHost["github"],
): Promise<GitHubViewer> {
  const [viewer, membership, scopes] = await Promise.all([
    github.viewer(),
    github.membership(login),
    github.tokenScopes(),
  ]);
  if (
    viewer.kind !== "signed-in" ||
    membership.kind !== "member" ||
    membership.state !== "active" ||
    membership.role !== "admin"
  )
    throw new FoundingStop(
      "refused",
      "organization-owner-required",
      `GitHub does not confirm that gh is signed in as an active Owner of ${login} now, so nothing was written.`,
    );
  // A sign-in without named scopes (a fine-grained token) shows its limits
  // only at the write.
  const lacking = neededScopes.filter(
    (scope) => scopes?.includes(scope) === false,
  );
  if (lacking.length > 0)
    throw new FoundingStop(
      "refused",
      "github-scopes-missing",
      `This sign-in of gh may not write everything a founding needs (${lacking.join(", ")}). The person adds it: gh auth refresh -h github.com -s ${neededScopes.join(",")}`,
    );
  return viewer.viewer;
}

/** Who is in the founded Teams already: GitHub makes whoever creates one its
 * member, and an interrupted run may have left them there. */
async function strangers(
  plan: FoundingPlan,
  github: FoundingApplyHost["github"],
): Promise<string[]> {
  const steps: string[] = [];
  for (const { slug, name } of plan.teams) {
    const members = body(
      await github.read(
        `orgs/${plan.organization.login}/teams/${slug}/members`,
      ),
    );
    if (!Array.isArray(members))
      steps.push(`See who is in the Team ${name}: GitHub did not say.`);
    else if (members.length > 0)
      steps.push(
        `Check who is in the Team ${name}: ${members.map((each) => String(record(each).login)).join(", ")}. Founding adds nobody.`,
      );
  }
  return steps;
}

/** Whether `actual` holds everything of `wanted`; GitHub adds members of its
 * own to what it was given. */
function holds(actual: unknown, wanted: unknown): boolean {
  if (Array.isArray(wanted))
    return (
      Array.isArray(actual) &&
      actual.length === wanted.length &&
      wanted.every((item) => actual.some((each) => holds(each, item)))
    );
  if (wanted !== null && typeof wanted === "object")
    return Object.entries(wanted).every(([key, value]) =>
      holds(record(actual)[key], value),
    );
  return actual === wanted;
}

/** What a founded Organization may have otherwise than one founded now. */
type Founded = Omit<
  Awaited<ReturnType<typeof planFoundedOrganization>>,
  "plan"
>;

/** Every part of `plan`, in the order they are written. With `founded`, a
 * founded Organization is compared: its people may have changed descriptions
 * and taken another release of a template since. */
function foundingParts(
  plan: FoundingPlan,
  host: FoundingApplyHost,
  viewer: GitHubViewer | null,
  founded?: Founded,
): Part[] {
  const { github } = host;
  const { login, id } = plan.organization;
  if (id === null) throw new Error("Only an existing Organization is founded");

  /** What GitHub has at `path`; "absent" for its 404. */
  const at = async (path: string): Promise<unknown> => {
    const answer = await github.read(path);
    return answer.kind === "missing" ? "absent" : body(answer);
  };
  /** A value GitHub keeps: `missing` until it holds `wanted`. A member GitHub
   * leaves out is one this sign-in may not see. */
  const setting = async (
    path: string,
    wanted: Readonly<Record<string, unknown>>,
  ): Promise<State> => {
    const actual = await at(path);
    if (Object.keys(wanted).some((key) => record(actual)[key] == null))
      return unknown;
    return holds(actual, wanted) ? present : missing;
  };

  const base: Part = {
    name: `${login}: membership alone gives access to no repository`,
    read: () =>
      setting(`orgs/${login}`, {
        default_repository_permission: plan.organization.basePermission,
      }),
    write: () =>
      github.write("PATCH", `orgs/${login}`, {
        default_repository_permission: plan.organization.basePermission,
      }),
  };

  const teams = plan.teams.map(({ slug, name }): Part => {
    const path = `orgs/${login}/teams/${slug}`;
    return {
      name: `Team ${name} (${slug})`,
      read: async () => {
        const team = await at(path);
        if (team === "absent") return missing;
        if (team === undefined) return unknown;
        return founded !== undefined ||
          record(team).description === foundingMark
          ? present
          : other(`${login} has a Team ${slug} no founding created`);
      },
      write: async () => {
        const made = await github.write("POST", `orgs/${login}/teams`, {
          name,
          description: foundingMark,
          privacy: "closed",
        });
        // GitHub makes whoever creates a Team its member. Who belongs in it
        // is the Owner's to decide.
        return made.kind === "done"
          ? github.write("DELETE", `${path}/memberships/${viewer?.login}`)
          : made;
      },
    };
  });

  const repositories = plan.repositories.map(({ repository }): Part => {
    const name = repository.split("/")[1] as string;
    return {
      name: `Repository ${repository}`,
      read: async () => {
        const found = await at(`repos/${repository}`);
        if (found === "absent") return missing;
        if (found === undefined) return unknown;
        const { description, archived, private: hidden } = record(found);
        if (founded === undefined && description !== foundingMark)
          return other(`${repository} exists and no founding created it`);
        return hidden === true && archived === false
          ? present
          : other(`${repository} is not private, or it is archived`);
      },
      write: async () =>
        (await github.createRepository(name, foundingMark, login)).kind ===
        "created"
          ? { kind: "done" }
          : { kind: "unavailable" },
    };
  });

  const grants = plan.teams.flatMap(({ slug, permission }) =>
    plan.repositories.map(
      ({ repository }): Part => ({
        name: `Team ${slug}: ${permission} on ${repository}`,
        read: async () => {
          const reached = await at(
            `orgs/${login}/teams/${slug}/repos?per_page=100`,
          );
          // Without the Team there is no access of it either.
          if (reached === "absent") return missing;
          if (!Array.isArray(reached)) return unknown;
          const found = reached
            .map(record)
            .find((entry) => entry.full_name === repository);
          if (found === undefined) return missing;
          const has = ["admin", "maintain", "push", "triage", "pull"].find(
            (each) => record(found.permissions)[each] === true,
          );
          return has === permission
            ? present
            : other(`the Team already has ${has} there`);
        },
        write: async () =>
          (await github.grantTeam(login, slug, repository, permission)) ===
          "granted"
            ? { kind: "done" }
            : { kind: "unavailable" },
      }),
    ),
  );

  const settings = plan.repositories.flatMap(({ repository }): Part[] => {
    const { default_workflow_permissions, can_approve_pull_request_reviews } =
      repositorySettings;
    const { allow_merge_commit, delete_branch_on_merge } = repositorySettings;
    return (
      [
        [
          "merges",
          "PATCH",
          `repos/${repository}`,
          { allow_merge_commit, delete_branch_on_merge },
        ],
        [
          "GitHub Actions",
          "PUT",
          `repos/${repository}/actions/permissions/workflow`,
          { default_workflow_permissions, can_approve_pull_request_reviews },
        ],
      ] as const
    ).map(([what, method, path, wanted]) => ({
      name: `Settings of ${what} in ${repository}`,
      read: () => setting(path, wanted),
      write: () => github.write(method, path, wanted),
    }));
  });

  return [
    base,
    ...teams,
    ...repositories,
    ...grants,
    rootContent(plan, host, viewer, id, at),
    ...plan.repositories.slice(1).map((entry, index, all) =>
      entry.template === null
        ? // A data repository follows its Module.
          dataContent(
            entry,
            all[index - 1] as FoundingRepository,
            host,
            viewer,
            at,
          )
        : moduleContent(
            entry,
            entry.template,
            login,
            host,
            viewer,
            at,
            founded,
          ),
    ),
    ...settings,
    rootRules(plan, github, at),
    {
      name: `lazurio organization check and the slots of ${plan.repositories[0]?.repository}`,
      read: async () => {
        const files = await rootFilesOnGitHub(
          github,
          plan.repositories[0]?.repository as string,
        ).catch((error) => {
          if (!(error instanceof FoundingStop)) throw error;
          return null;
        });
        if (files === null) return unknown;
        const found = [
          ...(await rootFindings(files)),
          ...slotFaults(plan, files.get(organizationDocumentFiles.modules)),
        ];
        return found.length === 0 ? present : other(found.join(", "));
      },
    },
  ];
}

/** The root's files with the ids GitHub gave, as its one first commit. */
function rootContent(
  plan: FoundingPlan,
  host: FoundingApplyHost,
  viewer: GitHubViewer | null,
  organization: number,
  at: (path: string) => Promise<unknown>,
): Part {
  const repository = plan.repositories[0]?.repository as string;
  const manifest = organizationDocumentFiles.canonical;
  const start: Start = {
    repository,
    branch: "main",
    base: null,
    // The version is that of the template too.
    message: `Found the Organization with Lazurio ${embeddedIdentity().version}`,
    prepare: async (directory) => {
      const { id } = record(await at(`repos/${repository}`));
      if (typeof id !== "number") return reasonOf(unknown);
      const files = new Map(
        plan.files.map(({ path, content }) => [
          path,
          path === manifest ? withIds(content, organization, id) : content,
        ]),
      );
      const found = await rootFindings(files);
      if (found.length > 0)
        return `the root would not pass lazurio organization check clean (${found.join(", ")})`;
      for (const [path, content] of files) {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), content, { flag: "wx" });
      }
      return null;
    },
  };
  return {
    name: `Content of ${repository}`,
    read: async () => {
      const branches = await at(`repos/${repository}/branches`);
      if (!Array.isArray(branches)) return unknown;
      if (branches.length === 0) return missing;
      const { id, default_branch } = record(await at(`repos/${repository}`));
      const file = await at(`repos/${repository}/contents/${manifest}`);
      if (typeof id !== "number" || file === undefined) return unknown;
      // People go on writing in a founded root. It is this founding's while
      // its manifest names this repository by the id GitHub gave it.
      return default_branch === "main" && names(file, organization, id)
        ? present
        : other(
            `${repository} holds a root that does not name this Organization and repository by GitHub's ids`,
          );
    },
    ...starting(start, host, viewer, at),
  };
}

/** The planned repositories a root does not declare as active slots of their
 * places. */
function slotFaults(plan: FoundingPlan, inventory: string | undefined) {
  const slots = list(record(jsonOf(inventory)).module_slots).map(record);
  return plan.repositories.slice(1).flatMap(({ path, repository }) => {
    const slot = slots.find((each) => each.path === path);
    const { url } = record(slot?.git);
    const remote = githubRemoteCoordinate(String(url));
    return slot?.status === "active" &&
      remote !== null &&
      sameRepository(remote, repository)
      ? []
      : [`the slot ${path} does not declare ${repository} as active`];
  });
}

/** What a repository starts with: one commit of its own. */
type Start = Readonly<{
  repository: string;
  branch: string;
  /** The commit it stands on, a template's release, or null. */
  base: string | null;
  message: string;
  /** Puts everything into the empty `directory`, or says why it cannot.
   * `aside` is a path of its own for what it needs on the way. */
  prepare: (directory: string, aside: string) => Promise<string | null>;
}>;

/** Writes `start` as the first branch of an empty repository, or compares it
 * with the commit an earlier run started the branch with. */
function starting(
  start: Start,
  host: FoundingApplyHost,
  viewer: GitHubViewer | null,
  at: (path: string) => Promise<unknown>,
): Required<Pick<Part, "write" | "verify">> {
  const { git, github } = host;
  const { repository, branch } = start;
  const refused = (detail: string): WriteAnswer => ({
    kind: "refused",
    detail,
  });
  /** The commit of `start`, in a directory that is gone afterwards. */
  const commit = async <Answer>(
    failed: (detail: string) => Answer,
    use: (directory: string) => Promise<Answer>,
  ): Promise<Answer> => {
    const parent = await mkdtemp(join(tmpdir(), "lazurio-founding-"));
    try {
      const directory = join(parent, "content");
      await mkdir(directory);
      const refusal = await start.prepare(directory, join(parent, "aside"));
      if (refusal !== null) return failed(refusal);
      const committed = await git.commitAll(
        directory,
        start.message,
        viewer === null ? undefined : githubCommitIdentity(viewer),
        branch,
      );
      return committed.ok ? await use(directory) : failed(committed.detail);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  };
  return {
    // Never a forced push. That very commit is read back, which names every
    // file and the whole history.
    write: () =>
      commit(refused, async (directory) => {
        const remote = await github.remote(repository);
        const pushed = await git.push(directory, remote, branch);
        if (!pushed.ok) return refused(pushed.detail);
        const local = await git.inspect(directory);
        const head = record(
          await at(`repos/${repository}/git/ref/heads/${branch}`),
        );
        return local.kind === "checkout" &&
          record(head.object).sha === local.commit
          ? { kind: "done" }
          : refused("GitHub does not show the commit that was pushed");
      }),
    // Whatever people have written over it since.
    verify: () =>
      commit(other, async (directory) => {
        const wanted = await git.tree(directory);
        const started = await startedWith(start, at);
        if (wanted === null || started === undefined) return unknown;
        return started.some(({ tree }) => tree === wanted)
          ? present
          : other(
              `${repository} does not start with the content of this plan but with ${started.map(({ message }) => JSON.stringify(String(message).split("\n")[0])).join(", ")}. If another version of Lazurio began this founding, finish it with that one`,
            );
      }),
  };
}

/** The commits that stand right on the base of `start`: the one a founding
 * made, and any a person branched there. */
async function startedWith(
  { repository, branch, base }: Start,
  at: (path: string) => Promise<unknown>,
): Promise<{ tree: unknown; message: unknown }[] | undefined> {
  const started: { tree: unknown; message: unknown }[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const commits = await at(
      `repos/${repository}/commits?sha=${branch}&per_page=30&page=${page}`,
    );
    if (!Array.isArray(commits)) return undefined;
    for (const entry of commits.map(record)) {
      if (entry.sha === base) return started;
      const parents = list(entry.parents).map((parent) => record(parent).sha);
      if (base === null ? parents.length === 0 : parents.includes(base)) {
        const { tree, message } = record(entry.commit);
        started.push({ tree: record(tree).sha, message });
      }
    }
    if (commits.length === 0) return base === null ? started : undefined;
  }
  return undefined;
}

/** A clone of a template at the exact commit of its release, on `main` and
 * without its origin. */
async function releaseClone(
  directory: string,
  template: NonNullable<FoundingRepository["template"]>,
  { github, git }: FoundingApplyHost,
): Promise<string | null> {
  const cloned = await git.clone({
    ...(await github.remote(template.repository)),
    directory,
    branch: "main",
  });
  if (cloned !== "cloned") return `${template.repository} could not be cloned`;
  const started = await git.startAt(directory, template.commit);
  return started.ok ? null : started.detail;
}

/** What an app template names in place of the Organization that takes it. */
const placeholders = (
  login: string,
): readonly (readonly [RegExp, string])[] => [
  [/REPLACE-WITH-ORG-NAME|REPLACE_WITH_ORGANIZATION/g, login],
  [/replace-with-org-slug/g, runtimeOwner(login)],
];

/** Fills in the Organization in the declarations below `directory`. Prose that
 * only tells of a placeholder stays, and so do the starts a release carries in
 * `templates/`: they are the template's, changed only by its next release. */
async function nameOrganization(directory: string, login: string) {
  const files = new Bun.Glob("**/*.{json,yaml}").scan({
    cwd: directory,
    dot: true,
    followSymlinks: false,
  });
  for await (const path of files) {
    if (path.startsWith(".git/") || path.startsWith("templates/")) continue;
    const file = join(directory, path);
    const text = await readFile(file, "utf8");
    const named = placeholders(login).reduce(
      (each, [placeholder, name]) => each.replace(placeholder, name),
      text,
    );
    if (named !== text) await writeFile(file, named);
  }
}

/** A Module as "Přidat do Organizace" leaves it: the release's own history
 * with the Organization's identity in one commit over it, so that the release
 * stays an ancestor and later ones arrive as ordinary merges (0174). The
 * scaffold `module create` starts from has nothing the release lacks. */
function moduleContent(
  { repository, path, port }: FoundingRepository,
  template: NonNullable<FoundingRepository["template"]>,
  login: string,
  host: FoundingApplyHost,
  viewer: GitHubViewer | null,
  at: (path: string) => Promise<unknown>,
  founded: Founded | undefined,
): Part {
  const slug = path.split("/").at(-1);
  const manifest = "lazurio.module.json";
  return {
    name: `Content of ${repository} (${template.repository} ${template.tag})`,
    read: async () => {
      const branches = await at(`repos/${repository}/branches`);
      if (!Array.isArray(branches)) return unknown;
      if (branches.length === 0) return missing;
      const file = await at(`repos/${repository}/contents/${manifest}`);
      if (file === undefined) return unknown;
      const module = record(contentOf(file));
      const app = String(module.default_app);
      const declared = await at(`repos/${repository}/contents/${app}`);
      if (declared === undefined) return unknown;
      const runtime = record(
        record(record(contentOf(declared)).lazurio).runtime,
      );
      const company = founded?.company ?? login;
      const [lease, ...leases] = list(module.port_leases).map(record);
      const faults = (
        [
          [`id in ${manifest}`, module.id, slug],
          [`company in ${manifest}`, module.company, company],
          [
            `port in ${manifest}`,
            leases.length === 0 ? lease?.port : "several",
            port,
          ],
          [`company in ${app}`, runtime.company, company],
          [`module in ${app}`, runtime.module, slug],
          [
            `id in ${app}`,
            String(runtime.id).replace(/-v\d+$/, ""),
            `${runtimeOwner(company)}-${slug}`,
          ],
        ] as const
      ).flatMap(([what, actual, wanted]) =>
        actual === wanted
          ? []
          : [
              `${what} is ${JSON.stringify(actual)}, not ${JSON.stringify(wanted)}`,
            ],
      );
      if (faults.length > 0) return other(faults.join(", "));
      for (const commit of founded?.releases.get(template.repository) ?? [
        template.commit,
      ]) {
        // Its second page has the relation without the changed files.
        const relation = await at(
          `repos/${repository}/compare/${commit}...main?per_page=1&page=2`,
        );
        if (relation === undefined) return unknown;
        if (["ahead", "identical"].includes(String(record(relation).status)))
          return present;
      }
      return other(
        `no ${founded === undefined ? template.tag : "release"} of ${template.repository} is in its history, so later releases would not merge`,
      );
    },
    ...starting(
      {
        repository,
        branch: "main",
        base: template.commit,
        message: `Adopt ${template.repository} ${template.tag} for ${login}`,
        prepare: async (directory) => {
          const refusal = await releaseClone(directory, template, host);
          if (refusal !== null) return refusal;
          await nameOrganization(directory, login);
          // The port of the plan in place of the template's own.
          const file = join(directory, manifest);
          const text = await readFile(file, "utf8");
          const next = text.replace(/("port"\s*:\s*)\d+/, `$1${port}`);
          await writeFile(file, next);
          const module = parseModuleManifest(parseUniqueJson(next));
          return module.id === slug &&
            module.company === login &&
            module.port_leases.length === 1 &&
            module.port_leases[0]?.port === port
            ? null
            : `${template.repository} ${template.tag} does not take the identity of an Organization the way this Lazurio gives it`;
        },
      },
      host,
      viewer,
      at,
    ),
  };
}

/** A Module's data repository, from what its release carries for one. */
function dataContent(
  { repository, branch }: FoundingRepository,
  module: FoundingRepository,
  host: FoundingApplyHost,
  viewer: GitHubViewer | null,
  at: (path: string) => Promise<unknown>,
): Part {
  const login = repository.split("/")[0] as string;
  const { template } = module;
  const config = "repository-db.yaml";
  return {
    name: `Content of ${repository} on ${branch}`,
    read: async () => {
      const branches = await at(`repos/${repository}/branches`);
      if (!Array.isArray(branches)) return unknown;
      if (branches.length === 0) return missing;
      const [found, file] = await Promise.all([
        at(`repos/${repository}`),
        at(`repos/${repository}/contents/${config}?ref=${branch}`),
      ]);
      if (found === undefined || file === undefined) return unknown;
      return record(found).default_branch === branch &&
        textOf(file)
          ?.toLowerCase()
          .includes(`${repository}.git`.toLowerCase()) === true
        ? present
        : other(`${repository} holds other data than ${module.repository}'s`);
    },
    ...starting(
      {
        repository,
        branch,
        base: null,
        message: `Start the data of ${module.repository} from ${template?.repository} ${template?.tag}`,
        prepare: async (directory, aside) => {
          if (template === null) return `${module.repository} has no template`;
          const refusal = await releaseClone(aside, template, host);
          if (refusal !== null) return refusal;
          const data = join(aside, "templates", "data-repo");
          if (!(await Bun.file(join(data, config)).exists()))
            return `${template.repository} ${template.tag} carries no templates/data-repo to start its data from`;
          // A repository of its own, not a directory of the clone.
          await rename(data, directory);
          await nameOrganization(directory, login);
          return null;
        },
      },
      host,
      viewer,
      at,
    ),
  };
}

/** The text of a file as GitHub's contents API gives it. */
const textOf = (file: unknown): string | null => {
  const { content } = record(file);
  return typeof content === "string"
    ? Buffer.from(content, "base64").toString("utf8")
    : null;
};
const jsonOf = (text: string | null | undefined): unknown => {
  try {
    return parseUniqueJson(text ?? "");
  } catch {
    return null;
  }
};
const contentOf = (file: unknown): unknown => jsonOf(textOf(file));

/** Whether a root's manifest, as GitHub's contents API gives the file, names
 * the Organization and the repository by these ids. */
function names(file: unknown, organization: number, root: number): boolean {
  const value = record(contentOf(file));
  return (
    record(record(value.organization).forge_binding).organization_id ===
      String(organization) &&
    record(value.root_repository).repository_id === String(root)
  );
}

/** `lazurio.organization.json` bound to the Organization and the root by the
 * ids GitHub gave them. */
function withIds(text: string, organization: number, root: number): string {
  const value = record(JSON.parse(text));
  const owner = record(value.organization);
  return `${JSON.stringify(
    {
      ...value,
      organization: {
        ...owner,
        forge_binding: {
          ...record(owner.forge_binding),
          binding_state: "verified",
          organization_id: String(organization),
        },
      },
      root_repository: {
        ...record(value.root_repository),
        binding_state: "verified",
        repository_id: String(root),
      },
    },
    null,
    2,
  )}\n`;
}

/** The rules of the root's `main`, where the repository itself answers that
 * it can have them (0232), never by the name of the plan. */
function rootRules(
  plan: FoundingPlan,
  github: FoundingApplyHost["github"],
  at: (path: string) => Promise<unknown>,
): Part {
  const repository = plan.repositories[0]?.repository as string;
  const { enforced: _, ...ruleset } = plan.rootRules;
  const path = `repos/${repository}/rulesets`;
  return {
    name: `Rules of main in ${repository}`,
    read: async () => {
      const [owner, name] = repository.split("/") as [string, string];
      const allowed = await github.branchRules(owner, name);
      if (allowed === "unavailable")
        return {
          kind: "unoffered",
          reason:
            "GitHub has no branch rules for a private repository on this plan, so the agreement in AGENTS.md holds (decision 0232)",
        };
      const found = allowed === "available" ? await at(path) : undefined;
      if (!Array.isArray(found)) return unknown;
      const own = found
        .map(record)
        .find((entry) => entry.name === ruleset.name);
      if (own === undefined) return missing;
      const rules = await at(`${path}/${own.id}`);
      if (rules === undefined || rules === "absent") return unknown;
      return holds(rules, { ...ruleset, enforcement: "active" })
        ? present
        : other(`the rules ${ruleset.name} say something else`);
    },
    write: () =>
      github.write("POST", path, { ...ruleset, enforcement: "active" }),
  };
}
