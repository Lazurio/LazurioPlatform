import type { PresetName } from "../folder/presets";
import { repositoryPage } from "../organizations/catalog";
import type { ToolsEnvironment } from "../tools/overview";
import { githubRepositoryOf } from "./module-maintainer";
import {
  askGitHub,
  callGitHub,
  githubLogin,
  ownerCheck,
} from "./organization-owner";

// Release from Apps, the first step (decision 0249 point 7; the prototype
// Matěj approved on 2026-12-06): where an Application's deployment
// declaration follows a release branch of its Module (Machines' on-merge
// trigger with `release.branch` other than `main`), the tile's menu offers
// "Povolit vydání" or "Požádat o vydání". Allowing a version moves that
// branch forward to an exact, green commit of `main`, under the person's own
// GitHub account; the application host's trigger deploys it later, so
// nothing here says the version runs.
//
// Where the declaration comes from is a named interim step (issue to remove
// it): the person's `gh` reads `main` of the Organization's Deployment Repo,
// the `infra` slot of its own `modules.manifest.json`, and only the
// applications of its owner overlays (`machines/<host>/owner-overlay.json`,
// `workspace_fleet.guests[].applications[]`). It is the declaration's one
// place of truth, read, never copied; whoever may not read that repository
// gets no item at all. The target is that the Organization's Dashboard gives
// every person with a role in the Application its release branch.
//
// Lazurio decides nothing here: the branch's rule on GitHub decides who may
// move it, and `maintain` only chooses which item the menu shows. Every
// failure is no item (fail closed); a refused move is explained.

/** At most this many commits of `main` the dialog offers, newest first. */
export const releaseCandidatesMax = 15;

const branchName = /^[A-Za-z0-9._-]{1,100}$/;
const sha = /^[0-9a-f]{40}$/;
const overlayPath = /^machines\/[A-Za-z0-9._-]{1,100}\/owner-overlay\.json$/;

export type ReleaseDeclaration = Readonly<{
  /** The branch the application host deploys from. */
  branch: string;
  /** The check runs that must pass on a commit before it deploys. */
  requiredChecks: readonly string[];
  /** Whether the Application writes data: its rollout backs them up. */
  writer: boolean;
}>;

export type RepositoryRef = Readonly<{ owner: string; name: string }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The Deployment Repo an Organization's `modules.manifest.json` names (the
 * root slot `infra`), only on the Organization's own GitHub login. */
export function deploymentRepositoryOf(
  modulesManifest: unknown,
  organization: string,
): RepositoryRef | null {
  if (!isRecord(modulesManifest)) return null;
  const slots = modulesManifest.module_slots;
  if (!Array.isArray(slots)) return null;
  const found = slots.filter(
    (slot) => isRecord(slot) && slot.path === "infra" && isRecord(slot.git),
  );
  if (found.length !== 1) return null;
  const git = (found[0] as { git: Record<string, unknown> }).git;
  const repository = githubRepositoryOf(repositoryPage(git.url) ?? undefined);
  return repository !== null &&
    repository.owner.toLowerCase() === organization.toLowerCase()
    ? repository
    : null;
}

/** The owner overlays of a Deployment Repo's tree answer
 * (`git/trees/main?recursive=1`), or null for anything else. */
export function overlayPathsOf(stdout: string): readonly string[] | null {
  try {
    const value = JSON.parse(stdout) as { tree?: unknown; truncated?: unknown };
    if (!Array.isArray(value?.tree) || value.truncated === true) return null;
    return value.tree
      .filter(
        (entry): entry is { path: string; type: string } =>
          isRecord(entry) &&
          entry.type === "blob" &&
          typeof entry.path === "string" &&
          overlayPath.test(entry.path),
      )
      .map((entry) => entry.path);
  } catch {
    return null;
  }
}

/** The release declarations of one Module in one owner overlay: the
 * on-merge applications of `workspace_fleet.guests[].applications[]` whose
 * `module` is the Module's repository. */
