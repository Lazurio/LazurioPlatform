import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import { askLaunchpad } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";

/** One answer of the Launchpad's API. */
export type Answer = Readonly<{ ok: boolean; status: number; value: unknown }>;

/** Asks one route of the Launchpad's API: a `body` makes it a POST. */
export async function ask(
  path: string,
  options: Readonly<{ body?: unknown; signal?: AbortSignal }> = {},
): Promise<Answer> {
  const response = await askLaunchpad(path, {
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(options.body),
        }),
  });
  return {
    ok: response.ok,
    status: response.status,
    value: await response.json().catch(() => null),
  };
}

/** What a parser took of an answer; an answer it does not know is a failed
 * reading, never an empty one. */
export function taken<A>(value: A | null): A {
  if (value === null) throw new Error("Unknown answer");
  return value;
}

/** What a section shows of one reading: it waits for the first answer, keeps
 * the last one while it reads again, and says a failure only where there is
 * none to show. */
export type Reading<A> = Readonly<
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "read"; value: A; retry: () => void }
>;

export function useReading<A>(
  atom: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
): Reading<A> {
  const result = useAtomValue(atom);
  const retry = useAtomRefresh(atom);
  const value = AsyncResult.value(result);
  if (Option.isSome(value)) return { state: "read", value: value.value, retry };
  return AsyncResult.isFailure(result) && !result.waiting
    ? { state: "failed", retry }
    : { state: "loading" };
}

/** Reads it anew and waits for the answer: after a save, what is shown is
 * what is saved. A reading that fails keeps the one before. */
export async function readAgain<A>(
  atom: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
): Promise<void> {
  appAtomRegistry.refresh(atom);
  await Effect.runPromiseExit(
    AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }),
  );
}
