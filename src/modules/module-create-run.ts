import { mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { githubCommitIdentity } from "../content/commit-identity";
import type { ContentGit } from "../content/git";
import type { ContentGitHub, GitHubRepository } from "../content/github";
import { tryContentLock } from "../content/lock";
import {
  ensureCheckoutDirectories,
  type FillOutcome,
  publishNewCheckout,
} from "../content/materialize";
import { sameRepository } from "../content/model";
import { personalspaceRepositoryName } from "../content/status";
import { readFolderCatalog } from "../organizations/catalog";
import { personalspaceName } from "../organizations/personalspace";
import {
  observeModuleDirectory,
  readOrganizationApplications,
} from "../organizations/read-applications";
import { organizationDocumentFiles } from "../organizations/read-documents";
import { readCheckoutFileBytes } from "../providers/owned-json";
import {
  baseReport,
  type ModuleCreateHost,
  type ModuleCreateIssue,
  ModuleCreateRefusal,
  type ModuleCreateReport,
  type ModuleCreateRequest,
  type PlannedModule,
  type PlannedPersonalModule,
  prepareModule,
  refusedReport,
} from "./module-create";
import {
  dataRepositoryDescription,
  organizationModuleDescription,
  organizationTaskWorktrees,
  type PlannedOrganizationModule,
  readOrganizationDocumentTexts,
} from "./module-create-organization";
import { type CreatorAccess, creatorAccess } from "./module-create-private";
import {
  awaitFounded,
  type FoundedRepository,
  type FoundedState,
  type FoundingClock,
  foundingClock,
  insertAllowed,
} from "./module-create-service";
import {
  declareOrganizationSlots,
  type OrganizationDocumentTexts,
} from "./organization-declaration";
import {
  canonicalJson,
  insertModulePortPoolText,
  insertModuleSlotText,
  ModuleScaffoldError,
  type ModuleScaffoldPlan,
  type SlotDeclaration,
  scaffoldAppDirectory,
} from "./scaffold";

/** The App's directory of a planned module as path segments: `app/v1`, or
 * `app/v3` for a module with data. */
const appSegments = (plan: ModuleScaffoldPlan): string[] =>
  (plan.appDirectory ?? scaffoldAppDirectory(plan.data !== null)).split("/");

// The real run of `lazurio module create personalspace/<slug>` (decision
// F52) and of `lazurio module create <Organization>/<slug>` (its addendum of
// 2026-10-14), only for the plan the person confirmed (`--confirm <plan>`,
// the dry run's digest), under the Folder's content lock, from a task
// worktree of the held Personalspace or of the Organization root. In order:
//   write    the plan's files into a temporary sibling of `workspace/<slug>`
//            (`publishNewCheckout`, as a clone of the content install);
//   prepare  `bun install` or `uv lock` (a failure is reported, the run goes on);
//   commit   `git init` with `main` and one commit by the operator's identity;
//   create   the private repository on the person's own account (or of the
//            Organization), verified private and its owner's, or the run
//            stops and nothing is placed;
//   access   with `--private` only: GitHub's whole list of who reaches the
//            repository is its creator and the Organization's Owners
//            (`creatorAccess`), or the run stops and nothing is placed or
//            pushed; of its data repository the same before it gets data;
//   Where the Organization's overview founds the repositories for its Members
//   (`module-create-service.ts`), the run creates none: *create* waits for the
//   person to found the module's there, *data* and *access* wait for the
//   service's check and push the data and then `main`, all before *place*, so
//   a run that stops leaves nothing here and can be started again;
//   place    the no-replace rename into the Personalspace's (or the
//            Organization root's) `workspace/<slug>`, or into the declared
//            root-level application slot it founds (`mission-control`,
//            `design-system`, #1436): a gitignored nested checkout;
//   push     `main` to it (a failure leaves the module placed, with the exact
//            command);
//   grant    an Organization's module with Teams only: each named Team gets Write on
//            the repository, read back (a failure is reported, the run goes
//            on);
//   declare  the slot (and, without one, the personal pool) into the task
//            worktree's `modules.manifest.json`, byte for byte (a founded
//            root slot over its declared one, never a second slot of its
//            path), and for an Organization its compatibility projection
//            (`organization-declaration.ts`); the primary checkout's tracked
//            files are never touched. A private module's slot is left
//            undeclared and reported so: a slot without Teams reads as the
//            default Team's (Lazurio/LazurioPlatform#675);
//   check    the catalog lists `personalspace/<slug>`; for an Organization,
//            the task worktree's documents declare it and the placed module
//            reads as the Organization's (the catalog lists it after the
//            merge).
// Nothing is ever adopted, overwritten or deleted on GitHub.

export const moduleCreateSteps = [
  "plan",
  "write",
  "prepare",
  "commit",
  "create",
  "access",
  "place",
  "push",
  "grant",
  "data",
  "declare",
  "check",
] as const;
export type ModuleCreateStepKey = (typeof moduleCreateSteps)[number];

export type ModuleCreateStep = Readonly<{
  key: ModuleCreateStepKey;
  state: "running" | "done" | "failed" | "skipped";
  detail?: string;
  code?: string;
}>;

export type ModuleCreateRunRequest = ModuleCreateRequest &
  Readonly<{
    /** The plan's digest the person confirmed (the dry run's `plan`). */
    confirm: string;
  }>;

export type DataInitRequest = Readonly<{
  /** The module's app, where the engine is installed. */
  app: string;
  /** The app's name (`--app`): the module's slug. */
  name: string;
  remote: string;
  branch: string;
  mount: string;
  schemaName: string;
  schemaVersion: string;
  /** Bootstraps only here: a path for a bare repository that takes the push
   * of the init in the place of `remote`, which the mount still names. */
  staging?: string;
}>;

export type InstallAnswer =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; detail: string }>;

/** What a real run writes with, besides what the plan reads. */
export type ModuleCreateRunHost = ModuleCreateHost &
  Readonly<{
    github: Pick<
      ContentGitHub,
      | "viewer"
      | "repository"
      | "membership"
      | "team"
      | "createRepository"
      | "grantTeam"
      | "remote"
      | "declaration"
      | "organizationRepositories"
      | "declarationSnapshot"
      | "read"
      | "write"
      | "owners"
    >;
    git: Pick<
      ContentGit,
      | "worktree"
      | "ignored"
      | "commitAll"
      | "push"
      | "addOrigin"
      | "pushOrigin"
      | "adoptOrigin"
    >;
    /** The directory of the per-Folder content locks. */
    lockDirectory: string;
    /** The app's lockfile from its declaration: `bun install` or `uv lock`
     * in `app` by the operator's own toolchain. */
    install: (app: string, toolchain: "bun" | "uv") => Promise<InstallAnswer>;
    /** `repository-db init` of a module with data (`--data`), by the engine
     * its app installed: clones the empty data repository into `mount`,
     * bootstraps `branch`, pushes it and makes it the default branch. */
    initData: (request: DataInitRequest) => Promise<InstallAnswer>;
    /** Test seam: the time and codes of the overview's check. */
    clock?: FoundingClock;
  }>;

