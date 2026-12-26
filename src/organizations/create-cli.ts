import { spawnSync } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { githubRemoteCoordinate } from "../providers/git-checkout";
import {
  compareFoundingPlan,
  type FoundingComparison,
  type FoundingPlan,
  FoundingRefusal,
  foundingPlanDigest,
  foundingSourceSchema,
  observedStateSchema,
  parseFoundingSource,
  parseObservedState,
  planOrganizationFounding,
  type TemplateRelease,
} from "./founding-plan";

/** `lazurio organization create` (LZD-0045 Z1). This round has the plan
 * only: see ./founding-plan for what it states and what it leaves to the
 * Owner. */
export const createHelp = `organization create <GitHub login> --plan --source <file> --template <directory> [--observed <file>] [--expect <digest>] [--json]
  The plan of founding a new Organization, without writing anything: no
  repository, Team, grant, setting or file is created, and nothing is
  fetched. --source is the founding source (${foundingSourceSchema}): the
  Organization's GitHub login and name, its Owners, its Teams and the exact
  release of the Organization root template (repository, release, full
  commit). --template is a clean checkout of that release; its committed
  files at HEAD are read, its commit must be the one the source names and
  carry the local tag v<release>, its configured origin must name the
  GitHub repository the source names, and every managed file must match its
  lazurio.template.json. A local tag and origin only catch a wrong checkout:
  that the commit belongs to that repository on GitHub and is its published
  Release is not verified, and the plan says so. An existing Organization must be observed whole (--observed), and any
  repository or Team it already has is refused. The plan names
  the root repository <login>/<login>_GEN4 and its initial content file by
  file, the two generated manifests (accepted only by the same readers every
  Lazurio uses), the Teams, how each standard slot is founded, what a later
  --apply would do, what only an Owner can do, and what this plan does not
  state yet. Its digest is the same for the same source and release; with
  --expect a different digest is a mismatch. --observed compares the plan
  with a recorded state of GitHub (${observedStateSchema}) and names every
  deviation; an existing GitHub Organization with its own source code is
  refused, never adopted (decision 0254). The plan asks for the GitHub
  accounts of the Owners only: ordinary work in Chat needs no GitHub.
  --apply is not available yet.
  Exit status: 0 planned (and, with --observed, nothing refused), 1 refused,
  changed or deviating, 2 usage.`;

export class CreateUsageError extends Error {}

export type OrganizationCreateAnswer =
  | Readonly<{
      kind: "organization-create-plan";
      digest: string;
      plan: FoundingPlan;
      comparison?: FoundingComparison;
      expected?: Readonly<{ digest: string; matches: boolean }>;
    }>
  | Readonly<{
      kind: "organization-create-refused";
      code: string;
      message: string;
    }>;

const decoder = new TextDecoder("utf-8", { fatal: true });

async function readJson(path: string, what: string): Promise<unknown> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(path);
  } catch {
    throw new FoundingRefusal(`${what}_unreadable`, `${path} cannot be read.`);
  }
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    throw new FoundingRefusal(`${what}_invalid`, `${path} is not JSON.`);
  }
}

function git(directory: string, args: string[]): Buffer | null {
  const result = spawnSync("git", args, {
    cwd: directory,
    timeout: 20_000,
    maxBuffer: 64 * 1024 * 1024,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      LC_ALL: "C",
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      // Reading never writes: no optional lock, so `status` does not
      // refresh and rewrite the template checkout's index.
      GIT_OPTIONAL_LOCKS: "0",
    },
  });
  return result.status === 0 && Buffer.isBuffer(result.stdout)
    ? result.stdout
    : null;
}

/** The committed files at HEAD of a template checkout, never its working
 * directory: a local edit cannot enter a plan, and a checkout with one is
 * refused so the person sees it. */
