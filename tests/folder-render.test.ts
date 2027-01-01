import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { renderManual } from "../src/folder/manual";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { planInstructions } from "../src/folder/reconcile";
import { renderInstructions } from "../src/folder/render";
import { compositions } from "./fixtures/folder-compositions";
import { journeys } from "./fixtures/journeys";
import { bindings } from "./fixtures/machine-bindings";

test("all launch journeys render both languages without undefined fragments", () => {
  for (const journey of journeys) {
    for (const locale of ["cs", "en"] as const) {
      const input = {
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      };
      const output = renderInstructions(input);
      expect(output).not.toContain("undefined");
      expect(output).toContain(
        locale === "cs"
          ? "živá práva účtu bez ohledu na typ"
          : "live grants for every account type",
      );
      expect(output).toEqual(renderInstructions(input));
      expect(output).toContain(
        locale === "cs"
          ? "Profil neuděluje přístup"
          : "A profile grants no access",
      );
      expect(output.endsWith("\n")).toBe(true);
    }
  }
});

test("localized profile output deterministically feeds reconciliation", () => {
  const profile = presetProfile("hosted-organization-team", "linux", {
    locale: "cs",
    detail: "technical",
  });
  const source = {
    preset: "hosted-organization-team",
    machine: bindings.team,
    profile,
  };
  const cs = renderInstructions(source);
  const en = renderInstructions({
    ...source,
    profile: { ...profile, locale: "en" },
  });
  expect(cs).toContain("Komunikuj česky");
  expect(en).toContain("Communicate in English");
  expect(cs).not.toEqual(en);
  const reordered = Object.fromEntries(Object.entries(profile).reverse());
  expect(renderInstructions({ ...source, profile: reordered })).toEqual(cs);
  for (const output of [cs, en]) {
    expect(output).toContain("organizations/<org>/");
    expect(output).toContain("Personalspace");
    const digest = createHash("sha256").update(output).digest("hex");
    expect(
      planInstructions("AGENTS.md", null, digest, { kind: "absent" }),
    ).toEqual({ kind: "create", path: "AGENTS.md" });
    expect(
      planInstructions("AGENTS.md", digest, digest, {
        kind: "regular",
        digest,
      }),
    ).toEqual({ kind: "unchanged" });
  }
  expect(() =>
    renderInstructions({
      ...source,
      profile: { ...profile, locale: "invalid" },
    }),
  ).toThrow();
  // A preset the Machine does not allow never renders.
  expect(() =>
    renderInstructions({ ...source, preset: "hosted-personal" }),
  ).toThrow("not allowed");
  expect(() => renderInstructions({ ...source, machine: null })).toThrow(
    "not allowed",
  );
});

// The generated document per preset and language, on the OS each preset is
// offered for. Review the snapshot when the wording changes deliberately.
for (const journey of journeys)
  for (const locale of ["cs", "en"] as const)
    test(`rendered AGENTS.md snapshot: ${journey.preset} / ${locale}`, () => {
      expect(
        renderInstructions({
          preset: journey.preset,
          machine: journey.machine,
          profile: presetProfile(journey.preset, journey.os, { locale }),
        }),
      ).toMatchSnapshot();
    });

test("relationships: AGENTS.md points to the manual, which lists one line per peer", () => {
  // The list grows with the Organization, so it lives only in the manual
  // (Lazurio/LazurioPlatform#755, Matěj 2026-12-06).
  const profile = presetProfile("hosted-personal", "linux");
  const plain = renderInstructions({
    preset: "hosted-personal",
    machine: bindings.personal,
    profile,
  });
  expect(plain).not.toContain("section Relationships");
  const relatedSource = {
    preset: "hosted-personal",
    machine: bindings.personalRelated,
    profile,
  } as const;
  const related = renderInstructions(relatedSource);
  expect(related).toContain(
    "are in `manual/this-machine.md`, section Relationships; Headscale enforces them, Lazurio does not.",
  );
  expect(related).not.toContain("example-laptop.tailnet.example.invalid");
  const manual = renderOutputs(relatedSource)["manual/this-machine.md"];
  expect(manual).toContain(
    "- `example-laptop` (client device, personal zone): SSH both ways with `example-laptop.tailnet.example.invalid`; no HTTPS.",
  );
  expect(manual).toContain(
    "- `example-workspace` (work Remote Environment, work zone, Organization `example`): SSH from here to `example-workspace.tailnet.example.invalid` as `operator`; HTTPS `launchpad.example-workspace.example.lazurio.io`.",
  );
  expect(related).toMatchSnapshot();
  const workSource = {
    preset: "hosted-organization-personal",
    machine: bindings.related,
    profile: presetProfile("hosted-organization-personal", "linux", {
      locale: "cs",
    }),
  } as const;
  const work = renderInstructions(workSource);
  expect(work).toContain("jsou v `manual/this-machine.md`, oddíl Vztahy");
  expect(work).not.toContain("example.tailnet.example.invalid");
  const workManual = renderOutputs(workSource)["manual/this-machine.md"];
  expect(workManual).toContain(
    "- `example` (osobní Remote Environment, osobní zóna): SSH sem z `example.tailnet.example.invalid` jako `operator`; bez HTTPS.",
  );
  expect(workManual).toContain(
    "- `example-gateway` (Conglomerate Host, Organizace `example`): bez SSH; HTTPS `auth.example.lazurio.io`.",
  );
});

