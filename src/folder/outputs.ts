import type { BuddyFolderPath } from "./buddy-gen4";

// The files Lazurio can own in a Folder, in a stable order across manifest
// versions. The current preset decides which ones to render. Older manifests
// can still prove ownership of paths this release has retired.
export const manualEntries = Object.freeze([
  {
    path: "manual/lazurio.md",
    title: { cs: "Lazurio", en: "Lazurio" },
    summary: {
      cs: "co je Lazurio, model spolupráce a jeho hranice",
      en: "what Lazurio is, the collaboration model and its boundaries",
    },
  },
  {
    path: "manual/this-machine.md",
    title: { cs: "Tenhle Environment", en: "This Environment" },
    summary: {
      cs: "druh, Owner, preset, zóny, co kam smí, jak s tebou uživatel pracuje, nástroje, peers v tailnetu a SSH",
      en: "kind, Owner, preset, zones, what may reach what, how the user works with you, tools, tailnet peers and SSH",
    },
  },
  {
    path: "manual/working-here.md",
    title: { cs: "Jak se tu pracuje", en: "Working here" },
    summary: {
      cs: "pull requesty a Publikace, Git a GitHub, bezpečné návyky, review, handoff, otevřené otázky, chybějící práva, vlastní pokyny, Integrace a tajné údaje",
      en: "pull requests and Publication, Git and GitHub, safe habits, review, handoff, open questions, missing rights, own instructions, Integrations and secrets",
    },
  },
  {
    path: "manual/roles.md",
    title: { cs: "Role", en: "Roles" },
    summary: {
      cs: "Uživatel, Kolega, úrovně přístupu, Owner, Buddy, Task Agent",
      en: "User, Kolega, levels of access, Owner, Buddy, Task Agent",
    },
  },
  {
    path: "manual/mechanisms.md",
    title: { cs: "Jak Lazurio funguje", en: "How Lazurio works" },
    summary: {
      cs: "Prostředí, Organizace a role, moduly a přístupy, Integrace, Publikace, zdroj AI, zařízení a síť, aktualizace; co udělá uživatel a co Admin",
      en: "Environments, Organizations and roles, modules and access, Integrations, Publication, the AI source, devices and the network, updates; what the user does and what the Admin does",
    },
  },
  {
    path: "manual/admin.md",
    title: { cs: "Admin Organizace", en: "The Organization Admin" },
    summary: {
      cs: "jak poznat Admina, správní stanoviště, žádosti kolegů, zdroj AI, zařízení, přístupy a co Admin nedělá",
      en: "how to tell the Admin, the administrative station, colleagues' requests, the AI source, devices, access and what the Admin does not do",
    },
  },
  {
    path: "manual/glossary.md",
    title: { cs: "Slovník", en: "Glossary" },
    summary: {
      cs: "pojmy, které agent na Environmentu potřebuje",
      en: "the terms an agent in an Environment needs",
    },
  },
  {
    path: "manual/troubleshooting.md",
    title: {
      cs: "Instalace, aktualizace a řešení problémů",
      en: "Installation, updates and troubleshooting",
    },
    summary: {
      cs: "instalace a aktualizace i s checkouty, identita Environmentu, odmítnutí a hlášení problémů",
      en: "installation and updates with the checkouts, the Environment's identity, refusals and reporting",
    },
  },
] as const);

export const manualPaths = Object.freeze(
  manualEntries.map((entry) => entry.path),
);
export type ManualPath = (typeof manualEntries)[number]["path"];

// The agent skills the Folder carries (decision F14, addendum of 2026-10-14):
// one `SKILL.md` per skill and harness, byte-identical, where each harness
// discovers project skills in its working directory, the Folder's root:
// Codex in `.agents/skills/`, Claude Code in `.claude/skills/`. Lazurio owns
// these files only, never the directories around them, which may hold the
// person's own skills and settings. A further skill is one more name here
// and its text in `skills.ts`. `module-standard` came from the Lazurio Root
// (decision F14, addendum of 2026-11-01), `ui-craft`
// from the addendum of 2026-10-21, `admin-request` from the proposed addendum
// of 2026-11-05.
export const skillNames = Object.freeze([
  "new-module",
  "module-standard",
  "ui-craft",
  "admin-request",
] as const);
export const knownSkillNames = Object.freeze([
  ...skillNames,
  "henry-review",
  "oponentura",
] as const);
export type SkillName = (typeof skillNames)[number];
export type KnownSkillName = (typeof knownSkillNames)[number];
export const skillRoots = Object.freeze([
  ".agents/skills",
  ".claude/skills",
] as const);
export type SkillPath =
  `${(typeof skillRoots)[number]}/${KnownSkillName}/SKILL.md`;
