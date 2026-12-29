import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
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

/** What a section shows of one reading: it waits for the first answer and
 * keeps the last one while it reads again. `stale` says that reading again
 * failed: the value is the last one known, not what holds now. `asking` says
 * that it is being read again. */
export type Reading<A> = Readonly<
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | {
      state: "read";
      value: A;
      stale: boolean;
      asking: boolean;
      retry: () => void;
    }
>;

export function readingOf<A>(
  result: AsyncResult.AsyncResult<A, unknown>,
  retry: () => void,
): Reading<A> {
  const value = AsyncResult.value(result);
  // A failure stays one while it is tried again.
  const failed = AsyncResult.isFailure(result);
  if (Option.isSome(value))
    return {
      state: "read",
      value: value.value,
      stale: failed,
      asking: result.waiting,
      retry,
    };
  return failed && !result.waiting
    ? { state: "failed", retry }
    : { state: "loading" };
}

export const useReading = <A>(
  atom: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
): Reading<A> => readingOf(useAtomValue(atom), useAtomRefresh(atom));

/** The same reading with another view of its value. */
export const viewed = <A, B>(
  reading: Reading<A>,
  view: (value: A) => B,
): Reading<B> =>
  reading.state === "read"
    ? { ...reading, value: view(reading.value) }
    : reading;

/** Two readings as one: both, or what the first missing one says. */
export function together<A, B>(
  first: Reading<A>,
  second: Reading<B>,
): Reading<readonly [A, B]> {
  if (first.state !== "read") return first;
  if (second.state !== "read") return second;
  return {
    state: "read",
    value: [first.value, second.value],
    stale: first.stale || second.stale,
    asking: first.asking || second.asking,
    retry: () => {
      first.retry();
      second.retry();
    },
  };
}

/** Reads it anew and waits for the answer: after a save, what is shown is
 * what is saved. Whether it was read, and what was read last; a failure keeps
 * the value before. */
export async function readAgain<A>(
  atom: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
): Promise<Readonly<{ read: boolean; last: A | undefined }>> {
  appAtomRegistry.refresh(atom);
  const answer = await Effect.runPromiseExit(
    AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }),
  );
  return {
    read: Exit.isSuccess(answer),
    last: Option.getOrUndefined(AsyncResult.value(appAtomRegistry.get(atom))),
  };
}
