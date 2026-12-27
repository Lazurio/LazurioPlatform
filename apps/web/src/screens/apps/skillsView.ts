import type {
  SkillGroup,
  SkillHome,
} from "@lazurio/platform/launchpad/skills-view";
import { searchable } from "../files/filesView";

// Pure rules of the Skills page of Apps. Which skills there are, and whose,
// is the Launchpad's (src/launchpad/skills-view.ts).

/** The place of one skill: its file, relative to the Folder. */
export const skillAt = (path: string): string => `skills/${path}`;

/** The file a place of one skill names; null for any other place. */
export const skillPlace = (at: string): string | null =>
  at.startsWith("skills/") && at.length > "skills/".length
    ? at.slice("skills/".length)
    : null;

/** How many skills a group shows before the person asks for the rest. */
const firstShown = 5;

/** The groups with what the search leaves of them, over a skill's name, its
 * description and its home as the page says it. */
export function skillsFound(
  groups: readonly SkillGroup[],
  search: string,
  homeText: (home: SkillHome) => string,
): readonly SkillGroup[] {
  const words = searchable(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return groups;
  return groups
    .map((group) => {
      const home = homeText(group);
      return {
        ...group,
        unread: 0,
        skills: group.skills.filter(({ name, description }) => {
          const text = searchable(`${name} ${description} ${home}`);
          return words.every((word) => text.includes(word));
        }),
      };
    })
    .filter((group) => group.skills.length > 0);
}

/** What of a group is on the page: the first five, or all of it. A rest of
 * one takes no more room than the button for it. */
export const skillsShown = (group: SkillGroup, all: boolean) =>
  all || group.skills.length <= firstShown + 1
    ? group.skills
    : group.skills.slice(0, firstShown);
