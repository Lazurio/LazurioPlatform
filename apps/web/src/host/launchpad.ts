import { sessionRefused } from "@lazurio/platform/shell/account";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { leaveToHost } from "./host";

// How every screen talks to the Launchpad, which serves it on its own origin.

/** How long a screen waits for an answer. The slowest honest one, of all the
 * sources of the connections in turn, comes sooner. */
const answerMs = 60_000;

/** Whether the gateway turned the request away: the sign-in ended, or the
 * person may no longer enter. The Launchpad says a refusal of its own, of
 * one step, in JSON. */
const turnedAway = (response: Response): boolean =>
  sessionRefused(response) ||
  (response.status === 403 &&
    response.headers.get("content-type")?.startsWith("application/json") !==
      true);

/** Asks the Launchpad. A change without an answer fails after a minute; what
 * came of it is then read, never guessed. Where the gateway turned the person
 * away the answer never comes: Chat covers the frame and starts the screen
 * again after the sign-in. */
export async function askLaunchpad(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const response = await fetch(path, {
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(answerMs),
    ...init,
  });
  if (!turnedAway(response)) return response;
  leaveToHost();
  return new Promise(() => {});
}

/** A read of the Launchpad for an atom. Without an answer it fails after a
 * minute too, so that the person can ask again. */
export const reading = <A>(read: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: read, catch: (cause) => cause }).pipe(
    Effect.timeout(answerMs),
  );

/** When a step page last changed something, in the storage it shares with
 * the screen in Chat. */
export const changedKey = "lazurio:changed";

/** Says to the screens in Chat that a step changed something: each reads
 * again what it shows, however soon the person comes back. */
export function sayChanged(): void {
  try {
    localStorage.setItem(changedKey, String(Date.now()));
  } catch {
    // The screen reads again when the person comes back to it.
  }
}

const changedAtom = Atom.make((get) => {
  if (typeof window === "undefined") return 0;
  let changes = 0;
  const heard = (event: StorageEvent) => {
    if (event.key === changedKey) get.setSelf(++changes);
  };
  window.addEventListener("storage", heard);
  get.addFinalizer(() => window.removeEventListener("storage", heard));
  return changes;
}).pipe(Atom.withLabel("launchpad:changed"));

const anewAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("launchpad:anew"),
);

/** Reads again all that is shown here, also what is still being asked: the
 * Launchpad that was asked is gone, and another one answers now. */
export const readAnew = (): void =>
  appAtomRegistry.update(anewAtom, (times) => times + 1);

/** What the Launchpad says, as it was last read. Whoever shows it again sees
 * that at once while it is read anew; so does the person who comes back to
 * the window, from another tab where they signed in or from work an agent
 * did meanwhile, or as soon as a step says it changed something. */
export const launchpadAtom = <A>(
  label: string,
  read: (signal: AbortSignal) => Promise<A>,
) =>
  Atom.make((get) => {
    get(changedAtom);
    get(anewAtom);
    return reading(read);
  }).pipe(
    Atom.setIdleTTL("5 minutes"),
    Atom.swr({
      staleTime: "2 seconds",
      revalidateOnMount: true,
      revalidateOnFocus: true,
      focusSignal: Atom.windowFocusSignal,
    }),
    Atom.withLabel(label),
  );
