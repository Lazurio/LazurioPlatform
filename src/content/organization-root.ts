import { join } from "node:path";
import { parseCanonicalOrganization } from "../organizations/canonical-manifest";
import type { Catalog } from "../organizations/catalog";
import { readOrganizationDocuments } from "../organizations/read-documents";
import type { ContentGit } from "./git";
import type { ContentGitHub, GitHubRepository } from "./github";
import { type RootPin, repositoryPattern, sameRepository } from "./model";

// Where an Organization's ROOT repository is, for a GitHub login (Matěj,
// 2026-10-05; root decision 0188): a name is never trusted, it is only a
// candidate, accepted after the repository declares itself the root. A
// repository declares itself the root of `login` when its own
// `lazurio.organization.json`, on its default branch as this Environment's
// gh reads it, is an Organization (not a template) whose
// `organization.forge_binding.locator` is `login` and whose
// `root_repository.locator` names exactly that repository. The install
// verifies the cloned commit once more before publishing it.
//
// The sources, in this order:
// - `explicit`: the operator named it (the CLI's `--root`);
// - `dashboard`: the Organization record of the Dashboard, fed by the
//   Organization's Lazurio for GitHub app installation: the TARGET source,
//   not wired yet (`dashboard` stays undefined until it is);
// - `name-candidate`: `<login>/<login>_GEN4`, then `<login>/<login>_GEN3`
//   (`rootNameCandidates`): the GEN4 root first, the GEN3 root it replaces
//   after (LZD-0041 G1). Each is accepted only when it declares itself the
//   root, so a GEN4 repository whose data still name GEN3 is passed over;
// - `scan`: the Organization's repositories this account can read, the one
//   that declares itself the root.
// A named source (`explicit`, `dashboard`) is authoritative about WHICH
// repository: when it does not declare itself the root, resolution fails
// (`root-declaration-mismatch`) instead of trying another. A discovery source
// that finds nothing passes to the next. The interim pair name-candidate and
// scan goes when the Dashboard source is wired; the verification stays. A
// public Environment, which has no GitHub identity, asks GitHub nothing
// before the clone (`resolveAnonymousRoot`).

/** The name candidates of `login`'s root, in the order they are tried: the
 * GEN4 root first, the GEN3 root it replaces after (LZD-0041 G1). */
export function rootNameCandidates(login: string): readonly string[] {
  return Object.freeze([`${login}/${login}_GEN4`, `${login}/${login}_GEN3`]);
}

export const rootSources = [
  "explicit",
  "dashboard",
  "name-candidate",
  "scan",
] as const;
export type RootSource = (typeof rootSources)[number];

/** How many repositories a scan reads at most, and at once. */
const scanLimit = 1_000;
const scanConcurrency = 8;

/** Immutable decimal IDs from a verified canonical binding. */
export type RootIds = Readonly<{
  organizationId: string;
  repositoryId: string;
}>;

export function matchesIds(ids: RootIds, live: GitHubRepository | null) {
  return (
    live !== null &&
    live.owner.kind === "Organization" &&
    live.databaseId !== undefined &&
    ids.organizationId === String(live.owner.databaseId) &&
    ids.repositoryId === String(live.databaseId)
  );
}

export type RootResolution =
  | Readonly<{
      kind: "present";
      /** The Organization root in the Folder. */
      directory: string;
      /** Its directory name under `organizations/`. */
      name: string;
      /** The catalog's slug of the Organization. */
      slug: string | null;
      /** `<owner>/<name>` of its `origin`, when it is a checkout of one. */
      repository: string | null;
    }>
  | Readonly<{
      kind: "resolved";
      source: RootSource;
      snapshot?: string;
      ids?: RootIds;
      repository: string;
      /** A public Environment's further name candidates, tried in order when
       * the clone of `repository` fails or does not declare itself the root
       * (it cannot read a declaration before the clone). */
      alternatives?: readonly string[];
    }>
  | Readonly<{ kind: "ambiguous-in-folder"; directories: readonly string[] }>
  | Readonly<{
      kind: "failed";
      code:
        | "root-owner-mismatch"
        | "root-declaration-mismatch"
        | "root-not-found"
        | "root-ambiguous"
        | "github-unavailable";
      detail: string;
      /** For `root-ambiguous`: every repository that declares itself. */
      candidates?: readonly string[];
    }>;

type RootDeclaration = Readonly<{ repository: string; ids?: RootIds }>;

