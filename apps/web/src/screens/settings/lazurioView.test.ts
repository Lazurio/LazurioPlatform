import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import {
  noMemory,
  type UpdateMemory,
} from "@lazurio/platform/launchpad/update-notice";
import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import { updateCard } from "@lazurio/platform/launchpad/update-view";
import { restarts, silentForMs, standing } from "./lazurioView";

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
const card = (of: PillStatus, memory: UpdateMemory = noMemory) =>
  updateCard({
    status: of,
    memory,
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

test("a silent Launchpad is no failure while its update restarts it, and not for ever", () => {
  const activating = status({ state: "activating", active: "0.1.142" });
  const updating = card(activating);
  // Whatever else it is asked may meet the restart before this question does.
  expect(restarts(updating, null, now)).toBe(true);
  expect(restarts(updating, now, now)).toBe(true);
  expect(restarts(updating, now - silentForMs + 1, now)).toBe(true);
  expect(restarts(updating, now - silentForMs, now)).toBe(false);
  // The click itself, before the Launchpad said that it runs.
  const offer = status({
    state: "available",
    latest: "0.1.142",
    action: "update",
  });
  const started = { from: "0.1.141", to: "0.1.142", at: now };
  expect(restarts(card(offer, { ...noMemory, started }), now, now)).toBe(true);
  expect(restarts(card(offer), now, now)).toBe(false);
  expect(restarts(null, now, now)).toBe(false);
  // A restart that is left to a person may never come.
  const left = card({ ...activating, restartRequired: true });
  expect(restarts(left, null, now)).toBe(false);
});