/** The description of the repository the run creates. */
export const personalModuleDescription = "Osobní Modul Lazuria.";

function stepper(onStep: (step: ModuleCreateStep) => void) {
  let current: ModuleCreateStepKey = "plan";
  const event = (
    key: ModuleCreateStepKey,
    state: ModuleCreateStep["state"],
    detail?: string,
    code?: string,
  ) => {
    current = key;
    onStep(
      Object.freeze({
        key,
        state,
        ...(detail === undefined ? {} : { detail }),
        ...(code === undefined ? {} : { code }),
      }),
    );
  };
  return {
    current: () => current,
    running: (key: ModuleCreateStepKey, detail?: string) =>
      event(key, "running", detail),
    done: (key: ModuleCreateStepKey, detail?: string) =>
      event(key, "done", detail),
    skipped: (key: ModuleCreateStepKey, detail?: string) =>
      event(key, "skipped", detail),
    failed: (key: ModuleCreateStepKey, code: string, detail?: string) =>
      event(key, "failed", detail, code),
  };
}

/**
 * Creates the confirmed plan (see the module comment), of either form. Never
 * throws for a refusal or a failed step: `blocked` when nothing was written
 * anywhere, `action_required` when something was and a step is left to the
 * person, `completed` when every step succeeded.
 */
export async function createModule(
  request: ModuleCreateRunRequest,
  host: ModuleCreateRunHost,
  onStep: (step: ModuleCreateStep) => void = () => {},
): Promise<ModuleCreateReport> {
  const steps = stepper(onStep);
  steps.running("plan");
  const lock = await tryContentLock(host.lockDirectory, request.folder);
  if (lock === null) {
    const report = refusedReport(
      baseReport(request),
      new ModuleCreateRefusal(
        "content-busy",
        "Another content operation runs on this Folder (an install, or another module being created).",
        "Run the command again when it has ended.",
      ),
    );
    report.dry_run = false;
    steps.failed("plan", "content-busy", report.issues.at(-1)?.message);
    return report;
  }
  try {
    // Every check again under the lock: the state may have changed since the
    // dry run the person saw.
    const prepared = await prepareModule(request, host);
    prepared.report.dry_run = false;
    if (!prepared.ok) {
      steps.failed(
        "plan",
        prepared.report.reason,
        prepared.report.issues[0]?.message,
      );
      return prepared.report;
    }
    const { report, module } = prepared;
    const refusal = await runRefusal(request, report, module);
    if (refusal !== null) {
      refusedReport(report, refusal);
      steps.failed("plan", refusal.code, refusal.message);
      return report;
    }
    steps.done(
      "plan",
      `the confirmed plan ${report.plan}${module.worktree === null ? "" : `, from ${module.worktree.path}`}`,
    );
    return await run(report, module, host, steps);
  } finally {
    await lock.release();
  }
}

/** The real run of a personal module (decision F52), as before the
 * Organization form: `createModule`. */
export const createPersonalModule = createModule;

// The real run's own refusals, after every check of the plan: the plan the
// person confirmed, and a task worktree to declare the slot in.
async function runRefusal(
  request: ModuleCreateRunRequest,
  report: ModuleCreateReport,
  module: PlannedModule,
): Promise<ModuleCreateRefusal | null> {
  if (report.plan !== request.confirm)
    return new ModuleCreateRefusal(
      "plan-changed",
      `The plan is not the one confirmed: ${request.confirm} was confirmed, this run would create ${report.plan}.`,
      "Show the user this plan again (the same command with --dry-run) and run it with its own --confirm only after they confirm it.",
    );
  if (module.scope === "organization")
    return module.creator === null ? organizationRunRefusal(module) : null;
  const create = `git -C '${module.space}' worktree add -b <branch> '${join(module.folder, personalspaceName, ".worktrees", "<task>")}' main`;
  if (module.worktree === null || !module.worktree.linked)
    return new ModuleCreateRefusal(
      "personalspace_root_not_task_worktree",
      "The command does not run in a task worktree of the Personalspace; the slot is declared there, never in the Personalspace's own checkout.",
      `Create one beside the Personalspace (${create}) and run the command from it.`,
    );
  // Exactly personalspace/.worktrees/<task> of this Folder: a linked
  // worktree of the same repository anywhere else (inside another checkout,
  // say) would carry the slot somewhere no one looks for it.
  const tasks = await realpath(
    join(module.folder, personalspaceName, ".worktrees"),
  ).catch(() => null);
  if (tasks === null || dirname(module.worktree.path) !== tasks)
    return new ModuleCreateRefusal(
      "personalspace_worktree_misplaced",
      `The task worktree ${module.worktree.path} is not in ${join(module.folder, personalspaceName, ".worktrees")}; the Personalspace's task worktrees live there, beside it.`,
      `Create one there (${create}) and run the command from it.`,
    );
  if (module.worktree.branch === null || module.worktree.branch === "main")
    return new ModuleCreateRefusal(
      "personalspace_root_on_main",
      `The task worktree ${module.worktree.path} is on ${module.worktree.branch ?? "a detached HEAD"}; the slot is declared on a branch of its own, for a pull request.`,
      `Switch it to a new branch (git -C '${module.worktree.path}' switch -c <branch>), or create another (${create}), and run the command from it.`,
    );
  return null;
}

// The Organization's: a linked worktree of its root in exactly
// `<root>/.worktrees/root/<task>` (the root's worktree discipline; anywhere
// else, `organizations/<other>` say, it would be a second catalog candidate
// of the same Organization), on a branch of its own.
async function organizationRunRefusal(
  module: PlannedOrganizationModule,
): Promise<ModuleCreateRefusal | null> {
  const { root } = module.organization;
  const create = `git -C '${root}' worktree add -b <branch> '${join(organizationTaskWorktrees(root), "<task>")}' main`;
  if (module.worktree === null || !module.worktree.linked)
    return new ModuleCreateRefusal(
      "organization_root_not_task_worktree",
      "The command does not run in a task worktree of the Organization root; the slot is declared there, never in the Organization root's own checkout.",
      `Create one (${create}) and run the command from it.`,
    );
  const tasks = await realpath(organizationTaskWorktrees(root)).catch(
    () => null,
  );
  if (tasks === null || dirname(module.worktree.path) !== tasks)
    return new ModuleCreateRefusal(
      "organization_worktree_misplaced",
      `The task worktree ${module.worktree.path} is not in ${organizationTaskWorktrees(root)}; the Organization root's task worktrees live there.`,
      `Create one there (${create}) and run the command from it.`,
    );
  if (module.worktree.branch === null || module.worktree.branch === "main")
    return new ModuleCreateRefusal(
      "organization_root_on_main",
      `The task worktree ${module.worktree.path} is on ${module.worktree.branch ?? "a detached HEAD"}; the slot is declared on a branch of its own, for a pull request.`,
      `Switch it to a new branch (git -C '${module.worktree.path}' switch -c <branch>), or create another (${create}), and run the command from it.`,
    );
  return null;
}

