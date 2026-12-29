import { expect, test } from "bun:test";
import { githubIdentity, writesToGithub } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { threadContact } from "../src/folder/render";
import { compositions } from "./fixtures/folder-compositions";

test("the signed Draft identifies the author and originating thread alongside the local worktree record", () => {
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
    for (const field of [
      "<PLAN>-<slug>.worktree.json",
      "companiesascode.worktree.v1",
      "conversation_origin",
      "CODEX_THREAD_ID",
      "CLAUDE_CODE_SESSION_ID",
    ]) {
      expect(guide.includes(field)).toBe(writes);
    }
    if (!writes) continue;
    expect(entry).toMatch(
      cs
        ? /popisu Draftu.*vlastníka.*vlákno/i
        : /owner.*thread.*Draft description/i,
    );
    const section = guide.split("## Worktree\n")[1]?.split("\n## ")[0];
    expect(section).toMatch(
      cs
        ? /ignorovaný.*repozitář.*větev.*plánu.*URL PR.*conversation_origin/i
        : /Git-ignored.*repository.*branch.*plan code.*PR URL.*conversation_origin/i,
    );
    expect(section).toMatch(
      cs
        ? /Až pak samostatně smaž evidenční soubor/
        : /Only after both checks remove the sidecar separately/,
    );
    expect(section).toMatch(
      cs
        ? /po prvním pushi.*Draft.*popisu.*vlastníka.*vlákno/i
        : /Draft.*first push.*owner.*thread.*description/i,
    );
    expect(section).toMatch(
      cs
        ? /obnově.*popisu.*podpisu.*vlastníka.*vlákno/i
        : /recovery.*description.*signature.*owner.*thread/i,
    );
    for (const text of [entry, guide])
      expect(text).toContain("Agent: environment <UUID> · T3 thread <UUID>");
  }
});
