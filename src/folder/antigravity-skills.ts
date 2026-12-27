import { createHash, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rm,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { type KnownSkillName, knownSkillNames, skillNames } from "./outputs";
import { checkoutDirectoryRefusal } from "./owned-directory";
import { readFolderState } from "./read-state";
import { instructionSource } from "./render";
import { renderSkills } from "./skills";
import type { FolderPreferences } from "./state";

// Shared Folder skills projected for Antigravity (root decision 0201,
// amendment of 2026-12-06): Antigravity ignores `~/.agents/skills` (it treats
// `.agents/skills` as project-only) and discovers global user skills under
// `~/.gemini/config/skills/<name>/SKILL.md` (which Lazurio Chat's Antigravity
// driver links into each isolated profile's `GEMINI_HOME/config/skills`).
//
// Lazurio owns only the `SKILL.md` files it created for `skillNames` inside
// `~/.gemini/config/skills/` and nothing else in `~/.gemini`: the person's own
// skills, rules and MCP configuration beside them are never listed, read,
// moved or removed. Ownership digests are recorded in
// `~/.local/state/lazurio/antigravity-skills.json`, so a pre-existing
// same-named skill of the person's or a projected skill the person edited is
// never overwritten: the collision is reported and the person's file stays
// intact. Every directory on the way must be a real directory (never a
// symlink) of this account on the home's filesystem, and every target file is
// checked with no-follow semantics and replaced atomically.

export const antigravitySkillRoot = ".gemini/config/skills" as const;
export type AntigravitySkillPath =
  `${typeof antigravitySkillRoot}/${KnownSkillName}/SKILL.md`;
export const antigravitySkillPaths: readonly AntigravitySkillPath[] =
  Object.freeze(
    skillNames.map(
      (name): AntigravitySkillPath =>
        `${antigravitySkillRoot}/${name}/SKILL.md`,
    ),
  );

const ownershipDirectories = [
  ".local",
  ".local/state",
  ".local/state/lazurio",
] as const;
const ownershipFileName = "antigravity-skills.json";
const maxOwnershipBytes = 64 * 1024;
const sha256Hex = /^[0-9a-f]{64}$/;

/** Where Lazurio records the sha256 digests of the Antigravity skill files it
 * wrote for `home`, proving ownership before replacing a file on refresh. */
export const antigravitySkillsStatePath = (home: string): string =>
  join(home, ".local", "state", "lazurio", ownershipFileName);

export type AntigravitySkillsRefusalReason =
  | "antigravity-skills-unsafe"
  | "antigravity-skills-conflict";

/** Refusal when the Antigravity skill projection target is unsafe (a symlink,
 * non-directory, foreign owner, cross-filesystem mount, or corrupt ownership
 * state) or collides with an unowned or user-modified skill file. */
export class AntigravitySkillsRefused extends Error {
  readonly reason: AntigravitySkillsRefusalReason;
  constructor(reason: AntigravitySkillsRefusalReason, message: string) {
    super(message);
    this.name = "AntigravitySkillsRefused";
    this.reason = reason;
  }
}

/** A write of Antigravity skills that failed after the Folder's change was
 * recorded: the change stands, and the next refresh writes them again. */
export type AntigravitySkillsWriteFailure = Readonly<{
  state: "failed";
  reason?: AntigravitySkillsRefusalReason;
  error: string;
}>;

type ObservedSkill =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "regular"; digest: string }>
  | Readonly<{ kind: "unsafe" }>;

const directoryRefused = (stat: Stats, uid: number, dev: number) =>
  stat.isSymbolicLink() ||
  checkoutDirectoryRefusal(stat, uid) !== null ||
  stat.dev !== dev;

const skillDirectories = (name: KnownSkillName): readonly string[] => [
  ".gemini",
  ".gemini/config",
  ".gemini/config/skills",
  `.gemini/config/skills/${name}`,
];

const sha256 = (content: string) =>
  createHash("sha256").update(content).digest("hex");

