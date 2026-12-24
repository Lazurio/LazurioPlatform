import {
  canonicalSettings,
  organizationGoverns,
} from "../organization-settings/governance";
import {
  type OrganizationSettingsValues,
  organizationSettings,
} from "../organizations/organization-settings";
import {
  parseEnabledTools,
  parseToolNotes,
  type ToolNotes,
} from "../tools/catalog";
import { type MachineBinding, parseMachineBinding } from "./machine-binding";
import {
  manifestOutputPaths,
  type OutputPath,
  organizationSkillPath,
  type RequiredOutputPath,
} from "./outputs";
import {
  ownInstructionsProblem,
  parseRoleInstructions,
  parseUndoneOwnInstructionLines,
  type RoleInstructions,
} from "./own-instructions";
import {
  type PresetReference,
  parsePresetReference,
  validatePresetComposition,
} from "./presets";
import { type FolderProfile, parseFolderProfile } from "./profile";
import {
  FolderStateUnreadable,
  folderOutputArea,
  ownDataValue,
  stateFields,
} from "./state-fields";
import { type AgentVoice, parseAgentVoice } from "./voice";

export { stateFields } from "./state-fields";

// Schema versions this product can read; a release declares them in its
// artifact identity so staging can check backward read compatibility.
export const folderStateSchemas = Object.freeze({
  preferences: Object.freeze([2, 3]),
  manifest: Object.freeze([2, 3, 4, 5, 6, 7, 8, 9]),
});

// The manifest schema this product writes: every output it renders (decision
// F14, addenda of 2026-10-14, 2026-10-21, 2026-11-01 and the proposed ones of
// 2026-11-05 and 2026-11-29). Schemas 2 (the Folder before its skills), 3
// (`new-module` only), 4 (without `ui-craft`), 5 (without `mechanisms.md`,
// `admin.md` and `admin-request`), 6 (without `oponentura`) and 7 (the last
// schema with `oponentura`) stay readable and are upgraded by the next change.
export const instructionManifestSchema = 9;

// Development schema for the generated-output transaction. Parsing is not proof
// of custody: a filesystem adapter must establish the state owner's trusted
// boundary. Schema 2 adds the workspace preset reference and the immutable
// Machine binding recorded from the handover (null on a workstation). The whole
// composition is validated: an unknown preset, version or disallowed
// combination never parses.
// `tools` (decision F18) is the optional list of enabled catalog tools: sorted,
// unique, `recommended` or `optional` tier only. The key is absent when nothing
// is enabled, so a Folder that enables nothing keeps the bytes it always had;
// an empty list is refused, because one selection has one representation.
// `toolNotes` (decision F18, addendum 2026-09-27) is the optional object of the
// operator's notes for agents, keyed by a required or enabled tool, keys
// sorted; absent when there is no note, and an empty object is refused.
// `organizationSettings` (root decision 0194, decision F45) is the optional
// section of the Organization's settings this Folder applies, recorded from
// the Organization like the binding from the handover, because the generated
// Folder renders what they allow: exactly the governed keys of the closed
// section, in one representation (keys sorted, nothing empty), only on an
// Environment an Organization governs; absent when it governs nothing here.
// `chatgptAppsAllowed` (decision F42's addendum of 2026-10-27) is the
// person's own choice to let agents use the apps of their ChatGPT account,
// only where no Organization governs (a personal Environment, the person's
// own computer): `true`, or absent for off, the default.
// `customInstructions` (root decision 0233, decision F14's addendum of
// 2026-11-06) is the person's own instructions for agents: plain text within
// `maxOwnInstructionsBytes`, `""` when there are none. The text is kept
// verbatim on every preset; whether it renders is the composition's
// (`ownInstructionsAllowed`), so a Folder that holds a text where none is
// allowed still reads. `undoneOwnInstructions` (Lazurio/LazurioPlatform#1477)
// are the lines that left that text, which an agent does not save again on
// its own; absent when there are none. `roleInstructions`
// (Lazurio/LazurioPlatform#1710) holds the texts for one role only, Lazurio
// Chat's threads or Buddy, each with its own undone lines; absent until the
// person saves one, so a Folder without them keeps the bytes it always had.
// `messagesWithoutApproval` (root decision 0233's addendum of 2026-12-24) is
// the person's standing consent that agents send messages to people without
// asking: `true`, or absent for approval, the default. Kept on every preset;
// it renders only where a person has own instructions.
export type FolderPreferences = Readonly<{
  schemaVersion: 2 | 3;
  agentVoice?: AgentVoice;
  revision: number;
  preset: PresetReference;
  machine: MachineBinding | null;
  profile: FolderProfile;
  customInstructions: string;
  undoneOwnInstructions?: readonly string[];
  roleInstructions?: RoleInstructions;
  tools?: readonly string[];
  toolNotes?: ToolNotes;
  organizationSettings?: OrganizationSettingsValues;
  chatgptAppsAllowed?: true;
  messagesWithoutApproval?: true;
}>;

