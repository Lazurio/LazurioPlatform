import { isAbsolute, join } from "node:path";
import { buddyGeneration } from "../folder/machine-binding";
import { readFolderState } from "../folder/read-state";
import type { ToolsEnvironment } from "../tools/overview";
import {
  confirmPersona,
  type Persona,
  type PersonaAddress,
  type PersonaField,
  type PersonaLocale,
  type PersonaRead,
  readPersona,
} from "./persona";
import { applyBuddyFolderPersona, buddyFolderInPlace } from "./persona-folder";

// `lazurio buddy persona [--apply] [--confirm]` (decision F64): Buddy's
// persona as it is, and, with `--apply`, what derives from it put in place.
// For Buddy GEN4 (plan LZD-0033, R3) that is his folder `~/Buddy`
// (persona-folder.ts): no Hermes, no gateway to restart, no T3 Code of his
// own. Buddy GEN3's derivations (SOUL.md, his gateway's acting sender, his
// stored prompts and his own T3 settings) are gone with him (plan LZD-0033
// R9); on any other Environment it does nothing (`not-gen4`). The Launchpad
// calls the same core from Začínáme and Nastavení → Buddy
// (`persona-save.ts`).

/** The persona as the Launchpad and the command show it. */
export type PersonaView = Readonly<{
  buddyName: string;
  address: PersonaAddress;
  user: Readonly<{ nominative: string; accusative: string; dative: string }>;
  tone?: string;
  confirmed: boolean;
  confirmedAt?: string;
  revision: string;
}>;

/** A refused member, as a reason names it: `user.dative` is
 * `invalid-user-dative`. */
type PersonaFieldName =
  | "schema-version"
  | "buddy-name"
  | "address"
  | "user-nominative"
  | "user-accusative"
  | "user-dative"
  | "tone";

export type BuddyPersonaReason =
  | "not-personal"
  /** The Environment's binding names no Buddy GEN4. */
  | "not-gen4"
  | "home-unknown"
  | "folder-unreadable"
  | "persona-missing"
  | "persona-unreadable"
  | `invalid-${PersonaFieldName}`
  /** The persona changed under a confirmation. */
  | "persona-changed"
  | "persona-busy"
  | "persona-unsafe"
  | "files-unwritable";

export const invalidReason = (
  field: PersonaField,
): `invalid-${PersonaFieldName}` =>
  `invalid-${field.replaceAll(".", "-").replaceAll("_", "-") as PersonaFieldName}`;

export type BuddyPersona = Readonly<{
  kind: "buddy-persona";
  /** Read: `in-place` or `outdated`. Applied: `applied` or `failed`.
   * Either: `unavailable` or `skipped`. */
  state:
    | "in-place"
    | "outdated"
    | "applied"
    | "waiting"
    | "failed"
    | "unavailable"
    | "skipped";
  reason?: BuddyPersonaReason;
  persona?: PersonaView;
  locale?: PersonaLocale;
}>;

export type BuddyPersonaEnvironment = Readonly<{
  /** The user's home. */
  tools: ToolsEnvironment;
  /** This process's environment. */
  env: Readonly<Record<string, string | undefined>>;
  /** Tests only: the clock of `confirmed_at`. */
  now?: (() => Date) | undefined;
}>;

const view = (persona: Persona, revision: string): PersonaView =>
  Object.freeze({
    buddyName: persona.buddyName,
    address: persona.address,
    user: persona.user,
    ...(persona.tone === undefined ? {} : { tone: persona.tone }),
    confirmed: persona.confirmedAt !== undefined,
    ...(persona.confirmedAt === undefined
      ? {}
      : { confirmedAt: persona.confirmedAt }),
    revision,
  });

const refused = (
  state: "unavailable" | "skipped" | "failed" | "waiting",
  reason: BuddyPersonaReason,
  persona?: PersonaView,
): BuddyPersona =>
  Object.freeze({
    kind: "buddy-persona",
    state,
    reason,
    ...(persona === undefined ? {} : { persona }),
  });

const unusable = (read: Exclude<PersonaRead, { state: "valid" }>) =>
  read.state === "absent"
    ? refused("unavailable", "persona-missing")
    : read.state === "invalid"
      ? refused("unavailable", invalidReason(read.field))
      : refused("unavailable", "persona-unreadable");

type Prepared =
  | Readonly<{ ready: true; persona: PersonaView }>
  | Readonly<{ ready: false; answer: BuddyPersona }>;

/** The persona as it is now: read, confirmed first with `confirm`, and one
 * the installer would take. */
async function prepare(
  environment: BuddyPersonaEnvironment,
  home: string,
  confirm: boolean,
): Promise<Prepared> {
  const not = (answer: BuddyPersona): Prepared =>
    Object.freeze({ ready: false, answer });
  let read = await readPersona(home);
  if (read.state !== "valid") return not(unusable(read));
  if (confirm) {
    const confirmed = await confirmPersona(
      home,
      environment.now === undefined ? {} : { now: environment.now },
    );
    if (confirmed.kind === "invalid")
      return not(refused("unavailable", invalidReason(confirmed.field)));
    if (confirmed.kind === "persona-changed")
      return not(refused("unavailable", "persona-changed"));
    if (confirmed.kind === "busy")
      return not(refused("unavailable", "persona-busy"));
    if (confirmed.kind === "unsafe")
      return not(refused("unavailable", "persona-unsafe"));
    read = await readPersona(home);
    if (read.state !== "valid") return not(unusable(read));
  }
  return Object.freeze({
    ready: true,
    persona: view(read.persona, read.revision),
  });
}

/** Buddy GEN4's persona and what derives from it, `~/Buddy`, on the user's
 * own Osobní Prostředí only: read, or with `apply` put in place; with
 * `confirm`, the person's confirmation of the names recorded first. A
 * refused folder keeps the names: what derives from them waits. */
export async function buddyPersona(
  environment: BuddyPersonaEnvironment,
  options: Readonly<{ folder: string; apply?: boolean; confirm?: boolean }>,
): Promise<BuddyPersona> {
  const home = environment.tools.home;
  if (!home || !isAbsolute(home)) return refused("unavailable", "home-unknown");
  let locale: PersonaLocale;
  try {
    const { preferences } = await readFolderState(
      join(options.folder, ".lazurio"),
    );
    if (preferences.machine?.kind !== "personal-vm")
      return refused("skipped", "not-personal");
    if (buddyGeneration(preferences.machine.entry) !== 4)
      return refused("skipped", "not-gen4");
    locale = preferences.profile.locale;
  } catch {
    return refused("unavailable", "folder-unreadable");
  }
  const ready = await prepare(environment, home, options.confirm === true);
  if (!ready.ready) return ready.answer;
  const answer = (state: "in-place" | "outdated" | "applied") =>
    Object.freeze({
      kind: "buddy-persona" as const,
      state,
      persona: ready.persona,
      locale,
    });
  try {
    if (options.apply !== true)
      return answer(
        (await buddyFolderInPlace(options.folder)) ? "in-place" : "outdated",
      );
    if ((await applyBuddyFolderPersona(options.folder)) !== undefined)
      return refused("failed", "files-unwritable", ready.persona);
    return answer("applied");
  } catch {
    return refused("failed", "files-unwritable", ready.persona);
  }
}
