import { createHash } from "node:crypto";
import { lstat, lutimes, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { assignedPerson, type MachineBinding } from "../folder/machine-binding";
import {
  inspectCheckoutDirectory,
  inspectOwnedDirectory,
} from "../folder/owned-directory";
import {
  derivePreset,
  githubIdentity,
  type PresetName,
} from "../folder/presets";
import { parseCanonicalOrganization } from "../organizations/canonical-manifest";
import type { CatalogOrganization } from "../organizations/catalog";
import { acquireFileLock } from "../platform/flock";
import {
  readCheckoutFileBytes,
  readCheckoutJson,
  readOwnerOnlyFileBytes,
} from "../providers/owned-json";
import { parseUniqueJson } from "../providers/unique-json";
import { accessServiceOf } from "../ssh-access/access-service";
import { replaceFile } from "../ssh-access/environments";
import type { ContentGit } from "./git";
import type { ContentGitHub } from "./github";
import { contentLockFile } from "./lock";
import {
  handoverRoot,
  type RootPin,
  repositoryPattern,
  sameRepository,
} from "./model";
import {
  canonicalRoot,
  matchesIds,
  scanPublishedRoots,
} from "./organization-root";
import { verifyOrganizationRole } from "./role";
import { syncRecordFile } from "./sync-record";

// One assigned Work Environment holds one Organization. A synchronized
// location is a hint, never a grant. No lookup rebuilds it from a catalog.
export function workRoot(machine: MachineBinding | null) {
  const preset = derivePreset(machine);
  if (
    machine?.kind !== "workspace-vm" ||
    machine.owner.kind !== "organization" ||
    machine.owner.assignment?.kind !== "operator" ||
    (preset !== "hosted-organization-personal" &&
      preset !== "hosted-organization-sensitive") ||
    githubIdentity(preset, machine) !== "own-sign-in"
  )
    return null;
  const person = assignedPerson(machine.owner.assignment);
  const pin = handoverRoot(machine);
  const login = machine.owner.organization.toLowerCase();
  if (
    !person ||
    !accessServiceOf(machine) ||
    machine.owner.organizationId === undefined ||
    (pin && pin.repository.split("/")[0]?.toLowerCase() !== login)
  )
    return null;
  return {
    pin,
    login,
    organizationId: String(machine.owner.organizationId),
    githubId: person.githubId,
    preset,
  };
}

type Place = Readonly<{
  folder: string;
  lockDirectory: string;
  machine: MachineBinding;
}>;
const receipt = ({ folder, lockDirectory }: Place) =>
  `${syncRecordFile(lockDirectory, folder)}.directory`;
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const segment = (name: string) =>
  /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,254}$/.test(name);

function ownerUid() {
  const uid = process.getuid?.();
  if (uid === undefined) throw new Error("owner-unavailable");
  return uid;
}

async function stamp(path: string, file = false) {
  const st = await lstat(path, { bigint: true });
  if (
    st.uid !== BigInt(ownerUid()) ||
    (file ? !st.isFile() || st.nlink !== 1n : !st.isDirectory())
  )
    throw new Error("unsafe-entry");
  return [st.dev, st.ino, st.ctimeNs, st.mtimeNs].join(":");
}

async function parentStamp({ folder, lockDirectory }: Place) {
  await inspectOwnedDirectory(folder);
  const parent = join(folder, "organizations");
  await inspectCheckoutDirectory(parent);
  const state = join(folder, ".lazurio");
  await inspectOwnedDirectory(state);
  return hash([
    await stamp(parent),
    await stamp(contentLockFile(lockDirectory, folder), true),
    await stamp(join(state, "preferences.json"), true),
  ]);
}

// Detect a stale or damaged selector before using it as a path. This is a
// consistency check within the operator's custody, not an access credential.
function binding(
  place: Place,
  parent: string,
  directory: string,
  files: string,
  blob: string,
  pin: RootPin,
) {
  return hash([
    place.folder,
    place.machine.contextDigest,
    workRoot(place.machine),
    parent,
    directory,
    files,
    blob,
    pin,
  ]);
}

async function evidence(place: Place, directory: string) {
  const root = join(place.folder, "organizations", directory);
  await inspectCheckoutDirectory(root);
  await inspectCheckoutDirectory(join(root, ".git"));
  return hash([
    await stamp(root),
    await stamp(join(root, ".git", "config"), true),
    await stamp(join(root, "lazurio.organization.json"), true),
    await stamp(join(root, "AGENTS.md"), true),
  ]);
}

