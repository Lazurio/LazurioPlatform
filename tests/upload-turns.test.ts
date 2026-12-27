import { expect, test } from "bun:test";
import {
  nextUpload,
  uploadBytesAtOnce,
  uploadsAtOnce,
} from "../src/launchpad/upload-turns";

const file = (name: string, size = 1) => ({ file: { name, size } });

/** The names under way after each upload that ends, the oldest first. */
function turns(files: readonly ReturnType<typeof file>[]) {
  const queued = [...files];
  const underWay: ReturnType<typeof file>[] = [];
  const seen: string[][] = [];
  do {
    for (;;) {
      const next = nextUpload(queued, underWay);
      if (next === undefined) break;
      queued.splice(queued.indexOf(next), 1);
      underWay.push(next);
    }
    seen.push(underWay.map((each) => each.file.name));
    underWay.shift();
  } while (underWay.length > 0 || queued.length > 0);
  return seen;
}

test("small files go a few at a time, in the order they were chosen", () => {
  const names = Array.from({ length: 6 }, (_, index) => `${index}`);
  expect(turns(names.map((name) => file(name)))).toEqual([
    ["0", "1", "2", "3"],
    ["1", "2", "3", "4"],
    ["2", "3", "4", "5"],
    ["3", "4", "5"],
    ["4", "5"],
    ["5"],
  ]);
  expect(uploadsAtOnce).toBe(4);
});

test("a large file goes alone, and nothing overtakes it", () => {
  const large = uploadBytesAtOnce + 1;
  expect(
    turns([file("a"), file("large", large), file("b"), file("larger", large)]),
  ).toEqual([["a"], ["large"], ["b"], ["larger"]]);
  // Together they may fill what one line carries, not more.
  const third = Math.floor(uploadBytesAtOnce / 3);
  expect(turns([1, 2, 3, 4].map((each) => file(`${each}`, third)))[0]).toEqual([
    "1",
    "2",
    "3",
  ]);
});

test("files of one name go one after another, others go on", () => {
  expect(
    turns([file("a"), file("a"), file("b"), file("A"), file("c")]),
  ).toEqual([["a", "b", "c"], ["b", "c", "a"], ["c", "a"], ["a"], ["A"]]);
  // The same name typed on a Mac and elsewhere.
  expect(
    nextUpload([file("pri\u0301loha")], [file("p\u0159\u00edloha")]),
  ).toBeDefined();
  expect(
    nextUpload([file("pr\u030ci\u0301loha")], [file("p\u0159\u00edloha")]),
  ).toBeUndefined();
});

test("empty files count as files, and nothing queued begins nothing", () => {
  const empty = Array.from({ length: 5 }, (_, index) => file(`${index}`, 0));
  expect(turns(empty)[0]).toHaveLength(uploadsAtOnce);
  expect(nextUpload([], [])).toBeUndefined();
});
