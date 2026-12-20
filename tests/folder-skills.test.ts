import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  applyPreparation,
  finalizePreparation,
} from "../src/folder/apply-preparation";
import { inspectPreparation } from "../src/folder/inspect-preparation";
import { withFolderOperationLock } from "../src/folder/lock";
import {
  moduleSentence,
  moduleWebsiteExample,
} from "../src/folder/manual-mechanisms";
import {
  manifestOutputPaths,
  manualPaths,
  outputPaths,
  recordedOutputPaths,
  retiredOutputPaths,
  skillPaths,
} from "../src/folder/outputs";
import {
  type PreparationStep,
  prepareFolderChangeLocked,
} from "../src/folder/prepare-profile-change";
import { presetProfile, workspacePreset } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import {
  instructionTemplateRevision,
  newModuleLine,
  uiCraftLine,
} from "../src/folder/render";
import { retireIncompletePreparation } from "../src/folder/retire-preparation";
import { renderSkills } from "../src/folder/skills";
import {
  folderStateSchemas,
  instructionManifestSchema,
  parseInstructionManifest,
} from "../src/folder/state";
import {
  refreshFolder,
  resumeProfileUpdate,
} from "../src/folder/update-profile";
import { personalAdoptionSince } from "../src/launchpad/marketplace";
import { messages } from "../src/launchpad/messages";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { moduleScaffoldStacks } from "../src/modules/scaffold";
import { journeys } from "./fixtures/journeys";
import { binding } from "./fixtures/machine-bindings";
import personal from "./fixtures/machine-context-personal.json";

// The Folder's agent skills (decision F14, addendum of 2026-10-14): the skill
// `new-module` as one SKILL.md for Codex (`.agents/skills/`) and the same
// bytes for Claude Code (`.claude/skills/`). They are new outputs, so a
// Folder an earlier release rendered (manifest schema 2: AGENTS.md and the
// manual) gains them, and their directories, in its next upgrade.

const codex = ".agents/skills/new-module/SKILL.md" as const;
const claude = ".claude/skills/new-module/SKILL.md" as const;
// The two skills from the Lazurio Root (decision F14, addendum of
// 2026-11-01).
const standardCodex = ".agents/skills/module-standard/SKILL.md" as const;
const standardClaude = ".claude/skills/module-standard/SKILL.md" as const;
const uiCraftCodex = ".agents/skills/ui-craft/SKILL.md" as const;
const uiCraftClaude = ".claude/skills/ui-craft/SKILL.md" as const;

function rendered(journey: (typeof journeys)[number], locale: "cs" | "en") {
  return renderOutputs({
    preset: journey.preset,
    machine: journey.machine,
    profile: presetProfile(journey.preset, journey.os, { locale }),
  });
}

// The YAML frontmatter both harnesses read: `name` and a double-quoted
// `description`.
function frontmatter(text: string) {
  const match = /^---\nname: ([a-z-]+)\ndescription: (".*")\n---\n/.exec(text);
  if (!match) throw new Error("No frontmatter");
  return {
    name: match[1],
    description: JSON.parse(match[2] ?? "") as string,
  };
}

// The six manual files every schema before 6 records; schema 6 adds
// `mechanisms.md` and `admin.md` (proposed F14 addendum of 2026-11-05).
const manualBeforeSchema6 = manualPaths.filter(
  (path) => path !== "manual/mechanisms.md" && path !== "manual/admin.md",
);

test("the skills are outputs after the manual, one file per harness, and a manifest of schema 2 owns none of them", () => {
  expect(skillPaths).toEqual([
    codex,
    claude,
    standardCodex,
    standardClaude,
    uiCraftCodex,
    uiCraftClaude,
    ".agents/skills/admin-request/SKILL.md",
    ".claude/skills/admin-request/SKILL.md",
  ]);
  expect(manifestOutputPaths[8]).toEqual([
    "AGENTS.md",
    ...manualPaths,
    codex,
    claude,
    ".agents/skills/henry-review/SKILL.md",
    ".claude/skills/henry-review/SKILL.md",
    standardCodex,
    standardClaude,
    uiCraftCodex,
    uiCraftClaude,
    ".agents/skills/admin-request/SKILL.md",
    ".claude/skills/admin-request/SKILL.md",
  ]);
  expect(manualPaths).not.toContain("manual/new-module.md" as never);
  expect(new Set(manifestOutputPaths[7])).toEqual(
    new Set([...outputPaths, ...retiredOutputPaths]),
  );
  expect(new Set(manifestOutputPaths[6])).toEqual(
    new Set([
      ...outputPaths,
      ".agents/skills/henry-review/SKILL.md",
      ".claude/skills/henry-review/SKILL.md",
    ]),
  );
  expect(manifestOutputPaths[5]).toEqual([
    "AGENTS.md",
    ...manualBeforeSchema6,
    codex,
    claude,
    ".agents/skills/henry-review/SKILL.md",
    ".claude/skills/henry-review/SKILL.md",
    standardCodex,
    standardClaude,
    uiCraftCodex,
    uiCraftClaude,
  ]);
  expect(manifestOutputPaths[3]).toEqual([
    "AGENTS.md",
    ...manualBeforeSchema6,
    codex,
    claude,
  ]);
  expect(manifestOutputPaths[4]).toEqual([
    "AGENTS.md",
    ...manualBeforeSchema6,
    codex,
    claude,
    ".agents/skills/henry-review/SKILL.md",
    ".claude/skills/henry-review/SKILL.md",
    standardCodex,
    standardClaude,
  ]);
  expect(manifestOutputPaths[2]).toEqual(["AGENTS.md", ...manualBeforeSchema6]);
  expect(instructionManifestSchema).toBe(9);
  expect(folderStateSchemas.manifest).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
});

