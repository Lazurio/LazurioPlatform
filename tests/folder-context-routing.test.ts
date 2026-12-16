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
      const personal = journey.preset === "hosted-personal";
      const heading = personal
        ? locale === "cs"
          ? "## Kontext"
          : "## Context"
        : locale === "cs"
          ? "## Nejdřív dohledat kontext"
          : "## Find the context first";
      expect(agents).toContain(heading);
      const routing = agents.slice(
        agents.indexOf(heading),
        agents.indexOf("\n## ", agents.indexOf(heading)),
      );
      expect(routing).toContain("manual/working-here.md");
      const work =
        journey.preset === "hosted-organization-personal" &&
        githubIdentity(journey.preset, journey.machine) !== "none";
      const targeted = personal || work;
      expect(routing.includes("lazurio module list")).toBe(!targeted);
      expect(routing).toContain("runtime.url");
      expect(routing).toContain(
        locale === "cs" ? "Žádej Organizaci" : "Request Organization",
      );
      if (!targeted)
        expect(routing).toContain(
          locale === "cs"
            ? "Integrace nejsou katalog modulů. Aplikace určí nástroj."
            : "Identify apps first. Integrations aren't module catalogs.",
        );
      const manual = outputs["manual/working-here.md"];
      if (locale === "cs") expect(manual).toContain("### Najdi správné místo");
      if (!personal) {
        expect(manual).toContain(
          locale === "cs"
            ? "kaskády (role, osobní overlay, workspace)"
            : "cascade (role, person overlay, workspace)",
        );
        for (const name of [
          "MAP.md",
          "GLOSSARY.md",
          "lazurio.organization.json",
        ])
          expect(manual).toContain(name);
      }
      if (targeted) {
        expect(manual).toContain(
          locale === "cs"
            ? "Ověř aplikaci před volbou nástroje"
            : "Identify the application before choosing tools",
        );
        expect(manual).toContain(
          locale === "cs"
            ? "pravidla modulu z nejbližšího `AGENTS.md`"
            : "module rules from the nearest `AGENTS.md`",
        );
      }
      expect(manual).toContain("lazurio integrations list --json");
      expect(manual).toContain("gitignore");
      expect(manual).toContain(
        locale === "cs"
          ? "Nula nálezů nevylučuje modul ani naopak."
          : "No match does not exclude a module or vice versa.",
      );
      expect(manual).toContain(
        locale === "cs" ? "obchodní záznam" : "business record",
      );
      // Guest Modules of another Organization (DEV-6694): pointed to from
      // AGENTS.md, taught in general terms by the manual, wherever an
      // Organization can be.
      const guests =
        locale === "cs"
          ? "modulu jiné Organizace"
          : "another Organization's Modules";
      if (targeted) {
        expect(routing).toContain(
          work
            ? locale === "cs"
              ? "(manual/this-machine.md#ověření-cíle)"
              : "(manual/this-machine.md#verify-the-destination)"
            : locale === "cs"
              ? "(manual/working-here.md#najdi-správné-místo)"
              : "(manual/working-here.md#find-the-right-place)",
        );
        expect(routing).toContain(locale === "cs" ? "modul" : "module");
      } else {
        expect(routing).toContain(
          locale === "cs"
            ? "Před hledáním aplikace či modulu jiné Organizace i kontrolou `runtime.url` čti [postup](manual/working-here.md#najdi-správné-místo)."
            : "Before finding apps or another Organization's Modules or verifying `runtime.url`, read “Find the right place” (`manual/working-here.md`).",
        );
      }
      if (journey.preset === "hosted-personal") {
        expect(routing).not.toContain(guests);
        expect(manual).not.toContain("workspace/<Org>_GEN3/");
      } else {
        if (!work) expect(routing).toContain(guests);
        expect(manual).toContain(work ? "module_slots" : "homeOrganization");
        for (const text of [
          "`workspace/<Org>_GEN3/<",
          "home_organization",
          ...(work ? [] : ["guests", "homeOrganization"]),
          "restricted",
          locale === "cs"
            ? "Před prací čti `README.md` a `AGENTS.md` ve složce i modulu"
            : "Before work, read `README.md` and `AGENTS.md` in both the folder and the Module",
          locale === "cs"
            ? "Bez jejích práv na GitHubu chybí jen tento modul"
            : "Without its GitHub permissions only that Module is absent",
          "README.md",
          "AGENTS.md",
          locale === "cs" ? "domovské Organizace" : "home Organization",
          locale === "cs" ? "nespouští" : "never starts",
          locale === "cs" ? "pull request" : "pull request",
        ])
          expect(manual).toContain(text);
      }
      if (journey.preset === "hosted-personal") {
        expect(routing).toContain("lazurio organization target <id> --json");
        expect(routing).not.toContain("organizations/<org>");
        expect(routing).toContain(
          locale === "cs"
            ? "jen v přiděleném Pracovním Prostředí"
            : "only in the assigned Work Environment",
        );
      } else {
        expect(routing).toContain(
          work
            ? "lazurio organization instructions <id> --json"
            : "lazurio organization list --json",
        );
        expect(routing).toContain("AGENTS.md");
      }
    }
});

function targetedProfile(c: ReturnType<typeof compositions>[number]) {
  return (
    c.preset === "hosted-personal" ||
    ((c.preset === "hosted-organization-personal" ||
      c.preset === "hosted-organization-sensitive") &&
      githubIdentity(c.preset, c.machine) !== "none")
  );
}

