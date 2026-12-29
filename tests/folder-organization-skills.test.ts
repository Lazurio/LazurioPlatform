import { expect, test } from "bun:test";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { journeys } from "./fixtures/journeys";

// A chat starts in the Folder's root (root decision 0189), where Codex loads
// only the Folder's `.agents/skills` and Claude Code announces a nested
// `.claude/skills` only once it works with a file in that checkout
// (Lazurio/LazurioPlatform#867). Every Environment tells its agents so, in
// AGENTS.md and in the manual, in both languages.

const agentsLine = {
  cs: "a její skilly odtud harness nenačte: spusť `lazurio organization skills` a přečti celý každý, který sedí na úkol nebo jeho část (`manual/working-here.md`).",
  en: "where your harness does not load its skills: run `lazurio organization skills` and read in full each one that fits the task or a part of it (`manual/working-here.md`).",
} as const;

const manualParts = {
  cs: [
    "Codex spuštěný v kořeni Folderu skilly Organizace nenačte (načte je jen spuštěný v jejím checkoutu) a Claude Code je ohlásí, až když pracuješ se soubory v jejím checkoutu.",
    "spusť `lazurio organization skills`",
    "projdi `name` a `description` ve frontmatteru každého `organizations/<org>/.agents/skills/*/SKILL.md`",
    "Skilly nekopíruj ani neodkazuj do kořene Folderu.",
  ],
  en: [
    "Codex started in the Folder's root does not load the Organization's skills (only when started in its checkout), and Claude Code announces them only once you work with files in its checkout.",
    "run `lazurio organization skills`",
    "go through `name` and `description` in the frontmatter of every `organizations/<org>/.agents/skills/*/SKILL.md`",
    "Never copy or link skills into the Folder's root.",
  ],
} as const;

test("every Environment tells its agents to list the Organization's skills, which the harness does not load from the Folder's root", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const where = [journey.preset, journey.os, locale];
      const agents = outputs["AGENTS.md"];
      const manual = outputs["manual/working-here.md"];
      expect([...where, agents.includes(agentsLine[locale])]).toEqual([
        ...where,
        true,
      ]);
      for (const part of manualParts[locale])
        expect([...where, part, manual.includes(part)]).toEqual([
          ...where,
          part,
          true,
        ]);
    }
});
