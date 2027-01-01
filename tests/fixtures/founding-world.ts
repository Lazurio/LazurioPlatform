import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import type { TeamPermission, WriteAnswer } from "../../src/content/github";
import {
  builtInMarketplace,
  type MarketplaceCatalog,
  type MarketplaceOffer,
} from "../../src/launchpad/marketplace";
import type { FoundingApplyHost } from "../../src/organizations/founding-apply";
import { rootTemplate } from "../../src/organizations/founding-plan";
import {
  contentHost,
  remoteRepository,
  stubGitHub,
  type World,
} from "./content-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./owned-files";
import { runChild } from "./run-child";

// What a founding reads and writes, without a network: the published root
// template and the offered app templates as a table of GET answers, and a
// GitHub that keeps what a founding writes. Fictional names only.

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
export const blobId = (text: string) =>
  sha1(`blob ${Buffer.byteLength(text)}\0${text}`);
export const commitOf = (name: string) => sha1(`commit of ${name}`);

const slot = (path: string, slug: string, more = {}) => ({
  path,
  slug,
  category: "planning",
  default_access: "expected",
  required_roles: ["*"],
  source_of_truth: "git-native",
  status: "planned_slot",
  ...more,
});

/** The root template as its release ships it. */
export const template = (): Record<string, string> => ({
  ".github/CODEOWNERS": "# Nahraďte příklad týmem.\n# * @organizace/tym\n",
  ".gitignore": "/workspace/\n/mission-control/\n",
  "AGENTS.md":
    "# [Název Organizace]\n\n[Co děláme\na pro koho.]\n\n## Hranice práce\n\n- [Které údaje kam patří.]\n",
  "CLAUDE.md": "@AGENTS.md\n",
  "README.md":
    "# [Název Organizace]\n\nViz [pravidla](AGENTS.md).\n\n## Po založení\n\nTento oddíl smažte.\n\n1. **Název.** Nahraďte.\n",
  "lazurio.organization.json": JSON.stringify({
    schema_version: "lazurio.organization.v1",
    kind: "template",
    organization: {
      slug: "vyplnit-github-login",
      display_name: "<VYPLNIT_NAZEV_ORGANIZACE>",
      forge_binding: {
        forge: "github",
        locator: "vyplnit-github-login",
        binding_state: "unverified",
      },
      metadata: {},
    },
    root_repository: {
      forge: "github",
      locator: "vyplnit-github-login/vyplnit-github-login_GEN4",
      default_branch: "main",
      binding_state: "unverified",
    },
    manifests: { modules: "modules.manifest.json" },
    teams: [
      {
        slug: "workspace",
        display_name: "<VYPLNIT_DEFAULT_TEAM_NAME>",
        default: true,
      },
    ],
  }),
  "modules.manifest.json": JSON.stringify({
    company: "vyplnit-github-login",
    github_org: "vyplnit-github-login",
    module_slots: [
      slot("workspace/knowledgebase", "knowledgebase", {
        teams: ["workspace"],
      }),
      slot("infra", "infra", { default_access: "restricted" }),
      slot("mission-control", "mission-control"),
      slot("mission-control/db", "mission-control-data", {
        source_of_truth: "repository-db:v3",
      }),
      slot("design-system", "design-system"),
    ],
  }),
});

const offer = (
  module: string,
  generation: string,
  stack: string,
  commit = commitOf(module),
): MarketplaceOffer => {
  const [base] = builtInMarketplace.offers as [MarketplaceOffer];
  const release = {
    ...base.release,
    version: "1.2.3",
    tag: "v1.2.3",
    generation,
    stack,
    commit,
  };
  return {
    ...base,
    id: module,
    module,
    title: { cs: module, en: module },
    repository: `ExampleTemplates/${module}`,
    release,
    releases: [release],
  };
};
export const registry = (): MarketplaceCatalog => ({
  source: "registry",
  commit: commitOf("registry"),
  offers: [
    offer("knowledgebase", "app/v2", "astro-starlight"),
    offer("mission-control", "app/v3", "vite-react"),
    offer("design-system", "app/v1", "astro"),
  ],
});