test("creation checks the catalog first and routes an existing module to its own checkout on every preset", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(journey, locale);
      const create = outputs[codex];
      const standard = outputs[standardCodex];
      const catalog = create.indexOf("lazurio module list");
      expect(catalog).toBeGreaterThan(0);
      expect(create.indexOf("`module-standard`")).toBeGreaterThan(catalog);
      expect(create.indexOf("## 1.")).toBeGreaterThan(catalog);
      expect(standard).toContain("`new-module`");
      expect(standard).toContain(
        locale === "cs"
          ? "Nevytvářej druhý repozitář"
          : "Do not create a second repository",
      );
      expect(standard).not.toContain("lazurio module create");
      if (journey.preset === "hosted-personal") {
        expect(create).not.toContain("admin-request");
        expect(standard).not.toContain("admin-request");
      }
    }
});

test("every Environment renders the skill new-module in its locale, the same bytes for Codex and Claude Code: what a module is, the interview first, the agent's technical choices, the plan and the route its preset allows", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(journey, locale);
      const text = outputs[codex];
      const cs = locale === "cs";
      const personal =
        workspacePreset(journey.preset).personalspace === "present";
      const organizations = journey.preset !== "hosted-personal";
      expect(outputs[claude]).toBe(text);
      // The frontmatter: the name and a description that triggers on a new
      // module, app, tool, overview or website and on the brief.
      const { name, description } = frontmatter(text);
      expect(name).toBe("new-module");
      for (const word of cs
        ? ["modul", "aplikaci", "nástroj", "přehled", "web", "+ Nový modul"]
        : ["module", "app", "tool", "overview", "website", "+ Nový modul"])
        expect([word, description.includes(word)]).toEqual([word, true]);
      expect(description.length).toBeLessThan(1024);
      expect(text).toContain(cs ? "\n# Nový modul\n" : "\n# A new module\n");
      expect(text).toContain(`<!-- ${instructionTemplateRevision}; `);
      // What a module is and why, before the interview.
      const what = text.indexOf(
        cs ? "## Co je modul a proč" : "## What a module is and why",
      );
      const interview = text.indexOf(
        cs ? "## 1. Rozhovor o účelu" : "## 1. The interview about the purpose",
      );
      expect(what).toBeGreaterThan(0);
      expect(interview).toBeGreaterThan(what);
      for (const phrase of cs
        ? [
            "**Rozhraní pro uživatele.**",
            "**Místo pro data a pro agenty.**",
            "**Vlastní procesy a skilly.**",
            "`.agents/skills/`",
            "**samostatný Git repozitář**",
            "Nikdy ho nezakládej ručně",
          ]
        : [
            "**A UI for users.**",
            "**A place for data and for agents.**",
            "**Processes and skills of its own.**",
            "`.agents/skills/`",
            "**a Git repository of its own**",
            "Never create it by hand",
          ]) {
        expect([phrase, text.indexOf(phrase) > what]).toEqual([phrase, true]);
        expect([phrase, text.indexOf(phrase) < interview]).toEqual([
          phrase,
          true,
        ]);
      }
      // The interview: one non-technical question at a time, a summary and
      // a "yes".
      for (const phrase of cs
        ? [
            "jaký problém má modul vyřešit",
            "kdo ho bude používat a kde",
            "odkud se berou data",
            "co se má dít samo",
            "dobrá první verze",
            "**Jedna otázka v jedné zprávě**",
            "jen na to, co uživatel ještě neřekl",
            "**Na techniku se neptej.**",
            "počkej na jeho „ano“",
          ]
        : [
            "what problem the module is to solve",
            "who will use it and where",
            "where the data comes from",
            "what should happen on its own",
            "a good first version",
            "**One question per message**",
            "only about what the user has not said yet",
            "**Do not ask about technology.**",
            "wait for their “yes”",
          ])
        expect([phrase, text.indexOf(phrase) > interview]).toEqual([
          phrase,
          true,
        ]);
      // The stacks the agent chooses from are exactly the generator's, in its
      // order, each explained in one line.
      const stacks = [...text.matchAll(/^- `([a-z-]+)`: /gm)].map(
        (match) => match[1],
      );
      expect(stacks.slice(0, moduleScaffoldStacks.length)).toEqual([
        ...moduleScaffoldStacks,
      ]);
      // The generation says where the data lives (F69 point 8): repository-db
      // for a new module with data, a database only later and never for a new
      // module (root decision 0196 point 8), Dolt in the Organization's Server
      // services as a decided target (root decision 0209), nothing outside it.
      for (const phrase of [
        "github:Lazurio/repository-db#v3.x.y",
        "`<slug>-data`",
        "`db/`",
        "`app/v1`",
        "`app/v2`",
        "`data/v2/`",
        "`app/v3`",
        "`app/v4`",
        "Dolt",
        "`default_app`",
        "`app/v<N+1>/`",
        "Lazurio/LazurioPlatform#818",
        "0196",
        "0209",
        cs
          ? "**Výchozí volba pro nový modul s daty**"
          : "**The default for a new module with data**",
        cs
          ? "**U nového modulu databázi nikdy nezakládej.**"
          : "**Never create a database for a new module.**",
        cs
          ? "Neon ani jinou databázi mimo Organizaci nedoporučuj."
          : "Do not recommend Neon or any other database outside the Organization.",
      ])
        expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
      expect(text).not.toContain("**Neon**");
      // The plan before anything is created.
      expect(text).toContain(
        cs ? "## 4. Plán k potvrzení" : "## 4. The plan to confirm",
      );
      // The personal route, only where this Environment has a Personalspace.
      for (const command of [
        "lazurio module create personalspace/<slug> --stack <stack> --name '",
        "--confirm <plan> --json",
        'worktree add -b <branch> "$PWD/personalspace/.worktrees/<task>" main',
        "gh repo view <login>/<slug> --json isPrivate,owner",
        "lazurio module start personalspace/<slug> --json",
        "`plan-changed`",
        "`personalspace_root_on_main`",
        "`create-uncertain`",
      ])
        expect([command, text.includes(command)]).toEqual([command, personal]);
      expect(text.includes("`personalspace-not-here`")).toBe(!personal);
      // An Organization's module by the Organization form, only where the
      // preset holds Organizations (F52 addendum of 2026-10-14).
      for (const command of [
        "lazurio module create <",
        "--teams <team,team>",
        '.worktrees/root/<task>" main',
        "`organization-owner-required`",
        "`teams-required`",
      ])
        expect([command, text.includes(command)]).toEqual([
          command,
          organizations,
        ]);
      expect(text).not.toContain("organization-form-unavailable");
      // The data repository by --data, in both forms; never by hand.
      for (const phrase of [
        "`--data`",
        "`data-init-failed`",
        "`data_needs_bun_app`",
        "`data-repository-exists`",
        "docs/app-contract.md",
      ])
        expect([phrase, text.includes(phrase)]).toEqual([phrase, true]);
      expect(text).not.toContain("--create-remote");
      // AGENTS.md points to the skill; the manual has no page for it.
      expect(outputs["AGENTS.md"]).toContain(newModuleLine[locale]);
      expect(outputs["AGENTS.md"]).not.toContain("manual/new-module.md");
    }
});

