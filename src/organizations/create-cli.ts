import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ContentGit } from "../content/git";
import type { ContentGitHub } from "../content/github";
import { contentLockDirectory, processGitHubHost } from "../content/host";
import { githubLoginPattern } from "../content/model";
import { createMarketplaceRegistry } from "../launchpad/marketplace-registry";
import { shellWord } from "../modules/module-create";
import { type CliContext, installBase, operatorFolder } from "../update/cli";
import { shown } from "./cli";
import {
  applyOrganizationFounding,
  type FoundingApplied,
  type FoundingApplyHost,
} from "./founding-apply";
import {
  type FoundingAnswer,
  FoundingStop,
  organizationPorts,
  planOrganizationFounding,
} from "./founding-plan";

export const createHelp = `organization create <GitHub login> --name <name> (--plan | --apply --confirm <digest>) [--team <name>] [--ports <first port>] [--template-version <version>] [--folder <absolute Folder>] [--json]
  Founds a new Organization on GitHub (LZD-0045 Z1,
  docs/organization-founding.md). --plan shows what would be created and
  creates nothing: the root <login>/<login>_GEN4 file by file, the standard
  repositories with the exact release of each template, the Teams and their
  access, the settings, the rules of the root's main, and the steps only an
  Owner or a person can do. GitHub is read live. --apply creates exactly the
  plan whose digest a person read and confirmed, as an active Owner; an agent
  never runs it on its own. It writes only what is missing and reads
  everything back, so an interrupted run goes on when the same command runs
  again. --team is the default Team (default: Workspace); --ports the first of
  the Organization's ${organizationPorts.size} ports (default: the first range no Organization of
  this Environment uses); --template-version a published release of the root
  template (default: the latest). A GitHub Organization that holds a
  repository or a Team no founding created is refused, never taken over
  (decision 0254). What GitHub does not say or this account may not see is
  reported as unknown, never as absent. The same input and state give the same
  digest.
  Exit status: 0 planned or founded, 1 unknown or stopped on the way, 2
  refused with nothing written, or usage.`;

export class CreateUsageError extends Error {}

const usage = (message: string) => new CreateUsageError(message);

type Stopped = Readonly<{
  kind: "organization-create-stopped";
  status: FoundingStop["status"];
  code: string;
  message: string;
}>;

function parse(args: string[]) {
  let parsed: ReturnType<typeof parseCreate>;
  try {
    parsed = parseCreate(args);
  } catch (error) {
    throw usage((error as Error).message);
  }
  const { values, positionals } = parsed;
  const [login] = positionals;
  if (
    login === undefined ||
    positionals.length > 1 ||
    !githubLoginPattern.test(login)
  )
    throw usage("Name the Organization by its GitHub login.");
  if ((values.plan === true) === (values.apply === true))
    throw usage("Choose --plan or --apply.");
  if ((values.apply === true) !== (values.confirm !== undefined))
    throw usage(
      "--apply takes --confirm with the digest of the plan a person read and confirmed.",
    );
  if (
    values.confirm !== undefined &&
    !/^sha256:[0-9a-f]{64}$/.test(values.confirm)
  )
    throw usage("--confirm is the digest --plan printed (sha256:…).");
  const name = values.name;
  if (
    name === undefined ||
    name.trim() !== name ||
    !/^[^\p{C}[\]<>]{1,100}$/u.test(name)
  )
    throw usage(
      "--name is the Organization's name: one line of at most 100 characters, without brackets.",
    );
  if (values.ports !== undefined && !/^[1-9]\d{3,4}$/.test(values.ports))
    throw usage("--ports is the first port of the range.");
  if (
    values["template-version"] !== undefined &&
    !/^\d+\.\d+\.\d+$/.test(values["template-version"])
  )
    throw usage("--template-version is a version such as 1.2.3.");
  if (
    values.folder !== undefined &&
    (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder)
  )
    throw usage("--folder is an absolute path.");
  return {
    request: {
      login,
      name,
      team: values.team ?? "Workspace",
      firstPort: values.ports === undefined ? undefined : Number(values.ports),
      templateVersion: values["template-version"],
    },
    confirm: values.confirm,
    folder: values.folder,
    json: values.json === true,
  };
}

const parseCreate = (args: string[]) =>
  parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: {
      plan: { type: "boolean" },
      apply: { type: "boolean" },
      confirm: { type: "string" },
      name: { type: "string" },
      team: { type: "string" },
      ports: { type: "string" },
      "template-version": { type: "string" },
      folder: { type: "string" },
      json: { type: "boolean" },
    },
  });

const steps = (title: string, entries: readonly string[]) =>
  entries.length === 0
    ? []
    : ["", title, ...entries.map((entry, at) => `  ${at + 1}. ${entry}`)];

/** The command that carries the shown plan out, with every choice named. */
function applyCommand({ digest, plan }: FoundingAnswer): string {
  return [
    "lazurio organization create",
    plan.organization.login,
    "--apply --confirm",
    digest,
    "--name",
    shellWord(plan.organization.name),
    "--team",
    shellWord(plan.teams[0]?.name ?? ""),
    "--ports",
    plan.ports.start,
    "--template-version",
    plan.repositories[0]?.template?.version,
  ].join(" ");
}

