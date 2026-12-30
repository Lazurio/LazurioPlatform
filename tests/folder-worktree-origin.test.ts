import { expect, test } from "bun:test";
import { githubIdentity, writesToGithub } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { threadContact } from "../src/folder/render";
import { compositions } from "./fixtures/folder-compositions";

test("the signed Draft identifies work, with local records only for the two exceptions", () => {
  for (const composition of compositions()) {
    const {
      preset,
      machine,
      profile: { locale },
    } = composition;
    const cs = locale === "cs";
    const output = renderOutputs(composition);
    const entry = output["AGENTS.md"];
    const guide = output["manual/working-here.md"];
    for (const text of [entry, guide]) {
      expect(text.includes(threadContact[locale])).toBe(
        githubIdentity(preset, machine) !== "none",
      );
      expect(text).not.toMatch(
        /napiš mu přímo|contact (it|the user's other thread) directly/i,
      );
    }
    const writes = writesToGithub(preset, machine);
    for (const text of Object.values(output))
      expect(text).not.toMatch(
        /\.worktree\.json|companiesascode\.worktree|conversation_origin|CODEX_THREAD_ID|CLAUDE_CODE_SESSION_ID/,
      );
    expect(guide.match(/_GEN3/g) ?? []).toHaveLength(writes ? 1 : 0);
    if (!writes) continue;
    expect(entry).toMatch(
      cs
        ? /popisu Draftu.*vlastníka.*vlákno/i
        : /owner.*thread.*Draft description/i,
    );
    const section = guide.split("## Worktree\n")[1]?.split("\n## ")[0];
    expect(section).toMatch(
      cs
        ? /jen ve dvou.*_GEN3.*do převodu.*dokud.*vlastní kontrola/i
        : /only for.*_GEN3.*until conversion.*any repository while.*own check/i,
    );
    expect(section).toMatch(
      cs
        ? /po prvním pushi.*Draft.*popisu.*vlastníka.*vlákno.*podpis.*0218/i
        : /Draft.*first push.*owner.*description.*signature.*thread.*0218/i,
    );
    expect(section).toMatch(
      cs
        ? /MausBotu.*zadání.*issue.*úkol v plánu.*ID rozhovoru, pokud/i
        : /MausBot.*assignment.*issue.*plan task.*conversation ID if available/i,
    );
    expect(section).toMatch(
      cs
        ? /obnově.*popisu.*podpisu.*vlastníka.*vlákno.*zadání bota/i
        : /recovery.*description.*signature.*owner.*thread.*bot assignment/i,
    );
    expect(section).toMatch(
      cs
        ? /neplatný odkaz.*seznamu worktrees.*Až pak.*případnou povinnou evidenci/
        : /dangling link.*worktree listing.*Only after both checks.*any required local record/,
    );
    for (const text of [entry, guide])
      expect(text).toContain("Agent: environment <UUID> · T3 thread <UUID>");
  }
});