// What agents tell people about modules (decision F14, addendum of
// 2026-11-05): the one sentence, the website, the undo and Files on every
// preset; templates, access and the request to the Admin where they exist.
test("the skill new-module explains a module in the shared words on every preset, and templates, access and the request by what the preset holds", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const text = rendered(journey, locale)[codex];
      const cs = locale === "cs";
      const personal =
        workspacePreset(journey.preset).personalspace === "present";
      const organizations = journey.preset !== "hosted-personal";
      const interview = text.indexOf(
        cs ? "## 1. Rozhovor o účelu" : "## 1. The interview about the purpose",
      );
      for (const phrase of [
        moduleSentence[locale],
        moduleWebsiteExample[locale],
        cs
          ? "co je v historii modulu, jde vrátit"
          : "what is in the module's history can be undone",
        cs ? "**Soubory, nebo modul.**" : "**Files or a module.**",
      ]) {
        expect([phrase, text.indexOf(phrase) > 0]).toEqual([phrase, true]);
        expect([phrase, text.indexOf(phrase) < interview]).toEqual([
          phrase,
          true,
        ]);
      }
      expect(
        text.includes(cs ? "výdaje domácnosti" : "household expenses"),
      ).toBe(personal);
      // The template before the stack, by the release's own adoption, where
      // the Marketplace can add one.
      const stacks = text.indexOf("- `vite-react`: ");
      const template = text.indexOf(
        cs ? "**Nejdřív šablona.**" : "**A template first.**",
      );
      expect(template > interview && template < stacks).toBe(organizations);
      for (const phrase of [
        "repos/Lazurio/marketplace/contents/index.json",
        `.summary.${locale}`,
        messages(locale).marketAdd,
      ])
        expect([phrase, text.includes(phrase)]).toEqual([
          phrase,
          organizations,
        ]);
      // The release's guide wherever a template can be adopted: into an
      // Organization, or into the personal space for the templates listed
      // there (root decision 0261), which a personal-only preset names.
      expect(text.includes("`docs/adoption.md`")).toBe(
        organizations || personal,
      );
      // Every preset with a personal space names the templates it takes, the
      // one with Organizations beside it (`local`) too, and none says that
      // templates do not go there (root decision 0261).
      for (const id of Object.keys(personalAdoptionSince))
        expect([id, text.includes(`\`${id}\``)]).toEqual([id, personal]);
      expect(
        text.includes(
          cs
            ? "Do osobního prostoru šablony zatím nejdou"
            : "Templates do not go into a personal space yet",
        ),
      ).toBe(false);
      expect(text).toContain(messages(locale).marketAppTemplates);
      // Who gets the module and the way of a person without the role, only
      // where the preset holds Organizations.
      for (const phrase of cs
        ? [
            "kteří kolegové a které Teamy na něm budou pracovat",
            "Přehledu Organizace → Moduly → Přístup",
            "decisions 0186, 0232",
            "`admin-request`",
            "`manual/mechanisms.md`",
            "obvykle do hodiny po merge slotu",
            "agent ho nepřečte; jméno z manifestu Organizace vidět může",
          ]
        : [
            "which colleagues and which Teams will work on it",
            "the Organization's Dashboard → Modules → Access",
            "decisions 0186, 0232",
            "`admin-request`",
            "`manual/mechanisms.md`",
            "within an hour of the slot's merge",
            "the agent cannot read it; its name may still show in the Organization's manifest",
          ])
        expect([phrase, text.includes(phrase)]).toEqual([
          phrase,
          organizations,
        ]);
      expect(text).not.toContain(
        cs ? "ať ho založí Owner" : "suggest an Owner creates it",
      );
      // The check-access button comes with the Launchpad's own change.
      expect(text).not.toContain(cs ? "Zkontrolovat přístupy" : "Check access");
    }
});

