import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { heldCzechLabels } from "../src/folder/held-labels";
import {
  moduleSentence,
  quotedLaunchpadLabels,
} from "../src/folder/manual-mechanisms";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { messages } from "../src/launchpad/messages";
import { bindings } from "./fixtures/machine-bindings";
import { tryBinding } from "./fixtures/try-environments";

// The chapters `mechanisms.md` and `admin.md` and the skill `admin-request`
// (decision F14, proposed addendum of 2026-11-05) explain Lazurio's mechanisms
// to the agents of people in an Organization. They stay true by construction
// where they can: the Launchpad's labels come from its catalog, and every
// decision they cite, with the status they claim for it, is held to the
// register in this repository.

const environments = [
  { preset: "local", machine: null, os: "linux" },
  { preset: "hosted-personal", machine: bindings.personal, os: "linux" },
  {
    preset: "hosted-organization-personal",
    machine: bindings.organization,
    os: "linux",
  },
  { preset: "hosted-organization-team", machine: bindings.team, os: "linux" },
  {
    preset: "hosted-organization-personal",
    machine: tryBinding(),
    os: "linux",
    visitors: true,
  },
] as const;

const newOutputs = [
  "manual/mechanisms.md",
  "manual/admin.md",
  ".agents/skills/admin-request/SKILL.md",
  ".claude/skills/admin-request/SKILL.md",
] as const;

function rendered(
  environment: (typeof environments)[number],
  locale: "cs" | "en",
): Readonly<Record<string, string>> {
  const outputs = renderOutputs({
    preset: environment.preset,
    machine: environment.machine,
    profile: presetProfile(environment.preset, environment.os, { locale }),
    tools: [],
    toolNotes: {},
  }) as Record<string, string | { content: string }>;
  return Object.fromEntries(
    Object.entries(outputs).map(([path, entry]) => [
      path,
      typeof entry === "string" ? entry : entry.content,
    ]),
  );
}

// Decisions cited before the register has them, while their register pull
// request is open (0229 and 0230 waited here). When the register gains a
// number, it leaves this list (the next test says so).
const pendingInRegister = new Set<string>();

const register = readFileSync(
  join(import.meta.dir, "..", "docs", "decision-register.md"),
  "utf8",
);
const statusOf = new Map<string, string>();
for (const entry of register.split("\n### ").slice(1)) {
  const number = entry.slice(0, 4);
  const status = /- \*\*Status:\*\* ([^·\n]+)/.exec(entry)?.[1] ?? "";
  if (/^\d{4}$/.test(number)) statusOf.set(number, status.trim());
}

