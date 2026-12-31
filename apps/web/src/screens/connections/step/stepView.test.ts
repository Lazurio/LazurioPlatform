import { expect, test } from "bun:test";
import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import {
  needsName,
  placeText,
  readAttempts,
  readProgress,
  readStarted,
  signInRequest,
  stepHref,
  stepPlace,
} from "./stepView";

const session = "0123456789abcdef0123456789abcdef";
const key = "a".repeat(64);
const other = "b".repeat(64);

test("a place names one step and nothing else", () => {
  for (const at of [
    "composio",
    "connect/gmail",
    "add/gmail",
    "done/gmail",
    "again/gmail/ca_1",
    "again/linear/user/work",
    "leave/gmail/composio/ca_1",
    "leave/linear/direct/org/linear/default",
    "tool/wacli",
    "server",
    "server/own-1",
    "server-again/own-1",
    `application/${key}`,
    `application/${key}/${other}`,
    `application-leave/${key}/${other}`,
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
    "leave/gmail/ca_1",
    "leave/gmail/elsewhere/ca_1",
    "tool/../x",
    "tool/gh/x",
    "server/a/b",
    "application/orders",
    `application/${key}/x`,
    `application-leave/${key}`,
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
  const begun = { kind: "authorize", session, app: "gmail" };
  expect(readStarted({ ...begun, url })).toEqual({
    kind: "leave",
    session,
    app: "gmail",
    url,
  });
  expect(readStarted({ ...begun, view: url })).toEqual({
    kind: "view",
    session,
    app: "gmail",
    view: url,
  });
  for (const wrong of ["http://accounts.example.test/", "javascript:1", ""])
    expect(readStarted({ ...begun, url: wrong }).kind).toBe("refused");
  expect(readStarted({ ...begun, session: "1", url }).kind).toBe("refused");
  expect(readStarted({ kind: "blocked", reason: "busy" })).toMatchObject({
    kind: "refused",
    reason: "busy",
  });
  expect(readStarted(null)).toMatchObject({ kind: "refused", reason: "" });
});

test("the kept sign-ins are only those of their own app", () => {
  const kept = { at: "connect/gmail", session, name: "Gmail" };
  const server = { at: "server-again/own", session, name: "Own" };
  const application = { at: `application/${key}`, session, name: "Orders" };
  expect(
    readAttempts(
      JSON.stringify({
        gmail: { ...kept, token: "x" },
        linear: kept,
        slack: { ...kept, at: "connect/slack", session: "x" },
        zoom: { at: "connect/zoom", session },
        composio: { ...kept, at: "composio" },
        own: server,
        [key]: application,
        notion: null,
      }),
    ),
  ).toEqual({ gmail: kept, own: server, [key]: application });
  for (const wrong of [null, "", "{", "1", "[]"])
    expect(readAttempts(wrong)).toEqual({});
});

test("each sign-in asks the Launchpad's own route and to come back to this page", () => {
  const asks = (
    place: Parameters<typeof signInRequest>[0],
    name = "",
    inEnvironment = false,
  ) => signInRequest(place, name, inEnvironment);
  expect(asks({ kind: "again", app: "linear", account: "org/l/w" })).toEqual({
    path: "/api/integrations/connect",
    body: { app: "linear", account: "org/l/w", return: "step" },
  });
  expect(asks({ kind: "add", app: "gmail" }, "Work", true).body).toEqual({
    app: "gmail",
    name: "Work",
    browser: "environment",
    return: "step",
  });
  expect(asks({ kind: "server-again", id: "own" })).toEqual({
    path: "/api/integrations/custom/reconnect",
    body: { id: "own", return: "step" },
  });
  expect(asks({ kind: "application", id: key, account: other })).toEqual({
    path: "/api/integrations/applications",
    body: { action: "start", id: key, account: other, return: "step" },
  });
});

test("Lazurio App carries a direct sign-in only where it says it can", () => {
  const app = "Mozilla/5.0 LazurioApp/0.1.17";
  const asks = (
    place: Parameters<typeof signInRequest>[0],
    userAgent: string,
    inEnvironment = false,
  ) => signInRequest(place, "", inEnvironment, userAgent).body.browser;
  const able = `${app} LazurioIntegrationReturn/1`;
  expect(asks({ kind: "connect", app: "linear" }, able)).toBe("app");
  expect(asks({ kind: "server-again", id: "own" }, able)).toBe("app");
  expect(asks({ kind: "connect", app: "linear" }, app)).toBeUndefined();
  // Asked for again in the Environment browser, it runs there.
  expect(asks({ kind: "connect", app: "m365" }, able, true)).toBe(
    "environment",
  );
  // An Application signs in with Lazurio itself, which the app shows.
  expect(
    asks({ kind: "application", id: key, account: null }, able),
  ).toBeUndefined();

  const begun = { kind: "authorize", session, app: "linear" };
  const handOver = `/api/integrations/app-return?session=${session}`;
  expect(readStarted({ ...begun, handOver })).toEqual({
    kind: "app",
    session,
    app: "linear",
    handOver,
  });
  expect(
    readStarted({ ...begun, handOver: "https://elsewhere.example.org/" }).kind,
  ).toBe("refused");
});
