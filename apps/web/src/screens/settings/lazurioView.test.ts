import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import { noMemory } from "@lazurio/platform/launchpad/update-notice";
import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import { updateCard } from "@lazurio/platform/launchpad/update-view";
import { standing } from "./lazurioView";

const now = Date.parse("2026-12-29T18:00:00Z");
const status = (more: Partial<PillStatus> = {}): PillStatus => ({
  kind: "update-pill",
  state: "idle",
  running: "0.1.141",
  active: "0.1.141",
  latest: "0.1.141",
  target: null,
  notesUrl: null,
  checkedAt: "2026-12-29T17:55:00Z",
  stale: false,
  supervised: true,
  restartRequired: false,
  action: null,
  error: null,
  errorSource: null,
  stateInvalid: null,
  ...more,
});
const card = (of: PillStatus) =>
  updateCard({
    status: of,
    memory: noMemory,
    refused: null,
    copy: messages("en", "work"),
    now,
  });
const stands = (more: Partial<PillStatus>) => {
  const of = status(more);
  return standing(of, card(of));
};

test("where the card has nothing to say, the version says how well that is known", () => {
  expect(stands({})).toBe("current");
  expect(stands({ state: "checking" })).toBe("current");
  expect(stands({ latest: null, checkedAt: null })).toBe("unchecked");
  expect(stands({ latest: null, checkedAt: null, state: "checking" })).toBe(
    "checking",
  );
  expect(stands({ stale: true })).toBe("stale");
  expect(
    stands({
      error: { code: "network-unavailable" } as PillStatus["error"],
      errorSource: "check",
    }),
  ).toBe("check-failed");
  // An offer, an update and a failure are the card's.
  expect(
    stands({ state: "available", latest: "0.1.142", action: "update" }),
  ).toBeNull();
  expect(stands({ state: "downloading", latest: "0.1.142" })).toBeNull();
  expect(stands({ stateInvalid: "/state" })).toBeNull();
});
