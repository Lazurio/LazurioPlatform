import { expect, test } from "bun:test";
import {
  type OwnInstructionsView,
  reconcileOwnInstructions,
} from "@lazurio/platform/launchpad/own-instructions-view";
import {
  answered,
  edited,
  parseDrafts,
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
          // Written over `base`, while `meanwhile` was read, or not yet.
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

test("a frame that knows an older saved text leaves the draft as it is", () => {
  // Written over "answer", which this frame has not read yet.
  const draft = { base: "answer", text: "write" };
  expect(written("write", draft)).toMatchObject({ text: "write" });
  expect(written("write", { ...draft, text: "write a" })).toMatchObject({
    text: "write a",
    base: "answer",
  });
  expect(written("answer", draft)).toEqual({
    ...draft,
    dirty: true,
    conflict: false,
  });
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
