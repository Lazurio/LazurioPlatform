import { describe, expect, test } from "bun:test";
import type {
  ContentItem,
  ContentJob,
} from "@lazurio/platform/launchpad/content-client";
import type { GithubFact } from "@lazurio/platform/launchpad/first-run";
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
const states = (
  items: readonly ContentItem[],
  job: ContentJob | null,
  github: GithubFact = "unknown",
) =>
  contentStates({ allowed: true, items }, job, github).map(
    (each) => each.state,
  );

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

  test("one GitHub's limit stopped waits while the limit lasts", () => {
    const job: ContentJob = {
      id: "1",
      state: "failed",
      steps: [],
      failure: {
        item: ref("a"),
        key: "clone",
        code: "x",
        detail: "",
        cause: { kind: "github-rate-limit" },
      },
    };
    const items = [item("a", "absent")];
    expect(states(items, job, "limited")).toEqual(["limit"]);
    expect(states(items, job, "connected")).toEqual(["stopped"]);
  });
});

test("Buddy is the Environment's own, else the one the account names, and is never claimed when he does not answer", () => {
  const own = { signIn: "not-needed", persona: null } as const;
  const account = (buddy: boolean) => ({ read: true, buddy });
  expect([
    buddyState(null, account(false)),
    buddyState(null, account(true)),
    buddyState({ ...own, state: "works" }, account(false)),
    buddyState(
      { ...own, state: "unknown", reason: "not-running" },
      account(true),
    ),
    buddyState({ ...own, state: "unknown" }, account(true)),
    // The account did not answer: nobody knows whether it names one.
    buddyState(null, { read: false, buddy: false }),
  ]).toEqual([
    "none",
    "available",
    "available",
    "not-running",
    "unknown",
    "unknown",
  ]);
});