/** Read only a canonical document already validated by the manifest parser.
 * It guarantees that the two bindings are verified together or neither is. */
export function canonicalRoot(
  canonical: ReturnType<typeof parseCanonicalOrganization>,
): RootDeclaration | null {
  if (canonical.kind !== "organization" || !canonical.root_repository)
    return null;
  const root = canonical.root_repository as Record<string, string>;
  const organization = canonical.organization as {
    forge_binding: Record<string, string>;
  };
  const repository = root.locator as string;
  return root.binding_state === "verified"
    ? {
        repository,
        ids: {
          organizationId: organization.forge_binding.organization_id as string,
          repositoryId: root.repository_id as string,
        },
      }
    : { repository };
}

// A converted root keeps its name during an Organization rename. Only the
// owner can differ, and only after GitHub has proved both coordinates.
export type VerifiedRoot = RootPin &
  Readonly<{
    origin: string;
    declared: string;
  }>;

export function pinnedDeclaration(document: unknown, pin: RootPin) {
  try {
    const declaration = canonicalRoot(parseCanonicalOrganization(document));
    if (
      declaration?.ids?.organizationId === pin.organizationId &&
      declaration.ids.repositoryId === pin.repositoryId
    )
      return declaration.repository;
  } catch {}
  return null;
}

export function matchesPin(document: unknown, pin: VerifiedRoot) {
  const repository = pinnedDeclaration(document, pin);
  // A commit can retain the checkout's verified declaration while the
  // handover leads, or introduce the live name while the handover lags.
  return (
    repository !== null &&
    (sameRepository(repository, pin.repository) ||
      sameRepository(repository, pin.declared))
  );
}

/** No git-only or anonymous proof is sufficient for a converted binding. */
export async function verifyHeldRoot(
  directory: string,
  pin: RootPin,
  git: ContentGit,
  github: ContentGitHub | null,
): Promise<VerifiedRoot | "unverified" | "foreign"> {
  if (!github) return "unverified";
  const documents = await readOrganizationDocuments(directory).catch(
    () => null,
  );
  if (
    documents?.kind !== "documents-observed" ||
    documents.canonical.kind !== "present"
  )
    return "foreign";
  const declared = pinnedDeclaration(documents.canonical.value, pin);
  if (!declared) return "foreign";
  const observed = await git.inspect(directory).catch(() => null);
  if (observed?.kind !== "checkout") return "unverified";
  const origin = observed.repository;
  const name = pin.repository.split("/")[1] as string;
  const coordinates = new Set(
    [pin.repository, declared, origin].map((value) => value.toLowerCase()),
  );
  let current: string | undefined;
  for (const coordinate of coordinates) {
    const [owner, repo] = coordinate.split("/") as [string, string];
    if (repo !== name.toLowerCase()) return "foreign";
    const answer = await github.repository(owner, name).catch(() => null);
    if (answer?.kind !== "observed" || !answer.repository.readable)
      return "unverified";
    const live = answer.repository;
    if (
      !matchesIds(pin, live) ||
      !sameRepository(live.fullName, `${live.owner.login}/${name}`) ||
      (current !== undefined && !sameRepository(current, live.fullName))
    )
      return "foreign";
    if (current === undefined) {
      current = live.fullName;
      // When all three still use the old login, also verify the redirect
      // destination directly before allowing it to become the new origin.
      coordinates.add(current.toLowerCase());
    }
  }
  return current
    ? { ...pin, repository: current, origin, declared }
    : "unverified";
}

function declaration(document: unknown, login: string, repository: string) {
  try {
    const root = canonicalRoot(parseCanonicalOrganization(document));
    // The parser already requires the root's owner and forge login to agree.
    return root &&
      namesRootOf(root.repository, login) &&
      sameRepository(root.repository, repository)
      ? root
      : null;
  } catch {
    return null;
  }
}

export function declaresRoot(
  document: unknown,
  login: string,
  repository: string,
): boolean {
  return declaration(document, login, repository) !== null;
}

const failed = (
  code: Extract<RootResolution, { kind: "failed" }>["code"],
  detail: string,
  candidates?: readonly string[],
): RootResolution =>
  Object.freeze({
    kind: "failed",
    code,
    detail,
    ...(candidates === undefined ? {} : { candidates }),
  });

/** Whether a named root is `<owner>/<repository>` of `login`. */
const namesRootOf = (repository: string, login: string) =>
  repositoryPattern.test(repository) &&
  repository.split("/")[0]?.toLowerCase() === login.toLowerCase();

