import { expect, test } from "bun:test";
import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import {
  needsName,
  placeText,
  readAttempts,
  readProgress,
  readStarted,
  stepHref,
  stepPlace,
} from "./stepView";

const session = "0123456789abcdef0123456789abcdef";

test("a place names one step and nothing else", () => {
  for (const at of [
    "composio",
    "connect/gmail",
    "add/gmail",
    "done/gmail",
    "again/gmail/ca_1",
    "again/linear/user/work",
  ]) {
    const place = stepPlace(at);
    if (place === null) throw new Error(at);
    expect(placeText(place)).toBe(at);
    expect(stepHref(place)).toBe(
      `/step/connections?at=${encodeURIComponent(at)}`,
    );
  }
  for (const at of [
    null,
    "",
    "connect",
    "connect/",
    "connect/gmail/work",
    "again/gmail",
    "remove/gmail",
    "connect/../settings",
    "connect/https://elsewhere.example.org",
    "composio/gmail",
  ])
    expect(stepPlace(at)).toBeNull();
});

test("a further account needs a name, but not Microsoft's, which names its own", () => {
  expect(needsName({ kind: "add", app: "gmail" })).toBe(true);
  expect(needsName({ kind: "add", app: microsoft365Card.id })).toBe(false);
  expect(needsName({ kind: "connect", app: "gmail" })).toBe(false);
});

test("every end of a sign-in has its own word, and what says nothing is no end", () => {
  const ended = (how: string) => ({ kind: "ended", how }) as never;
  for (const [answer, progress] of [
    [{ kind: "pending" }, { kind: "pending" }],
    [{ kind: "connected", app: "gmail" }, { kind: "connected" }],
    [{ kind: "ended", reason: "failed" }, ended("failed")],
    [{ kind: "ended", reason: "failed", denied: true }, ended("denied")],
    [{ kind: "ended", reason: "expired" }, ended("expired")],
    [{ kind: "cancelled" }, ended("cancelled")],
    [
      { kind: "ended", reason: "mfa-required", retry: "environment-browser" },
      ended("mfa"),
    ],
    [{ kind: "ended", reason: "mfa-required", retry: null }, ended("mfa-here")],
    [{ kind: "blocked", reason: "session-unknown" }, { kind: "gone" }],
    [{ kind: "blocked", reason: "busy" }, null],
    [{ error: "forbidden" }, null],
    [null, null],
  ] as const)
    expect(readProgress(answer)).toEqual(progress);
});

test("a sign-in leads only to an address over HTTPS", () => {
  const url = "https://accounts.example.test/o?state=1";
  expect(readStarted({ kind: "authorize", session, url })).toEqual({
    kind: "leave",
    session,
    url,
  });
  expect(readStarted({ kind: "authorize", session, view: url })).toEqual({
    kind: "view",
    session,
    view: url,
  });
  for (const wrong of ["http://accounts.example.test/", "javascript:1", ""])
    expect(readStarted({ kind: "authorize", session, url: wrong }).kind).toBe(
      "refused",
    );
  expect(readStarted({ kind: "authorize", session: "1", url }).kind).toBe(
    "refused",
  );
  expect(readStarted({ kind: "blocked", reason: "busy" })).toMatchObject({
    kind: "refused",
    reason: "busy",
  });
  expect(readStarted(null)).toMatchObject({ kind: "refused", reason: "" });
});

test("the kept sign-ins are only those of their own app", () => {
  const kept = { at: "connect/gmail", session };
  expect(
    readAttempts(
      JSON.stringify({
        gmail: { ...kept, token: "x" },
        linear: kept,
        slack: { at: "connect/slack", session: "x" },
        notion: null,
      }),
    ),
  ).toEqual({ gmail: kept });
  for (const wrong of [null, "", "{", "1", "[]"])
    expect(readAttempts(wrong)).toEqual({});
});
