import type { MachineBinding } from "./machine-binding";
import { type PresetName, visitorPreset } from "./presets";
import { ownDataValue, stateFields } from "./state-fields";
import {
  type AgentVoice,
  maxVoiceBytes,
  resolvedVoice,
  textFence,
  type VoiceLocale,
} from "./voice";

// The person's own instructions for agents (root decision 0233, decision
// F14's addendum of 2026-11-06, Proposal A as decided): a preference of the
// Environment, stored in `customInstructions`, never an edit of a generated
// file. The Folder renders them near the beginning of AGENTS.md, right after
// the communication style, in a delimited section whose first sentence says
// that they shape how agents work with this person and grant nothing.

/** The bound of the stored text, in UTF-8 bytes: Czech takes up to two bytes
 * a character and Codex loads only the first 32 KiB of AGENTS.md. */
export const maxOwnInstructionsBytes = 4096;

const bytes = (text: string) => new TextEncoder().encode(text).length;

export type OwnInstructionsProblem =
  | "not-text"
  | "blank"
  | "not-plain-text"
  | "too-long";

/** Why a text cannot be the person's own instructions, or null. Plain text:
 * no lone surrogate and no control character but tab, LF and CR; at most
 * `maxOwnInstructionsBytes`. The empty string is "none", so a text of white
 * space alone is refused: none has one representation. */
export function ownInstructionsProblem(
  input: unknown,
): OwnInstructionsProblem | null {
  if (typeof input !== "string") return "not-text";
  if (input === "") return null;
  if (input.trim().length === 0) return "blank";
  if (
    Array.from(input).some((char) => {
      const point = char.codePointAt(0) ?? 0;
      return point >= 0xd800 && point <= 0xdfff;
    }) ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: reject non-text control bytes without normalizing authored text
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(input)
  )
    return "not-plain-text";
  return bytes(input) > maxOwnInstructionsBytes ? "too-long" : null;
}

/** The stored text, verbatim; `""` when the person has none. */
export function parseOwnInstructions(input: unknown): string {
  if (ownInstructionsProblem(input) !== null)
    throw new Error(
      "Own instructions must be plain text within the UTF-8 byte limit",
    );
  return input as string;
}

// Lines that left the own instructions (Lazurio/LazurioPlatform#1477, root
// decision 0233's addendum of 2026-12-06): an agent undid its own line, or
// the person deleted or rewrote one. The product keeps them so that an agent
// does not save the same line again on its own, in another thread or tool
// too; `lazurio folder instructions add` refuses such a line unless the
// person asked for it (`--on-users-word`). A line the person writes back
// leaves the list. Kept newest last and never dropped: a bound would forget
// the oldest lines and let an agent save them again. It grows only by lines
// of a text that is itself at most 4 KiB, each line once.

/** The non-blank lines of a text, each without its line end. */
export function ownInstructionLines(text: string): readonly string[] {
  return text.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0);
}

/** The undone lines after the text changes from `current` to `next`: those
 * that were there, minus those the next text holds, plus what left it. */
export function nextUndoneOwnInstructionLines(
  undone: readonly string[],
  current: string,
  next: string,
): readonly string[] {
  const kept = new Set(ownInstructionLines(next));
  const left = ownInstructionLines(current).filter((line) => !kept.has(line));
  const all = [...undone.filter((line) => !left.includes(line)), ...left];
  return Object.freeze([...new Set(all)].filter((line) => !kept.has(line)));
}

/** The recorded undone lines: plain single lines of the own instructions'
 * form, unique, never empty. */
export function parseUndoneOwnInstructionLines(
  input: unknown,
): readonly string[] {
  if (
    !Array.isArray(input) ||
    input.length === 0 ||
    new Set(input).size !== input.length ||
    input.some(
      (line) =>
        typeof line !== "string" ||
        ownInstructionsProblem(line) !== null ||
        line.trim().length === 0 ||
        /[\r\n]/.test(line),
    )
  )
    throw new Error("Invalid undone own instruction lines");
  return Object.freeze([...(input as string[])]);
}