const namedElsewhere = (login: string) =>
  failed(
    "root-owner-mismatch",
    `the named root must be <owner>/<repository> of ${login}`,
  );

type RootInput = Readonly<{
  folder: string;
  login: string;
  catalog: Catalog;
  git: ContentGit;
  root?: string | undefined;
}>;

/** The root of `login` the Folder already holds, the ambiguity of more than
 * one, or null when it holds none. */
async function heldRoot(input: RootInput): Promise<RootResolution | null> {
  const lower = input.login.toLowerCase();
  const held = input.catalog.organizations.filter(
    (entry) => entry.forgeLogin?.toLowerCase() === lower,
  );
  if (held.length > 1)
    return Object.freeze({
      kind: "ambiguous-in-folder",
      directories: Object.freeze(held.map((entry) => entry.directory)),
    });
  const [entry] = held;
  if (entry === undefined) return null;
  const directory = join(input.folder, "organizations", entry.directory);
  const observed = await input.git.inspect(directory);
  if (input.root !== undefined) {
    if (!namesRootOf(input.root, input.login))
      return namedElsewhere(input.login);
    if (
      observed.kind !== "checkout" ||
      !sameRepository(observed.repository, input.root)
    )
      return failed(
        "root-declaration-mismatch",
        "the existing checkout does not have the requested root as its origin; check its origin before retrying",
      );
  }
  return Object.freeze({
    kind: "present",
    directory,
    name: entry.directory,
    slug: entry.organization,
    repository: observed.kind === "checkout" ? observed.repository : null,
  });
}

/** The root of `login` on a public Environment (root decision 0204 point 5,
 * decision F55's addendum of 2026-10-17), which has no GitHub identity to
 * read a declaration with before the clone: the root the Folder holds, else
 * the operator's named root (`explicit`), else the name candidates
 * (`rootNameCandidates`: GEN4, then GEN3 as `alternatives`). Here `resolved`
 * is only the candidate: the install
 * verifies the clone's own declaration before it publishes it
 * (`root-declaration-mismatch`), as it does for every source, and a
 * repository anonymous Git cannot read fails its clone. No scan and no
 * Dashboard: a scan would read the Organization's listing and one
 * declaration per repository through GitHub's unauthenticated API, which
 * allows 60 requests an hour per address. Reads nothing of GitHub. */
export async function resolveAnonymousRoot(
  input: RootInput,
): Promise<RootResolution> {
  const held = await heldRoot(input);
  if (held !== null) return held;
  const { login } = input;
  if (input.root !== undefined)
    return namesRootOf(input.root, login)
      ? Object.freeze({
          kind: "resolved",
          source: "explicit",
          repository: input.root,
        })
      : namedElsewhere(login);
  const [first, ...alternatives] = rootNameCandidates(login) as [
    string,
    ...string[],
  ];
  return Object.freeze({
    kind: "resolved",
    source: "name-candidate",
    repository: first,
    alternatives: Object.freeze(alternatives),
  });
}

type Verdict = RootDeclaration | "does-not-declare" | "unavailable";

async function verdict(
  github: Pick<ContentGitHub, "declaration">,
  login: string,
  repository: string,
): Promise<Verdict> {
  const [owner, name] = repository.split("/") as [string, string];
  const answer = await github.declaration(owner, name);
  if (answer.kind === "unavailable") return "unavailable";
  const declared =
    answer.kind === "file"
      ? declaration(answer.value, login, repository)
      : null;
  return declared ? { ...declared, repository } : "does-not-declare";
}

/** The root repository of the Organization bound to GitHub `login` (see
 * the module comment). `root` is the operator's explicit
 * `<owner>/<repository>`; `dashboard` the Dashboard's answer, once wired. */
