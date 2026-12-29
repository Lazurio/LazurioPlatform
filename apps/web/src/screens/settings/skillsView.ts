import type {
  SkillGroup,
  SkillHome,
} from "@lazurio/platform/launchpad/skills-view";
import { searchable } from "../files/filesView";

// Pure rules of the section Skills. Which skills there are, whose, and who
// may change them, is the Launchpad's (src/launchpad/skills-view.ts).

/** The groups with what the search leaves of them, over a skill's name, its
 * description and whose it is as the section says it. */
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