async function inspectHome(
  home: string,
  uid: number,
): Promise<Stats | "unsafe"> {
  if (!isAbsolute(home)) return "unsafe";
  try {
    const [canonical, stat] = await Promise.all([realpath(home), lstat(home)]);
    if (
      canonical !== home ||
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      stat.uid !== uid
    )
      return "unsafe";
    return stat;
  } catch {
    return "unsafe";
  }
}

/** Resolves the account home for projecting Antigravity skills, or null when
 * this Folder does not project outside itself (Windows, or a local Folder that
 * does not live directly under the operator's `HOME`). Hosted Folders always
 * live directly under their operator's home (`<home>/Lazurio`). */
export async function resolveAntigravitySkillsHome(
  folder: string,
  preferences: FolderPreferences,
  envHome: string | undefined = process.env.HOME,
): Promise<string | null> {
  if (process.platform === "win32") return null;
  const home = dirname(folder);
  if (preferences.machine !== null) return home;
  if (!envHome || !isAbsolute(envHome)) return null;
  try {
    const [canonicalEnv, canonicalParent] = await Promise.all([
      realpath(envHome),
      realpath(home),
    ]);
    return canonicalEnv === canonicalParent ? canonicalParent : null;
  } catch {
    return null;
  }
}

async function inspectOwnedDirectories(
  home: string,
  homeDev: number,
  directories: readonly string[],
  uid: number,
): Promise<"ok" | "absent" | "unsafe"> {
  for (const relative of directories) {
    try {
      const stat = await lstat(join(home, relative));
      if (directoryRefused(stat, uid, homeDev)) return "unsafe";
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return "absent";
      if (code === "ELOOP" || code === "ENOTDIR") return "unsafe";
      throw error;
    }
  }
  return "ok";
}

async function ensureOwnedDirectories(
  home: string,
  homeDev: number,
  directories: readonly string[],
  uid: number,
): Promise<string> {
  let parent = home;
  for (const relative of directories) {
    const directory = join(home, relative);
    let stat = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (stat === null) {
      await mkdir(directory, { mode: 0o700 });
      await syncDirectory(parent);
      stat = await lstat(directory);
    }
    if (directoryRefused(stat, uid, homeDev))
      throw new AntigravitySkillsRefused(
        "antigravity-skills-unsafe",
        `Unsafe Antigravity skills directory: ${relative}`,
      );
    parent = directory;
  }
  return parent;
}

async function readOwnershipRecord(
  home: string,
  homeDev: number,
  uid: number,
): Promise<Readonly<Partial<Record<KnownSkillName, string>>>> {
  const dirState = await inspectOwnedDirectories(
    home,
    homeDev,
    ownershipDirectories,
    uid,
  );
  if (dirState === "absent") return Object.freeze({});
  if (dirState === "unsafe")
    throw new AntigravitySkillsRefused(
      "antigravity-skills-unsafe",
      "Unsafe Antigravity skills state directory",
    );
  const path = antigravitySkillsStatePath(home);
  let before: Stats;
  try {
    before = await lstat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return Object.freeze({});
    if (code === "ELOOP" || code === "ENOTDIR")
      throw new AntigravitySkillsRefused(
        "antigravity-skills-unsafe",
        "Unsafe Antigravity skills state file",
      );
    throw error;
  }
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.nlink !== 1 ||
    before.uid !== uid ||
    before.dev !== homeDev ||
    before.size > maxOwnershipBytes
  )
    throw new AntigravitySkillsRefused(
      "antigravity-skills-unsafe",
      "Unsafe Antigravity skills state file",
    );
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let raw: string;
  try {
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      opened.size > maxOwnershipBytes
    )
      throw new AntigravitySkillsRefused(
        "antigravity-skills-unsafe",
        "Unsafe Antigravity skills state file",
      );
    raw = await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AntigravitySkillsRefused(
      "antigravity-skills-unsafe",
      "Unreadable Antigravity skills state file",
    );
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    (parsed as { version?: unknown }).version !== 1 ||
    !(parsed as { skills?: unknown }).skills ||
    typeof (parsed as { skills?: unknown }).skills !== "object" ||
    Array.isArray((parsed as { skills?: unknown }).skills)
  )
    throw new AntigravitySkillsRefused(
      "antigravity-skills-unsafe",
      "Invalid Antigravity skills state file",
    );
  const source = (parsed as { skills: Record<string, unknown> }).skills;
  const digests: Partial<Record<KnownSkillName, string>> = {};
  for (const name of knownSkillNames) {
    if (!Object.hasOwn(source, name)) continue;
    const digest = source[name];
    if (typeof digest !== "string" || !sha256Hex.test(digest))
      throw new AntigravitySkillsRefused(
        "antigravity-skills-unsafe",
        "Invalid Antigravity skills state file",
      );
    digests[name] = digest;
  }
  return Object.freeze(digests);
}

