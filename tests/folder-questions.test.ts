import { expect, test } from "bun:test";
import { renderBuddyFolder } from "../src/folder/buddy-gen4";
import { deviceAgentKit } from "../src/folder/device-agent";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

// 0211: replacing the voice must not remove how the agent asks for a decision.
function checkQuestion(text: string, locale: "cs" | "en") {
  const parts =
    locale === "cs"
      ? [
          "Nepředpokládej znalost kontextu",
          "Přímo v otázce",
          "běžnými slovy",
          "proč se ptáš",
          "rozhodnout nebo udělat",
          "dopad každé volby",
          "doporučení zdůvodni",
          "Důležité ceny, počty a termíny uveď",
          "čísla pull requestů a issues ani odkazy na ně",
        ]
      : [
          "Assume no prior context",
          "In the question itself",
          "plain language",
          "why you ask",
          "decide or do",
          "effect of each choice",
          "explain any recommendation",
          "Keep key prices, counts and dates",
          "pull request or issue numbers or links",
        ];
  for (const part of parts) expect(text.includes(part), part).toBe(true);
}

test("working agents get self-contained questions even with a custom voice", () => {
  for (const composition of compositions()) {
    const { locale } = composition.profile;
    const files = renderOutputs({
      ...composition,
      agentVoice: { overrides: { [locale]: "Custom" } },
    });
    checkQuestion(files["AGENTS.md"], locale);
    const manual = files["manual/working-here.md"];
    for (const phrase of locale === "cs"
      ? ["dvě rezervace", "například k přihlášení", "přesné znění beze změn"]
      : [
          "two reservations",
          "such as a sign-in link",
          "exact message unchanged",
        ])
      expect(manual).toContain(phrase);
  }
});

test("Buddy and employees carry the same rule into decisions they relay", () => {
  for (const locale of ["cs", "en"] as const) {
    for (const profile of ["buddy", "employee"] as const) {
      const files = renderBuddyFolder(
        {
          preset: "local",
          machine: null,
          profile: presetProfile("local", "linux", { locale }),
        },
        profile,
      );
      checkQuestion(files["AGENTS.md"], locale);
      const form = files[".agents/skills/buddy-control-plane/SKILL.md"];
      checkQuestion(form, locale);
      expect(form).not.toContain(
        locale === "cs"
          ? "vede na komentář nebo soubor na GitHubu"
          : "leads to a comment or a file on GitHub",
      );
    }
  }
});

test("the connected computer has the rule even before sign-in", () => {
  for (const locale of ["cs", "en"] as const)
    for (const text of Object.values(deviceAgentKit(locale)))
      checkQuestion(text, locale);
});