export function declarationsIn(
  overlay: unknown,
  module: RepositoryRef,
): readonly ReleaseDeclaration[] {
  const fleet = isRecord(overlay) ? overlay.workspace_fleet : undefined;
  const guests = isRecord(fleet) ? fleet.guests : undefined;
  if (!Array.isArray(guests)) return [];
  const name = `${module.owner}/${module.name}`.toLowerCase();
  const found: ReleaseDeclaration[] = [];
  for (const guest of guests) {
    const applications = isRecord(guest) ? guest.applications : undefined;
    if (!Array.isArray(applications)) continue;
    for (const application of applications) {
      if (
        !isRecord(application) ||
        typeof application.module !== "string" ||
        application.module.toLowerCase() !== name ||
        !isRecord(application.release) ||
        application.release.mode !== "on-merge" ||
        typeof application.release.branch !== "string"
      )
        continue;
      const checks = application.release.required_checks;
      found.push({
        branch: application.release.branch,
        requiredChecks: Array.isArray(checks)
          ? checks.filter((check): check is string => typeof check === "string")
          : [],
        writer: isRecord(application.data) && application.data.writer === true,
      });
    }
  }
  return found;
}

/** The one release branch the declarations agree on, other than `main`;
 * null where none follows one, or where they disagree (fail closed). */
export function releaseDeclarationOf(
  found: readonly ReleaseDeclaration[],
): ReleaseDeclaration | null {
  const first = found[0];
  if (first === undefined) return null;
  if (found.some((declaration) => declaration.branch !== first.branch))
    return null;
  if (first.branch === "main" || !branchName.test(first.branch)) return null;
  return {
    branch: first.branch,
    requiredChecks: [...new Set(found.flatMap((d) => d.requiredChecks))],
    writer: found.some((declaration) => declaration.writer),
  };
}

export type ReleaseChecks = "green" | "pending" | "failed";

/** The check runs of one commit by the application host trigger's own rule
 * (Machines docs/production-applications.md, On-merge applications, step
 * 4): green only when every required run completed with success and every
 * other completed with success, neutral or skipped; failed once any
 * completed otherwise (or a required one neutral or skipped); else pending.
 * An answer it cannot read in full is pending: never offered. */
export function checksOf(
  stdout: string | null,
  required: readonly string[],
): Readonly<{ state: ReleaseChecks; url: string | null }> {
  let runs: Record<string, unknown>[];
  try {
    const value = JSON.parse(stdout ?? "") as {
      total_count?: unknown;
      check_runs?: unknown;
    };
    if (!Array.isArray(value?.check_runs))
      return { state: "pending", url: null };
    runs = value.check_runs.filter(isRecord);
    if (
      typeof value.total_count !== "number" ||
      value.total_count > runs.length
    )
      return { state: "pending", url: null };
  } catch {
    return { state: "pending", url: null };
  }
  const named = (run: Record<string, unknown>) =>
    typeof run.name === "string" ? run.name : "";
  const url =
    runs
      .filter((run) => required.includes(named(run)))
      .concat(runs)
      .map((run) => run.html_url)
      .find((value): value is string => typeof value === "string") ?? null;
  const passing = new Set(["success", "neutral", "skipped"]);
  for (const run of runs) {
    if (run.status !== "completed") continue;
    const conclusion = String(run.conclusion);
    if (!passing.has(conclusion)) return { state: "failed", url };
    if (required.includes(named(run)) && conclusion !== "success")
      return { state: "failed", url };
  }
  if (runs.some((run) => run.status !== "completed"))
    return { state: "pending", url };
  if (!required.every((name) => runs.some((run) => named(run) === name)))
    return { state: "pending", url };
  return { state: "green", url };
}

export type ReleaseCommit = Readonly<{
  sha: string;
  title: string;
  date: string | null;
}>;

