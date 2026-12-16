import { expect, test } from "bun:test";
import { githubIdentity, presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";
import { bindings } from "./fixtures/machine-bindings";

function inOrder(text: string, steps: string[]) {
  let previous = -1;
  for (const step of steps) {
    const index = text.indexOf(step);
    expect(index, step).toBeGreaterThan(-1);
    expect(index, step).toBeGreaterThan(previous);
    previous = index;
  }
}

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  for (const personal of [true, false]) {
    test(`one verified network ID, scoped ${personal ? "handoff" : "selection"}: ${locale}`, () => {
      let checked = 0;
      for (const c of compositions()) {
        if (c.profile.locale !== locale) continue;
        const o = renderOutputs(c);
        const root = o["AGENTS.md"];
        const manual = o["manual/working-here.md"];
        const end = manual.indexOf(
          cs ? "## Stabilní aplikace" : "## Stable applications",
        );
        const context = manual.slice(0, end);
        const source = c.preset === "hosted-personal";
        const destination =
          (c.preset === "hosted-organization-personal" ||
            c.preset === "hosted-organization-sensitive") &&
          githubIdentity(c.preset, c.machine) !== "none";
        const target = "lazurio organization target <id> --json";
        const instructions = "lazurio organization instructions <id> --json";
        if (!(personal ? source : destination)) {
          expect(root).not.toContain(personal ? target : instructions);
          continue;
        }
        checked++;
        expect(end).toBeGreaterThan(0);
        for (const [file, contents] of Object.entries(o)) {
          if (!file.startsWith("manual/")) continue;
          for (const line of contents.split("\n")) {
            if (/lazurio module (list|status)\b/u.test(line)) {
              expect(line).toContain(cs ? "celý katalog" : "full catalog");
            }
          }
        }
        for (const text of [root, context]) {
          expect(text).not.toMatch(
            /lazurio (organization list|module (list|status))|organizations\/[?*[]/u,
          );
        }
        const sensitive = c.preset === "hosted-organization-sensitive";
        if (!sensitive) {
          expect(root).toContain(cs ? "síťové ID" : "network ID");
          expect(root).toContain(cs ? "starší verzi" : "older version");
        }
        if (personal) {
          inOrder(root, [
            cs ? "Žádej Organizaci či odkaz" : "Request Organization or link",
            cs ? "Vyžádej rozsah" : "Ask for scope",
            target,
            "`environmentId`",
            cs ? "stejné síťové ID" : "same network ID",
            cs
              ? "Nežádej podklady Organizace"
              : "Never request Organization data",
          ]);
          expect(root).not.toContain("`directory`");
          expect(root).not.toContain("modules.manifest.json");
          expect(o["manual/this-machine.md"]).toContain(
            cs ? "Odmítnutí neobcházej" : "Never bypass a refusal",
          );
        } else {
          inOrder(root, [
            cs ? "Žádej Organizaci či odkaz" : "Request Organization or link",
            cs
              ? "ověř jmenovité přidělení a práva"
              : "verify named assignment and rights",
            ...(sensitive
              ? [cs ? "místní cestu" : "local path"]
              : [instructions, "`directory`"]),
            "`organizations/<org>/AGENTS.md`",
            cs ? "odkazovaný postup" : "linked procedure",
            cs ? "dalším volání" : "subsequent call",
            "lazurio.organization.json",
            "modules.manifest.json",
          ]);
          // Check the module step itself, not the Organization's earlier AGENTS.md.
          const moduleStep = root
            .split("\n")
            .find((line) => line.includes("`lazurio.organization.json`"));
          if (!moduleStep) throw new Error("Missing module lookup in root");
          inOrder(moduleStep, [
            "`lazurio.organization.json`",
            "`modules.manifest.json`",
            cs ? "Uplatni jeho `AGENTS.md`" : "Apply its `AGENTS.md`",
            cs ? "odkazovaný postup" : "linked procedure",
            cs ? "pak vyber data" : "before selecting data",
          ]);
          const heading = cs
            ? "Moduly před službami"
            : "Modules before services";
          const link = `(manual/working-here.md#${heading.toLowerCase().replaceAll(" ", "-")})`;
          inOrder(moduleStep, [link, "`lazurio.organization.json`"]);
          const modules = context.indexOf(`### ${heading}`);
          expect(modules).toBeGreaterThan(0);
          inOrder(context.slice(modules), [
            "lazurio.organization.json",
            "manifests.modules",
            "modules.manifest.json",
            "module_slots",
            "`path`",
            cs ? "pravidla modulu" : "module rules",
            "`AGENTS.md`",
            cs ? "vyber data" : "select data",
          ]);
          const identity = o["manual/this-machine.md"];
          for (const marker of cs
            ? [
                "Neodvozuj cestu z účtu, názvu ani slugu",
                "ověřený export",
                "bez živé identity",
              ]
            : [
                "Never derive paths from logins, names or slugs",
                "verified export",
                "without live identity",
              ]) {
            expect(identity).toContain(marker);
            expect(context).not.toContain(marker);
          }
          for (const marker of cs
            ? ["symlinky", "Bez manifestu", "údržba"]
            : ["symlinks", "Without a manifest", "maintenance"])
            expect(context).toContain(marker);
        }
      }
      expect(checked).toBeGreaterThan(0);
    });
  }
}

for (const locale of ["cs", "en"] as const) {
  test(`direct work and handoff stop at missing support or access: ${locale}`, () => {
    const cs = locale === "cs";
    for (const [preset, machine, route] of [
      ["hosted-organization-personal", bindings.assignedOperator, true],
      ["hosted-organization-sensitive", bindings.sensitive, false],
      // A recorded Work profile still requires live evidence, even when
      // the binding has no named operator or records a different role.
      ["hosted-organization-personal", bindings.organization, true],
      ["hosted-organization-personal", bindings.assignedTeam, true],
      ["hosted-organization-team", bindings.assignedTeam, false],
      ["hosted-organization-team", bindings.assignedServices, false],
      ["hosted-organization-steward", bindings.automated, false],
      ["hosted-organization-personal", bindings.organizationPublic, false],
    ] as const) {
      const o = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const root = o["AGENTS.md"];
      const command = "lazurio organization instructions <id> --json";
      expect(root.includes(command)).toBe(route);
      if (!route) continue;
      inOrder(root, [
        cs
          ? "ověř jmenovité přidělení a práva"
          : "verify named assignment and rights",
        cs ? "Chybí-li, zastav." : "Stop if missing.",
        command,
        cs ? "Předané neměň" : "Keep the handed-off ID",
        cs
          ? "Odmítnutí či nepodporovanou starší verzi vysvětli a zastav"
          : "On refusal or unsupported older versions stop and explain",
        "`directory`",
        cs
          ? "Čti a cituj jen místní pravidla"
          : "Read and cite local rules only",
      ]);
      const context = o["manual/working-here.md"];
      const identity = o["manual/this-machine.md"];
      for (const rule of cs
        ? [
            "Naživo ověř jmenovité přidělení, přesné síťové ID, identitu a živá práva.",
            "Export nedává živá práva. Nikdy na něj sám nepřecházej.",
          ]
        : [
            "For live work verify named assignment, exact network ID, identity and live rights.",
            "An export grants no live access. Never switch to it automatically.",
          ])
        expect(identity).toContain(rule);
      for (const rule of cs
        ? [
            "Bez práv krok zastav, řekni proč. Pokračuj v nezávislé práci.",
            "Závislé podklady nežádej ve stejném volání ani souběžně.",
          ]
        : [
            "If unauthorized, stop that step, explain and continue independent work.",
            "Never request dependent material together or in parallel.",
          ])
        expect(context).toContain(rule);
      expect(root).not.toMatch(
        /lazurio (organization list|module (list|status))/u,
      );
    }
  });
}

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  test(`mixed versions carry the destination gate even over SSH: ${locale}`, () => {
    for (const machine of [bindings.personal, bindings.personalAssigned]) {
      const preset = "hosted-personal";
      const out = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const root = out["AGENTS.md"];
      const routes = out["manual/this-machine.md"];
      const command = "lazurio organization instructions <id> --json";
      // This is a mandatory part of the brief, never a Personal lookup.
      expect(root).not.toContain(command);
      expect(root).toContain(
        cs ? "Přilož podmínku z Cest" : "Include the condition from Routes",
      );
      const brief = routes.split("\n").find((line) => line.includes(command));
      if (!brief) throw new Error("Missing recipient condition");
      expect(brief).toContain(
        cs ? "Povinná podmínka zadání" : "Mandatory condition for every brief",
      );
      expect(brief).toContain(cs ? "musí zde uspět" : "must succeed here");
      inOrder(brief, [
        cs ? "i přes SSH" : "including SSH",
        cs ? "Před hledáním" : "Before searching",
        command,
        cs ? "stejným celým síťovým ID" : "same full network ID",
        cs
          ? "`organizations/<directory>/` od kořene"
          : "`organizations/<directory>/` (Folder-relative)",
        cs ? "vrácená pravidla" : "returned rules",
        cs ? "odkazovaný postup" : "linked procedure",
        cs ? "Až poté vyber podklady" : "Only then select material",
        cs ? "nepodporované verzi" : "unsupported",
        cs ? "zastav" : "stop",
      ]);
      for (const term of cs
        ? ["odmítnutí", "rozporu", "nejistotě", "katalog", "okolí", "odhady"]
        : [
            "refusal",
            "conflict",
            "uncertainty",
            "catalog",
            "neighbors",
            "guesses",
          ])
        expect(brief).toContain(term);
      expect(routes).toContain(
        cs
          ? "`target` neověřuje verzi"
          : "`target` does not verify the recipient’s version",
      );
      expect(routes).toContain(
        cs
          ? "Samotné `unavailable` nestačí"
          : "`unavailable` alone is insufficient",
      );
      expect(routes).not.toMatch(
        /Chybí-li propojení nebo|If the link is missing or/u,
      );
    }
  });

  test(`direct ID uses the exact suffix of the inspected handover: ${locale}`, () => {
    for (const input of compositions().filter(
      (c) => c.profile.locale === locale,
    )) {
      const out = renderOutputs(input);
      const root = out["AGENTS.md"];
      const manual = out["manual/this-machine.md"];
      expect(out["manual/working-here.md"]).not.toContain("context.machine");
      const work =
        (input.preset === "hosted-organization-personal" ||
          input.preset === "hosted-organization-sensitive") &&
        githubIdentity(input.preset, input.machine) !== "none";
      expect(manual.includes("context.machine")).toBe(
        work && input.preset !== "hosted-organization-sensitive",
      );
      const skill = out[".agents/skills/new-module/SKILL.md"];
      expect(skill.includes("lazurio module list")).toBe(
        !work && input.preset !== "hosted-personal",
      );
      expect(skill.includes("manifests.modules")).toBe(work);
      expect(
        out[".agents/skills/module-standard/SKILL.md"].includes(
          cs
            ? "samostatně povolené údržbě"
            : "separately authorized maintenance",
        ),
      ).toBe(work);
      if (!work || input.preset === "hosted-organization-sensitive") continue;
      inOrder(root, [
        cs
          ? "[postup](manual/this-machine.md#ověření-cíle)"
          : "[routing](manual/this-machine.md#verify-the-destination)",
        "lazurio organization instructions <id> --json",
      ]);
      inOrder(manual, [
        cs ? "## Ověření cíle" : "## Verify the destination",
        cs ? "ověřený export" : "verified export",
        "`organizations/<directory>/`",
        "lazurio machine inspect",
        "context.machine",
        "`id`",
        "`-<name>`",
        cs ? "celým jménem" : "entire name",
        cs ? "neprázd" : "nonempty",
        "`<name>.<zone>`",
      ]);
      expect(manual).toContain(
        cs ? "Nevypisuj předání" : "Never print the handover",
      );
      expect(manual).toContain(
        cs ? "Při chybě či rozporu zastav" : "Stop on failure or conflict",
      );
    }
  });

  test(`language survives a custom voice: ${locale}`, () => {
    const voice = "  Custom voice.\n\nKeep this.  ";
    for (const c of compositions().filter((c) => c.profile.locale === locale)) {
      const root = renderOutputs({
        ...c,
        agentVoice: { overrides: { [locale]: voice } },
      })["AGENTS.md"];
      inOrder(root, [
        cs
          ? "Jazyk určuje zadání a adresát"
          : "Request and audience determine language",
        voice,
      ]);
    }
  });
}