type Work = NonNullable<ReturnType<typeof workRoot>>;
export type WorkCandidate = Readonly<{
  directory: string;
  origin: string;
  repositoryId: number;
  commit: string;
}>;
function matchesRoot(root: ReturnType<typeof canonicalRoot>, pin: RootPin) {
  return (
    root?.ids?.organizationId === pin.organizationId &&
    root.ids.repositoryId === pin.repositoryId &&
    sameRepository(root.repository, pin.repository)
  );
}

// Only the authorized sync may discover a root. The current operator's
// GitHub must independently select the same repository as the checkout.
// Never retry a conflicting handover pin through discovery.
async function publishedPin(
  work: Work,
  candidate: WorkCandidate,
  github: ContentGitHub,
): Promise<RootPin | null> {
  const viewer = await github.viewer();
  if (viewer.kind !== "signed-in" || viewer.viewer.databaseId !== work.githubId)
    return null;
  const expected = {
    repository: candidate.origin,
    organizationId: work.organizationId,
    repositoryId: String(candidate.repositoryId),
  };
  const name = candidate.origin.split("/")[1];
  if (!name) return null;
  const answer = await github.repository(work.login, name);
  if (answer.kind !== "observed") return null;
  const live = answer.repository;
  if (
    !live.readable ||
    live.archived ||
    !matchesIds(expected, live) ||
    !sameRepository(live.fullName, candidate.origin) ||
    live.owner.login.toLowerCase() !== work.login ||
    verifyOrganizationRole({
      requested: "module-reader",
      membership: await github.membership(work.login),
      rootPermission: live.permission,
    }).kind !== "verified"
  )
    return null;
  let pin = work.pin;
  if (!pin) {
    const selected = await scanPublishedRoots(github, work.login);
    if (selected.kind !== "resolved" || !selected.ids) return null;
    pin = { repository: selected.repository, ...selected.ids };
  }
  return matchesIds(pin, live) &&
    sameRepository(pin.repository, candidate.origin)
    ? pin
    : null;
}

// After all fast-forwards recheck the declarations, not the pre-sync aliases.
// No module inventory is needed. Aliases never select the lookup target.
async function uniqueRoot(
  folder: string,
  catalog: readonly CatalogOrganization[],
  directory: string,
  pin: RootPin,
) {
  const roots = [];
  for (const entry of catalog) {
    const root = join(folder, "organizations", entry.directory);
    await inspectCheckoutDirectory(root);
    const doc = parseCanonicalOrganization(
      await readCheckoutJson(join(root, "lazurio.organization.json")),
    );
    const org = doc.organization as {
      slug: string;
      forge_binding: { locator: string; organization_id?: string };
    };
    if (
      doc.kind !== "organization" ||
      (entry.directory === directory && !matchesRoot(canonicalRoot(doc), pin))
    )
      return false;
    roots.push({
      directory: entry.directory,
      id: org.forge_binding.organization_id,
      keys: [entry.directory, org.slug, org.forge_binding.locator].map((key) =>
        key.toLowerCase(),
      ),
    });
  }
  const selected = roots.find((entry) => entry.directory === directory);
  return (
    !!selected &&
    !roots.some(
      (other) =>
        other !== selected &&
        (other.id === pin.organizationId ||
          other.keys.some((key) => selected.keys.includes(key))),
    )
  );
}

// The existing lock is held for writing. If the receipt and its parent
// both lost write permission, invalidate the proof through the lock's
// metadata, without replacing the inode or writing any checkout file.
async function retire(place: Place) {
  try {
    await unlink(receipt(place));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    const failure = new Error("directory-invalidation-failed");
    const lock = contentLockFile(place.lockDirectory, place.folder);
    try {
      const st = await lstat(lock);
      if (st.isFile() && st.uid === ownerUid() && st.nlink === 1)
        await lutimes(
          lock,
          st.atime,
          Math.max(
            Math.floor(Date.now() / 1000),
            Math.floor(st.mtimeMs / 1000) + 1,
          ),
        );
    } catch {
      throw failure;
    }
    throw failure;
  }
}