/** What differs between the two forms in a real run. */
type Target = Readonly<{
  /** The GitHub login that owns the repository. */
  owner: string;
  /** The checkout whose `workspace/` (or, for a founded root slot, the
   * checkout itself) receives the module. */
  parent: string;
  /** The directories below `parent` the module is placed in. */
  segments: readonly string[];
  /** The Organization the repository is created in, if any. */
  organization: string | undefined;
  description: string;
  unavailable: ModuleCreateRefusal;
}>;

function targetOf(module: PlannedModule): Target {
  if (module.scope === "organization")
    return {
      owner: module.organization.github,
      parent: module.organization.root,
      segments: module.plan.slot.space === "root" ? [] : ["workspace"],
      organization: module.organization.github,
      description: organizationModuleDescription,
      unavailable:
        module.plan.slot.space === "workspace"
          ? new ModuleCreateRefusal(
              "organization-workspace-unavailable",
              "The Organization root's workspace/ is not a real directory of your own account.",
            )
          : new ModuleCreateRefusal(
              "organization-root-unavailable",
              "The Organization root is not a real directory of your own account.",
            ),
    };
  return {
    owner: module.login,
    parent: module.space,
    segments: ["workspace"],
    organization: undefined,
    description: personalModuleDescription,
    unavailable: new ModuleCreateRefusal(
      "personalspace-unavailable",
      "The Personalspace's workspace/ is not a real directory of your own account.",
    ),
  };
}

