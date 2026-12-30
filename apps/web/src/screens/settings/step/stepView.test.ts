import { expect, test } from "bun:test";
import { stepHref, stepPlace } from "./stepView";

const read = (href: string) =>
  stepPlace(new URL(href, "https://example.com").searchParams.get("at"));

test("an address leads to the step it names, and any other to none", () => {
  for (const kind of ["ai", "messages", "phone", "computer", "key"] as const)
    expect(read(stepHref(kind))).toEqual({ kind });
  // A fingerprint is base64, so it has the characters an address escapes.
  const id = `SHA256:${"a+/B".repeat(10)}abc`;
  for (const kind of ["phone-remove", "key-remove", "computer-remove"] as const)
    expect(read(stepHref(kind, id))).toEqual({ kind, id });
  for (const at of [
    null,
    "",
    "AI",
    "ai/codex",
    "toString",
    "phone-remove",
    "key-remove/",
    "key-remove/a b",
    `phone-remove/${"a".repeat(201)}`,
  ])
    expect(stepPlace(at)).toBeNull();
});
