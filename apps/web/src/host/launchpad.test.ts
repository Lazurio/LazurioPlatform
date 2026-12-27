import { afterEach, beforeEach, expect, jest, spyOn, test } from "bun:test";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { askLaunchpad, launchpadAtom } from "./launchpad";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test("a read nobody answers ends, and can be asked again", async () => {
  const signals: AbortSignal[] = [];
  const atom = launchpadAtom("test", (signal) => {
    signals.push(signal);
    return signals.length === 1
      ? new Promise<string>(() => {})
      : Promise.resolve("answered");
  });
  const registry = AtomRegistry.make();
  const release = registry.mount(atom);
  const settled = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    return registry.get(atom);
  };

  jest.advanceTimersByTime(59_000);
  expect((await settled()).waiting).toBe(true);
  jest.advanceTimersByTime(1_000);
  const ended = await settled();
  expect(AsyncResult.isFailure(ended)).toBe(true);
  expect(ended.waiting).toBe(false);
  expect(signals[0]?.aborted).toBe(true);

  registry.refresh(atom);
  const again = await settled();
  expect(AsyncResult.isSuccess(again) && again.value).toBe("answered");
  release();
});

test("a change nobody answers ends", async () => {
  // Fake timers do not move the browser's own limit of a signal.
  const limit = new AbortController();
  const timeout = spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  const asked = spyOn(globalThis, "fetch").mockImplementation(
    ((_path: string, { signal }: RequestInit) =>
      new Promise((_, reject) =>
        signal?.addEventListener("abort", () => reject(signal.reason)),
      )) as unknown as typeof fetch,
  );
  const change = askLaunchpad("/api/theme/set", { method: "POST" });
  expect(timeout).toHaveBeenCalledWith(60_000);
  limit.abort(new DOMException("Too late", "TimeoutError"));
  await expect(change).rejects.toThrow("Too late");
  asked.mockRestore();
  timeout.mockRestore();
});
