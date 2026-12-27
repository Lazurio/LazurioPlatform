import type { Skill } from "../folder/read-skills";
import type { Catalog, CatalogOrganization } from "../organizations/catalog";
import { guestName, guestStone, moduleName, moduleStone } from "./apps-view";
import { organizationName } from "./catalog-view";

// Whose skills the Launchpad lists and what it answers (F76's addendum of
// 2026-12-27). Pure: the server and the Skills page of Apps share it.

/** What a skill belongs to: an Organization as a whole, one module, the
 * personal space, or Lazurio's Folder with what every agent here has. */
export type SkillHome = Readonly<{
  kind: "organization" | "module" | "personal" | "folder";
  /** Its directory, relative to the Folder; the empty one is the Folder. */
  root: string;
  /** Null for the personal space and the Folder, which the page names. */
  name: string | null;
  /** A module's Organization; null for one of the personal space. */
  organization: string | null;
  /** A module's picture. */
  stone: string | null;
}>;

/** A skill as the page has it. `path` is its file, relative to the Folder. */
export type ListedSkill = Pick<Skill, "path" | "name" | "description">;

export type SkillGroup = SkillHome &
  Readonly<{
    skills: readonly ListedSkill[];
    /** How many more it has that cannot be read or are over the bound. */
    unread: number;
  }>;

/** The answer of `GET /api/skills`. */
export type SkillsAnswer = Readonly<{
  kind: "skills";
  groups: readonly SkillGroup[];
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
  /** Lazurio writes this one: a change made here would be lost. */
  managed: boolean;
  text: readonly TextNode[];
}>;

/** Every place agents of this Folder work in that may have skills, as Apps
 * orders and names them: each Organization with its modules, the personal
 * space with its own, and the Folder. `personal` is the directory of the
 * verified personal space. `refused` are the checkouts GitHub refused at the
 * last synchronization, relative to the Folder: a copy left here after its
 * access ended says nothing, and without its Organization no module does. */
export function skillHomes(
  catalog: Catalog,
  personal: string | null,
  refused: ReadonlySet<string>,
): readonly SkillHome[] {
  const of = (
    group: CatalogOrganization,
    root: string,
    name: string | null,
  ): SkillHome[] => {
    if (refused.has(root)) return [];
    const module = { kind: "module", organization: name } as const;
    const homes: SkillHome[] = [
      {
        kind: name === null ? "personal" : "organization",
        root,
        name,
        organization: null,
        stone: null,
      },
      ...group.modules
        .filter((each) => each.absent === undefined)
        .map((each) => ({
          ...module,
          root: `${root}/${each.path}`,
          name: moduleName(each),
          stone: moduleStone(each).src,
        })),
      ...(group.guests ?? [])
        .filter((each) => each.checkedOut)
        .map((each) => ({
          ...module,
          root: `${root}/${each.path}`,
          name: guestName(each),
          stone: guestStone(each).src,
        })),
    ];
    return homes.filter((home) => !refused.has(home.root));
  };
  return [
    ...catalog.organizations.flatMap((each) =>
      of(each, `organizations/${each.directory}`, organizationName(each)),
    ),
    ...(personal === null || catalog.personalspace === undefined
      ? []
      : of(catalog.personalspace, personal, null)),
    {
      kind: "folder",
      root: "",
      name: null,
      organization: null,
      stone: null,
    },
  ];
}