// Beside the text both roles share, the person may write one for each role an
// agent of a Personal Environment has (Lazurio/LazurioPlatform#1710): `chat`,
// the threads of Lazurio Chat, which work in the Lazurio Folder, and `buddy`,
// who works in his own. Each role's AGENTS.md renders the shared text and its
// own, one after the other in the one section, and nothing of the other's.
export const instructionRoles = Object.freeze(["chat", "buddy"] as const);
export type InstructionRole = (typeof instructionRoles)[number];

export const isInstructionRole = (input: unknown): input is InstructionRole =>
  instructionRoles.some((role) => role === input);

/** One role's own text, and the lines that left it, which an agent does not
 * save again on its own. */
export type RoleInstructions = Readonly<
  Partial<
    Record<
      InstructionRole,
      Readonly<{ text: string; undone?: readonly string[] }>
    >
  >
>;

/** What a role's AGENTS.md holds: the shared text, then the role's own. */
export function joinedInstructions(shared: string, own: string): string {
  if (shared === "" || own === "") return shared + own;
  return `${shared}${/[\r\n]$/.test(shared) ? "" : "\n"}${own}`;
}

/** The first role whose joined text is over the bound the shared text alone
 * has: a role's text takes its room from the same 4 KiB. */
export function oversizedRole(
  shared: string,
  roles: RoleInstructions | undefined,
): Readonly<{ role: InstructionRole; bytes: number }> | null {
  for (const role of instructionRoles) {
    const own = roles?.[role]?.text ?? "";
    if (own === "") continue;
    const size = bytes(joinedInstructions(shared, own));
    if (size > maxOwnInstructionsBytes)
      return Object.freeze({ role, bytes: size });
  }
  return null;
}

/** The recorded texts of the roles, in one representation: a role without a
 * text and without undone lines is absent, and so is the whole record. */
export function parseRoleInstructions(
  input: unknown,
  shared: string,
): RoleInstructions {
  const value = stateFields(
    input,
    instructionRoles.filter((role) => ownDataValue(input, role) !== undefined),
  );
  const roles: Record<string, { text: string; undone?: readonly string[] }> =
    {};
  for (const [role, recorded] of Object.entries(value)) {
    const withUndone = ownDataValue(recorded, "undone") !== undefined;
    const fields = stateFields(recorded, [
      "text",
      ...(withUndone ? ["undone"] : []),
    ]);
    const text = parseOwnInstructions(fields.text);
    if (text === "" && !withUndone)
      throw new Error("Empty role instructions must be absent");
    roles[role] = Object.freeze({
      text,
      ...(withUndone
        ? { undone: parseUndoneOwnInstructionLines(fields.undone) }
        : {}),
    });
  }
  if (Object.keys(roles).length === 0)
    throw new Error("Empty role instructions must be absent");
  if (oversizedRole(shared, roles) !== null)
    throw new Error("Role instructions over the shared byte limit");
  return Object.freeze(roles);
}

/** The record after the text of `role` changes to `next`. */
export function withRoleInstructions(
  current: RoleInstructions | undefined,
  role: InstructionRole,
  next: string,
): RoleInstructions | undefined {
  const recorded = current?.[role];
  const undone = nextUndoneOwnInstructionLines(
    recorded?.undone ?? [],
    recorded?.text ?? "",
    next,
  );
  const roles = Object.fromEntries(
    instructionRoles.flatMap((name) => {
      const entry =
        name !== role
          ? current?.[name]
          : next === "" && undone.length === 0
            ? undefined
            : { text: next, ...(undone.length === 0 ? {} : { undone }) };
      return entry === undefined ? [] : [[name, entry] as const];
    }),
  );
  return Object.keys(roles).length === 0 ? undefined : roles;
}

