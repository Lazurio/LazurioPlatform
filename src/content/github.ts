import { parse } from "node:path";
import { parseUniqueJson } from "../providers/unique-json";
import { ghStatus, parseRateLimit, rateLimited } from "../tools/gh-status";
import type { ToolsEnvironment } from "../tools/overview";
import { type GithubLimit, resolveOnPath } from "../tools/status";
import { githubLoginPattern, repositoryPattern } from "./model";
import type {
  BranchRules,
  MembershipAnswer,
  RepositoryPermission,
} from "./role";

// The GitHub side of content installation, through this Environment's own
// GitHub sign-in: gh's (decision F19), found on the operator's PATH and run
// with the operator's home, exactly as the Launchpad's other GitHub reads run
// it (`askGitHub`). An injectable interface, so the core is tested without a
// network. No token is read, printed or passed anywhere: gh holds it, and git
// gets gh as its credential helper only for an HTTPS remote. A public
// Environment has none of it (`anonymousGitHub`).
//
// On a Team Environment the gh found there is the Organization's brokered gh
// (Lazurio/github-app `adapter/brokered-gh.mjs`, which Machines installs as
// `/usr/local/bin/gh`, #488): GitHub's App identity Lazurio for GitHub, with a
// token minted for exactly one repository per command. Every call here speaks
// its contract, which a person's gh takes just as well: gh runs outside any
// checkout (the filesystem root), so no checkout's origin picks the
// repository; a read of one repository names it in `GH_REPO`; the adapter's
// refusals, which carry no API status, are read by their words; and an HTTPS
// clone keeps git's own configured credential helper wherever gh is that App
// identity (`remote`), because the adapter refuses every `gh auth` command
// and the hosting points git's helper at the same broker.

export type GitHubViewer = Readonly<{
  login: string;
  /** The account's numeric id (`id` of `GET /user`). */
  databaseId: number;
  /** The profile's name (`name` of `GET /user`), when the account set one. */
  name?: string;
}>;

export type ViewerAnswer =
  | Readonly<{ kind: "signed-in"; viewer: GitHubViewer }>
  | Readonly<{ kind: "signed-out" }>
  | Readonly<{ kind: "unavailable" }>;

export type GitHubRepository = Readonly<{
  /** `<owner>/<name>` as GitHub spells it now. */
  fullName: string;
  /** The repository's immutable id; it stays the same through a rename or
   * transfer, and a redirect from an old `<owner>/<name>` answers it
   * (#1281). Absent where an answer did not carry it. */
  databaseId?: number;
  owner: Readonly<{ login: string; databaseId: number; kind: string }>;
  private: boolean;
  archived: boolean;
  /** Whether this identity may read it (`permissions.pull`). */
  readable: boolean;
  /** The highest permission this identity has on it, or null. */
  permission: RepositoryPermission | null;
}>;

export type RepositoryAnswer =
  | Readonly<{ kind: "observed"; repository: GitHubRepository }>
  /** GitHub answered 404: absent, or not visible to this identity. GitHub
   * does not say which, and neither does this. */
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

/** A Team as GitHub names it: its slug and its numeric id. */
export type GitHubTeam = Readonly<{ slug: string; databaseId: number }>;

export type TeamAnswer =
  | Readonly<{ kind: "observed"; team: GitHubTeam }>
  /** 404: no such Team, or one this identity cannot see. */
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

/** The repository permissions a Team grant names (REST's `permission`). */
export type TeamPermission = "pull" | "triage" | "push" | "maintain" | "admin";

export type DeclarationAnswer =
  | Readonly<{ kind: "file"; value: unknown }>
  /** 404: no such file, or the repository is absent or not readable. */
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

/** The parsed answer of one GET, and nothing inferred from it: `missing` is
 * GitHub's 404, which it also gives for what this identity may not see. */
export type ReadAnswer =
  | Readonly<{ kind: "read"; value: unknown }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>;

/** What GitHub did with one write. `detail` is its own message; whether an
 * `unavailable` write happened is not known until it is read. */
export type WriteAnswer =
  | Readonly<{ kind: "done" }>
  | Readonly<{ kind: "refused"; detail: string }>
  | Readonly<{ kind: "unavailable" }>;

