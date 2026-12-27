import { sessionRefused } from "@lazurio/platform/shell/account";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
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

/** What the Launchpad says, as it was last read. Whoever shows it again sees
 * that at once while it is read anew; so does the person who comes back to
 * the window, from another tab where they signed in or from work an agent
 * did meanwhile. */
export const launchpadAtom = <A>(
  label: string,
  read: (signal: AbortSignal) => Promise<A>,
) =>
  Atom.make(reading(read)).pipe(
    Atom.setIdleTTL("5 minutes"),
    Atom.swr({
      staleTime: "2 seconds",
      revalidateOnMount: true,
      revalidateOnFocus: true,
      focusSignal: Atom.windowFocusSignal,
    }),
    Atom.withLabel(label),
  );
