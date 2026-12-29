import { expect, test } from "bun:test";
import { stepHref, stepPlace } from "./stepView";

test("an address leads to the step it names, and any other to none", () => {
  for (const place of ["ai", "messages"] as const) {
    const at = new URL(stepHref(place), "https://example.com").searchParams;
    expect(stepPlace(at.get("at"))).toBe(place);
  }
  for (const at of [null, "", "AI", "ai/codex", "toString"])
    expect(stepPlace(at)).toBeNull();
});