test("each Environment renders its applicable chapters and skill in both languages with the same structure", () => {
  for (const environment of environments) {
    const cs = rendered(environment, "cs");
    const en = rendered(environment, "en");
    for (const path of newOutputs) {
      if (path.startsWith(".") && environment.preset === "hosted-personal") {
        expect(cs[path]).toBeUndefined();
        expect(en[path]).toBeUndefined();
        continue;
      }
      expect([environment.preset, path, typeof cs[path]]).toEqual([
        environment.preset,
        path,
        "string",
      ]);
      const csLines = (cs[path] ?? "").split("\n");
      const enLines = (en[path] ?? "").split("\n");
      expect([path, csLines.length]).toEqual([path, enLines.length]);
      const headings = (lines: string[]) =>
        lines.map((line) => /^#+ /.exec(line)?.[0] ?? "").join("|");
      expect(headings(csLines)).toBe(headings(enLines));
    }
    expect(cs[".agents/skills/admin-request/SKILL.md"]).toBe(
      cs[".claude/skills/admin-request/SKILL.md"],
    );
  }
});

test("file an Admin request even when the appointment is unverified (0163)", () => {
  for (const locale of ["cs", "en"] as const) {
    const outputs = rendered(environments[2], locale);
    const skill = outputs[".agents/skills/admin-request/SKILL.md"] ?? "";
    const cs = locale === "cs";
    expect(skill).toContain("gh issue create");
    expect(skill).toContain("adminStatus: unverified");
    expect(skill).toMatch(
      cs ? /bez dalšího ptaní.*neověřeném/ : /without asking again.*unverified/,
    );
    expect(skill).toMatch(
      cs
        ? /nikoho nepřiřazuj.*AGENTS\.md.*zmínku vynech/
        : /leave .*unassigned.*AGENTS\.md.*omit the mention/,
    );
    expect(skill).toMatch(
      cs
        ? /uživateli.*jmenování.*ověř.*odkaz.*Adminovi/
        : /user.*appointment.*unverified.*link.*Admin/,
    );
    expect(skill).not.toMatch(/Před odesláním zastav|stop before sending/);
    expect(skill).toMatch(
      cs ? /Jen s ověřeným jmenováním/ : /Only a verified Admin appointment/,
    );
    expect(outputs[".agents/skills/new-module/SKILL.md"]).not.toMatch(
      /bez adresáta|unaddressed/,
    );
  }
});

test("the chapters quote the Launchpad's labels from its own catalog and leak no placeholder", () => {
  const environment = environments[2];
  for (const locale of ["cs", "en"] as const) {
    const outputs = rendered(environment, locale);
    const text = `${outputs["manual/mechanisms.md"]}\n${outputs["manual/admin.md"]}`;
    const catalog = messages(locale);
    for (const key of quotedLaunchpadLabels)
      expect([
        locale,
        key,
        text.includes(
          (locale === "cs" ? heldCzechLabels[key] : undefined) ?? catalog[key],
        ),
      ]).toEqual([locale, key, true]);
    expect(text).not.toMatch(/\{(toto|tomto|this|tohoto|v tomto)\}/);
  }
});

test("every decision the chapters and the skill cite is in the register, and a status they claim is the register's", () => {
  const outputs = rendered(environments[2], "en");
  const text = newOutputs.map((path) => outputs[path]).join("\n");
  const cited = new Set(text.match(/\b0\d{3}\b/g) ?? []);
  expect(cited.size).toBeGreaterThan(10);
  for (const number of cited)
    expect([
      number,
      statusOf.has(number) || pendingInRegister.has(number),
    ]).toEqual([number, true]);
  // "(decision 0239, not yet deployed)", "(decision 0229, not yet deployed)",
  // "(decision 0245, target model)".
  const claims = [
    ...text.matchAll(
      /decisions? (\d{4}), (not yet deployed|proposed|target model)/g,
    ),
  ];
  expect(claims.length).toBeGreaterThan(3);
  for (const [, number, claim] of claims) {
    if (pendingInRegister.has(number ?? "")) continue;
    expect([number, statusOf.get(number ?? "")?.includes(claim ?? "")]).toEqual(
      [number, true],
    );
  }
});

test("a decision leaves the pending list once the register has it", () => {
  for (const number of pendingInRegister)
    expect([number, statusOf.has(number)]).toEqual([number, false]);
});

// Decision F14, addendum of 2026-11-05: the chapter explains modules in the
// words the skill new-module uses, and no text of a Folder says what the code
// no longer does (`src/content/sync.ts`, F9's addendum of 2026-11-01).
test("the chapter explains modules, and no generated text says the product does not synchronize or recommends a database outside the Organization", () => {
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(environment, locale);
      const cs = locale === "cs";
      const chapter = outputs["manual/mechanisms.md"] ?? "";
      for (const phrase of [
        cs ? "## Moduly" : "## Modules",
        moduleSentence[locale],
        cs ? "### Kde leží data" : "### Where the data lives",
        "`data/v2/`",
        "`<slug>-data`",
        "Dolt",
        "`new-module`",

        "`lazurio organization sync`",

        "`~/Documents/`",
      ])
        expect([phrase, chapter.includes(phrase)]).toEqual([phrase, true]);
      expect(chapter).toContain("worktrees");
      const all = Object.values(outputs).join("\n");
      expect(all).not.toContain(
        cs
          ? "Odebrání přístupu ale nesmaže kopii"
          : "Revoking access does not delete a copy",
      );
      for (const claim of [
        "Synchronizaci obsahu produkt zatím neumí",
        "The product does not synchronize",
        "Synchronizaci repozitářů Organizací produkt zatím neumí",
        "doporučujeme **Neon**",
        "we recommend **Neon**",
      ])
        expect([claim, all.includes(claim)]).toEqual([claim, false]);
      const holdsOrganizations = environment.preset !== "hosted-personal";
      expect(
        (outputs["manual/troubleshooting.md"] ?? "").includes(
          "`lazurio organization sync`",
        ),
      ).toBe(holdsOrganizations);
    }
});

test("a template's copy belongs to its target: the Organization's module, or in the personal space the person's own (root decision 0261)", () => {
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const text = rendered(environment, locale)["manual/mechanisms.md"] ?? "";
      expect(text).not.toContain(
        locale === "cs"
          ? "takže je to vždy vlastní modul Organizace"
          : "so it is always the Organization's own module",
      );
      expect(text).toContain(
        locale === "cs"
          ? "v osobním prostoru osobní modul člověka, který nepatří žádné Organizaci"
          : "in a personal space the person's own personal module, which belongs to no Organization",
      );
    }
});