test("the skill module-standard says what the N of app/vN means and the skill admin-request names a new module and a Module role", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(journey, locale);
      const cs = locale === "cs";
      expect(outputs[standardCodex]).toContain(
        cs
          ? "`N` neříká kvalitu, ale kde leží data"
          : "`N` says not quality but where the data lives",
      );
      expect(outputs[standardCodex]).toContain("`docs/module-standard.md`");
      const admin = outputs[".agents/skills/admin-request/SKILL.md"];
      if (journey.preset === "hosted-personal") {
        expect(admin).toBeUndefined();
        continue;
      }
      const { description } = frontmatter(admin ?? "");
      for (const phrase of cs
        ? ["nový modul (s potvrzeným popisem)", "roli modulu"]
        : ["a new module (with a confirmed description)", "a Module role"])
        expect([phrase, description.includes(phrase)]).toEqual([phrase, true]);
    }
});

test("where both places exist, an Organization's module continues at its own route: steps 5 to 7 are the personal module's only", () => {
  let checked = 0;
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const personal =
        workspacePreset(journey.preset).personalspace === "present";
      const organizations = journey.preset !== "hosted-personal";
      const text = rendered(journey, locale)[codex];
      const cs = locale === "cs";
      const route = text.indexOf(
        cs ? "**Modul Organizace.**" : "**An Organization's module.**",
      );
      const stop = text.indexOf(
        cs
          ? "**Modul Organizace pokračuje tady, ne kroky 5 až 7 níže.**"
          : "**An Organization's module continues here, not with steps 5 to 7 below.**",
      );
      expect(stop > route && route > 0).toBe(personal && organizations);
      if (!(personal && organizations)) continue;
      checked += 1;
      // The Organization's bar follows its stop, before the personal steps.
      const step5 = text.indexOf(
        cs
          ? "## 5. Založení osobního modulu"
          : "## 5. Founding a personal module",
      );
      // The first version runs from the worktree; the module starts by the
      // CLI only after both pull requests are merged.
      const wait = text.indexOf(
        cs
          ? "`lazurio module start` teď nepoužívej"
          : "Do not use `lazurio module start` yet",
      );
      const bar = text.indexOf(
        cs
          ? "lazurio module start <Organizace>/<slug> --json"
          : "lazurio module start <Organization>/<slug> --json",
      );
      expect(stop < wait && wait < bar && bar < step5).toBe(true);
      // Every heading after the plan says whose steps they are.
      for (const heading of cs
        ? [
            "## 6. První verze osobního modulu",
            "## 7. Publikace osobního modulu",
          ]
        : [
            "## 6. A personal module's first version",
            "## 7. Publishing a personal module",
          ])
        expect(text.indexOf(heading)).toBeGreaterThan(step5);
      // Between the Organization's route and the personal steps, no command
      // creates anything in the personal space; the personal run comes only
      // after.
      const between = text.slice(route, step5);
      for (const command of [
        "personalspace/.worktrees",
        "gh repo view <login>/<slug>",
      ])
        expect([command, between.includes(command)]).toEqual([command, false]);
      expect(
        text.indexOf("personalspace/<slug> --stack <stack> --name '<"),
      ).toBeLessThan(route);
      expect(
        text.lastIndexOf("lazurio module create personalspace/<slug> --stack"),
      ).toBeGreaterThan(step5);
    }
  expect(checked).toBeGreaterThan(0);
});

