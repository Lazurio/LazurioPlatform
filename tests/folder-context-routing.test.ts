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
        agents.indexOf("\n## ", agents.indexOf(heading)),
      );
      expect(agents).toContain(heading);
      expect(routing).toContain("manual/working-here.md");
      expect(routing).toContain("lazurio module list");
      expect(routing).toContain("runtime.url");
      expect(routing).toContain(
        locale === "cs" ? "vyžádej název Organizace" : "ask the user",
      );
      expect(routing).toContain(
        locale === "cs"
          ? "Integrace nejsou katalog modulů. Nástroj vybírej podle aplikace."
          : "Identify apps first. Integrations cannot replace module catalogs.",
      );

      const manual = outputs["manual/working-here.md"];
      expect(manual).toContain(
        locale === "cs"
          ? "Dodrž kaskádu pro roli, osobní overlay, workspace a modul včetně bližšího `AGENTS.md`."
          : "Follow the role, person overlay, workspace and module cascade including nearer `AGENTS.md` files.",
      );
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
          ? "modulu jiné Organizace"
          : "another Organization's Modules";
      const personal = journey.preset === "hosted-personal";
      expect(routing).toContain(
        locale === "cs"
          ? `Před hledáním aplikace${personal ? "" : " či modulu jiné Organizace"} i ověřením \`runtime.url\` čti „Najdi správné místo“ (\`manual/working-here.md\`).`
          : `Before finding apps${personal ? "" : " or another Organization's Modules"} or verifying \`runtime.url\`, read “Find the right place” (\`manual/working-here.md\`).`,
      );
      if (journey.preset === "hosted-personal") {
        expect(routing).not.toContain(guests);
        expect(manual).not.toContain("workspace/<Org>_GEN3/");
      } else {
        expect(routing).toContain(guests);
        for (const text of [
          "`workspace/<Org>_GEN3/<",
          "home_organization",
          "guests",
          "restricted",
          locale === "cs"
            ? "Před prací čti `README.md` a `AGENTS.md` ve složce i modulu"
            : "Before work, read `README.md` and `AGENTS.md` in both the folder and the Module",
          locale === "cs"
            ? "Bez jejích práv na GitHubu chybí jen tento modul"
            : "Without its GitHub permissions only that Module is absent",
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
        // The catalog is for the verified destination only. No local or
        // unscoped Organization lookup belongs in a Personal Environment.
        const destination =
          locale === "cs" ? "Až v cíli" : "Only at the destination";
        expect(routing).toContain(destination);
        expect(routing.slice(0, routing.indexOf(destination))).not.toContain(
          "lazurio organization list",
        );
        expect(routing.match(/lazurio organization list/g)).toHaveLength(1);
        expect(routing.indexOf("t3_environment_links")).toBeGreaterThan(-1);
        expect(routing.indexOf("t3_environment_links")).toBeLessThan(
          routing.indexOf(destination),
        );
        expect(routing).toContain(
          locale === "cs" ? "Pracovním Prostředí" : "Work Environment",
        );
      } else {
        expect(routing).toContain("lazurio organization list --json");
        expect(routing).toContain("AGENTS.md");
      }
    }
});

