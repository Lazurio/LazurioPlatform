import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { renderManual } from "../src/folder/manual";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { planInstructions } from "../src/folder/reconcile";
import { renderInstructions } from "../src/folder/render";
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
    coordination: "coordinator",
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
    expect(output).toContain("Organizations");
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
for (const journey of journeys.filter((entry) => entry.os !== "windows"))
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

// Decision F28 and its addendum of 2026-10-05: towards people the place an
// agent works in is the Environment, and Czech-speaking agents may also say
// „prostředí“. Every preset, both locales.
test("towards people the place is Prostředí in Czech and the Environment in English, with the companion rules (0170 addendum 2026-10-15)", () => {
  const rules = {
    cs: [
      "- Uživatelům česky říkej tomu, kde pracuješ, Prostředí: velké P, střední rod (toto Prostředí, v tomto Prostředí), druh přívlastkem. Druhy jsou jen tři: Osobní, Pracovní a Týmové Prostředí. Prostředí s automatizacemi je obyčejné Pracovní Prostředí (potřebuje-li jméno, jmenuje se Henry) a vlastní počítač uživatele druh nemá, je to „váš počítač“ (rozhodnutí 0207). Hostované vlastní jméno nemá; kde ho musíš odlišit, řekni Prostředí na serveru, nikdy Remote Environment ani Vzdálené Prostředí. Anglicky je to Environment a hostované Remote Environment. Slova Mašina, VM ani server jim pro něj neříkej; Machine zůstává technický pojem pro hranici, na které Environment běží (příkazy jako `lazurio machine …`, identifikátory, architektura).",
      "- V textech pro uživatele je produkt Lazurio (Launchpad a Dashboard jsou interní názvy; místo pojmenuj Apps, Přehled Organizace nebo Nastavení, příkazy nech přesné), Organizaci říkej Organizace, ne firma, a česky piš tento, tato, toto, ne tenhle, tahle, tohle (rozhodnutí 0170).",
    ],
    en: [
      "- Towards users, call the place you work in the Environment, and a hosted one a Remote Environment; in Czech it is Prostředí, with a capital P and neuter (toto Prostředí; the kind as an adjective). There are only three kinds: Personal, Work and Team Environment (Osobní, Pracovní, Týmové Prostředí). An Environment with automations is a plain Work Environment (named Henry where it needs a name), and the user's own computer has no kind: it is “your computer” (váš počítač) (decision 0207). In Czech a hosted one has no name of its own (only where it must be told apart, Prostředí na serveru), never Remote Environment or Vzdálené Prostředí. Do not say Machine, VM or server to them; Machine stays the technical term for the boundary an Environment runs on (commands such as `lazurio machine …`, identifiers, the architecture).",
      "- In text for users the product is Lazurio (Launchpad and Dashboard are internal names; name the place: Apps, the Organization overview or Settings, and keep commands exact), the Organization is the Organization (in Czech Organizace, not firma), and Czech demonstratives are tento, tato, toto, not tenhle, tahle, tohle (decision 0170).",
    ],
  };
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const lines = renderInstructions({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      }).split("\n");
      for (const rule of rules[locale]) expect(lines).toContain(rule);
    }
  // Three kinds and your own computer has none (root decision 0207,
  // addendum of 2026-10-18; #498): the rule names no other kind.
  for (const rule of [...rules.cs, ...rules.en])
    expect(
      /Místn\p{L}*\s+Prostředí|Automatizovan\p{L}*\s+Prostředí/u.test(rule),
    ).toBe(false);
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

// Decisions 0161 and F17: the generated AGENTS.md rule and the manual section
// it points at say the same thing on every hosted preset. The Operator owns
// the version of Lazurio and the pin is a minimum (addendum 2026-09-28); the
// agent runs `lazurio update` itself, in the background at the start of every
// piece of work, and updates a tool only with the Operator's consent (addendum
// 2026-10-02). The old "no self-update of any tool" wording is gone from both.
test("the hosted update rule in AGENTS.md agrees with the manual under decisions 0161 and F17", () => {
  for (const journey of journeys) {
    if (journey.machine === null) continue;
    for (const locale of ["cs", "en"] as const) {
      const profile = presetProfile(journey.preset, journey.os, { locale });
      const instructions = renderInstructions({
        preset: journey.preset,
        machine: journey.machine,
        profile,
      });
      const manual = renderManual({
        preset: journey.preset,
        machine: journey.machine,
        profile,
      })["manual/troubleshooting.md"] as string;
      for (const text of [instructions, manual]) {
        expect(text).toMatch(/decisions? 0161/);
        expect(text).not.toMatch(/žádný self-update|any self-update/);
        expect(text).toMatch(
          locale === "cs" ? /až s jeho souhlasem/ : /only with their consent/,
        );
        expect(text).toMatch(/na pozadí|in the background/);
      }
      expect(instructions).toContain(
        locale === "cs"
          ? "- Na začátku práce spusť na pozadí `lazurio update`"
          : "- At the start of work, run `lazurio update` in the background",
      );
      expect(manual).toContain(
        locale === "cs"
          ? "Pin provozovatele hostingu (Lazurio Machines) je jen minimum"
          : "The hosting operator's pin (Lazurio Machines) is only a minimum",
      );
    }
  }
});

// Decision 0169: the Henry Environment names its GitHub identity (the
// persona's own machine account, signed in by the responsible operator), the
// bot team in Lazurio MausBot and the publication rule; no other preset says
// any of it, and the others render exactly as before (their snapshots above
// are unchanged and the template revision is the same).
test("the Steward preset renders the persona, its bot team and the publication rule; no other preset does", () => {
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
    "- Assignment: the Environment of the Organization's Henry; responsible user `example` (GitHub id 12345).",
    "- Identity: the own GitHub user account of the Organization's Henry, a bot account, signed in to `gh` by the responsible user, who also holds its two-factor authentication and recovery. Every tool, T3 Code and every bot acts as that account within its live GitHub rights. Never sign in the user's own account or anyone else's here.",
    "## The bot team of the Organization's Henry",
    // The assignment is the instruction (root manual/pull-request-handoff.md);
    // no `/lazurio publish` comment.
    "- The Organization's Henry publishes only a pull request a user with write access assigned to it, after an approval of its exact head and with green checks;",
    "Organization `example`",
  ])
    expect(en).toContain(line);
  expect(en).not.toContain("/lazurio publish");
  const cs = steward("cs");
  expect(cs).toContain("## Tým botů Henryho Organizace");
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
      "## The bot team of the Organization's Henry",
      "## How work is done here",
    ],
    [cs, "## Tým botů Henryho Organizace", "## Jak se tu pracuje"],
    [manual("en"), "## Lazurio MausBot", "## Enabled tools"],
    [manual("cs"), "## Lazurio MausBot", "## Zapnuté nástroje"],
  ] as const) {
    const section = document.slice(
      document.indexOf(from),
      document.indexOf(to),
    );
    expect(section.length).toBeGreaterThan(from.length);
    expect(section).not.toMatch(/Mašin|Machine|\bVM\b|server/);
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
      // the persona's bot team and its publication rule are the Steward's.
      for (const marker of [
        "## The bot team of the Organization's Henry",
        "## Tým botů Henryho Organizace",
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