export async function beginWorkDirectory(
  folder: string,
  lockDirectory: string,
  preset: PresetName,
  machine: MachineBinding | null,
) {
  const work = workRoot(machine);
  if (!machine || !work || work.preset !== preset) return null;
  const place = { folder, lockDirectory, machine };
  const path = receipt(place);
  await retire(place);
  const parent = await parentStamp(place).catch(() => null);
  if (!parent) return null;
  return async (
    catalog: readonly CatalogOrganization[],
    candidate: WorkCandidate,
    git: ContentGit,
    github: ContentGitHub,
  ) => {
    const { directory, commit } = candidate;
    if (
      !segment(directory) ||
      candidate.origin.split("/")[0]?.toLowerCase() !== work.login
    )
      return;
    const pin = await publishedPin(work, candidate, github);
    if (!pin) return;
    const root = join(folder, "organizations", directory);
    const files = await evidence(place, directory);
    const head = await git.inspect(root);
    if (
      head.kind !== "checkout" ||
      head.branch !== "main" ||
      head.commit !== commit ||
      !sameRepository(head.repository, pin.repository)
    )
      return;
    const manifest = await git.rootManifestAt?.(root, commit);
    if (
      !manifest ||
      !matchesRoot(
        canonicalRoot(parseCanonicalOrganization(parseUniqueJson(manifest))),
        pin,
      )
    )
      return;
    const blob = await git.rootRulesBlob?.(root, commit);
    if (!blob || !(await uniqueRoot(folder, catalog, directory, pin))) return;
    const proof = binding(place, parent, directory, files, blob, pin);
    if (
      (await parentStamp(place)) !== parent ||
      files !== (await evidence(place, directory))
    )
      return;
    await replaceFile(
      lockDirectory,
      basename(path),
      Buffer.from(JSON.stringify({ directory, files, proof, blob, pin })),
      0o600,
    );
  };
}

async function selector(place: Place) {
  const bytes = await readOwnerOnlyFileBytes(receipt(place), ownerUid(), 2048);
  const { directory, files, proof, blob, pin } = parseUniqueJson(
    bytes.toString("utf8"),
  ) as Record<string, unknown> & { pin: RootPin };
  const parent = await parentStamp(place);
  const work = workRoot(place.machine);
  if (
    !work ||
    typeof directory !== "string" ||
    !segment(directory) ||
    typeof files !== "string" ||
    typeof blob !== "string" ||
    typeof pin?.repository !== "string" ||
    !repositoryPattern.test(pin.repository) ||
    pin.repository.split("/")[0]?.toLowerCase() !== work.login ||
    pin.organizationId !== work.organizationId ||
    typeof pin.repositoryId !== "string" ||
    !/^[1-9][0-9]*$/.test(pin.repositoryId) ||
    proof !== binding(place, parent, directory, files, blob, pin)
  )
    return null;
  return { directory, files, blob, parent, pin };
}

// The one coordinate to recheck online. No checkout access at this stage.
export async function synchronizedPin(place: Place) {
  await inspectOwnedDirectory(place.lockDirectory);
  return (await selector(place))?.pin;
}

// Read the one root's instructions only after admission. The catalog and the
// sync record both include unrelated entries and are deliberately never read.
export async function readWorkDirectory(place: Place, checked: RootPin) {
  const { folder, lockDirectory } = place;
  await inspectOwnedDirectory(lockDirectory);
  const lock = await acquireFileLock(contentLockFile(lockDirectory, folder), {
    timeoutMs: 0,
    existingOnly: true,
  });
  try {
    const current = await selector(place);
    if (!current) return null;
    const { directory, files, blob, parent, pin } = current;
    if (
      !sameRepository(pin.repository, checked.repository) ||
      pin.organizationId !== checked.organizationId ||
      pin.repositoryId !== checked.repositoryId ||
      files !== (await evidence(place, directory))
    )
      return null;
    const rules = await readCheckoutFileBytes(
      join(folder, "organizations", directory, "AGENTS.md"),
    );
    // Git's object ID binds the actual delivered bytes to the published root.
    if (
      createHash("sha1")
        .update(`blob ${rules.length}\0`)
        .update(rules)
        .digest("hex") !== blob ||
      files !== (await evidence(place, directory)) ||
      parent !== (await parentStamp(place))
    )
      return null;
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(rules);
    return text.trim() ? { directory, rules: text } : null;
  } finally {
    await lock.release();
  }
}