/** Whether the person allowed the apps of their ChatGPT account here
 * (decision F42's addendum of 2026-10-27); false when they did not. */
export function personalChatgptApps(
  preferences: Pick<FolderPreferences, "chatgptAppsAllowed">,
): boolean {
  return preferences.chatgptAppsAllowed === true;
}

// The preference fields with the person's choice of ChatGPT's apps: the key
// present only when they allowed them.
export function withChatgptApps<
  T extends Readonly<{ chatgptAppsAllowed?: unknown }>,
>(
  fields: T,
  allowed: boolean,
): Omit<T, "chatgptAppsAllowed"> & { chatgptAppsAllowed?: true } {
  const { chatgptAppsAllowed: _, ...rest } = fields;
  return allowed ? { ...rest, chatgptAppsAllowed: true } : rest;
}

/** The Organization settings a Folder applies; `{}` when none. */
export function folderOrganizationSettings(
  preferences: Pick<FolderPreferences, "organizationSettings">,
): OrganizationSettingsValues {
  return preferences.organizationSettings ?? Object.freeze({});
}

/** A settings section as the Organization's contract reads it (a closed
 * section, every governed key valid), in its one representation. Throws on
 * anything else. */
export function parseOrganizationSettingsValues(
  input: unknown,
): OrganizationSettingsValues {
  const verdict = organizationSettings({ settings: input });
  if (verdict.status !== "valid")
    throw new Error("Invalid Organization settings");
  return canonicalSettings(verdict.values);
}

// The preference fields with the given Organization settings: the key present
// only when they govern something.
export function withOrganizationSettings<
  T extends Readonly<{ organizationSettings?: unknown }>,
>(
  fields: T,
  settings: OrganizationSettingsValues,
): Omit<T, "organizationSettings"> & {
  organizationSettings?: OrganizationSettingsValues;
} {
  const { organizationSettings: _, ...rest } = fields;
  return Object.keys(settings).length === 0
    ? rest
    : { ...rest, organizationSettings: settings };
}

export function enabledTools(
  preferences: Pick<FolderPreferences, "tools">,
): readonly string[] {
  return preferences.tools ?? [];
}

export function toolNotes(
  preferences: Pick<FolderPreferences, "toolNotes">,
): ToolNotes {
  return preferences.toolNotes ?? Object.freeze({});
}

// Preference fields with the given selection and notes: each key present only
// when it holds something.
export function withToolSelection<
  T extends Readonly<{ tools?: unknown; toolNotes?: unknown }>,
>(
  fields: T,
  tools: readonly string[],
  notes: ToolNotes,
): Omit<T, "tools" | "toolNotes"> & {
  tools?: readonly string[];
  toolNotes?: ToolNotes;
} {
  const { tools: _, toolNotes: __, ...rest } = fields;
  return {
    ...rest,
    ...(tools.length === 0 ? {} : { tools }),
    ...(Object.keys(notes).length === 0 ? {} : { toolNotes: notes }),
  };
}

// The manifest records one digest per generated output it owns, AGENTS.md, the
// manual files and the skill files (decision F14), in the fixed output order.
// A digest is the proof of ownership for a file: bytes that differ from it are
// never replaced. A manifest records only the outputs that release generated
// for the Folder. A missing digest gives the next refresh no prior ownership
// of the path (decision F14, addendum of 2026-10-14).
export type OutputDigests = Readonly<
  Record<RequiredOutputPath, string> & Partial<Record<OutputPath, string>>
