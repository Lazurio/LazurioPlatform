import { expect, test } from "bun:test";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { readingOf, together } from "./readings";

const retry = () => {};
const failed = AsyncResult.fail("no");
const read = AsyncResult.success("a");
const readBefore = AsyncResult.failWithPrevious("no", {
  previous: Option.some(read),
});

test("a value whose last reading failed is still there, and says so", () => {
  expect(readingOf(AsyncResult.initial(true), retry).state).toBe("loading");
  expect(readingOf(failed, retry).state).toBe("failed");
  expect(readingOf(read, retry)).toMatchObject({
    value: "a",
    stale: false,
    asking: false,
  });
  expect(readingOf(readBefore, retry)).toMatchObject({
    state: "read",
    value: "a",
    stale: true,
    asking: false,
  });
  // Tried again: until the answer it holds no more than before.
  expect(readingOf(AsyncResult.waiting(readBefore), retry)).toMatchObject({
    stale: true,
    asking: true,
  });
  expect(readingOf(AsyncResult.waiting(read), retry)).toMatchObject({
    stale: false,
    asking: true,
  });
});

test("two readings are one only once both were read", () => {
  const ok = readingOf(read, retry);
  expect(together(ok, readingOf(failed, retry)).state).toBe("failed");
  expect(together(ok, readingOf(readBefore, retry))).toMatchObject({
    value: ["a", "a"],
    stale: true,
    asking: false,
  });
});