async function writeOwnershipRecord(
  home: string,
  homeDev: number,
  uid: number,
  digests: Readonly<Partial<Record<KnownSkillName, string>>>,
  assertHeld: () => Promise<void>,
): Promise<void> {
  const directory = await ensureOwnedDirectories(
    home,
    homeDev,
    ownershipDirectories,
    uid,
  );
  const content = `${JSON.stringify({ version: 1, skills: digests }, null, 2)}\n`;
  await writeAtomicFile(directory, ownershipFileName, content, assertHeld);
}

async function inspectAntigravitySkill(
  home: string,
  homeDev: number,
  name: KnownSkillName,
  uid: number,
): Promise<ObservedSkill> {
  const dirState = await inspectOwnedDirectories(
    home,
    homeDev,
    skillDirectories(name),
    uid,
  );
  if (dirState === "absent") return { kind: "absent" };
  if (dirState === "unsafe") return { kind: "unsafe" };
  const path = join(home, antigravitySkillRoot, name, "SKILL.md");
  try {
    const before = await lstat(path);
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      before.nlink !== 1 ||
      before.uid !== uid ||
      before.dev !== homeDev
    )
      return { kind: "unsafe" };
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.nlink !== 1 ||
        opened.ino !== before.ino ||
        opened.dev !== before.dev
      )
        return { kind: "unsafe" };
      const hash = createHash("sha256");
      for await (const chunk of handle.createReadStream({ autoClose: false }))
        hash.update(chunk);
      const after = await handle.stat();
      if (
        after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs ||
        after.ctimeMs !== opened.ctimeMs
      )
        return { kind: "unsafe" };
      return { kind: "regular", digest: hash.digest("hex") };
    } finally {
      await handle.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { kind: "absent" };
    if (code === "ELOOP" || code === "ENOTDIR") return { kind: "unsafe" };
    throw error;
  }
}

function renderedSkillDocuments(
  preferences: FolderPreferences,
): Readonly<Partial<Record<KnownSkillName, string>>> {
  const rendered = renderSkills(instructionSource(preferences));
  const byName: Partial<Record<KnownSkillName, string>> = {};
  for (const name of skillNames) {
    const document = rendered[`.agents/skills/${name}/SKILL.md`];
    if (document !== undefined) byName[name] = document;
  }
  return Object.freeze(byName);
}

type AntigravitySkillsPlan = Readonly<{
  toWrite: readonly { name: KnownSkillName; content: string }[];
  toRemove: ReadonlyMap<KnownSkillName, string>;
  conflicts: readonly KnownSkillName[];
  nextDigests: Readonly<Partial<Record<KnownSkillName, string>>>;
  recordNeedsUpdate: boolean;
  nonConflictRecordNeedsUpdate: boolean;
}>;

