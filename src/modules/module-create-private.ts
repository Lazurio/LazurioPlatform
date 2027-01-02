import { join } from "node:path";
import type { ContentGitHub } from "../content/github";
import { matchesIds, scanPublishedRoots } from "../content/organization-root";
import { organizationDocumentFiles } from "../organizations/read-documents";
import { readCheckoutFileBytes } from "../providers/owned-json";

// An Application of its creator alone (`module create <Organization>/<slug>
// --private`; root decision 0254, "Member creation"; Lazurio/
// LazurioPlatform#675): who may found one, and the check that a new
// repository reaches nobody but its creator and the Organization's Owners.
// Pure but for the reads of the GitHub passed in.

/** The member of `governance` in `lazurio.organization.json` with which an
 * Organization lets its Members found private Applications. It is in
 * `governance`, not in `settings`: earlier releases keep an unknown member
 * of `governance` as authored, while one unknown key makes them drop the
 * whole of `settings` (decision F45). */
export const memberApplicationsKey = "member_applications";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** How a Member founds a private Application: `private`, with their own
 * right to create repositories; `service`, in the Organization's overview,
 * whose service creates them (`module-create-service.ts`). */
export type MemberFounding = "private" | "service";

/** What `declaration`, the root's `lazurio.organization.json`, turns on for
 * Members. Anything else, a value of a later release too, leaves it off. */
function memberFounding(declaration: unknown): MemberFounding | false {
  if (!isRecord(declaration) || !isRecord(declaration.governance)) return false;
  const value = declaration.governance[memberApplicationsKey];
  return value === "private" || value === "service" ? value : false;
}

/** Whether the Organization root checked out at `root` says that Members may
 * found private Applications. Only for what is offered to a person: the
 * checkout may be old or changed, and the command asks GitHub
 * (`membersMayFound`). Anything unreadable offers nothing. */
export async function checkoutOffersFounding(root: string): Promise<boolean> {
  try {
    const bytes = await readCheckoutFileBytes(
      join(root, organizationDocumentFiles.canonical),
    );
    return (
      memberFounding(JSON.parse(new TextDecoder().decode(bytes))) !== false
    );
  } catch {
    return false;
  }
}

/**
 * Whether and how `organization` lets its Members found private Applications,
 * by its root on GitHub. Which repository that root is cannot come from the person
 * asking: neither from their checkout nor from one repository's own word,
 * since a Member who may create repositories could make one that declares
 * itself the root. So the root is the only one among all of the
 * Organization's repositories this account can read (`scanPublishedRoots`:
 * two, or a list that is not whole, are no root), it records its ids and
 * they are GitHub's, and GitHub names a permission of the person asking on
 * it that is not admin. What GitHub does not say proves nothing, so then the
 * switch counts as off. `expected`, the checkout's locator, must be among
 * the repositories and decides nothing else.
 */
export async function membersMayFound(
  github: Pick<
    ContentGitHub,
    | "declaration"
    | "organizationRepositories"
    | "declarationSnapshot"
    | "repository"
  >,
  organization: string,
  expected: string,
): Promise<MemberFounding | false | "unavailable"> {
  const root = await scanPublishedRoots(github, organization, {
    selected: expected,
    previous: null,
  });
  if (root.kind === "failed" && root.code === "github-unavailable")
    return "unavailable";
  if (root.kind !== "resolved") return false;
  const [owner, name] = root.repository.split("/") as [string, string];
  const [live, declared] = await Promise.all([
    github.repository(owner, name),
    github.declaration(owner, name),
  ]);
  if (live.kind === "unavailable" || declared.kind === "unavailable")
    return "unavailable";
  if (live.kind !== "observed") return false;
  const { permission } = live.repository;
  return permission !== null &&
    permission !== "admin" &&
    root.ids !== undefined &&
    matchesIds(root.ids, live.repository) &&
    declared.kind === "file"
    ? memberFounding(declared.value)
    : false;
}

export type CreatorAccess =
  | Readonly<{ kind: "creator-only"; owners: readonly string[] }>
  /** Someone else reaches it: accounts and Teams, as GitHub names them. */
  | Readonly<{ kind: "others"; who: readonly string[] }>
  | Readonly<{ kind: "unverified"; detail: string }>;

/** GitHub's page size; a full page may hide another, so it proves nothing. */
const page = 100;

const names = (value: unknown, key: "login" | "slug"): string[] | null => {
  if (!Array.isArray(value) || value.length >= page) return null;
  const found = value.map((item) => (isRecord(item) ? item[key] : undefined));
  return found.every((name): name is string => typeof name === "string")
    ? found
    : null;
};

/**
 * Who reaches `fullName`, by GitHub's effective list (`affiliation=all`: the
 * Organization's base permission, Teams, direct grants and outside
 * collaborators). `creator-only` needs the whole proof: no Team, nobody
 * besides `creator` and the Owners, and all of them listed, since an Owner
 * always reaches the repository and a list without one is not the whole
 * list. GitHub Apps are in none of these lists. GitHub names the Teams only to
 * an admin of the repository: with `teams: false`, for a founder the
 * overview's service let in, they are not asked, and only their people count.
 */
export async function creatorAccess(
  github: Pick<ContentGitHub, "read" | "owners">,
  fullName: string,
  organization: string,
  creator: string,
  options: Readonly<{ teams: boolean }> = { teams: true },
): Promise<CreatorAccess> {
  const unverified = (detail: string): CreatorAccess => ({
    kind: "unverified",
    detail,
  });
  if (github.read === undefined || github.owners === undefined)
    return unverified("this sign-in cannot ask GitHub");
  const [people, teams, owners] = await Promise.all([
    github.read(
      `repos/${fullName}/collaborators?affiliation=all&per_page=${page}`,
    ),
    options.teams
      ? github.read(`repos/${fullName}/teams?per_page=${page}`)
      : ({ kind: "read", value: [] } as const),
    github.owners(organization),
  ]);
  if (owners === "unavailable" || owners.length === 0)
    return unverified("GitHub did not list the Organization's Owners");
  const logins = people.kind === "read" ? names(people.value, "login") : null;
  if (logins === null)
    return unverified(
      "GitHub did not give the whole list of people with access",
    );
  const slugs = teams.kind === "read" ? names(teams.value, "slug") : null;
  if (slugs === null)
    return unverified(
      "GitHub did not give the whole list of Teams with access",
    );
  const lower = (list: readonly string[]) =>
    new Set(list.map((name) => name.toLowerCase()));
  const expected = lower([creator, ...owners]);
  const who = [
    ...logins.filter((login) => !expected.has(login.toLowerCase())),
    ...slugs.map((slug) => `the Team ${slug}`),
  ];
  if (who.length > 0) return { kind: "others", who: Object.freeze(who) };
  const listed = lower(logins);
  const absent = [creator, ...owners].filter(
    (login) => !listed.has(login.toLowerCase()),
  );
  if (absent.length > 0)
    return unverified(
      `GitHub's list of people with access lacks ${absent.join(", ")}, so it is not the whole list`,
    );
  return { kind: "creator-only", owners };
}
