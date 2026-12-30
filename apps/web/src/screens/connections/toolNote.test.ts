import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import type { ToolOverview } from "@lazurio/platform/tools/overview";
import {
  keptNotes,
  noteChange,
  noteSaid,
  noteView,
  parseNotes,
  type Said,
  savedNote,
} from "./toolNote";

const copy = messages("en", "work");
const tool = (
  name: string,
  more: Partial<ToolOverview> = {},
): ToolOverview => ({
  name,
  command: name,
  tier: "optional",
  setup: "launchpad",
  enabled: true,
  offered: true,
  purpose: "",
  usage: "",
  source: "",
  installed: true,
  prompt: "",
  ...more,
});
const reading = (...tools: ToolOverview[]) => ({
  kind: "tools-status",
  revision: 7,
  locale: "en",
  sharedEnvironment: false,
  hosted: true,
  tools,
  mcpPrompt: "",
});
const others = [
  tool("gh", { tier: "required", note: "Ours" }),
  tool("composio", { note: "Mail" }),
];

test("a saved note leaves the choice of tools and the notes on the others as they are", () => {
  const change = (name: string, base: string, note: string) =>
    noteChange(
      reading(...others, tool("wacli"), tool("gogcli", { enabled: false })),
      name,
      base,
      note,
    );
  expect(change("wacli", "", "Family")).toEqual({
    kind: "send",
    request: {
      expectedRevision: 7,
      tools: ["composio", "wacli"],
      notes: { composio: "Mail", gh: "Ours", wacli: "Family" },
    },
  });
  // A required tool is not among the chosen ones, its note is.
  expect(change("gh", "Ours", "")).toEqual({
    kind: "send",
    request: {
      expectedRevision: 7,
      tools: ["composio", "wacli"],
      notes: { composio: "Mail" },
    },
  });
});

test("nothing is sent over a note the person has not seen, or over an unknown one", () => {
  const over = (base: string, note: string, more: Partial<ToolOverview> = {}) =>
    noteChange(reading(tool("wacli", more)), "wacli", base, note);
  expect(over("Old", "Mine", { note: "Theirs" })).toEqual({
    kind: "changed",
    known: { note: "Theirs", revision: 7 },
  });
  expect(over("Old", "Mine", { note: "Mine" }).kind).toBe("same");
  expect(over("", "Mine", { enabled: false }).kind).toBe("changed");
  expect(noteChange(null, "wacli", "", "Mine").kind).toBe("unread");
});

test("what a save told holds until a reading of that revision", () => {
  const read = tool("wacli", { note: "Old" });
  const known = { note: "New", revision: 8 };
  expect(savedNote(read, 7, undefined)).toBe("Old");
  expect(savedNote(read, 7, known)).toBe("New");
  expect(savedNote(read, 8, known)).toBe("Old");
});

test("a draft is saved once it says something else and keeps the rules of a note", () => {
  const view = (saved: string, text: string, base = saved) =>
    noteView(saved, { base, text }, copy);
  expect(noteView("Old", undefined, copy)).toMatchObject({
    text: "Old",
    dirty: false,
    savable: false,
  });
  expect(view("", "New")).toMatchObject({ dirty: true, savable: true });
  // Spaces around it are no change, but stay in the field.
  expect(view("Old", "Old ")).toMatchObject({ text: "Old ", dirty: false });
  expect(view("Old", "")).toMatchObject({ note: "", savable: true });
  for (const text of ["x".repeat(601), `${"a\n".repeat(7)}a`, "a\u202eb"]) {
    const { problem, savable } = view("", text);
    expect([typeof problem, savable]).toEqual(["string", false]);
  }
  expect(view("Theirs", "Mine", "Old")).toMatchObject({
    text: "Mine",
    conflict: true,
    savable: false,
  });
  expect(view("Mine", "Mine", "Old")).toMatchObject({ conflict: false });
});

test("a save is said by what is saved, not by its answer alone", () => {
  const saying = (saved: string, said: Partial<Said>, text?: string) =>
    noteSaid(
      { note: "New", before: "Old", undo: false, answer: null, ...said },
      saved,
      noteView(
        saved,
        text === undefined ? undefined : { base: saved, text },
        copy,
      ),
      "WhatsApp",
      copy,
    );
  const updated = { kind: "updated", revision: 8 };
  expect(saying("New", { answer: updated })).toMatchObject({
    kind: "saved",
    undo: true,
    outcome: { message: "Your note on WhatsApp is saved." },
  });
  // Its answer was lost, the next reading told.
  expect(saying("New", {})?.kind).toBe("saved");
  expect(saying("", { note: "" })).toMatchObject({
    outcome: { message: "Your note on WhatsApp is removed." },
  });
  expect(saying("Old", {}, "New")).toMatchObject({
    kind: "refused",
    outcome: { reload: true },
  });
  expect(saying("Old", { answer: "unsent" }, "New")?.kind).toBe("unsent");
  expect(saying("Old", {}, "Newer")?.kind).toBe("unsaved");
  expect(saying("Theirs", { answer: updated })).toBeNull();
});

test("the tab keeps only what is not saved", () => {
  const draft = { base: "Old", text: "New" };
  const said = { note: "", before: "", undo: false, answer: null };
  expect(keptNotes({ gh: { said } })).toBeNull();
  expect(
    parseNotes(keptNotes({ gh: { draft, said }, wacli: { held: "Family" } })),
  ).toEqual({ gh: { draft }, wacli: { held: "Family" } });
  expect(parseNotes("{")).toEqual({});
  expect(parseNotes('{"gh":null,"wacli":{"draft":{"text":1}}}')).toEqual({
    gh: {},
    wacli: {},
  });
});
