import type { PresetName } from "../folder/presets";
import type { ToolsEnvironment } from "../tools/overview";
import { askGitHub, githubLogin, ownerCheck } from "./organization-owner";

// What this Environment's GitHub identity may do in a repository of an
// Organization: maintain a module's (decision 0185 S15, issue #151): GitHub's own, live answer, read
// with the Environment's `gh` the same way as the Organization Owner check
// (`gh api repos/<owner>/<repo>`: `permissions.maintain`; GitHub's `admin`
// on the repository has it too), or write into the Organization's root
// repository, where its skills live (decision 0249, point 11:
// `permissions.push`). The first decides only whether a tile's menu
// offers "Přístup k modulu" to a Module Maintainer, which leads to the Organization's
// Dashboard, the second whether Settings offer to change a skill or to suggest
// a change; neither grants anything, and the Dashboard and GitHub decide again
// with their own live read. A Team Environment acts under the Team's brokered identity, never
// a person's role, and gets no answer without a call, as with the
// Organization Owner check. A repository outside its own Organization is no: its Teams
// are not the Organization's to switch. Every failure is no (fail closed). An
// answer is kept a few minutes per repository, and one question per
// repository is asked at a time.

const repositoryName = /^[A-Za-z0-9_.-]{1,100}$/;

/** The owner and name of a github.com repository page
 * (`https://github.com/<owner>/<name>`, as the catalog records it), or null. */
export function githubRepositoryOf(
  page: string | undefined,
): Readonly<{ owner: string; name: string }> | null {
  if (page === undefined) return null;
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(page);
  const owner = match?.[1];
  const name = match?.[2];
  if (
    owner === undefined ||
    name === undefined ||
    !githubLogin.test(owner) ||
    !repositoryName.test(name) ||
    /^\.+$/.test(name)
  )
    return null;
  return { owner, name };
}

type Permissions = Readonly<{ maintain: boolean; push: boolean }>;
const none: Permissions = Object.freeze({ maintain: false, push: false });

/** What a repository answer of the GitHub API permits. */
export function permissionsOf(stdout: string): Permissions {
  try {
    const { permissions } = JSON.parse(stdout) as {
      permissions?: Readonly<Record<string, unknown>>;
    };
    return {
      maintain: permissions?.maintain === true,
      push: permissions?.push === true,
    };
  } catch {
    return none;
  }
}

/** A repository of an Organization as this Launchpad knows it. */
type Asked = Readonly<{
  /** The GitHub login the Organization is bound to. */
  organization: string | undefined;
  /** The repository's page on github.com. */
  page: string | undefined;
  preset: PresetName;
}>;

export function createRepositoryCheck(
  environment: ToolsEnvironment,
  now: () => number = Date.now,
) {
  const answers = new Map<
    string,
    Readonly<{ permissions: Permissions; until: number }>
  >();
  const asking = new Map<string, Promise<Permissions>>();

  async function permissions(asked: Asked): Promise<Permissions> {
    const { organization } = asked;
    const repository = githubRepositoryOf(asked.page);
    if (
      organization === undefined ||
      !githubLogin.test(organization) ||
      repository === null ||
      repository.owner.toLowerCase() !== organization.toLowerCase() ||
      asked.preset === "hosted-organization-team"
    )
      return none;
    const key = `${repository.owner}/${repository.name}`.toLowerCase();
    const known = answers.get(key);
    if (known !== undefined && known.until > now()) return known.permissions;
    const pending = asking.get(key);
    if (pending !== undefined) return pending;
    const question = askGitHub(
      environment,
      `repos/${repository.owner}/${repository.name}`,
    )
      .then((stdout) => (stdout === null ? none : permissionsOf(stdout)))
      .then((permissions) => {
        answers.set(key, { permissions, until: now() + ownerCheck.cacheMs });
        return permissions;
      })
      .finally(() => asking.delete(key));
    asking.set(key, question);
    return question;
  }

  return {
    maintain: async (asked: Asked) => (await permissions(asked)).maintain,
    write: async (asked: Asked) => (await permissions(asked)).push,
  };
}
