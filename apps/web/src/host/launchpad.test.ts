import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { launchpadAtom } from "./launchpad";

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