async function planAntigravitySkills(
  home: string,
  homeDev: number,
  skills: Readonly<Partial<Record<KnownSkillName, string>>>,
  uid: number,
): Promise<AntigravitySkillsPlan> {
  const recorded = await readOwnershipRecord(home, homeDev, uid);
  const toWrite: { name: KnownSkillName; content: string }[] = [];
  const toRemove = new Map<KnownSkillName, string>();
  const conflicts: KnownSkillName[] = [];
  const nextDigests: Partial<Record<KnownSkillName, string>> = {};
  for (const name of knownSkillNames) {
    const content = skills[name];
    const previousDigest = recorded[name];
    if (content === undefined && previousDigest === undefined) continue;
    const observed = await inspectAntigravitySkill(home, homeDev, name, uid);
    if (observed.kind === "unsafe")
      throw new AntigravitySkillsRefused(
        "antigravity-skills-unsafe",
        `Unsafe Antigravity skill file: ${antigravitySkillRoot}/${name}/SKILL.md`,
      );
    if (content === undefined) {
      // The ownership record outlives interruption between removal and its
      // update. Drop stale claims too, without touching user-edited files.
      if (observed.kind === "regular" && observed.digest === previousDigest)
        toRemove.set(name, observed.digest);
      continue;
    }
    const expectedDigest = sha256(content);
    if (observed.kind === "absent") {
      toWrite.push({ name, content });
      nextDigests[name] = expectedDigest;
      continue;
    }
    const owned = recorded[name] === observed.digest;
    if (observed.digest === expectedDigest) {
      // Never adopt a pre-existing unowned file merely because its bytes match
      // today: keep its ownership unrecorded so later template/profile changes
      // still preserve the person's file instead of overwriting it.
      if (owned) nextDigests[name] = expectedDigest;
      continue;
    }
    if (owned) {
      toWrite.push({ name, content });
      nextDigests[name] = expectedDigest;
      continue;
    }
    conflicts.push(name);
  }
  const conflictSet = new Set<KnownSkillName>(conflicts);
  const recordNeedsUpdate = knownSkillNames.some(
    (name) => recorded[name] !== nextDigests[name],
  );
  const nonConflictRecordNeedsUpdate = knownSkillNames.some(
    (name) => !conflictSet.has(name) && recorded[name] !== nextDigests[name],
  );
  return Object.freeze({
    toWrite: Object.freeze(toWrite),
    toRemove,
    conflicts: Object.freeze(conflicts),
    nextDigests: Object.freeze(nextDigests),
    recordNeedsUpdate,
    nonConflictRecordNeedsUpdate,
  });
}

/** Writes the Folder's shared skills into `<home>/.gemini/config/skills/`.
 * Refuses atomically before writing anything if any target path or state file
 * is unsafe (symlink, non-directory, foreign owner, cross-filesystem mount, or
 * corrupt ownership state). Preserves unowned or user-modified conflicting
 * skills untouched while still projecting and updating all non-conflicting
 * Lazurio-owned or missing skills, records updated ownership digests, and
 * reports any skipped conflicts via `AntigravitySkillsRefused`. */