test("the destination resolves the actual checkout and reads local rules before discovery or advice", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    for (const doc of [
      outputs["AGENTS.md"],
      outputs["manual/working-here.md"],
    ]) {
      const lookup = cs
        ? "V cíli ověř identitu a práva. Vstup do cílového `directory` (`<org>`, katalog `lazurio organization list --json`"
        : "At the destination, verify identity and rights. Enter only the target `directory` (`<org>`, catalog `lazurio organization list --json`";
      const before = cs
        ? "Čti `organizations/<org>/AGENTS.md` (od kořene) a odkazovaný postup před radou i hledáním včetně manuálu."
        : "Read `organizations/<org>/AGENTS.md` (Folder-relative) and linked procedure before advice or research, manuals included.";
      const evidence = cs
        ? "Cituj, mezery přiznej, nehádej."
        : "Cite, report gaps, never guess.";
      if (doc === outputs["manual/working-here.md"])
        expect(doc).toContain(
          cs
            ? "Nejasný pojem nehledej veřejně ani nezaměň za jmenovce. Význam ověř v aktuálním zdroji, úryvek nestačí."
            : "Never search publicly for an ambiguous workplace term or substitute a namesake. Verify meaning at the current source, beyond snippets.",
        );
      const root = outputs["AGENTS.md"];
      const personal = c.preset === "hosted-personal";
      const work = targetedProfile(c) && !personal;
      const sensitive = c.preset === "hosted-organization-sensitive";
      const general = targetedProfile(c)
        ? cs
          ? "Obecné dotazy nevyžadují Organizaci."
          : "General questions need no Organization."
        : cs
          ? "Obecné dotazy bez Organizace."
          : "General questions skip Organizations.";
      const ask = work
        ? cs
          ? "Nejasný rozsah? Žádej Organizaci či odkaz před kontrolou práv i čtením."
          : "Unclear scope? Request Organization or link before checks or reading."
        : cs
          ? "Váháš-li, nečti data. Žádej Organizaci či odkaz. Jméno ani slug nejsou cesta."
          : "Unsure? Request Organization or link before access. No paths from names or slugs.";
      const local = cs
        ? "Zdejší postup? Čti a cituj jen místní pravidla."
        : "Rules here? Read and cite local rules only.";
      expect(doc.includes(local)).toBe(work && doc === root);
      if (work)
        expect(outputs["manual/this-machine.md"]).toContain(
          sensitive
            ? cs
              ? "ověř jmenovité přidělení, identitu a místní práva"
              : "verify named assignment, identity and local rights"
            : cs
              ? "ověř jmenovité přidělení, přesné síťové ID, identitu a živá práva"
              : "verify named assignment, exact network ID, identity and live rights",
        );
      const steps = [general];
      if (!personal) {
        steps.push(
          work
            ? cs
              ? "Úkol, vlákno, předání i radu porovnej s přidělením. Ověřený cíl nepotvrzuj."
              : "Match thread, task, handoff and advice to verified assignments. Never reconfirm verified targets."
            : cs
              ? "I radu opři o úkol, předání či vlákno a ověřené přidělení. Ověřený cíl nepotvrzuj."
              : "Match task, handoff or thread to verified assignments, even for advice. Never reconfirm verified targets.",
          cs
            ? "Owner, Team, složka ani podobnost nestačí."
            : "Owner, Team, folder or similarity never suffice.",
        );
      } else
        steps.push(
          cs
            ? "jen ze zadání, vlákna a ověřených přidělení"
            : "by request, thread and verified assignments alone",
        );
      steps.push(
        ask,
        personal
          ? "lazurio organization target"
          : sensitive
            ? cs
              ? "místní cestu"
              : "local path"
            : work
              ? "lazurio organization instructions"
              : lookup,
      );
      const decision = targetedProfile(c) ? root : doc;
      let previous = -1;
      for (const step of steps) {
        expect(decision).toContain(step);
        const index = decision.indexOf(step);
        expect(index).toBeGreaterThan(previous);
        previous = index;
      }
      expect(decision.split(ask)).toHaveLength(2);
      expect(doc).not.toMatch(
        /Váháš-li, zeptej se před čtením|If unsure, ask the user before reading/,
      );
      if (doc === outputs["AGENTS.md"]) {
        expect(doc).toContain(
          cs
            ? "živou identitu a práva."
            : "live identity and rights before connecting",
        );
        expect(doc).toContain(
          cs
            ? "Nejdřív dokonči nezávislou práci."
            : "Finish independent work first.",
        );
      } else {
        if (!targetedProfile(c))
          expect(doc).toContain(
            cs
              ? "V cíli ověř identitu a práva."
              : "At the destination, verify identity and rights.",
          );
        expect(doc).toContain(
          cs ? "Pokračuj v nezávislé práci." : "continue independent work.",
        );
      }
      if (targetedProfile(c)) {
        if (work) {
          expect(root).toContain(
            cs
              ? "(od kořene) a odkazovaný postup před radou i hledáním včetně manuálu."
              : "(Folder-relative) and linked procedure before advice or research, manuals included.",
          );
          expect(outputs["manual/this-machine.md"]).toContain(
            cs ? "Cituj zdroj, nehádej." : "Cite the source, never guess.",
          );
        }
        expect(outputs["manual/working-here.md"]).not.toContain(ask);
        continue;
      }
      const route = doc.split("\n").find((line) => line.includes(lookup));
      if (!route) throw new Error(`Missing checkout rule: ${lookup}`);
      expect(route).toContain(
        cs ? "či ověřený strom exportu)." : "or verified export tree).",
      );
      expect(route).not.toMatch(
        /Až v cíli ověř práva|Only at the destination verify rights/,
      );
      expect(route).toContain(before);
      expect(route).toContain(evidence);
      expect(route.indexOf(lookup)).toBeLessThan(route.indexOf(before));
      expect(route.indexOf(before)).toBeLessThan(route.indexOf(evidence));
      if (c.preset !== "hosted-personal") {
        expect(doc).toContain("lazurio module list");
        expect(doc.indexOf(evidence)).toBeLessThan(
          doc.indexOf("lazurio module list"),
        );
      }
    }
  }
});

