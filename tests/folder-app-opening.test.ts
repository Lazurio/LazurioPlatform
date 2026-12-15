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
        "lazurio browser done",
        "0.0.45-lazurio.6",
        "preview_open",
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
        expect(app).not.toContain("lazurio module status");
        ordered(
          app,
          catalog,
          cs ? "oprávnění" : "authorization",
          stop,
          "Launchpad",
          cs ? "Zastavenou" : "stopped",
          start,
          "--app",
          cs ? "zdraví" : "health",
          "Launchpad",
        );
        continue;
      }
      ordered(
        app,
        catalog,
        stop,
        "--app",
        status,
        "state: stopped",
        start,
        "status",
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
}
