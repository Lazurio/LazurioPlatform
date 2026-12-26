import { useAtomSet, useAtomValue } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import { useCallback, useState } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { type Draft, type Refusal, refusal } from "./agentsView";
import { profileAtom } from "./profileAtoms";
import { ask } from "./readings";

/** What the last save of a section said, and beside which control. */
export type Said = Readonly<{ at: string; refused: Refusal | null }>;

/** Saves one change of the profile at a time and reads the profile again
 * after each, saved or refused: what is shown afterwards is what is saved. */
export function useSaving() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const save = useCallback(
    async (at: string, path: string, body: unknown): Promise<boolean> => {
      setBusy(true);
      setSaid(null);
      const refused = refusal(await ask(path, { body }).catch(() => null));
      appAtomRegistry.refresh(profileAtom);
      await Effect.runPromiseExit(
        AtomRegistry.getResult(appAtomRegistry, profileAtom, {
          suspendOnWaiting: true,
        }),
      );
      setSaid({ at, refused });
      setBusy(false);
      return refused === null;
    },
    [],
  );
  return { busy, said, save };
}

export type Saving = ReturnType<typeof useSaving>;

// What the person is writing stays while they look at another section.
const draftsAtom = Atom.make<Readonly<Record<string, Draft | undefined>>>(
  {},
).pipe(Atom.keepAlive, Atom.withLabel("settings:drafts"));

export function useDraft(name: string) {
  const draft = useAtomValue(draftsAtom)[name];
  const set = useAtomSet(draftsAtom);
  const setDraft = useCallback(
    (next: Draft | undefined) => set((all) => ({ ...all, [name]: next })),
    [set, name],
  );
  return [draft, setDraft] as const;
}
