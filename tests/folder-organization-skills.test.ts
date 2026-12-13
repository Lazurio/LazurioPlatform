import { expect, test } from "bun:test";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { journeys } from "./fixtures/journeys";

// A chat starts in the Folder's root (root decision 0189), where Codex loads
// only the Folder's `.agents/skills` and Claude Code announces a nested
// `.claude/skills` only once it works with a file in that checkout
// (Lazurio/LazurioPlatform#867). Every Environment tells its agents so, in
// the destination's AGENTS.md and in the manual, in both languages.

const agentsLine = {
  cs: "Projdi `organizations/<org>/.agents/skills/`, z kořene Folderu je harness nenačte.",
  en: "Check `organizations/<org>/.agents/skills/`, which the harness misses at the Folder root.",
} as const;

const manualParts = {
  cs: [
    "Codex spuštěný v kořeni Folderu skilly Organizace nenačte (načte je jen spuštěný v jejím checkoutu) a Claude Code je ohlásí, až když pracuješ se soubory v jejím checkoutu.",
    "projdi `name` a `description` ve frontmatteru každého `organizations/<org>/.agents/skills/*/SKILL.md`",
    "Skilly nekopíruj ani neodkazuj do kořene Folderu.",
  ],
  en: [
    "Codex started in the Folder's root does not load the Organization's skills (only when started in its checkout), and Claude Code announces them only once you work with files in its checkout.",
    "go through `name` and `description` in the frontmatter of every `organizations/<org>/.agents/skills/*/SKILL.md`",
    "Never copy or link skills into the Folder's root.",
  ],
} as const;

test("every Environment tells its agents to go through the Organization's skills, which the harness does not load from the Folder's root", () => {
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
      if (journey.preset === "hosted-personal") {
        expect(agents).not.toContain("organizations/<org>/.agents/skills/");
        expect(agents).toContain(
          locale === "cs"
            ? "v přiděleném Pracovním Prostředí podle jeho pravidel"
            : "in the assigned Work Environment under its rules",
        );
      } else expect(agents).toContain(agentsLine[locale]);
      for (const part of manualParts[locale])
        expect([...where, part, manual.includes(part)]).toEqual([
          ...where,
          part,
          true,
        ]);
    }
});
