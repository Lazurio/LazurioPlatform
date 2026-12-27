import {
  forbiddenTools,
  organizationGoverns,
} from "../organization-settings/governance";
import type { OrganizationSettingsValues } from "../organizations/organization-settings";
import {
  activatableTools,
  activeTools,
  parseEnabledTools,
  parseToolNotes,
  type ToolNotes,
  toolOffered,
} from "../tools/catalog";
import {
  type BindingRebinding,
  type MachineBinding,
  ownerOrganizationCorrection,
  parseMachineBinding,
  sameMachine,
} from "./machine-binding";
import type { OutputPath } from "./outputs";
import {
  type InstructionRole,
  instructionRoles,
  maxOwnInstructionsBytes,
  nextUndoneOwnInstructionLines,
  type OwnInstructionsEdit,
  oversizedRole,
  ownInstructionsAllowed,
  ownInstructionsSection,
  parseOwnInstructions,
  parseOwnInstructionsEdit,
  personTextBudget,
  type RoleInstructions,
  renderedInstructions,
  roleInstructionsAllowed,
  withRoleInstructions,
} from "./own-instructions";
import {
  derivePreset,
  isFixed,
  type PresetName,
  parsePresetName,
  presetReference,
  selectablePresets,
  workspacePreset,
} from "./presets";
import { desiredOutputs, outputDigests, previewFolder } from "./preview";
import { type FolderProfile, parseFolderProfile } from "./profile";
import type { ObservedFile } from "./reconcile";
import {
  instructionSource,
  instructionTemplateRevision,
  isOlderTemplateRevision,
  renderInstructionsResult,
  sourceRoleInstructions,
  toolEnvironmentOf,
} from "./render";
import {
  enabledTools,
  type FolderPreferences,
  folderOrganizationSettings,
  type InstructionManifest,
  instructionManifestSchema,
  parseFolderPreferences,
  parseInstructionManifest,
  parseOrganizationSettingsValues,
  personalChatgptApps,
  toolNotes,
  withChatgptApps,
  withOrganizationSettings,
  withToolSelection,
} from "./state";
import { ownDataValue, stateFields } from "./state-fields";
import {
  type AgentVoice,
  editVoice,
  parseAgentVoice,
  parseVoiceEdit,
  resolvedVoice,
  type VoiceEdit,
} from "./voice";

// One request shape for CLI, Launchpad and a future typed owner request: the
// preset (absent means keep the current one) and the full profile. The Machine
// binding is never part of a request; it is immutable. `ownInstructions`
// (root decision 0233) is the person's own instructions for agents, next to
// the voice: the whole next text, or null to remove them; absent keeps them.
export type ProfileRequest = Readonly<{
  voice?: VoiceEdit;
  ownInstructions?: OwnInstructionsEdit;
  preset: PresetName | undefined;
  profile: FolderProfile;
}>;

export function parseProfileRequest(input: unknown): ProfileRequest {
  const withVoice = ownDataValue(input, "voice") !== undefined;
  const withOwn = ownDataValue(input, "ownInstructions") !== undefined;
  const withPreset = ownDataValue(input, "preset") !== undefined;
  const value = stateFields(input, [
    "profile",
    ...(withPreset ? ["preset"] : []),
    ...(withVoice ? ["voice"] : []),
    ...(withOwn ? ["ownInstructions"] : []),
  ]);
  const profile = parseFolderProfile(value.profile);
  const voice = withVoice ? parseVoiceEdit(value.voice) : undefined;
  if (voice !== undefined && voice.locale !== profile.locale)
    throw new Error("Voice locale differs from the requested profile");
  return Object.freeze({
    ...(voice === undefined ? {} : { voice }),
    ...(withOwn
      ? { ownInstructions: parseOwnInstructionsEdit(value.ownInstructions) }
      : {}),
    preset: withPreset ? parsePresetName(value.preset) : undefined,
    profile: parseFolderProfile(value.profile),
  });
}