export type ContentGitHub = Readonly<{
  /** Who gh works as on this Environment. */
  viewer(): Promise<ViewerAnswer>;
  /** How many of this adapter's requests GitHub refused for a rate limit
   * so far (HTTP 403 or 429 whose answer names it, #1223), for diagnostics
   * only: which operation the limit stopped is `observeLimit`'s
   * (`limit-scope.ts`). */
  rateLimitRefusals?(): number;
  /** The limit GitHub's `rate_limit` names now (which GitHub does not
   * count), or undefined when it does not answer. */
  rateLimit?(): Promise<GithubLimit | undefined>;
  /** The OAuth scopes of this sign-in's token (`parseTokenScopes`). */
  tokenScopes(): Promise<readonly string[] | null>;
  /** One GET of a REST path. Only `lazurio organization create` and the
   * access check of a private module (`module-create-private.ts`) use it. */
  read?(path: string): Promise<ReadAnswer>;
  /** One write of a REST path that has no operation of its own here. The
   * caller reads back what it wrote. Only `lazurio organization create` and
   * the question of a private module founded in the overview
   * (`module-create-service.ts`). */
  write?(
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: Readonly<Record<string, unknown>>,
  ): Promise<WriteAnswer>;
  repository(owner: string, name: string): Promise<RepositoryAnswer>;
  /** Whether the repository can have branch rules, by its own answer (root
   * decision 0232): its rulesets answer at all (`available`), or GitHub
   * refuses them because the plan does not allow them for a private
   * repository (`unavailable`); anything else is `unknown`. Only the Module
   * role of `write` on an Organization's root depends on it. */
  branchRules?(owner: string, name: string): Promise<BranchRules>;
  /** The viewer's membership in an Organization (an Owner is an active
   * `admin` membership). */
  membership(organization: string): Promise<MembershipAnswer>;
  /** The repository's `lazurio.organization.json` on its default branch,
   * parsed, as this identity can read it. */
  declaration(owner: string, name: string): Promise<DeclarationAnswer>;
  /** The Organization's repositories this identity can read, not archived,
   * as `<owner>/<name>`, or `unavailable`. */
  organizationRepositories(
    organization: string,
  ): Promise<readonly string[] | "unavailable">;
  /** Digest of exact repository identities and default branch tips. A
   * missing or partial answer cannot replace reading declarations. */
  declarationSnapshot?(repositories: readonly string[]): Promise<string | null>;
  /** Every Organization membership of the viewer this sign-in can see
   * (`GET user/memberships/orgs`), or `unavailable`. A 404 of `membership`
   * is also what a sign-in that cannot see the membership gets; a listing
   * that answers is what tells a confirmed absence from that. Only `lazurio
   * organization role` reads it (#866). */
  memberships?(): Promise<
    | readonly Readonly<{
        organization: string;
        state: "active" | "pending";
        role: "admin" | "member";
      }>[]
    | "unavailable"
  >;
  /** The Organization's active Owners as GitHub lists them to this identity
   * (`GET orgs/<org>/members?role=admin`), regardless of account type, or
   * `unavailable`. Only `lazurio organization role` reads it (#866). */
  owners?(organization: string): Promise<readonly string[] | "unavailable">;
  /** The viewer's own repositories created from `template`, as
   * `<owner>/<name>`, or `unavailable`. */
  templateDerived(template: string): Promise<readonly string[] | "unavailable">;
  /** Creates `<owner>/<name>` from `template` as a private repository of
   * `owner`; the answer says whether GitHub created it private. */
  generate(
    template: string,
    owner: string,
    name: string,
    description: string,
  ): Promise<
    | Readonly<{ kind: "created"; private: boolean }>
    | Readonly<{ kind: "failed" }>
  >;
  /** Whether the repository's `main` branch exists (a generated repository
   * is filled asynchronously). */
  branchReady(owner: string, name: string): Promise<boolean>;
  /** Creates the empty private repository `name` of the account gh is
   * signed in with (`POST /user/repos`), or, given an `organization`, of
   * that Organization (`POST /orgs/<organization>/repos`): no README, no
   * license, no template. The answer is GitHub's account of the repository
   * it created, which the caller verifies (decision F52). */
  createRepository(
    name: string,
    description: string,
    organization?: string,
  ): Promise<
    | Readonly<{ kind: "created"; repository: GitHubRepository }>
    | Readonly<{ kind: "failed" }>
  >;
  /** An Organization's Team by its slug (`GET orgs/<org>/teams/<slug>`), as
   * this identity can see it. */
  team(organization: string, slug: string): Promise<TeamAnswer>;
  /** Grants a Team `permission` on a repository of its Organization (`PUT
   * orgs/<org>/teams/<team>/repos/<owner>/<name>`) and reads the grant back;
   * `granted` only when GitHub then answers that the Team reaches it with
   * that permission. */
  grantTeam(
    organization: string,
    team: string,
    fullName: string,
    permission: TeamPermission,
  ): Promise<"granted" | "failed">;
  /** The Git remote of a repository for this sign-in: SSH when gh's
   * `git_protocol` is `ssh`, otherwise HTTPS with gh as the credential
   * helper, as `gh repo clone` and `gh auth setup-git` do; where gh is a
   * GitHub App's identity (a Team Environment's brokered gh), HTTPS with
   * git's own configured helper (no `credentialHelper`). */
  remote(fullName: string): Promise<
    Readonly<{
      url: string;
      /** For HTTPS: git's `credential.helper` value for github.com. */
      credentialHelper?: string;
    }>
  >;
}>;