export function renderFounding(answer: FoundingAnswer): string {
  const { plan } = answer;
  const { organization, teams, ports, settings, rootRules } = plan;
  return [
    `Founding ${organization.name} (${organization.login}): plan only, nothing was created.`,
    answer.status === "waiting"
      ? `Waiting for an Owner: GitHub shows no account ${organization.login} yet.`
      : `GitHub Organization: id ${organization.id}, ${answer.begun ? "with a founding under way" : "empty"}, plan ${organization.githubPlan ?? "not named"}, Owners ${organization.owners?.join(", ")}`,
    "",
    "Repositories, all private:",
    ...plan.repositories.map(
      ({ repository, path, branch, template, stack, port }) =>
        `  ${repository} (${path === "." ? "root" : path}, ${branch})${
          template === null
            ? ": data, starts empty"
            : `: ${template.repository} ${template.tag} ${template.commit}, release verified on GitHub${stack === null ? "" : `, stack ${stack}`}${port === null ? "" : `, port ${port}`}`
        }`,
    ),
    "  infra is not among them: Lazurio Machines founds it.",
    "",
    "Teams, each with its access to every repository above, both without members:",
    ...teams.map(
      ({ name, slug, permission }) => `  ${name} (${slug}): ${permission}`,
    ),
    `Membership alone: access to no private repository`,
    `Ports: ${ports.start}-${ports.end}, free among the Organizations of this Environment. Other Environments are not seen: change the range with --ports if one of them uses it.`,
    `Settings of every repository: ${Object.entries(settings)
      .map(([key, value]) => `${key} ${value}`)
      .join(", ")}`,
    `Rules of the root's main: ${
      rootRules.enforced === false
        ? "none. GitHub Free has no branch rules for private repositories, so the agreement in AGENTS.md holds and whoever may write can bypass it (decision 0232)."
        : `a pull request with one approval of a code owner, dismissed by a new push, resolved conversations, no force push and no deletion.${rootRules.enforced === null ? " Not on GitHub Free, which has no branch rules for private repositories (decision 0232)." : ""}`
    }`,
    "Rules of the Applications' main: none, an Organization Admin locks a Module later (decision 0232).",
    "",
    "Files of the root (--json has their contents), which pass lazurio organization check:",
    ...plan.files.map(({ path }) => `  ${path}`),
    "  lazurio.organization.json also gets the ids of the Organization and of the root repository, which GitHub assigns at the founding.",
    ...steps("Steps of an Owner:", answer.ownerSteps),
    ...steps("A person writes:", answer.personSteps),
    "",
    `Digest: ${answer.digest}`,
    ...(answer.status === "waiting"
      ? []
      : [
          "Only an Owner decides to create this. Once they have read and confirmed it:",
          `  ${applyCommand(answer)}`,
        ]),
  ]
    .map((line) => shown(line))
    .join("\n");
}

export function renderApplied(answer: FoundingApplied): string {
  const { stopped } = answer;
  const part = (title: string, entries: readonly string[]) =>
    entries.length === 0
      ? []
      : ["", title, ...entries.map((entry) => `  ${entry}`)];
  return [
    stopped === undefined
      ? "Founded. Everything was read back from GitHub."
      : `Stopped at: ${stopped.part}\n  ${stopped.reason}\nNothing was deleted. Once the reason is gone, run the same command again: it goes on from here.`,
    ...part("Created:", answer.created),
    ...part("There already from an earlier run:", answer.kept),
    ...part("This Organization goes without:", answer.without),
    ...steps("Left for people:", answer.left),
  ]
    .flatMap((line) => line.split("\n"))
    .map((line) => shown(line))
    .join("\n");
}

const processHost = (context: CliContext): FoundingApplyHost => ({
  ...(processGitHubHost({
    env: context.env,
    platform: context.platform,
  }) as Readonly<{
    github: Required<ContentGitHub>;
    git: ContentGit;
  }>),
  lockDirectory: contentLockDirectory(installBase(context, undefined)),
  offers: () =>
    createMarketplaceRegistry({
      fetch: (url, init) => fetch(url, init),
      cacheFile: null,
    }).read(),
});

export async function runOrganizationCreateCommand(
  args: string[],
  context: CliContext,
  // Test seam: gh and the Marketplace registry of this process.
  host: FoundingApplyHost = processHost(context),
): Promise<Readonly<{ code: number; text: string }>> {
  const { request, confirm, folder: given, json } = parse(args);
  let result: FoundingAnswer | FoundingApplied | Stopped;
  try {
    const folder = given ?? (await operatorFolder(context));
    if (folder === undefined)
      throw new FoundingStop(
        "unknown",
        "folder-unknown",
        "No Folder is known, so neither are the ports its Organizations use: name it with --folder <absolute Folder>.",
      );
    result =
      confirm === undefined
        ? await planOrganizationFounding({ ...request, folder }, host)
        : await applyOrganizationFounding(
            { ...request, folder },
            confirm,
            host,
          );
  } catch (error) {
    if (!(error instanceof FoundingStop)) throw error;
    const { status, code, message } = error;
    result = { kind: "organization-create-stopped", status, code, message };
  }
  const answered = (code: number, text: string) => ({
    code,
    text: json ? JSON.stringify(result) : text,
  });
  switch (result.kind) {
    case "organization-create-plan":
      return answered(0, renderFounding(result));
    case "organization-create-applied":
      return answered(
        result.status === "founded" ? 0 : 1,
        renderApplied(result),
      );
    default:
      return answered(
        result.status === "unknown" ? 1 : 2,
        `${confirm === undefined ? "No plan" : "Nothing founded"}, ${result.status} (${result.code}): ${shown(result.message)}\nNothing was created.`,
      );
  }
}
