import { join } from "node:path";
import { type SkillFault, skillFaults, skillsMax } from "../folder/read-skills";
import { CheckoutRefused } from "../providers/checkout-custody";
import { githubRemoteCoordinate } from "../providers/git-checkout";
import { readCheckoutFileBytes } from "../providers/owned-json";
import { inspectCanonicalInventory } from "./canonical-inventory";
import { parseCanonicalOrganization } from "./canonical-manifest";
import { defaultTeam } from "./catalog";
import { organizationSettings } from "./organization-settings";
import {
  organizationDocumentFiles,
  type readOrganizationDocuments,
} from "./read-documents";
import { classifyRepositorySlotPath } from "./repository-slots";
import {
  isExecutableOrganizationState,
  resolveOrganizationRootDocuments,
} from "./root-resolution";

// What `lazurio organization check` requires of a GEN4 Organization root
// beyond what the readers resolve
// (docs/organization-root-standard.md "CLI contract"). Reading only: the
// root's own scripts and prose are never looked at.

export type RootFinding = Readonly<{
  severity: "error" | "warning";
  /** Stable: it names the rule, never an index or a value. */
  code: string;
  /** Relative to the root, "." for the root itself. */
  path: string;
  /** JSON Pointer into the document at `path`. */
  pointer?: string;
  message: string;
  /** The observed size, of a size finding only. */
  bytes?: number;
}>;

type Documents = Extract<
  Awaited<ReturnType<typeof readOrganizationDocuments>>,
  { kind: "documents-observed" }
>;
type Data = Readonly<Record<string, unknown>>;

const { canonical: manifest, modules: inventory } = organizationDocumentFiles;

/** `AGENTS.md` in bytes: up to the first silently, up to the second with a
 * warning. */
export const agentsBytesAdvised = 8_000;
export const agentsBytesMax = 32_768;
/** GitHub takes no larger file, so whatever is there gets its size reported. */
const guideBytesMax = 100 * 1024 * 1024;

const isRecord = (value: unknown): value is Data =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const at = (value: unknown, ...keys: readonly string[]): unknown =>
  keys.reduce<unknown>(
    (inner, key) => (isRecord(inner) ? inner[key] : undefined),
    value,
  );
const error = (
  code: string,
  path: string,
  message: string,
  pointer?: string,
): RootFinding => ({
  severity: "error",
  code,
  path,
  ...(pointer === undefined ? {} : { pointer }),
  message,
});
const warning = (...finding: Parameters<typeof error>): RootFinding => ({
  ...error(...finding),
  severity: "warning",
});
const reasonOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/** The findings of a root whose documents were read, in the order of the
 * standard's table; `env` tells whether this is GitHub Actions. */
export async function rootFindings(
  directory: string,
  documents: Documents,
  env: Readonly<Record<string, string | undefined>>,
): Promise<readonly RootFinding[]> {
  const residue = residueFindings(documents);
  return [
    ...manifestFindings(documents, residue),
    ...repositoryFindings(documents, env),
    ...residue,
    ...(await claudeFindings(directory)),
    ...(await skillFindings(directory)),
    ...(await agentsFindings(directory)),
  ];
}

export const unreadableRoot: readonly RootFinding[] = Object.freeze([
  error(
    "organization_root_unreadable",
    ".",
    "The directory could not be read as an Organization root: it must be a real directory of this account, given without a symbolic link.",
  ),
]);