export async function projectAntigravitySkills(
  home: string,
  skills: Readonly<Partial<Record<KnownSkillName, string>>>,
  assertHeld: () => Promise<void>,
  uid: number | undefined = process.getuid?.(),
): Promise<readonly AntigravitySkillPath[]> {
  if (process.platform === "win32") return Object.freeze([]);
  if (uid === undefined) throw new Error("Directory owner unavailable");
  const homeStat = await inspectHome(home, uid);
  if (homeStat === "unsafe")
    throw new AntigravitySkillsRefused(
      "antigravity-skills-unsafe",
      "Unsafe Antigravity skills home",
    );
  const plan = await planAntigravitySkills(home, homeStat.dev, skills, uid);

  const written: AntigravitySkillPath[] = [];
  for (const [name, digest] of plan.toRemove) {
    const observed = await inspectAntigravitySkill(
      home,
      homeStat.dev,
      name,
      uid,
    );
    if (observed.kind !== "regular" || observed.digest !== digest)
      throw new AntigravitySkillsRefused(
        "antigravity-skills-conflict",
        `Antigravity skill changed during removal: ${name}`,
      );
    const path = join(home, antigravitySkillRoot, name, "SKILL.md");
    await assertHeld();
    await unlink(path);
    await syncDirectory(dirname(path));
  }
  for (const { name, content } of plan.toWrite) {
    const directory = await ensureOwnedDirectories(
      home,
      homeStat.dev,
      skillDirectories(name),
      uid,
    );
    await writeAtomicFile(directory, "SKILL.md", content, assertHeld);
    written.push(`${antigravitySkillRoot}/${name}/SKILL.md`);
  }
  if (written.length > 0 || plan.recordNeedsUpdate)
    await writeOwnershipRecord(
      home,
      homeStat.dev,
      uid,
      plan.nextDigests,
      assertHeld,
    );
  if (plan.conflicts.length > 0)
    throw new AntigravitySkillsRefused(
      "antigravity-skills-conflict",
      `Unowned or modified Antigravity skill file: ${plan.conflicts.map((name) => `${antigravitySkillRoot}/${name}/SKILL.md`).join(", ")}`,
    );
  return Object.freeze(written);
}

/** Projects the Folder's shared skills for Antigravity after initialization or
 * any Folder change. Runs under the Folder's operation lock; a write failure
 * is reported rather than thrown so the committed Folder change stands and the
 * next refresh writes the skills again. */
export async function writeAntigravitySkillsLocked(
  folder: string,
  assertHeld: () => Promise<void>,
  envHome: string | undefined = process.env.HOME,
): Promise<AntigravitySkillsWriteFailure | undefined> {
  const { preferences } = await readFolderState(join(folder, ".lazurio"));
  const home = await resolveAntigravitySkillsHome(folder, preferences, envHome);
  if (home === null) return undefined;
  try {
    await projectAntigravitySkills(
      home,
      renderedSkillDocuments(preferences),
      assertHeld,
    );
    return undefined;
  } catch (error) {
    await assertHeld();
    return Object.freeze({
      state: "failed" as const,
      ...(error instanceof AntigravitySkillsRefused
        ? { reason: error.reason }
        : {}),
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Whether `<home>/.gemini/config/skills/` needs projection, update, stale
 * ownership cleanup, or unsafe-target reporting for an eligible Folder
 * (hosted, or local directly under `envHome`). Conflicting user-customized
 * skills are excluded from `toWrite` so they never loop `refresh-needed`
 * forever, while missing or outdated Lazurio-owned skills beside them are
 * still detected and applied on the next refresh. Reading only, no lock. */
export async function antigravitySkillsBehind(
  folder: string,
  preferences: FolderPreferences,
  envHome: string | undefined = process.env.HOME,
): Promise<boolean> {
  const home = await resolveAntigravitySkillsHome(folder, preferences, envHome);
  if (home === null) return false;
  const uid = process.getuid?.();
  if (uid === undefined) return false;
  try {
    const homeStat = await inspectHome(home, uid);
    if (homeStat === "unsafe") return true;
    const plan = await planAntigravitySkills(
      home,
      homeStat.dev,
      renderedSkillDocuments(preferences),
      uid,
    );
    return plan.toWrite.length > 0 || plan.nonConflictRecordNeedsUpdate;
  } catch {
    return true;
  }
}

async function writeAtomicFile(
  directory: string,
  name: string,
  content: string,
  assertHeld: () => Promise<void>,
) {
  const temporary = join(directory, `.${name}.${randomUUID()}.lazurio`);
  const file = await open(temporary, "wx", 0o600);
  let renamed = false;
  try {
    try {
      await file.writeFile(content, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await assertHeld();
    await rename(temporary, join(directory, name));
    renamed = true;
  } finally {
    if (!renamed) await rm(temporary, { force: true });
  }
  await syncDirectory(directory);
}

async function syncDirectory(directory: string) {
  const handle = await open(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
