import { expect, test } from "bun:test";
import {
  type OwnInstructionsView,
  reconcileOwnInstructions,
} from "@lazurio/platform/launchpad/own-instructions-view";
import {
  answered,
  edited,
  parseDrafts,
  saidOf,
  savedValue,
  written,
} from "./formsView";

test("a draft stays over what is saved, and says when that changed meanwhile", () => {
  expect(written("a", undefined)).toEqual({
    text: "a",
    base: "a",
    dirty: false,
    conflict: false,
  });
  expect(written("a", { base: "a", text: "b" })).toEqual({
    text: "b",
    base: "a",
    dirty: true,
    conflict: false,
  });
  // An agent saved another text while the person was writing.
  expect(written("c", { base: "a", text: "b" })).toEqual({
    text: "b",
    base: "a",
    dirty: true,
    conflict: true,
  });
});

test("a draft meets the saved text by the rule of the Launchpad's own form", () => {
  const view = (text: string): OwnInstructionsView => ({
    allowed: true,
    ofOrganization: false,
    text,
    bytes: text.length,
    maxBytes: 4096,
  });
  const texts = ["", "a", "b", "c"];
  for (const base of texts)
    for (const meanwhile of texts)
      for (const text of texts)
        for (const saved of texts) {
          // Written over `base`, while `meanwhile` was read.
          const theirs = reconcileOwnInstructions(view(saved), {
            saved: view(meanwhile),
            text,
            conflict: meanwhile === base ? null : { base },
          });
          const before = {
            text: "written",
            base,
            dirty: true,
            conflict: meanwhile !== base,
          };
          const ours = written(saved, edited(before, text));
          expect([ours.text, ours.conflict]).toEqual([
            theirs.text,
            theirs.conflict !== null,
          ]);
        }
});

test("of a text that was saved only the one that left is dropped", () => {
  const sent = { sending: "c", draft: { base: "a", text: "c" } };
  expect(answered(sent, null, undefined).draft).toBeUndefined();
  // Another one was written meanwhile: it goes on from the one now saved.
  const newer = { sending: "c", draft: { base: "a", text: "d" } };
  expect(answered(newer, null, undefined).draft).toEqual({
    base: "c",
    text: "d",
  });
  // Refused: the text stays, against what it was started from.
  const refused = answered(sent, { why: "failed" }, undefined);
  expect(refused.draft).toEqual({ base: "a", text: "c" });
  expect(refused.sending).toBeUndefined();
  expect(refused.said).toEqual({ value: "c", refused: { why: "failed" } });
});

test("a save goes for done only while its value is the saved one", () => {
  const said = { value: "c", refused: null };
  expect(saidOf(undefined, "c")).toBeNull();
  expect(saidOf(said, "c")).toBe("saved");
  // Another text is saved by now, or the person writes on.
  expect(saidOf(said, "d")).toBeNull();
  expect(saidOf(said, null)).toBeNull();
  // Nobody knows what came of it before it is read again.
  const lost = { value: "c", refused: { why: "failed" } } as const;
  expect(saidOf(lost, "c")).toBe("saved");
  expect(saidOf(lost, null)).toEqual({ why: "failed" });
  // The Launchpad said no; what it said holds.
  const refused = { value: "c", refused: { why: "stale" } } as const;
  expect(saidOf(refused, "c")).toEqual({ why: "stale" });
});

test("what the Launchpad took is the saved text until something newer is read", () => {
  const before = { revision: 1 };
  const form = answered(
    { sending: "c", draft: { base: "a", text: "c" } },
    null,
    before,
  );
  expect(savedValue(form, before, "a")).toBe("c");
  expect(savedValue(form, { revision: 3 }, "e")).toBe("e");
  expect(savedValue(undefined, before, "a")).toBe("a");
});

test("only drafts in their own shape are taken from the browser", () => {
  const draft = { base: "a", text: "b" };
  expect(parseDrafts(JSON.stringify({ own: draft }))).toEqual({ own: draft });
  expect(
    parseDrafts(
      JSON.stringify({ own: draft, no: null, half: { base: "a" }, n: 7 }),
    ),
  ).toEqual({ own: draft });
  for (const wrong of [null, "", "{", "null", "7", "[]", '"x"'])
    expect(parseDrafts(wrong)).toEqual({});
});
