import { expect, test } from "bun:test";
import type {
  SkillGroup,
  SkillHome,
} from "@lazurio/platform/launchpad/skills-view";
import { skillAt, skillPlace, skillsFound, skillsShown } from "./skillsView";

const group = (name: string, ...skills: [string, string][]): SkillGroup => ({
  kind: "module",
  root: `organizations/example/${name}`,
  name,
  organization: "Example Works",
  stone: null,
  unread: 1,
  skills: skills.map(([skill, description]) => ({
    path: `organizations/example/${name}/.agents/skills/${skill}/SKILL.md`,
    name: skill,
    description,
  })),
});
const homeText = (home: SkillHome) => `${home.name} ${home.organization}`;
const groups = [
  group("Nabídky", ["doprava", "Ověří cestu."], ["platnost", "Řekne, do kdy."]),
  group("Sklad", ["inventura", "Spočítá zboží a cestu k němu."]),
];
const found = (search: string) =>
  skillsFound(groups, search, homeText).map(({ name, skills }) => [
    name,
    ...skills.map((skill) => skill.name),
  ]);

test("the search goes over the name, the description and the home, without case and accents", () => {
  expect(found("DOPRAVA")).toEqual([["Nabídky", "doprava"]]);
  expect(found("cestu")).toEqual([
    ["Nabídky", "doprava"],
    ["Sklad", "inventura"],
  ]);
  // Every word, wherever it stands.
  expect(found("nabidky  rekne")).toEqual([["Nabídky", "platnost"]]);
  expect(found("example").length).toBe(2);
  expect(found("nic takového")).toEqual([]);
  expect(skillsFound(groups, " ", homeText)).toBe(groups);
});

test("a long group shows five skills, one more only where the button would take its place", () => {
  const long = (count: number) =>
    group(
      "Long",
      ...Array.from({ length: count }, (_, index): [string, string] => [
        `s${index}`,
        "x",
      ]),
    );
  expect(skillsShown(long(6), false).length).toBe(6);
  expect(skillsShown(long(7), false).length).toBe(5);
  expect(skillsShown(long(7), true).length).toBe(7);
});

test("a skill's place is its file, and no other place of Apps is one", () => {
  const path = "organizations/Škola a dům/.agents/skills/100 %/SKILL.md";
  expect(skillPlace(skillAt(path))).toBe(path);
  for (const at of ["", "skills", "skills/", "templates", "new/example"])
    expect(skillPlace(at)).toBeNull();
});
