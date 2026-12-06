import { lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { ContentGit } from "../content/git";
import type { ContentGitHub } from "../content/github";
import { tryContentLock } from "../content/lock";
import { dataMountOf, provideRepository } from "../content/provide";
import { readOrganizationDocuments } from "../organizations/read-documents";
import { RequiredSlotRefused } from "./sibling-origins";
import {
  type StagingDataHost,
  type StagingDataRepository,
  verifiedStagingRepository,
} from "./staging-data";

// A module provides its own data (launchpad-parity B7): before its app is
// prepared or started, every repository database the Organization manifest
// declares directly below the module (`materialization:
// "repository_db_mount"`, `workspace/<module>/db` or `mission-control/db`) is
// required for it, as a slot of `required_module_slots` is. An absent one is
// cloned on its declared branch by the same function as content
// installation (`provideRepository`), as this Environment's own GitHub
// identity reads it, under the Folder's content lock; an empty directory at
// its place counts as absent. Any checkout already there is used as it is,
// whatever its origin or branch: it is never fetched, pulled, reset or
// rewritten, and never refuses the start. Nothing runs in the background, and
// an empty remote or a missing branch is never bootstrapped. Providing an
// absent one can fail, which refuses the start with its slot
// (`RequiredSlotRefused`): no access (`data-mount-denied`), something that is
// no checkout at the place (a non-empty directory, a file, a link), which
// stays untouched (`data-mount-occupied`), GitHub or the lock not answering
// now, retried at the next start (`data-mount-unavailable`), or a clone that
// failed (`data-mount-clone-failed`).
//
// A Personalspace module provides its data by the same rule (root decision
// 0261: one module concept, a fix reaches both). Its manifest is the
// Personalspace's `modules.manifest.json`, and a Personalspace without one
// declares no data mount, as before it had any. What only the Personalspace
// adds is custody (root decision 0091): a data repository it clones must be
// the holder's own, private one; any other is refused before anything is
// cloned (`data-mount-foreign`). A checkout already there is used as it is,
// as in an Organization.
//
// A module whose data were switched to the Environment's own branch for
// STAGING by the explicit step `lazurio module staging-data prepare` has a
// record of that step (`staging-data.ts`). Its `db/` is then verified against
// the record first, at every preparation and start: the checkout's real
// path, its `origin` (exactly the local copy), its branch (`env/…`) and the
// `data_repo` its `repository-db.yaml` names at HEAD. A verified one is used
// as it is and is never handed to the clone or to GitHub; one that fails
// refuses the start (`staging-data-unverified`, with the failed check) and
// nothing is changed: never a fallback to the production target. A module
// without a record is provided exactly as before.

const present = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** What provides a module's data: this Environment's GitHub and git and the
 * install base's content locks. Trusted composition, never request input. */
export type DataMountHost = Readonly<{
  github: ContentGitHub;
  git: ContentGit;
  lockDirectory: string;
  /** Where the modules prepared for STAGING over the Environment's own
   * branch are recorded (`stagingDataDirectory`). None: no module is. */
  staging?: StagingDataHost | undefined;
}>;

/** The data mounts the manifest of the module's space declares directly
 * below a module, as `dataMountOf` reads them: what its app reads beside its
 * own checkout (also the inputs of a static app's build, decision F58). The
 * space is an Organization root, or a Personalspace (`personalspace`), whose
 * missing manifest declares none. */
export async function moduleDataMounts(
  organizationDirectory: string,
  moduleDirectory: string,
  personalspace = false,
) {
  const module = relative(organizationDirectory, moduleDirectory)
    .split(sep)
    .join("/");
  const documents = await readOrganizationDocuments(organizationDirectory);
  if (
    personalspace &&
    documents.kind === "documents-observed" &&
    documents.modules.kind === "missing"
  )
    return [];
  if (
    documents.kind !== "documents-observed" ||
    documents.modules.kind !== "present"
  )
    throw new Error("Organization manifest unavailable");
  const slots = documents.modules.value.module_slots;
  return (Array.isArray(slots) ? slots : [])
    .map(dataMountOf)
    .filter((mount) => mount !== null && mount.parent === module);
}

export async function provideDataMounts(input: {
  /** The Folder, whose content lock a clone takes. */
  folder: string;
  organizationDirectory: string;
  moduleDirectory: string;
  host: DataMountHost;
  /** Whether this is a public Environment, where GitHub is not asked and a
   * clone is anonymous; read only when a data mount is to be cloned. */
  anonymous: () => Promise<boolean>;
  /** For a Personalspace module: the GitHub login of the Personalspace's
   * holder, whose own private repository each cloned data mount must be. */
  owner?: string;
}): Promise<void> {
  const mounts = await moduleDataMounts(
    input.organizationDirectory,
    input.moduleDirectory,
    input.owner !== undefined,
  );
  // Asked only when a mount is to be cloned.
  let anonymous: boolean | undefined;
  for (const mount of mounts) {
    if (mount === null) continue;
    // A module prepared for STAGING: its separated target, verified, or a
    // refusal; never the clone below.
    if (
      input.host.staging !== undefined &&
      input.owner === undefined &&
      (await verifiedStagingRepository({
        host: input.host.staging,
        folder: input.folder,
        mount,
        organizationDirectory: input.organizationDirectory,
      })) !== null
    )
      continue;
    // A checkout there, of any repository on any branch, starts as before.
    if (
      (
        await input.host.git.inspect(
          join(input.organizationDirectory, mount.path),
        )
      ).kind === "checkout"
    )
      continue;
    // A declared mount without a GitHub remote has nothing to clone from:
    // one that is there is left as it is, an absent one refuses the start.
    if (mount.repository === null) {
      if (await present(join(input.organizationDirectory, mount.path)))
        continue;
      throw new RequiredSlotRefused("data-mount-clone-failed", mount.path);
    }
    anonymous ??= await input.anonymous();
    // A Personalspace's clone uses the one answer of GitHub its custody was
    // checked on, never a second one.
    const github =
      input.owner === undefined
        ? anonymous
          ? "anonymous"
          : input.host.github
        : await ownPrivateRepository(
            input.host.github,
            mount.repository,
            mount.path,
            input.owner,
            anonymous,
          );
    const outcome = await provideRepository({
      root: input.organizationDirectory,
      path: mount.path,
      repository: mount.repository,
      branch: mount.branch,
      fillEmptyDirectory: true,
      anyCheckoutPresent: true,
      git: input.host.git,
      github,
      lock: () => tryContentLock(input.host.lockDirectory, input.folder),
    });
    switch (outcome.result) {
      case "materialized":
      case "present":
        continue;
      case "denied":
        throw new RequiredSlotRefused("data-mount-denied", mount.path);
      case "unavailable":
        throw new RequiredSlotRefused("data-mount-unavailable", mount.path);
      case "blocked":
        throw new RequiredSlotRefused("data-mount-occupied", mount.path);
      case "failed":
        throw new RequiredSlotRefused("data-mount-clone-failed", mount.path);
    }
  }
}

/** The data repository a started app of the module is told about
 * (`LAZURIO_RUNTIME_DATA_REPOSITORY`): the Environment's branch in its local
 * copy, only when the module was prepared for STAGING and its `db/` passes
 * the check now; null for a module nobody prepared. A failed check throws
 * `RequiredSlotRefused` (`staging-data-unverified`). */
export async function stagingDataRepository(input: {
  folder: string;
  organizationDirectory: string;
  moduleDirectory: string;
  staging: StagingDataHost;
  personalspace?: boolean;
}): Promise<StagingDataRepository | null> {
  // Only an Organization's module is ever prepared for it.
  if (input.personalspace === true) return null;
  const mounts = await moduleDataMounts(
    input.organizationDirectory,
    input.moduleDirectory,
  );
  let verified: StagingDataRepository | null = null;
  for (const mount of mounts) {
    if (mount === null) continue;
    verified =
      (await verifiedStagingRepository({
        host: input.staging,
        folder: input.folder,
        mount,
        organizationDirectory: input.organizationDirectory,
      })) ?? verified;
  }
  return verified;
}

/** The version a page of the module's app names in this Environment
 * (src/launchpad/module-page.ts): "staging" only when the module was
 * prepared for STAGING and its `db/` passes now the same check as every
 * start (`stagingDataRepository`); null otherwise, a failed check or a
 * manifest that cannot be read included. A page with no version is the app
 * itself, writing to the real data, and never says STAGING (0249's
 * addendum of 2026-12-06). */
export async function stagingPageVersion(
  input: Parameters<typeof stagingDataRepository>[0],
): Promise<"staging" | null> {
  try {
    return (await stagingDataRepository(input)) === null ? null : "staging";
  } catch {
    return null;
  }
}

/** A Personalspace's data repository is cloned only when GitHub says it is
 * the holder's own and private (root decision 0091); never anonymously.
 * Custody that cannot be verified refuses the start: a repository this
 * identity cannot read (`data-mount-denied`), GitHub not answering
 * (`data-mount-unavailable`), anything else `data-mount-foreign`. Answers
 * the GitHub the clone asks: the verified observation, so that the clone
 * never rests on another answer than the one checked here. */
async function ownPrivateRepository(
  github: ContentGitHub,
  repository: string,
  slot: string,
  owner: string,
  anonymous: boolean,
): Promise<ContentGitHub> {
  if (anonymous) throw new RequiredSlotRefused("data-mount-foreign", slot);
  const [login, name] = repository.split("/") as [string, string];
  const own = (value: string) => value.toLowerCase() === owner.toLowerCase();
  if (!own(login)) throw new RequiredSlotRefused("data-mount-foreign", slot);
  const answer = await github.repository(login, name);
  if (answer.kind === "unavailable")
    throw new RequiredSlotRefused("data-mount-unavailable", slot);
  if (answer.kind === "missing" || !answer.repository.readable)
    throw new RequiredSlotRefused("data-mount-denied", slot);
  if (!own(answer.repository.owner.login) || !answer.repository.private)
    throw new RequiredSlotRefused("data-mount-foreign", slot);
  const verified = `${login}/${name}`.toLowerCase();
  return Object.freeze({
    ...github,
    repository: async (asked: string, named: string) => {
      if (`${asked}/${named}`.toLowerCase() !== verified)
        throw new Error("Data repository changed after its custody check");
      return answer;
    },
  });
}
