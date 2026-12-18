import { execFile } from "node:child_process";
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import type { DataMount } from "../content/provide";
import { githubRemoteCoordinate } from "../providers/git-checkout";
import { RequiredSlotRefused } from "./sibling-origins";

// STAGING over the Environment's own branch of a module's data (`app/v3`,
// repository-db), switched on by one explicit step for one module in one
// Environment: `lazurio module staging-data prepare`. Nothing decides it from
// a signal, nothing is declared for it in the Organization manifest and no
// server is asked. A module nobody prepared runs exactly as before.
//
// `prepare` makes a local bare copy of the module's declared data repository
// on its declared branch (the production data as this Environment last
// fetched them), creates the branch `env/<Environment>` in it whose one
// commit points `repository-db.yaml` at that copy and that branch, marks it
// with the tag `start/env-<Environment>` (the start state), writes a small
// record, and only then switches the module's `db/` checkout to that copy
// and branch. It refuses a checkout with uncommitted changes or commits not
// on its production branch, and it never deletes or moves anything: the
// checkout's production branch stays as it was, and the production remote
// is kept in the record only, so that nothing in `db/` points at production.
//
// Every start of an app of a prepared module verifies that its `db/` is
// still that separated target (`verifyStagingData`): the checkout's real
// path, its `origin`, its branch and the `data_repo` its `repository-db.yaml`
// names at HEAD. A start that fails the check is refused
// (`staging-data-unverified`) and nothing is changed: no fallback to the
// production target, no moving of work in progress. Only a verified start
// gives the app `LAZURIO_RUNTIME_DATA_REPOSITORY`.
//
// `reset` returns the branch to its start state, only while no app of the
// module runs, and refuses drafts or unpublished commits without an explicit
// `--discard-drafts`. Switching back to the production target is not built
// (it belongs to the controlled hand-over of the writer).

/** Where the copies and records live: `${XDG_STATE_HOME:-~/.local/state}/
 * lazurio/staging-data`, one `<organization>/<module>.git` and its
 * `<module>.json` per prepared module. The account's state, never the
 * Folder's `.lazurio` (whose layout refuses unknown entries) and never the
 * Organization checkout (whose content synchronization owns it). Null when
 * the account's home is not known. */
export function stagingDataDirectory(
  home: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const state = env.XDG_STATE_HOME?.startsWith("/")
    ? env.XDG_STATE_HOME
    : home === undefined || !home.startsWith("/")
      ? null
      : join(home, ".local", "state");
  return state === null ? null : join(state, "lazurio", "staging-data");
}

/** What the app is told about its data repository when STAGING runs over
 * the Environment's branch: `LAZURIO_RUNTIME_DATA_REPOSITORY` as JSON, which
 * `dataRepository` of `@lazurio/module-kit` 0.11.0 reads. */
export type StagingDataRepository = Readonly<{
  remote: string;
  branch: string;
}>;

export const dataRepositoryVariable = "LAZURIO_RUNTIME_DATA_REPOSITORY";

/** The record of one prepared module, written by `prepare`. */
export type StagingDataRecord = Readonly<{
  v: 1;
  /** The Folder whose module this is (its real path). */
  folder: string;
  organization: string;
  module: string;
  /** The data mount, relative to the Organization root (`workspace/x/db`). */
  slot: string;
  /** The real path of the module's `db/` checkout. */
  checkout: string;
  /** The absolute path of the local bare copy. */
  copy: string;
  /** `env/<Environment>`. */
  branch: string;
  /** `start/env-<Environment>`: the start state of the branch. */
  startTag: string;
  startCommit: string;
  /** What the copy was made from. */
  production: Readonly<{
    /** `<owner>/<name>` on GitHub. */
    repository: string;
    branch: string;
    /** The checkout's `origin` URL before the switch, kept here only. */
    remote: string;
    commit: string;
    /** The production commit's committer date: the date of the start data. */
    committedAt: string;
  }>;
  preparedAt: string;
}>;