>;
export type RecordedDigests = Readonly<Partial<Record<OutputPath, string>>>;
export type InstructionManifest = Readonly<{
  schemaVersion: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  preferenceRevision: number;
  templateRevision: string;
  outputs: RecordedDigests;
}>;

function revision(input: unknown): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 1)
    throw new Error("Invalid Folder revision");
  return input;
}

export function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

// Schema 8 omitted both Organization skills in Personal Folders.
// Schema 9 retains only admin-request as an optional pair.
function presetManifestPaths(
  input: unknown,
  schema: 8 | 9 = instructionManifestSchema,
): readonly OutputPath[] {
  const paths = manifestOutputPaths[schema];
  const optional = (path: OutputPath) =>
    organizationSkillPath(path) ||
    (schema === 8 && path.endsWith("/henry-review/SKILL.md"));
  return paths.some(
    (path) => optional(path) && ownDataValue(input, path) !== undefined,
  )
    ? paths
    : paths.filter((path) => !optional(path));
}

// Exactly the outputs of the manifest's schema, each with a digest.
export function parseOutputDigests(
  input: unknown,
  paths: readonly OutputPath[] = presetManifestPaths(input),
): RecordedDigests {
  let value: Record<string, unknown>;
  try {
    value = stateFields(input, paths);
  } catch (error) {
    // An output this version does not render, or one it renders that is not
    // recorded: the usual sign of a Folder written by another version.
    if (
      error instanceof FolderStateUnreadable &&
      (error.condition === "unknown-field" ||
        error.condition === "missing-field")
    )
      throw error.condition === "unknown-field"
        ? error.with({
            condition: "unknown-output",
            area: folderOutputArea(
              Reflect.ownKeys(input as object).find(
                (key) => !(paths as readonly unknown[]).includes(key),
              ),
            ),
          })
        : error.with({ condition: "missing-output" });
    throw error;
  }
  const digests: Partial<Record<OutputPath, string>> = {};
  for (const path of paths) {
    const digest = value[path];
    if (!isDigest(digest))
      throw new FolderStateUnreadable("invalid", { field: path });
    digests[path] = digest;
  }
  return Object.freeze(digests);
}