export type FirstParentLine =
  | Readonly<{ kind: "identical"; base: ReleaseCommit }>
  | Readonly<{ kind: "diverged"; base: ReleaseCommit | null }>
  | Readonly<{
      kind: "ahead";
      base: ReleaseCommit;
      /** The commits of `main` after the release branch along first
       * parents, newest first. */
      commits: readonly ReleaseCommit[];
    }>;

const commitOf = (value: unknown): ReleaseCommit | null => {
  if (!isRecord(value) || typeof value.sha !== "string" || !sha.test(value.sha))
    return null;
  const commit = isRecord(value.commit) ? value.commit : {};
  const message = typeof commit.message === "string" ? commit.message : "";
  const committer = isRecord(commit.committer) ? commit.committer : {};
  return {
    sha: value.sha,
    title: message.split("\n")[0]?.trim().slice(0, 200) ?? "",
    date: typeof committer.date === "string" ? committer.date : null,
  };
};

/** The line of `main` above the release branch, from a compare answer
 * (`compare/<branch>...main`): only first parents, so a merged pull
 * request is one version and its inner commits are none. A release branch
 * that is not an ancestor of `main` cannot move forward to it. */
export function firstParentLineOf(stdout: string): FirstParentLine | null {
  try {
    const value = JSON.parse(stdout) as Record<string, unknown>;
    const base = commitOf(value.base_commit);
    if (value.status === "identical" && base !== null)
      return { kind: "identical", base };
    if (value.status !== "ahead") return { kind: "diverged", base };
    if (base === null || !Array.isArray(value.commits)) return null;
    const byHash = new Map<string, { commit: ReleaseCommit; parent: string }>();
    const parents = new Set<string>();
    for (const entry of value.commits) {
      const commit = commitOf(entry);
      if (commit === null || !isRecord(entry) || !Array.isArray(entry.parents))
        return null;
      const shas = entry.parents
        .map((parent) => (isRecord(parent) ? parent.sha : null))
        .filter((parent): parent is string => typeof parent === "string");
      for (const parent of shas) parents.add(parent);
      byHash.set(commit.sha, { commit, parent: shas[0] ?? "" });
    }
    // An answer that lists only part of the line cannot be walked.
    if (
      typeof value.total_commits !== "number" ||
      value.total_commits !== byHash.size
    )
      return null;
    const heads = [...byHash.keys()].filter((hash) => !parents.has(hash));
    if (heads.length !== 1) return null;
    const commits: ReleaseCommit[] = [];
    let current = heads[0] as string;
    while (current !== base.sha) {
      const entry = byHash.get(current);
      if (entry === undefined) return null;
      commits.push(entry.commit);
      current = entry.parent;
    }
    return { kind: "ahead", base, commits };
  } catch {
    return null;
  }
}

/** Why GitHub refused to move the release branch, from `gh`'s error. */
export function moveRefusalOf(stderr: string): "moved" | "refused" | "failed" {
  if (/not a fast[- ]forward/i.test(stderr)) return "moved";
  if (/HTTP 40[34]|rule|protected/i.test(stderr)) return "refused";
  return "failed";
}

export type ReleaseOffer = Readonly<{
  /** `release` for whom GitHub lets `maintain` the Module's repository,
   * `request` for everyone else; GitHub's branch rule decides the move. */
  action: "release" | "request";
  branch: string;
  repository: string;
}>;

export type ReleaseCandidate = ReleaseCommit &
  Readonly<{ checks: ReleaseChecks; checksUrl: string | null }>;

export type ReleaseView =
  | Readonly<{
      kind: "release-candidates";
      branch: string;
      repository: string;
      writer: boolean;
      /** Where the release branch stands: the version last allowed. */
      base: ReleaseCommit;
      /** `diverged`: the release branch is no ancestor of `main`. */
      line: "ahead" | "identical" | "diverged";
      candidates: readonly ReleaseCandidate[];
    }>
  | Readonly<{ kind: "release-unavailable" }>;