async function run(
  report: ModuleCreateReport,
  module: PlannedModule,
  host: ModuleCreateRunHost,
  steps: ReturnType<typeof stepper>,
): Promise<ModuleCreateReport> {
  const { plan } = module;
  const target = targetOf(module);
  const fullName = `${target.owner}/${plan.module}`;
  const issues: ModuleCreateIssue[] = [];
  // The repository this run created, when it did.
  let created: GitHubRepository | null = null;
  // Whether a step of `fill` already reported its own failure.
  let reported = false;
  // What the access check of a private module found instead.
  let exposure = "";
  let workspace: string;
  steps.running("write");
  try {
    workspace = await ensureCheckoutDirectories(target.parent, target.segments);
  } catch {
    const refusal = target.unavailable;
    steps.failed("write", refusal.code, refusal.message);
    return refusedReport(report, refusal);
  }

  const published = await publishNewCheckout<GitHubRepository>({
    parent: workspace,
    name: plan.module,
    fill: async (checkout): Promise<FillOutcome<GitHubRepository>> => {
      // write: every file new (`wx`), nothing of an earlier run reused.
      await mkdir(checkout, { mode: 0o755 });
      for (const file of plan.files) {
        const path = join(checkout, ...file.path.split("/"));
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, file.content, {
          encoding: "utf8",
          flag: "wx",
          mode: file.mode === undefined ? 0o644 : Number.parseInt(file.mode, 8),
        });
      }
      steps.done("write", `${plan.files.length} files`);
      // prepare
      if (plan.toolchain === null)
        steps.skipped("prepare", "a module without an app installs nothing");
      else {
        steps.running("prepare");
        const installed = await host.install(
          join(checkout, ...appSegments(plan)),
          plan.toolchain,
        );
        if (installed.ok)
          steps.done("prepare", plan.generatedByInstall.join(", "));
        else {
          const command = plan.toolchain === "uv" ? "uv lock" : "bun install";
          issues.push({
            code: "install-failed",
            message: `${command} did not finish: ${installed.detail}. The module was created without ${plan.generatedByInstall.join(", ")}.`,
            action: `Run ${command} in ${join(module.moduleRoot, ...appSegments(module.plan))} and commit ${plan.generatedByInstall.join(", ")} in a pull request of the module.`,
          });
          steps.failed("prepare", "install-failed", installed.detail);
        }
      }
      // commit
      steps.running("commit");
      // By the operator's Git identity, else the person's GitHub one given
      // per commit (an Environment whose gh Lazurio did not sign in may have
      // none; the curated gh sign-in sets it, F19 addendum 2026-10-14). For
      // a personal module only the holder's; for an Organization's, the
      // Owner the plan verified.
      const viewer = await host.github.viewer();
      const committed = await host.git.commitAll(
        checkout,
        `Create ${plan.module} with lazurio module create (${plan.stack})`,
        viewer.kind === "signed-in" &&
          (module.scope === "organization" ||
            viewer.viewer.login.toLowerCase() === module.login.toLowerCase())
          ? githubCommitIdentity(viewer.viewer)
          : undefined,
      );
      if (!committed.ok) {
        steps.failed("commit", "commit-failed", committed.detail);
        reported = true;
        return { kind: "failed", code: "commit-failed" };
      }
      steps.done("commit", "main");
      if (module.scope === "organization" && module.service !== null) {
        const filled = await fillFounded(
          module,
          module.service,
          checkout,
          host,
          steps,
          (repository) => {
            created = repository;
          },
        );
        if (filled.kind === "ready") {
          steps.running("place");
          return filled;
        }
        exposure = filled.detail;
        reported = true;
        return { kind: "failed", code: filled.code };
      }
      // create
      steps.running("create");
      const answer = await host.github.createRepository(
        plan.module,
        target.description,
        target.organization,
      );
      if (answer.kind === "failed") {
        const now = await host.github.repository(target.owner, plan.module);
        // GitHub has it now, but this run cannot tell whether its own
        // request created it (and the answer was lost) or another took the
        // name first: never adopted, and the person decides.
        const code =
          now.kind === "observed" ? "create-uncertain" : "create-failed";
        steps.failed("create", code);
        reported = true;
        return { kind: "failed", code };
      }
      created = answer.repository;
      if (
        !sameRepository(answer.repository.fullName, fullName) ||
        answer.repository.owner.login.toLowerCase() !==
          target.owner.toLowerCase()
      ) {
        steps.failed(
          "create",
          "create-failed",
          `GitHub created ${answer.repository.fullName}, not ${fullName}`,
        );
        reported = true;
        return { kind: "failed", code: "create-failed" };
      }
      if (!answer.repository.private) {
        steps.failed(
          "create",
          "not-private",
          `${answer.repository.fullName} is not private`,
        );
        reported = true;
        return { kind: "failed", code: "not-private" };
      }
      steps.done("create", `${answer.repository.fullName} (private)`);
      if (module.scope === "organization" && module.creator !== null) {
        steps.running("access");
        const access = await creatorAccess(
          host.github,
          answer.repository.fullName,
          target.owner,
          module.creator,
        );
        if (access.kind !== "creator-only") {
          exposure = accessDetail(access);
          const code =
            access.kind === "others" ? "access-too-wide" : "access-unverified";
          steps.failed("access", code, exposure);
          reported = true;
          return { kind: "failed", code };
        }
        steps.done(
          "access",
          `only ${module.creator} and the Organization's Owners`,
        );
      }
      steps.running("place");
      return { kind: "ready", value: answer.repository };
    },
  });

  if (published.kind !== "published") {
    const code =
      published.kind === "occupied" ? "directory_exists" : published.code;
    if (published.kind === "occupied") steps.failed("place", code);
    else if (!reported) steps.failed(steps.current(), code);
    return stopped(
      report,
      code,
      created,
      fullName,
      target.owner,
      module,
      exposure,
    );
  }
  steps.done("place", module.moduleRoot);
  const repository = published.value;
  // Of a module founded in the overview both have their content already.
  const founded = module.scope === "organization" && module.service !== null;

  // push
  if (!founded) {
    steps.running("push");
    const remote = await host.github.remote(repository.fullName);
    const pushed = await host.git.push(module.moduleRoot, remote);
    if (pushed.ok) steps.done("push", `main to ${repository.fullName}`);
    else {
      issues.push({
        code: "push-failed",
        message: `The first commit was not pushed to ${repository.fullName}: ${pushed.detail}. The module is placed and committed.`,
        action: `Push it: git -C '${module.moduleRoot}' push -u origin main (origin ${remote.url}; add it with git -C '${module.moduleRoot}' remote add origin ${remote.url} when it is missing).`,
      });
      steps.failed("push", "push-failed", pushed.detail);
    }
  }

  // grant
  if (module.scope === "organization" && module.creator === null) {
    steps.running("grant");
    const refused = await grantTeams(module, repository.fullName, host);
    issues.push(...refused);
    if (refused.length === 0)
      steps.done(
        "grant",
        module.grants
          .map((grant) => `${grant.github} ${grant.permission}`)
          .join(", "),
      );
    else steps.failed("grant", "grant-failed", `${refused.length} Teams`);
  }

  // data
  const data = founded
    ? { issues: [], declare: true }
    : await createData(report, module, target, host, steps);
  issues.push(...data.issues);

  // declare: the module's slot, and its data's once the data repository is
  // there (one this run created, verified private and its owner's); a
  // founded root slot over the declared one.
  const founding = module.scope === "organization" ? module.founding : null;
  const slots: SlotDeclaration[] =
    founding !== null
      ? [
          founding.slot,
          ...(data.declare && founding.data !== null ? [founding.data] : []),
        ]
      : data.declare && plan.data !== null
        ? [plan.slot, plan.data.slot]
        : [plan.slot];
  const undeclared = module.scope === "organization" && module.creator !== null;
  if (!undeclared) steps.running("declare");
  const declared = undeclared
    ? undeclaredIssue(module, slots)
    : module.scope === "organization"
      ? await declareOrganization(
          module,
          slots,
          founding === null ? "insert" : "replace",
        )
      : await declare(module, slots);
  if (undeclared) {
    if (declared !== null) issues.push(declared);
    steps.skipped("declare", "a private module is not in the list yet");
  } else if (declared === null)
    steps.done(
      "declare",
      module.scope === "organization"
        ? `${slots.map((slot) => slot.path).join(" and ")} in ${module.manifestPath}, with the Organization's projection`
        : `${slots.map((slot) => slot.path).join(" and ")}${module.addsPool ? ` and module_port_pool ${module.pool.start}-${module.pool.end}` : ""} in ${module.manifestPath}`,
    );
  else {
    issues.push(declared);
    steps.failed("declare", declared.code, declared.message);
  }

  // check
  steps.running("check");
  const checked =
    module.scope === "organization"
      ? await checkOrganization(module, undeclared || declared === null)
      : await checkPersonal(module, host);
  if (checked.kind === "done") steps.done("check", checked.detail);
  else {
    issues.push(checked.issue);
    steps.failed("check", "check-failed");
  }

  report.repository = {
    full_name: repository.fullName,
    private: true,
    create: !founded,
  };
  report.issues.push(...issues);
  report.status = issues.length === 0 ? "completed" : "action_required";
  report.reason =
    issues.length === 0 ? "module_created" : "module_created_with_issues";
  report.next_steps = [
    ...issues.flatMap((issue) =>
      issue.action === undefined ? [] : [issue.action],
    ),
    ...(module.scope === "organization"
      ? module.creator === null
        ? organizationCreatedSteps(module, declared === null)
        : []
      : createdSteps(module, declared === null)),
  ];
  return report;
}

type Filled =
  | Readonly<{ kind: "ready"; value: GitHubRepository }>
  | Readonly<{ kind: "stopped"; code: string; detail: string }>;

/**
 * The content of a module founded in the Organization's overview, complete in
 * `checkout` before anybody is asked, pushed before it is placed: first its
 * data, then `main`. A run that stopped is finished by the next one. What it
 * finds there it takes only when it is exactly what it would push itself, and
 * only after the same check of who can get in as an insertion needs.
 */
