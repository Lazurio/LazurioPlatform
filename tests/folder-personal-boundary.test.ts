import { expect, test } from "bun:test";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

for (const locale of ["cs", "en"] as const) {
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