export type Answers = Record<string, unknown>;
export const unavailable = Symbol("unavailable");

/** A published release whose annotated tag names `commit`. */
export const release = (
  base: string,
  tag: string,
  commit: string,
): Answers => ({
  [`${base}/releases/tags/${tag}`]: {
    tag_name: tag,
    draft: false,
    prerelease: false,
  },
  [`${base}/git/ref/tags/${tag}`]: {
    object: { type: "tag", sha: sha1(commit) },
  },
  [`${base}/git/tags/${sha1(commit)}`]: {
    object: { type: "commit", sha: commit },
  },
});
export const root = `repositories/${rootTemplate.id}`;
export const rootCommit = commitOf("root");

export function templates(files = template()): Answers {
  const published = release(root, "v0.9.0", rootCommit);
  return {
    ...published,
    [`${root}/releases/latest`]: published[`${root}/releases/tags/v0.9.0`],
    [`${root}/git/trees/${rootCommit}?recursive=1`]: {
      truncated: false,
      tree: [
        { path: ".github", mode: "040000", type: "tree", sha: sha1("tree") },
        ...Object.entries(files).map(([path, text]) => ({
          path,
          mode: "100644",
          type: "blob",
          sha: blobId(text),
        })),
      ],
    },
    ...Object.fromEntries(
      Object.values(files).map((text) => [
        `${root}/git/blobs/${blobId(text)}`,
        { encoding: "base64", content: Buffer.from(text).toString("base64") },
      ]),
    ),
    ...Object.assign(
      {},
      ...registry().offers.map(({ module, repository }) =>
        release(`repos/${repository}`, "v1.2.3", commitOf(module)),
      ),
    ),
  };
}

/** The offered app templates as real repositories, their release one commit
 * behind `main`, and the registry and GET answers that name it. */
export async function appTemplates(world: World) {
  const offers = [];
  for (const [module, generation, stack] of [
    ["knowledgebase", "app/v2", "astro-starlight"],
    ["mission-control", "app/v3", "vite-react"],
    ["design-system", "app/v1", "astro"],
  ] as const) {
    const bare = await remoteRepository(
      world,
      `ExampleTemplates/${module}`,
      async (directory) => {
        const files: Record<string, string> = {
          "AGENTS.md": "Fill in REPLACE-WITH-ORG-NAME when adopting.\n",
          "lazurio.module.json": `${JSON.stringify(
            {
              schema_version: "lazurio.module.v1",
              id: module,
              company: "REPLACE-WITH-ORG-NAME",
              tcp_port_policy: { mode: "single" },
              port_leases: [{ id: "main", host: "127.0.0.1", port: 24_901 }],
              apps: [`${generation}/package.json`],
              default_app: `${generation}/package.json`,
            },
            null,
            2,
          )}\n`,
          [`${generation}/package.json`]: `{ "lazurio": { "runtime": { "id": "replace-with-org-slug-${module}-${generation.slice(4)}", "company": "REPLACE-WITH-ORG-NAME", "module": "${module}" } } }\n`,
          ...(module === "mission-control"
            ? {
                "templates/data-repo/repository-db.yaml":
                  "data_repo:\n  remote: git@github.com:REPLACE_WITH_ORGANIZATION/mission-control-data.git\n  branch: v3\n",
                "templates/data-repo/data/plans/.gitkeep": "",
              }
            : {}),
        };
        for (const [path, text] of Object.entries(files)) {
          await mkdir(dirname(join(directory, path)), { recursive: true });
          await writeFile(join(directory, path), text);
        }
      },
    );
    const git = (...args: string[]) =>
      runChild(["git", "--git-dir", bare, ...args], {
        env: {
          PATH: Bun.env.PATH ?? "/usr/bin:/bin",
          GIT_AUTHOR_NAME: "T",
          GIT_AUTHOR_EMAIL: "t@example.invalid",
          GIT_COMMITTER_NAME: "T",
          GIT_COMMITTER_EMAIL: "t@example.invalid",
        },
      });
    const commit = (await git("rev-parse", "main")).stdout.trim();
    const later = await git(
      ...["commit-tree", "-p", commit, "-m", "After the release"],
      `${commit}^{tree}`,
    );
    await git("update-ref", "refs/heads/main", later.stdout.trim());
    offers.push(offer(module, generation, stack, commit));
  }
  const catalog: MarketplaceCatalog = { ...registry(), offers };
  const table: Answers = {
    ...templates(),
    ...Object.assign(
      {},
      ...offers.map(({ repository, release: { tag, commit } }) =>
        release(`repos/${repository}`, tag, commit),
      ),
    ),
  };
  return { catalog, table };
}

