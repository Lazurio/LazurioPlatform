import type { messages } from "@lazurio/platform/launchpad/messages";
import {
  currentNotes,
  nextNotes,
  nextSelection,
  noteDraftView,
  parseToolsOverview,
  type ToolChangeOutcome,
  takesNote,
  toolChangeOutcome,
} from "@lazurio/platform/launchpad/tools-view";
import type { ToolOverview } from "@lazurio/platform/tools/overview";
import { type Draft, written } from "../settings/formsView";

// Pure rules of the person's note on a tool for agents: a text written over
// the saved one, and the request that saves it. What a note may be is the
// Launchpad's own rule (`noteDraftView`).

type Copy = ReturnType<typeof messages>;

/** The note as the Launchpad had it at a revision of the Folder; an empty
 * text is no note. */
export type Known = Readonly<{ note: string; revision: number }>;

/** What a save came to. */
export type Said = Readonly<{
  /** The note it saved, and the one before it. */
  note: string;
  before: string;
  undo: boolean;
  /** What the Launchpad answered; "unsent" where it was not even asked. */
  answer: unknown;
}>;

/** What there is of the note of one tool besides what was read. */
export type NoteForm = Readonly<{
  draft?: Draft | undefined;
  /** The note a switch-off here took away: it comes back with the tool. */
  held?: string | undefined;
  /** Newer than what was read, until a reading of that revision comes. */
  known?: Known | undefined;
  said?: Said | undefined;
}>;

/** The note that is saved, as far as it is known. */
export const savedNote = (
  tool: ToolOverview,
  revision: number,
  known: Known | undefined,
): string =>
  known !== undefined && known.revision > revision
    ? known.note
    : (tool.note ?? "");

export type NoteView = Readonly<{
  text: string;
  /** The text as it would be saved. */
  note: string;
  count: string;
  problem: string | null;
  /** Whether saving would change something. */
  dirty: boolean;
  /** The saved note changed since the person began to write. */
  conflict: boolean;
  savable: boolean;
}>;

/** What the field shows. An emptied field is saved too: it removes the
 * note. */
export function noteView(
  saved: string,
  draft: Draft | undefined,
  copy: Copy,
): NoteView {
  const { text, conflict } = written(saved, draft);
  const { note, count, problem } = noteDraftView(text, saved, copy);
  const dirty = note !== saved;
  return {
    text,
    note,
    count,
    problem,
    dirty,
    conflict: dirty && conflict,
    savable: dirty && !conflict && problem === null,
  };
}

export type NoteSaid =
  | Readonly<{ kind: "saved"; undo: boolean; outcome: ToolChangeOutcome }>
  | Readonly<{ kind: "refused"; outcome: ToolChangeOutcome }>
  | Readonly<{ kind: "unsent" }>
  | Readonly<{ kind: "unsaved" }>;

/** What there is to say under the field. A save goes for done while its note
 * is the saved one, also where its answer was lost and only reading again
 * told; a refusal holds until the person changes the text. */
export function noteSaid(
  said: Said | undefined,
  saved: string,
  { note, dirty, conflict }: NoteView,
  name: string,
  copy: Copy,
): NoteSaid | null {
  if (conflict) return null;
  const unsaved = dirty ? ({ kind: "unsaved" } as const) : null;
  if (said === undefined || (dirty && note !== said.note)) return unsaved;
  const outcome = (answer: unknown) =>
    toolChangeOutcome(
      answer,
      {
        name,
        installed: true,
        action: said.undo
          ? "undo"
          : said.note === ""
            ? "note-clear"
            : "note-save",
      },
      copy,
    );
  if (saved === said.note)
    return {
      kind: "saved",
      undo: said.before !== said.note,
      outcome: outcome({ kind: "updated", revision: 1 }),
    };
  if (said.answer === "unsent") return { kind: "unsent" };
  const answered = outcome(said.answer);
  // Saved, and changed elsewhere since.
  if (answered.kind === "updated") return unsaved;
  return { kind: "refused", outcome: answered };
}

export type NoteChange =
  /** The tools could not be read. */
  | Readonly<{ kind: "unread" }>
  /** Another note is saved than the person saw, or agents no longer use the
   * tool: nothing is replaced. */
  | Readonly<{ kind: "changed" | "same"; known: Known }>
  | Readonly<{
      kind: "send";
      request: Readonly<{
        expectedRevision: number;
        tools: readonly string[];
        notes: Readonly<Record<string, string>>;
      }>;
    }>;

/** What saves the note over the one the person saw (`base`): every tool and
 * every note as they are now, with this one changed. */
export function noteChange(
  reading: unknown,
  name: string,
  base: string,
  note: string,
): NoteChange {
  const overview = parseToolsOverview(reading);
  const tool = overview?.tools.find((each) => each.name === name);
  if (overview === null || tool === undefined) return { kind: "unread" };
  const now = tool.note ?? "";
  const known = { note: now, revision: overview.revision };
  if (!takesNote(tool)) return { kind: "changed", known };
  if (now === note) return { kind: "same", known };
  if (now !== base) return { kind: "changed", known };
  return {
    kind: "send",
    request: {
      expectedRevision: overview.revision,
      // A required tool is not among the chosen ones.
      tools: nextSelection(overview.tools, name, tool.tier !== "required"),
      notes: nextNotes(overview.tools, name, note === "" ? undefined : note),
    },
  };
}

/** The note a reading has on the tool. */
export const recordedNote = (
  reading: unknown,
  name: string,
): string | undefined =>
  currentNotes(parseToolsOverview(reading)?.tools ?? [])[name];

/** What a page before this one left in the tab; anything else is none. */
export function parseNotes(stored: string | null): Record<string, NoteForm> {
  const forms: Record<string, NoteForm> = {};
  try {
    const read: unknown = JSON.parse(stored ?? "{}");
    if (typeof read !== "object" || read === null) return forms;
    for (const [name, form] of Object.entries(read)) {
      const { draft, held } = form ?? {};
      forms[name] = {
        ...(typeof draft?.base === "string" && typeof draft.text === "string"
          ? { draft: { base: draft.base, text: draft.text } }
          : {}),
        ...(typeof held === "string" ? { held } : {}),
      };
    }
  } catch {}
  return forms;
}

/** What of them the tab keeps; null for nothing. */
export function keptNotes(
  forms: Readonly<Record<string, NoteForm>>,
): string | null {
  const kept = Object.entries(forms).flatMap(([name, { draft, held }]) =>
    draft === undefined && held === undefined ? [] : [[name, { draft, held }]],
  );
  return kept.length === 0 ? null : JSON.stringify(Object.fromEntries(kept));
}