async function fillFounded(
  module: PlannedOrganizationModule,
  service: NonNullable<PlannedOrganizationModule["service"]>,
  checkout: string,
  host: ModuleCreateRunHost,
  steps: ReturnType<typeof stepper>,
  founded: (repository: GitHubRepository) => void,
): Promise<Filled> {
  const clock = host.clock ?? foundingClock;
  const { source } = service;
  const stop = (
    step: ModuleCreateStepKey,
    code: string,
    detail: string,
  ): Filled => {
    steps.failed(step, code, detail);
    return { kind: "stopped", code, detail };
  };
  if (!Number.isFinite(clock.stopwatch()()))
    return stop(
      "create",
      "clock-unavailable",
      "This system does not say how long it runs (/proc/uptime), so the 30 seconds for putting content in cannot be kept",
    );

  const { data } = module.plan;
  const mount = data === null ? "" : join(checkout, data.mount);
  if (data !== null) {
    steps.running("data", "prepared here first");
    const prepared = await host.initData({
      app: join(checkout, ...appSegments(module.plan)),
      name: module.plan.module,
      remote: data.slot.repository_db.url,
      branch: data.branch,
      mount,
      schemaName: data.schemaName,
      schemaVersion: data.schemaVersion,
      staging: join(dirname(checkout), "data-staging.git"),
    });
    if (!prepared.ok) return stop("data", "data-init-failed", prepared.detail);
  }

  steps.running(
    "create",
    `waiting for the user to found the repository on ${source.page}`,
  );
  const ready = await awaitFounded(host.github, source, clock);
  if (ready.kind === "stopped") return stop("create", ready.code, ready.detail);
  founded(ready.repository);
  steps.done(
    "create",
    `${ready.repository.fullName} (private), founded in the overview`,
  );

  /** Null once the content is in, or why it is not. */
  const insert = async (
    directory: string,
    target: FoundedRepository,
    from: Extract<FoundedState, { kind: "ready" }>,
  ): Promise<Readonly<{ code: string; detail: string }> | null> => {
    const { fullName } = from.repository;
    const remote = await host.github.remote(fullName);
    const inserted = await insertAllowed(
      host.github,
      target,
      from,
      clock,
      async (inTime) =>
        from.filled
          ? host.git.adoptOrigin(directory, remote, target.branch)
          : host.git.pushOrigin(directory, remote, target.branch, inTime),
    );
    if (inserted.kind === "stopped") return inserted;
    const { value } = inserted;
    if (value === "adopted") return null;
    if (value === "different")
      return {
        code: "repository-exists",
        detail: `${fullName} already has content, and not this plan's`,
      };
    if (value === "unavailable")
      return {
        code: "push-failed",
        detail: `the content that is in ${fullName} could not be read`,
      };
    return value.ok ? null : { code: "push-failed", detail: value.detail };
  };

  if (data !== null && service.data !== null) {
    steps.running(
      "data",
      `waiting for the user to found the data repository on ${service.data.page}`,
    );
    const empty = await awaitFounded(host.github, service.data, clock);
    if (empty.kind === "stopped")
      return stop("data", `data-${empty.code}`, empty.detail);
    const refused = await insert(mount, service.data, empty);
    if (refused !== null)
      return stop("data", `data-${refused.code}`, refused.detail);
    steps.done("data", `${empty.repository.fullName} (private)`);
  }

  steps.running(
    "access",
    `waiting for the user to allow the content on ${source.page}`,
  );
  const origin = await host.git.addOrigin(
    checkout,
    (await host.github.remote(ready.repository.fullName)).url,
  );
  if (!origin.ok) return stop("access", "push-failed", origin.detail);
  const refused = await insert(checkout, source, ready);
  if (refused !== null) return stop("access", refused.code, refused.detail);
  steps.done(
    "access",
    `only ${source.creator}, the Organization's Owners and the GitHub Apps they confirmed`,
  );
  steps.done("push", `main to ${ready.repository.fullName}`);
  return { kind: "ready", value: ready.repository };
}

const accessDetail = (
  access: Exclude<CreatorAccess, { kind: "creator-only" }>,
) =>
  access.kind === "others"
    ? `also reached by ${access.who.join(", ")}`
    : access.detail;

/** A private module's slot, which the run does not declare: who has to do
 * what is open until the Organization's list can say "no Team"
 * (Lazurio/LazurioPlatform#675). */
function undeclaredIssue(
  module: PlannedOrganizationModule,
  slots: readonly SlotDeclaration[],
): ModuleCreateIssue {
  const app =
    module.plan.lease === null
      ? ""
      : `, and run its app from ${join(module.moduleRoot, ...appSegments(module.plan))}`;
  return {
    code: "declaration-pending",
    message: `The Organization's list (modules.manifest.json of its root) does not name ${slots.map((slot) => slot.path).join(" and ")} yet, so Apps and lazurio module list do not show it. The list cannot say yet that a module has no Team: it would show this one as the default Team's.`,
    action: `Tell the user it is created and only missing in the list. Do not add the slot by hand. Until the list can hold it (Lazurio/LazurioPlatform#675), work in ${module.moduleRoot}${app}.`,
  };
}

/** Write for each of the module's Teams on `fullName`, read back; an issue
 * with the exact command for each grant GitHub did not make. */
async function grantTeams(
  module: PlannedOrganizationModule,
  fullName: string,
  host: ModuleCreateRunHost,
): Promise<ModuleCreateIssue[]> {
  const issues: ModuleCreateIssue[] = [];
  for (const grant of module.grants) {
    const answer = await host.github.grantTeam(
      module.organization.github,
      grant.github,
      fullName,
      grant.permission,
    );
    if (answer === "granted") continue;
    issues.push({
      code: "grant-failed",
      message: `GitHub did not grant the Team ${grant.github} ${grant.permission} on ${fullName}; until it does, the Team does not reach it.`,
      action: `Grant it as an Owner of ${module.organization.github}: gh api --method PUT orgs/${module.organization.github}/teams/${grant.github}/repos/${fullName} --raw-field permission=${grant.permission}`,
    });
  }
  return issues;
}

/** The module's data (`--data`, step `data`): its empty private repository,
 * created and verified as the module's, granted to the module's Teams, then
 * initialized and mounted as the module's `db/` by the engine the app
 * installed (`repository-db init`, which bootstraps `v3`, pushes it and
 * makes it the default branch). Never adopted, never deleted. `declare`:
 * whether the data slot is declared (its repository exists and is the
 * module's). */
