import { join, relative, sep } from "node:path";
import { readListedSkill, readSkills, type Skill } from "../folder/read-skills";
import type { Catalog } from "../organizations/catalog";
import type { PersonalspaceHolder } from "../organizations/personalspace";
import { skillText } from "./skill-text";
import {
  type ListedSkill,
  type SkillAnswer,
  type SkillHome,
  type SkillsAnswer,
  type SkillsWriteAnswer,
  skillHomes,
} from "./skills-view";

// The skills of the Organizations in this Environment and, in a Personal one,
// the person's own (F76's addenda of 2026-12-27 and 2026-12-29), read-only
// and behind the admission of every read. The server answers them only where
// it serves the screens.
//
// - `GET /api/skills`: every group with the names and descriptions.
// - `GET /api/skills/document?path=<file>`: one of them with its text, read
//   into what the page draws (skill-text.ts). The path is one the list gives;
//   it is looked for among the same homes and the same names, and never
//   opened as it came.
// - `GET /api/skills/write?root=<home>`: whether the person may change the
//   skills of one home of the list.

const listPath = "/api/skills";
const documentPath = "/api/skills/document";
const writePath = "/api/skills/write";

const listed = ({ root }: SkillHome, skill: Skill): ListedSkill => ({
  path: `${root}/${skill.path}`,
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
    /** Whether GitHub says that the person may write into the root repository
     * of the Organization in this directory of the Folder. */
    writes: (root: string) => Promise<boolean>;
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
        const read = await readSkills(join(folder, home.root));
        return {
          ...home,
          ...read,
          skills: read.skills.map((skill) => listed(home, skill)),
        };
      }),
    );
    return {
      kind: "skills",
      // A directory bound to no Organization on GitHub has no repository a
      // skill could go to, so it is there only for what it holds.
      groups: groups.filter(
        ({ kind, avatar, skills, unread, listed }) =>
          kind === "personal" ||
          avatar !== null ||
          skills.length > 0 ||
          unread > 0 ||
          !listed,
      ),
    };
  }

  async function document(path: string): Promise<SkillAnswer | null> {
    const id = path.split("/").at(-2) ?? "";
    for (const home of await homes()) {
      if (!path.startsWith(`${home.root}/.agents/`)) continue;
      const read = await readListedSkill(join(folder, home.root), id);
      if (read === null || listed(home, read.skill).path !== path) continue;
      return {
        kind: "skill",
        home,
        skill: listed(home, read.skill),
        text: skillText(read.text, read.skill.name),
      };
    }
    return null;
  }

  async function write(root: string): Promise<SkillsWriteAnswer | null> {
    const home = (await homes()).find((each) => each.root === root);
    return home === undefined
      ? null
      : {
          kind: "skills-write",
          write:
            home.kind === "personal" ||
            (await input.writes(root).catch(() => false)),
        };
  }

  const questions = new Map<
    string,
    Readonly<{
      parameter: string;
      answer: (
        value: string,
      ) => Promise<SkillAnswer | SkillsWriteAnswer | null>;
    }>
  >([
    [documentPath, { parameter: "path", answer: document }],
    [writePath, { parameter: "root", answer: write }],
  ]);

  return Object.freeze({
    handles: (path: string) => path === listPath || questions.has(path),
    async handle(request: Request, url: URL): Promise<Response> {
      if (request.method !== "GET")
        return response({ error: "method-not-allowed" }, 405);
      const asked = [...url.searchParams];
      const question = questions.get(url.pathname);
      if (question === undefined)
        return asked.length > 0
          ? response({ error: "invalid-query" }, 400)
          : response(await list());
      const [only, ...more] = asked;
      if (only?.[0] !== question.parameter || more.length > 0)
        return response({ error: "invalid-query" }, 400);
      const found = await question.answer(only[1]);
      return found === null
        ? response({ error: "not-found" }, 404)
        : response(found);
    },
  });
}
