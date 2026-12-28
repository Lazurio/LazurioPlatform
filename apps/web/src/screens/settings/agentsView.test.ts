import { expect, test } from "bun:test";
import { parseOwnInstructionsView } from "@lazurio/platform/launchpad/own-instructions-view";
import cs from "~/i18n/translations/cs.json";
import en from "~/i18n/translations/en.json";
import { instructionsCheck, refusal, voiceProblem } from "./agentsView";

test("the instruction titles name the same audience in both languages", () => {
  const titles = Object.entries(en).map(([key, text]) => [
    text,
    cs[key as keyof typeof cs],
  ]);
  expect(titles).toContainEqual(["Buddy and Chats", "Buddy i Chaty"]);
  expect(titles).toContainEqual(["Buddy only", "Jen Buddy"]);
  expect(titles).toContainEqual(["Chats only", "Jen Chaty"]);
});

test("a tone is measured in bytes and has to say something", () => {
  const bound = { maxBytes: 8 };
  expect(voiceProblem("  \n", bound)).toBe("blank");
  expect(voiceProblem("čččč", bound)).toBeNull();
  expect(voiceProblem("ččččč", bound)).toBe("too-long");
  expect(voiceProblem("a\u001b[0m", bound)).toBe("not-plain-text");
  // Longer than the instructions may be: the tone has a bound of its own.
  expect(voiceProblem("a".repeat(8000), { maxBytes: 8192 })).toBeNull();
});

test("the instructions share their bound with those of one role", () => {
  const own = {
    allowed: true,
    ofOrganization: false,
    text: "",
    bytes: 0,
    maxBytes: 4096,
  };
  const alone = parseOwnInstructionsView(own);
  const roles = { chat: { text: "x".repeat(4000) }, buddy: { text: "" } };
  const beside = parseOwnInstructionsView({
    ...own,
    rolesAllowed: true,
    roles,
  });
  if (alone === null || beside === null) throw new Error("not read");
  const text = "y".repeat(200);
  expect(instructionsCheck(alone, text)).toEqual({
    bytes: 200,
    shared: false,
    problem: null,
  });
  expect(instructionsCheck(beside, text)).toEqual({
    bytes: 4201,
    shared: true,
    problem: "together",
  });
  // Removing them only makes room; blank ones are not a removal.
  expect(instructionsCheck(beside, "").problem).toBeNull();
  expect(instructionsCheck(alone, " ").problem).toBe("blank");
  expect(instructionsCheck(alone, "y".repeat(4097)).problem).toBe("too-long");
});

test("a save went through only where the answer says so", () => {
  const answer = (status: number, value: unknown) =>
    refusal({ ok: status === 200, status, value });
  expect(answer(200, { kind: "updated" })).toBeNull();
  expect(answer(200, { kind: "unchanged" })).toBeNull();
  expect(answer(200, null)).toEqual({ why: "failed" });
  expect(refusal(null)).toEqual({ why: "failed" });
  const blocked = (reason: string, sizes = {}) =>
    answer(409, { kind: "blocked", reason, ...sizes });
  expect(blocked("stale-revision")).toEqual({ why: "stale" });
  expect(blocked("voice-context-too-large")).toEqual({ why: "context" });
  const sizes = { voiceBytes: 1, instructionsBytes: 2, maxBytes: 3 };
  expect(blocked("person-text-too-large", sizes)).toEqual({
    why: "budget",
    ...sizes,
  });
  expect(blocked("person-text-too-large")).toEqual({ why: "failed" });
});
