// The Sensitive Environment (Machines plan LZD-0059): the handover's
// `environment` member, its projection into the Folder's binding and the
// preset it derives. Agreed with LZD-0009 (HumanAndMachine-ai/Machines#1870,
// -7530536257): a top-level member of the Organization work VM branch only,
// absent on every other Environment, and the type never changes.
import { describe, expect, test } from "bun:test";
import { parseMachineBinding } from "../src/folder/machine-binding";
import { renderManual } from "../src/folder/manual";
import {
  allowedPresets,
  derivePreset,
  isSensitiveMachine,
  presetProfile,
  presetReference,
  selectablePresets,
  workspacePreset,
} from "../src/folder/presets";
import {
  renderInstructions,
  sensitiveIntegrations,
} from "../src/folder/render";
import { machineBinding } from "../src/machine/binding";
import {
  MachineContextError,
  parseMachineContext,
} from "../src/machine/context";
import {
  activatableTools,
  sensitiveTools,
  toolOffered,
} from "../src/tools/catalog";
import {
  assignments,
  binding,
  bindings,
  handoverEntry,
  withBrowser,
} from "./fixtures/machine-bindings";
import fixture from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";

const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const sensitiveHandover = (assignment: unknown = assignments.operator) => {
  const { team: _team, ...owner } = fixture.owner as Record<string, unknown>;
  return {
    ...fixture,
    owner: { ...owner, assignment },
    environment: { type: "sensitive" },
  };
};

describe("the handover's environment", () => {
  test("is read on an Organization work VM and projected one to one", () => {
    const context = parseMachineContext(bytes(sensitiveHandover()));
    expect("environment" in context && context.environment).toEqual({
      type: "sensitive",
    });
    const bound = machineBinding(context, "a".repeat(64));
    expect(bound.environment).toEqual({ type: "sensitive" });
    // The recorded binding reads back with the same bytes.
    expect(parseMachineBinding(JSON.parse(JSON.stringify(bound)))).toEqual(
      bound,
    );
  });

  test("is absent everywhere else, so every other binding is unchanged", () => {
    expect(bindings.assignedOperator.environment).toBeUndefined();
    expect("environment" in bindings.assignedOperator).toBe(false);
    expect(bindings.personal.environment).toBeUndefined();
  });

  test("has one value and no other member; a personal VM never carries it", () => {
    for (const environment of [
      { type: "work" },
      { type: "sensitive", extra: true },
      {},
      "sensitive",
    ])
      expect(() =>
        parseMachineContext(bytes({ ...sensitiveHandover(), environment })),
      ).toThrow(MachineContextError);
    expect(() =>
      parseMachineContext(
        bytes({ ...personal, environment: { type: "sensitive" } }),
      ),
    ).toThrow(MachineContextError);
  });

  test("belongs only to a work VM assigned to one person", () => {
    for (const assignment of [assignments.team, assignments.automation])
      expect(() => binding(sensitiveHandover(assignment))).toThrow(
        MachineContextError,
      );
  });
});

describe("the Sensitive preset", () => {
  const sensitive = binding(sensitiveHandover());

  test("is derived from the type alone and is the only preset it allows", () => {
    expect(isSensitiveMachine(sensitive)).toBe(true);
    expect(derivePreset(sensitive)).toBe("hosted-organization-sensitive");
    expect(allowedPresets(sensitive)).toEqual([
      "hosted-organization-sensitive",
    ]);
    expect(selectablePresets(sensitive)).toEqual([
      "hosted-organization-sensitive",
    ]);
    expect(presetReference("hosted-organization-sensitive", sensitive)).toEqual(
      {
        name: "hosted-organization-sensitive",
        version: 1,
        selection: "derived",
      },
    );
    expect(() =>
      presetReference("hosted-organization-personal", sensitive),
    ).toThrow("Workspace preset is not allowed by the Machine handover");
  });

  test("is never offered without the type", () => {
    for (const machine of [
      null,
      bindings.assignedOperator,
      bindings.team,
      bindings.automated,
      bindings.personal,
    ]) {
      expect(isSensitiveMachine(machine)).toBe(false);
      expect(allowedPresets(machine)).not.toContain(
        "hosted-organization-sensitive",
      );
    }
    expect(derivePreset(bindings.assignedOperator)).toBe(
      "hosted-organization-personal",
    );
  });

  test("composes an Organization's hosted Environment without a Personalspace", () => {
    expect(workspacePreset("hosted-organization-sensitive")).toMatchObject({
      machineKinds: ["workspace-vm"],
      composition: { access: "remote", purpose: "human" },
      personalspace: "never",
      providerIdentity: "own-sign-in",
      surfaces: ["launchpad", "hosted-entry"],
      botTeam: null,
    });
  });
});