/** What GitHub does with one write instead of doing it: refuses it, does it
 * and loses the answer, or does it while the founding's process dies. */
export type Mishap = "refused" | "answer-lost" | "killed";
export class Killed extends Error {}

type FakeTeam = {
  id: number;
  name: string;
  description: string;
  members: Set<string>;
  grants: Map<string, TeamPermission>;
};
type FakeRepository = {
  id: number;
  name: string;
  description: string;
  private: boolean;
  archived: boolean;
  allow_merge_commit: boolean;
  delete_branch_on_merge: boolean;
  workflow: Record<string, unknown>;
  rulesets: Record<string, unknown>[];
};

/** An existing GitHub Organization that keeps what is written to it, with
 * GitHub's defaults for a new one. Its repositories are the bare ones of
 * `stubGitHub`, which `module create` is tested with; git runs for real. */
export function foundingGitHub(
  world: World,
  apps: Awaited<ReturnType<typeof appTemplates>>,
  login: string,
  plan: "free" | "team" = "free",
) {
  const ada = { login: "ada-ex", databaseId: 7 };
  const { github: stub } = stubGitHub(world, {
    viewer: { kind: "signed-in", viewer: ada },
  });
  const { table, catalog } = apps;
  const teams = new Map<string, FakeTeam>();
  const repositories = new Map<string, FakeRepository>();
  const state = {
    basePermission: "read" as unknown,
    teams,
    repositories,
    owner: true,
    scopes: ["admin:org", "repo", "workflow"] as readonly string[] | null,
    /** Every write GitHub was asked for. */
    writes: [] as string[],
    /** What happens to a write, by its line in `writes`. */
    mishap: (_write: string): Mishap | undefined => undefined,
  };
  let ids = 9000;
  const nextId = () => ++ids;

  const git = async (name: string, ...args: string[]) =>
    runChild(
      ["git", "--git-dir", join(world.remotes, login, `${name}.git`), ...args],
      { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
    );
  const branchesOf = async (name: string) =>
    (
      await git(name, "for-each-ref", "--format=%(refname:short)", "refs/heads")
    ).stdout
      .split("\n")
      .filter((line) => line !== "");
  const repositoryOf = async (name: string) => {
    const {
      workflow: _,
      rulesets: __,
      ...entry
    } = repositories.get(name) as FakeRepository;
    return {
      ...entry,
      full_name: `${login}/${name}`,
      // The first branch pushed becomes the default one.
      default_branch: (await branchesOf(name))[0] ?? "main",
    };
  };

  const repositoryRead = async (
    name: string,
    path: string,
  ): Promise<unknown> => {
    const entry = repositories.get(name);
    if (entry === undefined) return undefined;
    if (path === "") return repositoryOf(name);
    if (path === "/actions/permissions/workflow") return entry.workflow;
    if (path === "/rulesets")
      return plan === "free" ? undefined : entry.rulesets;
    if (path.startsWith("/rulesets/"))
      return entry.rulesets.find((rules) => path.endsWith(`/${rules.id}`));
    if (path === "/branches")
      return (await branchesOf(name)).map((branch) => ({ name: branch }));
    const [, head] = /^\/git\/ref\/heads\/(.+)$/.exec(path) ?? [];
    if (head !== undefined) {
      const sha = (await git(name, "rev-parse", head)).stdout.trim();
      return { object: { type: "commit", sha } };
    }
    const [, blob] = /^\/git\/blobs\/(.+)$/.exec(path) ?? [];
    if (blob !== undefined) {
      const { stdout } = await git(name, "cat-file", "blob", blob);
      return {
        encoding: "base64",
        content: Buffer.from(stdout).toString("base64"),
      };
    }
    const [, from] = /^\/compare\/([0-9a-f]+)\.\.\.main\?/.exec(path) ?? [];
    if (from !== undefined) {
      const known = await git(name, "cat-file", "-e", from);
      if (known.exitCode !== 0) return undefined;
      const above = await git(
        name,
        "merge-base",
        "--is-ancestor",
        from,
        "main",
      );
      return { status: above.exitCode === 0 ? "ahead" : "diverged" };
    }
    const [, branch, page] =
      /^\/commits\?sha=([^&]+)&per_page=30&page=(\d+)$/.exec(path) ?? [];
    if (page !== undefined) {
      const log = await git(
        name,
        ...["log", String(branch), "--format=%H %T %P", "--max-count=30"],
        `--skip=${(Number(page) - 1) * 30}`,
      );
      return log.stdout
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => {
          const [sha, tree, ...parents] = line.trim().split(" ");
          return {
            sha,
            commit: { tree: { sha: tree } },
            parents: parents.map((parent) => ({ sha: parent })),
          };
        });
    }
    if (path === "/git/trees/main?recursive=1") {
      const tree = await git(name, "ls-tree", "-r", "main");
      return {
        truncated: false,
        tree: tree.stdout
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => {
            const [about, file] = line.split("\t") as [string, string];
            const [mode, type, sha] = about.split(" ");
            return { mode, type, sha, path: file };
          }),
      };
    }
    const [, content, ref] =
      /^\/contents\/([^?]+)(?:\?ref=(.+))?$/.exec(path) ?? [];
    if (content !== undefined) {
      const file = await git(name, "show", `${ref ?? "main"}:${content}`);
      return file.exitCode === 0
        ? { content: Buffer.from(file.stdout).toString("base64") }
        : undefined;
    }
    throw new Error(`Nobody taught this GitHub to read ${path}`);
  };

  const read = async (path: string): Promise<unknown> => {
    if (Object.hasOwn(table, path)) return table[path];
    if (path === `orgs/${login}`)
      return {
        login,
        id: 4242,
        public_repos: 0,
        total_private_repos: repositories.size,
        plan: { name: plan },
        default_repository_permission: state.basePermission,
      };
    if (path === `orgs/${login}/repos?per_page=20&type=all`)
      return Promise.all([...repositories.keys()].map(repositoryOf));
    if (path === `orgs/${login}/teams?per_page=30`)
      return [...teams].map(([slug, { description }]) => ({
        slug,
        description,
      }));
    const team = new RegExp(`^orgs/${login}/teams/([^/]+)(.*)$`).exec(path);
    if (team !== null) {
      const found = teams.get(team[1] as string);
      if (found === undefined) return undefined;
      if (team[2] === "")
        return { slug: team[1], description: found.description };
      if (team[2] === "/members")
        return [...found.members].map((member) => ({ login: member }));
      return [...found.grants].map(([full_name, permission]) => ({
        full_name,
        permissions: Object.fromEntries(
          ["pull", "triage", "push", "maintain", "admin"].map(
            (each, at, all) => [each, at <= all.indexOf(permission)],
          ),
        ),
      }));
    }
    const repository = new RegExp(`^repos/${login}/([^/]+)(.*)$`).exec(path);
    return repository === null
      ? undefined
      : repositoryRead(repository[1] as string, repository[2] as string);
  };

  const write = async (
    method: string,
    path: string,
    body: Readonly<Record<string, unknown>> = {},
  ): Promise<void> => {
    if (path === `orgs/${login}`)
      state.basePermission = body.default_repository_permission;
    else if (path === `orgs/${login}/teams`)
      teams.set(String(body.name).toLowerCase(), {
        id: nextId(),
        name: String(body.name),
        description: String(body.description),
        // Whoever creates a Team is in it.
        members: new Set([ada.login]),
        grants: new Map(),
      });
    else if (method === "DELETE") {
      const [, slug, member] =
        /teams\/([^/]+)\/memberships\/([^/]+)$/.exec(path) ?? [];
      if (slug === undefined || member === undefined)
        throw new Error(`A founding deletes nothing: ${path}`);
      teams.get(slug)?.members.delete(member);
    } else {
      const [, name, rest] =
        new RegExp(`^repos/${login}/([^/]+)(.*)$`).exec(path) ?? [];
      const entry = repositories.get(name ?? "");
      if (entry === undefined) throw new Error(`Nothing to write at ${path}`);
      if (rest === "") Object.assign(entry, body);
      else if (rest === "/rulesets")
        entry.rulesets.push({
          id: nextId(),
          source_type: "Repository",
          ...body,
        });
      else entry.workflow = { ...entry.workflow, ...body };
    }
  };

  /** Does `act`, or what the scenario has happen to it. */
  const asked = async <Answer>(
    line: string,
    act: () => Promise<Answer>,
    instead: (mishap: "refused" | "answer-lost") => Answer,
  ): Promise<Answer> => {
    state.writes.push(line);
    const mishap = state.mishap(line);
    if (mishap === "refused") return instead(mishap);
    const answer = await act();
    if (mishap === "killed") throw new Killed(line);
    return mishap === undefined ? answer : instead(mishap);
  };

  const real = contentHost(world, stub);
  const host: FoundingApplyHost = {
    lockDirectory: world.lockDirectory,
    sleep: async () => {},
    offers: async () => catalog,
    git: {
      ...real.git,
      push: (directory, remote, branch) =>
        asked(
          `push ${remote.url}`,
          () => real.git.push(directory, remote, branch),
          () => ({ ok: false, detail: "git push failed: rejected" }),
        ),
    },
    github: {
      viewer: stub.viewer,
      remote: stub.remote,
      tokenScopes: async () => state.scopes,
      owners: async () => [ada.login, "bob-ex"],
      membership: async () => ({
        kind: "member",
        state: "active",
        role: state.owner ? "admin" : "member",
      }),
      branchRules: async () => (plan === "free" ? "unavailable" : "available"),
      read: async (path) => {
        const value = await read(path);
        return value === undefined
          ? { kind: "missing" }
          : { kind: "read", value };
      },
      write: (method, path, body) =>
        asked<WriteAnswer>(
          `${method} ${path}`,
          async () => {
            await write(method, path, body);
            return { kind: "done" };
          },
          (mishap) =>
            mishap === "refused"
              ? { kind: "refused", detail: "HTTP 403 Forbidden" }
              : { kind: "unavailable" },
        ),
      createRepository: (name, description, organization) =>
        asked(
          `create ${name}`,
          async () => {
            if (repositories.has(name)) return { kind: "failed" };
            const made = await stub.createRepository(
              name,
              description,
              organization,
            );
            repositories.set(name, {
              id: nextId(),
              name,
              description,
              private: true,
              archived: false,
              allow_merge_commit: true,
              delete_branch_on_merge: false,
              workflow: {
                default_workflow_permissions: "write",
                can_approve_pull_request_reviews: true,
              },
              rulesets: [],
            });
            return made;
          },
          () => ({ kind: "failed" }),
        ),
      grantTeam: (_organization, team, fullName, permission) =>
        asked(
          `grant ${team} ${permission} ${fullName}`,
          async () => {
            teams.get(team)?.grants.set(fullName, permission);
            return "granted" as const;
          },
          () => "failed" as const,
        ),
    },
  };
  return { host, state };
}