// Shared profile-change planning. The caller reads trusted current state under
// the common lock and must revalidate before writing. This is not an apply token.
// A requested profile change keeps the recorded Machine binding, the
// recorded enabled tools and the operator's notes on them. On a public
// Environment the Try overlay fixes the preset (decision F55's addendum of
// 2026-10-20): every visitor shares it, so a request for another preset is
// `preset-fixed`, from Settings → Obecné and `profile-update` alike, while
// the recorded one with other communication axes is an ordinary change. A
// refresh from the handover is the operator's and is not refused here.
export async function planProfileChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  requestedInput: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  const requested = parseProfileRequest(requestedInput);
  if (
    requested.preset !== undefined &&
    requested.preset !== current.preset.name &&
    isFixed(current.machine, "preset")
  )
    return { kind: "blocked", reason: "preset-fixed" } as const;
  return planFolderChange(
    current,
    currentManifestInput,
    expectedRevision,
    {
      preset: requested.preset,
      profile: requested.profile,
      ...(requested.voice === undefined
        ? {}
        : { agentVoice: editVoice(current.agentVoice, requested.voice) }),
      ...(requested.ownInstructions === undefined
        ? {}
        : ownInstructionsChange(requested.ownInstructions)),
      machine: current.machine,
      tools: enabledTools(current),
      notes: toolNotes(current),
      organizationSettings: folderOrganizationSettings(current),
      chatgptAppsAllowed: personalChatgptApps(current),
    },
    inspect,
  );
}

// A requested change of the enabled catalog tools (decision F18): the full
// next selection at the expected revision, and optionally the full next set
// of the operator's notes (F18 addendum 2026-09-27). Without notes the
// recorded ones are carried forward for the tools that stay on, so disabling
// a tool removes its note in the same change. The recorded preset, profile
// and Machine binding are carried forward; the same selection and notes are
// `unchanged`. A tool the Organization does not allow here (decision F45)
// keeps the person's recorded choice: a selection that changes it is refused
// (`organization-governed`), whichever way, because the Organization decides
// it now; every other tool changes as requested.
export async function planToolsChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  requestedInput: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
  requestedNotes?: unknown,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  const tools = parseEnabledTools(requestedInput);
  // A tool this Environment does not offer is never newly enabled (decision
  // F44: gogcli on a work Environment); one the selection already names
  // stays, so the stored selection is readable and can turn it off.
  const environment = toolEnvironmentOf(current.preset.name, current.profile);
  const recorded = enabledTools(current);
  if (
    tools.some(
      (name) =>
        !recorded.includes(name) &&
        activatableTools().some(
          (entry) => entry.name === name && !toolOffered(entry, environment),
        ),
    )
  )
    return { kind: "blocked", reason: "tool-not-offered" } as const;
  const settings = folderOrganizationSettings(current);
  const governed = forbiddenTools(settings).find(
    (tool) => tools.includes(tool) !== recorded.includes(tool),
  );
  if (governed !== undefined)
    return {
      kind: "blocked",
      reason: "organization-governed",
      tool: governed,
    } as const;
  return planFolderChange(
    current,
    currentManifestInput,
    expectedRevision,
    {
      preset: current.preset.name,
      profile: current.profile,
      machine: current.machine,
      tools,
      notes:
        requestedNotes === undefined
          ? keptNotes(toolNotes(current), tools)
          : parseToolNotes(requestedNotes, tools),
      organizationSettings: settings,
      chatgptAppsAllowed: personalChatgptApps(current),
    },
    inspect,
  );
}