test("the destination resolves the actual checkout and reads local rules before discovery or advice", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    for (const doc of [
      outputs["AGENTS.md"],
      outputs["manual/working-here.md"],
    ]) {
      const lookup = cs
        ? "Ověř práva. Až v cíli zjisti `<org>` (`directory` z `lazurio organization list --json`"
        : "Verify rights. Only at the destination get `<org>` (`directory` via `lazurio organization list --json`";
      const before = cs
        ? "Hned otevři `organizations/<org>/AGENTS.md` a odkazovaný postup před radou i věcným hledáním včetně manuálu."
        : "First open `organizations/<org>/AGENTS.md` and the referenced procedure before advice or research, manuals included.";
      const evidence = cs
        ? "Cituj zdroj. Mezery přiznej, nehádej."
        : "Cite sources. Name gaps. Never guess.";
      if (doc === outputs["manual/working-here.md"])
        expect(doc).toContain(
          cs
            ? "Nejasný pojem neposílej do veřejného vyhledávání ani nenahrazuj jmenovcem. Význam potvrď v aktuálním zdroji, úryvek nestačí."
            : "Never search publicly for an ambiguous workplace term or substitute a namesake. Verify meaning at the current source, beyond snippets.",
        );
      const general = cs
        ? "Obecné dotazy nevyžadují data Organizací."
        : "General questions skip Organization lookup.";
      const ask = cs
        ? "Bez jasného cíle před čtením osobních či organizačních dat vyžádej název Organizace nebo odkaz na práci."
        : "Without a clear target, ask the user for an Organization name or work link before reading personal or Organization data.";
      const local = cs
        ? "K výslovnému dotazu na zdejší postup čti jen pravidla Organizace ověřené přidělením."
        : "If asked specifically about rules here, verify assignment. Read only that Organization’s rules.";
      const work =
        c.preset === "hosted-organization-personal" &&
        githubIdentity(c.preset, c.machine) !== "none";
      expect(doc.includes(local)).toBe(work);
      const steps = [general];
      if (c.preset !== "hosted-personal") {
        steps.push(
          cs
            ? "I pro radu ověř Organizaci ze zadání, předání či vlákna podle přidělení. Ověřený cíl znovu nepotvrzuj."
            : "Check task, handoff or thread against Organization assignments, even for advice. Never reconfirm verified targets.",
        );
        if (work) steps.push(local);
        steps.push(
          cs
            ? "Owner, Team, složka ani podobnost nestačí."
            : "Owner, Team, folders and similarity never suffice.",
        );
      }
      steps.push(ask, lookup);
      let previous = -1;
      for (const step of steps) {
        expect(doc).toContain(step);
        const index = doc.indexOf(step);
        expect(index).toBeGreaterThan(previous);
        previous = index;
      }
      expect(doc.split(ask)).toHaveLength(2);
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
        expect(doc).toContain(
          cs
            ? "Ověř identitu a aktuální práva."
            : "Verify identity and permissions live.",
        );
        expect(doc).toContain(
          cs ? "Pokračuj v nezávislé práci." : "Continue independent work.",
        );
      }
      const route = doc.split("\n").find((line) => line.includes(lookup));
      if (!route) throw new Error(`Missing checkout rule: ${lookup}`);
      expect(route).toContain(
        cs
          ? "či strom exportu, nikdy slug ani jméno)."
          : "or exported tree, never names or slugs).",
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

test("local rules precede even a substantive manual search, while routing guidance stays available", () => {
  for (const c of compositions()) {
    const cs = c.profile.locale === "cs";
    const outputs = renderOutputs(c);
    const manual = outputs["manual/working-here.md"];
    const root = outputs["AGENTS.md"];
    const checkout = "`organizations/<org>/AGENTS.md`";
    const priority = cs
      ? "před radou i věcným hledáním včetně manuálu."
      : "before advice or research, manuals included.";
    const verify = cs
      ? "Postup k ověření cíle čti kdykoli."
      : "You can always read target verification instructions.";
    const rule = root.split("\n").find((line) => line.includes(checkout));
    if (!rule) throw new Error("Missing destination instructions");
    expect(rule).toContain(priority);
    expect(manual.split(rule)).toHaveLength(2);
    expect(manual.indexOf(verify)).toBeGreaterThan(-1);
    expect(manual.indexOf(verify)).toBeLessThan(manual.indexOf(rule));
    expect(manual).toContain(
      cs
        ? "Přidělení a cesta dokládají zdroj pravidel, nepovolují další přístup. Chybí-li pravidlo, řekni které."
        : "Assignment and path locate rules, granting no further access. Identify missing rules.",
    );
    expect(manual).toContain(
      cs
        ? "Použij přesné `runtime.url` zdravé aplikace či odkaz z Launchpadu."
        : "Take the exact healthy `runtime.url` or Launchpad link.",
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
          ? "Stejný název ve více Organizacích, neurčený PR ani obecný manuál cíl neurčují. Neprocházej kandidáty."
          : "Matching titles across Organizations, an unspecified PR or a general manual cannot identify the target. Never search candidates.",
      );
      for (const doc of [manual, outputs["AGENTS.md"]]) {
        expect(doc).not.toContain("Váháš-li, zeptej se před čtením.");
        expect(doc).not.toContain("If unsure, ask the user before reading.");
        expect(doc).toContain(
          cs
            ? "Bez jasného cíle před čtením osobních či organizačních dat vyžádej název Organizace nebo odkaz na práci."
            : "Without a clear target, ask the user for an Organization name or work link before reading personal or Organization data.",
        );
        expect(doc).toContain(
          cs
            ? "Ověřený cíl znovu nepotvrzuj."
            : "Never reconfirm verified targets.",
        );
      }
    }
  }
});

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
    if (!writes) {
      expect(pr).toBeUndefined();
      expect(handover).toBeUndefined();
      continue;
    }
    if (!pr || !handover) throw new Error("Missing PR or handover section");
    const rule = cs ? "„Najdi správné místo“" : "“Find the right place”";
    const path = "`organizations/<org>/AGENTS.md`";
    expect(manual.split(path)).toHaveLength(2);
    const discovery = manual
      .split(cs ? "### Najdi správné místo" : "### Find the right place")[1]
      ?.split("\n#")[0];
    expect(discovery).toContain(path);
    expect(discovery).toContain(
      cs ? "odkazovaný postup" : "referenced procedure",
    );
    for (const section of [pr, handover]) {
      const first = section.split("\n")[1] ?? "";
      expect(first).toContain(rule);
      expect(manual.indexOf(path)).toBeLessThan(manual.indexOf(section));
    }
    expect(pr.split("\n")[1]).toContain(
      cs ? "I u dotazu na Draft PR" : "Even for a question about a Draft PR",
    );
    expect(pr).toContain(
      cs
        ? "dolož z místního postupu, zda změna vyžaduje plán a co pokrývá"
        : "cite the local procedure for when a plan is required and what it covers",
    );
    expect(pr).toContain("gh pr create --draft");
    expect(handover).toContain(
      cs
        ? "Publikuj jen v mezích platného mandátu."
        : "Publish only within a valid mandate.",
    );
    expect(discovery).toContain(
      cs ? "Mezery přiznej, nehádej." : "Name gaps. Never guess.",
    );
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
      cs ? "Před obecným postupem Git" : "Before the general Git procedure",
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
        ? "dolož z místního postupu rozsah předání, kdo přebírá hlídání PR a kdo odpovídá za posudek"
        : "cite the local procedure for scope, who takes over PR monitoring and who is responsible for review",
    );
    expect(handover).toContain(
      cs
        ? "Delegováním odpovědnost nepředáváš."
        : "Delegating does not transfer responsibility.",
    );
  }
});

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
          ? "V mezích práv otevírat pull requesty a zapisovat issue"
          : "Within your rights, open pull requests and file issues",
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
    expect(agents).toContain(`${proposal}\n${prep}`);
    expect(proposal).toContain(
      cs ? "Zmiň živě ověřené" : "Mention path owners",
    );
    const escalation = cs
      ? "U repozitáře jen pro čtení nežádej o zápis"
      : "Do not request write access for a read-only repository";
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
          "`t3_environment_links`, jinak spravované SSH",
          "Nepáruj. Bez ověřené cesty či práv zastav krok",
          "bez vlastních aliasů, `-J` či `-A`",
          "Do Týmového dvěma kroky přes své Pracovní. Chybějící cestu nahlas.",
        ]
      : [
          "`t3_environment_links`, otherwise managed SSH",
          "Never pair. Without a verified route or rights stop",
          "No custom aliases, `-J` or `-A`",
          "Reach Team in two steps via your Work Environment. Report missing routes.",
        ])
      expect(agents).toContain(rule);
    expect(manual).toContain(
      cs
        ? "Chybí-li propojení nebo selže, použij pouze spravované SSH."
        : "If a link is missing or fails, use only managed SSH.",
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
        const choice = cs
          ? "vyžádej název Organizace nebo odkaz na práci"
          : "ask the user for an Organization name or work link";
        expect(doc).toContain(choice);
        const brief = cs
          ? "Předej jen ověřenou cílovou Organizaci, úkol, meze a požadovaný výsledek či doklad"
          : "Send only the verified target Organization, task, constraints and required result or evidence";
        expect(doc).toContain(brief);
        expect(doc.indexOf(choice)).toBeLessThan(doc.indexOf(brief));
        expect(doc).toContain("lazurio module list personalspace");
        expect(doc.indexOf(brief)).toBeLessThan(
          doc.indexOf("lazurio module list personalspace"),
        );
        expect(doc).toContain(
          cs ? "ověřených přidělení" : "verified assignments",
        );
        expect(doc).toContain(
          cs ? "Za výsledek odpovídáš ty." : "You remain responsible.",
        );
        expect(doc).toContain(
          cs
            ? "nikdy soukromý kontext, Personalspace, Brain ani přihlášení"
            : "never private context, Personalspace, Brain or sign-ins",
        );
        expect(doc).toContain(
          cs
            ? "před čtením osobních či organizačních dat"
            : "before reading personal or Organization data",
        );
        expect(doc.indexOf(choice)).toBeLessThan(
          doc.indexOf("lazurio module list personalspace"),
        );
        expect(doc).toContain(
          cs
            ? "výsledek s bezpečným ověřitelným dokladem"
            : "result with safe, verifiable evidence",
        );
        expect(doc).not.toMatch(
          /Tady začni v osobním|start with the Owner's personal|U otázky na člověka, Organizaci|For a question about a person, an Organization/,
        );
      }
      const rights = cs
        ? "Bez ověřené cesty či práv zastav krok"
        : "Without a verified route or rights stop";
      expect(a).toContain(rights);
      expect(a).toContain("lazurio organization list --json");
      expect(a.indexOf(rights)).toBeLessThan(
        a.indexOf("lazurio organization list --json"),
      );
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
    const outputs = renderOutputs(c);
    const a = outputs["AGENTS.md"];
    const cs = c.profile.locale === "cs";
    expect(a).toContain(cs ? "Vlastní úkol" : "Your own task");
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
        : "Do not request write access for a read-only repository",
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