describe("the Sensitive Environment's generated instructions", () => {
  const tools = activatableTools()
    .filter((tool) => tool.activation.tier !== "required")
    .map((tool) => tool.name)
    .sort();
  const render = (
    preset: "hosted-organization-sensitive" | "hosted-organization-personal",
    machine: ReturnType<typeof binding>,
    locale: "cs" | "en",
  ) => {
    const source = {
      preset,
      machine,
      profile: presetProfile(preset, "linux", { locale }),
      tools,
    };
    return [renderInstructions(source), ...Object.values(renderManual(source))];
  };
  // What the Integrations passages of every other Environment tell an agent
  // to do; none of it may reach a Sensitive Environment's agent.
  const integrationsInstructions = [
    "lazurio integrations list",
    "Apps → Integrace",
    "Apps → Integrations",
    "s vlastním účtem uživatele",
    "with the user's own account",
    "Vlastní MCP server",
    "A custom MCP server",
    // The tools that reach Integrations or external services.
    "`executor`",
    "`composio`",
    "`wacli`",
    "`gogcli`",
    "`neon`",
    "WhatsApp CLI",
    "Neon CLI",
    "Integrace přes Executor",
    "Integrations through Executor",
    // The Launchpad's Integrations page with a hosted entry.
    "/integrations`",
    "Soubory, Integrace a Nastavení",
    "Files, Integrations and Settings",
    // The general mechanism of connecting one's own accounts.
    "Vlastní účty připojuje uživatel sám",
    "The user connects their own accounts",
  ];

  test("say in both locales that it has no Integrations, never how to use one, in AGENTS.md and the whole manual, with the required tools and a hosted entry", () => {
    const sensitive = binding({
      ...sensitiveHandover(),
      entry: withBrowser(
        handoverEntry("workspace.example.lazurio.io"),
        "workspace.example.lazurio.io",
      ),
    });
    expect(sensitive.entry).toBeDefined();
    for (const locale of ["cs", "en"] as const) {
      const texts = render("hosted-organization-sensitive", sensitive, locale);
      const all = texts.join("\n");
      for (const instruction of integrationsInstructions)
        expect(all).not.toContain(instruction);
      for (const line of sensitiveIntegrations)
        expect(texts[0]).toContain(line[locale]);
    }
  });

  test("leave every other Environment's Integrations passages as they are", () => {
    const all = render(
      "hosted-organization-personal",
      bindings.assignedOperator,
      "cs",
    ).join("\n");
    expect(all).toContain("lazurio integrations list");
    for (const line of sensitiveIntegrations)
      expect(all).not.toContain(line.cs);
  });
});

test("a Sensitive Environment offers of the catalog only GitHub and its own vault, whatever was selected", () => {
  const sensitive = {
    preset: "hosted-organization-sensitive",
    linux: true,
  } as const;
  const work = { preset: "hosted-organization-personal", linux: true } as const;
  expect([...sensitiveTools]).toEqual(["gh", "bitwarden"]);
  for (const tool of activatableTools()) {
    expect(toolOffered(tool, sensitive)).toBe(
      sensitiveTools.includes(tool.name),
    );
    // Every other Environment's offer is the catalog's own.
    if (tool.name !== "gogcli") expect(toolOffered(tool, work)).toBe(true);
  }
});
