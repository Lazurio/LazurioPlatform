import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { keep, kept } from "~/host/tab";
import { appAtomRegistry } from "~/rpc/atomRegistry";

const keptAtom = Atom.family((key: string) =>
  Atom.make(kept(key) ?? "").pipe(Atom.keepAlive, Atom.withLabel(key)),
);

/** What the person is writing, for as long as this tab is open: over the way
 * back, leaving and a reload. */
export function useKept(name: string) {
  const key = `lazurio.apps.${name}`;
  const atom = keptAtom(key);
  return [
    useAtomValue(atom),
    (next: string) => {
      appAtomRegistry.set(atom, next);
      keep(key, next === "" ? null : next);
    },
  ] as const;
}