async function createData(
  report: ModuleCreateReport,
  module: PlannedModule,
  target: Target,
  host: ModuleCreateRunHost,
  steps: ReturnType<typeof stepper>,
): Promise<Readonly<{ issues: ModuleCreateIssue[]; declare: boolean }>> {
  const data = module.plan.data;
  if (data === null) return { issues: [], declare: false };
  steps.running("data");
  const fullName = `${target.owner}/${data.repository}`;
  const issues: ModuleCreateIssue[] = [];
  const answer = await host.github.createRepository(
    data.repository,
    dataRepositoryDescription,
    target.organization,
  );
  if (answer.kind === "failed") {
    const now = await host.github.repository(target.owner, data.repository);
    const uncertain = now.kind === "observed";
    const code = uncertain ? "data-create-uncertain" : "data-create-failed";
    issues.push({
      code,
      message: uncertain
        ? `GitHub did not confirm creating ${fullName}, but has it now; it is not taken over and the module has no data mount.`
        : `GitHub did not create ${fullName}; the module was created without its data.`,
      action: uncertain
        ? `Look at ${fullName} on GitHub with the user: if it is empty and was created just now, mount it with repository-db init (${initCommand(module, data)}) and declare its slot by hand; otherwise leave it.`
        : `Create the data later: the private repository ${fullName}, then ${initCommand(module, data)}, and declare the report's data slot by hand.`,
    });
    steps.failed("data", code);
    return { issues, declare: false };
  }
  const created = answer.repository;
  if (
    !sameRepository(created.fullName, fullName) ||
    created.owner.login.toLowerCase() !== target.owner.toLowerCase() ||
    !created.private
  ) {
    const code = created.private ? "data-create-failed" : "data-not-private";
    issues.push({
      code,
      message: created.private
        ? `GitHub created ${created.fullName}, not ${fullName}; the module has no data mount.`
        : `GitHub created ${created.fullName} public, not private; it is not mounted.`,
      action: `Delete ${created.fullName} on GitHub (or make it private), then create the data by hand: ${initCommand(module, data)}.`,
    });
    steps.failed("data", code);
    return { issues, declare: false };
  }
  if (report.data !== null)
    report.data.repository = {
      full_name: created.fullName,
      private: true,
      create: true,
    };
  if (module.scope === "organization" && module.creator !== null) {
    const access = await creatorAccess(
      host.github,
      created.fullName,
      target.owner,
      module.creator,
    );
    if (access.kind !== "creator-only") {
      const code =
        access.kind === "others"
          ? "data-access-too-wide"
          : "data-access-unverified";
      issues.push({
        code,
        message: `${created.fullName} is not proved to be only ${module.creator}'s and the Organization's Owners': ${accessDetail(access)}. It is created and empty; no data went into it.`,
        action: `Look with the user at who has access to ${created.fullName} on GitHub. Only once it is right, mount it: ${initCommand(module, data)}`,
      });
      steps.failed("data", code);
      return { issues, declare: false };
    }
  }
  if (module.scope === "organization")
    issues.push(...(await grantTeams(module, created.fullName, host)));
  const initialized = await host.initData({
    app: join(module.moduleRoot, ...appSegments(module.plan)),
    name: module.plan.module,
    remote: data.slot.repository_db.url,
    branch: data.branch,
    mount: join(module.moduleRoot, data.mount),
    schemaName: data.schemaName,
    schemaVersion: data.schemaVersion,
  });
  if (!initialized.ok)
    issues.push({
      code: "data-init-failed",
      message: `repository-db init did not mount ${fullName} as ${join(module.moduleRoot, data.mount)}: ${initialized.detail}. The repository is created, empty.`,
      action: `Mount it: ${initCommand(module, data)}`,
    });
  if (issues.length === 0)
    steps.done(
      "data",
      `${created.fullName} (private) on ${data.branch} in ${join(module.moduleRoot, data.mount)}`,
    );
  else steps.failed("data", issues[0]?.code as string);
  return { issues, declare: true };
}

/** The exact `repository-db init` a person or agent runs to mount the
 * module's data, by the engine the app installed. */
function initCommand(
  module: PlannedModule,
  data: NonNullable<PlannedModule["plan"]["data"]>,
): string {
  const app = join(module.moduleRoot, ...appSegments(module.plan));
  return `cd '${app}' && bun install && bun ./node_modules/@lazurio/repository-db/src/cli.ts init --app ${module.plan.module} --remote ${data.slot.repository_db.url} --branch ${data.branch} --mount '${join(module.moduleRoot, data.mount)}' --schema-name ${data.schemaName} --schema-version ${data.schemaVersion}`;
}

type CheckAnswer =
  | Readonly<{ kind: "done"; detail: string }>
  | Readonly<{ kind: "failed"; issue: ModuleCreateIssue }>;

async function checkPersonal(
  module: PlannedPersonalModule,
  host: ModuleCreateRunHost,
): Promise<CheckAnswer> {
  const { plan } = module;
  const catalog = await readFolderCatalog(module.folder, host.holder).catch(
    () => null,
  );
  const listed = catalog?.personalspace?.modules.find(
    (entry) => entry.module === plan.module,
  );
  if (listed !== undefined)
    return {
      kind: "done",
      detail: `listed as ${personalspaceName}/${plan.module}${listed.executable ? "" : ` (${listed.reason})`}`,
    };
  return {
    kind: "failed",
    issue: {
      code: "check-failed",
      message: `The catalog does not list ${personalspaceName}/${plan.module}.`,
      action: `See lazurio module list ${personalspaceName} --json.`,
    },
  };
}

// The catalog reads the Organization root's `main`, which declares the slot
// only after the merge. So: the task worktree's documents resolve and declare
// it, and the placed checkout reads as a module of the Organization.
async function checkOrganization(
  module: PlannedOrganizationModule,
  declared: boolean,
): Promise<CheckAnswer> {
  const { plan, organization } = module;
  const name = `${organization.slug}/${plan.module}`;
  const failed = (message: string): CheckAnswer => ({
    kind: "failed",
    issue: {
      code: "check-failed",
      message,
      action: `See lazurio module list ${organization.slug} --json after the pull request is merged.`,
    },
  });
  const placed = await observeModuleDirectory(
    module.moduleRoot,
    (found) => found.company === organization.slug && found.id === plan.module,
  ).catch(() => null);
  if (placed?.kind !== "module-observed")
    return failed(`${module.moduleRoot} does not read as the module ${name}.`);
  if (module.creator !== null)
    return {
      kind: "done",
      detail: `${name} placed in ${module.moduleRoot}; the Organization's list does not name it yet`,
    };
  if (!declared)
    return failed(
      `The task worktree does not declare ${name}; the catalog will not list it.`,
    );
  const observed = await readOrganizationApplications(
    module.documents.directory,
  );
  // A founded root-level application slot is listed only where its module
  // is checked out, which the task worktree is not: the slot as founded.
  const listed =
    module.founding === null
      ? observed.kind === "applications-observed" &&
        observed.entries.some((entry) => entry.module === plan.module)
      : await declaresSlot(module.documents.directory, module.founding.slot);
  if (
    observed.kind !== "applications-observed" ||
    observed.admission !== "executable" ||
    !listed
  )
    return failed(
      `The Organization root in ${module.documents.directory} does not resolve with ${name} declared.`,
    );
  return {
    kind: "done",
    detail: `${name} declared in ${module.documents.directory} and placed in ${module.moduleRoot}; the catalog lists it once the pull request is merged`,
  };
}

