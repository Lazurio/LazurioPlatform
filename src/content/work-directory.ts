import { createHash } from "node:crypto";
import { lstat, unlink } from "node:fs/promises";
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
import type { CatalogOrganization } from "../organizations/catalog";
import { acquireFileLock } from "../platform/flock";
import {
  readCheckoutFileBytes,
  readOwnerOnlyFileBytes,
} from "../providers/owned-json";
import { parseUniqueJson } from "../providers/unique-json";
import { replaceFile } from "../ssh-access/environments";
import { contentLockFile } from "./lock";
import { handoverRoot, sameRepository } from "./model";
import type { VerifiedRoot } from "./organization-root";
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
  if (!person || !pin || pin.repository.split("/")[0]?.toLowerCase() !== login)
    return null;
  return { pin, login, githubId: person.githubId, preset };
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
  return [st.dev, st.ino, st.ctimeNs].join(":");
}

async function parentStamp(folder: string) {
  await inspectOwnedDirectory(folder);
  const parent = join(folder, "organizations");
  await inspectCheckoutDirectory(parent);
  const state = join(folder, ".lazurio");
  await inspectOwnedDirectory(state);
  return hash([
    await stamp(parent),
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
) {
  return hash([
    place.folder,
    place.machine.contextDigest,
    workRoot(place.machine),
    parent,
    directory,
    files,
    blob,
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

// Called only by content sync under its exclusive lock. Retire the last
// answer before discovery, including runs that stop before reaching the root.
export async function beginWorkDirectory(
  folder: string,
  lockDirectory: string,
  preset: PresetName,
  machine: MachineBinding | null,
) {
  const work = workRoot(machine);
  if (!machine || !work || work.preset !== preset) return null;
  const place = { folder, lockDirectory, machine };
  await unlink(receipt(place)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  const parent = await parentStamp(folder);
  return async (
    catalog: readonly CatalogOrganization[],
    entry: CatalogOrganization,
    verified: VerifiedRoot,
    blob: string,
  ) => {
    const directory = entry.directory;
    if (
      !segment(directory) ||
      !entry.organization ||
      !sameRepository(verified.repository, work.pin.repository) ||
      verified.organizationId !== work.pin.organizationId ||
      verified.repositoryId !== work.pin.repositoryId ||
      entry.forgeLogin?.toLowerCase() !== work.login ||
      String(entry.forgeOrganizationId) !== work.pin.organizationId
    )
      return;
    const keys = new Set([
      directory.toLowerCase(),
      work.login,
      entry.organization.toLowerCase(),
    ]);
    if (
      catalog.some(
        (other) =>
          other !== entry &&
          (!other.organization ||
            !other.forgeLogin ||
            other.forgeOrganizationId === entry.forgeOrganizationId ||
            [other.directory, other.organization, other.forgeLogin].some(
              (key) => keys.has(key.toLowerCase()),
            )),
      )
    )
      return;
    const files = await evidence(place, directory);
    const proof = binding(place, parent, directory, files, blob);
    if ((await parentStamp(folder)) !== parent) return;
    await replaceFile(
      lockDirectory,
      basename(receipt(place)),
      Buffer.from(JSON.stringify({ directory, files, proof, blob })),
      0o600,
    );
  };
}

// Read the one root's instructions only after admission. The catalog and the
// sync record both include unrelated entries and are deliberately never read.
export async function readWorkDirectory(place: Place) {
  const { folder, lockDirectory } = place;
  await inspectOwnedDirectory(lockDirectory);
  const lock = await acquireFileLock(contentLockFile(lockDirectory, folder), {
    timeoutMs: 0,
    existingOnly: true,
  });
  try {
    const bytes = await readOwnerOnlyFileBytes(
      receipt(place),
      ownerUid(),
      2048,
    );
    const { directory, files, proof, blob } = parseUniqueJson(
      bytes.toString("utf8"),
    ) as Record<string, unknown>;
    const parent = await parentStamp(folder);
    if (
      typeof directory !== "string" ||
      !segment(directory) ||
      typeof files !== "string" ||
      typeof blob !== "string" ||
      proof !== binding(place, parent, directory, files, blob) ||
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
      parent !== (await parentStamp(folder))
    )
      return null;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(rules);
    return text.trim() ? { directory, rules: text } : null;
  } finally {
    await lock.release();
  }
}