function manifestFindings(
  documents: Documents,
  residue: readonly RootFinding[],
): RootFinding[] {
  const findings: RootFinding[] = [];
  for (const [name, path] of [
    ["canonical", manifest],
    ["modules", inventory],
  ] as const) {
    const document = documents[name];
    const code =
      name === "canonical" ? "organization_manifest" : "modules_manifest";
    if (document.kind === "missing")
      findings.push(error(`${code}_missing`, path, "The file is required."));
    else if (document.kind === "invalid")
      findings.push(
        error(
          `${code}_unreadable`,
          path,
          `The file is not one readable JSON object${document.refused === undefined ? "" : ` (${document.refused})`}.`,
        ),
      );
  }
  if (
    documents.canonical.kind !== "present" ||
    documents.modules.kind !== "present"
  )
    return findings;
  // Without company.gen3.json, which is a finding of its own: the root's
  // other faults show as they will once the file is gone.
  const resolved = resolveOrganizationRootDocuments({
    ...documents,
    legacy: { kind: "missing" },
  });
  for (const issue of resolved.issues) {
    const known = inventoryIssue(issue);
    if (known !== null) findings.push(known);
  }
  let canonical: ReturnType<typeof parseCanonicalOrganization> | null = null;
  try {
    canonical = parseCanonicalOrganization(documents.canonical.value);
  } catch (cause) {
    findings.push(
      error(
        "organization_manifest_invalid",
        manifest,
        `The manifest does not follow lazurio.organization.v1: ${reasonOf(cause)}.`,
      ),
    );
  }
  if (canonical !== null) {
    if (canonical.kind !== "organization")
      findings.push(
        error(
          "organization_kind_template",
          manifest,
          "The root of an Organization needs kind organization. A template is no root and Lazurio never runs it.",
          "/kind",
        ),
      );
    for (const issue of organizationSettings(canonical).issues)
      findings.push(
        error(
          issue.code,
          manifest,
          "The settings section is invalid here, so none of it applies.",
          issue.path,
        ),
      );
    if (!findings.some((finding) => finding.path === inventory))
      findings.push(
        ...slotFindings(canonical, documents.modules.value, residue),
      );
  }
  // Whatever keeps the root from running is an error, also what no finding
  // above names.
  if (
    findings.every((finding) => finding.severity === "warning") &&
    (resolved.state !== "current" ||
      !isExecutableOrganizationState(resolved.state))
  )
    findings.push(
      error(
        "organization_state_not_current",
        manifest,
        `The root resolves ${resolved.state}, not current${resolved.issues.length === 0 ? "" : ` (${resolved.issues.join(", ")})`}.`,
      ),
    );
  return findings;
}

const inventoryIssues: Readonly<Record<string, readonly [string, string?]>> = {
  modules_manifest_schema_unsupported: [
    "The inventory's schema_version or organization_generation is not supported.",
  ],
  modules_manifest_slots_invalid: ["module_slots is no list.", "/module_slots"],
  modules_manifest_company_missing: [
    "company does not name the Organization's slug.",
    "/company",
  ],
  modules_manifest_forge_locator_missing: [
    "github_org does not name the Organization's GitHub login.",
    "/github_org",
  ],
};

/** The resolver's issue about the inventory as a finding: its slot codes
 * hold an index, which is the pointer's here. */
function inventoryIssue(issue: string): RootFinding | null {
  const slot = /^modules_manifest_slot_(\d+)_path_invalid$/.exec(issue);
  if (slot !== null)
    return error(
      "modules_manifest_slot_path_invalid",
      inventory,
      "The slot's path is no repository place of an Organization root.",
      `/module_slots/${slot[1]}/path`,
    );
  const known = Object.hasOwn(inventoryIssues, issue)
    ? inventoryIssues[issue]
    : undefined;
  return known === undefined
    ? null
    : error(issue, inventory, known[0], known[1]);
}

/** What the inventory reader reports: each one leaves a declared repository
 * out of the Organization without a word elsewhere. Then what is unfinished
 * in the slots it takes. */
function slotFindings(
  canonical: unknown,
  modules: unknown,
  residue: readonly RootFinding[],
): RootFinding[] {
  let observed: ReturnType<typeof inspectCanonicalInventory>;
  try {
    observed = inspectCanonicalInventory(canonical, modules);
  } catch (cause) {
    return [
      error(
        "modules_manifest_invalid",
        inventory,
        `The inventory does not fit the Organization manifest: ${reasonOf(cause)}.`,
      ),
    ];
  }
  const gen3Path = (index: number) =>
    residue.some(
      (finding) => finding.pointer === `/module_slots/${index}/path`,
    );
  const left = observed.inventory.issues.flatMap(({ code, indices }) => {
    // The GEN3 path is the finding; that it is no GEN4 path says the same.
    if (
      (code === "guest-path-invalid" || code === "unsupported-path") &&
      indices.every(gen3Path)
    )
      return [];
    const [last] = indices.slice(-1);
    const others = indices.slice(0, -1);
    return [
      error(
        `slot_${code.replaceAll("-", "_")}`,
        inventory,
        `The slot is left out of the Organization: ${code}${others.length === 0 ? "" : ` (with /module_slots/${others.join(", /module_slots/")})`}.`,
        `/module_slots/${last}`,
      ),
    ];
  });
  const reported = new Set(
    observed.inventory.issues.flatMap(({ indices }) => indices),
  );
  return [
    ...left,
    ...unfinishedSlotFindings(
      observed.canonical.teams,
      observed.modules.module_slots,
      reported,
    ),
  ];
}

/** A slot switched on before its repository or Team was filled in
 * (LazurioPlatform#1896). Only warnings: every reader takes such a slot, and
 * `module create` founds a repository into an active slot that has none. */
