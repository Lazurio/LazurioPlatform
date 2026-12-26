import { describe, expect, test } from "bun:test";
import type {
  ContentItem,
  ContentJob,
} from "@lazurio/platform/launchpad/content-client";
import { buddyState, contentStates } from "./environmentView";

const item = (
  login: string,
  state: ContentItem["state"],
  reason?: string,
): ContentItem => ({
  kind: "organization",
  login,
  state,
  ...(reason === undefined ? {} : { reason }),
});
const ref = (login: string) => ({ kind: "organization" as const, login });
const states = (items: readonly ContentItem[], job: ContentJob | null) =>
  contentStates({ allowed: true, items }, job).map((each) => each.state);

describe("the Environment's content", () => {
  test("without a preparation each item says what it is", () => {
    expect(
      states(
        [
          item("a", "present"),
          item("b", "present", "organization-conflict"),
          item("c", "blocked"),
          item("d", "absent"),
        ],
        null,
      ),
    ).toEqual(["present", "conflict", "blocked", "absent"]);
  });

  test("a running preparation tells the one it reached from the next in line", () => {
    const job: ContentJob = {
      id: "1",
      state: "running",
      steps: [{ item: ref("a"), key: "clone", state: "running" }],
    };
    expect(states([item("a", "absent"), item("b", "absent")], job)).toEqual([
      "running",
      "waiting",
    ]);
  });

  test("a stop belongs to its own item, and to none once it is here", () => {
    const job: ContentJob = {
      id: "1",
      state: "failed",
      steps: [],
      failure: { item: ref("a"), key: "clone", code: "x", detail: "" },
    };
    expect(states([item("a", "absent"), item("b", "absent")], job)).toEqual([
      "stopped",
      "absent",
    ]);
    expect(states([item("a", "present"), item("b", "absent")], job)).toEqual([
      "present",
      "absent",
    ]);
  });
});

test("Buddy is the Environment's own, else the one the account names, and is never claimed when he does not answer", () => {
  const own = { signIn: "not-needed", persona: null } as const;
  expect([
    buddyState(null, false),
    buddyState(null, true),
    buddyState({ ...own, state: "works" }, false),
    buddyState({ ...own, state: "unknown", reason: "not-running" }, true),
    buddyState({ ...own, state: "unknown" }, true),
  ]).toEqual(["none", "available", "available", "not-running", "unknown"]);
});
