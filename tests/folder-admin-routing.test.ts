import { expect, test } from "bun:test";
import { roleCheck } from "../src/folder/manual-mechanisms";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

for (const locale of ["cs", "en"] as const) {
  test(`admin follows the live role check before acting / ${locale}`, () => {
    const cs = locale === "cs";
    const title = cs
      ? "Jak poznáš roli uživatele"
      : "How you tell the user's role";
    const anchor = title.toLowerCase().replaceAll("'", "").replaceAll(" ", "-");
    const link = `[${title}](mechanisms.md#${anchor})`;
    const grant = cs
      ? "ověřeným živým grantem a nasazeným ověřovatelem role modulu"
      : "verified live grant and deployed Module role observer";
    const section = cs ? "### Role v Aplikaci" : "### Roles in an Application";
    const check = roleCheck.map((line) => line[locale]).join("\n");
    const indented = check.replace(/^(.+)$/gm, "   $1");
    const inputs = compositions().filter((c) => c.profile.locale === locale);
    expect(inputs.length).toBeGreaterThan(0);
    for (const c of inputs) {
      const o = renderOutputs(c);
      const admin = o["manual/admin.md"];
      const intro = admin.split("\n## ")[0] ?? "";
      const [scope, route] = intro.trimEnd().split("\n\n");
      expect(scope).toContain(grant);
      expect(admin.split(section)[1]).toContain(grant);
      expect(route).toContain(link);
      expect(admin.split(link)).toHaveLength(2);
      expect(route).toContain(
        cs ? "ověř živě jednající účet" : "verify the acting account live",
      );
      expect(route).toContain(
        cs ? "Identita Teamu nikdy není" : "A Team identity is never",
      );
      expect(route).toContain(cs ? "zatím blokovaná" : "currently blocked");
      expect(route).toContain("`lazurio organization role`");
      expect(route).toContain(
        cs ? "zastav správní úkon" : "stop the administrative action",
      );
      expect(admin).not.toContain("gh api user/memberships/orgs/");
      const parts = o["manual/mechanisms.md"].split(`\n### ${title}\n`);
      expect(parts).toHaveLength(2);
      expect(parts[1]?.split("\n## ")[0]?.trimEnd()).toBe(check);
      expect(check).toContain("gh api user/memberships/orgs/");
      expect(check).toContain(
        cs
          ? "`manual/admin.md`, bez žádosti"
          : "`manual/admin.md`, without a request",
      );
      for (const path of [".agents", ".claude"] as const) {
        const skill = o[`${path}/skills/admin-request/SKILL.md`];
        if (skill !== undefined) expect(skill).toContain(indented);
      }
    }
  });
}