function unfinishedSlotFindings(
  teams: unknown,
  slots: unknown,
  reported: ReadonlySet<number>,
): RootFinding[] {
  // A manifest without `teams` has the default Team alone (decision 0041).
  const declared = Array.isArray(teams)
    ? teams.map((team) => at(team, "slug"))
    : [defaultTeam];
  return (Array.isArray(slots) ? slots : []).flatMap((slot: unknown, index) => {
    if (reported.has(index)) return [];
    const findings: RootFinding[] = [];
    const status = at(slot, "status");
    // The remote as the content installation reads it.
    const remote =
      at(slot, "git", "url") ?? at(slot, "repo") ?? at(slot, "repository");
    if (
      (status === undefined || status === "active") &&
      (typeof remote !== "string" ||
        githubRemoteCoordinate(remote.trim()) === null)
    )
      findings.push(
        warning(
          "slot_repository_missing",
          inventory,
          "The slot is active but names no GitHub repository. Fill in git.url, or keep status planned_slot until the repository exists.",
          `/module_slots/${index}`,
        ),
      );
    const named = at(slot, "teams");
    if (Array.isArray(named))
      named.forEach((team: unknown, place) => {
        if (!declared.includes(team))
          findings.push(
            warning(
              "slot_team_unknown",
              inventory,
              `The Organization manifest declares no Team ${JSON.stringify(team)}. Use a slug from its teams, or declare the Team there.`,
              `/module_slots/${index}/teams/${place}`,
            ),
          );
      });
    return findings;
  });
}

/** OR-02 against the repository GitHub Actions runs in, letter case ignored;
 * nothing outside Actions. */
function repositoryFindings(
  documents: Documents,
  env: Readonly<Record<string, string | undefined>>,
): RootFinding[] {
  if (env.GITHUB_ACTIONS !== "true" || documents.canonical.kind !== "present")
    return [];
  const live = env.GITHUB_REPOSITORY ?? "";
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(live))
    return [
      error(
        "github_repository_invalid",
        ".",
        "GITHUB_REPOSITORY does not name the repository as <owner>/<repository>, so its identity cannot be checked.",
      ),
    ];
  const document = documents.canonical.value;
  const same = (left: unknown, right: string | undefined) =>
    typeof left === "string" && left.toLowerCase() === right?.toLowerCase();
  if (
    !same(
      at(document, "organization", "forge_binding", "locator"),
      live.split("/")[0],
    )
  )
    return [
      error(
        "github_owner_mismatch",
        manifest,
        `The manifest names another Organization than the owner of ${live}.`,
        "/organization/forge_binding/locator",
      ),
    ];
  return same(at(document, "root_repository", "locator"), live)
    ? []
    : [
        error(
          "github_repository_mismatch",
          manifest,
          `The manifest names another root repository than ${live}.`,
          "/root_repository/locator",
        ),
      ];
}

