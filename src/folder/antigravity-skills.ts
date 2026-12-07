import { createHash, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { type SkillName, skillNames } from "./outputs";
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
// Lazurio owns only the `SKILL.md` files for `skillNames` inside
// `~/.gemini/config/skills/` and nothing else in `~/.gemini`: the person's own
// skills, rules and MCP configuration beside them are never listed, read,
// moved or removed. Every directory on the way must be a real directory (never
// a symlink) of this account on the home's filesystem, and every target file
// is checked with no-follow semantics and replaced atomically, matching
// `buddy-folder.ts` and `buddy-layer.ts`.

export const antigravitySkillRoot = ".gemini/config/skills" as const;
export type AntigravitySkillPath =
  `${typeof antigravitySkillRoot}/${SkillName}/SKILL.md`;
export const antigravitySkillPaths: readonly AntigravitySkillPath[] =
  Object.freeze(
    skillNames.map(
      (name): AntigravitySkillPath =>
        `${antigravitySkillRoot}/${name}/SKILL.md`,
    ),
  );

/** Refusal when the Antigravity skill projection target is unsafe (a symlink,
 * non-directory, foreign owner, or cross-filesystem mount). */
export class AntigravitySkillsRefused extends Error {
  readonly reason = "antigravity-skills-unsafe" as const;
  constructor(message: string) {
    super(message);
    this.name = "AntigravitySkillsRefused";
  }
}

/** A write of Antigravity skills that failed after the Folder's change was
 * recorded: the change stands, and the next refresh writes them again. */
export type AntigravitySkillsWriteFailure = Readonly<{
  state: "failed";
  reason?: AntigravitySkillsRefused["reason"];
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

const skillDirectories = (name: SkillName): readonly string[] => [
  ".gemini",
  ".gemini/config",
  ".gemini/config/skills",
  `.gemini/config/skills/${name}`,
];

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

async function inspectAntigravitySkill(
  home: string,
  homeDev: number,
  name: SkillName,
  uid: number,
): Promise<ObservedSkill> {
  try {
    for (const relative of skillDirectories(name)) {
      const stat = await lstat(join(home, relative));
      if (directoryRefused(stat, uid, homeDev)) return { kind: "unsafe" };
    }
    const path = join(home, antigravitySkillRoot, name, "SKILL.md");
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

async function ensureAntigravitySkillDirectories(
  home: string,
  homeDev: number,
  name: SkillName,
  uid: number,
): Promise<string> {
  let parent = home;
  for (const relative of skillDirectories(name)) {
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
        `Unsafe Antigravity skills directory: ${relative}`,
      );
    parent = directory;
  }
  return parent;
}

function renderedSkillDocuments(
  preferences: FolderPreferences,
): Readonly<Record<SkillName, string>> {
  const rendered = renderSkills(instructionSource(preferences));
  const byName: Partial<Record<SkillName, string>> = {};
  for (const name of skillNames)
    byName[name] = rendered[`.agents/skills/${name}/SKILL.md`];
  return Object.freeze(byName) as Readonly<Record<SkillName, string>>;
}

/** Writes the Folder's shared skills into `<home>/.gemini/config/skills/`
 * atomically, skipping files whose bytes already match and refusing any
 * symlink, non-regular target, foreign owner, or cross-filesystem path. */
export async function projectAntigravitySkills(
  home: string,
  skills: Readonly<Record<SkillName, string>>,
  assertHeld: () => Promise<void>,
  uid: number | undefined = process.getuid?.(),
): Promise<readonly AntigravitySkillPath[]> {
  if (process.platform === "win32") return Object.freeze([]);
  if (uid === undefined) throw new Error("Directory owner unavailable");
  const homeStat = await inspectHome(home, uid);
  if (homeStat === "unsafe")
    throw new AntigravitySkillsRefused("Unsafe Antigravity skills home");
  const written: AntigravitySkillPath[] = [];
  for (const name of skillNames) {
    const content = skills[name];
    const observed = await inspectAntigravitySkill(
      home,
      homeStat.dev,
      name,
      uid,
    );
    if (observed.kind === "unsafe")
      throw new AntigravitySkillsRefused(
        `Unsafe Antigravity skill file: ${antigravitySkillRoot}/${name}/SKILL.md`,
      );
    if (
      observed.kind === "regular" &&
      observed.digest === createHash("sha256").update(content).digest("hex")
    )
      continue;
    const directory = await ensureAntigravitySkillDirectories(
      home,
      homeStat.dev,
      name,
      uid,
    );
    const temporary = join(directory, `.SKILL.md.${randomUUID()}.lazurio`);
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
      await rename(temporary, join(directory, "SKILL.md"));
      renamed = true;
    } finally {
      if (!renamed) await rm(temporary, { force: true });
    }
    await syncDirectory(directory);
    written.push(`${antigravitySkillRoot}/${name}/SKILL.md`);
  }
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

/** Whether `<home>/.gemini/config/skills/` lacks the shared skills this
 * product renders for a hosted Folder: any skill absent, outdated, or unsafe.
 * Reading only, no lock; returns false on non-hosted Folders and Windows. */
export async function antigravitySkillsBehind(
  folder: string,
  preferences: FolderPreferences,
): Promise<boolean> {
  if (process.platform === "win32" || preferences.machine === null)
    return false;
  const uid = process.getuid?.();
  if (uid === undefined) return false;
  try {
    const home = dirname(folder);
    const homeStat = await inspectHome(home, uid);
    if (homeStat === "unsafe") return true;
    const skills = renderedSkillDocuments(preferences);
    for (const name of skillNames) {
      const observed = await inspectAntigravitySkill(
        home,
        homeStat.dev,
        name,
        uid,
      );
      if (
        observed.kind !== "regular" ||
        observed.digest !==
          createHash("sha256").update(skills[name]).digest("hex")
      )
        return true;
    }
    return false;
  } catch {
    return true;
  }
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
