import { expect, test } from "bun:test";
import type {
  SkillGroup,
  SkillHome,
} from "@lazurio/platform/launchpad/skills-view";
import { skillsFound } from "./skillsView";

const group = (name: string, ...skills: [string, string][]): SkillGroup => ({
  kind: "organization",
  root: `organizations/${name}`,
  name,
  avatar: null,
  listed: true,
  unread: 1,
  skills: skills.map(([skill, description]) => ({
    path: `organizations/${name}/.agents/skills/${skill}/SKILL.md`,
    name: skill,
    description,
  })),
});
const homeText = (home: SkillHome) => `Organizace ${home.name}`;
const groups = [
  group("Nabídky", ["doprava", "Ověří cestu."], ["platnost", "Řekne, do kdy."]),
  group("Sklad", ["inventura", "Spočítá zboží a cestu k němu."]),
  group("Prázdná"),
];
const found = (search: string) =>
  skillsFound(groups, search, homeText).map(({ name, unread, skills }) => [
    name,
    unread,
    ...skills.map((skill) => skill.name),
  ]);

test("the search goes over the name, the description and whose it is, without case and accents", () => {
  expect(found("DOPRAVA")).toEqual([["Nabídky", 0, "doprava"]]);
  expect(found("cestu")).toEqual([
    ["Nabídky", 0, "doprava"],
    ["Sklad", 0, "inventura"],
  ]);
  // Every word, wherever it stands.
  expect(found("nabidky  rekne")).toEqual([["Nabídky", 0, "platnost"]]);
  expect(found("organizace").length).toBe(2);
  expect(found("nic takového")).toEqual([]);
  // Nothing searched is everything, an Organization without a skill included.
  expect(skillsFound(groups, " ", homeText)).toBe(groups);
});
