import { expect, test } from "bun:test";
import {
  forgetStarted,
  noMemory,
  parseMemory,
  quietForMs,
  readMemory,
  rememberClosed,
  rememberLater,
  rememberStarted,
  startedForMs,
} from "../src/launchpad/update-notice";

function preferences() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

const now = Date.parse("2026-12-08T19:00:00.000Z");

test("Later quiets one version for a day, across reloads, then it speaks again", () => {
  const stored = preferences();
  rememberLater(() => stored, "0.1.39-rc.12", now);
  // A reload reads the same memory.
  expect(readMemory(() => stored, now + 60_000).later).toEqual({
    version: "0.1.39-rc.12",
    until: now + quietForMs,
  });
  // Never for good: a day later it is gone.
  expect(readMemory(() => stored, now + quietForMs).later).toBeNull();
});

test("a started update is remembered until it lands or a day passes", () => {
  const stored = preferences();
  rememberClosed(() => stored, "failed:0.1.39:activation-failed", now);
  rememberStarted(() => stored, "0.1.38", "0.1.39", now);
  const memory = readMemory(() => stored, now + 1000);
  expect(memory.started).toEqual({ from: "0.1.38", to: "0.1.39", at: now });
  // A new click is a new attempt: the closed failure no longer applies.
  expect(memory.closed).toBeNull();
  expect(readMemory(() => stored, now + startedForMs).started).toBeNull();
  forgetStarted(() => stored, now);
  expect(readMemory(() => stored, now)).toEqual(noMemory);
  // Nothing remembered, nothing stored.
  expect(stored.values.size).toBe(0);
});

test("the notice's old key is cleared on the first write", () => {
  const stored = preferences();
  stored.setItem("lazurio.apps.update-notice", "0.1.38");
  rememberLater(() => stored, "0.1.39", now);
  expect(stored.values.has("lazurio.apps.update-notice")).toBe(false);
});

test("malformed or blocked storage is no memory and never throws", () => {
  for (const raw of [
    "",
    "null",
    "[]",
    "{",
    '{"later":{"version":1,"until":"x"}}',
    '{"started":{"from":"a","to":"b","at":99999999999999}}',
  ])
    expect(parseMemory(raw, now)).toEqual(noMemory);
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  expect(readMemory(blocked, now)).toEqual(noMemory);
  expect(() => rememberLater(blocked, "0.1.39", now)).not.toThrow();
  expect(() => rememberStarted(blocked, "a", "b", now)).not.toThrow();
});
