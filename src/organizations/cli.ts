import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { processPersonalspaceHolder } from "../content/holder";
import { contentLockDirectory } from "../content/host";
import { readSyncRecord } from "../content/sync-record";
import { appBaseTitle } from "../shell/stones";
import { type CliContext, installBase, operatorFolder } from "../update/cli";
import {
  type Catalog,
  type CatalogGuestModule,
  type CatalogModule,
  type CatalogOrganization,
  catalogGuests,
  catalogModules,
  findCatalogOrganization,
  handoverServerServices,
  readFolderCatalog,
} from "./catalog";
import { type GuestAccessRecord, withGuestAccess } from "./guest-access";
import { personalspaceName, unverifiedPersonalspace } from "./personalspace";

/** `lazurio organization list` and `lazurio module list`: the terminal surface
 * of the Folder catalog (launchpad-parity B1). The Launchpad's
 * `POST /api/catalog` answers with the same catalog from the same core. */
export const catalogHelp = `organization list [--folder <absolute Folder>] [--json]
  Every directory in <Folder>/organizations/ as one Organization: its slug,
  resolution state (transition, current, projection_drift, conflict, legacy,
  missing), how many modules it declares, and whether its modules may run or
  the typed reason why not. An Organization that cannot be read is listed with
  its reason and never hides the others; template Organizations are listed
  and never run. Reads only; nothing is written, fetched or started. The
  Folder is --folder, otherwise the supervised unit's, or in a Remote
  Environment the declared operator's (as for lazurio update). --json prints the whole
  catalog: modules, the read-only productionspace/* repositories with
  whether each is checked out (in Server services also the repositories of
  the services of this Environment, each with its services and the page a
  service opens on this Environment's loopback; where the Folder holds no
  Organization that owns this Machine, in serverServices, named as the
  Machine handover names its owner, with no directory and no modules, which
  is not an installed Organization and is not in the table), its shared
  Modules (guests: Modules of another Organization, its home Organization,
  mounted at workspace/<Home>_GEN3/<module>, in a GEN4 root at
  workspace/<Home>_GEN4/<module>, each with homeOrganization,
  guest true and whether it is checked out; read-only, never run here), and
  on a Folder with a Personalspace its group (personalspace), which is not
  an Organization and is not in the table.
module list [<Organization>] [--folder <absolute Folder>] [--json]
  The modules of every Organization, or of the one named by its slug or
  directory name: its workspace modules and, when declared with a
  lazurio.module.json, its root-level applications mission-control and
  design-system (infra and mission-control/db are repositories, not
  modules); <Organization>/<module>, its Teams, its default app and whether
  it may run or the typed reason why not. Teams come from
  module_slots[].teams; an older manifest's legacy alias (workspaces, then
  workspace) is read for compatibility and named once per Organization; a
  module that declares none is in the default Team workspace, unless its slot
  says default_team: false, which means no Team. Shared Modules
  of another Organization (workspace/<Home>_GEN3/<module>, in a GEN4 root
  workspace/<Home>_GEN4/<module>) follow, listed
  read-only under their home Organization (guests in --json, with
  homeOrganization and guest true): they are kept up to date here and never
  run, and a change to one goes as a pull request to its home repository
  under its home Organization's rules. On a Folder
  with a Personalspace (the local and hosted-personal presets) the modules in
  personalspace/<owner>/workspace/ follow as personalspace/<module>, with no
  Teams; name the group personalspace to list only them. Naming one group
  adds, in --json, its workspaceTabs where it declares them: an
  Organization's settings.workspace.tabs, the Personalspace's the same
  section of lazurio.personalspace.json in its root; each tab a name and
  module ids, a module in no tab belongs to the first, a tab grants no
  access, and an invalid declaration gives none. More than one
  directory in personalspace/ is refused (personalspace-ambiguous) and none
  of them is read. Only the Personalspace of the GitHub account gh is signed
  in with here (on a personal Remote Environment, its Owner's) is read: its
  own private <login>/<login>_GEN3 in personalspace/<login>_GEN3, as GitHub
  confirms. Another is listed with its reason and no modules
  (personalspace-foreign, personalspace-not-owned, personalspace-public,
  github-signed-out, github-unavailable, github-identity-mismatch). Same
  Folder and rules as organization list.
Exit status: 0 listed, 2 usage, unknown Organization or no Folder known,
1 the Folder could not be read.`;

export class CatalogUsageError extends Error {}

export type CatalogCommandOutput = Readonly<{
  code: number;
  result: Record<string, unknown>;
  text: string;
}>;