/** GitHub on a public Environment (root decision 0204 point 5, decision F55's
 * addendum of 2026-10-17), which has no identity at all: no gh account, no
 * App, no token. Reader-only by its shape: its one capability is where a
 * public repository is read, `https://github.com/<owner>/<repository>.git`
 * with the empty credential helper, which makes the git adapter clone it
 * isolated from every configuration, credential and helper
 * (`anonymousGitEnvironment`), so a clone carries nothing of anyone and
 * GitHub answers it as it answers anyone. It reads nothing of GitHub's API
 * and has nothing that creates, grants or pushes. */
export const anonymousGitHub = Object.freeze({
  remote(fullName: string): Readonly<{ url: string; credentialHelper: "" }> {
    if (!repositoryPattern.test(fullName))
      throw new Error("Invalid repository coordinate");
    return Object.freeze({
      url: `https://github.com/${fullName}.git`,
      credentialHelper: "",
    });
  },
});

const timeoutMs = 20_000;

// The name of a repository GitHub accepts (as `repositoryPattern`'s).
const repositoryNamePattern = /^[A-Za-z0-9_.-]{1,100}$/;

type GhAnswer =
  | Readonly<{ kind: "ok"; stdout: string }>
  | Readonly<{
      kind: "error";
      exitCode: number;
      status: string | null;
      stdout: string;
      stderr: string;
    }>
  | Readonly<{ kind: "unavailable" }>;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The `status` of a GitHub API error document gh prints on stdout
 * (`{"message":"Not Found",…,"status":"404"}`), when it is one. */
// Who hears that GitHub refused a request for its rate limit: the
// operations of a content run (`limit-scope.ts`, which sets it on the
// server). Nothing here creates an async context, so this module stays safe
// in the page's bundle, which includes it through the Tools' views.
let limitRefusal: () => void = () => {};

/** Sets who hears GitHub's refusals for its rate limit (`limit-scope.ts`). */
export function onLimitRefusal(listener: () => void): void {
  limitRefusal = listener;
}

function errorMessage(stdout: string): string {
  try {
    const message = record(JSON.parse(stdout))?.message;
    return typeof message === "string" ? message : "";
  } catch {
    return "";
  }
}

function errorStatus(stdout: string): string | null {
  try {
    const status = record(JSON.parse(stdout))?.status;
    return typeof status === "string" && /^[0-9]{3}$/.test(status)
      ? status
      : null;
  } catch {
    return null;
  }
}

export function parseViewer(stdout: string): GitHubViewer | null {
  try {
    const value = record(JSON.parse(stdout));
    const login = value?.login;
    const id = value?.id;
    if (
      typeof login !== "string" ||
      !githubLoginPattern.test(login) ||
      typeof id !== "number" ||
      !Number.isSafeInteger(id) ||
      id < 1
    )
      return null;
    const name =
      typeof value?.name === "string"
        ? [...value.name]
            .filter((character) => character >= " " && character !== "\u007f")
            .join("")
            .trim()
            .slice(0, 200)
        : "";
    return Object.freeze({
      login,
      databaseId: id,
      ...(name === "" ? {} : { name }),
    });
  } catch {
    return null;
  }
}

const permissionOrder: readonly [string, RepositoryPermission][] = [
  ["admin", "admin"],
  ["maintain", "maintain"],
  ["push", "write"],
  ["triage", "triage"],
  ["pull", "read"],
];

/** The highest permission REST's `permissions` object grants, or null. */
function highestPermission(
  permissions: Record<string, unknown> | null,
): RepositoryPermission | null {
  for (const [field, permission] of permissionOrder)
    if (permissions?.[field] === true) return permission;
  return null;
}

