import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { segmentRefusal } from "../files/rules";
import { readCheckoutFileBytes } from "../providers/owned-json";
import { skillRoots } from "./outputs";
import { inspectCheckoutDirectory } from "./owned-directory";

// The skills an agent finds in one directory: the Folder's root, an
// Organization's or a module's checkout (F76's addendum of 2026-12-27). Of
// the directories the harnesses read, this one is the source everywhere;
// Claude Code's holds the same (outputs.ts) or is a link to it. Reading only,
// under the checkout rule of decision F23: real directories and regular files
// of this account, so no link is followed, in or out. A skill that cannot be
// read is counted, and spoils no other one.

const directory = skillRoots[0];
const file = "SKILL.md";

/** The largest of our own is 25 KiB. */
export const skillBytesMax = 256 * 1024;
/** What names and describes a skill; the rest of the file is its text. */
const headBytesMax = 8 * 1024;
/** The most entries of one directory that are looked at. */
export const skillsMax = 200;

export type Skill = Readonly<{
  /** Its directory's name, by which its home knows it. */
  id: string;
  /** Its file, relative to its home. */
  path: string;
  name: string;
  description: string;
}>;

const head = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const pathOf = (id: string) => `${directory}/${id}/${file}`;

/** What a document's head says, each part "" where it says none; null where
 * the head is not one a harness can read. */
function readHead(document: string) {
  const found = head.exec(document);
  const source = found?.[1];
  if (
    found === null ||
    source === undefined ||
    Buffer.byteLength(source) > headBytesMax
  )
    return null;
  let value: unknown;
  try {
    value = Bun.YAML.parse(source);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { name, description } = value as Record<string, unknown>;
  // One line, whatever the head holds: it goes into a message to an agent.
  const line =
    typeof name === "string" ? name.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
  return {
    name: line,
    description: typeof description === "string" ? description.trim() : "",
    text: document.slice(found[0].length).trim(),
  };
}

/** A skill's document in its parts; null where its head is not one a harness
 * can read, or says nothing of what the skill does. */
export function parseSkill(
  id: string,
  document: string,
): Readonly<{ skill: Skill; text: string }> | null {
  const read = readHead(document);
  if (read === null || read.description === "") return null;
  const { name, description, text } = read;
  return {
    skill: {
      id,
      path: pathOf(id),
      name: name === "" ? id : name,
      description,
    },
    text,
  };
}

/** Whether the directory is there and is the account's own, each one on the
 * way included; an absent one is no skill, a refused one throws. */
async function present(home: string, inside: string): Promise<boolean> {
  try {
    await lstat(join(home, inside));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  await inspectCheckoutDirectory(join(home, inside));
  return true;
}

/** The names a home's skills may have, in order: the first ones within the
 * bound, which are all that is ever read, and how many are over it. `listed` is
 * false where the directory is there and its names could not be read. */
async function namesOf(home: string) {
  const none = { names: [], over: 0, listed: true };
  try {
    if (!(await present(home, directory))) return none;
    const names = (await readdir(join(home, directory)))
      .filter((name) => !name.startsWith("."))
      .sort();
    return {
      names: names.slice(0, skillsMax),
      over: Math.max(0, names.length - skillsMax),
      listed: true,
    };
  } catch {
    return { ...none, listed: false };
  }
}

/** One skill that the home lists, with its text; null where there is none to
 * read. */
export async function readListedSkill(home: string, id: string) {
  const { names } = await namesOf(home);
  return names.includes(id) ? readSkill(home, id) : null;
}

/** A skill's document; null where there is none to read. */
async function readDocument(home: string, id: string): Promise<string | null> {
  if (segmentRefusal(id, process.platform) !== null) return null;
  try {
    if (!(await present(home, `${directory}/${id}`))) return null;
    const bytes = await readCheckoutFileBytes(join(home, pathOf(id)), {
      bytesMax: skillBytesMax,
    });
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

async function readSkill(home: string, id: string) {
  const document = await readDocument(home, id);
  return document === null ? null : parseSkill(id, document);
}

/** The skills of a home by name, and how many more there are that cannot be
 * read or are over the bound. `listed: false` says that nothing is known: the
 * directory is there, but its names could not be read. */
export async function readSkills(home: string): Promise<
  Readonly<{
    skills: readonly Skill[];
    unread: number;
    listed: boolean;
  }>
> {
  const { names, over, listed } = await namesOf(home);
  const skills: Skill[] = [];
  let unread = over;
  // One after another: a Folder has many homes, all read at once.
  for (const id of names) {
    // What holds no document is no skill, such as files the skills share. One
    // that cannot be looked at may be a skill, so it counts as unread.
    try {
      await lstat(join(home, pathOf(id)));
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "ENOENT" && code !== "ENOTDIR") unread += 1;
      continue;
    }
    const read = await readSkill(home, id);
    if (read === null) unread += 1;
    else skills.push(read.skill);
  }
  return { skills, unread, listed };
}

export type SkillFault = Readonly<{
  /** Relative to the home. */
  path: string;
  fault:
    | "directory-unreadable"
    | "over-limit"
    | "document-missing"
    | "document-unreadable"
    | "head-invalid"
    | "name-missing"
    | "description-missing";
}>;

/** What keeps a home's skill directories from being skills as written
 * (`lazurio organization check` on a GEN4 root). It reads as `readSkills`
 * does and is stricter in two points: a directory without a document is a
 * fault, and so is a head without its own name, for which `parseSkill` takes
 * the directory's. A file beside the directories is not looked at. */
export async function skillFaults(
  home: string,
): Promise<readonly SkillFault[]> {
  const { names, over, listed } = await namesOf(home);
  if (!listed) return [{ path: directory, fault: "directory-unreadable" }];
  const faults: SkillFault[] = [];
  if (over > 0) faults.push({ path: directory, fault: "over-limit" });
  for (const id of names) {
    const entry = await lstat(join(home, directory, id)).catch(() => null);
    if (entry?.isFile()) continue;
    const path = pathOf(id);
    const document = await readDocument(home, id);
    if (document === null) {
      const missing =
        entry?.isDirectory() &&
        (await lstat(join(home, path)).then(
          () => false,
          (error: NodeJS.ErrnoException) => error.code === "ENOENT",
        ));
      faults.push({
        path,
        fault: missing ? "document-missing" : "document-unreadable",
      });
      continue;
    }
    const head = readHead(document);
    if (head === null) {
      faults.push({ path, fault: "head-invalid" });
      continue;
    }
    if (head.name === "") faults.push({ path, fault: "name-missing" });
    if (head.description === "")
      faults.push({ path, fault: "description-missing" });
  }
  return faults;
}