export type StagingDataCheck =
  | "record-unreadable"
  | "checkout-path"
  | "origin"
  | "branch"
  | "configuration";

export type StagingDataVerification =
  | Readonly<{ verified: true }>
  | Readonly<{ verified: false; check: StagingDataCheck }>;

/** A refusal of `prepare`, `status` or `reset`, by its reason. */
export type StagingDataRefusal = Readonly<{
  kind: "blocked";
  reason:
    | "staging-data-unavailable"
    | "staging-data-no-mount"
    | "staging-data-ambiguous"
    | "staging-data-personalspace"
    | "staging-data-environment-unnamed"
    | "staging-data-already-prepared"
    | "staging-data-no-checkout"
    | "staging-data-origin-mismatch"
    | "staging-data-source-missing"
    | "staging-data-unsaved-work"
    | "staging-data-branch-exists"
    | "staging-data-configuration-unrecognized"
    | "staging-data-copy-failed"
    | "staging-data-switch-failed"
    | "staging-data-not-prepared"
    | "staging-data-unverified"
    | "staging-data-running"
    | "staging-data-running-unknown"
    | "staging-data-start-missing"
    | "staging-data-reset-failed";
  slot?: string;
  /** `staging-data-unsaved-work`: files with uncommitted changes and
   * commits not on the branch they are compared with (null: unknown). */
  uncommitted?: number | null;
  unpublished?: number | null;
  /** `staging-data-unverified`: which of the four checks failed. */
  check?: StagingDataCheck;
  /** `staging-data-running`, `staging-data-running-unknown`: the apps. */
  apps?: readonly string[];
}>;

export type StagingDataStatus = Readonly<{
  kind: "staging-data";
  outcome: "prepared" | "status" | "reset";
  enabled: boolean;
  slot: string;
  /** Absent when not enabled. */
  branch?: string;
  copy?: string;
  startCommit?: string;
  production?: StagingDataRecord["production"];
  preparedAt?: string;
  uncommitted?: number | null;
  unpublished?: number | null;
  verification?: StagingDataVerification;
}>;

const timeoutMs = 60_000;

/** One git run in a closed environment: no system or global configuration,
 * no prompt and no hooks of the repository. */
export type StagingGit = (
  directory: string,
  args: readonly string[],
  extra?: Readonly<Record<string, string>>,
) => Promise<Readonly<{ ok: boolean; stdout: string }>>;

export function stagingGit(
  resolveGit: () => Promise<string | undefined>,
): StagingGit {
  return async (directory, args, extra = {}) => {
    const executable = await resolveGit();
    if (executable === undefined || !isAbsolute(executable))
      return { ok: false, stdout: "" };
    return new Promise((resolve) => {
      execFile(
        executable,
        ["-C", directory, "-c", "core.hooksPath=/dev/null", ...args],
        {
          env: {
            PATH: "/usr/bin:/bin",
            LC_ALL: "C",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_TERMINAL_PROMPT: "0",
            ...extra,
          },
          timeout: timeoutMs,
          killSignal: "SIGKILL",
          maxBuffer: 4 * 1024 * 1024,
          encoding: "utf8",
        },
        (error, stdout) => resolve({ ok: !error, stdout: stdout ?? "" }),
      );
    });
  };
}

/** Where a host keeps prepared modules and the git it reads them with. */
export type StagingDataHost = Readonly<{ directory: string; git: StagingGit }>;

const namePattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const environmentPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The module a data mount belongs to, as its copy and record are named:
 * the last segment of its slot (`workspace/orders` → `orders`,
 * `mission-control` → `mission-control`). */
export const stagingModuleOf = (mount: DataMount) =>
  mount.parent.split("/").at(-1) ?? "";

/** The branch of an Environment: `env/<name>`, from the name the Platform
 * knows from the Environment's binding; `env/local` without one (a
 * workstation). Null for a name that is no safe branch segment. */
export function environmentBranch(name: string | null): string | null {
  const segment = name === null ? "local" : name.toLowerCase();
  return environmentPattern.test(segment) ? `env/${segment}` : null;
}

