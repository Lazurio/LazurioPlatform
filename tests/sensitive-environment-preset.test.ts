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
  writesToGithub,
} from "../src/folder/presets";
import {
  newModuleLine,
  publicationRules,
  renderInstructions,
  sensitiveGithub,
  sensitiveIntegrations,
  sensitiveWork,
  threadsRule,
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

  // What every other Environment's instructions tell an agent to do on
  // GitHub: open, push, review, merge or sign a pull request, file an issue,
  // and the sections and lines that teach it. None of it may reach a
  // Sensitive Environment's agent, which writes nothing to GitHub.
  const githubWrites = [
    ...[...publicationRules.slice(0, 2), threadsRule].flatMap((line) => [
      line.cs,
      line.en,
    ]),
    newModuleLine.cs,
    newModuleLine.en,
    "gh pr ",
    "--add-reviewer",
    "--body-file",
    "## Bez ptaní smíš",
    "## Without asking you may",
    "## Git a GitHub",
    "## Git and GitHub",
    "## Podpis agenta na GitHubu",
    "## The agent's signature on GitHub",
    "jako GitHub Issue",
    "as a GitHub Issue",
    "GitHub Issues a práci nezastavují",
    "Open questions go to GitHub Issues",
    "Než navrhneš změnu v repozitáři",
    "Before you propose a change to a repository",
    "Chybí-li právo nebo GitHub odmítne push",
    "If a right is missing or GitHub refuses a push",
    "Připravil jsem vám pull request",
    "I prepared a pull request for you",
    "připrav jako pull request",
    "as a pull request; do not ask",
    "běžný pull request do jeho domovského repozitáře",
    "an ordinary pull request to its home repository",
    "pushni ji a otevři k ní pull request",
    "push it and open a pull request for it",
    "zapiš jako issue do repozitáře Lazuria",
    "record the gap as an issue",
    "zapiš issue do `Lazurio/LazurioPlatform`",
    "file an issue in `Lazurio/LazurioPlatform`",
    "zapíše jednu žádost jako issue",
    "files one request as an issue",
    "- `gh` (",
  ];

  test("say in both locales that it writes nothing to GitHub and hands its outputs to the person, never how to open a pull request, push or file an issue, in AGENTS.md and the whole manual", () => {
    const sensitive = binding({
      ...sensitiveHandover(),
      entry: withBrowser(
        handoverEntry("workspace.example.lazurio.io"),
        "workspace.example.lazurio.io",
      ),
    });
    expect(writesToGithub("hosted-organization-sensitive", sensitive)).toBe(
      false,
    );
    for (const locale of ["cs", "en"] as const) {
      const texts = render("hosted-organization-sensitive", sensitive, locale);
      const [agents] = texts;
      const all = texts.join("\n");
      for (const instruction of githubWrites)
        expect(all).not.toContain(instruction);
      // The sentence that says so, in AGENTS.md and in the manual's
      // Publication section.
      expect(agents).toContain(sensitiveWork[locale]);
      expect(
        texts.filter((text) => text.includes(sensitiveWork[locale])),
      ).toHaveLength(2);
      expect(sensitiveWork[locale]).toContain(
        locale === "cs" ? "Pracovní Prostředí" : "Work Environments",
      );
    }
  });

  // The steps that need `gh`, which a Sensitive Environment does not offer:
  // the Tools card's sign-in and SSH link, and the live access check before
  // a missing module is cloned (review of #1567).
  const ghSteps = [
    "`gh auth status`",
    "U gh klikne na Přihlásit, případně Propojit SSH klíč",
    "On gh they click Sign in, or Link SSH key",
    "gh repo view",
  ];

  test("never send the user to sign in to gh or the agent to `gh repo view`, and hand a missing checkout to the user, in both locales with a hosted entry", () => {
    const entry = withBrowser(
      handoverEntry("workspace.example.lazurio.io"),
      "workspace.example.lazurio.io",
    );
    const sensitive = binding({ ...sensitiveHandover(), entry });
    const work = binding({
      ...sensitiveHandover(),
      environment: undefined,
      entry,
    });
    expect(sensitive.entry?.externalOrigin).toBeDefined();
    expect(work.entry?.externalOrigin).toBeDefined();
    for (const locale of ["cs", "en"] as const) {
      const texts = render("hosted-organization-sensitive", sensitive, locale);
      const all = texts.join("\n");
      for (const step of ghSteps) expect(all).not.toContain(step);
      // AGENTS.md and manual/this-machine.md say it in its place.
      expect(
        texts.filter((text) => text.includes(sensitiveGithub[locale])),
      ).toHaveLength(2);
      expect(all).toContain(
        locale === "cs"
          ? "sám neklonuj: řekni uživateli, který modul chybí"
          : "tell the user which module is missing",
      );
      // A Work Environment with the same entry keeps both steps.
      const workAll = render("hosted-organization-personal", work, locale).join(
        "\n",
      );
      for (const step of ghSteps.filter((step) =>
        locale === "cs" ? step !== ghSteps[2] : step !== ghSteps[1],
      ))
        expect(workAll).toContain(step);
      expect(workAll).not.toContain(sensitiveGithub[locale]);
    }
  });

  test("leave a diverged checkout untouched, stash included, before anything is stashed, in both locales", () => {
    for (const locale of ["cs", "en"] as const) {
      const manual = renderManual({
        preset: "hosted-organization-sensitive",
        machine: bindings.sensitive,
        profile: presetProfile("hosted-organization-sensitive", "linux", {
          locale,
        }),
        tools,
      })["manual/troubleshooting.md"];
      const lines = manual.split("\n");
      const stop = lines.findIndex((line) =>
        line.includes(
          locale === "cs"
            ? "nic v něm neměň, ani stashem"
            : "change nothing in it, not even by a stash",
        ),
      );
      const stashes = lines.flatMap((line, index) =>
        line.includes("git stash") ? [index] : [],
      );
      expect(stop).toBeGreaterThan(-1);
      // The stop line names every condition that overlaps with
      // uncommitted changes.
      for (const condition of locale === "cs"
        ? [
            "commity, které nejsou na remote",
            "vnořený repozitář",
            "merge či rebase",
          ]
        : [
            "commits that are not on the remote",
            "a nested repository",
            "a merge or rebase in progress",
          ])
        expect(lines[stop]).toContain(condition);
      // The one stash comes after the check, and only when none holds.
      expect(stashes).toEqual([stop + 1]);
      expect(lines[stop + 1]).toContain(
        locale === "cs"
          ? "Jen když nic z toho neplatí"
          : "Only when none of this holds",
      );
    }
  });

  test("leave every other Environment's GitHub work as it is", () => {
    expect(
      writesToGithub("hosted-organization-personal", bindings.assignedOperator),
    ).toBe(true);
    const all = render(
      "hosted-organization-personal",
      bindings.assignedOperator,
      "cs",
    ).join("\n");
    for (const line of [...publicationRules.slice(0, 2), threadsRule])
      expect(all).toContain(line.cs);
    expect(all).toContain("## Git a GitHub");
    expect(all).not.toContain(sensitiveWork.cs);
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

test("a Sensitive Environment offers of the catalog only its own vault, not GitHub, whatever was selected", () => {
  const sensitive = {
    preset: "hosted-organization-sensitive",
    linux: true,
  } as const;
  const work = { preset: "hosted-organization-personal", linux: true } as const;
  expect([...sensitiveTools]).toEqual(["bitwarden"]);
  const gh = activatableTools().find((tool) => tool.name === "gh");
  if (gh === undefined) throw new Error("gh is a catalog tool");
  expect(toolOffered(gh, sensitive)).toBe(false);
  expect(toolOffered(gh, work)).toBe(true);
  for (const tool of activatableTools()) {
    expect(toolOffered(tool, sensitive)).toBe(
      sensitiveTools.includes(tool.name),
    );
    // Every other Environment's offer is the catalog's own.
    if (tool.name !== "gogcli") expect(toolOffered(tool, work)).toBe(true);
  }
});