// The Organization's settings this Folder applies (root decision 0194 point
// 4, decision F45): the full next section, everything else carried forward,
// at the current revision (no caller holds one: the Launchpad applies what
// the Organization decided). An Environment no Organization governs records
// none; the same section is `unchanged`.
export async function planOrganizationSettingsChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  requestedInput: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  const settings = parseOrganizationSettingsValues(requestedInput);
  if (
    Object.keys(settings).length > 0 &&
    !organizationGoverns(current.preset.name)
  )
    return {
      kind: "blocked",
      reason: "organization-settings-not-governed",
    } as const;
  return planFolderChange(
    current,
    currentManifestInput,
    current.revision,
    {
      preset: current.preset.name,
      profile: current.profile,
      machine: current.machine,
      tools: enabledTools(current),
      notes: toolNotes(current),
      organizationSettings: settings,
      chatgptAppsAllowed: personalChatgptApps(current),
    },
    inspect,
  );
}

// The person's choice of their ChatGPT account's apps (decision F42's
// addendum of 2026-10-27) at the expected revision, everything else carried
// forward. On an Environment an Organization governs the Organization
// decides, so any choice is refused (`organization-governed`); the same
// choice is `unchanged`.
export async function planChatgptAppsChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  allowed: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  if (typeof allowed !== "boolean")
    throw new Error("Invalid ChatGPT apps choice");
  if (organizationGoverns(current.preset.name))
    return {
      kind: "blocked",
      reason: "organization-governed",
      setting: "integrations.chatgpt_apps.allowed",
    } as const;
  return planFolderChange(
    current,
    currentManifestInput,
    expectedRevision,
    {
      preset: current.preset.name,
      profile: current.profile,
      machine: current.machine,
      tools: enabledTools(current),
      notes: toolNotes(current),
      organizationSettings: folderOrganizationSettings(current),
      chatgptAppsAllowed: allowed,
    },
    inspect,
  );
}

// The person's own instructions for agents (root decision 0233, decision
// F14's addendum of 2026-11-06) at the expected revision, everything else
// carried forward: the whole next text, or null to remove them; with `for`,
// the text of that role alone (#1710), which is refused where there is no
// second role (`role-instructions-unavailable`) and where it does not fit
// next to the shared text (`role-instructions-too-large`). The one
// request an agent's command makes, so saving a line can change nothing
// else. Refused where a person has none (`own-instructions-unavailable`) and
// where the text does not fit next to the voice (`person-text-too-large`);
// the same text is `unchanged`.
export async function planOwnInstructionsChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  editInput: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  const edit = parseOwnInstructionsEdit(editInput);
  return planFolderChange(
    current,
    currentManifestInput,
    expectedRevision,
    {
      ...ownInstructionsChange(edit),
      preset: current.preset.name,
      profile: current.profile,
      machine: current.machine,
      tools: enabledTools(current),
      notes: toolNotes(current),
      organizationSettings: folderOrganizationSettings(current),
      chatgptAppsAllowed: personalChatgptApps(current),
    },
    inspect,
  );
}

// Whether agents ask the person before they send a message to people (root
// decision 0233's addendum of 2026-12-24), at the expected revision,
// everything else carried forward. `false` is the standing consent, which
// only the person gives, in Settings: no command calls this. Refused where a
// person has no own instructions; the same choice is `unchanged`.
export async function planMessageApprovalChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  required: unknown,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  if (typeof required !== "boolean")
    throw new Error("Invalid approval of messages");
  return planFolderChange(
    current,
    currentManifestInput,
    expectedRevision,
    {
      messagesWithoutApproval: !required,
      preset: current.preset.name,
      profile: current.profile,
      machine: current.machine,
      tools: enabledTools(current),
      notes: toolNotes(current),
      organizationSettings: folderOrganizationSettings(current),
      chatgptAppsAllowed: personalChatgptApps(current),
    },
    inspect,
  );
}

/** The one person a Machine's Folder works for, by an id that a rename does
 * not change; null where the handover names none. */
function personOf(machine: MachineBinding | null): string | null {
  const owner = machine?.owner;
  if (owner === undefined) return null;
  if (owner.kind === "principal") return `github:${owner.githubId}`;
  if (owner.kind === "account") return `account:${owner.subject}`;
  const { assignment } = owner;
  if (assignment === undefined) return null;
  if ("account" in assignment) return `account:${assignment.account.subject}`;
  return "githubId" in assignment ? `github:${assignment.githubId}` : null;
}
const samePerson = (
  next: MachineBinding | null,
  current: MachineBinding | null,
) => personOf(next) === personOf(current);