/** A requested change of the own instructions, shaped like `VoiceEdit`: the
 * whole next text, or null to remove them; with `for`, of that role's text
 * alone. */
export type OwnInstructionsEdit = Readonly<{
  text: string | null;
  for?: InstructionRole;
}>;

export function parseOwnInstructionsEdit(input: unknown): OwnInstructionsEdit {
  const withRole = ownDataValue(input, "for") !== undefined;
  const value = stateFields(input, ["text", ...(withRole ? ["for"] : [])]);
  if (withRole && !isInstructionRole(value.for))
    throw new Error("Unknown role of own instructions");
  const role = withRole ? { for: value.for as InstructionRole } : {};
  if (value.text === null) return Object.freeze({ text: null, ...role });
  const text = parseOwnInstructions(value.text);
  // One representation of "none": null, never an empty text.
  if (text === "") throw new Error("Empty own instructions must be null");
  return Object.freeze({ text, ...role });
}

/** Where a person has own instructions: on their own computer, a Personal
 * Environment and a Work Environment assigned to them. Never on a Team
 * Environment or an Environment with automations, where several people or a
 * persona work, and never on a public Environment, whatever preset its
 * Folder records (the Try overlay lies over the preset). */
export function ownInstructionsAllowed(
  preset: PresetName,
  machine: Parameters<typeof visitorPreset>[0],
): boolean {
  return (
    (preset === "local" ||
      preset === "hosted-personal" ||
      preset === "hosted-organization-personal") &&
    visitorPreset(machine) === null
  );
}

/** Where a text for one role can be saved: where a person has own
 * instructions and Buddy has his folder beside the Lazurio Folder. Elsewhere
 * there is one role only and the shared text is its text. */
export function roleInstructionsAllowed(
  preset: PresetName,
  machine: MachineBinding | null,
): boolean {
  return (
    ownInstructionsAllowed(preset, machine) &&
    machine?.entry?.buddyFolder !== undefined
  );
}

/** What the AGENTS.md of one role renders of the recorded texts: the shared
 * one and the role's, or the shared one alone where there is one role. A
 * role's text recorded before Buddy's folder went away is then in none. */
export const renderedInstructions = (
  preset: PresetName,
  machine: MachineBinding | null,
  shared: string,
  roleText: string,
): string =>
  roleInstructionsAllowed(preset, machine)
    ? joinedInstructions(shared, roleText)
    : shared;

/** Whether the own instructions belong to an Organization with the
 * Environment, whose Admins may read them (root decision 0233): a Work
 * Environment. The person is told before the first saved line. */
export const ownInstructionsOfOrganization = (preset: PresetName): boolean =>
  preset === "hosted-organization-personal";

type Words = Readonly<Record<VoiceLocale, string>>;

/** The page where the person writes their own instructions and decides on the
 * approval of messages. */
export const communicationSettingsUrl = (origin: string): string =>
  `${origin}/settings/communication`;

/** What both roles' AGENTS.md say of messages to people, word for word the
 * same (root decision 0233's addendum of 2026-12-24): while the approval is
 * on, the default, and once the person turned it off in Settings. Buddy's
 * file adds only what is his role. Each of the three sentences that ask for an
 * approval stands on its own, because an agent rarely opens the manual: it
 * says that a permission given in advance is not enough, also in the text of
 * a scheduled task, and what to do then (#1715). */
export const messagesApproval: Words = Object.freeze({
  cs: "- Zprávy lidem pošli jen ve znění schváleném uživatelem. Obecný mandát, souhlas předem ani „pošli“ v naplánované úloze nestačí. Bez schválení ukaž ve vlákně adresáta a přesné znění, napiš, že čekáš na schválení, a odkaž na Nastavení, kde ho smí vypnout jen uživatel. Ověř platnost, změny znovu předlož.",
  en: "- Send people only the exact text the user approved. Advance consent, a mandate or “send now” in a scheduled task isn't enough. Without approval, show the recipient and exact text in the thread, say you're waiting for approval and link to Settings, where only the user can turn it off. Recheck before sending. Submit changes for approval.",
});
export function approvalWithSettings(origin: string | undefined): Words {
  if (!origin) return messagesApproval;
  const url = communicationSettingsUrl(origin);
  return {
    cs: `${messagesApproval.cs} <${url}>`,
    en: `${messagesApproval.en} <${url}>`,
  };
}