test("the skill has the same sections in both languages on every preset", () => {
  for (const journey of journeys) {
    const skill = (locale: "cs" | "en") =>
      renderSkills({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      })[codex].split("\n");
    const cs = skill("cs");
    const en = skill("en");
    expect(cs.length).toBe(en.length);
    expect(cs.map((line) => /^#+ /.exec(line)?.[0] ?? "")).toEqual(
      en.map((line) => /^#+ /.exec(line)?.[0] ?? ""),
    );
  }
});

test("a manifest of schema 2 owns exactly AGENTS.md and the manual, schema 3 adds new-module and schema 4 owns every output", () => {
  const digest = "a".repeat(64);
  const digests = (paths: readonly string[]) =>
    Object.fromEntries(paths.map((path) => [path, digest]));
  const manifest = (schemaVersion: number, paths: readonly string[]) => ({
    schemaVersion,
    preferenceRevision: 1,
    templateRevision: "base-instructions-50",
    outputs: digests(paths),
  });
  const older = parseInstructionManifest(manifest(2, manifestOutputPaths[2]));
  expect(older.schemaVersion).toBe(2);
  expect(Object.keys(older.outputs)).toEqual([...manifestOutputPaths[2]]);
  expect(
    parseInstructionManifest(manifest(3, manifestOutputPaths[3])).outputs[
      claude
    ],
  ).toBe(digest);
  expect(
    parseInstructionManifest(manifest(5, manifestOutputPaths[5])).outputs[
      uiCraftClaude
    ],
  ).toBe(digest);
  expect(
    parseInstructionManifest(manifest(6, manifestOutputPaths[6])).outputs[
      "manual/mechanisms.md"
    ],
  ).toBe(digest);
  expect(
    parseInstructionManifest(manifest(7, manifestOutputPaths[7])).outputs[
      ".claude/skills/oponentura/SKILL.md"
    ],
  ).toBe(digest);
  // Each schema has one set: no skills in a schema 2 manifest, only
  // new-module in a schema 3 manifest, no ui-craft in schema 4, no
  // mechanisms.md, admin.md or admin-request in schema 5, no oponentura in
  // schema 6, every output in schema 7, and no other schema.
  expect(() => parseInstructionManifest(manifest(2, outputPaths))).toThrow();
  expect(() =>
    parseInstructionManifest(manifest(3, manifestOutputPaths[2])),
  ).toThrow();
  expect(() => parseInstructionManifest(manifest(3, outputPaths))).toThrow();
  expect(() =>
    parseInstructionManifest(manifest(4, manifestOutputPaths[3])),
  ).toThrow();
  expect(() => parseInstructionManifest(manifest(4, outputPaths))).toThrow();
  expect(() =>
    parseInstructionManifest(manifest(5, manifestOutputPaths[4])),
  ).toThrow();
  expect(() => parseInstructionManifest(manifest(5, outputPaths))).toThrow();
  expect(() =>
    parseInstructionManifest(manifest(6, manifestOutputPaths[5])),
  ).toThrow();
  expect(() => parseInstructionManifest(manifest(6, outputPaths))).toThrow();
  expect(() =>
    parseInstructionManifest(manifest(7, manifestOutputPaths[6])),
  ).toThrow();
  expect(() => parseInstructionManifest(manifest(8, outputPaths))).toThrow();
});

// A personal Remote Environment's Folder, as in the refresh tests: hosted, so
// its top level is checked against the claimed boundary on every change.
const machine = binding(personal);
const noChoices = {
  preset: undefined,
  locale: undefined,
  detail: undefined,
  coordination: undefined,
} as const;

async function setup(locale: "cs" | "en" = "en") {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "folder-skills-")),
  );
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o700 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await initializeMachineFolder(folder, machine, { ...noChoices, locale });
  return { parent, folder };
}