export const skillPaths: readonly SkillPath[] = Object.freeze(
  skillNames.flatMap((name) =>
    skillRoots.map((root): SkillPath => `${root}/${name}/SKILL.md`),
  ),
);

// Buddy's Lazurio layer (root decision 0210 with its addenda of 2026-10-20
// evening, point 1, and night; decision F14's addendum of 2026-10-21): the
// role and rules and the Lazurio skills Lazurio delivers to every Buddy, all
// in `.agents/buddy/`, Buddy's working directory (`terminal.cwd`). Hermes
// loads `.hermes.md` from its working directory instead of AGENTS.md and the
// skills through `skills.external_dirs: [<Folder>/.agents/buddy/skills]`,
// its lowest tier, so a variant Buddy keeps in `~/.hermes/skills` shadows
// the Lazurio skill of the same name (Lazurio/hermes-agent d923a5eb,
// agent/prompt_builder.py and agent/skill_utils.py). No harness discovers
// this directory (Codex reads `.agents/skills/`), and it stays inside the
// owned `.agents/`, so the Folder's top level is unchanged. Nobody but
// Lazurio owned these files: they are no output of the digest manifest.
// Buddy GEN3 is gone (plan LZD-0033 R9), so Lazurio writes them no more:
// every change of the Folder removes them (`buddy-layer.ts`). The list stays
// for that removal, the only reader of these paths, until no Folder an older
// Lazurio wrote them into is left.
export const buddyDirectory = ".agents/buddy" as const;
export const buddySkillNames = Object.freeze([
  "lazurio-t3-orchestration",
  "lazurio-mausbot",
  "lazurio-buddy-pomocnici",
] as const);
export type BuddySkillName = (typeof buddySkillNames)[number];
export type BuddyLayerPath =
  | `${typeof buddyDirectory}/.hermes.md`
  | `${typeof buddyDirectory}/skills/lazurio/${BuddySkillName}/SKILL.md`;
export const buddyRulesPath = `${buddyDirectory}/.hermes.md` as const;
export const buddySkillPath = (name: BuddySkillName): BuddyLayerPath =>
  `${buddyDirectory}/skills/lazurio/${name}/SKILL.md`;
export const buddyLayerPaths: readonly BuddyLayerPath[] = Object.freeze([
  buddyRulesPath,
  ...buddySkillNames.map(buddySkillPath),
]);

// A file the product writes in the Folder: a digest-owned output or a file of
// Buddy's Lazurio layer.
export type FolderFilePath = OutputPath | BuddyLayerPath | BuddyFolderPath;

export const outputPaths = Object.freeze([
  "AGENTS.md",
  ...manualPaths,
  ...skillPaths,
] as const);
export type OutputPath =
  | "AGENTS.md"
  | ManualPath
  | SkillPath
  | ".agents/skills/henry-review/SKILL.md"
  | ".claude/skills/henry-review/SKILL.md";
export const retiredOutputPaths = Object.freeze([
  ".agents/skills/henry-review/SKILL.md",
  ".claude/skills/henry-review/SKILL.md",
  ".agents/skills/oponentura/SKILL.md",
  ".claude/skills/oponentura/SKILL.md",
] as const);
export type RetiredOutputPath = (typeof retiredOutputPaths)[number];
export const ownedOutputPaths = Object.freeze([
  ...outputPaths,
  ...retiredOutputPaths,
] as readonly OutputPath[]);
export type OptionalSkillPath =
  `${(typeof skillRoots)[number]}/${"admin-request" | "oponentura"}/SKILL.md`;
export type RequiredSkillPath = Exclude<SkillPath, OptionalSkillPath>;
export type RequiredOutputPath = Exclude<OutputPath, OptionalSkillPath>;

// The outputs a manifest of each schema records (decision F14, addenda of
// 2026-10-14, 2026-10-21 and 2026-11-01). Schema 2 is the Folder before the
// skills: AGENTS.md and the manual. Schema 3 is the Folder with its first
// skill, `new-module`. Schema 4 adds `henry-review` and `module-standard`.
// A release that renders an output an older Folder does not record creates it
// in that Folder's upgrade, where its absence is the proof that nothing of the
// person's is replaced. Schema 5 adds `ui-craft`. Schema 6, which adds the
// manual's `mechanisms.md` and `admin.md` and the skill `admin-request`
// (proposed addendum of 2026-11-05), names its skills explicitly since schema
// 7 added `oponentura` (proposed addendum of 2026-11-29). Schema 8 retires it
// and allows Org-only skill outputs to be absent in a Personal Environment.
const manualPathsBeforeSchema6 = Object.freeze([
  "manual/lazurio.md",
  "manual/this-machine.md",
  "manual/working-here.md",
  "manual/roles.md",
  "manual/glossary.md",
  "manual/troubleshooting.md",
] as ManualPath[]);
const skillPathsOf = (names: readonly KnownSkillName[]) =>
  names.flatMap((name) =>
    skillRoots.map((root): SkillPath => `${root}/${name}/SKILL.md`),
  );
