import { expect, test } from "bun:test";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";
import { bindings } from "./fixtures/machine-bindings";

function ordered(text: string, ...steps: string[]) {
  let last = -1;
  for (const step of steps) {
    const at = text.indexOf(step, last + 1);
    expect(at, step).toBeGreaterThan(last);
    last = at;
  }
}
for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  const inputs = compositions().filter((c) => c.profile.locale === locale);
  const chapter = cs ? "## Aplikace modulů" : "## Module applications";
  const link = cs
    ? "working-here.md#aplikace-modulů"
    : "working-here.md#module-applications";
  const catalog = cs ? "celý katalog" : "full catalog";
  const stop = cs ? "zastav" : "stop";
  test(`the Work recipient operates the browser, including fallback: ${locale}`, () => {
    for (const machine of [
      bindings.personalBrowser,
      bindings.personalAssigned,
      bindings.personalEntry,
      bindings.personal,
    ]) {
      const preset = "hosted-personal";
      const o = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const m = o["manual/this-machine.md"];
      const routes =
        m.split(
          cs
            ? "## Z tohohle osobního Remote Environmentu"
            : "## From this personal Remote Environment",
        )[1] ?? "";
      expect(routes).not.toMatch(
        /Verify destination, its `AGENTS.md`|Ověř cíl, jeho `AGENTS.md`/u,
      );
      ordered(
        routes,
        cs ? "Odesílatel" : "Sender",
        "`target`",
        "t3_environment_links",
        "T3",
        cs ? "prokázané poruše přenosu" : "proven transport failure",
        "SSH",
        "unavailable",
        "organization instructions",
        cs ? "vrácená pravidla" : "returned rules",
        cs ? "odkazovaný postup" : "linked procedure",
      );
      const guide = m
        .split(
          cs
            ? "**Prohlížeč pracovního Environmentu.**"
            : "**A work Environment's browser.**",
        )[1]
        ?.split("\n")[0];
      if (machine !== bindings.personalBrowser) {
        expect(guide).toBeUndefined();
        continue;
      }
      expect(guide?.split("lazurio browser done")).toHaveLength(2);
      ordered(
        guide ?? "",
        "T3",
        cs ? "Příjemce" : "recipient",
        cs ? "v cíli" : "at destination",
        cs ? "odkaz" : "link",
        cs ? "poruše přenosu" : "transport failure",
        "SSH",
        "unavailable",
        "lazurio browser window --session",
        "agent-browser --cdp",
        cs ? "předej odkaz" : "share the link",
        cs ? "Odeslání nestačí" : "does not prove takeover",
        cs ? "převzetí záložky" : "user takes over the tab",
        cs ? "prokazatelném konci práce" : "work demonstrably ends",
        "lazurio browser done --session",
        "8 s",
        cs ? "nikdy nenačítej" : "Never load",
      );
    }
    const preset = "hosted-organization-personal";
    const work = renderOutputs({
      preset,
      machine: bindings.organizationBrowser,
      profile: presetProfile(preset, "linux", { locale }),
    });
    expect(work["manual/this-machine.md"]).toContain("lazurio browser window");
    expect(work["manual/working-here.md"]).toContain(
      cs ? "přímo i po předání" : "directly or after handoff",
    );
  });
  test(`foreign tab links stay safe even without a sender browser: ${locale}`, () => {
    const personal = inputs.filter((c) => c.preset === "hosted-personal");
    expect(personal.some((c) => !c.machine?.entry?.browserOrigin)).toBe(true);
    for (const machine of [
      ...personal.map((c) => c.machine),
      bindings.personalBrowser,
      bindings.personalAssigned,
      bindings.personalEntry,
    ]) {
      const preset = "hosted-personal";
      const m = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      })["manual/this-machine.md"];
      const routes =
        m.split(
          cs
            ? "## Z tohohle osobního Remote Environmentu"
            : "## From this personal Remote Environment",
        )[1] ?? "";
      ordered(
        routes,
        "t3 --version",
        "0.0.45-lazurio.6",
        cs ? "starší" : "older",
        "preview_open",
        cs ? "samostatné záložce" : "separate tab",
      );
    }
  });

  test(`show before releasing the destination preview: ${locale}`, () => {
    for (const [preset, machine] of [
      ["hosted-personal", bindings.personalBrowser],
      ["hosted-organization-personal", bindings.organizationBrowser],
      ["hosted-organization-team", bindings.teamBrowser],
    ] as const) {
      const m = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      })["manual/this-machine.md"];
      ordered(
        m,
        cs ? "**Vývojový náhled.**" : "**Development preview.**",
        "reuseExistingTab: false",
        "created: false",
        "https://browser.…/t/<id>",
        cs ? "Po předvedení" : "After showing the preview",
        "lazurio browser done --session",
        cs ? "**Konec.**" : "**When done.**",
        cs ? "do převzetí uživatelem" : "until the user takes it over",
        cs ? "prokazatelného konce práce" : "work demonstrably ends",
        "lazurio browser done",
      );
    }
  });

  test(`route a directory name relative to the Folder on both sides: ${locale}`, () => {
    const source = renderOutputs({
      preset: "hosted-personal",
      machine: bindings.personalAssigned,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    });
    const destination = renderOutputs({
      preset: "hosted-organization-personal",
      machine: bindings.assignedOperator,
      profile: presetProfile("hosted-organization-personal", "linux", {
        locale,
      }),
    });
    const command = "lazurio organization instructions <id> --json";
    const path = "`organizations/<directory>/`";
    const brief = source["manual/this-machine.md"]
      .split("\n")
      .find((line) => line.includes(command) && line.includes("SSH"));
    ordered(
      brief ?? "",
      command,
      path,
      cs ? "vrácená pravidla" : "returned rules",
      cs ? "odkazovaný postup" : "linked procedure",
    );
    ordered(
      destination["AGENTS.md"],
      command,
      "`directory`",
      "`<org>`",
      "`organizations/<org>/AGENTS.md`",
      cs ? "dalším volání" : "subsequent call",
    );
    ordered(
      destination["manual/this-machine.md"],
      cs ? "## Ověření cíle" : "## Verify the destination",
      path,
      cs ? "Neodvozuj cestu" : "Never derive paths",
    );
  });

  test(`opening an Integration links to URL checks before module-only instructions: ${locale}`, () => {
    const heading = cs ? "## Integrace" : "## Integrations";
    const destination = cs
      ? "otevři-ověřený-cíl"
      : "open-the-verified-destination";
    let checked = 0;
    for (const c of inputs) {
      const o = renderOutputs(c);
      const anchor = cs ? "integrace" : "integrations";
      if (!o["AGENTS.md"].includes(`(manual/working-here.md#${anchor})`))
        continue;
      const manual = o["manual/working-here.md"];
      const section = manual.split(`\n${heading}\n`)[1]?.split("\n## ")[0];
      expect(section).toContain(`(working-here.md#${destination})`);
      ordered(
        manual,
        cs ? "### Otevři ověřený cíl" : "### Open the verified destination",
        cs ? "Externí URL ověř" : "Verify external URLs",
        cs ? "Jen pro moduly" : "For modules only",
        link,
        "`runtime.url`",
      );
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  test(`the Personal tab instruction names its own declaration: ${locale}`, () => {
    const o = renderOutputs({
      preset: "hosted-personal",
      machine: bindings.personal,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    });
    const step = o[".agents/skills/new-module/SKILL.md"]
      ?.split("\n")
      .find((line) => line.includes("lazurio.personalspace.json"));
    expect(step).toContain("`settings.workspace.tabs`");
    expect(step).toContain("`modules`");
    expect(step).not.toContain("manual/working-here.md");
  });

  test(`external links have a source before the browser opens: ${locale}`, () => {
    for (const c of inputs) {
      const open =
        renderOutputs(c)
          ["manual/working-here.md"].split(
            cs ? "### Otevři ověřený cíl" : "### Open the verified destination",
          )[1]
          ?.split("\n#")[0] ?? "";
      const sensitive = c.preset === "hosted-organization-sensitive";
      ordered(
        open,
        cs ? "Externí URL ověř" : "Verify external URLs",
        ...(sensitive ? [] : [cs ? "Integraci" : "Integration"]),
        cs ? "dokumentaci" : "documentation",
        cs ? "u uživatele" : "user-provided link",
        cs
          ? "Doménu ani cestu neodvozuj z názvu."
          : "Never infer domains or paths from names.",
        cs ? "zobrazený cíl v prohlížeči" : "displayed page in the browser",
      );
      if (sensitive)
        expect(open).not.toContain(cs ? "Integraci" : "Integration");
    }
  });

  test(`follow the actual opening procedure from discovery to health: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      const m = o["manual/working-here.md"];
      const open =
        m
          .split(
            cs ? "### Otevři ověřený cíl" : "### Open the verified destination",
          )[1]
          ?.split("\n#")[0] ?? "";
      expect(open).not.toContain("troubleshooting.md");
      expect(open).toContain(link);
      expect(m.split(chapter)).toHaveLength(2);
      const app = m.split(chapter)[1]?.split("\n## ")[0] ?? "";
      const personal = c.preset === "hosted-personal";
      const local = c.preset === "local";
      const target =
        (personal ? "personalspace" : "<Org>") +
        (cs ? "/<modul>" : "/<module>");
      const status = `lazurio module status ${target} --json`;
      const start = `lazurio module start ${target} --json`;
      expect(app).toContain(
        cs ? "oprávněný prohlížeč cíle" : "authorized browser",
      );
      expect(app).toContain(cs ? "neověřené zobrazení" : "view unverified");
      expect(app).toContain(cs ? "Nerestartuj" : "Never restart");
      expect(app).toContain(cs ? "hostované adresy" : "hosted URL");
      expect(o["manual/lazurio.md"]).toContain(link);
      if (c.preset === "hosted-organization-sensitive") {
        expect(app).not.toMatch(/gh (api|auth)|lazurio module list/u);
        ordered(
          app,
          catalog,
          cs ? "oprávnění" : "authorization",
          stop,
          cs ? "bez přihlášení" : "without signing in",
          "Launchpad",
          cs ? "uživatel" : "user",
          cs ? "vlastním prohlížeči" : "own browser",
          status,
        );
        expect(app).not.toMatch(/ověř v Launchpadu|check state in Launchpad/u);
      }
      ordered(
        app,
        catalog,
        stop,
        "--app",
        status,
        "state: stopped",
        start,
        cs ? "Zopakuj `status`" : "Recheck `status`",
        "healthy",
        "runtime.url",
      );
      expect(app).not.toContain("result.runtime.url");
      expect(app.includes("personalspace/")).toBe(personal || local);
      if (personal || local) ordered(app, cs ? "izolaci" : "isolation", status);
      if (!personal) ordered(app, cs ? "oprávnění" : "authorization", status);
      if (local)
        ordered(app, "macOS", "Launchpad", "launchpad-required", status);
      if (personal) {
        expect(app).not.toContain("<Org>");
        ordered(
          app,
          cs ? "Cest" : "Routes",
          cs ? "příjemce" : "recipient",
          cs ? "odkaz" : "link",
          catalog,
        );
      }
      expect(o["manual/this-machine.md"]).not.toMatch(
        /runtime.url.*troubleshooting\.md/u,
      );
      expect(o["manual/lazurio.md"]).toContain(link);
      expect(o["manual/lazurio.md"]).toContain(status);
      if (!personal && o["AGENTS.md"].includes("lazurio organization list")) {
        for (const text of [m, o["AGENTS.md"]])
          ordered(
            text,
            catalog,
            stop,
            "lazurio organization list",
            "lazurio module list",
          );
      }
    }
  });
  test(`show the preview before cleanup and start only supported apps: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      const create = o[".agents/skills/new-module/SKILL.md"];
      const personal = c.preset === "hosted-personal" || c.preset === "local";
      const organization = c.preset !== "hosted-personal";
      const prefix = cs
        ? "- Před žádostí o Publikaci"
        : "- Before requesting Publication";
      const previews = create
        .split("\n")
        .filter((line) => line.startsWith(prefix));
      expect(previews).toHaveLength(Number(personal) + Number(organization));
      for (const line of previews) {
        ordered(
          line,
          "`none`",
          "`python-uv`",
          "README.md",
          "worktree",
          "loopback",
          cs ? "odkaz" : "link",
          cs ? "po předvedení" : "after showing",
          cs ? "jen svůj" : "only your",
        );
        expect(line).toContain("lazurio module start");
        expect(line).not.toMatch(/pak náhled zastav|then stop the preview/u);
      }
    }
  });

  test(`post-merge checks respect app support and catalog scope: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      const create = o[".agents/skills/new-module/SKILL.md"];
      const standard = o[".agents/skills/module-standard/SKILL.md"];
      const personal = c.preset === "hosted-personal" || c.preset === "local";
      const organization = c.preset !== "hosted-personal";
      const split = create.split("## 5. ");
      if (personal) {
        const personalSteps = split[1] ?? "";
        ordered(
          personalSteps,
          "## 7.",
          cs ? "izolaci katalogu" : "catalog isolation",
          cs ? "zastav" : "stop",
          "`none`",
          "`python-uv`",
          "README.md",
          "macOS",
          "Launchpad",
          "lazurio module start personalspace/<slug> --json",
          "healthy: true",
          "runtime.url",
        );
      }
      ordered(
        standard,
        "merge-base --is-ancestor",
        "`none`",
        "`python-uv`",
        "README.md",
        "macOS",
        "launchpad-required",
        "lazurio module status <Org>/",
        "build.served.key",
        "build.current.key",
        "build.current.commit",
        "build.current.dirty",
        "build.building",
        "build.failure",
        "runtime.url",
        "lazurio module start <Org>/",
        cs ? "Cizí ani stabilní" : "stable or other people's apps",
        "lazurio module stop <Org>/",
      );
      if (organization) {
        const org = personal ? (split[0] ?? "") : create;
        const line = org
          .split("\n")
          .find((l) => l.includes("lazurio module start <"));
        ordered(
          line ?? "",
          "`none`",
          "`python-uv`",
          "README.md",
          "macOS",
          "Launchpad",
          "lazurio module start <",
          "healthy: true",
          "runtime.url",
        );
      }
    }
  });

  test(`skills apply the catalog gate and consume the CLI URL: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      const create = o[".agents/skills/new-module/SKILL.md"];
      const standard = o[".agents/skills/module-standard/SKILL.md"];
      expect(create).not.toContain("result.runtime.url");
      for (const text of [create, standard]) {
        expect(text).toContain(`](../../../manual/${link})`);
        if (text.includes("lazurio module list"))
          ordered(text, catalog, stop, "lazurio module list");
        if (c.preset !== "hosted-personal")
          ordered(
            text,
            catalog,
            text === create
              ? "lazurio module start <"
              : "lazurio module status <",
          );
      }
      for (const line of create
        .split("\n")
        .filter(
          (l) => l.includes("lazurio module start ") && l.includes("--json"),
        ))
        ordered(line, "healthy", "runtime.url");
    }
  });

  test(`keep the selected package through cleanup: ${locale}`, () => {
    const target = cs ? "<Org>/<modul>" : "<Org>/<module>";
    for (const c of inputs) {
      const o = renderOutputs(c);
      for (const text of [
        o[".agents/skills/module-standard/SKILL.md"],
        o[".claude/skills/module-standard/SKILL.md"],
      ]) {
        const line =
          text
            .split("\n")
            .find((s) => s.includes("merge-base --is-ancestor")) ?? "";
        // Omitting --app selects the default, which may be a different app.
        const commands = line
          .split("`")
          .filter((s) => s.startsWith("lazurio module "));
        expect(commands).toEqual([
          `lazurio module status ${target} --app <package> --json`,
          `lazurio module start ${target} --app <package> --json`,
          `lazurio module stop ${target} --app <package>`,
        ]);
        ordered(
          line,
          "launchpad-required",
          cs ? "stejný balíček" : "same package",
          "lazurio module status",
        );
      }
    }
  });

  test(`require evidence of the test run before stopping it: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      for (const text of [
        o[".agents/skills/module-standard/SKILL.md"],
        o[".claude/skills/module-standard/SKILL.md"],
      ]) {
        ordered(
          text,
          "merge-base --is-ancestor",
          "macOS",
          "launchpad-required",
          "lazurio module status",
          "build.current.dirty",
          "runtime.url",
          cs ? "zastavenou aplikaci" : "only if stopped",
          "lazurio module start",
          "status --porcelain",
          cs ? "Neověřené přiznej" : "Flag unverified results",
          cs
            ? "Cizí ani stabilní běh nezastavuj ani nerestartuj"
            : "Never stop or restart stable or other people's apps",
          cs
            ? "jen prokazatelně vlastní zkušební běh"
            : "only test runs proven yours",
          cs ? "na macOS v Launchpadu" : "Launchpad on macOS",
          "lazurio module stop",
        );
      }
    }
  });

  test(`unbuilt STAGING requires proof this start created the run: ${locale}`, () => {
    // A concurrent start can win after status. Both outcomes exit successfully.
    for (const c of inputs) {
      const o = renderOutputs(c);
      for (const tree of [".agents", ".claude"] as const) {
        const skill = o[`${tree}/skills/module-standard/SKILL.md`];
        const line =
          skill
            .split("\n")
            .find((s) => s.includes("merge-base --is-ancestor")) ?? "";
        ordered(
          line,
          cs ? "Po merge" : "After merge",
          "git pull --ff-only",
          "merge-base --is-ancestor",
          "launchpad-required",
          "lazurio module status",
          "runtime.url",
          cs
            ? "Bez sestavení status neprokáže commit STAGING"
            : "Status can't tie unbuilt STAGING to a commit",
          cs
            ? "zastavenou aplikaci, kterou sám spustíš"
            : "only if stopped and you start it yourself",
          "lazurio module start",
          cs
            ? "v CLI `outcome: started`, nikoli `already-managed`"
            : "CLI `outcome: started`, never `already-managed`",
          "status --porcelain",
          cs ? "Neověřené přiznej" : "Flag unverified results",
          "lazurio module stop",
        );
      }
    }
  });

  test(`keep build evidence, checkout cleanliness and gaps in the PR: ${locale}`, () => {
    for (const c of inputs) {
      const o = renderOutputs(c);
      for (const tree of [".agents", ".claude"] as const) {
        const skill = o[`${tree}/skills/module-standard/SKILL.md`];
        ordered(
          skill,
          cs
            ? "Ověř seznam. V PR zdůvodni nesplněné i neověřené body."
            : "Verify each item. Explain failures and unverified items in the PR.",
          "merge-base --is-ancestor",
          "build.served.key == build.current.key",
          "build.current.commit == HEAD",
          "build.current.dirty == false",
          "build.building",
          "build.failure",
          "`null`",
          "HTTP 200",
          "`runtime.url`",
          "lazurio module start",
          cs
            ? "trvale prázdným výstupem `git -C <checkout> status --porcelain`"
            : "`git -C <checkout> status --porcelain` empty throughout",
          "lazurio module stop",
        );
      }
    }
  });
}