export function parseFolderPreferences(input: unknown): FolderPreferences {
  const withVoice = ownDataValue(input, "agentVoice") !== undefined;
  const withTools = ownDataValue(input, "tools") !== undefined;
  const withNotes = ownDataValue(input, "toolNotes") !== undefined;
  const withSettings =
    ownDataValue(input, "organizationSettings") !== undefined;
  const withChatgpt = ownDataValue(input, "chatgptAppsAllowed") !== undefined;
  const withUndone = ownDataValue(input, "undoneOwnInstructions") !== undefined;
  const withRoles = ownDataValue(input, "roleInstructions") !== undefined;
  const withConsent =
    ownDataValue(input, "messagesWithoutApproval") !== undefined;
  const value = stateFields(input, [
    "schemaVersion",
    "revision",
    "preset",
    "machine",
    "profile",
    "customInstructions",
    ...(withVoice ? ["agentVoice"] : []),
    ...(withTools ? ["tools"] : []),
    ...(withNotes ? ["toolNotes"] : []),
    ...(withSettings ? ["organizationSettings"] : []),
    ...(withChatgpt ? ["chatgptAppsAllowed"] : []),
    ...(withUndone ? ["undoneOwnInstructions"] : []),
    ...(withRoles ? ["roleInstructions"] : []),
    ...(withConsent ? ["messagesWithoutApproval"] : []),
  ]);
  if (
    (value.schemaVersion !== 2 && value.schemaVersion !== 3) ||
    (withVoice && value.schemaVersion !== 3)
  )
    throw new Error("Unsupported Folder preferences");
  // Text that is not plain or is over the bound was not written by this
  // product: the refusal names the field, never its content.
  const customInstructions = value.customInstructions;
  if (
    typeof customInstructions !== "string" ||
    ownInstructionsProblem(customInstructions) !== null
  )
    throw new FolderStateUnreadable("invalid", { field: "customInstructions" });
  let roles: RoleInstructions | undefined;
  try {
    if (withRoles)
      roles = parseRoleInstructions(value.roleInstructions, customInstructions);
  } catch {
    throw new FolderStateUnreadable("invalid", { field: "roleInstructions" });
  }
  const tools = withTools ? parseEnabledTools(value.tools) : undefined;
  if (tools?.length === 0)
    throw new Error("Empty enabled tools must be absent");
  const notes = withNotes
    ? parseToolNotes(value.toolNotes, tools ?? [])
    : undefined;
  if (notes !== undefined && Object.keys(notes).length === 0)
    throw new Error("Empty tool notes must be absent");
  const preset = parsePresetReference(value.preset);
  const machine = parseMachineBinding(value.machine);
  const profile = parseFolderProfile(value.profile);
  validatePresetComposition(preset.name, machine, profile);
  const settings = withSettings
    ? parseOrganizationSettingsValues(value.organizationSettings)
    : undefined;
  if (settings !== undefined) {
    if (Object.keys(settings).length === 0)
      throw new Error("Empty Organization settings must be absent");
    if (JSON.stringify(settings) !== JSON.stringify(value.organizationSettings))
      throw new Error("Organization settings not in their one representation");
    if (!organizationGoverns(preset.name))
      throw new Error("No Organization governs this Environment");
  }
  // One representation (`true` or absent), and only where the person
  // decides: an Organization decides on its Environments.
  if (
    withChatgpt &&
    (value.chatgptAppsAllowed !== true || organizationGoverns(preset.name))
  )
    throw new Error("Invalid ChatGPT apps preference");
  // One representation of the consent; any other value is no consent.
  if (withConsent && value.messagesWithoutApproval !== true)
    throw new FolderStateUnreadable("invalid", {
      field: "messagesWithoutApproval",
    });
  return Object.freeze({
    schemaVersion: value.schemaVersion,
    ...(withVoice ? { agentVoice: parseAgentVoice(value.agentVoice) } : {}),
    revision: revision(value.revision),
    preset,
    machine,
    profile,
    // The person's text is preserved verbatim. It grants nothing: the
    // rendered section says so and the rules of Lazurio and of the
    // Organization win (root decision 0233).
    customInstructions,
    ...(withUndone
      ? {
          undoneOwnInstructions: parseUndoneOwnInstructionLines(
            value.undoneOwnInstructions,
          ),
        }
      : {}),
    ...(roles === undefined ? {} : { roleInstructions: roles }),
    ...(tools === undefined ? {} : { tools }),
    ...(notes === undefined ? {} : { toolNotes: notes }),
    ...(settings === undefined ? {} : { organizationSettings: settings }),
    ...(withChatgpt ? { chatgptAppsAllowed: true as const } : {}),
    ...(withConsent ? { messagesWithoutApproval: true as const } : {}),
  });
}

export function parseInstructionManifest(input: unknown): InstructionManifest {
  const value = stateFields(input, [
    "schemaVersion",
    "preferenceRevision",
    "templateRevision",
    "outputs",
  ]);
  if (
    value.schemaVersion !== 2 &&
    value.schemaVersion !== 3 &&
    value.schemaVersion !== 4 &&
    value.schemaVersion !== 5 &&
    value.schemaVersion !== 6 &&
    value.schemaVersion !== 7 &&
    value.schemaVersion !== 8 &&
    value.schemaVersion !== 9
  )
    throw new FolderStateUnreadable("unsupported-schema", {
      field: "schemaVersion",
      templateRevision: value.templateRevision,
    });
  if (
    typeof value.templateRevision !== "string" ||
    value.templateRevision.length === 0
  )
    throw new FolderStateUnreadable("invalid", { field: "templateRevision" });
  let outputs: RecordedDigests;
  try {
    outputs = parseOutputDigests(
      value.outputs,
      value.schemaVersion === 8 || value.schemaVersion === 9
        ? presetManifestPaths(value.outputs, value.schemaVersion)
        : manifestOutputPaths[value.schemaVersion],
    );
  } catch (error) {
    // Which version rendered the outputs is what explains them.
    if (error instanceof FolderStateUnreadable)
      throw error.with({ templateRevision: value.templateRevision });
    throw error;
  }
  return Object.freeze({
    schemaVersion: value.schemaVersion,
    preferenceRevision: revision(value.preferenceRevision),
    templateRevision: value.templateRevision,
    outputs,
  });
}