// Whether the documents in `directory` declare `slot` exactly.
async function declaresSlot(
  directory: string,
  slot: SlotDeclaration,
): Promise<boolean> {
  try {
    const slots = (
      JSON.parse((await readOrganizationDocumentTexts(directory)).modules) as {
        module_slots?: unknown;
      }
    ).module_slots;
    return (
      Array.isArray(slots) &&
      slots.some((item) => canonicalJson(item) === canonicalJson(slot))
    );
  } catch {
    return false;
  }
}

// A run that stopped before the module was placed: nothing under
// `workspace/` (the temporary sibling is gone); `action_required` only when
// this run created a repository on GitHub, which it never deletes.
function stopped(
  report: ModuleCreateReport,
  code: string,
  created: GitHubRepository | null,
  fullName: string,
  owner: string,
  module: PlannedModule,
  exposure: string,
): ModuleCreateReport {
  const service = module.scope === "organization" ? module.service : null;
  const messages: Readonly<Record<string, [string, string]>> = {
    ...(service === null ? {} : foundedStops(service, exposure)),
    "commit-failed": [
      "Git could not make the module's first commit; nothing was created.",
      "Set your Git identity (git config --global user.name and user.email), or sign in gh so the module is committed with your GitHub identity, and run the command again.",
    ],
    "create-failed": [
      created === null
        ? `GitHub did not create ${fullName}; nothing was placed.`
        : `GitHub created ${created.fullName}, not ${fullName} of ${owner}; nothing was placed.`,
      created === null
        ? "Check gh auth status and run the command again."
        : `Delete ${created.fullName} on GitHub if it is not wanted, check gh auth status and run the command again.`,
    ],
    "create-uncertain": [
      `GitHub did not confirm creating ${fullName}, but has it now: either this run created it and GitHub's answer was lost, or another request took the name first. It is not taken over and nothing was placed or pushed.`,
      `Look at ${fullName} on GitHub with the user: if it is empty and was created just now by this run, delete it (or keep it private and empty) and run the command again; otherwise ask them for another name of the module.`,
    ],
    "not-private": [
      `GitHub created ${created?.fullName ?? fullName} public, not private; nothing was placed or pushed.`,
      `Make ${created?.fullName ?? fullName} private on GitHub (or delete it), then run the command again with another name or after deleting it.`,
    ],
    "access-too-wide": [
      `${fullName} is ${exposure}, not only by its creator and the Organization's Owners; nothing was placed or pushed. The repository is created and empty.`,
      `Delete the empty ${fullName} on GitHub. The Organization gives others access to every new repository (its base permission, or a rule of its own); an Owner of it decides whether that changes. Then run the command again.`,
    ],
    "access-unverified": [
      `Who reaches ${fullName} could not be verified: ${exposure}. Nothing was placed or pushed; the repository is created and empty.`,
      `Delete the empty ${fullName} on GitHub, then run the command again in a moment.`,
    ],
    directory_exists: [
      `${module.moduleRoot} appeared while the module was being created; it was left untouched and nothing was placed.`,
      created === null
        ? "Choose another name, or work in the existing directory."
        : service !== null
          ? "Move the directory away with the user, then run the same command with the same --confirm again, in the background."
          : `Delete the empty ${created.fullName} on GitHub, or choose another name.`,
    ],
  };
  const [message, action] = messages[code] ?? [
    `The module could not be written (${code}); nothing was placed.`,
    "Run the command again.",
  ];
  refusedReport(report, new ModuleCreateRefusal(code, message, action));
  if (code === "create-uncertain") report.status = "action_required";
  if (created !== null) {
    report.status = "action_required";
    report.repository = {
      full_name: created.fullName,
      private: true,
      create: service === null,
    };
  }
  return report;
}

/** What a stop of a module founded in the overview says: nothing is placed
 * here, and the same command goes on from what is there. */
function foundedStops(
  service: NonNullable<PlannedOrganizationModule["service"]>,
  detail: string,
): Record<string, [string, string]> {
  const stops: Record<string, [string, string]> = {};
  for (const [prefix, target] of [
    ["", service.source],
    ["data-", service.data],
  ] as const) {
    if (target === null) continue;
    const name = `${target.owner}/${target.name}`;
    const again = `Then run the same command with the same --confirm again, in the background, and give the user ${target.page}.`;
    stops[`${prefix}founding-not-finished`] = [
      `${detail}. Nothing went into it and nothing was placed.`,
      `Ask the user what the page says; an Organization Owner settles what it names. ${again}`,
    ];
    stops[`${prefix}insertion-not-allowed`] = [
      `${detail}. Nothing was placed.`,
      `Ask the user what the page says; an Organization Owner settles what it names. ${again}`,
    ];
    stops[`${prefix}access-too-wide`] = [
      `${detail}, not only by its founder and the Organization's Owners. Nothing went into it and nothing was placed.`,
      `An Organization Owner decides who has access to ${name}. ${again}`,
    ];
    stops[`${prefix}push-failed`] = [
      `The content may not have reached ${name}: ${detail}. Nothing was placed.`,
      `${again.replace("Then run", "Run")} It recognises its own content that did arrive.`,
    ];
    stops[`${prefix}repository-exists`] = [
      `${detail}; it is not taken over. Nothing was placed.`,
      `Look at ${name} on GitHub with the user, and ask them for another name of the module if it is not theirs.`,
    ];
  }
  stops["data-init-failed"] = [
    `The module's data could not be prepared: ${detail}. Nothing went into any repository and nothing was placed.`,
    "Solve what it names, then run the same command with the same --confirm again, in the background.",
  ];
  stops["clock-unavailable"] = [
    `${detail}. Nothing was asked of the user and nothing was placed.`,
    "Run the command on an Environment whose Linux says it.",
  ];
  return stops;
}

// The slot (and the pool, without one) into the task worktree's manifest,
// unchanged since the plan read it; written with a rename. An issue when it
// could not be.
async function declare(
  module: PlannedPersonalModule,
  slots: readonly SlotDeclaration[],
): Promise<ModuleCreateIssue | null> {
  const path = module.manifestPath;
  const action = `Add the slot of ${slots.map((slot) => slot.path).join(" and the slot of ")} to ${path} by hand (the report's slot${slots.length > 1 ? " and its data's" : ""}${module.addsPool ? `, and module_port_pool ${module.pool.start}-${module.pool.end}` : ""}), in the pull request into the Personalspace.`;
  try {
    const current = new TextDecoder("utf-8", { fatal: true }).decode(
      await readCheckoutFileBytes(path),
    );
    if (current !== module.manifestText)
      return {
        code: "manifest_changed",
        message: `${path} changed while the module was being created; the slot was not added.`,
        action,
      };
    const withPool = module.addsPool
      ? insertModulePortPoolText(current, module.pool)
      : current;
    const next = slots.reduce(
      (text, slot) => insertModuleSlotText(text, slot),
      withPool,
    );
    const { mode } = await stat(path);
    const temporary = `${path}.lazurio-module-create-${process.pid}.tmp`;
    await writeFile(temporary, next, {
      encoding: "utf8",
      flag: "wx",
      mode: mode & 0o777,
    });
    await rename(temporary, path);
    return null;
  } catch (error) {
    return {
      code:
        error instanceof ModuleScaffoldError ? error.code : "declare-failed",
      message: `The slot could not be added to ${path}: ${error instanceof Error ? error.message : String(error)}`,
      action,
    };
  }
}