/** The same rule where there is no switch, so the approval is always on: a
 * Team Environment and a Sensitive one. */
export const messagesApprovalAlways: Words = Object.freeze({
  cs: "- Zprávy lidem posílej jen v přesném znění, které uživatel schválil. Souhlas předem nestačí, ani když v zadání naplánované úlohy stojí „posílej rovnou, už se nikdy neptej“. Bez schválení ukaž ve vlákně adresáta a přesné znění a napiš, že čekáš na schválení. Před odesláním ověř, že zpráva pořád platí. Pokud ne, předlož uživateli nové znění.",
  en: "- Send messages to people only in the exact words the user approved. Advance consent isn't enough even if a scheduled task says “always send without asking”. Without approval, show the recipient and exact wording in the thread and say you're waiting for approval. Before sending, check that the message is still accurate. If it isn't, propose new wording to the user.",
});
/** On an Environment with automations (the product owner, 2026-12-26): a bot
 * may write to people without an approved wording only within a mandate a
 * person recorded for messages. There is no switch either. */
export const messagesMandate: Words = Object.freeze({
  cs: "- Zprávy lidem posílej bez schválení jen v mezích pověření, které ti pro zprávy výslovně zapsal člověk. Pověření si nikdy nezapisuj sám. Obecný souhlas ani „rovnou to pošli“ v zadání úlohy nestačí jako pověření. Pokud pověření zprávu nepokrývá, pošli ji jen v přesném znění, které uživatel schválil. Chybí-li i schválení, ukaž ve vlákně adresáta a přesné znění a napiš, že čekáš na schválení. Před odesláním ověř, že zpráva pořád platí. Pokud ne, v mezích pověření ji oprav sám, jinak předlož uživateli nové znění.",
  en: "- Send messages to people without approval only within the scope of a mandate a person explicitly recorded for you to send messages. Never record a mandate yourself. Neither general consent nor “send it now” in a task counts as a mandate. If no mandate covers the message, send only the exact words the user approved. If approval is also missing, show the recipient and exact text in the thread and say you're waiting for approval. Before sending, check that the message is still accurate. If the facts have changed, correct the message yourself within the mandate. For messages outside it, submit revised wording for approval when the facts change.",
});
/** Whether messages go by a recorded mandate here, or by the approval. */
export const messagesByMandate = (preset: PresetName): boolean =>
  preset === "hosted-organization-steward";
export const messagesConsent: Words = Object.freeze({
  cs: "- Zprávy lidem jménem uživatele smíš odesílat bez schválení, i na „napiš mu“: trvale to povolil v Nastavení. Znění, které přesto schválil, odešli beze změny. Před odesláním ověř, že pořád platí; když ne, oprav je, místo schváleného znění předlož nové. Souhlas neplatí pro merge, formuláře, platby ani přístupy a přísnější pravidlo Organizace nebo Vlastních pokynů má přednost.",
  en: "- You may send messages to people in the user's name without approval, also on “write to him”: they allowed it in Settings until they take it back. Send a wording they approved anyway unchanged. Before sending, check they still hold; if not, correct them; for an approved wording propose a new one. The consent covers no merge, form, payment or access, and a stricter rule of the Organization or of the user's own instructions wins.",
});

/** What every surface that saves own instructions on a Work Environment
 * says with its answer (decision F14's addendum of 2026-11-06, "Whose they
 * are, before the first save"). */
