import { expect, test } from "bun:test";
import { renderOutputs } from "../src/folder/preview";
import { compositions } from "./fixtures/folder-compositions";

// The person's memory in the Folder's text (plan LZD-0033 R11a): in a
// Personal Remote Environment one line of AGENTS.md names the Brain and the
// manual's working-here.md holds its rules; every other Environment keeps
// the rule that gbrain is used only on the user's explicit instruction.

test("only a Personal Remote Environment gets the Brain: one line in AGENTS.md, its rules in working-here.md", () => {
  let personal = 0;
  for (const composition of compositions()) {
    const outputs = renderOutputs(composition);
    const agents = outputs["AGENTS.md"];
    const manual = outputs["manual/working-here.md"];
    const cs = composition.profile.locale === "cs";
    const brain =
      composition.preset === "hosted-personal" &&
      composition.machine?.entry?.audience !== "public";
    if (brain) personal += 1;
    expect([
      composition.preset,
      agents.includes("gbrain nepoužívej") ||
        agents.includes("Do not use gbrain"),
    ]).toEqual([composition.preset, !brain]);
    expect([
      composition.preset,
      manual.includes(cs ? "\n## Brain\n" : "\n## The Brain\n"),
    ]).toEqual([composition.preset, brain]);
    // The Brain, not memory (Matěj 2026-11-28, LZD-0033 task 574): the Brain
    // is not called memory, and a tool's own memory is another thing. The
    // rule does not rule out memory's other meanings (the Environment's
    // memory, a cache), review of #1309.
    expect(manual).not.toMatch(
      cs
        ? /Paměť: Brain|paměť Brain/
        : /Memory: the Brain|memory called the Brain/,
    );
    if (brain)
      expect(manual).toContain(
        cs
          ? "Brainu neříkej paměť: paměť nástroje (Claude Code, Codex, Claude, ChatGPT) je jiná věc než Brain."
          : "Do not call the Brain memory: a tool's own memory (Claude Code, Codex, Claude, ChatGPT) is another thing than the Brain.",
      );
    // No wording that would exclude memory's other meanings.
    expect(manual).not.toMatch(
      cs
        ? /paměť se myslí jen|Paměť je jen/
        : /memory means only|Memory is only/,
    );
    if (!brain) continue;
    expect(agents).toContain("`manual/working-here.md`");
    // Every write is signed with the agent and the thread (Matěj's choice
    // „Jeden klíč, podpis u zápisu“), and an Organization's work stays in
    // the Organization.
    expect(manual).toContain("`provenance`");
    expect(manual).toContain("T3 thread <UUID>");
    expect(manual).toContain("(0180, 0246)");
    // The tool's own memory is a notebook (plan LZD-0033 R11d): every agent
    // of a Personal Environment writes agreements into the Brain, so another
    // tool or agent finds them; the tool's memory keeps a pointer at most.
    expect(manual).toContain(
      cs
        ? "**Paměť nástroje je zápisník.**"
        : "**Your tool's memory is a notebook.**",
    );
    expect(manual).toContain(
      cs
        ? "do paměti nástroje smíš uložit nejvýš odkaz na ně"
        : "into the tool's memory put at most a pointer to them",
    );
    expect(manual).toContain(
      cs ? "jako fakt s `entity` uživatele" : "with the user as `entity`",
    );
  }
  expect(personal).toBeGreaterThan(0);
});