// owner.assignment (Machines v0.12.61) is rendered exactly as recorded and
// only when present; the Owner line rule is unchanged by it.
test("the Assignment line renders the handover's owner.assignment and nothing else", () => {
  const without = renderInstructions({
    preset: "hosted-organization-personal",
    machine: bindings.organization,
    profile: presetProfile("hosted-organization-personal", "linux"),
  });
  expect(without).not.toContain("Assignment");
  const operator = renderInstructions({
    preset: "hosted-organization-personal",
    machine: bindings.assignedOperator,
    profile: presetProfile("hosted-organization-personal", "linux"),
  });
  expect(operator).toContain(
    "- Assignment: assigned to user `example` (GitHub id 12345).",
  );
  expect(operator).toContain("- Owner: Organization `example`.\n");
  expect(operator).not.toContain("sample-team");
  expect(operator).toMatchSnapshot();
  const team = renderInstructions({
    preset: "hosted-organization-team",
    machine: bindings.assignedTeam,
    profile: presetProfile("hosted-organization-team", "linux"),
  });
  expect(team).toContain("- Assignment: shared by the Team.");
  expect(team).toContain("Team `sample-team`");
  expect(team).toMatchSnapshot();
  expect(
    renderInstructions({
      preset: "hosted-organization-team",
      machine: bindings.assignedTeam,
      profile: presetProfile("hosted-organization-team", "linux", {
        locale: "cs",
      }),
    }),
  ).toContain("- Přiřazení: sdílený Teamem.");
  expect(
    renderInstructions({
      preset: "hosted-organization-personal",
      machine: bindings.assignedOperator,
      profile: presetProfile("hosted-organization-personal", "linux", {
        locale: "cs",
      }),
    }),
  ).toContain("- Přiřazení: přiřazený uživateli `example` (GitHub id 12345).");
});

// The real canary shape: a Team-bearing handover on an individual work VM,
// adopted with the explicit personal preset. The binding keeps the Team; the
// Owner line names it only under hosted-organization-team.
test("the Owner line names the Team only under hosted-organization-team", () => {
  for (const locale of ["cs", "en"] as const) {
    const personal = renderInstructions({
      preset: "hosted-organization-personal",
      machine: bindings.team,
      profile: presetProfile("hosted-organization-personal", "linux", {
        locale,
      }),
    });
    expect(personal).toContain(
      locale === "cs"
        ? "- Owner: Organizace `example`.\n"
        : "- Owner: Organization `example`.\n",
    );
    expect(personal).not.toContain("sample-team");
    expect(personal).toEqual(
      renderInstructions({
        preset: "hosted-organization-personal",
        machine: bindings.organization,
        profile: presetProfile("hosted-organization-personal", "linux", {
          locale,
        }),
      }),
    );
    expect(
      renderInstructions({
        preset: "hosted-organization-team",
        machine: bindings.team,
        profile: presetProfile("hosted-organization-team", "linux", { locale }),
      }),
    ).toContain("Team `sample-team`");
  }
  expect(
    renderInstructions({
      preset: "hosted-organization-personal",
      machine: bindings.team,
      profile: presetProfile("hosted-organization-personal", "linux"),
    }),
  ).toMatchSnapshot();
});

