import { array, object, text } from "../modules/manifest";
import { snapshotOrganizationDocument } from "./document-hash";
import { rootGeneration } from "./root-generation";

const positiveId = /^[1-9][0-9]{0,19}$/;
const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const companyReserved = [
  "slug",
  "display_name",
  "github_org",
  "repository",
  "git_url",
  "root_repository",
  "default_branch",
];
const legacyReserved = [
  "organization_generation",
  "organization_kind",
  "company",
  "forge_binding",
  "governance",
  "teams",
  "layers",
  "task_sources",
  "doctor",
  "module_port_pool",
  "modules",
  "default_branch",
];

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Organization object required");
  return value as Record<string, unknown>;
}
function exactText(value: unknown) {
  const result = text(value, /\S/);
  if (result.trim() !== result)
    throw new Error("Exact Organization text required");
  return result;
}
function binding(input: unknown, repository: boolean) {
  const place = repository ? "root_repository" : "organization.forge_binding";
  const id = repository ? "repository_id" : "organization_id";
  const value = object(
    input,
    [
      "forge",
      "locator",
      "binding_state",
      ...(repository ? ["default_branch"] : []),
    ],
    [id],
  );
  if (
    value.forge !== "github" ||
    (repository && value.default_branch !== "main")
  )
    throw new Error("Unsupported Organization binding");
  text(
    value.locator,
    repository ? /^(?!.*\.git$)[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/ : login,
  );
  if (value.binding_state === "verified") {
    if (!Object.hasOwn(value, id))
      throw new Error(
        `${place}.binding_state is "verified" but ${place}.${id} is missing`,
      );
    if (typeof value[id] !== "string" || !positiveId.test(value[id]))
      throw new Error(
        `${place}.binding_state is "verified" but ${place}.${id} is not GitHub's numeric ID written as a string`,
      );
  } else if (value.binding_state !== "unverified" || Object.hasOwn(value, id))
    throw new Error("Invalid Organization binding state");
  return value;
}

// The canonical wire contract, as ./lazurio.organization.v1.schema.json states
// it, plus what a schema cannot state: the root's owner is the Organization's
// login and the port pool is in order (tests/organization-schema.test.ts).
// This does not resolve legacy documents, validate the projection hash or grant access.
// The optional `settings` section is kept as authored; read it only through
// `organizationSettings` (./organization-settings), never directly.
export function parseCanonicalOrganization(input: unknown) {
  // Reject executable/lossy values before cloning Organization-owned extension data.
  const snapshot = snapshotOrganizationDocument(input);
  // `extensions` holds only what the GEN3 projection has no other place for,
  // so a GEN4 root leaves it out (LZD-0101); a GEN3 root still declares it.
  const gen3 = rootGeneration(snapshot) === "gen3";
  const value = object(
    snapshot,
    [
      "schema_version",
      "kind",
      "organization",
      "manifests",
      ...(gen3 ? ["extensions"] : []),
    ],
    [
      ...(gen3 ? [] : ["extensions"]),
      // The compatibility projection's contract (company.gen3.json and its
      // digest) is optional since LZD-0041 phase A: older readers (Core, a
      // Platform up to 0.1.23) still need it, so `module create` keeps
      // writing it, but it never decides whether a root runs.
      "compatibility",
      "root_repository",
      "module_port_pool",
      "governance",
      "teams",
      "layers",
      "task_sources",
      "doctor",
      // Organization settings (upstream decision 0194) are judged only by
      // `organizationSettings` in ./organization-settings: a malformed optional
      // section is reported there and never makes the whole manifest unusable.
      "settings",
    ],
  );
  if (
    value.schema_version !== "lazurio.organization.v1" ||
    !["organization", "template"].includes(value.kind as string)
  )
    throw new Error("Unsupported Organization manifest");
  const organization = object(value.organization, [
    "slug",
    "display_name",
    "forge_binding",
    "metadata",
  ]);
  exactText(organization.slug);
  exactText(organization.display_name);
  const metadata = record(organization.metadata);
  if (companyReserved.some((key) => Object.hasOwn(metadata, key)))
    throw new Error("Organization metadata collision");
  const owner = binding(organization.forge_binding, false);
  const root =
    value.root_repository === undefined || value.root_repository === null
      ? null
      : binding(value.root_repository, true);
  if (root === null) {
    if (owner.binding_state === "verified")
      throw new Error("Verified Organization requires root binding");
  } else {
    const ownerName = owner.locator as string;
    const rootName = root.locator as string;
    if (
      owner.binding_state !== root.binding_state ||
      rootName.split("/")[0]?.toLowerCase() !== ownerName.toLowerCase()
    )
      throw new Error("Organization root binding mismatch");
    // The declared root locator is explicit, never derived from the owner's name.
    // IDs and matching owner remain required; parsing does not verify GitHub rights.
  }
  if (object(value.manifests, ["modules"]).modules !== "modules.manifest.json")
    throw new Error("Unsupported modules pointer");
  if (Object.hasOwn(value, "extensions")) {
    const extensions = gen3
      ? object(value.extensions, ["legacy"])
      : object(value.extensions, [], ["legacy"]);
    if (Object.hasOwn(extensions, "legacy")) {
      const legacy = record(extensions.legacy);
      if (legacyReserved.some((key) => Object.hasOwn(legacy, key)))
        throw new Error("Organization extension collision");
    }
  }
  if (value.compatibility !== undefined) {
    const projection = object(
      object(value.compatibility, ["legacy_projection"]).legacy_projection,
      ["path", "algorithm", "sha256"],
    );
    if (
      projection.path !== "company.gen3.json" ||
      projection.algorithm !== "sha256-canonical-json-v1"
    )
      throw new Error("Unsupported projection contract");
    text(projection.sha256, /^sha256:[0-9a-f]{64}$/);
  }
  if (value.module_port_pool !== undefined) {
    const pool = object(value.module_port_pool, ["start", "end"]);
    for (const port of [pool.start, pool.end])
      if (
        typeof port !== "number" ||
        !Number.isInteger(port) ||
        port < 1024 ||
        port > 65535
      )
        throw new Error("Invalid Organization port pool");
    if ((pool.start as number) > (pool.end as number))
      throw new Error("Inverted Organization port pool");
  }
  if (value.governance !== undefined) {
    const governance = record(value.governance);
    if (
      (Object.hasOwn(governance, "default_branch") &&
        governance.default_branch !== "main") ||
      (Object.hasOwn(governance, "access_authority") &&
        governance.access_authority !== "github")
    )
      throw new Error("Unsupported Organization governance");
  }
  if (value.doctor !== undefined) record(value.doctor);
  for (const field of ["layers", "task_sources"])
    if (value[field] !== undefined) array(value[field]);
  if (value.teams !== undefined)
    for (const inputTeam of array(value.teams)) {
      const team = record(inputTeam);
      // Team entries allow Organization-owned extension fields under the existing schema.
      if (
        typeof team.slug !== "string" ||
        !team.slug.length ||
        typeof team.display_name !== "string" ||
        !team.display_name.length
      )
        throw new Error("Invalid Organization team");
      if (Object.hasOwn(team, "default") && typeof team.default !== "boolean")
        throw new Error("Invalid team default");
      if (
        Object.hasOwn(team, "description") &&
        typeof team.description !== "string"
      )
        throw new Error("Invalid team description");
      if (Object.hasOwn(team, "forge_binding")) {
        const teamBinding = object(team.forge_binding, [
          "schema_version",
          "provider",
          "team",
        ]);
        if (
          teamBinding.schema_version !==
            "lazurio.team-forge-binding.github.v0" ||
          teamBinding.provider !== "github"
        )
          throw new Error("Unsupported team binding");
        const identity = object(teamBinding.team, ["id", "asserted_slug"]);
        text(identity.id, positiveId);
        text(identity.asserted_slug, /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/);
      }
    }
  return Object.freeze(value);
}