test("AGENTS.md sends what only the Admin does to admin-request and mechanisms.md, in writable Organization Environments", () => {
  for (const environment of environments) {
    const isPublic = "visitors" in environment;
    for (const locale of ["cs", "en"] as const) {
      const agents = rendered(environment, locale)["AGENTS.md"] ?? "";
      const named =
        agents.includes("`admin-request`") &&
        agents.includes("manual/mechanisms.md");
      expect([environment.preset, locale, named]).toEqual([
        environment.preset,
        locale,
        !isPublic && environment.preset !== "hosted-personal",
      ]);
    }
  }
});

// Decision 0239, amendment of 2026-12-27: the Organization Admin repairs the
// Organization's Applications in PROD over their own full entry. The chapter
// gives the agent the way in and its limits, every general ban on changes by
// hand names this exception, and everyone else learns whom to ask.
test("the Organization Admin's agent learns how to repair an Application in PROD, and no other rule forbids it", () => {
  const expected = {
    cs: {
      section: "## Oprava Aplikace v PROD",
      turningOn: "### Zapnutí vstupu",
      noOtherWay: "jinou cestu nehledej",
      ask: "Zeptej se, než smažeš data nebo uděláš jiný krok, který nejde vrátit.",
      readingOnly: "„Zjisti proč“ znamená jen číst.",
      ownerMerges: "Sloučí ho Vlastník Organizace.",
      roleEnds: "Když člověku skončí role Admina Organizace",
      runner:
        "nikdy ručně. Výjimkou je oprava Aplikace v PROD Adminem Organizace",
      never: "nemění servery ručně mimo opravu Aplikace v PROD",
      user: "Když Aplikace v PROD nejede, opravu má na starosti Admin Organizace",
      request: "**Opravit Aplikaci, která nejede:**",
      wayBack: "### Nová verze a návrat",
      dataStay: "**Návrat kódu nevrací data.**",
      confirmsData:
        "`resolve` a `--remote-head` potvrzují, že jsou data v pořádku, proto se před nimi zeptej.",
    },
    en: {
      section: "## Repairing an Application in PROD",
      turningOn: "### Turning the entry on",
      noOtherWay: "look for no other way",
      ask: "Ask before you delete data or take any other step that cannot be undone.",
      readingOnly: "“Find out why” means reading only.",
      ownerMerges: "The Organization Owner merges it.",
      roleEnds: "When the person's Organization Admin role ends",
      runner:
        "Never edit manually. The exception is the Organization Admin's repair of an Application in PROD",
      never:
        "does not change servers by hand except to repair an Application in PROD",
      user: "When an Application in PROD does not work, the repair is the Organization Admin's",
      request: "**Repair an Application that does not work:**",
      wayBack: "### A new version and the way back",
      dataStay: "**Returning the code does not return the data.**",
      confirmsData:
        "`resolve` and `--remote-head` confirm that the data are in order, so ask before you use them.",
    },
  } as const;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(environment, locale);
      const text = expected[locale];
      const admin = outputs["manual/admin.md"] ?? "";
      const start = admin.indexOf(`\n${text.section}\n`);
      expect(start).toBeGreaterThan(-1);
      const section = admin.slice(
        start,
        admin.indexOf("\n## ", start + text.section.length),
      );
      for (const phrase of [
        text.turningOn,
        text.noOtherWay,
        text.ask,
        text.readingOnly,
        text.ownerMerges,
        text.roleEnds,
        text.wayBack,
        text.dataStay,
        text.confirmsData,
        "apps-runtime.py open <slug>",
        "/var/lib/lazurio/apps/<slug>/trigger.json",
        "machines/<server>/owner-overlay.json",
        "--unix-socket /run/lazurio-apps/<slug>.sock",
        "redirect_uri",
        "`2xx`",
        "/var/lib/lazurio/apps/<slug>/rollouts/",
        "`data_hold`",
        "`admin_stations`",
        "`dns01_provider`",
        "`firewall_transition`",
        "  StrictHostKeyChecking yes",
        "sudo journalctl -u lazurio-app-<slug>.service",
      ])
        expect([locale, phrase, section.includes(phrase)]).toEqual([
          locale,
          phrase,
          true,
        ]);
      expect(admin).toContain(text.never);
      const mechanisms = outputs["manual/mechanisms.md"];
      expect(mechanisms).toContain(text.runner);
      expect(mechanisms).toContain(text.user);
      // Only an Environment with an Organization carries the request skill.
      const skill = outputs[".agents/skills/admin-request/SKILL.md"];
      if (skill !== undefined) expect(skill).toContain(text.request);
    }
  expect(
    rendered(environments[2], "cs")[".agents/skills/admin-request/SKILL.md"],
  ).toContain(expected.cs.request);
});
