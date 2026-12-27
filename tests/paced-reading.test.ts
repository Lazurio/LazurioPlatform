import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { pacedReading, readingRestMs } from "../src/launchpad/paced-reading";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

function folder() {
  const it = { reads: 0, slow: false };
  const stored = pacedReading({
    read: () => {
      it.reads += 1;
    },
    reading: () => it.slow,
  });
  return { it, stored };
}

test("many files stored one after another are read at once, then once in a rest, and after the last one", () => {
  const { it, stored } = folder();
  // A file every 100 ms for ten seconds.
  for (let file = 1; file < 100; file += 1) {
    stored(true);
    if (file === 1) expect(it.reads).toBe(1);
    jest.advanceTimersByTime(100);
  }
  expect(it.reads).toBe(1 + Math.floor(9_900 / readingRestMs));
  stored(false);
  expect(it.reads).toBe(6);
  // Nothing new: nothing more is read.
  jest.advanceTimersByTime(60_000);
  expect(it.reads).toBe(6);
});

test("one file, or two with a pause, are each read at once", () => {
  const { it, stored } = folder();
  stored(false);
  expect(it.reads).toBe(1);
  stored(false);
  expect(it.reads).toBe(2);
});

test("a slow reading is not overtaken by another one, except after the last file", () => {
  const { it, stored } = folder();
  stored(true);
  it.slow = true;
  stored(true);
  jest.advanceTimersByTime(5 * readingRestMs);
  expect(it.reads).toBe(1);
  it.slow = false;
  jest.advanceTimersByTime(readingRestMs);
  expect(it.reads).toBe(2);
  it.slow = true;
  stored(false);
  expect(it.reads).toBe(3);
});

test("a stored file is read also when the ones after it never say so", () => {
  const { it, stored } = folder();
  stored(true);
  stored(true);
  expect(it.reads).toBe(1);
  jest.advanceTimersByTime(readingRestMs);
  expect(it.reads).toBe(2);
});
