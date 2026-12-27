import { join, relative, sep } from "node:path";
import { knownSkillNames } from "../folder/outputs";
import { readListedSkill, readSkills, type Skill } from "../folder/read-skills";
import { withoutRevisionNote } from "../folder/skills";
import type { Catalog } from "../organizations/catalog";
import type { PersonalspaceHolder } from "../organizations/personalspace";
import { skillText } from "./skill-text";
import {
  type ListedSkill,
  type SkillAnswer,
  type SkillHome,
  type SkillsAnswer,
  skillHomes,
} from "./skills-view";

// What the agents of this Environment can do: the skills in the Folder, its
// Organizations and their modules (F76's addendum of 2026-12-27), read-only
// and behind the admission of every read. The server answers them only where
// it serves the screens.
//
// - `GET /api/skills`: every group with the names and descriptions.
// - `GET /api/skills/document?path=<file>`: one of them with its text, read
//   into what the page draws (skill-text.ts). The path is one the list gives;
//   it is looked for among the same homes and the same names, and never
//   opened as it came.

const listPath = "/api/skills";
const documentPath = "/api/skills/document";

/** A file of a home, relative to the Folder. */
const inFolder = ({ root }: SkillHome, path: string) =>
  root === "" ? path : `${root}/${path}`;

const listed = (home: SkillHome, skill: Skill): ListedSkill => ({
  path: inFolder(home, skill.path),
  name: skill.name,
  description: skill.description,
});

export function createSkillsRoutes(
  input: Readonly<{
    folder: string;
    catalog: () => Promise<Catalog>;
    /** The checkouts GitHub refused at the last synchronization, relative to
     * the Folder. */
    refused: () => Promise<ReadonlySet<string>>;
    /** Whose the personal space is, decided for this read. */
    holder: (folder: string) => Promise<PersonalspaceHolder>;
    /** The Launchpad's headers of every answer. */
    headers: Readonly<Record<string, string>>;
  }>,
) {
  const { folder, headers } = input;
  const response = (body: unknown, status = 200) =>
    Response.json(body, { status, headers });

  async function homes(): Promise<readonly SkillHome[]> {
    const [catalog, refused, holder] = await Promise.all([
      input.catalog(),
      input.refused(),
      input.holder(folder),
    ]);
    return skillHomes(
      catalog,
      holder.kind === "held"
        ? relative(folder, holder.directory).split(sep).join("/")
        : null,
      refused,
    );
  }

  async function list(): Promise<SkillsAnswer> {
    const groups = await Promise.all(
      (await homes()).map(async (home) => {
        const { skills, unread } = await readSkills(join(folder, home.root));
        return {
          ...home,
          skills: skills.map((skill) => listed(home, skill)),
          unread,
        };
      }),
    );
    return {
      kind: "skills",
      groups: groups.filter(
        ({ skills, unread }) => skills.length > 0 || unread > 0,
      ),
    };
  }

  async function document(path: string): Promise<SkillAnswer | null> {
    const id = path.split("/").at(-2) ?? "";
    for (const home of await homes()) {
      if (!path.startsWith(inFolder(home, ".agents/"))) continue;
      const read = await readListedSkill(join(folder, home.root), id);
      if (read === null || inFolder(home, read.skill.path) !== path) continue;
      const managed =
        home.kind === "folder" &&
        (knownSkillNames as readonly string[]).includes(id);
      return {
        kind: "skill",
        home,
        skill: listed(home, read.skill),
        managed,
        // The page says in words what the note in such a file does.
        text: skillText(
          managed ? withoutRevisionNote(read.text) : read.text,
          read.skill.name,
        ),
      };
    }
    return null;
  }

  return Object.freeze({
    handles: (path: string) => path === listPath || path === documentPath,
    async handle(request: Request, url: URL): Promise<Response> {
      if (request.method !== "GET")
        return response({ error: "method-not-allowed" }, 405);
      const asked = [...url.searchParams];
      if (url.pathname === listPath)
        return asked.length > 0
          ? response({ error: "invalid-query" }, 400)
          : response(await list());
      const [only, ...more] = asked;
      if (only?.[0] !== "path" || more.length > 0)
        return response({ error: "invalid-query" }, 400);
      const found = await document(only[1]);
      return found === null
        ? response({ error: "not-found" }, 404)
        : response(found);
    },
  });
}
