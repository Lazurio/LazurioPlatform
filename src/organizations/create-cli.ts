import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ContentGitHub } from "../content/github";
import { processGitHubHost } from "../content/host";
import { githubLoginPattern } from "../content/model";
import { createMarketplaceRegistry } from "../launchpad/marketplace-registry";
import { type CliContext, operatorFolder } from "../update/cli";
import { shown } from "./cli";
import {
  type FoundingAnswer,
  type FoundingHost,
  FoundingStop,
  organizationPorts,
  planOrganizationFounding,
} from "./founding-plan";

export const createHelp = `organization create <GitHub login> --plan --name <name> [--team <name>] [--ports <first port>] [--template-version <version>] [--folder <absolute Folder>] [--json]
  What founding a new Organization would create on GitHub (LZD-0045 Z1,
  docs/organization-founding.md): the root <login>/<login>_GEN4 file by file,
  the standard repositories with the exact release of each template, the Team
  and its access, the settings, the rules of the root's main, and the steps
  only an Owner or a person can do. GitHub is read live, by GET only, and
  nothing is created there. --team is the default Team (default: Workspace);
  --ports the first of the Organization's ${organizationPorts.size} ports (default: the first range
  no Organization of this Environment uses); --template-version a published
  release of the root template (default: the latest). A GitHub Organization
  that already holds a repository or a Team is refused, never taken over
  (decision 0254). What GitHub does not say or this account may not see is
  reported as unknown, never as absent. The plan has a digest, the same for
  the same input and state. Creating is not available yet.
  Exit status: 0 planned, 1 unknown (no plan), 2 refused (no plan) or usage.`;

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
  if (values.plan !== true)
    throw usage("Only --plan is available: it shows and creates nothing.");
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
      name: { type: "string" },
      team: { type: "string" },
      ports: { type: "string" },
      "template-version": { type: "string" },
      folder: { type: "string" },
      json: { type: "boolean" },
    },
  });

export function renderFounding(answer: FoundingAnswer): string {
  const { plan } = answer;
  const { organization, team, ports, settings, rootBranch } = plan;
  const steps = (title: string, entries: readonly string[]) =>
    entries.length === 0
      ? []
      : ["", title, ...entries.map((entry, at) => `  ${at + 1}. ${entry}`)];
  return [
    `Founding ${organization.name} (${organization.login}): plan only, nothing was created.`,
    answer.status === "waiting"
      ? `Waiting for an Owner: GitHub shows no account ${organization.login} yet.`
      : `GitHub Organization: id ${organization.id}, empty, plan ${organization.githubPlan ?? "not named"}, Owners ${organization.owners?.join(", ")}`,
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
    `Team: ${team.name} (${team.slug}), ${plan.repositories[0]?.team.permission} on every repository above`,
    `Membership alone: access to no private repository`,
    `Ports: ${ports.start}-${ports.end}, free among the Organizations of this Environment. Other Environments are not seen: change the range with --ports if one of them uses it.`,
    `Settings of every repository: ${Object.entries(settings)
      .map(([key, value]) => `${key} ${value}`)
      .join(", ")}`,
    `Rules of the root's main: ${
      rootBranch.enforced === false
        ? "none. GitHub Free has no branch rules for private repositories, so the agreement in AGENTS.md holds and whoever may write can bypass it (decision 0232)."
        : `a pull request with one approval of a code owner, dismissed by a new push, resolved conversations, no force push and no deletion.${rootBranch.enforced === null ? " Not on GitHub Free, which has no branch rules for private repositories (decision 0232)." : ""}`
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
  ]
    .map((line) => shown(line))
    .join("\n");
}

const processHost = (context: CliContext): FoundingHost => ({
  github: processGitHubHost({ env: context.env, platform: context.platform })
    .github as Required<ContentGitHub>,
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
  host: FoundingHost = processHost(context),
): Promise<Readonly<{ code: number; text: string }>> {
  const { request, folder: given, json } = parse(args);
  let result: FoundingAnswer | Stopped;
  try {
    const folder = given ?? (await operatorFolder(context));
    if (folder === undefined)
      throw new FoundingStop(
        "unknown",
        "folder-unknown",
        "No Folder is known, so neither are the ports its Organizations use: name it with --folder <absolute Folder>.",
      );
    result = await planOrganizationFounding({ ...request, folder }, host);
  } catch (error) {
    if (!(error instanceof FoundingStop)) throw error;
    const { status, code, message } = error;
    result = { kind: "organization-create-stopped", status, code, message };
  }
  const stopped = result.kind === "organization-create-stopped";
  return {
    code: !stopped ? 0 : result.status === "unknown" ? 1 : 2,
    text: json
      ? JSON.stringify(result)
      : result.kind === "organization-create-stopped"
        ? `No plan, ${result.status} (${result.code}): ${shown(result.message)}\nNothing was created.`
        : renderFounding(result),
  };
}