// A direct request in an assigned Work Environment does not originate
// from a Personal peer. It must not turn into a bypass after a refusal.
for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  test(`verify direct work locally without bypassing a handoff: ${locale}`, () => {
    let count = 0;
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      const out = renderOutputs(c);
      const root = out["AGENTS.md"];
      const manual = out["manual/this-machine.md"];
      const start = cs
        ? "Přímo lze bez Osobního Prostředí"
        : "Direct requests need no Personal Environment";
      const route =
        c.preset === "hosted-organization-personal" &&
        githubIdentity(c.preset, c.machine) === "own-sign-in";
      expect(manual.includes(start)).toBe(route);
      if (!route) continue;
      count++;
      const anchor = cs ? "#ověření-cíle" : "#verify-the-destination";
      inOrder(root, [
        anchor,
        cs
          ? "ověř jmenovité přidělení a práva"
          : "verify named assignment and rights",
        cs ? "Při převzetí" : "Handoffs require",
        "lazurio organization instructions <id> --json",
        cs ? "(celé síťové ID)" : "(full network ID)",
        cs ? "Předané neměň" : "Keep the handed-off ID",
        cs
          ? "starší verzi vysvětli a zastav"
          : "older versions stop and explain",
        cs ? "Přímý úkol? Ověř cestu." : "Verify direct requests locally.",
        "`directory`",
        "`organizations/<org>/AGENTS.md`",
        cs ? "odkazovaný postup před radou" : "linked procedure before advice",
        cs ? "dalším volání" : "subsequent call",
      ]);
      const gate = manual
        .split(cs ? "## Ověření cíle\n" : "## Verify the destination\n")[1]
        ?.split("\n## ")[0];
      if (!gate) throw new Error("Missing destination procedure");
      inOrder(gate, [
        cs
          ? "přesné síťové ID, identitu a živá práva"
          : "exact network ID, identity and live rights",
        "`organizations/<directory>/`",
        cs
          ? "Při předání jen vrácený adresář a pravidla."
          : "Handoffs require the returned directory and rules.",
        "lazurio machine inspect",
        start,
        cs
          ? "přesnou cestou schválenou Organizací předem"
          : "Organization already approved an exact path",
        cs ? "reálnou cestu" : "real path",
        "GitHub ID",
        cs ? "členství, právo číst" : "membership, read access",
        cs
          ? "ID Organizace i kořenového repozitáře"
          : "Organization and root repository IDs",
        "`origin`",
        cs ? "verzování `AGENTS.md`" : "tracking of `AGENTS.md`",
        cs
          ? "Bez takové cesty použij `instructions`."
          : "Without that path use `instructions`.",
        cs ? "Odmítnutí neobcházej" : "Never bypass refusal",
        cs ? "Při chybě či rozporu zastav" : "Stop on failure or conflict",
      ]);
      expect(gate).not.toMatch(/lazurio (organization|module) list/);
    }
    expect(count).toBeGreaterThan(0);
  });

  test(`read both device procedures before either action: ${locale}`, () => {
    let count = 0;
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      const out = renderOutputs(c);
      const root = out["AGENTS.md"];
      const first = cs
        ? "#přidání-počítače-do-tailnetu"
        : "#adding-a-computer-to-a-tailnet";
      const second = cs
        ? "#připojení-počítače-a-projektu-v-chatgpt-desktopu"
        : "#connecting-a-computer-and-a-chatgpt-desktop-project";
      if (!c.machine) {
        expect(root).not.toContain(second);
        continue;
      }
      count++;
      const line = root.split("\n").find((text) => text.includes(first));
      if (!line) throw new Error("Missing device prerequisites");
      expect(line).toContain(
        cs
          ? "Předem čti [přidání počítače](manual/this-machine.md#přidání-počítače-do-tailnetu) i [připojení projektu](manual/this-machine.md#připojení-počítače-a-projektu-v-chatgpt-desktopu)."
          : "First read [computer admission](manual/this-machine.md#adding-a-computer-to-a-tailnet) and [Desktop setup](manual/this-machine.md#connecting-a-computer-and-a-chatgpt-desktop-project).",
      );
      expect(line).toContain(second);
      expect(line).not.toMatch(/\) (či|nebo|or) \[/u);
    }
    expect(count).toBeGreaterThan(0);
  });
}

