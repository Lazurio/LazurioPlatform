import { expect, test } from "bun:test";
import { githubIdentity, presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";
import { journeys } from "./fixtures/journeys";
import { bindings } from "./fixtures/machine-bindings";

// The agent consumes these generated documents, not the source root's rules.
// This checks the instruction contract; it is not evidence of model compliance.
test("every generated Folder teaches context discovery before choosing an app or URL", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const heading =
        locale === "cs"
          ? "## Nejdřív dohledat kontext"
          : "## Find the context first";
      const routing = agents.slice(
        agents.indexOf(heading),
        agents.indexOf(locale === "cs" ? "## Nástroje" : "## Tools"),
      );
      expect(agents).toContain(heading);
      expect(routing).toContain("manual/working-here.md");
      expect(routing).toContain("lazurio module list");
      expect(routing).toContain("runtime.url");
      expect(routing).toContain(locale === "cs" ? "zeptej se" : "ask the user");
      expect(routing).toContain(
        locale === "cs"
          ? "není katalog interních modulů"
          : "is not the internal module catalog",
      );

      const manual = outputs["manual/working-here.md"];
      expect(manual).toContain("MAP.md");
      expect(manual).toContain("GLOSSARY.md");
      expect(manual).toContain("lazurio.organization.json");
      expect(manual).toContain("lazurio integrations list --json");
      expect(manual).toContain("gitignore");
      expect(manual).toContain(
        locale === "cs" ? "Nula nálezů" : "Zero matches",
      );
      expect(manual).toContain(
        locale === "cs" ? "obchodní záznam" : "business record",
      );
      // Guest Modules of another Organization (DEV-6694): pointed to from
      // AGENTS.md, taught in general terms by the manual, wherever an
      // Organization can be.
      const guests =
        locale === "cs"
          ? "Moduly jiné Organizace: `manual/working-here.md`."
          : "Another Organization's Modules: `manual/working-here.md`.";
      if (journey.preset === "hosted-personal") {
        expect(routing).not.toContain(guests);
        expect(manual).not.toContain("workspace/<Org>_GEN3/");
      } else {
        expect(routing).toContain(guests);
        for (const text of [
          "`workspace/<Org>_GEN3/<",
          "home_organization",
          "homeOrganization",
          "README.md",
          "AGENTS.md",
          locale === "cs" ? "domovské Organizace" : "home Organization",
          locale === "cs" ? "nespouští" : "never starts",
          locale === "cs" ? "pull request" : "pull request",
        ])
          expect(manual).toContain(text);
      }
      if (journey.preset === "hosted-personal") {
        expect(routing).toContain("personalspace");
        expect(routing).not.toContain("lazurio organization list");
        expect(routing).toContain(
          locale === "cs" ? "pracovním Environmentu" : "work Environment",
        );
      } else {
        expect(routing).toContain("lazurio organization list --json");
        expect(routing).toContain("AGENTS.md");
      }
    }
});

test("route the request before any lookup, including on a managed route absent from handover", () => {
  for (const locale of ["cs", "en"] as const) {
    const cs = locale === "cs";
    for (const machine of [bindings.personal, bindings.personalAssigned]) {
      const o = renderOutputs({
        preset: "hosted-personal",
        machine,
        profile: presetProfile("hosted-personal", "linux", { locale }),
      });
      const a = o["AGENTS.md"];
      const first = a.indexOf(
        cs ? "Před prvním hledáním" : "Before the first lookup",
      );
      expect(first).toBeGreaterThan(-1);
      expect(first).toBeLessThan(
        a.indexOf("lazurio module list personalspace"),
      );
      for (const doc of [a, o["manual/working-here.md"]]) {
        expect(doc).toContain(
          cs
            ? "v přiděleném Pracovním Prostředí"
            : "in the assigned Work Environment",
        );
        expect(doc).toContain(
          cs ? "výsledek, ověření" : "result, verification",
        );
        expect(doc).not.toMatch(
          /Tady začni v osobním|start with the Owner's personal|U otázky na člověka, Organizaci|For a question about a person, an Organization/,
        );
      }
      expect(a).toContain("t3_environment_links");
      expect(a).toContain("ssh <id>");
      expect(a).toContain(
        cs ? "Bez ověřené cesty" : "Without a verified route",
      );
      expect(o["manual/working-here.md"]).toContain(
        cs ? "Osobní kontext" : "Personal context",
      );
    }
  }
});

test("questions, repository changes and other threads have distinct scopes", () => {
  for (const c of compositions()) {
    const a = renderOutputs(c)["AGENTS.md"];
    const cs = c.profile.locale === "cs";
    if (githubIdentity(c.preset, c.machine) === "none") {
      expect(a).not.toMatch(
        /zapiš bez ptaní jako GitHub Issue|File an open question|as a PR or issue|jako PR nebo issue/,
      );
      continue;
    }
    if (c.preset === "hosted-organization-sensitive") continue;
    expect(a).toContain(
      cs ? "Pro změnu v repozitáři" : "For a repository change",
    );
    expect(a).toContain(cs ? "Vlastní úkol" : "Your own task");
    expect(a).toContain(
      cs ? "výslovné přání uživatele" : "explicit user request",
    );
    expect(a).not.toMatch(/Každý úkol děláš|Do every task in/);
  }
});