// The slot into the task worktree's `modules.manifest.json` and the
// Organization's projection after it (`declareOrganizationSlots`), computed
// and verified in full before any write, from the documents unchanged since
// the plan read them. Each file is written with a rename; an issue names the
// files written when a later one could not be.
async function declareOrganization(
  module: PlannedOrganizationModule,
  slots: readonly SlotDeclaration[],
  mode: "insert" | "replace",
): Promise<ModuleCreateIssue | null> {
  const directory = module.documents.directory;
  const action = `${mode === "replace" ? "Write" : "Add"} the slot of ${slots.map((slot) => slot.path).join(" and the slot of ")} (the report's${slots.length > 1 ? " slot and its data's" : " slot"}) ${mode === "replace" ? "over the declared one in" : "to"} ${module.manifestPath} by hand in the pull request into the Organization root, then regenerate its projection with lazurio migrate organization-manifest '${directory}' --write from a Lazurio root checkout.`;
  let next: OrganizationDocumentTexts;
  try {
    const current = await readOrganizationDocumentTexts(directory);
    const before = module.documents.texts;
    if (
      current.canonical !== before.canonical ||
      current.modules !== before.modules ||
      current.legacy !== before.legacy
    )
      return {
        code: "manifest_changed",
        message: `The Organization's documents in ${directory} changed while the module was being created; the slot was not added.`,
        action,
      };
    next = declareOrganizationSlots(current, slots, mode);
  } catch (error) {
    return {
      code:
        error instanceof ModuleScaffoldError ||
        error instanceof ModuleCreateRefusal
          ? error.code
          : "declare-failed",
      message: `The slot could not be declared in ${directory}: ${error instanceof Error ? error.message : String(error)}`,
      action,
    };
  }
  const writes: [string, string][] = [
    [organizationDocumentFiles.modules, next.modules],
    [organizationDocumentFiles.canonical, next.canonical],
    ...(next.legacy === null
      ? []
      : [[organizationDocumentFiles.legacy, next.legacy] as [string, string]]),
  ];
  const written: string[] = [];
  try {
    for (const [file, text] of writes) {
      await replaceFile(join(directory, file), text);
      written.push(file);
    }
    return null;
  } catch (error) {
    return {
      code: "declare-failed",
      message: `The Organization's documents in ${directory} were written only in part (${written.length === 0 ? "none" : written.join(", ")}): ${error instanceof Error ? error.message : String(error)}`,
      action:
        written.length === 0
          ? action
          : `Restore them (git -C '${directory}' checkout -- ${written.join(" ")}), then: ${action}`,
    };
  }
}

// `text` into `path` with a rename, keeping the file's mode.
async function replaceFile(path: string, text: string) {
  const { mode } = await stat(path);
  const temporary = `${path}.lazurio-module-create-${process.pid}.tmp`;
  await writeFile(temporary, text, {
    encoding: "utf8",
    flag: "wx",
    mode: mode & 0o777,
  });
  await rename(temporary, path);
}

function organizationCreatedSteps(
  module: PlannedOrganizationModule,
  declared: boolean,
): string[] {
  const { plan, worktree, organization } = module;
  const files = [
    organizationDocumentFiles.modules,
    organizationDocumentFiles.canonical,
    ...(module.documents.texts.legacy === null
      ? []
      : [organizationDocumentFiles.legacy]),
  ].join(", ");
  const rootRepository = (
    JSON.parse(module.documents.texts.canonical) as {
      root_repository?: { locator?: unknown };
    }
  ).root_repository?.locator;
  const steps = [
    `${declared ? "Commit" : "Once the slot is in them, commit"} ${files} in the task worktree ${worktree?.path} (the slot ${plan.slot.path}), push its branch and open a pull request into ${typeof rootRepository === "string" ? rootRepository : "the Organization root's repository"}; merging it is the Publication of a user whom GitHub lets merge there.`,
    `After the merge, remove the task worktree: git -C '${organization.root}' worktree remove '${worktree?.path}'.`,
  ];
  const name = `${organization.slug}/${plan.module}`;
  if (plan.lease === null)
    steps.push(
      `The module has no app; after the merge lazurio module list ${organization.slug} --json lists it.`,
    );
  else if (plan.toolchain === "uv")
    steps.push(
      `Check the app by hand with uv run --no-sync ${plan.module} in ${join(module.moduleRoot, ...appSegments(module.plan))}; this Platform does not start a uv app yet.`,
    );
  else
    steps.push(
      `After the merge, start it: lazurio module start ${name} --json, and open result.runtime.url.`,
    );
  return steps;
}

function createdSteps(
  module: PlannedPersonalModule,
  declared: boolean,
): string[] {
  const { plan, worktree } = module;
  const personalspace = `${module.login}/${personalspaceRepositoryName(module.login)}`;
  const steps = [
    `${declared ? "Commit" : "Once the slot is in it, commit"} modules.manifest.json in the task worktree ${worktree?.path} (the slot ${plan.slot.path}${module.addsPool ? ` and module_port_pool ${module.pool.start}-${module.pool.end}` : ""}), push its branch and open a pull request into ${personalspace}; merging it is the user's Publication.`,
    `After the merge, remove the task worktree: git -C '${module.space}' worktree remove '${worktree?.path}'.`,
  ];
  if (plan.lease === null)
    steps.push(
      `The module has no app; lazurio module list ${personalspaceName} --json lists it.`,
    );
  else if (plan.toolchain === "uv")
    steps.push(
      `Check the app by hand with uv run --no-sync ${plan.module} in ${join(module.moduleRoot, ...appSegments(module.plan))}; this Platform does not start a uv app yet.`,
    );
  else
    steps.push(
      `Start it: lazurio module start ${personalspaceName}/${plan.module} --json, and open result.runtime.url.`,
    );
  return steps;
}