// The live, pre-approved direct route must be verifiable without reading
// untrusted rules or doing any substantive work before those checks.
for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  test(`limit early Git to direct target metadata: ${locale}`, () => {
    let checked = 0;
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      const out = renderOutputs(c);
      const root = out["AGENTS.md"];
      const work = out["manual/working-here.md"];
      const entry = out["manual/this-machine.md"];
      const direct =
        c.preset === "hosted-organization-personal" &&
        githubIdentity(c.preset, c.machine) === "own-sign-in";
      const metadata = cs
        ? "Před čtením pravidel ověř v Gitu bez zápisu jen `origin` a verzování `AGENTS.md`."
        : "Before reading rules, limit Git to read-only checks of `origin` and tracking of `AGENTS.md`.";
      const exception = cs
        ? "Mimo ověření cíle čti [Git]"
        : "Beyond target checks, read [Git]";
      const local = cs
        ? "Pro Organizaci před Gitem mimo ověření cíle otevři místní postup"
        : "For Organization work, open the local procedure before Git beyond target checks";
      expect(entry.includes(metadata)).toBe(direct);
      expect(root.includes(exception)).toBe(direct);
      expect(work.includes(local)).toBe(direct);
      if (!direct) continue;
      checked++;
      const route = entry
        .split(cs ? "## Ověření cíle\n" : "## Verify the destination\n")[1]
        ?.split("\n## ")[0];
      if (!route) throw new Error("Missing destination procedure");
      inOrder(route, [
        cs
          ? "Při předání jen vrácený adresář"
          : "Handoffs require the returned directory",
        cs
          ? "přesnou cestou schválenou Organizací předem"
          : "Organization already approved an exact path",
        cs ? "právo číst" : "read access",
        cs
          ? "ID Organizace i kořenového repozitáře"
          : "Organization and root repository IDs",
        metadata,
        cs
          ? "Bez takové cesty použij `instructions`."
          : "Without that path use `instructions`.",
        cs ? "Odmítnutí neobcházej" : "Never bypass refusal",
      ]);
      inOrder(root, [
        cs ? "#ověření-cíle" : "#verify-the-destination",
        "lazurio organization instructions <id> --json",
        "`organizations/<org>/AGENTS.md`",
        exception,
        cs ? "#git-a-github" : "#git-and-github",
        cs
          ? "Před zápisem „Podpis agenta“"
          : "Before posting read “The agent's signature”",
      ]);
      expect(root).not.toContain(
        cs
          ? "Před Gitem čti [Git a GitHub]"
          : "Before Git read [Git and GitHub]",
      );
      expect(work).not.toContain(
        cs
          ? "Při práci pro Organizaci otevři místní postup před Gitem"
          : "open the local procedure before using Git",
      );
    }
    expect(checked).toBe(14);
  });

  test(`verify Publication without disrupting a running service: ${locale}`, () => {
    let checked = 0;
    for (const c of compositions()) {
      if (c.profile.locale !== locale) continue;
      const out = renderOutputs(c);
      const manual = out["manual/working-here.md"];
      const mayPublish =
        c.preset !== "hosted-organization-team" &&
        c.preset !== "hosted-organization-sensitive" &&
        githubIdentity(c.preset, c.machine) !== "none";
      const line = manual
        .split("\n")
        .find((s) =>
          s.startsWith(
            cs
              ? "- Když uživatel Publikaci dovolí"
              : "- When the user allows Publication",
          ),
        );
      expect(Boolean(line)).toBe(mayPublish);
      expect(manual).not.toContain(
        cs ? "aplikaci restartuj" : "restart the application",
      );
      if (!line) continue;
      checked++;
      inOrder(line, [
        cs
          ? "mergni přesný head povolenou metodou"
          : "merge the exact head as allowed by the repo",
        cs ? "Git a GitHub" : "Git and GitHub",
        cs ? "Ukliď worktree" : "Clean up the worktree",
        cs ? "Čistý provozní checkout" : "clean runtime checkout",
        "`git pull --ff-only`",
        cs
          ? "(working-here.md#aplikace-modulů)"
          : "(working-here.md#module-applications)",
        "`runtime.url`",
        cs
          ? "Stabilní ani cizí běh nezastavuj ani nerestartuj."
          : "Never stop or restart stable or other people’s apps.",
        cs ? "Neověřené přiznej." : "Report gaps as unverified.",
      ]);
      expect(line).toContain(
        cs ? "i po Publikaci dat" : "after publishing code or data",
      );
      expect(line).not.toContain("lazurio module stop");
      const apps = manual
        .split(cs ? "## Aplikace modulů\n" : "## Module applications\n")[1]
        ?.split("\n## ")[0];
      if (!apps) throw new Error("Missing module operation prerequisites");
      expect(apps).toContain(cs ? "celý katalog" : "full catalog");
      expect(apps).toContain(
        cs ? "před příkazem i otevřením" : "before commands or opening",
      );
    }
    expect(checked).toBe(38);
  });
}