export async function resolveOrganizationRootRepository(
  input: Readonly<{
    folder: string;
    login: string;
    catalog: Catalog;
    git: ContentGit;
    github: ContentGitHub;
    root?: string | undefined;
    dashboard?: (() => Promise<string | null>) | undefined;
  }>,
): Promise<RootResolution> {
  const { login, github } = input;
  // An Organization the Folder already holds is its own root.
  const held = await heldRoot(input);
  if (held !== null) return held;
  const unavailable = () =>
    failed(
      "github-unavailable",
      "GitHub did not answer while the root repository was looked up",
    );

  // Named sources: authoritative about which repository, still verified.
  const named: [RootSource, () => Promise<string | null>][] = [
    ["explicit", async () => input.root ?? null],
    ["dashboard", input.dashboard ?? (async () => null)],
  ];
  for (const [source, ask] of named) {
    const repository = await ask();
    if (repository === null) continue;
    if (!namesRootOf(repository, login)) return namedElsewhere(login);
    const answer = await verdict(github, login, repository);
    if (answer === "unavailable") return unavailable();
    if (answer === "does-not-declare")
      return failed(
        "root-declaration-mismatch",
        `${repository} does not declare itself the root of ${login} in its lazurio.organization.json`,
      );
    return Object.freeze({ kind: "resolved", source, ...answer });
  }

  // The name candidates, GEN4 before GEN3: the first that declares itself.
  const candidates = rootNameCandidates(login);
  for (const candidate of candidates) {
    const byName = await verdict(github, login, candidate);
    if (byName === "unavailable") return unavailable();
    if (typeof byName === "object")
      return Object.freeze({
        kind: "resolved",
        source: "name-candidate",
        ...byName,
      });
  }

  return scanPublishedRoots(github, login, { alreadyChecked: candidates });
}

// An assigned sync without a handover pin needs the complete, unique
// published answer. In that case skip no names and refuse partial scans.
// Installation keeps its original candidate order and fallback semantics.
export async function scanPublishedRoots(
  github: Pick<
    ContentGitHub,
    "declaration" | "organizationRepositories" | "declarationSnapshot"
  >,
  login: string,
  mode:
    | { alreadyChecked: readonly string[] }
    | { selected: string; previous: string | null },
): Promise<RootResolution> {
  const lower = login.toLowerCase();
  const alreadyChecked =
    "alreadyChecked" in mode ? mode.alreadyChecked : undefined;
  const candidates = alreadyChecked ?? [];
  const unavailable = () =>
    failed(
      "github-unavailable",
      "GitHub did not answer while the root repository was looked up",
    );
  // The scan of what this account can read in the Organization.
  const listed = await github.organizationRepositories(login);
  if (listed === "unavailable") return unavailable();
  if (
    !alreadyChecked &&
    (listed.length > scanLimit ||
      listed.some((name) => !namesRootOf(name, login)))
  )
    return unavailable();
  let repositories = listed
    .filter(
      (repository) =>
        repository.split("/")[0]?.toLowerCase() === lower &&
        !candidates.some((candidate) => sameRepository(repository, candidate)),
    )
    .slice(0, scanLimit);
  // A prior full scan is reusable only for the identical competing
  // repositories at the identical published commits. Always read the root.
  let snapshot: string | null = null;
  let reused = false;
  const competing =
    "selected" in mode
      ? repositories
          .filter((name) => !sameRepository(name, mode.selected))
          .sort()
      : [];
  const observe = async () =>
    github.declarationSnapshot?.(competing).catch(() => null) ?? null;
  if ("selected" in mode) {
    const target = repositories.filter((name) =>
      sameRepository(name, mode.selected),
    );
    if (target.length !== 1) return unavailable();
    snapshot = await observe();
    reused = snapshot !== null && snapshot === mode.previous;
    if (reused) repositories = target;
  }
  const matches: RootDeclaration[] = [];
  let unanswered = false;
  for (let start = 0; start < repositories.length; start += scanConcurrency) {
    const batch = repositories.slice(start, start + scanConcurrency);
    const answers = await Promise.all(
      batch.map((repository) => verdict(github, login, repository)),
    );
    answers.forEach((answer) => {
      if (typeof answer === "object") matches.push(answer);
      if (answer === "unavailable") unanswered = true;
    });
    if (!alreadyChecked && unanswered) return unavailable();
  }
  if (matches.length > 1) {
    const names = matches.map((match) => match.repository);
    return failed(
      "root-ambiguous",
      `more than one repository of ${login} declares itself the root: ${names.join(", ")}`,
      Object.freeze(names),
    );
  }
  if (snapshot && !reused && (await observe()) !== snapshot)
    return unavailable();
  const [match] = matches;
  if (match !== undefined)
    return Object.freeze({
      kind: "resolved",
      source: "scan",
      ...(snapshot ? { snapshot } : {}),
      ...match,
    });
  // A repository GitHub did not answer for might be the root: not "none".
  if (unanswered) return unavailable();
  return failed(
    "root-not-found",
    `no repository of ${login} this account can read declares itself the root (${candidates.join(" and ")} included)`,
  );
}