test("both locales route updates to the installed CLI", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const source = {
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      };
      expect(renderInstructions(source)).toContain("lazurio update");
      expect(renderManual(source)["manual/troubleshooting.md"]).toContain(
        "lazurio update",
      );
    }
});
// Decisions 0169 and 0207: an Autonomous Environment names its GitHub identity
// (the agent's own machine account, signed in by the responsible operator), its
// bots in Lazurio MausBot, where the agent learns who it is, and the publication
// rule of the Organization's Henry, which holds for Henry alone (0250). No other
// preset says any of it.
test("the Steward preset renders its agent, the agent's bots and the publication rule; no other preset does", () => {
  const steward = (locale: "cs" | "en") =>
    renderInstructions({
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      profile: presetProfile("hosted-organization-steward", "linux", {
        locale,
      }),
    });
  const en = steward("en");
  for (const line of [
    "- Assignment: an Autonomous Environment of the Organization; responsible user `example` (GitHub id 12345).",
    "- Identity: the agent's own GitHub user account, a bot account. The responsible user signs it in to `gh` and holds its two-factor authentication and recovery. Every tool, T3 Code and every bot acts as that account within its live rights. Never sign in another account here, not even the user's.",
    "## The agent and the bots of this Environment",
    // The handover never names the agent; an agent that is not Henry has none
    // of Henry's powers.
    "Act as the Organization's Henry only where it calls you that. Where it says nothing about you, you are not Henry; tell the responsible user that the entry is missing.",
    "Any other agent has none of Henry's powers: it merges, approves, releases and deploys only within a mandate the Organization recorded for it, otherwise with the explicit consent of a person who may decide that step. It only proposes a change of access and never approves one itself",
    // The assignment is the instruction (root manual/pull-request-handoff.md);
    // no `/lazurio publish` comment.
    "- The Organization's Henry publishes only a pull request a user with write access assigned to it, after an approval of its exact head and with green checks;",
    "Organization `example`",
  ])
    expect(en).toContain(line);
  expect(en).not.toContain("/lazurio publish");
  const cs = steward("cs");
  expect(cs).toContain("## Agent a boti tohoto Prostředí");
  expect(cs).toContain(
    "Jako Henry Organizace jednej, jen když tě tak označuje. Když o tobě nic neříká, Henry nejsi; řekni odpovědnému uživateli, že zápis chybí.",
  );
  expect(cs).toContain(
    "- Henry Organizace publikuje jen pull request, který mu přiřadil uživatel s právem zápisu, a to po schválení přesného headu a se zelenými kontrolami;",
  );
  expect(cs).not.toContain("/lazurio publish");
  // Issue #99: the text this preset adds says Environment, never Machine.
  const manual = (locale: "cs" | "en") =>
    renderManual({
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      profile: presetProfile("hosted-organization-steward", "linux", {
        locale,
      }),
    })["manual/this-machine.md"];
  for (const [document, from, to] of [
    [
      en,
      "## The agent and the bots of this Environment",
      "## How work is done here",
    ],
    [cs, "## Agent a boti tohoto Prostředí", "## Jak se tu pracuje"],
    [manual("en"), "## Lazurio MausBot", "## How the user works with you"],
    [manual("cs"), "## Lazurio MausBot", "## Jak s tebou uživatel pracuje"],
  ] as const) {
    const section = document.slice(
      document.indexOf(from),
      document.indexOf(to),
    );
    expect(section.length).toBeGreaterThan(from.length);
    expect(section).not.toMatch(/Mašin|Machine|\bVM\b|server/);
  }
  // Who the agent is and what holds for any other agent stand before Henry's
  // powers, so an agent that is not Henry never looks for its rules there.
  for (const [document, who, other, powers, mandate] of [
    [
      manual("en"),
      "### Who the agent of this Environment is",
      "An agent other than Henry merges, approves, releases and deploys only within a mandate",
      "### The powers of the Organization's Henry",
      "**Before a merge.** An assignment is a mandate",
    ],
    [
      manual("cs"),
      "### Kdo je agent tohoto Prostředí",
      "Jiný agent než Henry slučuje, schvaluje, vydává a nasazuje jen v mezích pověření",
      "### Pravomoci Henryho Organizace",
      "**Před merge.** Přiřazení je mandát",
    ],
  ] as const) {
    const places = [who, other, powers, mandate].map((text) =>
      document.indexOf(text),
    );
    expect(places[0]).toBeGreaterThan(-1);
    expect(places).toEqual([...places].sort((left, right) => left - right));
  }
  for (const document of [en, cs])
    for (const line of document.split("\n"))
      if (
        /^- (Assignment|Přiřazení|Operator|Operátor|Identity|Identita):/.test(
          line,
        )
      )
        expect(line).not.toMatch(/Mašin|Machine|\bVM\b|server/);
  for (const journey of journeys.filter(
    (entry) => entry.preset !== "hosted-organization-steward",
  ))
    for (const locale of ["cs", "en"] as const) {
      const output = renderInstructions({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      // Lazurio MausBot is also an Operator client on every hosted preset;
      // the agent's own section and Henry's publication rule are the Steward's.
      for (const marker of [
        "## The agent and the bots of this Environment",
        "## Agent a boti tohoto Prostředí",
        "/lazurio publish",
      ])
        expect(output).not.toContain(marker);
      expect(output).not.toMatch(/\bperson(a|y|ou)\b/);
    }
});

// On the Team's shared Environment the agent says that a connection is shared
// and asks for a team account, which the person connects in Integrace, and
// Composio itself is signed in with a team account; no other preset says so
// (DEV-6637, 2026-10-05; decision F42).
test("only the Team's shared Environment asks for a team account before connecting an application", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const output = renderInstructions({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const team = journey.preset === "hosted-organization-team";
      for (const sentence of locale === "cs"
        ? [
            "Používej jen týmové účty, i v Composiu.",
            "„Připojte v Integracích týmový účet, přístup získá celý Team. Osobní účet patří do Osobního Prostředí.“",
          ]
        : [
            "Use only team accounts, including for Composio.",
            "“Connect a team account in Integrations. The whole Team gets access. Use your Personal Environment for personal accounts.”",
          ])
        expect([journey.preset, locale, output.includes(sentence)]).toEqual([
          journey.preset,
          locale,
          team,
        ]);
    }
});

test("Chat and the files manual reserve Documents for personal use only in a private Personal Environment", () => {
  for (const locale of ["cs", "en"] as const) {
    const personal = bindings.personalEntry;
    const visitor = {
      ...personal,
      entry: { ...personal.entry, audience: "public" },
    };
    for (const [preset, machine, applies] of [
      ["hosted-personal", personal, true],
      ["hosted-personal", visitor, false],
      ["hosted-organization-personal", bindings.organizationEntry, false],
      ["hosted-organization-team", bindings.teamEntry, false],
      ["hosted-organization-team", bindings.teamPublic, false],
    ] as const) {
      const output = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      expect(
        output["AGENTS.md"].includes(
          locale === "cs"
            ? "Dokumenty zde jsou jen pro osobní věci."
            : "Documents here are personal only.",
        ),
      ).toBe(applies);
      expect(
        output["manual/this-machine.md"].includes(
          locale === "cs" ? "jen pro osobní soubory" : "only to personal files",
        ),
      ).toBe(applies);
    }
  }
});

test("the Linux entry point never gives legacy local installation instructions", () => {
  for (const composition of compositions()) {
    const output = renderInstructions(composition);
    expect(output).toContain("~/Documents/");
    expect(output).not.toMatch(/GetFolderPath|`timeout`|macOS|Windows/);
  }
});

test("an Autonomous Environment with Lazurio Bots reads about Bots, one with MausBot exactly what it read before", () => {
  const { entry, ...machine } = bindings.automatedEntry;
  const mausbot = {
    ...entry,
    mausbotOrigin: "https://mausbot.workspace.example.lazurio.io",
    mausbotListenPort: 4102,
  };
  for (const locale of ["cs", "en"] as const) {
    const render = (own: unknown) =>
      renderOutputs({
        preset: "hosted-organization-steward",
        machine: { ...machine, entry: own },
        profile: presetProfile("hosted-organization-steward", "linux", {
          locale,
        }),
      });
    const before = render(entry);
    expect(render(mausbot)).toEqual(before);
    const bots = render({ ...mausbot, mausbotProduct: "lazurio-bots" });
    for (const [path, text] of Object.entries(bots))
      expect(text.replaceAll("openmausbot", ""), path).not.toMatch(
        /mausbot|OMB_GITHUB_INTAKE|steward\.openmaus/i,
      );
    const manual = bots["manual/this-machine.md"];
    for (const line of [
      "`openmausbot bot create --template HenryBot`",
      "`lazurio intake status`",
      "| `LAZURIO_GITHUB_INTAKE_SCOPE` | `organization` |",
      "| `LAZURIO_GITHUB_INTAKE_OWNERS` | `example` |",
      "`openmausbot routine`",
    ])
      expect(manual).toContain(line);
    expect(bots["AGENTS.md"]).toContain(
      locale === "cs" ? "Hlavní bot je Koordinátor" : "the Coordinator",
    );
    // Only the lines about the bots differ.
    const changed = Object.entries(bots)
      .filter(([path, text]) => before[path as keyof typeof before] !== text)
      .map(([path]) => path);
    expect(changed.sort()).toEqual([
      "AGENTS.md",
      "manual/this-machine.md",
      "manual/working-here.md",
    ]);
  }
  // A product nobody knows, or one without the entry it belongs to, is no entry.
  for (const wrong of [
    { ...mausbot, mausbotProduct: "mausbot" },
    { ...entry, mausbotProduct: "lazurio-bots" },
  ])
    expect(() =>
      renderOutputs({
        preset: "hosted-organization-steward",
        machine: { ...machine, entry: wrong },
        profile: presetProfile("hosted-organization-steward", "linux", {
          locale: "cs",
        }),
      }),
    ).toThrow();
});