/** Whether a Team Environment's brokered gh refused a repository as not this
 * Team's (its stderr, `Brokered gh failed closed: <why>`, exit 1, no API
 * status): the broker mints only for a repository of its Organization on
 * which the Team holds a grant, and answers anything else "refused the
 * request"; without a repository named it has none to mint for. Every other
 * refusal of the adapter (the broker not reachable, an invalid answer, its
 * configuration missing) is GitHub not answering now. */
export function brokeredRefusalDenies(stderr: string): boolean {
  return /^Brokered gh failed closed: (?:GitHub token broker refused the request|run gh inside a Team repository checkout)/m.test(
    stderr,
  );
}

/** `GET /user/memberships/orgs/<org>`, as `organization-owner.ts` reads it. */
export function parseMembership(stdout: string): MembershipAnswer {
  try {
    const value = record(JSON.parse(stdout));
    const state = value?.state;
    const role = value?.role;
    if (
      (state !== "active" && state !== "pending") ||
      (role !== "admin" && role !== "member")
    )
      return { kind: "unavailable" };
    return Object.freeze({ kind: "member", state, role });
  } catch {
    return { kind: "unavailable" };
  }
}

/** The OAuth scopes GitHub names for the token of this answer (`gh api
 * --include`: the status line and the headers, a blank line, the body), or
 * null when it names none: a fine-grained token or a GitHub App's user token
 * has no such header, and an answer other than 200 says nothing. */
export function parseTokenScopes(stdout: string): readonly string[] | null {
  const [head] = stdout.split(/\r?\n\r?\n/, 1);
  const lines = (head ?? "").split(/\r?\n/);
  if (!/^HTTP\/[0-9.]+ 200\b/.test(lines[0] ?? "")) return null;
  const header = lines.find((line) => /^x-oauth-scopes:/i.test(line));
  if (header === undefined) return null;
  return Object.freeze(
    header
      .slice(header.indexOf(":") + 1)
      .split(",")
      .map((scope) => scope.trim())
      .filter((scope) => scope !== ""),
  );
}

export function parseRepository(stdout: string): GitHubRepository | null {
  try {
    const value = record(JSON.parse(stdout));
    const owner = record(value?.owner);
    const permissions = record(value?.permissions);
    const fullName = value?.full_name;
    if (
      typeof fullName !== "string" ||
      !repositoryPattern.test(fullName) ||
      owner === null ||
      typeof owner.login !== "string" ||
      !githubLoginPattern.test(owner.login) ||
      typeof owner.id !== "number" ||
      !Number.isSafeInteger(owner.id) ||
      typeof owner.type !== "string" ||
      typeof value?.private !== "boolean" ||
      typeof value?.archived !== "boolean"
    )
      return null;
    const id = value?.id;
    return Object.freeze({
      fullName,
      ...(typeof id === "number" && Number.isSafeInteger(id) && id > 0
        ? { databaseId: id }
        : {}),
      owner: Object.freeze({
        login: owner.login,
        databaseId: owner.id,
        kind: owner.type,
      }),
      private: value.private,
      archived: value.archived,
      // A public repository answers without `permissions` to an anonymous
      // reader only; a signed-in gh always gets them.
      readable: permissions?.pull === true,
      permission: highestPermission(permissions),
    });
  } catch {
    return null;
  }
}

// A Team's slug as GitHub forms it: lowercase letters, digits and hyphens.
const teamSlugPattern = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;

/** `GET orgs/<org>/teams/<slug>`: the Team's slug and id. */
export function parseTeam(stdout: string): GitHubTeam | null {
  try {
    const value = record(JSON.parse(stdout));
    const slug = value?.slug;
    const id = value?.id;
    if (
      typeof slug !== "string" ||
      !teamSlugPattern.test(slug) ||
      typeof id !== "number" ||
      !Number.isSafeInteger(id) ||
      id < 1
    )
      return null;
    return Object.freeze({ slug, databaseId: id });
  } catch {
    return null;
  }
}

// Whether a read permission covers the one a grant named.
const grantOrder: readonly RepositoryPermission[] = [
  "read",
  "triage",
  "write",
  "maintain",
  "admin",
];
const grantNames: Readonly<Record<TeamPermission, RepositoryPermission>> = {
  pull: "read",
  triage: "triage",
  push: "write",
  maintain: "maintain",
  admin: "admin",
};
function reaches(
  permission: RepositoryPermission | null,
  granted: TeamPermission,
): boolean {
  return (
    permission !== null &&
    grantOrder.indexOf(permission) >= grantOrder.indexOf(grantNames[granted])
  );
}