/** The last two names of a repository locator, in any form a slot spells one. */
const repositoryName = /([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

/** What is left of GEN3, by field and never by prose. A slot's remote is an
 * Organization's GEN3 root when it is `<owner>/<owner>_GEN3`; any other
 * repository may have that ending in its name. */
function residueFindings(documents: Documents): RootFinding[] {
  const findings: RootFinding[] = [];
  if (documents.legacy.kind !== "missing")
    findings.push(
      error(
        "gen3_projection_file",
        organizationDocumentFiles.legacy,
        "The GEN3 projection does not belong in a GEN4 root; delete the file.",
      ),
    );
  if (documents.canonical.kind === "present") {
    const document = documents.canonical.value;
    if (Object.hasOwn(document, "compatibility"))
      findings.push(
        error(
          "gen3_compatibility",
          manifest,
          "The digest of the GEN3 projection does not belong in a GEN4 root; remove compatibility.",
          "/compatibility",
        ),
      );
    const legacy = at(document, "extensions", "legacy");
    if (isRecord(legacy) && Object.keys(legacy).length > 0)
      findings.push(
        error(
          "gen3_extensions_legacy",
          manifest,
          "Fields kept only for the GEN3 projection do not belong in a GEN4 root; move what still holds and remove extensions.",
          "/extensions/legacy",
        ),
      );
    const root = at(document, "root_repository", "locator");
    if (typeof root === "string" && /_GEN3$/i.test(root))
      findings.push(
        error(
          "gen3_root_repository",
          manifest,
          "The root repository is a GEN3 one.",
          "/root_repository/locator",
        ),
      );
  }
  if (documents.modules.kind !== "present") return findings;
  const modules = documents.modules.value;
  if (modules.organization_generation === "gen3")
    findings.push(
      error(
        "gen3_inventory_generation",
        inventory,
        "Remove organization_generation: it names GEN3.",
        "/organization_generation",
      ),
    );
  if (modules.schema_version === "modules.manifest.v3")
    findings.push(
      error(
        "gen3_inventory_schema",
        inventory,
        "Remove schema_version: modules.manifest.v3 is the GEN3 inventory's.",
        "/schema_version",
      ),
    );
  const slots = Array.isArray(modules.module_slots) ? modules.module_slots : [];
  slots.forEach((slot: unknown, index) => {
    const path = at(slot, "path");
    // The Organization's own `workspace/<name>_GEN3` (and its `/db`) is a
    // repository of that name, not the folder of another Organization.
    if (
      typeof path === "string" &&
      /^workspace\/[^/]+_GEN3\//i.test(path) &&
      (at(slot, "home_organization") !== undefined ||
        classifyRepositorySlotPath(path) === null)
    )
      findings.push(
        error(
          "gen3_slot_path",
          inventory,
          "A shared Module's folder is workspace/<home Organization>_GEN4 in a GEN4 root.",
          `/module_slots/${index}/path`,
        ),
      );
    for (const keys of [
      ["git", "url"],
      ["repo"],
      ["repository"],
      ["repository_db", "url"],
      ["repository_db", "repo"],
    ]) {
      const remote = at(slot, ...keys);
      const named =
        typeof remote === "string" ? repositoryName.exec(remote.trim()) : null;
      if (named?.[2]?.toLowerCase() === `${named?.[1]?.toLowerCase()}_gen3`)
        findings.push(
          error(
            "gen3_slot_repository",
            inventory,
            "The slot's repository is an Organization's GEN3 root.",
            `/module_slots/${index}/${keys.join("/")}`,
          ),
        );
    }
  });
  return findings;
}

/** A guide's bytes, or the finding that it cannot be read. */
async function readGuide(
  directory: string,
  path: string,
  code: string,
): Promise<Buffer | RootFinding> {
  try {
    return await readCheckoutFileBytes(join(directory, path), {
      bytesMax: guideBytesMax,
    });
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT")
      return error(`${code}_missing`, path, "The file is required.");
    return error(
      `${code}_unreadable`,
      path,
      `The file is not a readable regular file of this account${cause instanceof CheckoutRefused ? ` (${cause.reason})` : ""}.`,
    );
  }
}

async function claudeFindings(directory: string): Promise<RootFinding[]> {
  const path = "CLAUDE.md";
  const read = await readGuide(directory, path, "claude_guide");
  if (!Buffer.isBuffer(read)) return [read];
  const text = read.toString("latin1");
  return text === "@AGENTS.md" || text === "@AGENTS.md\n"
    ? []
    : [
        error(
          "claude_guide_content",
          path,
          "The file must hold exactly @AGENTS.md and at most one line feed after it.",
        ),
      ];
}

async function agentsFindings(directory: string): Promise<RootFinding[]> {
  const path = "AGENTS.md";
  const read = await readGuide(directory, path, "agents_guide");
  if (!Buffer.isBuffer(read)) return [read];
  const bytes = read.length;
  if (bytes <= agentsBytesAdvised) return [];
  return [
    bytes > agentsBytesMax
      ? {
          ...error(
            "agents_guide_too_large",
            path,
            `The file has ${bytes} bytes; at most ${agentsBytesMax} are allowed.`,
          ),
          bytes,
        }
      : {
          severity: "warning",
          code: "agents_guide_large",
          path,
          message: `The file has ${bytes} bytes; aim for at most ${agentsBytesAdvised}, as every agent reads it whole.`,
          bytes,
        },
  ];
}

const skillMessages: Readonly<Record<SkillFault["fault"], string>> = {
  "directory-unreadable":
    "The skills could not be listed: every directory on the way must be a real one of this account.",
  "over-limit": `Only the first ${skillsMax} skills are ever read.`,
  "document-missing": "A skill directory holds its SKILL.md.",
  "document-unreadable":
    "The skill is not readable: a real directory with a regular UTF-8 SKILL.md of at most 256 KiB, no symbolic link.",
  "head-invalid":
    "SKILL.md must start with a YAML block between two --- lines.",
  "name-missing": "The YAML block has no name of the skill.",
  "description-missing": "The YAML block has no description of the skill.",
};

async function skillFindings(directory: string): Promise<RootFinding[]> {
  return (await skillFaults(directory)).map(({ path, fault }) =>
    error(`skill_${fault.replaceAll("-", "_")}`, path, skillMessages[fault]),
  );
}