export async function readTemplateRelease(
  directory: string,
): Promise<TemplateRelease> {
  const top = git(directory, ["rev-parse", "--show-toplevel"]);
  let real: string;
  try {
    real = await realpath(directory);
  } catch {
    throw new FoundingRefusal(
      "template_unreadable",
      `${directory} cannot be read.`,
    );
  }
  if (top === null || (await realpath(top.toString().trim())) !== real)
    throw new FoundingRefusal(
      "template_not_checkout",
      `${directory} is not the top of a Git checkout of the template.`,
    );
  const head = git(directory, ["rev-parse", "--verify", "HEAD^{commit}"]);
  if (head === null)
    throw new FoundingRefusal(
      "template_not_checkout",
      `${directory} has no commit.`,
    );
  // Clean means nothing but the commit: no change to a tracked file and no
  // file that is neither tracked nor ignored by the template's own committed
  // `.gitignore` rules. `ls-files --exclude-per-directory=.gitignore` ignores
  // local `.git/info/exclude` and `core.excludesFile`; rejecting any
  // untracked `.gitignore` entry prevents a local `.gitignore` from hiding
  // itself and other untracked files.
  const trackedStatus = git(directory, [
    "--no-optional-locks",
    "status",
    "--porcelain",
    "--untracked-files=no",
  ]);
  const untracked = git(directory, [
    "--no-optional-locks",
    "ls-files",
    "--others",
    "--exclude-per-directory=.gitignore",
    "-z",
  ]);
  const ignored = git(directory, [
    "--no-optional-locks",
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-per-directory=.gitignore",
    "--directory",
    "-z",
  ]);
  const hasUntrackedGitignore =
    ignored
      ?.toString()
      .split("\0")
      .some((entry) => {
        const lower = entry.toLowerCase();
        return lower === ".gitignore" || lower.endsWith("/.gitignore");
      }) ?? false;
  if (
    trackedStatus === null ||
    trackedStatus.length ||
    untracked === null ||
    untracked.length ||
    ignored === null ||
    hasUntrackedGitignore
  )
    throw new FoundingRefusal(
      "template_checkout_modified",
      `${directory} has changes against its commit or files it does not track; use a clean checkout of the release.`,
    );
  const tree = git(directory, ["ls-tree", "-r", "-z", "--full-tree", "HEAD"]);
  if (tree === null)
    throw new FoundingRefusal(
      "template_not_checkout",
      `${directory}: Git could not list the commit's files.`,
    );
  const files = new Map<string, Uint8Array>();
  for (const entry of tree.toString().split("\0")) {
    if (!entry) continue;
    const match = /^(\d{6}) (\w+) ([0-9a-f]+)\t(.+)$/s.exec(entry);
    if (match?.[2] !== "blob" || match[1] === "120000")
      throw new FoundingRefusal(
        "template_entry_unsupported",
        `${match?.[4] ?? entry}: a template carries only regular files.`,
      );
    const blob = git(directory, ["cat-file", "blob", match[3] as string]);
    if (blob === null)
      throw new FoundingRefusal(
        "template_not_checkout",
        `${match[4]}: Git could not read the file.`,
      );
    files.set(match[4] as string, new Uint8Array(blob));
  }
  const commit = head.toString().trim();
  const tags = git(directory, ["tag", "--points-at", commit]);
  const remote = git(directory, ["remote", "get-url", "origin"]);
  return Object.freeze({
    commit,
    files,
    tags: Object.freeze(
      (tags?.toString() ?? "").split("\n").filter((tag) => tag.length > 0),
    ),
    origin:
      remote === null ? null : githubRemoteCoordinate(remote.toString().trim()),
  });
}

/** The plan as an answer, or the refusal with its code. Reads the three
 * inputs only. */
export async function runOrganizationCreatePlan(
  input: Readonly<{
    login: string;
    source: string;
    template: string;
    observed?: string;
    expect?: string;
  }>,
): Promise<OrganizationCreateAnswer> {
  try {
    const source = parseFoundingSource(await readJson(input.source, "source"));
    if (source.login !== input.login)
      throw new FoundingRefusal(
        "login_mismatch",
        `The command names ${input.login}, the founding source ${source.login}.`,
      );
    const plan = planOrganizationFounding(
      source,
      await readTemplateRelease(input.template),
    );
    const digest = foundingPlanDigest(plan);
    const comparison =
      input.observed === undefined
        ? undefined
        : compareFoundingPlan(
            plan,
            parseObservedState(await readJson(input.observed, "observed")),
          );
    return Object.freeze({
      kind: "organization-create-plan",
      digest,
      plan,
      ...(comparison === undefined ? {} : { comparison }),
      ...(input.expect === undefined
        ? {}
        : {
            expected: {
              digest: input.expect,
              matches: input.expect === digest,
            },
          }),
    });
  } catch (error) {
    if (!(error instanceof FoundingRefusal)) throw error;
    return Object.freeze({
      kind: "organization-create-refused",
      code: error.code,
      message: error.message,
    });
  }
}

