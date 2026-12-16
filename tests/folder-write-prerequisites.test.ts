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
  const own = cs ? "vlastní-pokyny-uživatele" : "the-users-own-instructions";
  const brain = cs ? "brain" : "the-brain";
  const add = "lazurio folder instructions add";

  test(`own instructions require the applicable procedure before add: ${locale}`, () => {
    const profiles = new Set<string>();
    for (const c of inputs) {
      const o = renderOutputs(c);
      const root = o["AGENTS.md"];
      const manual = o["manual/working-here.md"];
      const allowed =
        c.machine?.entry?.audience !== "public" &&
        ["local", "hosted-personal", "hosted-organization-personal"].includes(
          c.preset,
        );
      const link = `(manual/working-here.md#${own})`;
      expect(root.includes(link)).toBe(allowed);
      expect(root.includes(add)).toBe(allowed);
      if (!allowed) continue;
      profiles.add(c.preset);
      const line = root.split("\n").find((s) => s.includes(add)) ?? "";
      ordered(line, cs ? "čti" : "read", link, add);
      const heading = cs
        ? "## Vlastní pokyny uživatele"
        : "## The user's own instructions";
      const section = manual.split(`${heading}\n`)[1]?.split("\n## ")[0] ?? "";
      const work = c.preset === "hosted-organization-personal";
      const notice = cs ? "Admini smí číst" : "Admins may read";
      expect(section.includes(notice)).toBe(work);
      if (work)
        ordered(
          section,
          notice,
          cs ? "výslovný souhlas" : "explicit consent",
          add,
        );
      ordered(
        section,
        cs ? "po jeho souhlasu" : "once they agree",
        add,
        cs ? "trvalé přání" : "lasting wish",
        cs ? "podruhé" : "a second time",
        "--expected-revision",
        "--exact",
      );
    }
    expect(profiles.size).toBe(3);
  });

  test(`Brain rules precede personal reads and writes: ${locale}`, () => {
    let count = 0;
    for (const c of inputs) {
      const o = renderOutputs(c);
      const root = o["AGENTS.md"];
      const link = `(manual/working-here.md#${brain})`;
      const allowed =
        c.preset === "hosted-personal" &&
        c.machine?.entry?.audience !== "public";
      expect(root.includes(link)).toBe(allowed);
      if (!allowed) continue;
      count++;
      const start = cs
        ? "Osobní kontext začni Brainem"
        : "Start personal context in Brain";
      const line = root.split("\n").find((s) => s.includes(start)) ?? "";
      ordered(
        line,
        cs ? "Před čtením i zápisem" : "Before reading or writing",
        "Executor",
        link,
        start,
      );
      const chapter =
        o["manual/working-here.md"]
          .split(cs ? "\n## Brain\n" : "\n## The Brain\n")[1]
          ?.split("\n## ")[0] ?? "";
      ordered(chapter, "recall", "remember", "provenance");
    }
    expect(count).toBeGreaterThan(0);
  });

  test(`personal planning, confirmation and startup check isolation first: ${locale}`, () => {
    const profiles = new Set<string>();
    for (const c of inputs) {
      const o = renderOutputs(c);
      const skill = o[".agents/skills/new-module/SKILL.md"];
      const manual = o["manual/working-here.md"];
      const personal = c.preset === "local" || c.preset === "hosted-personal";
      const path = "personalspace/.worktrees/<task>";
      expect(skill.includes("lazurio module create personalspace/")).toBe(
        personal,
      );
      expect(skill.includes(path)).toBe(personal);
      if (!personal) {
        expect(manual).not.toContain(path);
        continue;
      }
      profiles.add(c.preset);
      const step = cs
        ? "## 5. Založení osobního modulu"
        : "## 5. Founding a personal module";
      const plan =
        skill.split(cs ? "**Osobní modul.**" : "**A personal module.**")[1] ??
        "";
      const before =
        plan.split("lazurio module create personalspace/")[0] ?? "";
      ordered(
        before,
        cs ? "izolaci" : "isolation",
        cs ? "deklarace" : "declarations",
        cs ? "zastav" : "stop",
      );
      expect(manual).toContain(path);
      ordered(
        skill,
        "lazurio module create personalspace/",
        "--dry-run --json",
        step,
        cs ? "znovu ověř izolaci" : "recheck isolation",
        cs ? "celý katalog" : "full catalog",
        cs ? "zastav" : "stop",
        "git -C personalspace/<login>_GEN3 worktree add",
        path,
        cs ? "znovu ověř izolaci" : "recheck isolation",
        cs ? "zastav" : "stop",
        "--confirm <plan> --json",
        cs ? "izolaci katalogu" : "catalog isolation",
        "lazurio module start personalspace/<slug> --json",
      );
      const standard = o[".agents/skills/module-standard/SKILL.md"];
      ordered(
        standard,
        cs ? "izolaci katalogu" : "catalog isolation",
        cs ? "zastav" : "stop",
        "lazurio module start",
      );
      const run = skill.split(step)[1] ?? "";
      const confirm =
        run.split("\n").find((line) => line.includes("--confirm")) ?? "";
      ordered(
        confirm,
        cs ? "znovu ověř izolaci" : "recheck isolation",
        cs ? "zastav" : "stop",
        "--confirm",
      );
      expect(skill.indexOf("git -C personalspace/")).toBeGreaterThan(
        skill.indexOf(step),
      );
      expect(skill.includes("lazurio module create <")).toBe(
        c.preset === "local",
      );
    }
    expect(profiles.size).toBe(2);
  });
}