// What an edit of the own instructions changes: the shared text, or one
// role's.
function ownInstructionsChange(
  edit: OwnInstructionsEdit,
): Pick<FolderChange, "ownInstructions" | "roleInstructions"> {
  const text = edit.text ?? "";
  return edit.for === undefined
    ? { ownInstructions: text }
    : { roleInstructions: { [edit.for]: text } };
}

const roleText = (roles: RoleInstructions | undefined, role: InstructionRole) =>
  roles?.[role]?.text ?? "";

// The person-written text of one role's AGENTS.md as one composition renders
// it: the active voice text and the section of own instructions.
function personText(
  locale: FolderProfile["locale"],
  voice: AgentVoice | undefined,
  preset: PresetName,
  machine: MachineBinding | null,
  ownInstructions: string,
) {
  const section = ownInstructionsSection(
    locale,
    preset,
    machine,
    ownInstructions,
  );
  return {
    rendered: JSON.stringify([resolvedVoice(locale, voice).text, section]),
    budget: personTextBudget(locale, voice, section),
  };
}

// The recorded notes of the tools that are on in the next selection.
function keptNotes(notes: ToolNotes, tools: readonly string[]): ToolNotes {
  const on = activeTools(tools).map((entry) => entry.name);
  return Object.freeze(
    Object.fromEntries(
      Object.entries(notes).filter(([name]) => on.includes(name)),
    ),
  );
}

// The one planner behind every change of the generated Folder: a requested
// profile change (the binding and the enabled tools carried forward), a
// requested change of the enabled tools and notes (everything else carried
// forward), a requested change of the person's own instructions (the same)
// and a refresh from the current handover (the recorded preset,
// profile, tools and notes carried forward, the binding of the same Machine
// re-projected). The Machine identity never changes here, except by the one
// correction a refresh records (`ownerOrganizationKey`, below); the
// handover-derived rest of the binding (assignment, relationships, document
// digest, entry) follows the handover. A binding that renders the same bytes,
// declares the same entry and relationships and names the same handover
// digest is `unchanged` and is not recorded. A rewritten handover that renders
// the same Folder (a re-apply that only rewrote `installed`, for example) is
// recorded by its digest alone, `bindingRebound` (issue #111, decision F10's
// addendum of 2026-11-12).
export type FolderChange = Readonly<{
  // Undefined keeps the record; null removes the last override.
  agentVoice?: AgentVoice | null;
  /** The person's own instructions for agents (root decision 0233):
   * undefined keeps the recorded text, a text replaces it and `""` removes
   * it. */
  ownInstructions?: string;
  /** The next text of a role alone (#1710): a role that is not named keeps
   * its recorded text, and `""` removes it. */
  roleInstructions?: Readonly<Partial<Record<InstructionRole, string>>>;
  preset: PresetName | undefined;
  profile: FolderProfile;
  machine: MachineBinding | null;
  tools: readonly string[];
  notes: ToolNotes;
  organizationSettings: OrganizationSettingsValues;
  /** The person's choice of their ChatGPT account's apps; kept only on a
   * preset no Organization governs. */
  chatgptAppsAllowed: boolean;
  /** The person's standing consent to messages to people without approval
   * (root decision 0233's addendum of 2026-12-24): undefined keeps the
   * record. It is one person's, so a refresh that assigns the Environment to
   * somebody else ends it. */
  messagesWithoutApproval?: boolean;
  /** Only from a refresh: the live handover's `owner.organization_key`. With
   * it, a binding whose identity differs from the recorded one only by the
   * Owner Organization, now named by exactly this key in lower case, is the
   * same Machine and its corrected identity is recorded
   * (`ownerOrganizationCorrection`, decision F10's addendum of 2026-11-11);
   * any other difference stays `binding-changed`. */
  ownerOrganizationKey?: string;
}>;

