import { expect, test } from "bun:test";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

function ordered(text: string, ...steps: string[]) {
  let previous = -1;
  for (const step of steps) {
    const index = text.indexOf(step, previous + 1);
    expect(index, step).toBeGreaterThan(previous);
    previous = index;
  }
}

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  const inputs = compositions().filter((c) => c.profile.locale === locale);

  test(`Sensitive direct work requires a verified local source: ${locale}`, () => {
    const cases = inputs.filter(
      (c) => c.preset === "hosted-organization-sensitive",
    );
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      const o = renderOutputs(c);
      const root = o["AGENTS.md"];
      const manual = o["manual/working-here.md"];
      const heading = cs ? "## Aplikace modulů" : "## Module applications";
      const app = manual.split(heading)[1]?.split("\n## ")[0] ?? "";
      const status = "lazurio module status";
      expect(app.split(status)).toHaveLength(2);
      ordered(
        app,
        cs ? "celý katalog" : "full catalog",
        cs ? "oprávnění" : "authorization",
        cs ? "zastav" : "stop",
        status,
        "state: stopped",
        "lazurio module start",
        "`status`",
        "healthy: true",
        "runtime.url",
      );
      for (const body of [root, manual.replace(app, "")])
        expect(body).not.toContain(status);
      for (const body of [root, manual])
        expect(body).not.toMatch(
          /lazurio organization (instructions|target|list)|context\.machine|gh (api|repo|auth)|lazurio module list/u,
        );
      ordered(
        root,
        cs ? "jmenovité přidělení" : "named assignment",
        cs ? "místní cestu" : "local path",
        "organizations/<org>/AGENTS.md",
        cs ? "odkazovaný postup" : "linked procedure",
        cs ? "dalším volání" : "subsequent call",
        "lazurio.organization.json",
        "modules.manifest.json",
        "`AGENTS.md`",
        cs ? "pak vyber data" : "before selecting data",
      );
      expect(o["manual/this-machine.md"]).toContain(
        cs ? "Předání tím nenahrazuj" : "Never substitute this for a handoff",
      );
      expect(manual).toContain(
        cs ? "Pokračuj v nezávislé práci" : "continue independent work",
      );
      for (const text of [root, o["manual/this-machine.md"]])
        expect(text).toContain(cs ? "nikdo nepřihlašuje" : "nobody signs in");
      expect(root).toContain(
        cs ? "Předání zde nepřebírej" : "Do not accept handoffs here",
      );
      for (const skill of ["new-module", "module-standard"] as const)
        expect(o[`.agents/skills/${skill}/SKILL.md`]).toContain(
          cs ? "Výstup předej člověku" : "Give the result to the person",
        );
    }
  });

  test(`personal discovery checks the holder before declarations: ${locale}`, () => {
    const cases = inputs.filter(
      (c) => c.preset === "hosted-personal" || c.preset === "local",
    );
    expect(new Set(cases.map((c) => c.preset)).size).toBe(2);
    for (const c of cases) {
      const o = renderOutputs(c);
      const manual = o["manual/working-here.md"];
      const skill = o[".agents/skills/new-module/SKILL.md"];
      const standard = o[".agents/skills/module-standard/SKILL.md"];
      expect(skill).not.toMatch(/lazurio module (list|status) personalspace/u);
      ordered(
        manual,
        cs ? "soukromý checkout" : "private checkout",
        "workspace/<id>/lazurio.module.json",
        cs ? "izolaci" : "isolation",
      );
      ordered(
        skill,
        cs ? "Moduly před službami" : "Modules before services",
        "lazurio.module.json",
        "`AGENTS.md`",
        cs ? "dokumentaci" : "documentation",
        "`module-standard`",
        cs ? "Bez shody" : "Without a match",
        "## 1.",
      );
      expect(skill).toContain(cs ? "více shodách" : "Ask if ambiguous");
      expect(skill).toContain(cs ? "úplném ověření" : "complete verification");
      expect(manual).toContain(
        cs ? "Filtr nestačí" : "Filters cannot prove it",
      );
      for (const text of [standard, skill])
        expect(text).toContain(cs ? "izolaci" : "isolation");
      if (c.preset === "hosted-personal") {
        expect(skill).not.toMatch(/lazurio module (list|status)/u);
        expect(manual).toContain(
          cs
            ? "Pro Organizaci nečti osobní data."
            : "Never read personal data for Organization work.",
        );
        expect(o["AGENTS.md"]).toContain(
          "lazurio organization target <id> --json",
        );
        expect(standard).not.toContain(
          cs ? "modulu a Organizace" : "module's and the Organization's",
        );
      }
    }
  });

  test(`public changes stay local and recoverable: ${locale}`, () => {
    const cases = inputs.filter((c) => c.machine?.entry?.audience === "public");
    expect(new Set(cases.map((c) => c.preset)).size).toBe(2);
    for (const c of cases) {
      const o = renderOutputs(c);
      const manual = o["manual/working-here.md"];
      const trouble = o["manual/troubleshooting.md"];
      expect(o["AGENTS.md"]).toContain(
        cs ? "commitnutou ve worktree" : "committed in the worktree",
      );
      for (const term of cs
        ? [
            "nikdy neklonuj",
            "vnořený repozitář",
            "sidecar",
            "untracked",
            "jen lokální commit",
            "HEAD je na remote",
            "žádný runtime",
            "výslovně opuštěný",
          ]
        : [
            "Never clone",
            "nested repository",
            "sidecar",
            "untracked",
            "local-only commit",
            "HEAD is on the remote",
            "no runtime",
            "explicitly abandoned",
          ])
        expect(manual).toContain(term);
      for (const name of ["new-module", "module-standard"] as const)
        expect(o[`.agents/skills/${name}/SKILL.md`]).toContain(
          cs ? "Zde jen místní změny" : "Only local changes",
        );
      expect(manual).not.toMatch(
        /--force-with-lease|gh pr create|watch_pull_request/u,
      );
      expect(trouble).not.toMatch(/gh repo view|pushni ji|push it and open/u);
      expect(trouble).toContain(
        cs
          ? "nic v něm neměň, ani stashem"
          : "change nothing in it, not even by a stash",
      );
    }
  });
}
