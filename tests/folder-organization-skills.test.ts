import { expect, test } from "bun:test";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { journeys } from "./fixtures/journeys";

// A chat starts in the Folder's root (root decision 0189), where Codex loads
// only the Folder's `.agents/skills` and Claude Code announces a nested
// `.claude/skills` only once it works with a file in that checkout
// (Lazurio/LazurioPlatform#867). The destination carries the rule in its
// AGENTS.md and manual. A Personal source sends the task there.

const agentsLine = {
  cs: "Projdi `organizations/<org>/.agents/skills/`, kořen je nenačte.",
  en: "Check `organizations/<org>/.agents/skills/` (not loaded at root).",
} as const;

const manualParts = {
  cs: [
    "Codex načte skilly Organizace jen při spuštění v jejím checkoutu, nikoli v kořeni Folderu. Claude Code je ohlásí až při práci s jejími soubory.",
    "projdi `name` a `description` ve frontmatteru každého `organizations/<org>/.agents/skills/*/SKILL.md`",
    "Skilly nekopíruj ani neodkazuj do kořene Folderu.",
  ],
  en: [
    "Codex loads Organization skills only when started in its checkout, never at the Folder root. Claude Code announces them when working with files there.",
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
        expect(manual).not.toContain("organizations/<org>/.agents/skills/");
        continue;
      } else expect(agents).toContain(agentsLine[locale]);
      for (const part of manualParts[locale])
        expect([...where, part, manual.includes(part)]).toEqual([
          ...where,
          part,
          true,
        ]);
    }
});