export type ReleaseMove =
  | Readonly<{ kind: "release-allowed"; sha: string }>
  | Readonly<{
      kind: "release-refused";
      reason: "moved" | "refused" | "not-offered" | "failed";
    }>;

type ModuleInput = Readonly<{
  /** The Organization's GitHub login (its forge binding). */
  organization: string | undefined;
  /** The Organization's root checkout, where `modules.manifest.json` is. */
  readManifest: () => Promise<unknown>;
  /** The Module's repository page, as the catalog records it. */
  page: string | undefined;
  preset: PresetName;
  /** GitHub's `maintain` on the Module's repository (module-maintainer.ts). */
  maintain: () => Promise<boolean>;
}>;

export function createModuleRelease(
  environment: ToolsEnvironment,
  now: () => number = Date.now,
) {
  // Declarations by Deployment Repo, kept as long as an Owner answer.
  const overlays = new Map<
    string,
    Readonly<{ value: readonly unknown[] | null; until: number }>
  >();
  const asking = new Map<string, Promise<readonly unknown[] | null>>();

  const readJson = async (path: string): Promise<unknown> => {
    const stdout = await askGitHub(environment, path);
    if (stdout === null) return undefined;
    try {
      return JSON.parse(stdout);
    } catch {
      return undefined;
    }
  };

  async function readOverlays(
    infra: RepositoryRef,
  ): Promise<readonly unknown[] | null> {
    const base = `repos/${infra.owner}/${infra.name}`;
    const head = await readJson(`${base}/git/ref/heads/main`);
    const tip =
      isRecord(head) && isRecord(head.object) ? head.object.sha : undefined;
    if (typeof tip !== "string" || !sha.test(tip)) return null;
    const tree = await askGitHub(
      environment,
      `${base}/git/trees/${tip}?recursive=1`,
    );
    const paths = tree === null ? null : overlayPathsOf(tree);
    if (paths === null) return null;
    const found: unknown[] = [];
    for (const path of paths) {
      const file = await readJson(`${base}/contents/${path}?ref=${tip}`);
      if (
        !isRecord(file) ||
        file.encoding !== "base64" ||
        typeof file.content !== "string"
      )
        return null;
      try {
        found.push(
          JSON.parse(Buffer.from(file.content, "base64").toString("utf8")),
        );
      } catch {
        return null;
      }
    }
    return found;
  }

  async function overlaysOf(
    infra: RepositoryRef,
  ): Promise<readonly unknown[] | null> {
    const key = `${infra.owner}/${infra.name}`.toLowerCase();
    const known = overlays.get(key);
    if (known !== undefined && known.until > now()) return known.value;
    const pending = asking.get(key);
    if (pending !== undefined) return pending;
    const question = readOverlays(infra)
      .catch(() => null)
      .then((value) => {
        overlays.set(key, { value, until: now() + ownerCheck.cacheMs });
        return value;
      })
      .finally(() => asking.delete(key));
    asking.set(key, question);
    return question;
  }

  /** The Module's repository and its release declaration, or null. */
  async function declarationOf(input: ModuleInput): Promise<Readonly<{
    repository: RepositoryRef;
    declaration: ReleaseDeclaration;
  }> | null> {
    const repository = githubRepositoryOf(input.page);
    if (
      input.organization === undefined ||
      !githubLogin.test(input.organization) ||
      repository === null ||
      repository.owner.toLowerCase() !== input.organization.toLowerCase()
    )
      return null;
    const infra = deploymentRepositoryOf(
      await input.readManifest().catch(() => undefined),
      input.organization,
    );
    if (infra === null) return null;
    const found = await overlaysOf(infra);
    if (found === null) return null;
    const declaration = releaseDeclarationOf(
      found.flatMap((overlay) => declarationsIn(overlay, repository)),
    );
    return declaration === null ? null : { repository, declaration };
  }

  async function lineOf(
    repository: RepositoryRef,
    branch: string,
  ): Promise<FirstParentLine | null> {
    const stdout = await askGitHub(
      environment,
      `repos/${repository.owner}/${repository.name}/compare/${branch}...main`,
    );
    return stdout === null ? null : firstParentLineOf(stdout);
  }

  const checksAt = async (
    repository: RepositoryRef,
    commit: string,
    required: readonly string[],
  ) =>
    checksOf(
      await askGitHub(
        environment,
        `repos/${repository.owner}/${repository.name}/commits/${commit}/check-runs?filter=latest&per_page=100`,
      ),
      required,
    );

  return {
    /** What the tile's menu offers, or null for no item. */
    async offer(input: ModuleInput): Promise<ReleaseOffer | null> {
      const found = await declarationOf(input);
      if (found === null) return null;
      const release =
        input.preset !== "hosted-organization-team" && (await input.maintain());
      return {
        action: release ? "release" : "request",
        branch: found.declaration.branch,
        repository: `${found.repository.owner}/${found.repository.name}`,
      };
    },

    /** The versions of `main` the dialog offers, newest first. */
    async candidates(input: ModuleInput): Promise<ReleaseView> {
      const found = await declarationOf(input);
      if (found === null) return { kind: "release-unavailable" };
      const { repository, declaration } = found;
      const line = await lineOf(repository, declaration.branch);
      if (line === null || line.base === null)
        return { kind: "release-unavailable" };
      const commits =
        line.kind === "ahead"
          ? line.commits.slice(0, releaseCandidatesMax)
          : [];
      const candidates = await Promise.all(
        commits.map(async (commit) => {
          const checks = await checksAt(
            repository,
            commit.sha,
            declaration.requiredChecks,
          );
          return { ...commit, checks: checks.state, checksUrl: checks.url };
        }),
      );
      return {
        kind: "release-candidates",
        branch: declaration.branch,
        repository: `${repository.owner}/${repository.name}`,
        writer: declaration.writer,
        base: line.base,
        line: line.kind,
        candidates,
      };
    },

    /** Moves the release branch from `from` forward to `to`, under this
     * Environment's GitHub identity, only to a green commit of `main`'s
     * first-parent line above `from`, and only while the branch still stands
     * at `from`. GitHub refuses anything but a fast forward (`force=false`)
     * and enforces the branch's rule. */
    async move(
      input: ModuleInput,
      from: string,
      to: string,
    ): Promise<ReleaseMove> {
      if (!sha.test(from) || !sha.test(to))
        return { kind: "release-refused", reason: "not-offered" };
      const found = await declarationOf(input);
      if (
        found === null ||
        input.preset === "hosted-organization-team" ||
        !(await input.maintain())
      )
        return { kind: "release-refused", reason: "not-offered" };
      const { repository, declaration } = found;
      const base = `repos/${repository.owner}/${repository.name}`;
      const line = await lineOf(repository, declaration.branch);
      if (line === null || line.base === null)
        return { kind: "release-refused", reason: "failed" };
      if (line.base.sha !== from)
        return { kind: "release-refused", reason: "moved" };
      if (
        line.kind !== "ahead" ||
        !line.commits.some((commit) => commit.sha === to) ||
        (await checksAt(repository, to, declaration.requiredChecks)).state !==
          "green"
      )
        return { kind: "release-refused", reason: "not-offered" };
      const result = await callGitHub(environment, [
        "--method",
        "PATCH",
        `${base}/git/refs/heads/${declaration.branch}`,
        "-f",
        `sha=${to}`,
        "-F",
        "force=false",
      ]);
      if (result === null) return { kind: "release-refused", reason: "failed" };
      if (result.exitCode !== 0)
        return {
          kind: "release-refused",
          reason: moveRefusalOf(result.stderr),
        };
      return { kind: "release-allowed", sha: to };
    },
  };
}