const startTagOf = (branch: string) => `start/${branch.replace(/\//g, "-")}`;

function placeOf(directory: string, organization: string, module: string) {
  if (!namePattern.test(organization) || !namePattern.test(module)) return null;
  return {
    copy: join(directory, organization, `${module}.git`),
    record: join(directory, organization, `${module}.json`),
  };
}

const present = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

const canonical = (path: string) => realpath(path).catch(() => path);

function parseRecord(text: string): StagingDataRecord | null {
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    const production = value.production as Record<string, unknown> | undefined;
    const strings = [
      "folder",
      "organization",
      "module",
      "slot",
      "checkout",
      "copy",
      "branch",
      "startTag",
      "startCommit",
      "preparedAt",
    ];
    if (
      value.v !== 1 ||
      !strings.every((key) => typeof value[key] === "string") ||
      production === undefined ||
      production === null ||
      typeof production !== "object" ||
      !["repository", "branch", "remote", "commit", "committedAt"].every(
        (key) => typeof production[key] === "string",
      ) ||
      !isAbsolute(value.copy as string) ||
      !isAbsolute(value.checkout as string)
    )
      return null;
    return value as unknown as StagingDataRecord;
  } catch {
    return null;
  }
}

/** The record of a module prepared in this Folder: none when nothing was
 * prepared (or it was prepared for another Folder), `unreadable` when a
 * record is there and cannot be read, which refuses its start. */
export async function readStagingRecord(input: {
  directory: string;
  folder: string;
  organization: string;
  module: string;
}): Promise<StagingDataRecord | "unreadable" | null> {
  const place = placeOf(input.directory, input.organization, input.module);
  if (place === null) return null;
  let text: string;
  try {
    text = await readFile(place.record, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? null
      : "unreadable";
  }
  const record = parseRecord(text);
  if (record === null) return "unreadable";
  return record.folder === (await canonical(input.folder)) ? record : null;
}

/** The value `data_repo` of a `repository-db.yaml`, or null. */
function dataRepoOf(text: string): StagingDataRepository | null {
  try {
    const document = Bun.YAML.parse(text) as {
      data_repo?: { remote?: unknown; branch?: unknown };
    } | null;
    const remote = document?.data_repo?.remote;
    const branch = document?.data_repo?.branch;
    return typeof remote === "string" && typeof branch === "string"
      ? { remote, branch }
      : null;
  } catch {
    return null;
  }
}

/** `repository-db.yaml` with `data_repo.remote` and `data_repo.branch`
 * replaced, everything else as it was; null when the file does not have
 * both as plain lines of a top-level `data_repo:` block. */
export function pointConfiguration(
  text: string,
  target: StagingDataRepository,
): string | null {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^data_repo:\s*(#.*)?$/.test(line));
  if (start < 0) return null;
  const replaced = new Set<string>();
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index] as string;
    if (line.trim() === "" || /^\s*#/.test(line)) continue;
    if (!/^\s/.test(line)) break;
    const match = /^(\s+)(remote|branch):(\s.*)?$/.exec(line);
    if (match === null) continue;
    const key = match[2] as "remote" | "branch";
    lines[index] = `${match[1]}${key}: ${JSON.stringify(target[key])}`;
    replaced.add(key);
  }
  if (replaced.size !== 2) return null;
  const result = lines.join("\n");
  const read = dataRepoOf(result);
  return read?.remote === target.remote && read.branch === target.branch
    ? result
    : null;
}

/** The four checks of a prepared module's `db/` (at every start, at
 * `status` and before `reset`): its real path, its `origin`, its branch and
 * the `data_repo` its `repository-db.yaml` names at HEAD. Reads only. */
export async function verifyStagingData(
  record: StagingDataRecord,
  checkout: string,
  git: StagingGit,
): Promise<StagingDataVerification> {
  const failed = (check: StagingDataCheck) =>
    Object.freeze({ verified: false as const, check });
  let real: string;
  try {
    real = await realpath(checkout);
  } catch {
    return failed("checkout-path");
  }
  if (real !== record.checkout) return failed("checkout-path");
  const top = await git(real, ["rev-parse", "--show-toplevel"]);
  if (!top.ok || top.stdout.trim() !== real) return failed("checkout-path");
  const origin = await git(real, ["remote", "get-url", "origin"]);
  if (!origin.ok || origin.stdout.trim() !== record.copy)
    return failed("origin");
  const branch = await git(real, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "HEAD",
  ]);
  if (!branch.ok || branch.stdout.trim() !== record.branch)
    return failed("branch");
  const configuration = await git(real, ["show", "HEAD:repository-db.yaml"]);
  const named = configuration.ok ? dataRepoOf(configuration.stdout) : null;
  if (named?.remote !== record.copy || named.branch !== record.branch)
    return failed("configuration");
  return Object.freeze({ verified: true as const });
}

