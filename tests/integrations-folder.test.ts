import { expect, test } from "bun:test";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { activatableTools } from "../src/tools/catalog";
import { journeys } from "./fixtures/journeys";
import { bindings } from "./fixtures/machine-bindings";

// The Folder's Integrace (decision F42, root decision 0162 addendum of
// 2026-10-09): agents use an Integration where it is connected, in the order
// tool → Executor → Composio, never connect one themselves, send the card's
// link (or name the page where no browser reaches the Launchpad), add a
// custom MCP server only on instruction and always into Executor, and read
// the live state with `lazurio integrations list --json`. The texts it
// retires never come back.

const allTools = activatableTools()
  .filter((entry) => entry.activation.tier !== "required")
  .map((entry) => entry.name)
  .sort();

/** Every composition: each journey, both languages, with and without every
 * optional tool, and the hosted ones with an entry. */
function compositions() {
  const list: {
    name: string;
    origin: string | null;
    outputs: Record<string, string>;
    locale: "cs" | "en";
  }[] = [];
  const withEntry = [
    {
      preset: "hosted-personal",
      machine: bindings.personalEntry,
      os: "linux",
      origin: "https://launchpad.example.lazurio.io",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationEntry,
      os: "linux",
      origin: "https://launchpad.workspace.example.lazurio.io",
    },
  ] as const;
  for (const journey of [
    ...journeys.map((item) => ({ ...item, origin: null })),
    ...withEntry,
  ])
    for (const locale of ["cs", "en"] as const)
      for (const tools of [[], allTools])
        list.push({
          name: `${journey.preset} ${journey.os} ${locale} ${tools.length}`,
          origin: journey.origin,
          locale,
          outputs: renderOutputs({
            preset: journey.preset,
            machine: journey.machine,
            profile: presetProfile(journey.preset, journey.os, { locale }),
            tools,
          }),
        });
  return list;
}

test("profile-specific links come only from the recorded entry", () => {
  for (const { origin, outputs } of compositions()) {
    const agents = outputs["AGENTS.md"] ?? "";
    expect(agents).toContain("lazurio integrations list --json");
    expect(agents).toContain("manual/working-here.md");
    if (origin) expect(agents).toContain(origin);
    else
      for (const text of Object.values(outputs))
        expect(text).not.toContain("/integrations");
  }
});
test("the manual has the Integrace chapter, the page where the Launchpad is reachable and the card's link", () => {
  for (const { name, origin, outputs, locale } of compositions()) {
    const working = outputs["manual/working-here.md"] ?? "";
    const machine = outputs["manual/this-machine.md"] ?? "";
    const cs = locale === "cs";
    expect([
      name,
      working.includes(cs ? "## Integrace" : "## Integrations"),
    ]).toEqual([name, true]);
    expect(working).toContain("`lazurio integrations list --json`");
    expect(working).toContain(
      cs
        ? "**Integraci nepřipojuj sám.**"
        : "**Never connect an Integration yourself.**",
    );
    expect(machine).toContain(
      cs ? "### Integrace a MCP" : "### Integrations and MCP",
    );
    // Where a browser reaches the Launchpad, the routing names the page;
    // the card's link is the section's and the chapter's (`link`).
    if (origin !== null)
      expect(machine).toContain(
        `${cs ? "Integrace" : "Integrations"} \`${origin}/integrations\``,
      );
    expect(working).toContain(
      cs
        ? "pošli mu odkaz na její kartu (`link` v `lazurio integrations list --json`)"
        : "send them the link to its card (`link` in `lazurio integrations list --json`)",
    );
  }
});

test("the retired texts are gone: no raw Composio link, no per-harness MCP setup, no single-broker rule", () => {
  for (const { name, outputs } of compositions())
    for (const [path, text] of Object.entries(outputs)) {
      for (const phrase of [
        "composio link",
        "Send the link the command returns",
        "Odkaz, který příkaz vrátí, pošli Operátorovi",
        "no cloud connector other than Composio",
        "Jiné cloudové konektory než Composio nezřizuj",
        "~/.codex/config.toml",
        "MCP servers come after the catalog CLIs",
        "MCP servery přicházejí na řadu až po CLI z katalogu",
        "Connect applications such as Outlook, Teams or a calendar through Composio",
        "Aplikace jako Outlook, Teams nebo kalendář napojuj přes Composio",
      ])
        expect([name, path, phrase, text.includes(phrase)]).toEqual([
          name,
          path,
          phrase,
          false,
        ]);
      // A per-harness MCP setup only for an app only a harness connects
      // (decision 0162's amendment of 2026-12-05): every line that adds an
      // MCP server to Claude Code is that exception's.
      for (const line of text.split("\n"))
        if (line.includes("claude mcp add"))
          expect([name, path, line.includes("`harness`")]).toEqual([
            name,
            path,
            true,
          ]);
    }
});