/** gh on this Environment, as the Launchpad's other GitHub reads run it. */
export function ghContentGitHub(
  environment: ToolsEnvironment,
  options: Readonly<{ sleep?: (ms: number) => Promise<void> }> = {},
): ContentGitHub {
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let located: Promise<string | undefined> | undefined;
  // Requests GitHub refused for a rate limit (`rateLimitRefusals`).
  let refusals = 0;
  const gh = () => {
    located ??= resolveOnPath("gh", environment.path);
    return located;
  };
  const env = () => {
    const value: Record<string, string> = {
      ...environment.network,
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      NO_COLOR: "1",
    };
    if (environment.home) value.HOME = environment.home;
    if (environment.path) value.PATH = environment.path;
    for (const [name, entry] of Object.entries(environment.xdg ?? {}))
      value[name] = entry;
    return value;
  };
  // Outside any checkout, so the brokered gh takes its repository from
  // `GH_REPO` alone, never from the origin of the directory this process
  // happens to run in (the Folder, a module an agent works in).
  const outside = (home: string) => parse(home).root;
  const run = async (
    args: readonly string[],
    extra: Readonly<Record<string, string>> = {},
    stdin?: string,
  ): Promise<GhAnswer> => {
    const executable = await gh();
    if (executable === undefined || !environment.home)
      return { kind: "unavailable" };
    try {
      const result = await environment.run(
        [executable, ...args],
        timeoutMs,
        { ...env(), ...extra },
        {
          cwd: outside(environment.home),
          ...(stdin === undefined ? {} : { stdin }),
        },
      );
      if (result === "timeout") return { kind: "unavailable" };
      if (result.exitCode === 0) return { kind: "ok", stdout: result.stdout };
      const status = errorStatus(result.stdout);
      // GitHub's answer itself: its status and its message (gh prints the
      // body of an API error on stdout).
      if (
        (status === "403" || status === "429") &&
        rateLimited(`${status} ${errorMessage(result.stdout)}`)
      ) {
        refusals += 1;
        limitRefusal();
      }
      return {
        kind: "error",
        exitCode: result.exitCode,
        status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    } catch {
      return { kind: "unavailable" };
    }
  };
  // Whether gh works here as a GitHub App's identity (Lazurio for GitHub
  // through the Organization's broker), as its sign-in probe reads it: the
  // one `gh auth` command the brokered gh answers. `unknown` when the probe
  // did not answer (a timeout, gh not runnable), never taken for "not the
  // App"; a definite answer is kept for this instance.
  let identity: "app" | "other" | undefined;
  const appIdentity = async (): Promise<"app" | "other" | "unknown"> => {
    if (identity !== undefined) return identity;
    const executable = await gh();
    const home = environment.home;
    if (executable === undefined || !home) return "unknown";
    const status = await ghStatus(
      (command, ms) =>
        environment.run(command, ms, env(), { cwd: outside(home) }),
      executable,
      timeoutMs,
    );
    if (status.signIn.state === "unknown") return "unknown";
    if (
      status.signIn.state === "signed-in" &&
      status.signIn.identity === "unknown"
    )
      return "unknown";
    identity =
      status.signIn.state === "signed-in" && status.signIn.identity === "app"
        ? "app"
        : "other";
    return identity;
  };
  const repositoryPath = (owner: string, name: string) => {
    const fullName = `${owner}/${name}`;
    if (!repositoryPattern.test(fullName))
      throw new Error("Invalid repository coordinate");
    return `repos/${fullName}`;
  };
  return Object.freeze({
    rateLimitRefusals: () => refusals,
    async rateLimit(): Promise<GithubLimit | undefined> {
      const answer = await run(["api", "rate_limit"]);
      return answer.kind === "ok" ? parseRateLimit(answer.stdout) : undefined;
    },
    async viewer(): Promise<ViewerAnswer> {
      const answer = await run(["api", "user"]);
      if (answer.kind === "ok") {
        const viewer = parseViewer(answer.stdout);
        return viewer === null
          ? { kind: "unavailable" }
          : { kind: "signed-in", viewer };
      }
      // gh exits 4 when it has no sign-in; GitHub answers 401 to a revoked one.
      if (
        answer.kind === "error" &&
        (answer.exitCode === 4 || answer.status === "401")
      )
        return { kind: "signed-out" };
      return { kind: "unavailable" };
    },
    async tokenScopes() {
      const answer = await run(["api", "--include", "user"]);
      return answer.kind === "ok" ? parseTokenScopes(answer.stdout) : null;
    },
    async read(path): Promise<ReadAnswer> {
      const answer = await run(["api", "--method", "GET", path]);
      if (answer.kind === "error" && answer.status === "404")
        return { kind: "missing" };
      if (answer.kind !== "ok") return { kind: "unavailable" };
      try {
        return { kind: "read", value: parseUniqueJson(answer.stdout) };
      } catch {
        return { kind: "unavailable" };
      }
    },
    async write(method, path, body): Promise<WriteAnswer> {
      const answer = await run(
        [
          "api",
          "--method",
          method,
          path,
          ...(body === undefined ? [] : ["--input", "-"]),
        ],
        {},
        body === undefined ? undefined : JSON.stringify(body),
      );
      if (answer.kind === "ok") return { kind: "done" };
      return answer.kind === "error" && answer.status !== null
        ? {
            kind: "refused",
            detail: `HTTP ${answer.status} ${errorMessage(answer.stdout)}`,
          }
        : { kind: "unavailable" };
    },
    async repository(owner, name): Promise<RepositoryAnswer> {
      // The repository named to gh, as the brokered gh needs it (a person's
      // gh ignores it for an explicit path).
      const answer = await run(["api", repositoryPath(owner, name)], {
        GH_REPO: `${owner}/${name}`,
      });
      if (answer.kind === "ok") {
        const repository = parseRepository(answer.stdout);
        if (repository === null) return { kind: "unavailable" };
        // `permissions` describe a user. An App installation's token gets
        // them all false even with write, and GitHub answers a repository
        // at all only to an identity that may read it (404 otherwise): for
        // the App identity the answer is the read.
        // An identity the probe could not tell is GitHub not answering
        // now, never a refusal.
        if (repository.readable) return { kind: "observed", repository };
        const who = await appIdentity();
        if (who === "unknown") return { kind: "unavailable" };
        return who === "app"
          ? {
              kind: "observed",
              repository: Object.freeze({ ...repository, readable: true }),
            }
          : { kind: "observed", repository };
      }
      if (
        answer.kind === "error" &&
        (answer.status === "404" || brokeredRefusalDenies(answer.stderr))
      )
        return { kind: "missing" };
      return { kind: "unavailable" };
    },
    async branchRules(owner, name): Promise<BranchRules> {
      const answer = await run(
        ["api", `${repositoryPath(owner, name)}/rulesets`],
        { GH_REPO: `${owner}/${name}` },
      );
      if (answer.kind === "ok") return "available";
      // GitHub's refusal for a private repository on a plan without branch
      // rules: 403 "Upgrade to GitHub Pro or make this repository public to
      // enable this feature."
      if (
        answer.kind === "error" &&
        answer.status === "403" &&
        /upgrade to github pro|make this repository public/i.test(
          `${answer.stdout}\n${answer.stderr}`,
        )
      )
        return "unavailable";
      return "unknown";
    },
    async membership(organization): Promise<MembershipAnswer> {
      if (!githubLoginPattern.test(organization))
        return { kind: "unavailable" };
      const answer = await run([
        "api",
        `user/memberships/orgs/${organization}`,
      ]);
      if (answer.kind === "ok") return parseMembership(answer.stdout);
      // 404: not a member (or the membership is hidden from this token).
      if (answer.kind === "error" && answer.status === "404")
        return { kind: "none" };
      return { kind: "unavailable" };
    },
    async declaration(owner, name): Promise<DeclarationAnswer> {
      // The raw file of the default branch; bounded by the runner.
      const answer = await run([
        "api",
        "--header",
        "Accept: application/vnd.github.raw+json",
        `${repositoryPath(owner, name)}/contents/lazurio.organization.json`,
      ]);
      if (answer.kind === "ok") {
        try {
          return { kind: "file", value: JSON.parse(answer.stdout) };
        } catch {
          return { kind: "file", value: null };
        }
      }
      if (answer.kind === "error" && answer.status === "404")
        return { kind: "missing" };
      return { kind: "unavailable" };
    },
    async declarationSnapshot(repositories) {
      // The browser imports the viewer parser from this module. Keep hashing
      // local to the server operation so it pulls in no Node polyfills.
      const hash = new Bun.CryptoHasher("sha256");
      for (let start = 0; start < repositories.length; start += 50) {
        const names = repositories.slice(start, start + 50);
        if (!names.every((name) => repositoryPattern.test(name))) return null;
        const fields = names.map((full, i) => {
          const [owner, name] = full.split("/");
          return `r${i}:repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){id nameWithOwner isArchived defaultBranchRef{name target{oid}}}`;
        });
        const response = await run([
          "api",
          "graphql",
          "--raw-field",
          `query=query{${fields.join(" ")}}`,
        ]);
        if (response.kind !== "ok") return null;
        try {
          const answer = parseUniqueJson(response.stdout) as {
            errors?: unknown;
            data: Record<
              string,
              {
                id: string;
                nameWithOwner: string;
                isArchived: boolean;
                defaultBranchRef: { name: string; target: { oid: string } };
              }
            >;
          };
          if (answer.errors !== undefined) return null;
          for (const [i, name] of names.entries()) {
            const item = answer.data[`r${i}`];
            if (
              !item ||
              item.nameWithOwner !== name ||
              item.isArchived !== false ||
              typeof item.id !== "string" ||
              !item.id
            )
              return null;
            const ref = item.defaultBranchRef;
            if (
              typeof ref.name !== "string" ||
              !ref.name ||
              typeof ref.target.oid !== "string" ||
              !/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(ref.target.oid)
            )
              return null;
            hash.update(
              JSON.stringify([name, item.id, ref.name, ref.target.oid]),
            );
          }
        } catch {
          return null;
        }
      }
      return hash.digest("hex");
    },
    async organizationRepositories(organization) {
      if (!githubLoginPattern.test(organization)) return "unavailable";
      const answer = await run([
        "api",
        "--paginate",
        `orgs/${organization}/repos?per_page=100&type=all`,
        "--jq",
        ".[] | select(.archived | not) | .full_name",
      ]);
      // 404: no such Organization visible to this account, so none of its
      // repositories either.
      if (answer.kind === "error" && answer.status === "404")
        return Object.freeze([]);
      if (answer.kind !== "ok") return "unavailable";
      const names = answer.stdout.split("\n").filter((line) => line !== "");
      return names.every((name) => repositoryPattern.test(name))
        ? Object.freeze(names)
        : "unavailable";
    },
    async memberships() {
      const answer = await run([
        "api",
        "--paginate",
        "user/memberships/orgs?per_page=100",
        "--jq",
        ".[] | [.organization.login, .state, .role] | @tsv",
      ]);
      if (answer.kind !== "ok") return "unavailable";
      const entries = [];
      for (const line of answer.stdout.split("\n")) {
        if (line === "") continue;
        const [organization, state, role, ...rest] = line.split("\t");
        if (
          organization === undefined ||
          !githubLoginPattern.test(organization) ||
          (state !== "active" && state !== "pending") ||
          (role !== "admin" && role !== "member") ||
          rest.length !== 0
        )
          return "unavailable";
        entries.push(Object.freeze({ organization, state, role }));
      }
      return Object.freeze(entries);
    },
    async owners(organization) {
      if (!githubLoginPattern.test(organization)) return "unavailable";
      const answer = await run([
        "api",
        "--paginate",
        `orgs/${organization}/members?role=admin&per_page=100`,
        "--jq",
        ".[] | .login",
      ]);
      if (answer.kind !== "ok") return "unavailable";
      const logins = answer.stdout.split("\n").filter((line) => line !== "");
      // Only account names can carry an App suffix. Keep Organization
      // and repository validation unchanged.
      return logins.every((login) =>
        githubLoginPattern.test(login.replace(/\[bot\]$/, "")),
      )
        ? Object.freeze(logins)
        : "unavailable";
    },
    async templateDerived(template) {
      if (!repositoryPattern.test(template)) return "unavailable";
      const answer = await run([
        "api",
        "graphql",
        "--paginate",
        "--raw-field",
        "query=query($endCursor:String){viewer{repositories(ownerAffiliations:OWNER,first:100,after:$endCursor){nodes{nameWithOwner templateRepository{nameWithOwner}} pageInfo{hasNextPage endCursor}}}}",
        "--jq",
        ".data.viewer.repositories.nodes[] | select(.templateRepository != null) | [.nameWithOwner, .templateRepository.nameWithOwner] | @tsv",
      ]);
      if (answer.kind !== "ok") return "unavailable";
      const derived: string[] = [];
      for (const line of answer.stdout.split("\n")) {
        if (line === "") continue;
        const [name, source] = line.split("\t");
        if (
          name === undefined ||
          source === undefined ||
          !repositoryPattern.test(name)
        )
          return "unavailable";
        if (source.toLowerCase() === template.toLowerCase()) derived.push(name);
      }
      return Object.freeze(derived);
    },
    async generate(template, owner, name, description) {
      const answer = await run([
        "api",
        "--method",
        "POST",
        `${repositoryPath(...(template.split("/") as [string, string]))}/generate`,
        "--raw-field",
        `owner=${owner}`,
        "--raw-field",
        `name=${name}`,
        "--raw-field",
        `description=${description}`,
        "--field",
        "private=true",
        "--field",
        "include_all_branches=false",
      ]);
      if (answer.kind !== "ok") return { kind: "failed" };
      const repository = parseRepository(answer.stdout);
      return repository === null
        ? { kind: "failed" }
        : { kind: "created", private: repository.private };
    },
    async branchReady(owner, name) {
      // Generation fills the repository asynchronously; wait a bounded time.
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const answer = await run([
          "api",
          `${repositoryPath(owner, name)}/branches/main`,
        ]);
        if (answer.kind === "ok") return true;
        if (answer.kind === "unavailable") return false;
        await sleep(1_000);
      }
      return false;
    },
    async createRepository(name, description, organization) {
      if (
        !repositoryNamePattern.test(name) ||
        (organization !== undefined && !githubLoginPattern.test(organization))
      )
        return { kind: "failed" };
      const answer = await run([
        "api",
        "--method",
        "POST",
        organization === undefined
          ? "user/repos"
          : `orgs/${organization}/repos`,
        "--raw-field",
        `name=${name}`,
        "--raw-field",
        `description=${description}`,
        "--field",
        "private=true",
        "--field",
        "auto_init=false",
      ]);
      if (answer.kind !== "ok") return { kind: "failed" };
      const repository = parseRepository(answer.stdout);
      return repository === null
        ? { kind: "failed" }
        : { kind: "created", repository };
    },
    async team(organization, slug) {
      if (!githubLoginPattern.test(organization) || !teamSlugPattern.test(slug))
        return { kind: "unavailable" };
      const answer = await run(["api", `orgs/${organization}/teams/${slug}`]);
      if (answer.kind === "ok") {
        const team = parseTeam(answer.stdout);
        return team === null
          ? { kind: "unavailable" }
          : { kind: "observed", team };
      }
      if (answer.kind === "error" && answer.status === "404")
        return { kind: "missing" };
      return { kind: "unavailable" };
    },
    async grantTeam(organization, team, fullName, permission) {
      if (
        !githubLoginPattern.test(organization) ||
        !teamSlugPattern.test(team) ||
        !repositoryPattern.test(fullName)
      )
        return "failed";
      const path = `orgs/${organization}/teams/${team}/repos/${fullName}`;
      const put = await run([
        "api",
        "--method",
        "PUT",
        path,
        "--raw-field",
        `permission=${permission}`,
      ]);
      if (put.kind !== "ok") return "failed";
      // Read back: the repository as the Team reaches it, with the Team's
      // permissions on it.
      const read = await run([
        "api",
        "--header",
        "Accept: application/vnd.github.v3.repository+json",
        path,
      ]);
      if (read.kind !== "ok") return "failed";
      const repository = parseRepository(read.stdout);
      return repository !== null &&
        repository.fullName.toLowerCase() === fullName.toLowerCase() &&
        reaches(repository.permission, permission)
        ? "granted"
        : "failed";
    },
    async remote(fullName) {
      if (!repositoryPattern.test(fullName))
        throw new Error("Invalid repository coordinate");
      const protocol = await run([
        "config",
        "get",
        "git_protocol",
        "--host",
        "github.com",
      ]);
      if (protocol.kind === "ok" && protocol.stdout.trim() === "ssh")
        return { url: `git@github.com:${fullName}.git` };
      const url = `https://github.com/${fullName}.git`;
      // The App identity of a Team Environment: git's configured helper,
      // which the hosting points at the broker for exactly this repository
      // (`useHttpPath`); gh's would be refused, and resetting the list would
      // drop the broker's.
      // An unknown identity keeps gh's helper, as before; the read before
      // a clone has usually settled it already.
      if ((await appIdentity()) === "app") return { url };
      const executable = await gh();
      return {
        url,
        ...(executable === undefined
          ? {}
          : {
              credentialHelper: `!${JSON.stringify(executable)} auth git-credential`,
            }),
      };
    },
  });
}