// The Folder as the release before the skills left it: manifest schema 2,
// AGENTS.md and the six manual files with that release's revision and text
// this product cannot render, and no `.agents/` or `.claude/` at all.
async function renderedBeforeTheSkills(folder: string) {
  const path = join(folder, ".lazurio", "instructions.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  await rm(join(folder, ".agents"), { recursive: true });
  await rm(join(folder, ".claude"), { recursive: true });
  // That release had no `mechanisms.md` and `admin.md` either.
  for (const output of manualPaths)
    if (!manifestOutputPaths[2].includes(output))
      await rm(join(folder, output));
  const outputs: Record<string, string> = {};
  for (const output of manifestOutputPaths[2]) {
    const content = `${(await readFile(join(folder, output), "utf8"))
      .replaceAll(instructionTemplateRevision, "base-instructions-50")
      .replaceAll(newModuleLine.cs, "")
      .replaceAll(newModuleLine.en, "")
      .replaceAll(uiCraftLine.cs, "")
      .replaceAll(uiCraftLine.en, "")}\nText of an earlier release.\n`;
    await writeFile(join(folder, output), content);
    outputs[output] = createHash("sha256").update(content).digest("hex");
  }
  await writeFile(
    path,
    JSON.stringify({
      ...manifest,
      schemaVersion: 2,
      templateRevision: "base-instructions-50",
      outputs,
    }),
  );
}

// Every output and both state files as they are, an absent output as null.
async function snapshot(folder: string) {
  const files: Record<string, string | null> = {};
  for (const path of outputPaths)
    files[path] = await readFile(join(folder, path), "utf8").catch(() => null);
  for (const name of ["preferences.json", "instructions.json"])
    files[name] = await readFile(join(folder, ".lazurio", name), "utf8");
  return files;
}

async function expectCurrent(folder: string) {
  const preferences = JSON.parse(
    await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
  );
  const current = renderOutputs({
    preset: preferences.preset.name,
    machine: preferences.machine,
    profile: preferences.profile,
  });
  for (const path of outputPaths) {
    const text = current[path];
    if (text === undefined)
      expect(await lstat(join(folder, path)).catch(() => null)).toBeNull();
    else expect(await readFile(join(folder, path), "utf8")).toBe(text);
  }
  const manifest = JSON.parse(
    await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
  );
  expect(manifest.schemaVersion).toBe(instructionManifestSchema);
  expect(manifest.templateRevision).toBe(instructionTemplateRevision);
  expect(Object.keys(manifest.outputs)).toEqual(recordedOutputPaths(current));
}

test.skipIf(process.platform === "win32")(
  "a new Folder carries the skills from its initialization, in owner-only directories",
  async () => {
    const { parent, folder } = await setup("cs");
    try {
      await expectCurrent(folder);
      for (const directory of [
        ".agents",
        ".agents/skills",
        ".agents/skills/new-module",
        ".agents/skills/module-standard",
        ".agents/skills/ui-craft",
        ".claude",
        ".claude/skills",
        ".claude/skills/new-module",
        ".claude/skills/module-standard",
        ".claude/skills/ui-craft",
      ])
        expect((await lstat(join(folder, directory))).mode & 0o777).toBe(0o700);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const locale of ["cs", "en"] as const)
  test.skipIf(process.platform === "win32")(
    `a Folder an earlier release rendered gains the skills in ${locale} by the next refresh, and a second refresh is unchanged`,
    async () => {
      const { parent, folder } = await setup(locale);
      try {
        await renderedBeforeTheSkills(folder);
        expect(await refreshMachineFolder(folder, machine)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
        await expectCurrent(folder);
        expect(
          frontmatter(await readFile(join(folder, claude), "utf8")),
        ).toEqual(frontmatter(await readFile(join(folder, codex), "utf8")));
        expect(await refreshMachineFolder(folder, machine)).toEqual({
          code: 0,
          result: { kind: "unchanged" },
        });
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "what a harness or the person keeps in .claude/ and .agents/ stays: the upgrade writes beside it, also in a group-writable directory",
  async () => {
    const { parent, folder } = await setup();
    try {
      await renderedBeforeTheSkills(folder);
      await mkdir(join(folder, ".claude"));
      await chmod(join(folder, ".claude"), 0o775);
      await writeFile(join(folder, ".claude", "settings.local.json"), "{}\n");
      await mkdir(join(folder, ".agents", "skills", "my-own"), {
        recursive: true,
      });
      await writeFile(
        join(folder, ".agents", "skills", "my-own", "SKILL.md"),
        "My own skill\n",
      );
      expect(await refreshMachineFolder(folder, machine)).toEqual({
        code: 0,
        result: { kind: "refreshed", revision: 2 },
      });
      await expectCurrent(folder);
      expect(
        await readFile(join(folder, ".claude", "settings.local.json"), "utf8"),
      ).toBe("{}\n");
      expect(
        await readFile(
          join(folder, ".agents", "skills", "my-own", "SKILL.md"),
          "utf8",
        ),
      ).toBe("My own skill\n");
      expect((await lstat(join(folder, ".claude"))).mode & 0o777).toBe(0o775);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a file of the person's at a skill's path is never replaced: the upgrade is refused by path and nothing is written",
  async () => {
    const { parent, folder } = await setup();
    try {
      await renderedBeforeTheSkills(folder);
      await mkdir(join(folder, ".claude", "skills", "new-module"), {
        recursive: true,
      });
      await writeFile(join(folder, claude), "My own notes\n", { mode: 0o600 });
      const before = await snapshot(folder);
      expect(await refreshMachineFolder(folder, machine)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "unowned-file", path: claude },
      });
      expect(await snapshot(folder)).toEqual(before);
      await expect(lstat(join(folder, ".agents"))).rejects.toThrow();
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a symlinked .claude/ is never followed: the upgrade is refused as an unsafe path and nothing is written",
  async () => {
    const { parent, folder } = await setup();
    try {
      await renderedBeforeTheSkills(folder);
      const elsewhere = join(parent, "elsewhere");
      await mkdir(elsewhere, { mode: 0o700 });
      await symlink(elsewhere, join(folder, ".claude"));
      const before = await snapshot(folder);
      expect(await refreshMachineFolder(folder, machine)).toEqual({
        code: 2,
        result: { kind: "blocked", reason: "unsafe-path", path: claude },
      });
      expect(await snapshot(folder)).toEqual(before);
      await expect(lstat(join(elsewhere, "skills"))).rejects.toThrow();
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const stop of ["prepared", "applied"] as const)
  test.skipIf(process.platform === "win32")(
    `an upgrade that creates the skills, interrupted after ${stop}, completes by profile-resume`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await renderedBeforeTheSkills(folder);
        await expect(
          refreshFolder(folder, machine, async (step) => {
            if (step === stop) throw new Error("interrupted");
          }),
        ).rejects.toThrow("interrupted");
        expect(await resumeProfileUpdate(folder, 2)).toEqual({
          kind: "recovered",
          revision: 2,
        });
        await expectCurrent(folder);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// Prepare the upgrade under the Folder's lock, as the refresh does, and stop.
async function prepareUpgrade(
  folder: string,
  checkpoint?: (step: PreparationStep) => Promise<void>,
) {
  return withFolderOperationLock(join(folder, ".lazurio"), (assertHeld) =>
    prepareFolderChangeLocked(
      folder,
      { kind: "handover", machine },
      assertHeld,
      checkpoint,
    ),
  );
}

for (const stop of [
  null,
  "renamed:manual/troubleshooting.md",
  `renamed:${codex}`,
  codex,
  `renamed:${claude}`,
  "renamed:instructions.json",
] as const)
  test.skipIf(process.platform === "win32")(
    `the activation that creates the skills resumes after ${stop ?? "no interruption"}`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await renderedBeforeTheSkills(folder);
        expect((await prepareUpgrade(folder)).kind).toBe("prepared");
        // The prepared upgrade is inspected as consistent before activation.
        const previous = (await inspectPreparation(folder)).previousIdentities;
        expect([previous[codex], previous[claude]]).toEqual([null, null]);
        if (stop)
          await expect(
            applyPreparation(folder, async (step) => {
              if (step === stop) throw new Error("Injected interruption");
            }),
          ).rejects.toThrow("Injected interruption");
        expect(await applyPreparation(folder)).toEqual({
          kind: "applied-journal-retained",
          revision: 2,
        });
        await finalizePreparation(folder, 2);
        await expectCurrent(folder);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

test.skipIf(process.platform === "win32")(
  "the activation resumes when it created a skill's directories but not the file",
  async () => {
    const { parent, folder } = await setup();
    try {
      await renderedBeforeTheSkills(folder);
      expect((await prepareUpgrade(folder)).kind).toBe("prepared");
      // An interruption between the directories and the rename.
      await mkdir(join(folder, ".claude", "skills", "new-module"), {
        recursive: true,
        mode: 0o700,
      });
      expect(await applyPreparation(folder)).toEqual({
        kind: "applied-journal-retained",
        revision: 2,
      });
      await finalizePreparation(folder, 2);
      await expectCurrent(folder);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a file that appears at a skill's path after the upgrade was prepared stops it, and the file is kept",
  async () => {
    const { parent, folder } = await setup();
    try {
      await renderedBeforeTheSkills(folder);
      expect((await prepareUpgrade(folder)).kind).toBe("prepared");
      await mkdir(join(folder, ".claude", "skills", "new-module"), {
        recursive: true,
      });
      await writeFile(join(folder, claude), "Written meanwhile\n", {
        mode: 0o600,
      });
      await expect(inspectPreparation(folder)).rejects.toThrow(
        "no longer matches",
      );
      await expect(applyPreparation(folder)).rejects.toThrow("conflicts");
      expect(await readFile(join(folder, claude), "utf8")).toBe(
        "Written meanwhile\n",
      );
      expect(
        JSON.parse(
          await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
        ).schemaVersion,
      ).toBe(2);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const stop of [
  "before",
  "preferences",
  "manifest",
  "instructions",
  "manual",
] as const)
  test.skipIf(process.platform === "win32")(
    `an upgrade interrupted while staging at ${stop} is retired without writing the skills, and the next refresh creates them`,
    async () => {
      const { parent, folder } = await setup();
      try {
        await renderedBeforeTheSkills(folder);
        const before = await snapshot(folder);
        await expect(
          prepareUpgrade(folder, async (step) => {
            if (step === stop) throw new Error("Interrupted");
          }),
        ).rejects.toThrow("Interrupted");
        expect(
          (await retireIncompletePreparation(folder, 1, "c".repeat(32))).kind,
        ).toBe("incomplete-preparation-retained");
        expect(await snapshot(folder)).toEqual(before);
        await expect(lstat(join(folder, ".agents"))).rejects.toThrow();
        await expect(lstat(join(folder, ".claude"))).rejects.toThrow();
        expect(await refreshMachineFolder(folder, machine)).toEqual({
          code: 0,
          result: { kind: "refreshed", revision: 2 },
        });
        await expectCurrent(folder);
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );

// The two skills from the Lazurio Root (decision F14, addendum of
// 2026-11-01): on every preset and in both locales the same bytes for both
// harnesses, the same sections in both languages, and the rules an agent
// needs: the persona's review only through GitHub and only on the exact head,
// and a module's secrets, siblings and built version as the Platform reads
// them.
test("module-standard renders in both harnesses with the Platform's rules", () => {
  for (const journey of journeys) {
    const cs = rendered(journey, "cs");
    const en = rendered(journey, "en");
    for (const outputs of [cs, en]) {
      expect(outputs[standardClaude]).toBe(outputs[standardCodex]);
      expect(frontmatter(outputs[standardCodex] ?? "").name).toBe(
        "module-standard",
      );
      const standard = outputs[standardCodex];
      for (const rule of [
        "LAZURIO_RUNTIME_LISTENER_<ID>_HOST",
        "LAZURIO_RUNTIME_SECRET_<",
        "required_module_slots",
        "LAZURIO_RUNTIME_SIBLING_<SLUG>_ORIGIN",
        "build_output",
        "start_script",
        "LAZURIO_RUNTIME_BUILD_OUTPUT",
        "lazurio module start",
        "Lazurio/LazurioPlatform",
      ])
        expect(standard).toContain(rule);
    }
  }
});

test("oponentura is retired everywhere and Organization skills are absent from hosted Personal Folders", () => {
  for (const journey of journeys) {
    for (const locale of ["cs", "en"] as const) {
      const outputs = rendered(journey, locale);
      const personal = journey.preset === "hosted-personal";
      for (const root of [".agents/skills", ".claude/skills"] as const) {
        expect(outputs[`${root}/oponentura/SKILL.md`]).toBeUndefined();
        expect(outputs[`${root}/admin-request/SKILL.md`] === undefined).toBe(
          personal,
        );
        expect(outputs[`${root}/henry-review/SKILL.md`]).toBeUndefined();
      }
      if (!personal) continue;
      for (const [path, text] of Object.entries(outputs)) {
        if (path === "AGENTS.md" || path.startsWith("manual/"))
          expect(text).not.toMatch(/admin-request|henry-review/);
      }
    }
  }
});

// Schema 7 owned both copies. Only historical digests authorize retirement.
for (const edited of [false, true])
  test.skipIf(process.platform === "win32")(
    edited
      ? "an edited oponentura mirror blocks retirement of both copies before any write"
      : "two refreshes retire both oponentura copies and preserve the Organization's own skill",
    async () => {
      const { parent, folder } = await setup();
      try {
        const path = join(folder, ".lazurio/instructions.json");
        const manifest = JSON.parse(await readFile(path, "utf8"));
        for (const output of manifestOutputPaths[7]) {
          if (manifest.outputs[output]) continue;
          const file = join(folder, output);
          await mkdir(dirname(file), { recursive: true, mode: 0o700 });
          const text = `Old skill: ${output.split("/")[2]}\n`;
          await writeFile(file, text, { mode: 0o600 });
          manifest.outputs[output] = createHash("sha256")
            .update(text)
            .digest("hex");
        }
        await writeFile(
          path,
          JSON.stringify({
            ...manifest,
            schemaVersion: 7,
            templateRevision: "base-instructions-198",
          }),
        );
        const skill = "skills/oponentura/SKILL.md";
        const mirror = `.claude/${skill}`;
        const org = join(folder, "organizations/example");
        await mkdir(join(org, ".agents/skills/oponentura"), {
          recursive: true,
        });
        await mkdir(join(org, ".claude"));
        await symlink("../.agents/skills", join(org, ".claude/skills"));
        await writeFile(join(org, ".agents", skill), "Local skill");
        if (edited) {
          await writeFile(join(folder, mirror), "Local edits");
          const before = await snapshot(folder);
          expect(await refreshMachineFolder(folder, machine)).toEqual({
            code: 2,
            result: { kind: "blocked", reason: "drift", path: mirror },
          });
          expect(await snapshot(folder)).toEqual(before);
          expect(await readFile(join(folder, ".agents", skill), "utf8")).toBe(
            "Old skill: oponentura\n",
          );
          expect(await readFile(join(folder, mirror), "utf8")).toBe(
            "Local edits",
          );
        } else {
          for (const kind of ["refreshed", "unchanged"]) {
            expect(
              (await refreshMachineFolder(folder, machine)).result.kind,
            ).toBe(kind);
            await expectCurrent(folder);
            for (const root of [".agents", ".claude"])
              await expect(
                lstat(join(folder, root, skill)),
              ).rejects.toMatchObject({ code: "ENOENT" });
          }
        }
        expect(await readFile(join(org, mirror), "utf8")).toBe("Local skill");
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );
