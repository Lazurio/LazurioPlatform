import { expect, test } from "bun:test";
import {
  followSignIn,
  signInClosedSettleMs,
} from "../src/launchpad/integrations-view";
import { messages } from "../src/launchpad/messages";

// #1424: a sign-in whose window the person closed without finishing it said
// "Čekám na přihlášení…" until the server's session expired, ten minutes
// later. The page now gives a closed window a short while to finish (an
// authorization server may redirect and the window close before Composio's
// account is active), then cancels the sign-in and says the window closed.

/** A fake sign-in: a window, a clock that each round of waiting moves on by
 * two seconds, the server's answers to the polls and to the cancels in
 * order (the last one repeats; an Error is a request that failed) and what
 * the page asked of it. */
function fake(
  answers: readonly unknown[],
  closeAfterRound: number | null,
  options: Readonly<{
    windowless?: boolean;
    cancels?: readonly unknown[];
  }> = {},
) {
  let clock = 0;
  let round = 0;
  let polls = 0;
  let cancels = 0;
  const asked: string[] = [];
  let following = true;
  const next = (list: readonly unknown[], index: number) => {
    const answer = list[Math.min(index, list.length - 1)];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    asked,
    stop: () => {
      following = false;
    },
    run: () =>
      followSignIn({
        wait: async () => {
          clock += 2_000;
          round += 1;
        },
        following: () => following,
        closed: () =>
          options.windowless !== true &&
          closeAfterRound !== null &&
          round > closeAfterRound,
        now: () => clock,
        poll: async () => {
          asked.push("poll");
          return next(answers, polls++);
        },
        cancel: async () => {
          asked.push("cancel");
          return next(options.cancels ?? [{ kind: "cancelled" }], cancels++);
        },
      }),
  };
}

const pending = { kind: "pending" };

test("a window closed without finishing ends the sign-in after a short while, not after ten minutes", async () => {
  const sign = fake([pending], 1);
  expect(await sign.run()).toEqual({ kind: "abandoned" });
  // Seen closed in round 2, cancelled once the settle time passed: rounds
  // 2 to 7 (10 s at 2 s a round), far from the session's ten minutes.
  const polls = sign.asked.filter((step) => step === "poll").length;
  expect(polls).toBe(1 + signInClosedSettleMs / 2_000 + 1);
  expect(sign.asked.at(-1)).toBe("cancel");
  expect(sign.asked.filter((step) => step === "cancel")).toHaveLength(1);
});

test("a sign-in that finishes after its window closed still connects", async () => {
  // Composio's account turns active a few seconds after the redirect.
  const sign = fake([pending, pending, pending, { kind: "connected" }], 1);
  expect(await sign.run()).toEqual({
    kind: "answered",
    value: { kind: "connected" },
  });
  expect(sign.asked).not.toContain("cancel");
});

test("an open window, and the Environment browser's panel, keep waiting for the server", async () => {
  const many = Array.from({ length: 50 }, () => pending);
  const open = fake([...many, { kind: "ended", reason: "expired" }], null);
  expect(await open.run()).toEqual({
    kind: "answered",
    value: { kind: "ended", reason: "expired" },
  });
  expect(open.asked).not.toContain("cancel");
  // The panel has no window of the person's own (`closed` is never true).
  const panel = fake([...many, { kind: "connected" }], 0, {
    windowless: true,
  });
  expect((await panel.run())?.kind).toBe("answered");
  expect(panel.asked).not.toContain("cancel");
});

test("a poll that fails is asked again, and a sign-in the page stopped following ends quietly", async () => {
  const flaky = fake([new Error("offline"), { kind: "connected" }], null);
  expect(await flaky.run()).toEqual({
    kind: "answered",
    value: { kind: "connected" },
  });
  expect(flaky.asked).toEqual(["poll", "poll"]);
  const stopped = fake([pending], 0);
  const running = stopped.run();
  stopped.stop();
  expect(await running).toBeNull();
  expect(stopped.asked).not.toContain("cancel");
});

// Pablo's review of #1562: only a cancel the server confirms ends the
// sign-in as abandoned. One that connected just before the cancel is
// connected; a cancel that failed, or answered nothing known, keeps the
// sign-in followed and is tried again, so no second attempt starts while
// the first may still be waiting.
test("a sign-in that connected just before the cancel is connected, never told it did not finish", async () => {
  const sign = fake([pending], 1, {
    cancels: [{ kind: "connected", app: "slack" }],
  });
  expect(await sign.run()).toEqual({
    kind: "answered",
    value: { kind: "connected", app: "slack" },
  });
  expect(sign.asked.filter((step) => step === "cancel")).toHaveLength(1);
  const ended = fake([pending], 1, {
    cancels: [{ kind: "ended", reason: "expired" }],
  });
  expect(await ended.run()).toEqual({
    kind: "answered",
    value: { kind: "ended", reason: "expired" },
  });
});

test("a cancel that failed or answered nothing known keeps following and tries again", async () => {
  const sign = fake([pending], 1, {
    cancels: [new Error("offline"), { kind: "blocked" }, { kind: "cancelled" }],
  });
  expect(await sign.run()).toEqual({ kind: "abandoned" });
  // Each failed cancel is followed by another round of polling.
  const cancelAt = sign.asked.flatMap((step, index) =>
    step === "cancel" ? [index] : [],
  );
  expect(cancelAt).toHaveLength(3);
  for (const index of cancelAt.slice(0, 2))
    expect(sign.asked[index + 1]).toBe("poll");
  // Meanwhile the server says it connected: that ends it, no more cancels.
  const late = fake(
    [
      pending,
      pending,
      pending,
      pending,
      pending,
      pending,
      pending,
      { kind: "connected" },
    ],
    1,
    {
      cancels: [new Error("offline")],
    },
  );
  expect(await late.run()).toEqual({
    kind: "answered",
    value: { kind: "connected" },
  });
  expect(late.asked.filter((step) => step === "cancel")).toHaveLength(1);
});

test("the page says the window closed, in both languages, with Zkusit znovu", () => {
  expect(messages("cs").integrationsWindowClosed).toBe(
    "Okno s přihlášením se zavřelo dřív, než se připojení dokončilo.",
  );
  expect(messages("en").integrationsWindowClosed).toBe(
    "The sign-in window was closed before the connection finished.",
  );
  expect(messages("cs").integrationsRetry).toBe("Zkusit znovu");
});
