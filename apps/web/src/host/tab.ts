import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";

// What a screen keeps in its tab. The frame ends with every way to another
// part of Chat; this stays until the tab is closed.

/** What the tab keeps under this key; null where it keeps nothing. */
export function kept(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Whether the browser kept the last change. */
export const keepsAtom = Atom.make(true).pipe(
  Atom.keepAlive,
  Atom.withLabel("tab:keeps"),
);

/** Keeps it for the next visit, null nothing. */
export function keep(key: string, value: string | null) {
  let keeps = true;
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    keeps = false;
  }
  appAtomRegistry.set(keepsAtom, keeps);
}
