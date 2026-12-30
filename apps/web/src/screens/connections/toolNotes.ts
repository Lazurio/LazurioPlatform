import { Atom } from "effect/reactivity";
import { keep, kept } from "~/host/tab";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { keptNotes, type NoteForm, parseNotes } from "./toolNote";

// The person's notes on tools as they are being written, by the tool. The
// texts stay in the tab until they are saved (`saveNote`, inPlace.ts).

const storageKey = "lazurio.connections.notes";

export const notesAtom = Atom.make<Readonly<Record<string, NoteForm>>>(
  parseNotes(kept(storageKey)),
).pipe(Atom.keepAlive, Atom.withLabel("connections:notes"));

export function changeNote(tool: string, change: Partial<NoteForm>) {
  const forms = appAtomRegistry.get(notesAtom);
  const next = { ...forms, [tool]: { ...forms[tool], ...change } };
  appAtomRegistry.set(notesAtom, next);
  keep(storageKey, keptNotes(next));
}

export const heldNote = (tool: string): string | undefined =>
  appAtomRegistry.get(notesAtom)[tool]?.held;