export const manifestOutputPaths = Object.freeze({
  2: Object.freeze(["AGENTS.md", ...manualPathsBeforeSchema6] as OutputPath[]),
  3: Object.freeze([
    "AGENTS.md",
    ...manualPathsBeforeSchema6,
    ...skillPathsOf(["new-module"]),
  ] as OutputPath[]),
  4: Object.freeze([
    "AGENTS.md",
    ...manualPathsBeforeSchema6,
    ...skillPathsOf(["new-module", "henry-review", "module-standard"]),
  ] as OutputPath[]),
  5: Object.freeze([
    "AGENTS.md",
    ...manualPathsBeforeSchema6,
    ...skillPathsOf([
      "new-module",
      "henry-review",
      "module-standard",
      "ui-craft",
    ]),
  ] as OutputPath[]),
  6: Object.freeze([
    "AGENTS.md",
    ...manualPaths,
    ...skillPathsOf([
      "new-module",
      "henry-review",
      "module-standard",
      "ui-craft",
      "admin-request",
    ]),
  ] as OutputPath[]),
  7: Object.freeze([
    "AGENTS.md",
    ...manualPaths,
    ...skillPathsOf([
      "new-module",
      "henry-review",
      "module-standard",
      "ui-craft",
      "admin-request",
      "oponentura",
    ]),
  ] as OutputPath[]),
  8: Object.freeze([
    "AGENTS.md",
    ...manualPaths,
    ...skillPathsOf([
      "new-module",
      "henry-review",
      "module-standard",
      "ui-craft",
      "admin-request",
    ]),
  ] as OutputPath[]),
  9: Object.freeze([
    "AGENTS.md",
    ...manualPaths,
    ...skillPaths,
  ] as OutputPath[]),
} as const);

export function isOutputPath(value: unknown): value is OutputPath {
  return (
    typeof value === "string" &&
    (ownedOutputPaths as readonly string[]).includes(value)
  );
}

// Where an output lives inside the Folder: the top level, the owned
// `manual/` directory (created by initialization only), or a skill's
// directory, which the writing transaction creates where it is absent.
export function outputFile(folder: string, path: FolderFilePath) {
  const separator = path.lastIndexOf("/");
  if (separator === -1) return { directory: folder, name: path };
  return {
    directory: `${folder}/${path.slice(0, separator)}`,
    name: path.slice(separator + 1),
  };
}

// The directories an output lies in, Folder-relative, outermost first:
// none for AGENTS.md, `manual` for a manual file, `.agents`,
// `.agents/skills` and `.agents/skills/<name>` for a Codex skill.
export function outputDirectories(path: FolderFilePath): readonly string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

// One flat name per output inside a transaction or journal directory, so the
// exact-entry checks of the transaction stay one level deep.
export function stagedName(path: OutputPath): string {
  return path.replaceAll("/", "-");
}

export function receiptName(path: OutputPath): string {
  return path === "AGENTS.md"
    ? "created-agents.json"
    : `created-${stagedName(path).replace(/\.md$/, "")}.json`;
}

// Keep the transaction order stable across schemas. Retired outputs are
// visited only while a previous manifest still records ownership of them.
export function recordedOutputPaths(
  outputs: Readonly<Partial<Record<OutputPath, unknown>>>,
) {
  return outputPaths.filter((path) => outputs[path] !== undefined);
}

export function recordedOutputEntries<T>(
  outputs: Readonly<Partial<Record<OutputPath, T>>>,
) {
  const entries: [OutputPath, T][] = [];
  for (const path of outputPaths) {
    const value = outputs[path];
    if (value !== undefined) entries.push([path, value]);
  }
  return entries;
}

export function changedOutputPaths(
  previous: Readonly<Partial<Record<OutputPath, unknown>>>,
  desired: Readonly<Partial<Record<OutputPath, unknown>>>,
) {
  return ownedOutputPaths.filter(
    (path) => previous[path] !== undefined || desired[path] !== undefined,
  );
}

export function organizationSkillPath(path: OutputPath) {
  return path.endsWith("/admin-request/SKILL.md");
}