for (const locale of ["cs", "en"] as const) {
  test(`Organization work and later searches stay in the selected directory: ${locale}`, () => {
    const cs = locale === "cs";
    const scope = cs
      ? "- Pracuj uvnitř. Vynech kořen Folderu i globy přes Organizace."
      : "- Work inside. Skip Folder root and cross-Organization globs.";
    const inputs = compositions().filter((c) => c.profile.locale === locale);
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      const o = renderOutputs(input);
      const manual = o["manual/working-here.md"];
      for (const doc of [o["AGENTS.md"], manual]) {
        if (targetedProfile(input)) {
          expect(doc).not.toMatch(/organizations\/[*?[]/u);
          if (input.preset !== "hosted-personal") {
            expect(o["AGENTS.md"]).toContain(
              cs
                ? "Pracuj uvnitř bez společného katalogu a globů přes Organizace."
                : "Stay inside. No shared catalogs or cross-Organization globs.",
            );
            expect(manual).toContain(
              cs
                ? "Nepracuj z kořene Folderu."
                : "Never work from the Folder root.",
            );
          }
          continue;
        }
        const lines = doc.split("\n");
        const index = lines.findIndex((line) =>
          line.includes("lazurio organization list --json"),
        );
        expect(index).toBeGreaterThan(-1);
        const route = lines[index];
        if (!route) throw new Error("Missing destination rule");
        expect(route).toContain(
          cs
            ? "Vstup do cílového `directory` (`<org>`,"
            : "Enter only the target `directory` (`<org>`,",
        );
        expect(route).toContain("`organizations/<org>/AGENTS.md`");
        expect(lines[index + 1]).toBe(scope);
        expect(doc.split(scope)).toHaveLength(2);
        expect(doc).not.toMatch(/organizations\/[*?[]/u);
      }
      expect(manual).not.toContain(
        cs
          ? "Pracuj v ověřeném checkoutu podle"
          : "Work in the verified checkout per",
      );
      expect(manual).toContain(
        cs
          ? "Mezi Organizacemi nikdy nekopíruj secrets, zákaznická data, obchodní strategii ani osobní overlaye"
          : "Never copy secrets, customer data, business strategy or personal overlays between Organizations",
      );
      if (targetedProfile(input))
        expect(manual).toContain(
          cs
            ? "použij `rg` jen v ověřeném checkoutu"
            : "use `rg` only in the verified checkout",
        );
      else
        expect(manual).toContain(
          cs
            ? "použij `rg` v checkoutech z manifestu"
            : "use `rg` in declared checkouts",
        );
    }
  });

  test(`only the selected Organization’s directory is needed from the full catalog: ${locale}`, () => {
    const cs = locale === "cs";
    const command = "lazurio organization list --json";
    const sources = compositions().filter((c) => c.profile.locale === locale);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      const o = renderOutputs(source);
      const manual = o["manual/working-here.md"];
      const scope = cs
        ? "Katalog včetně modulů nevypisuj ani nesdílej. Z jediné shody v `organizations` vezmi jen `directory`."
        : "Never print or forward the full catalog including modules. Require one `organizations` match. Extract only its `directory`.";
      if (targetedProfile(source)) {
        for (const text of [o["AGENTS.md"], manual]) {
          expect(text).not.toContain(command);
          expect(text).not.toMatch(
            /lazurio organization (instructions|target).*?(--filter|--folder|\bjq\b)/,
          );
        }
        continue;
      }
      expect(manual).toContain(scope);
      expect(manual).toContain(command);
      expect(manual.indexOf(scope)).toBeLessThan(manual.indexOf(command));
      for (const doc of [o["AGENTS.md"], manual]) {
        expect(doc.match(/lazurio organization list/g)).toHaveLength(1);
        const line = doc.split("\n").find((l) => l.includes(command));
        if (!line) throw new Error("Missing Organization catalog command");
        expect(line).toContain("`lazurio organization list --json`");
        expect(line).not.toMatch(/\bjq\b|--folder|--filter/);
        const steps = [
          cs ? "Žádej Organizaci či odkaz" : "Request Organization or link",
          cs
            ? "V cíli ověř identitu a práva."
            : "At the destination, verify identity and rights.",
          cs
            ? "Vstup do cílového `directory` (`<org>`, katalog"
            : "Enter only the target `directory` (`<org>`, catalog",
          command,
          "`organizations/<org>/AGENTS.md`",
          cs ? "odkazovaný postup" : "linked procedure",
          "lazurio module list <Org> --json",
        ];
        let previous = -1;
        for (const step of steps) {
          const index = doc.indexOf(step);
          expect(index, step).toBeGreaterThan(previous);
          previous = index;
        }
      }
    }
  });
}

test("local rules precede even a substantive manual search, while routing guidance stays available", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    const manual = outputs["manual/working-here.md"];
    const root = outputs["AGENTS.md"];
    const checkout = "`organizations/<org>/AGENTS.md`";
    const priority = cs
      ? "před radou i hledáním včetně manuálu."
      : "before advice or research, manuals included.";
    const verify =
      targetedProfile(c) && c.preset !== "hosted-personal"
        ? cs
          ? "Začni [ověřením](this-machine.md#ověření-cíle)."
          : "[Verify the destination](this-machine.md#verify-the-destination) first."
        : cs
          ? "Postup ověření cíle čti kdykoli."
          : "Read target verification guidance anytime.";
    const position = (part: string) => {
      const index = manual.indexOf(part);
      expect(index, part).toBeGreaterThan(-1);
      return index;
    };
    if (targetedProfile(c)) {
      position(verify);
      if (c.preset !== "hosted-personal") {
        expect(root).toContain(priority);
        const first = position(
          cs
            ? "Nejdřív čti jen pravidla a odkazovaný postup"
            : "Read only rules and the linked procedure first",
        );
        expect(first).toBeGreaterThan(position(verify));
        expect(position("`MAP.md`")).toBeGreaterThan(first);
        expect(position("`lazurio.organization.json`")).toBeGreaterThan(first);
      }
    } else {
      const rule = root.split("\n").find((line) => line.includes(checkout));
      if (!rule) throw new Error("Missing destination instructions");
      expect(rule).toContain(priority);
      expect(manual.split(rule)).toHaveLength(2);
      const ruleIndex = position(rule);
      expect(position(verify)).toBeLessThan(ruleIndex);
      const selection = position(
        cs
          ? "Nejdřív čti jen pravidla a postup. Podklady vyber"
          : "Read only rules and linked procedures first. Select sources",
      );
      expect(selection).toBeGreaterThan(ruleIndex);
      const moduleRule = position(
        cs
          ? "v modulu až podle bližšího `AGENTS.md`"
          : "Apply module `AGENTS.md` before choosing data.",
      );
      expect(moduleRule).toBeGreaterThan(selection);
      for (const source of ["`MAP.md`", "`lazurio.organization.json`"])
        expect(position(source), source).toBeGreaterThan(moduleRule);
    }
    expect(manual).toContain(
      cs
        ? "Cesta a přidělení určují zdroj pravidel, ne úkol či práva. Chybějící pravidlo pojmenuj. Bez práv krok zastav, řekni proč."
        : "Assignment and path locate rules without choosing work or granting rights. Name missing rules. If unauthorized, stop that step, explain and continue independent work.",
    );
    expect(manual).toContain(
      cs
        ? "Použij přesné `runtime.url` zdravé aplikace či odkaz z Launchpadu."
        : "Use the exact healthy `runtime.url` or Launchpad link.",
    );
    expect(manual).toContain(
      cs
        ? "zobrazený cíl v prohlížeči."
        : "confirm the displayed page in the browser.",
    );
  }
});

test("neither a matching title nor an unspecified PR identifies the Organization", () => {
  for (const locale of ["cs", "en"] as const) {
    const cs = locale === "cs";
    for (const machine of [bindings.assignedOperator, bindings.organization]) {
      const outputs = renderOutputs({
        preset: "hosted-organization-personal",
        machine,
        profile: presetProfile("hosted-organization-personal", "linux", {
          locale,
        }),
      });
      const manual = outputs["manual/working-here.md"];
      expect(manual).toContain(
        cs
          ? "Shoda názvů, neurčený PR ani manuál nestačí. Neprocházej kandidáty."
          : "Matching titles, unspecified PRs and manuals never suffice. Never search candidates.",
      );
      for (const doc of [manual, outputs["AGENTS.md"]]) {
        expect(doc).not.toContain("Váháš-li, zeptej se před čtením.");
        expect(doc).not.toContain("If unsure, ask the user before reading.");
        if (doc === manual) {
          expect(doc).toContain(
            cs
              ? "[ověřením](this-machine.md#ověření-cíle)"
              : "[Verify the destination](this-machine.md#verify-the-destination)",
          );
          expect(outputs["manual/this-machine.md"]).toContain(
            cs
              ? "Přejdi jen do `organizations/<directory>/` od kořene Folderu."
              : "Enter only `organizations/<directory>/` from the Folder root.",
          );
          continue;
        }
        expect(doc).toContain(
          cs
            ? "Nejasný rozsah? Žádej Organizaci či odkaz před kontrolou práv i čtením."
            : "Unclear scope? Request Organization or link before checks or reading.",
        );
        expect(doc).toContain(
          cs ? "Ověřený cíl nepotvrzuj." : "Never reconfirm verified targets.",
        );
      }
    }
  }
});

for (const locale of ["cs", "en"] as const) {
  test(`personal Git has no Organization prerequisite (${locale})`, () => {
    const cs = locale === "cs";
    const seen = new Set<string>();
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      if (c.preset !== "hosted-personal" && c.preset !== "local") continue;
      const manual = renderOutputs(c)["manual/working-here.md"];
      const git = manual.split(
        cs ? "\n## Git a GitHub\n" : "\n## Git and GitHub\n",
      )[1];
      if (!git) continue;
      seen.add(c.preset);
      expect(
        git
          .split("\n")[0]
          ?.startsWith(
            cs ? "Při práci pro Organizaci " : "For Organization work, ",
          ),
      ).toBe(true);
      expect(manual).toContain(
        cs
          ? "Změny rozsahu řídí místní pravidla."
          : "Follow local rules for new scope.",
      );
      expect(manual).not.toContain(
        "Nový rozsah řeš podle pravidel Organizace.",
      );
    }
    expect([...seen].sort()).toEqual(["hosted-personal", "local"]);
  });
}

test("PR and handover guidance points to the local procedure before giving defaults", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    const manual = outputs["manual/working-here.md"];
    const writes =
      githubIdentity(c.preset, c.machine) !== "none" &&
      c.preset !== "hosted-organization-sensitive";
    const sections = manual.split(/^## /mu);
    const pr = sections.find((part) =>
      part.startsWith(cs ? "Bez ptaní smíš" : "Without asking you may"),
    );
    const handover = sections.find((part) =>
      part.startsWith(
        cs
          ? "Předání práce a nezávislá vlákna"
          : "Handover and independent threads",
      ),
    );
    for (const tool of [
      "unwatch_pull_request",
      "link_pull_request",
      "pull_request_read",
      "watch_pull_request",
    ]) {
      expect(manual.includes(`\`${tool}\``)).toBe(writes);
      expect(outputs["AGENTS.md"]).not.toContain(tool);
    }
    if (!writes) {
      expect(pr).toBeUndefined();
      expect(handover).toBeUndefined();
      continue;
    }
    if (!pr || !handover) throw new Error("Missing PR or handover section");
    const rule = cs ? "„Najdi správné místo“" : "“Find the right place”";
    const path = "`organizations/<org>/AGENTS.md`";
    const personal = c.preset === "hosted-personal";
    const scoped = targetedProfile(c);
    expect(manual.split(path)).toHaveLength(scoped ? 1 : 2);
    expect(outputs["AGENTS.md"].includes(path)).toBe(!personal);
    const discovery = manual
      .split(cs ? "### Najdi správné místo" : "### Find the right place")[1]
      ?.split("\n#")[0];
    const entry = personal
      ? cs
        ? "[Cesty](this-machine.md#z-tohohle-osobního-remote-environmentu)"
        : "[Routes](this-machine.md#from-this-personal-remote-environment)"
      : scoped
        ? cs
          ? "[ověřením](this-machine.md#ověření-cíle)"
          : "[Verify the destination](this-machine.md#verify-the-destination)"
        : path;
    expect(discovery).toContain(entry);
    if (personal) {
      expect(discovery).toContain(
        cs
          ? "Pro Organizaci nečti osobní data."
          : "Never read personal data for Organization work.",
      );
      expect(outputs["AGENTS.md"]).toContain("lazurio organization target");
    } else {
      expect(discovery).toContain(
        cs ? "odkazovaný postup" : "linked procedure",
      );
    }
    for (const section of [pr, handover]) {
      const first = section.split("\n")[1] ?? "";
      expect(first).toContain(rule);
      expect(manual.indexOf(entry)).toBeLessThan(manual.indexOf(section));
    }
    const plan = pr.split("\n")[1] ?? "";
    expect(plan).toContain(
      cs
        ? "Před plánováním i radou k Draft PR"
        : "Before planning or advising on a Draft PR",
    );
    expect(plan).toContain(
      cs ? "ověř nutnost a rozsah plánu" : "verify plan requirements and scope",
    );
    for (const text of cs
      ? [
          "Chybí-li cíl, žádej Organizaci či odkaz.",
          "Schválený záměr včetně drobností dokonči a ověř v témže PR.",
          "Změny rozsahu řídí místní pravidla. Nový plán vynech jen tehdy, dovoluje-li to ověřené místní pravidlo. Cituj ho.",
        ]
      : [
          "If unclear, ask for the Organization or a link.",
          "Finish and verify approved work, including minor fixes, in the same PR.",
          "Follow local rules for new scope. Skip a new plan only where a verified local rule permits. Cite it.",
        ])
      expect(plan).toContain(text);
    for (const text of cs
      ? [
          "V mezích práv smíš pro změnu v repozitáři založit vlastní worktree, průběžně commitovat a pushovat do větve PR, otevřít PR či issue.",
          "Dotaz ani samostatné review nezakládají PR.",
        ]
      : [
          "Within your rights, create a dedicated worktree for a repository change, commit and push regularly to the PR branch, and open a PR or file an issue.",
          "Questions and standalone reviews require no PR.",
        ])
      expect(pr).toContain(text);
    expect(
      pr.indexOf(cs ? "vlastní worktree" : "dedicated worktree"),
    ).toBeLessThan(pr.indexOf("gh pr create --draft"));
    const ordered = cs
      ? [
          "Po výslovném převzetí celého PR odpovídá za kontroly a čekání jediný příjemce.",
          "Posudek dělá nezávislý recenzent.",
          "Delegát hlídání nezapíná.",
          "V T3 Code podle dostupných nástrojů předávající ukončí hlídání",
          "`unwatch_pull_request`",
          "Příjemce ihned připojí PR (`link_pull_request`)",
          "ověří stav (`pull_request_read`)",
          "pokud čeká na kontroly či posudky",
          "`watch_pull_request`",
          'S příslušným mandátem hlídá až do sloučení (`until: "merged"`)',
        ]
      : [
          "After explicit takeover of the whole PR, one recipient handles checks and waits for results.",
          "Review remains with an independent reviewer.",
          "Delegates never start watches.",
          "In T3 Code, where supported, the previous owner stops watching",
          "`unwatch_pull_request`",
          "The recipient immediately links the PR (`link_pull_request`)",
          "checks its state (`pull_request_read`)",
          "pending checks or reviews",
          "`watch_pull_request`",
          'If authorized, watch through merge (`until: "merged"`)',
        ];
    let last = -1;
    for (const text of ordered) {
      const index = handover.indexOf(text);
      expect(index, text).toBeGreaterThan(last);
      last = index;
    }
    expect(pr).toContain("gh pr create --draft");
    expect(handover).toContain(
      cs
        ? "Publikuj jen v mezích platného mandátu."
        : "Publish only within a valid mandate.",
    );
    if (scoped) {
      expect(discovery).toContain(
        cs ? "Chybějící pravidlo pojmenuj." : "Name missing rules.",
      );
      if (!personal) {
        const verification = outputs["manual/this-machine.md"]
          .split(cs ? "## Ověření cíle\n" : "## Verify the destination\n")[1]
          ?.split("\n#")[0];
        expect(verification).toContain(
          cs ? "Cituj zdroj, nehádej." : "Cite the source, never guess.",
        );
      }
    } else {
      expect(discovery).toContain(
        cs
          ? "Cituj, mezery přiznej, nehádej."
          : "Cite, report gaps, never guess.",
      );
    }
    for (const doc of [outputs["AGENTS.md"], manual]) {
      expect(doc).toContain(
        cs
          ? "Od prvního pushe Draft PR, bez podpory označ PR jako rozpracovaný."
          : "Open a Draft PR at first push. Where unsupported, mark it in progress.",
      );
    }
    const git = sections.find((part) =>
      part.startsWith(cs ? "Git a GitHub" : "Git and GitHub"),
    );
    if (!git) throw new Error("Missing Git procedure");
    const first = git.split("\n")[1] ?? "";
    expect(first).toContain(
      c.preset === "hosted-organization-personal" &&
        githubIdentity(c.preset, c.machine) === "own-sign-in"
        ? cs
          ? "Pro Organizaci před Gitem mimo ověření cíle otevři místní postup („Najdi správné místo“)."
          : "For Organization work, open the local procedure before Git beyond target checks (“Find the right place”)."
        : cs
          ? "Při práci pro Organizaci otevři místní postup před Gitem („Najdi správné místo“)."
          : "For Organization work, open the local procedure before using Git (“Find the right place”).",
    );
    expect(first).toContain(
      cs ? "otevři místní postup" : "open the local procedure",
    );
    expect(manual.indexOf(path)).toBeLessThan(manual.indexOf(git));
    expect(first).toContain(
      cs ? "Najdi správné místo" : "Find the right place",
    );
    expect(manual.indexOf(pr)).toBeLessThan(manual.indexOf(git));
    expect(handover.split("\n")[1]).toContain(
      cs ? "Při předání PR" : "For PR handover",
    );
    expect(handover).toContain(
      cs
        ? "ověř rozsah podle místního postupu"
        : "check the local procedure for scope",
    );
    expect(handover).toContain(
      cs
        ? "Delegováním odpovědnost nepředáváš."
        : "Delegating does not transfer responsibility.",
    );
  }
});

// A finding and a concrete change in the same repository have different
// recipients. Follow the actual section names in each generated profile.
function section(doc: string, title: string) {
  const match = doc
    .split(/^## /mu)
    .find(
      (part) =>
        part.startsWith(`${title}\n`) ||
        part.startsWith(`${title}:`) ||
        part.startsWith(`${title} `),
    );
  if (!match) throw new Error(`Missing section: ${title}`);
  return match;
}

for (const locale of ["cs", "en"] as const) {
  for (const access of ["writer", "public", "sensitive"] as const) {
    test(`module findings and proposals in the responsibility map: ${locale} / ${access}`, () => {
      const cs = locale === "cs";
      const sources = compositions().filter((c) => {
        const profile =
          c.preset === "hosted-organization-sensitive"
            ? "sensitive"
            : githubIdentity(c.preset, c.machine) === "none"
              ? "public"
              : "writer";
        return c.profile.locale === locale && profile === access;
      });
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) {
        const outputs = renderOutputs(source);
        const working = outputs["manual/working-here.md"];
        const map = section(
          outputs["manual/lazurio.md"],
          cs ? "Kdo za co odpovídá" : "Who is responsible for what",
        );
        const row = map
          .split("\n")
          .find((line) =>
            line.includes(cs ? "Správci modulu" : "Module Maintainers"),
          );
        if (!row) throw new Error("Missing module responsibility");
        const proposal = cs
          ? "Repozitář, který jen čteš"
          : "A repository you only read";
        const missing = cs
          ? "Když na něco nemáš práva"
          : "When you lack the rights for something";
        const servers = cs
          ? "Změny serverů a Prostředí"
          : "Changes to servers and Environments";
        const card = cs
          ? "odkaz na kartu Integrace"
          : "a link to the Integration's card";
        expect(row.includes(proposal)).toBe(access === "writer");
        expect(row).toContain("manual/working-here.md");
        expect(row).toContain(
          cs
            ? "jinak Admin Organizace. V Personalspace uživatel."
            : "otherwise the Organization Admin. In Personalspace, the user.",
        );
        expect(map).toContain(servers);
        expect(map).toContain("manual/mechanisms.md");
        expect(section(outputs["manual/mechanisms.md"], servers)).toContain(
          "Deployment Repo",
        );
        expect(map).toContain(
          cs
            ? "žádost Adminovi Organizace"
            : "request to the Organization Admin",
        );
        expect(map).toContain(
          cs ? "do `infra` nic nenavrhuj" : "propose nothing in `infra`",
        );
        expect(map).toContain(
          cs ? "co přesně chybí" : "exactly what is missing",
        );
        const cards =
          source.preset !== "hosted-organization-sensitive" &&
          source.machine?.entry?.audience !== "public";
        expect(map.includes(card)).toBe(cards);
        if (!cards)
          expect(map).not.toMatch(/kart[ěu] Integrace|Integration's card/);
        if (access !== "writer") {
          expect(map).not.toMatch(
            /CODEOWNERS|@|push|pull request|issue|chybějících právech|missing-rights/i,
          );
          expect(map).not.toContain(missing);
          expect(map).not.toContain(proposal);
          expect(row).toContain(
            cs
              ? "předej uživateli podle oddílu Handoff"
              : "to the user per Handoff",
          );
          expect(section(working, "Handoff")).toContain(
            cs
              ? "bez dat, která patří jen sem"
              : "without the data that belong only here",
          );
          continue;
        }
        expect(map).toContain(missing);
        expect(section(working, missing)).toContain(
          cs ? "**Zjisti, kdo to smí.**" : "**Find out who may grant it.**",
        );
        const issues = cs
          ? "Otevřené otázky jdou do GitHub Issues"
          : "Open questions go to GitHub Issues";
        expect(map).toContain(issues);
        expect(section(working, issues)).toContain(
          cs ? "**Před zápisem**" : "**Before filing,**",
        );
        const [route, finding] = row.split(
          cs ? "Nevyřešený nález" : "Report unresolved findings",
        );
        if (!route || !finding) throw new Error("Missing proposal or finding");
        expect(route).toContain(cs ? "Návrh změny" : "Proposed change");
        expect(route).toContain(proposal);
        expect(route).toContain("push");
        expect(route).toContain(cs ? "Publikace" : "Publication");
        expect(route).not.toMatch(/CODEOWNERS|issue|@|pull request/i);
        expect(finding).toContain(
          cs ? "issue v repozitáři modulu" : "issue in the module repository",
        );
        expect(finding).toContain(
          cs
            ? "@zmiň lidi z CODEOWNERS a Správce modulu podle živých práv"
            : "@mention people named by CODEOWNERS and Module Maintainers with verified live rights",
        );
        const procedure = section(working, proposal);
        const publication = cs
          ? "Tvoje práce, Publikace, Release"
          : "Your work, Publication, Release";
        expect(procedure).toContain(publication);
        expect(section(working, publication)).toContain(
          cs ? "**Publikace**" : "**Publication**",
        );
        expect(procedure).toContain(
          cs ? "**S právem push**" : "**With push,**",
        );
        expect(procedure).toContain(
          cs ? "**Bez práva push**" : "**Without push,**",
        );
      }
    });
  }
}

test("only writers describe authorized PR and issue preparation and live human owners", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    const agents = outputs["AGENTS.md"];
    const manual = outputs["manual/working-here.md"];
    const writes =
      githubIdentity(c.preset, c.machine) !== "none" &&
      c.preset !== "hosted-organization-sensitive";
    const preparation = cs
      ? "Otevření PR či issue v mezích práv je příprava."
      : "Opening PRs and issues within your rights is preparation.";
    const heading = cs
      ? "Repozitář, který jen čteš"
      : "A repository you only read";
    for (const doc of [agents, manual])
      expect(doc.includes(preparation)).toBe(writes);
    expect(manual.includes(`## ${heading}`)).toBe(writes);
    expect(agents.includes("CODEOWNERS")).toBe(writes);
    expect(
      manual.includes(
        cs
          ? "V mezích práv smíš pro změnu v repozitáři založit vlastní worktree, průběžně commitovat a pushovat do větve PR, otevřít PR či issue."
          : "Within your rights, create a dedicated worktree for a repository change, commit and push regularly to the PR branch, and open a PR or file an issue.",
      ),
    ).toBe(writes);
    if (!writes) {
      expect(agents).toContain(
        cs
          ? "Technické kontroly ukaž jen při blokaci."
          : "Report only blocking diagnostics.",
      );
      expect(agents).toContain(
        cs
          ? "Nezávislou práci dokonči. Uživateli v závěru uveď nevyřešené otázky, nejistoty a nálezy, co víš, co chybí a komu věc patří"
          : "Finish independent work. Report unresolved questions, uncertainties and findings to the user at the end. Include known facts, gaps and who is responsible",
      );
      expect(agents).not.toContain(
        cs
          ? "Známé nálezy doplň do jejich issue."
          : "Update existing issues for known findings.",
      );
      continue;
    }
    const proposal =
      agents.split("\n").find((line) => line.includes("CODEOWNERS")) ?? "";
    expect(proposal).toContain(heading);
    const prep = agents.split("\n").find((line) => line.includes(preparation));
    if (!prep) throw new Error("Missing preparation rule");
    expect(prep).toContain(cs ? "vlastní worktree" : "dedicated worktree");
    expect(prep).toContain("Draft PR");
    const next = agents.split("\n")[agents.split("\n").indexOf(proposal) + 1];
    expect(next).toContain(
      cs ? "U repozitáře jen pro čtení" : "Never request write access",
    );
    expect(agents).toContain(`${proposal}\n${next}\n${prep}`);
    expect(proposal).toContain(
      cs ? "Zmiň živě ověřené" : "Mention path owners",
    );
    const escalation = cs
      ? "U repozitáře jen pro čtení nežádej o zápis"
      : "Never request write access for read-only repositories";
    expect(agents).toContain(escalation);
    expect(agents.indexOf(proposal)).toBeLessThan(agents.indexOf(escalation));
    expect(manual).toContain(
      cs
        ? "Repozitář, který jen čteš, chybějící právo není."
        : "A repository you only read is not a missing right.",
    );
    expect(proposal).toContain("manual/working-here.md");
    expect(proposal).toContain(
      cs
        ? "Bez něj jen nepřiřazené issue tamtéž, nikdy PR, fork ani jiný push"
        : "Without push, file only an unassigned issue there. No PR, fork or alternate push",
    );
    expect(proposal).toContain(
      cs
        ? "živě ověřené vlastníky cest z CODEOWNERS, jinak Vlastníky Organizace, bez botů"
        : "path owners from CODEOWNERS, otherwise Organization Owners, excluding bots. Verify live on GitHub",
    );
    expect(manual).toContain(
      cs
        ? "Boty vynech. @zmínka stačí, issue jim nepřiřazuj."
        : "Leave bots out. An @mention is enough; do not assign the issue.",
    );
    expect(manual).toContain(
      cs ? "issue zapiš bez @zmínky" : "file the issue without an @mention",
    );
  }
});