async function countUncommitted(git: StagingGit, checkout: string) {
  const status = await git(checkout, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  return status.ok
    ? status.stdout.split("\n").filter((line) => line !== "").length
    : null;
}

async function countAhead(
  git: StagingGit,
  checkout: string,
  base: string,
): Promise<number | null> {
  const count = await git(checkout, ["rev-list", "--count", `${base}..HEAD`]);
  const value = Number(count.stdout.trim());
  return count.ok && Number.isInteger(value) ? value : null;
}

/** Commits of `db/` not published to the branch in the copy. */
async function unpublishedOf(
  git: StagingGit,
  record: StagingDataRecord,
): Promise<number | null> {
  const tip = await git(record.copy, [
    "rev-parse",
    "--verify",
    `refs/heads/${record.branch}^{commit}`,
  ]);
  return tip.ok ? countAhead(git, record.checkout, tip.stdout.trim()) : null;
}

async function writeRecord(path: string, record: StagingDataRecord) {
  const staged = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(staged, `${JSON.stringify(record, null, 2)}\n`, {
      mode: 0o600,
      flag: "wx",
    });
    await rename(staged, path);
  } catch (error) {
    await rm(staged, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** One module's data mount in one Folder. Its copy and record are keyed by
 * the Organization's directory in the Folder and the module. */
export type StagingDataTarget = Readonly<{
  folder: string;
  organizationDirectory: string;
  mount: DataMount;
  host: StagingDataHost;
}>;

const refuse = (
  reason: StagingDataRefusal["reason"],
  extra: Omit<StagingDataRefusal, "kind" | "reason"> = {},
): StagingDataRefusal =>
  Object.freeze({ kind: "blocked" as const, reason, ...extra });

/** `prepare`: the copy, its `env/<Environment>` branch and start tag, the
 * record, then the switch of `db/`. */
export async function prepareStagingData(
  input: StagingDataTarget & {
    /** `env/<Environment>` (`environmentBranch`). */
    branch: string;
    now?: () => Date;
  },
): Promise<StagingDataStatus | StagingDataRefusal> {
  const { mount } = input;
  const { git, directory } = input.host;
  const organization = basename(input.organizationDirectory);
  const slot = mount.path;
  const module = stagingModuleOf(mount);
  const place = placeOf(directory, organization, module);
  if (place === null || mount.repository === null)
    return refuse("staging-data-unavailable", { slot });
  if ((await present(place.record)) || (await present(place.copy)))
    return refuse("staging-data-already-prepared", { slot });
  // The module's own checkout of its declared production repository.
  let checkout: string;
  try {
    checkout = await realpath(join(input.organizationDirectory, slot));
  } catch {
    return refuse("staging-data-no-checkout", { slot });
  }
  const top = await git(checkout, ["rev-parse", "--show-toplevel"]);
  if (!top.ok || top.stdout.trim() !== checkout)
    return refuse("staging-data-no-checkout", { slot });
  const origin = await git(checkout, ["remote", "get-url", "origin"]);
  const remote = origin.stdout.trim();
  const coordinate = origin.ok ? githubRemoteCoordinate(remote) : null;
  if (
    coordinate === null ||
    coordinate.toLowerCase() !== mount.repository.toLowerCase()
  )
    return refuse("staging-data-origin-mismatch", { slot });
  const tracking = `refs/remotes/origin/${mount.branch}`;
  const source = await git(checkout, [
    "rev-parse",
    "--verify",
    `${tracking}^{commit}`,
  ]);
  if (!source.ok) return refuse("staging-data-source-missing", { slot });
  const production = source.stdout.trim();
  // Nothing of anyone's work is carried over or left behind unseen.
  const uncommitted = await countUncommitted(git, checkout);
  const unpublished = await countAhead(git, checkout, production);
  if (uncommitted !== 0 || unpublished !== 0)
    return refuse("staging-data-unsaved-work", {
      slot,
      uncommitted,
      unpublished,
    });
  const branch = input.branch;
  const exists = await git(checkout, [
    "show-ref",
    "--verify",
    "--quiet",
    `refs/heads/${branch}`,
  ]);
  if (exists.ok) return refuse("staging-data-branch-exists", { slot });
  const committedAt = await git(checkout, [
    "show",
    "-s",
    "--format=%cI",
    production,
  ]);
  const original = await git(checkout, [
    "show",
    `${production}:repository-db.yaml`,
  ]);
  const target = { remote: place.copy, branch };
  const pointed = original.ok
    ? pointConfiguration(original.stdout, target)
    : null;
  if (pointed === null)
    return refuse("staging-data-configuration-unrecognized", { slot });

  // The copy: production's branch from the checkout, then the Environment's
  // branch with its one commit and the start tag. A copy that fails is
  // removed again: it is this step's own new directory.
  await mkdir(join(directory, organization), {
    recursive: true,
    mode: 0o700,
  });
  const index = `${place.copy}.index`;
  const startCommit = await (async () => {
    if (!(await git(directory, ["init", "--quiet", "--bare", place.copy])).ok)
      return null;
    const fetched = await git(place.copy, [
      "fetch",
      "--quiet",
      "--no-tags",
      checkout,
      `+${tracking}:refs/heads/${mount.branch}`,
    ]);
    const head = await git(place.copy, [
      "rev-parse",
      "--verify",
      `refs/heads/${mount.branch}^{commit}`,
    ]);
    if (!fetched.ok || !head.ok || head.stdout.trim() !== production)
      return null;
    await git(place.copy, [
      "symbolic-ref",
      "HEAD",
      `refs/heads/${mount.branch}`,
    ]);
    const entry = await git(place.copy, [
      "ls-tree",
      production,
      "repository-db.yaml",
    ]);
    const mode = /^(100644|100755) blob /.exec(entry.stdout)?.[1];
    if (!entry.ok || mode === undefined) return null;
    const blob = await hashObject(git, place.copy, pointed);
    if (blob === null) return null;
    const env = { GIT_INDEX_FILE: index };
    const tree =
      (await git(place.copy, ["read-tree", production], env)).ok &&
      (
        await git(
          place.copy,
          ["update-index", "--cacheinfo", `${mode},${blob},repository-db.yaml`],
          env,
        )
      ).ok
        ? await git(place.copy, ["write-tree"], env)
        : null;
    if (tree === null || !tree.ok) return null;
    const identity = {
      GIT_AUTHOR_NAME: "Lazurio",
      GIT_AUTHOR_EMAIL: "staging-data@lazurio.invalid",
      GIT_COMMITTER_NAME: "Lazurio",
      GIT_COMMITTER_EMAIL: "staging-data@lazurio.invalid",
    };
    const commit = await git(
      place.copy,
      [
        "commit-tree",
        tree.stdout.trim(),
        "-p",
        production,
        "-m",
        `STAGING data branch ${branch} from production ${mount.branch} at ${production.slice(0, 12)}`,
      ],
      identity,
    );
    if (!commit.ok) return null;
    const id = commit.stdout.trim();
    const ok =
      (await git(place.copy, ["update-ref", `refs/heads/${branch}`, id, ""]))
        .ok &&
      (
        await git(place.copy, [
          "update-ref",
          `refs/tags/${startTagOf(branch)}`,
          id,
          "",
        ])
      ).ok;
    return ok ? id : null;
  })().finally(() => rm(index, { force: true }).catch(() => undefined));
  if (startCommit === null) {
    await rm(place.copy, { recursive: true, force: true }).catch(
      () => undefined,
    );
    return refuse("staging-data-copy-failed", { slot });
  }
  const record: StagingDataRecord = Object.freeze({
    v: 1 as const,
    folder: await canonical(input.folder),
    organization,
    module,
    slot,
    checkout,
    copy: place.copy,
    branch,
    startTag: startTagOf(branch),
    startCommit,
    production: Object.freeze({
      repository: coordinate,
      branch: mount.branch,
      remote,
      commit: production,
      committedAt: committedAt.stdout.trim(),
    }),
    preparedAt: (input.now?.() ?? new Date()).toISOString(),
  });
  try {
    await writeRecord(place.record, record);
  } catch {
    await rm(place.copy, { recursive: true, force: true }).catch(
      () => undefined,
    );
    return refuse("staging-data-copy-failed", { slot });
  }
  // The switch, last: `origin` is the copy, the checkout on the branch.
  const switched =
    (await git(checkout, ["remote", "set-url", "origin", place.copy])).ok &&
    (
      await git(checkout, [
        "fetch",
        "--quiet",
        "--no-tags",
        "origin",
        `+refs/heads/${branch}:refs/remotes/origin/${branch}`,
      ])
    ).ok &&
    (
      await git(checkout, [
        "checkout",
        "--quiet",
        "-b",
        branch,
        "--track",
        `origin/${branch}`,
      ])
    ).ok;
  if (!switched) return refuse("staging-data-switch-failed", { slot });
  return statusOf("prepared", record, git);
}

async function hashObject(
  git: StagingGit,
  repository: string,
  content: string,
): Promise<string | null> {
  const file = `${repository}.blob`;
  try {
    await writeFile(file, content, { mode: 0o600 });
    const result = await git(repository, ["hash-object", "-w", file]);
    const id = result.stdout.trim();
    return result.ok && /^[0-9a-f]{40,64}$/.test(id) ? id : null;
  } finally {
    await rm(file, { force: true }).catch(() => undefined);
  }
}

async function statusOf(
  outcome: StagingDataStatus["outcome"],
  record: StagingDataRecord,
  git: StagingGit,
): Promise<StagingDataStatus> {
  return Object.freeze({
    kind: "staging-data" as const,
    outcome,
    enabled: true,
    slot: record.slot,
    branch: record.branch,
    copy: record.copy,
    startCommit: record.startCommit,
    production: record.production,
    preparedAt: record.preparedAt,
    uncommitted: await countUncommitted(git, record.checkout),
    unpublished: await unpublishedOf(git, record),
    verification: await verifyStagingData(record, record.checkout, git),
  });
}

async function recordOf(input: StagingDataTarget) {
  return readStagingRecord({
    directory: input.host.directory,
    folder: input.folder,
    organization: basename(input.organizationDirectory),
    module: stagingModuleOf(input.mount),
  });
}

/** `status`: enabled or not; when enabled the branch, the start state, the
 * date of the start data, work not yet published and the four checks. */
export async function stagingDataStatus(
  input: StagingDataTarget,
): Promise<StagingDataStatus | StagingDataRefusal> {
  const record = await recordOf(input);
  if (record === "unreadable")
    return refuse("staging-data-unverified", {
      slot: input.mount.path,
      check: "record-unreadable",
    });
  if (record === null)
    return Object.freeze({
      kind: "staging-data" as const,
      outcome: "status" as const,
      enabled: false,
      slot: input.mount.path,
    });
  return statusOf("status", record, input.host.git);
}

/** Which apps of the module run now: none, some, or not known. */
export type StagingRunning =
  | Readonly<{ kind: "stopped" }>
  | Readonly<{ kind: "running"; apps: readonly string[] }>
  | Readonly<{ kind: "unknown"; apps: readonly string[] }>;

/** `reset`: the branch back to its start tag, in the copy and in `db/`. */
export async function resetStagingData(
  input: StagingDataTarget & {
    discardDrafts: boolean;
    running: () => Promise<StagingRunning>;
  },
): Promise<StagingDataStatus | StagingDataRefusal> {
  const { git } = input.host;
  const slot = input.mount.path;
  const record = await recordOf(input);
  if (record === null) return refuse("staging-data-not-prepared", { slot });
  if (record === "unreadable")
    return refuse("staging-data-unverified", {
      slot,
      check: "record-unreadable",
    });
  const verification = await verifyStagingData(record, record.checkout, git);
  if (!verification.verified)
    return refuse("staging-data-unverified", {
      slot,
      check: verification.check,
    });
  const running = await input.running();
  if (running.kind === "running")
    return refuse("staging-data-running", { slot, apps: running.apps });
  if (running.kind === "unknown")
    return refuse("staging-data-running-unknown", {
      slot,
      apps: running.apps,
    });
  const uncommitted = await countUncommitted(git, record.checkout);
  const unpublished = await unpublishedOf(git, record);
  if ((uncommitted !== 0 || unpublished !== 0) && !input.discardDrafts)
    return refuse("staging-data-unsaved-work", {
      slot,
      uncommitted,
      unpublished,
    });
  const start = await git(record.copy, [
    "rev-parse",
    "--verify",
    `refs/tags/${record.startTag}^{commit}`,
  ]);
  if (!start.ok || start.stdout.trim() !== record.startCommit)
    return refuse("staging-data-start-missing", { slot });
  const done =
    (
      await git(record.copy, [
        "update-ref",
        `refs/heads/${record.branch}`,
        record.startCommit,
      ])
    ).ok &&
    (
      await git(record.checkout, [
        "fetch",
        "--quiet",
        "--no-tags",
        "origin",
        `+refs/heads/${record.branch}:refs/remotes/origin/${record.branch}`,
      ])
    ).ok &&
    (
      await git(record.checkout, [
        "reset",
        "--quiet",
        "--hard",
        `refs/remotes/origin/${record.branch}`,
      ])
    ).ok &&
    (await git(record.checkout, ["clean", "--quiet", "-fd"])).ok;
  if (!done) return refuse("staging-data-reset-failed", { slot });
  return statusOf("reset", record, git);
}

/** The data mount a prepared module's start verifies, and the repository
 * its app is told about; null when the module was not prepared. Throws
 * `RequiredSlotRefused` (`staging-data-unverified`, with the failed check)
 * when it was and the check fails: the start is refused, nothing changed. */
export async function verifiedStagingRepository(input: {
  host: StagingDataHost;
  folder: string;
  mount: DataMount;
  organizationDirectory: string;
}): Promise<StagingDataRepository | null> {
  const record = await readStagingRecord({
    directory: input.host.directory,
    folder: input.folder,
    organization: basename(input.organizationDirectory),
    module: stagingModuleOf(input.mount),
  });
  if (record === null) return null;
  if (record === "unreadable")
    throw new RequiredSlotRefused(
      "staging-data-unverified",
      input.mount.path,
      "record-unreadable",
    );
  if (record.slot !== input.mount.path)
    throw new RequiredSlotRefused(
      "staging-data-unverified",
      input.mount.path,
      "checkout-path",
    );
  const verification = await verifyStagingData(
    record,
    join(input.organizationDirectory, input.mount.path),
    input.host.git,
  );
  if (!verification.verified)
    throw new RequiredSlotRefused(
      "staging-data-unverified",
      input.mount.path,
      verification.check,
    );
  return Object.freeze({ remote: record.copy, branch: record.branch });
}