const usage =
  "Usage: organization list [--folder <Folder>] [--json] | module list [<Organization>] [--folder <Folder>] [--json]";

/** A name as the terminal shows it. A slug is written by an Organization
 * repository's members and a directory name by anyone who can create one;
 * control, line and bidirectional formatting characters are printed as a
 * visible `\u{…}` escape (and a backslash doubled), so no name can move the
 * cursor, hide a column or forge a row. JSON output escapes by itself. */
export const shown = (text: string) =>
  text.replace(
    /[\\\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/gu,
    (character) =>
      character === "\\"
        ? "\\\\"
        : `\\u{${character.codePointAt(0)?.toString(16)}}`,
  );

/** Columns aligned to the widest cell, like `lazurio tools list`. */
export function columns(input: readonly (readonly string[])[]): string[] {
  const rows = input.map((row) => row.map(shown));
  const widths = rows.reduce<number[]>(
    (width, row) =>
      row.map((cell, index) => Math.max(width[index] ?? 0, cell.length)),
    [],
  );
  return rows.map((row) =>
    row
      .map((cell, index) =>
        index === row.length - 1 ? cell : cell.padEnd(widths[index] ?? 0),
      )
      .join("  "),
  );
}

// Not executable: the reason, and the refused file when there is one
// (decision F23).
const status = (entry: {
  executable: boolean;
  reason?: string;
  file?: string;
}) =>
  entry.executable
    ? "executable"
    : `${entry.reason ?? "not-executable"}${entry.file === undefined ? "" : ` (${entry.file})`}`;

// Whether any module of the Organization takes its Teams from the legacy
// alias (`workspaces` or `workspace`). The CLI says it once per Organization,
// never per module, to help migrate its manifest to the canonical
// `module_slots[].teams`; the Launchpad shows no Teams (decision F32).
const usesLegacyTeamAlias = (organization: CatalogOrganization) =>
  organization.modules.some((module) => module.teamsSource === "legacy-alias");

// One line per Organization whose manifest still uses the legacy Team alias,
// under the table: said once, never per module.
function legacyAliasNotes(
  organizations: readonly CatalogOrganization[],
): string[] {
  return organizations
    .filter(usesLegacyTeamAlias)
    .map(
      (entry) =>
        `${shown(entry.organization ?? entry.directory)}: Teams read from the legacy alias workspaces/workspace; the canonical form is module_slots[].teams.`,
    );
}

// The modules an Organization declares, and its guest Modules when it has
// any.
const declared = (entry: CatalogOrganization) => {
  const guests = entry.guests?.length ?? 0;
  return `${entry.modules.length} ${entry.modules.length === 1 ? "module" : "modules"}${guests === 0 ? "" : `, ${guests} shared ${guests === 1 ? "module" : "modules"}`}`;
};

// A guest Module's row: under its home Organization, never runnable here.
// Its address stays `<home>/<slot id>`; where its declaration was read, its
// name leads the description (decision F67, addendum of 2026-11-22).
const guestRow = (entry: CatalogGuestModule) => [
  `${entry.homeOrganization}/${entry.module}`,
  "-",
  "-",
  `${entry.display === undefined ? "" : `${appBaseTitle(entry.display.title)}, `}shared with ${entry.organization} at ${entry.path}, read-only${entry.checkedOut ? "" : ", not checked out"}`,
];

function organizationLines(catalog: Catalog): string {
  if (catalog.organizations.length === 0)
    return "No Organizations in this Folder's organizations/.";
  return [
    ...columns(
      catalog.organizations.map((entry: CatalogOrganization) => [
        entry.organization ?? entry.directory,
        entry.state ?? "-",
        declared(entry),
        status(entry),
      ]),
    ),
    ...legacyAliasNotes(catalog.organizations),
  ].join("\n");
}

function moduleLines(
  modules: readonly CatalogModule[],
  guests: readonly CatalogGuestModule[],
  organizations: readonly CatalogOrganization[],
): string {
  if (modules.length === 0 && guests.length === 0) return "No modules.";
  return [
    ...columns([
      ...modules.map((entry) => [
        `${entry.organization}/${entry.module}`,
        entry.teams.length === 0 ? "-" : entry.teams.join(","),
        entry.defaultApp ?? "-",
        status(entry),
      ]),
      ...guests.map(guestRow),
    ]),
    ...legacyAliasNotes(organizations),
  ].join("\n");
}

export async function runCatalogCommand(
  args: string[],
  context: CliContext,
  // Test seam: the catalog core; the product reads the Folder, and whose
  // Personalspace this is (#186) through this process's gh where the output
  // shows the Personalspace group (`personalspace`), and in Server services
  // the handover's services, as the Launchpad's catalog does (root decision
  // 0209 point 6).
  read: (folder: string, personalspace: boolean) => Promise<Catalog> = (
    folder,
    personalspace,
  ) =>
    readFolderCatalog(
      folder,
      personalspace
        ? processPersonalspaceHolder(context.env, context.platform)
        : unverifiedPersonalspace,
      handoverServerServices,
    ),
  // Test seam: the last synchronization's record, whose refusals mark a
  // guest whose access was lost (`withGuestAccess`, F67's addenda of
  // 2026-11-01 and 2026-11-22); the product reads this install base's. None
  // when it cannot be read: nothing is marked.
  record: (folder: string) => Promise<GuestAccessRecord> = async (folder) => {
    try {
      return await readSyncRecord(
        contentLockDirectory(installBase(context, undefined)),
        folder,
      );
    } catch {
      return null;
    }
  },
): Promise<CatalogCommandOutput> {
  let values: { folder?: string | undefined; json?: boolean | undefined };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args,
      strict: true,
      allowPositionals: true,
      tokens: true,
      options: { folder: { type: "string" }, json: { type: "boolean" } },
    });
    ({ values, positionals } = parsed);
    const supplied = new Set<string>();
    for (const token of parsed.tokens) {
      if (token.kind !== "option") continue;
      if (supplied.has(token.name)) throw new Error("Duplicate command option");
      supplied.add(token.name);
    }
  } catch (error) {
    throw new CatalogUsageError(
      `${error instanceof Error ? error.message : String(error)}\n${usage}`,
    );
  }
  const [noun, verb, ...rest] = positionals;
  if (
    verb !== "list" ||
    (noun === "organization" && rest.length !== 0) ||
    (noun === "module" && rest.length > 1) ||
    (noun !== "organization" && noun !== "module") ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    throw new CatalogUsageError(usage);
  const json = values.json === true;
  const done = (
    code: number,
    result: Record<string, unknown>,
    text: string,
  ): CatalogCommandOutput => ({
    code,
    result,
    text: json ? JSON.stringify(result) : text,
  });
  const folder = values.folder ?? (await operatorFolder(context));
  if (folder === undefined)
    return done(
      2,
      { kind: "blocked", reason: "folder-unknown" },
      "No Folder known: name it with --folder <absolute Folder>.",
    );
  // GitHub is asked whose Personalspace this is only for an output that
  // shows its modules: every module, the group's own, the whole catalog.
  const name = rest[0];
  const personalspace =
    noun === "module"
      ? name === undefined || name.toLowerCase() === personalspaceName
      : json;
  let catalog: Catalog;
  try {
    catalog = withGuestAccess(
      await read(folder, personalspace),
      await record(folder),
    );
  } catch {
    // No raw filesystem error: it could quote a private path.
    return done(
      1,
      { kind: "blocked", reason: "folder-unreadable" },
      "The Folder could not be read: it must be an absolute, caller-owned, non-shared directory.",
    );
  }
  if (noun === "organization")
    return done(0, catalog, organizationLines(catalog));
  const organization =
    name === undefined ? undefined : findCatalogOrganization(catalog, name);
  if (name !== undefined && organization === undefined)
    return done(
      2,
      { kind: "blocked", reason: "organization-unknown", organization: name },
      `No Organization ${shown(name)} in this Folder (or its slug is ambiguous); see lazurio organization list.`,
    );
  const modules = catalogModules(catalog, organization);
  const guests = catalogGuests(catalog, organization);
  return done(
    0,
    {
      kind: "module-list",
      ...(organization === undefined
        ? {}
        : {
            organization: organization.organization ?? organization.directory,
            ...(organization.reason === undefined
              ? {}
              : { reason: organization.reason }),
          }),
      modules,
      ...(guests.length === 0 ? {} : { guests }),
      // The named group's tabs (`workspaceTabs`), an Organization's or the
      // Personalspace's: navigation and context, never access.
      ...(organization?.workspaceTabs === undefined
        ? {}
        : { workspaceTabs: organization.workspaceTabs }),
    },
    organization?.reason !== undefined &&
      organization.modules.length === 0 &&
      guests.length === 0
      ? `${shown(organization.organization ?? organization.directory)}: ${status(organization)}`
      : moduleLines(
          modules,
          guests,
          organization === undefined ? catalog.organizations : [organization],
        ),
  );
}