test("managed SSH rules constrain SSH without excluding a verified T3 link", () => {
  for (const source of compositions()) {
    if (!source.machine) continue;
    const cs = source.profile.locale === "cs";
    const outputs = renderOutputs(source);
    const agents = outputs["AGENTS.md"];
    const manual = outputs["manual/this-machine.md"];
    expect(agents).not.toMatch(
      /(?:^|[.!?] )(?:Mezi Prostředími jen `ssh|Between Environments use only)/im,
    );
    expect(agents).toContain(
      cs
        ? "Pro SSH mezi Prostředími použij jen `ssh <id>` nastavené Lazuriem"
        : "For SSH between Environments, use only Lazurio-managed `ssh <id>`",
    );
    expect(manual).toContain(cs ? "Pro SSH použij jen" : "For SSH use only");
    expect(manual).toContain(
      cs
        ? "Klíč hostitele nikdy nemaž"
        : "Never remove or accept a host key again",
    );
    if (source.preset !== "hosted-personal") continue;
    for (const rule of cs
      ? [
          "Před předáním (včetně SSH) porovnej `environmentId` s T3.",
          "Nepáruj. Bez ověřené cesty či práv zastav krok",
          "bez vlastních aliasů, `-J` či `-A`",
          "Do Týmového dvěma kroky přes své Pracovní. Chybějící cestu nahlas.",
        ]
      : [
          "Before handoff (including SSH), match T3’s `environmentId`.",
          "Never pair. Without a verified route or rights stop",
          "No custom aliases, `-J` or `-A`",
          "Reach Team in two steps via your Work Environment. Report missing routes.",
        ])
      expect(agents).toContain(rule);
    expect(manual).toContain(
      cs
        ? "Jen při prokázané poruše přenosu použij spravované SSH po nezávislém ověření stejného přidělení, cíle, pinnutého klíče a práv"
        : "Only on proven transport failure use managed SSH after independently verifying the same assignment, destination, pinned key and rights",
    );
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
      const routes = o["manual/this-machine.md"];
      expect(routes).toContain(
        cs
          ? "Pro SSH do jiného Prostředí platí jen cesty"
          : "SSH to another Environment uses only the routes above",
      );
      expect(routes).toContain(
        cs
          ? "s bezpečným ověřitelným dokladem"
          : "with safe, verifiable evidence",
      );
      for (const token of [
        "t3_environment_links",
        "target.environmentId",
        "target.projectId",
        "threadId",
        "t3 auth",
        "t3 environment",
        "lazurio-environments.conf",
      ])
        expect(routes).toContain(token);
      expect(routes).toContain(
        cs ? "Nikdy nežádej párovací kód" : "Never request pairing codes",
      );
      expect(routes).toContain(
        cs
          ? "Potvrzení nenahradí cestu ani práva"
          : "Confirmation grants neither a route nor rights",
      );
      const first = a.indexOf(cs ? "Před hledáním" : "Before searching");
      expect(first).toBeGreaterThan(-1);
      expect(first).toBeLessThan(a.indexOf("lazurio organization target"));
      {
        const doc = a;
        expect(doc).toContain(
          cs
            ? "v přiděleném Pracovním Prostředí"
            : "in the assigned Work Environment",
        );
        const choice = cs
          ? "Žádej Organizaci či odkaz"
          : "Request Organization or link";
        expect(doc).toContain(choice);
        const brief = cs
          ? "Předej jen stejné síťové ID, ověřenou Organizaci, úkol, meze a žádaný výsledek či doklad"
          : "Send only the same network ID, verified Organization, task, limits and required result or proof";
        expect(doc).toContain(brief);
        expect(doc.indexOf(choice)).toBeLessThan(doc.indexOf(brief));
        expect(doc).toContain(
          cs
            ? "Osobní kontext začni Brainem"
            : "Start personal context in Brain",
        );
        expect(doc.indexOf(brief)).toBeLessThan(
          doc.indexOf(
            cs
              ? "Osobní kontext začni Brainem"
              : "Start personal context in Brain",
          ),
        );
        expect(doc).toContain(
          cs ? "ověřených přidělení" : "verified assignments",
        );
        expect(doc).toContain(
          cs ? "Za výsledek ručíš." : "You remain responsible.",
        );
        expect(doc).toContain(
          cs
            ? "nikdy soukromý kontext, Personalspace, Brain ani přihlášení"
            : "never private context, Personalspace, Brain or sign-ins",
        );
        expect(doc).toContain(cs ? "Váháš-li, nečti data." : "before access.");
        expect(doc.indexOf(choice)).toBeLessThan(
          doc.indexOf(
            cs
              ? "Osobní kontext začni Brainem"
              : "Start personal context in Brain",
          ),
        );
        expect(doc).toContain(
          cs
            ? "výsledek s bezpečným ověřitelným dokladem"
            : "results with safe, verifiable evidence",
        );
        expect(doc).not.toMatch(
          /Tady začni v osobním|start with the Owner's personal|U otázky na člověka, Organizaci|For a question about a person, an Organization/,
        );
      }
      const rights = cs
        ? "Bez ověřené cesty či práv zastav krok"
        : "Without a verified route or rights stop";
      expect(a).toContain(rights);
      expect(a).not.toContain("lazurio organization list");
      expect(a).toContain("ssh <id>");
      expect(a.indexOf("lazurio organization target")).toBeLessThan(
        a.indexOf(rights),
      );
      expect(o["manual/working-here.md"]).toContain(
        cs ? "Osobní kontext" : "Personal context",
      );
    }
  }
});

test("questions, repository changes and other threads have distinct scopes", () => {
  for (const c of compositions()) {
    const outputs = renderOutputs(c);
    const a = outputs["AGENTS.md"];
    const cs = c.profile.locale === "cs";
    expect(a).toContain(cs ? "Vlastní úkol" : "Delegate your own task");
    expect(a).toContain(
      cs ? "výslovné přání uživatele" : "explicit user request",
    );
    expect(a).not.toMatch(/Každý úkol děláš|Do every task in/);
    if (githubIdentity(c.preset, c.machine) === "none") {
      expect(outputs["manual/lazurio.md"]).not.toMatch(
        /Zapiš issue|File the issue|file an issue in/,
      );
      expect(outputs["manual/working-here.md"]).not.toMatch(
        /gh pr create|gh pr merge|gh pr ready/,
      );
      expect(a).not.toMatch(
        /zapiš bez ptaní jako GitHub Issue|File an open question|as a PR or issue|jako PR nebo issue/,
      );
      continue;
    }
    if (c.preset === "hosted-organization-sensitive") continue;
    const manual = outputs["manual/working-here.md"];
    for (const entry of cs
      ? [
          "## Worktree disciplína",
          "bez kódu plánu",
          "Kód nevymýšlej. I tehdy platí vlastní worktree, sidecar, PR, ověření, review a Publikace.",
          "v odpojeném checkoutu jeho přesného headu",
          "## Předání práce a nezávislá vlákna (0218)",
          "Výsledek sám ověř.",
          "pokud si přímou koordinaci výslovně nepřeje uživatel",
          "komentář s @zmínkou toho, kdo má další krok",
          "## Podpis agenta na GitHubu",
          "## Když na něco nemáš práva",
          "## Nálezy z review",
          "## Git a GitHub",
        ]
      : [
          "## Worktree discipline",
          "without a plan code",
          "Never invent a code. A dedicated worktree, sidecar, PR, verification, review and Publication rules still apply.",
          "in a detached checkout of its exact head",
          "## Handover and independent threads (0218)",
          "Verify the result yourself.",
          "unless the user explicitly asks for direct coordination",
          "comment with an @mention of whoever has the next step",
          "## The agent's signature on GitHub",
          "## When you lack the rights for something",
          "## Take review findings",
          "## Git and GitHub",
        ])
      expect(manual).toContain(entry);
    expect(manual).toContain("companiesascode.worktree.v1");
    expect(manual).toContain("conversation_origin");
    expect(manual).toContain("Agent: environment <UUID> · T3 thread <UUID>");
    expect(manual).not.toMatch(
      /## (Vlákna se mezi sebou nekoordinují|Threads do not coordinate)/,
    );
    for (const heading of cs
      ? [
          "Worktree disciplína",
          "Předání práce a nezávislá vlákna",
          "Podpis agenta",
          "Nálezy z review",
        ]
      : [
          "Worktree discipline",
          "Handover and independent threads",
          "The agent's signature",
          "Take review findings",
        ])
      expect(a).toContain(heading);
    expect(a).toContain(
      cs
        ? "U repozitáře jen pro čtení nežádej o zápis"
        : "Never request write access for read-only repositories",
    );
    expect(a).toContain(
      c.preset === "hosted-organization-team"
        ? "git push --dry-run origin HEAD"
        : "gh api repos/<owner>/<repo> --jq .permissions.push",
    );
    expect(outputs["manual/working-here.md"]).toContain(
      cs
        ? "Pouhý dotaz nebo volba Organizace není technický nález"
        : "A question or a choice of Organization alone is no technical finding",
    );
    expect(a).toContain(
      cs
        ? "čerstvé schválení přesného headu"
        : "fresh approval of the exact head",
    );
    expect(a).toContain(
      cs ? "Pro změnu v repozitáři" : "For a repository change",
    );
  }
});

// Approval freshness applies only when approval is required. Decisions 0250
// and 0255 distinguish the sole Owner's own change from an operator's PR.
for (const locale of ["cs", "en"] as const) {
  test(`keep approval conditional without weakening merge checks (${locale})`, () => {
    const cs = locale === "cs";
    let checked = 0;
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      const outputs = renderOutputs(c);
      const mechanisms = outputs["manual/mechanisms.md"];
      expect(mechanisms).toContain(
        cs
          ? "je-li Vlastník jediný a vlastního Henryho Organizace nemá, smí ji sám otevřít i sloučit bez schválení."
          : "where the Owner is the only Owner and the Organization has no Henry of its own, the Owner may open and merge it without an approval.",
      );
      expect(mechanisms).toContain(
        cs
          ? "U změny, kterou otevřel provozovatel, schválení Henryho Organizace schválení a sloučení Vlastníkem nenahrazuje."
          : "For a change the server operator opened, an approval by the Organization's Henry never replaces the Owner's approval and merge.",
      );
      const writes =
        githubIdentity(c.preset, c.machine) !== "none" &&
        c.preset !== "hosted-organization-sensitive";
      const root = outputs["AGENTS.md"];
      expect(root).not.toContain(
        cs
          ? "Merge vyžaduje zelené CI a čerstvé schválení"
          : "Merge requires green CI and fresh approval",
      );
      const diagnostics = cs
        ? "Ukaž jen blokující kontroly. Známé nálezy doplň k issue."
        : "Report only blocking diagnostics. Update known issues.";
      expect(root.includes(diagnostics)).toBe(writes);
      if (!writes) {
        expect(root).not.toContain(
          cs
            ? "Dodrž review i pravidla větve."
            : "Follow review and branch rules.",
        );
        expect(root).not.toContain(
          cs ? "Známé nálezy doplň" : "Update known issues.",
        );
        continue;
      }
      const manual = outputs["manual/working-here.md"];
      expect(manual).toContain(
        cs
          ? "Stojí-li merge na schválení"
          : "When the merge rests on an approval",
      );
      expect(manual).toContain("commit.oid");
      expect(manual).toContain("submittedAt");
      expect(manual).toContain("committedDate");
      expect(root).toContain(
        cs
          ? "Dodrž review i pravidla větve. Ověř slučovaný head, zelené CI a (je-li povinné) čerstvé schválení přesného headu."
          : "Follow review and branch rules. Pre-merge, verify SHA, green CI and, if required, fresh approval of the exact head.",
      );
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
}
