import type { Skill } from "../folder/read-skills";
import type { Catalog } from "../organizations/catalog";
import { githubPhoto } from "../shell/view";
import { organizationName } from "./catalog-view";

// Whose skills the Launchpad lists and what it answers (F76's addenda of
// 2026-12-27 and 2026-12-29). Pure: the server and the section Skills of
// Settings share it.

/** Whose a skill is: an Organization's, whose root repository is the one
 * place it lives in (decision 0249, point 11), or, in a Personal Environment,
 * the person's own. */
export type SkillHome = Readonly<{
  kind: "organization" | "personal";
  /** Its directory, relative to the Folder. */
  root: string;
  /** Null for the person's own, which the page names. */
  name: string | null;
  /** The Organization's picture on GitHub, where one is known. */
  avatar: string | null;
}>;

/** A skill as the page has it. `path` is its file, relative to the Folder. */
export type ListedSkill = Pick<Skill, "path" | "name" | "description">;

export type SkillGroup = SkillHome &
  Readonly<{
    skills: readonly ListedSkill[];
    /** How many more it has that cannot be read or are over the bound. */
    unread: number;
    /** False where not even their names could be read. */
    listed: boolean;
  }>;

/** The answer of `GET /api/skills`. */
export type SkillsAnswer = Readonly<{
  kind: "skills";
  groups: readonly SkillGroup[];
}>;

/** The answer of `GET /api/skills/write`: whether the person may change the
 * skills of one home. What could not be verified is no. */
export type SkillsWriteAnswer = Readonly<{
  kind: "skills-write";
  write: boolean;
}>;

/** What a skill's text is made of (skill-text.ts); headings start at the
 * second level, under the skill's name. */
export type TextTag =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "p"
  | "a"
  | "ul"
  | "ol"
  | "li"
  | "blockquote"
  | "pre"
  | "code"
  | "strong"
  | "em"
  | "del"
  | "br"
  | "hr"
  | "table"
  | "thead"
  | "tbody"
  | "tr"
  | "th"
  | "td";
export type TextCell = "left" | "center" | "right";
export type TextNode =
  | string
  | Readonly<{
      tag: TextTag;
      /** An address on the web, of a link. */
      href?: string;
      /** The first number of an ordered list, where it is not one. */
      start?: number;
      /** Whether an item of a task list is done. */
      checked?: boolean;
      /** The side a table's cell keeps to. */
      align?: TextCell;
      children: readonly TextNode[];
    }>;

/** The answer of `GET /api/skills/document`. */
export type SkillAnswer = Readonly<{
  kind: "skill";
  home: SkillHome;
  skill: ListedSkill;
  text: readonly TextNode[];
}>;

/** Whose skills there may be: each Organization of the Folder and the
 * person's own. `personal` is the directory of the verified
 * personal space, which only a Personal Environment has. `refused` are the
 * checkouts GitHub refused at the last synchronization, relative to the
 * Folder: a copy left here after its access ended says nothing. */
export const skillHomes = (
  catalog: Catalog,
  personal: string | null,
  refused: ReadonlySet<string>,
): readonly SkillHome[] => [
  ...catalog.organizations
    .map(
      (each): SkillHome => ({
        kind: "organization",
        root: `organizations/${each.directory}`,
        name: organizationName(each),
        avatar:
          each.forgeLogin === undefined ? null : githubPhoto(each.forgeLogin),
      }),
    )
    .filter(({ root }) => !refused.has(root)),
  ...(personal === null
    ? []
    : [
        { kind: "personal", root: personal, name: null, avatar: null } as const,
      ]),
];
