import { expect, test } from "bun:test";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

for (const locale of ["cs", "en"] as const) {
  test(`only Organization work needs a network target: ${locale}`, () => {
    const cs = locale === "cs";
    const line = cs
      ? "- Pro Organizaci vlož celé síťové ID z [Cest]"
      : "- For Organization work, copy the full network ID from [Routes]";
    const target = "lazurio organization target <id> --json";
    let count = 0;
    for (const input of compositions().filter(
      (c) => c.profile.locale === locale && c.preset === "hosted-personal",
    )) {
      const root = renderOutputs(input)["AGENTS.md"];
      const first = root.indexOf(target);
      expect(first).toBeGreaterThan(0);
      expect(
        root.slice(root.lastIndexOf("\n", first) + 1, first).startsWith(line),
      ).toBe(true);
      expect(root.indexOf(line)).toBeGreaterThan(
        root.indexOf(cs ? "Vyžádej rozsah" : "Ask for scope"),
      );
      count++;
    }
    expect(count).toBeGreaterThan(0);
  });

  test(`check read scope before listing Integrations: ${locale}`, () => {
    const cs = locale === "cs";
    const cmd = "lazurio integrations list --json";
    const anchor = cs ? "integrace" : "integrations";
    const guard = cs
      ? "V Prostředí Organizace může výpis kvůli ověření Composia číst celý katalog. Nelze-li to vyloučit, před každým výpisem dolož izolaci nebo oprávnění k celému čtení. Bez dokladu zastav závislý krok."
      : "In an Organization-owned Environment, Composio verification can read the entire Folder catalog. Unless you can rule this out, verify isolation or authorization for the entire read before each listing. Without proof stop that step.";
    let count = 0;
    for (const input of compositions().filter(
      (c) => c.profile.locale === locale,
    )) {
      const o = renderOutputs(input);
      const root = o["AGENTS.md"];
      const working = o["manual/working-here.md"];
      const machine = o["manual/this-machine.md"];
      const overview = o["manual/lazurio.md"];
      if (input.preset === "hosted-organization-sensitive") {
        for (const doc of [root, working, machine, overview])
          expect(doc).not.toContain(cmd);
        continue;
      }
      const rootLabel = cs ? "Ověř povolený rozsah" : "Check permitted scope";
      const scopeLink = `(working-here.md#${anchor})`;
      const before = (doc: string, rule: string) => {
        expect(doc.indexOf(rule)).toBeGreaterThanOrEqual(0);
        expect(doc.indexOf(cmd)).toBeGreaterThan(doc.indexOf(rule));
      };
      before(root, `[${rootLabel}](manual/working-here.md#${anchor})`);
      before(working, guard);
      before(
        machine,
        (cs ? "[ověř rozsah čtení]" : "[Check read scope]") + scopeLink,
      );
      expect(working).toContain(
        (cs ? "[Před výpisem]" : "[Before listing]") + scopeLink,
      );
      expect(overview).toContain(scopeLink);
      expect(overview).not.toContain(cmd);
      count++;
    }
    expect(count).toBeGreaterThan(0);
  });

  test(`ask about scope, never solicit Organization data as an access fallback: ${locale}`, () => {
    const cs = locale === "cs";
    const scope = cs
      ? "Více možností? Vyžádej rozsah před ověřením přístupu."
      : "Several match? Ask for scope before checking access.";
    const noCopy = cs
      ? "Nežádej podklady Organizace do osobního chatu."
      : "Never request Organization data in personal chat.";
    let count = 0;
    for (const input of compositions().filter(
      (c) => c.profile.locale === locale,
    )) {
      const o = renderOutputs(input);
      const personal = input.preset === "hosted-personal";
      if (personal) {
        const manual = o["manual/working-here.md"];
        const anchor = cs ? "najdi-správné-místo" : "find-the-right-place";
        expect(o["AGENTS.md"]).toContain(`(manual/working-here.md#${anchor})`);
        expect(manual).toContain(
          cs ? "### Najdi správné místo" : "### Find the right place",
        );
        expect(manual).toContain(
          cs
            ? "[Cesty](this-machine.md#z-tohohle-osobního-remote-environmentu)"
            : "[Routes](this-machine.md#from-this-personal-remote-environment)",
        );
        expect(o["manual/this-machine.md"]).toContain(
          cs
            ? "## Cesty do jiných Prostředí"
            : "## Routes into other Environments",
        );
      }
      for (const doc of [o["AGENTS.md"], o["manual/working-here.md"]]) {
        expect(doc.includes(scope)).toBe(personal && doc === o["AGENTS.md"]);
        expect(doc.includes(noCopy)).toBe(personal && doc === o["AGENTS.md"]);
        if (!personal || doc !== o["AGENTS.md"]) continue;
        count++;
        let previous = -1;
        for (const step of [
          cs ? "Ověřený cíl nepotvrzuj." : "Never reconfirm verified targets.",
          cs ? "Žádej Organizaci či odkaz" : "Request Organization or link",
          scope,
          "lazurio organization target <id> --json",
          "`environmentId`",
          cs
            ? "jen v přiděleném Pracovním Prostředí"
            : "only in the assigned Work Environment",
          cs
            ? "Bez ověřené cesty či práv zastav krok, uveď proč."
            : "Without a verified route or rights stop and explain.",
          noCopy,
          cs
            ? "Osobní kontext začni Brainem"
            : "Start personal context in Brain",
        ]) {
          const index = doc.indexOf(step);
          expect(index, step).toBeGreaterThan(-1);
          expect(index, step).toBeGreaterThan(previous);
          previous = index;
        }
      }
    }
    expect(count).toBeGreaterThan(0);
  });
}