export async function planFolderChange(
  currentPreferencesInput: unknown,
  currentManifestInput: unknown,
  expectedRevision: number,
  change: FolderChange,
  inspect: (path: OutputPath) => Promise<ObservedFile>,
) {
  const current = parseFolderPreferences(currentPreferencesInput);
  const manifest = parseInstructionManifest(currentManifestInput);
  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision !== current.revision
  )
    return { kind: "blocked", reason: "stale-revision" } as const;
  if (manifest.preferenceRevision !== current.revision)
    return { kind: "blocked", reason: "incomplete-state" } as const;
  // An older template revision is upgraded by this change: its bytes cannot be
  // re-rendered by this product, so the recorded digests are the only proof of
  // ownership and every file must still match them (the preview refuses any
  // other with `drift`). A revision this product does not know, newer or of
  // another form, needs a product at least that new; it is never downgraded.
  const templateUpgrade =
    manifest.templateRevision !== instructionTemplateRevision;
  if (templateUpgrade && !isOlderTemplateRevision(manifest.templateRevision))
    return { kind: "blocked", reason: "template-upgrade-required" } as const;
  if (change.profile.os !== current.profile.os)
    return { kind: "blocked", reason: "execution-os-change" } as const;
  const nextInstructions =
    change.ownInstructions === undefined
      ? current.customInstructions
      : parseOwnInstructions(change.ownInstructions);
  const nextRoles = instructionRoles.reduce((roles, role) => {
    const next = change.roleInstructions?.[role];
    return next === undefined || next === roleText(roles, role)
      ? roles
      : withRoleInstructions(roles, role, parseOwnInstructions(next));
  }, current.roleInstructions);
  const nextVoice =
    change.agentVoice === undefined
      ? current.agentVoice
      : change.agentVoice === null
        ? undefined
        : parseAgentVoice(change.agentVoice);
  const machine = parseMachineBinding(change.machine);
  const tools = parseEnabledTools(change.tools);
  const notes = parseToolNotes(change.notes, tools);
  const settings = parseOrganizationSettingsValues(change.organizationSettings);
  const sameIdentity = sameMachine(current.machine, machine);
  const bindingCorrected = sameIdentity
    ? null
    : ownerOrganizationCorrection(
        current.machine,
        machine,
        change.ownerOrganizationKey,
      );
  if (!sameIdentity && bindingCorrected === null)
    return { kind: "blocked", reason: "binding-changed" } as const;
  // The preset may only change to one the handover offers as a new choice
  // (issue #107: the derived one when it states `owner.assignment`); the
  // recorded preset stays valid within the machine-kind allow-list. The fixed
  // axes of the profile must match the requested preset's composition.
  const presetName = change.preset ?? current.preset.name;
  if (!selectablePresets(machine, current.preset.name).includes(presetName))
    return { kind: "blocked", reason: "preset-not-allowed" } as const;
  const composition = workspacePreset(presetName).composition;
  if (
    change.profile.access !== composition.access ||
    change.profile.purpose !== composition.purpose
  )
    return { kind: "blocked", reason: "preset-composition" } as const;
  // An unchanged preset keeps its recorded reference: the choice was not made
  // again. A preset recorded as derived that the handover no longer derives
  // (the assignment changed) is not carried forward silently; the Operator
  // chooses it again through a profile change.
  if (
    presetName === current.preset.name &&
    current.preset.selection === "derived" &&
    derivePreset(machine) !== presetName
  )
    return { kind: "blocked", reason: "preset-derivation-changed" } as const;
  const preset =
    presetName === current.preset.name
      ? current.preset
      : presetReference(presetName, machine);
  // A new or changed text of own instructions only where a person has them
  // (root decision 0233): not on a Team Environment, an Environment with
  // automations or a public one. A text the Folder already records there is
  // carried as it is and renders nothing, so no change is refused because of
  // it, and removing it is always possible.
  if (
    nextInstructions !== "" &&
    nextInstructions !== current.customInstructions &&
    !ownInstructionsAllowed(preset.name, machine)
  )
    return { kind: "blocked", reason: "own-instructions-unavailable" } as const;
  // A role's text the same way: new or changed only where there are two roles.
  if (
    !roleInstructionsAllowed(preset.name, machine) &&
    instructionRoles.some((role) => {
      const next = roleText(nextRoles, role);
      return next !== "" && next !== roleText(current.roleInstructions, role);
    })
  )
    return {
      kind: "blocked",
      reason: ownInstructionsAllowed(preset.name, machine)
        ? "role-instructions-unavailable"
        : "own-instructions-unavailable",
    } as const;
  // Each role reads the shared text and its own, so the two together keep the
  // bound of the shared text alone, whichever of them changed.
  const oversized = oversizedRole(nextInstructions, nextRoles);
  if (oversized !== null)
    return {
      kind: "blocked",
      reason: "role-instructions-too-large",
      role: oversized.role,
      bytes: oversized.bytes,
      maxBytes: maxOwnInstructionsBytes,
    } as const;
  // One budget for the person-written text of AGENTS.md (decision F14's
  // implementation note of 2026-11-15): the active voice text and the whole
  // rendered section of own instructions together take at most what the
  // longest voice takes alone, the size every pinned composition is measured
  // with. Checked for every change that renders another voice or another
  // section, whatever it changed (the text, the voice, the locale, the
  // preset), so a Folder this planner recorded stays within it; a change
  // that renders the same person-written text is never refused by it.
  // Each role's AGENTS.md has this budget for the text it renders.
  for (const role of instructionRoles) {
    const nextPersonText = personText(
      change.profile.locale,
      nextVoice,
      preset.name,
      machine,
      renderedInstructions(
        preset.name,
        machine,
        nextInstructions,
        roleText(nextRoles, role),
      ),
    );
    if (
      !nextPersonText.budget.fits &&
      nextPersonText.rendered !==
        personText(
          current.profile.locale,
          current.agentVoice,
          current.preset.name,
          current.machine,
          renderedInstructions(
            current.preset.name,
            current.machine,
            current.customInstructions,
            roleText(current.roleInstructions, role),
          ),
        ).rendered
    )
      return {
        kind: "blocked",
        reason: "person-text-too-large",
        voiceBytes: nextPersonText.budget.voiceBytes,
        instructionsBytes: nextPersonText.budget.instructionsBytes,
        maxBytes: nextPersonText.budget.maxBytes,
      } as const;
  }
  // The person's choice of ChatGPT's apps holds where they decide; an
  // Organization's Environment follows its Organization.
  const chatgptApps =
    change.chatgptAppsAllowed === true && !organizationGoverns(preset.name);

  // Consent to messages is given only where a person has own instructions,
  // and it is that person's: it never passes to the next one.
  const recordedConsent = current.messagesWithoutApproval === true;
  const consent =
    (change.messagesWithoutApproval ?? recordedConsent) &&
    samePerson(machine, current.machine);
  if (
    consent &&
    !recordedConsent &&
    !ownInstructionsAllowed(preset.name, machine)
  )
    return { kind: "blocked", reason: "own-instructions-unavailable" } as const;
  const consentField = consent
    ? { messagesWithoutApproval: true as const }
    : {};

  // The recorded digests must be what the current composition renders; a
  // manifest that claims other bytes is incomplete state, not drift. Only this
  // template revision can be rendered again, so an upgrade skips the check.
  if (!templateUpgrade) {
    const expectedCurrent = outputDigests(
      desiredOutputs(instructionSource(current)),
    );
    if (JSON.stringify(expectedCurrent) !== JSON.stringify(manifest.outputs))
      return { kind: "blocked", reason: "incomplete-state" } as const;
  }

  const sourceRoles = sourceRoleInstructions(nextRoles);
  const preview = await previewFolder(
    {
      ...(nextVoice === undefined ? {} : { agentVoice: nextVoice }),
      ...(nextInstructions === "" ? {} : { ownInstructions: nextInstructions }),
      ...sourceRoles,
      preset: preset.name,
      machine,
      profile: change.profile,
      tools,
      toolNotes: notes,
      organizationSettings: settings,
      ...(chatgptApps ? { chatgptAppsAllowed: true as const } : {}),
      ...consentField,
    },
    manifest.outputs,
    inspect,
  );
  if (preview.plan.kind === "blocked") return preview.plan;
  // Bound the full generated document, including the fence and other settings
  // (#755). The renderer never stages an oversized document or cuts one: where
  // the person's voice and own instructions do not fit next to the rest, it
  // sets them aside whole (they stay in the preferences) and says so in their
  // place. A change the person makes to that text is refused instead, so they
  // see it at once; any other change (a refresh from the handover, a template
  // upgrade, tools, settings) goes through and reports the text set aside.
  // The consent to messages is refused the same way when it is given: next to
  // a text set aside it would be saved and hold nowhere. Taking it back never
  // is.
  const personTextWithheld = renderInstructionsResult({
    ...(nextVoice === undefined ? {} : { agentVoice: nextVoice }),
    ...(nextInstructions === "" ? {} : { ownInstructions: nextInstructions }),
    ...sourceRoles,
    preset: preset.name,
    machine,
    profile: change.profile,
    tools,
    toolNotes: notes,
    organizationSettings: settings,
    ...(chatgptApps ? { chatgptAppsAllowed: true as const } : {}),
    ...consentField,
  }).personTextWithheld;
  if (
    personTextWithheld &&
    ((consent && !recordedConsent) ||
      JSON.stringify(nextVoice) !== JSON.stringify(current.agentVoice) ||
      nextInstructions !== current.customInstructions ||
      roleText(nextRoles, "chat") !==
        roleText(current.roleInstructions, "chat"))
  )
    return { kind: "blocked", reason: "voice-context-too-large" } as const;
  // The entry is the one part of the binding the product acts on, not only
  // renders: the Launchpad serves and admits from the recorded one. A changed
  // entry is recorded even when the Folder renders the same bytes. So is a
  // changed selection or note: a tool this Environment does not offer is not
  // rendered (decision F44), and switching it off changes only the record;
  // and so is a changed section of Organization settings, which Settings →
  // Tools and `lazurio tools` act on (decision F45). The relationships follow
  // the handover (F10): every member of a peer is rendered in the Folder
  // except an assigned peer's host keys (root decision 0192, addendum of
  // 2026-10-26), which only the person's SSH config outside the Folder carries
  // (src/ssh-access/environments.ts), so a change of only those is recorded
  // here too, never left behind the handover. So is the home access
  // service's origin (decision F70), which only the machine commands act on,
  // and a corrected identity, which the content scope and doctor read.
  const sameRecord =
    preview.plan.kind === "unchanged" &&
    bindingCorrected === null &&
    JSON.stringify(nextVoice) === JSON.stringify(current.agentVoice) &&
    nextInstructions === current.customInstructions &&
    // Buddy's text renders in his folder alone, never in these outputs.
    JSON.stringify(nextRoles) === JSON.stringify(current.roleInstructions) &&
    JSON.stringify(machine?.entry) === JSON.stringify(current.machine?.entry) &&
    JSON.stringify(machine?.relationships) ===
      JSON.stringify(current.machine?.relationships) &&
    JSON.stringify(machine?.accessService) ===
      JSON.stringify(current.machine?.accessService) &&
    JSON.stringify(tools) === JSON.stringify(enabledTools(current)) &&
    JSON.stringify(notes) === JSON.stringify(toolNotes(current)) &&
    JSON.stringify(settings) ===
      JSON.stringify(folderOrganizationSettings(current)) &&
    chatgptApps === personalChatgptApps(current) &&
    consent === recordedConsent;
  // And so is the handover digest: the binding names the handover the Folder
  // was last checked against, and doctor's `machine-binding` compares it with
  // the live one (`handover-changed`, whose next step is this refresh). A
  // rewritten handover that renders nothing new would otherwise leave that
  // warning behind every refresh (issue #111), so only the same digest is
  // `unchanged`.
  if (sameRecord && machine?.contextDigest === current.machine?.contextDigest)
    return { kind: "unchanged" } as const;
  if (current.revision === Number.MAX_SAFE_INTEGER)
    return { kind: "blocked", reason: "revision-exhausted" } as const;
  const {
    agentVoice: _previousVoice,
    undoneOwnInstructions: currentUndone,
    roleInstructions: _previousRoles,
    messagesWithoutApproval: _previousConsent,
    ...currentFields
  } = current;
  // What left the own instructions is kept so that an agent does not save it
  // again on its own (#1477); what the next text holds leaves that list.
  const nextUndone =
    nextInstructions === current.customInstructions
      ? (currentUndone ?? [])
      : nextUndoneOwnInstructionLines(
          currentUndone ?? [],
          current.customInstructions,
          nextInstructions,
        );
  const preferences = parseFolderPreferences(
    withChatgptApps(
      withOrganizationSettings(
        withToolSelection(
          {
            ...currentFields,
            schemaVersion:
              current.schemaVersion === 3 || nextVoice !== undefined ? 3 : 2,
            ...(nextVoice === undefined ? {} : { agentVoice: nextVoice }),
            revision: current.revision + 1,
            preset,
            machine,
            profile: change.profile,
            customInstructions: nextInstructions,
            ...(nextUndone.length === 0
              ? {}
              : { undoneOwnInstructions: nextUndone }),
            ...(nextRoles === undefined ? {} : { roleInstructions: nextRoles }),
            ...consentField,
          },
          tools,
          notes,
        ),
        settings,
      ),
      chatgptApps,
    ),
  );
  // Every change writes the manifest of this product's outputs: an older
  // template revision recorded at schema 2 is upgraded with the outputs it
  // did not own, created where nothing was at their path (the preview
  // refuses anything there as `unowned-file`).
  const nextManifest = parseInstructionManifest({
    schemaVersion: instructionManifestSchema,
    preferenceRevision: preferences.revision,
    templateRevision: preview.templateRevision,
    outputs: outputDigests(preview.desired),
  });
  const bindingRebound: BindingRebinding | null =
    sameRecord && digestOnly(current, preferences, manifest, nextManifest)
      ? "handover-digest"
      : null;
  return {
    kind: "profile-change" as const,
    expectedRevision: current.revision,
    previous: manifest.outputs,
    preferences,
    manifest: nextManifest,
    desired: preview.desired,
    files: preview.plan.kind === "write" ? preview.plan.files : [],
    ...(personTextWithheld ? { personTextWithheld: true as const } : {}),
    ...(bindingCorrected === null ? {} : { bindingCorrected }),
    ...(bindingRebound === null ? {} : { bindingRebound }),
  };
}

// Whether the next record differs from the current one by nothing but the
// handover digest of its binding and the revision that records it: every
// generated byte, the manifest and every other recorded choice and fact stay
// (`bindingRebound`, issue #111).
function digestOnly(
  current: FolderPreferences,
  next: FolderPreferences,
  manifest: InstructionManifest,
  nextManifest: InstructionManifest,
) {
  if (
    current.machine === null ||
    next.machine === null ||
    current.machine.contextDigest === next.machine.contextDigest
  )
    return false;
  const rebound = parseFolderPreferences({
    ...current,
    revision: next.revision,
    machine: { ...current.machine, contextDigest: next.machine.contextDigest },
  });
  return (
    JSON.stringify(rebound) === JSON.stringify(next) &&
    JSON.stringify(
      parseInstructionManifest({
        ...manifest,
        preferenceRevision: next.revision,
      }),
    ) === JSON.stringify(nextManifest)
  );
}
