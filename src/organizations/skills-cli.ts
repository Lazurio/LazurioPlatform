import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { contentLockDirectory } from "../content/host";
import { readSyncRecord, refusedCheckouts } from "../content/sync-record";
import { readSkills, type Skill } from "../folder/read-skills";
import { type CliContext, installBase, operatorFolder } from "../update/cli";
import {
  type Catalog,
  findCatalogOrganization,
  readFolderCatalog,
} from "./catalog";
import { type CatalogCommandOutput, shown } from "./cli";
import { unverifiedPersonalspace } from "./personalspace";

/** `lazurio organization skills`: what an agent reads before it works in an
 * Organization. A chat starts in the Folder's root, from which no harness
 * loads the Organization's skills (Lazurio/LazurioPlatform#867), so here are
 * their names, descriptions and paths in one answer (#1776). Only those of the
 * Organization's root repository. */
export const skillsHelp = `organization skills [<Organization>] [--folder <absolute Folder>] [--json]
  The skills of an Organization's root repository: each one's name, when to
  use it and its file, relative to the Folder. An agent that starts in the
  Folder's root runs it before it works in the Organization, because its
  harness loads none of them from there, and then reads in full every skill
  that fits the task or a part of it. The Organization is named by its slug or
  directory name; without a name it is the only one in the Folder. A skill
  that cannot be read is counted, and a skills directory that cannot be read
  is an error, never an empty list. A checkout GitHub refused at its last read
  lists nothing. Reads only; nothing is written, fetched or started. Same
  Folder as organization list.
Exit status: 0 listed, 2 usage, unknown or unnamed Organization or no Folder
known, 1 the Folder, the Organization or its skills could not be read here.`;

export class SkillsUsageError extends Error {}

const usage =
  "Usage: organization skills [<Organization>] [--folder <Folder>] [--json]";

const advice =
  "Read in full every skill that fits the task or a part of it, also one that seems to belong to another field, and follow it.";

const oneLine = (text: string) => shown(text.replace(/\s+/gu, " ").trim());

function skillLines(
  organization: string,
  root: string,
  skills: readonly Skill[],
  unread: number,
): string {
  const left =
    unread === 0
      ? []
      : [
          `${unread}${skills.length === 0 ? "" : " more"} ${unread === 1 ? "skill" : "skills"} in ${shown(root)}/.agents/skills could not be read, so this list is incomplete. Look through that directory yourself.`,
        ];
  if (skills.length === 0)
    return left.length === 0
      ? `${shown(organization)} has no skills to read.`
      : [`No skill of ${shown(organization)} could be read.`, ...left].join(
          "\n",
        );
  return [
    `Skills of ${shown(organization)}. ${advice}`,
    ...skills.map(
      ({ name, description, path }) =>
        `\n${oneLine(name)}: ${oneLine(description)}\n  ${shown(`${root}/${path}`)}`,
    ),
    ...(left.length === 0 ? [] : ["", ...left]),
  ].join("\n");
}

export async function runOrganizationSkillsCommand(
  args: string[],
  context: CliContext,
  // Test seam: the checkouts GitHub refused at the last synchronization,
  // relative to the Folder; none when the record cannot be read.
  refused: (folder: string) => Promise<ReadonlySet<string>> = async (
    folder,
  ) => {
    try {
      return refusedCheckouts(
        await readSyncRecord(
          contentLockDirectory(installBase(context, undefined)),
          folder,
        ),
      );
    } catch {
      return new Set();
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
    const options = parsed.tokens.filter(({ kind }) => kind === "option");
    if (options.length !== Object.keys(values).length)
      throw new Error("Duplicate command option");
  } catch (error) {
    throw new SkillsUsageError(
      `${error instanceof Error ? error.message : String(error)}\n${usage}`,
    );
  }
  const [noun, verb, name, ...rest] = positionals;
  if (
    noun !== "organization" ||
    verb !== "skills" ||
    rest.length !== 0 ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    throw new SkillsUsageError(usage);
  const done = (
    code: number,
    result: Record<string, unknown>,
    text: string,
  ): CatalogCommandOutput => ({
    code,
    result,
    text: values.json === true ? JSON.stringify(result) : text,
  });
  const blocked = (
    code: number,
    reason: string,
    text: string,
    more: Record<string, unknown> = {},
  ) => done(code, { kind: "blocked", reason, ...more }, text);

  const folder = values.folder ?? (await operatorFolder(context));
  if (folder === undefined)
    return blocked(
      2,
      "folder-unknown",
      "No Folder known: name it with --folder <absolute Folder>.",
    );
  let catalog: Catalog;
  try {
    catalog = await readFolderCatalog(folder, unverifiedPersonalspace);
  } catch {
    // No raw filesystem error: it could quote a private path.
    return blocked(
      1,
      "folder-unreadable",
      "The Folder could not be read: it must be an absolute, caller-owned, non-shared directory.",
    );
  }
  const all = catalog.organizations;
  const found =
    name === undefined
      ? all.length === 1
        ? all[0]
        : undefined
      : findCatalogOrganization(catalog, name);
  if (found === undefined) {
    if (name !== undefined)
      return blocked(
        2,
        "organization-unknown",
        `No Organization ${shown(name)} in this Folder (or its slug is ambiguous); see lazurio organization list.`,
        { organization: name },
      );
    const names = all.map((each) => each.organization ?? each.directory);
    return names.length === 0
      ? blocked(
          2,
          "organization-absent",
          "No Organizations in this Folder's organizations/.",
        )
      : blocked(
          2,
          "organization-unnamed",
          `Name the Organization you work in: ${names.map(shown).join(", ")}.`,
          { organizations: names },
        );
  }
  const root = `organizations/${found.directory}`;
  const organization = found.organization ?? found.directory;
  // A copy left here after its access ended says nothing.
  if ((await refused(folder)).has(root))
    return blocked(
      1,
      "organization-refused",
      `GitHub refused ${shown(organization)} at its last read, so its copy here is not used.`,
      { organization },
    );
  const { skills, unread, listed } = await readSkills(join(folder, root));
  if (!listed)
    return blocked(
      1,
      "skills-unreadable",
      `The skills of ${shown(organization)} could not be listed: ${shown(root)}/.agents/skills could not be read. Look through that directory yourself.`,
      { organization },
    );
  return done(
    0,
    {
      kind: "organization-skills",
      organization,
      skills: skills.map(({ name, description, path }) => ({
        name,
        description,
        path: `${root}/${path}`,
      })),
      unread,
    },
    skillLines(organization, root, skills, unread),
  );
}