export function organizationCreateExitCode(
  answer: OrganizationCreateAnswer,
): 0 | 1 {
  if (answer.kind === "organization-create-refused") return 1;
  if (answer.expected?.matches === false) return 1;
  if (answer.comparison?.status === "refused") return 1;
  return 0;
}

export function formatOrganizationCreate(
  answer: OrganizationCreateAnswer,
): string {
  if (answer.kind === "organization-create-refused")
    return `Refused (${answer.code}): ${answer.message}\nNothing was written.`;
  const { plan } = answer;
  const lines = [
    `Plan of founding ${plan.organization.login} (${plan.organization.display_name}), nothing written.`,
    `Digest: ${answer.digest}`,
    ...(answer.expected === undefined
      ? []
      : [
          answer.expected.matches
            ? "The digest matches --expect."
            : `The digest differs from --expect ${answer.expected.digest}: the source or the template release changed.`,
        ]),
    `Template: ${plan.template.repository} ${plan.template.release} (${plan.template.commit}). The checkout's local tag ${plan.template.provenance.local_tag} and origin agree with the source; that the commit belongs to that repository on GitHub and is its published Release is NOT verified.`,
    `Root: ${plan.root.repository}, private, ${plan.root.files.length} files, content ${plan.root.content_digest}`,
    "",
    "What Lazurio would do (a later --apply; not run):",
    ...plan.lazurio_steps.map((step, index) => `  ${index + 1}. ${step}`),
    "",
    "What only an Owner can do:",
    ...plan.owner_steps.map((step) => `  - ${step.text}`),
    "",
    "Not in this plan yet:",
    ...plan.not_yet_planned.map((item) => `  - ${item}`),
    "",
    "Only the Owners need GitHub here: people who work in Chat need no GitHub account.",
  ];
  if (answer.comparison !== undefined) {
    lines.push(
      "",
      `Against the observed state: ${answer.comparison.status}`,
      ...(answer.comparison.deviations.length
        ? answer.comparison.deviations.map(
            (item) => `  - [${item.severity}] ${item.code}: ${item.text}`,
          )
        : ["  - no deviation"]),
    );
  }
  return lines.join("\n");
}

/** `lazurio organization create …` from the command line. */
export async function runOrganizationCreateCommand(
  args: readonly string[],
): Promise<{ code: 0 | 1; text: string }> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: args.slice(2),
      strict: true,
      allowPositionals: true,
      options: {
        plan: { type: "boolean" },
        apply: { type: "boolean" },
        source: { type: "string" },
        template: { type: "string" },
        observed: { type: "string" },
        expect: { type: "string" },
        json: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new CreateUsageError((error as Error).message);
  }
  const { values, positionals } = parsed;
  if (values.apply)
    throw new CreateUsageError(
      "--apply is not available yet: this Lazurio only plans a founding.",
    );
  if (!values.plan)
    throw new CreateUsageError("Name --plan: this Lazurio only plans.");
  if (positionals.length !== 1)
    throw new CreateUsageError("Name exactly one GitHub login.");
  for (const option of ["source", "template"] as const)
    if (typeof values[option] !== "string")
      throw new CreateUsageError(`--${option} is required.`);
  if (
    values.expect !== undefined &&
    !/^sha256:[0-9a-f]{64}$/.test(values.expect as string)
  )
    throw new CreateUsageError("--expect takes a digest sha256:<64 hex>.");
  const path = (value: unknown) =>
    isAbsolute(value as string) ? (value as string) : resolve(value as string);
  const answer = await runOrganizationCreatePlan({
    login: positionals[0] as string,
    source: path(values.source),
    template: path(values.template),
    ...(values.observed === undefined
      ? {}
      : { observed: path(values.observed) }),
    ...(values.expect === undefined ? {} : { expect: values.expect as string }),
  });
  return {
    code: organizationCreateExitCode(answer),
    text: values.json
      ? JSON.stringify(answer, null, 2)
      : formatOrganizationCreate(answer),
  };
}