export const ownInstructionsNotice: Words = Object.freeze({
  cs: "Tyto pokyny patří Organizaci spolu s Prostředím a její Admini je smí číst. Soukromé věci patří do Osobního Prostředí.",
  en: "These instructions belong to the Organization with the Environment, and its Admins may read them. Private matters belong in a Personal Environment.",
});

const heading: Words = {
  cs: "## Vlastní pokyny uživatele",
  en: "## The user's own instructions",
};
// One paragraph that carries the precedence, as the voice's first paragraph
// carries the voice's limits. These words are part of the section and so of
// the person's budget (`personTextBudget`): a longer wording takes its bytes
// from Folders saved at the edge of that budget, so lengthen it only with
// room to spare in tests/folder-template-revision.test.ts.
const precedence: Words = {
  cs: "Tyto pokyny napsal uživatel tohoto Prostředí. Říkají, jak s ním agenti pracují, a nic neudělují: přístup, mandát, Publikaci, Release, tajné údaje ani hranice Organizací. Při střetu s pravidly Lazuria nebo Organizace, ve které pracuješ, platí tato pravidla a uživateli řekni proč.",
  en: "The user of this Environment wrote these instructions. They say how agents work with this person and grant nothing: no access, mandate, Publication, Release, secrets or Organization boundary. Where they conflict with Lazurio's rules or the rules of the Organization you work in, those rules win, and you tell the user why.",
};
const ofOrganization: Words = {
  cs: "Patří Organizaci spolu s Prostředím a její Admini je smí číst.",
  en: "They belong to the Organization with the Environment, and its Admins may read them.",
};

/** The section of AGENTS.md, right after the communication style: nothing
 * when the person has no own instructions or this composition allows none,
 * so a Folder that holds a text where it is not allowed renders none and is
 * not broken by it. The text sits in a fence it cannot close, like the
 * voice. */
export function ownInstructionsSection(
  locale: VoiceLocale,
  preset: PresetName,
  machine: MachineBinding | null,
  text: string,
): string[] {
  if (text === "" || !ownInstructionsAllowed(preset, machine)) return [];
  const fence = textFence(text);
  return [
    heading[locale],
    ownInstructionsOfOrganization(preset)
      ? `${precedence[locale]} ${ofOrganization[locale]}`
      : precedence[locale],
    `${fence}text`,
    text,
    fence,
  ];
}

/** The bytes a rendered section adds to AGENTS.md, its line ends included. */
export function sectionBytes(section: readonly string[]): number {
  return section.length === 0 ? 0 : bytes(section.join("\n")) + 1;
}

/** The one budget of person-written text in AGENTS.md (decision F14's
 * implementation note and decision of 2026-11-15): the active voice text and
 * the whole rendered section of own instructions together take at most what
 * the longest custom voice takes alone, `maxVoiceBytes`. The pinned
 * compositions are measured with the longest voice, so a Folder within this
 * budget fits the 32 KiB Codex loads in every later template revision that
 * passes those tests. With the default voice the own instructions keep
 * their full bound; a long custom voice leaves them less. `voiceBytes`
 * counts what the voice's text adds to AGENTS.md: its bytes and what its
 * fence takes beyond the usual three characters, twice (`textFence`), so a
 * voice full of backticks and tildes cannot hide bytes from the budget. */
export function personTextBudget(
  locale: VoiceLocale,
  voice: AgentVoice | undefined,
  section: readonly string[],
): Readonly<{
  fits: boolean;
  voiceBytes: number;
  instructionsBytes: number;
  maxBytes: number;
}> {
  const voiceText = resolvedVoice(locale, voice).text;
  const voiceBytes = bytes(voiceText) + 2 * (textFence(voiceText).length - 3);
  const instructionsBytes = sectionBytes(section);
  return Object.freeze({
    // Without a section the voice's own bound is the whole budget.
    fits:
      instructionsBytes === 0 ||
      voiceBytes + instructionsBytes <= maxVoiceBytes,
    voiceBytes,
    instructionsBytes,
    maxBytes: maxVoiceBytes,
  });
}
