import { expect, test } from "bun:test";
import type { LoginView } from "@lazurio/platform/launchpad/tools-view";
import { composioEnd, composioInstalled, composioStart } from "./composioView";

test("what cannot be read about Composio is never signed out", () => {
  for (const value of [null, {}, { tools: [] }, { error: "unavailable" }])
    expect(composioStart(value)).toEqual({ kind: "trouble", why: "unread" });
});

test("a sign-in that ended says why, one that goes on says nothing", () => {
  const end = (view: unknown) => composioEnd(view as LoginView);
  expect(end({ kind: "pending" })).toBeNull();
  expect(end({ kind: "signed-in" })).toBeNull();
  expect(end({ kind: "expired" })).toBe("expired");
  expect(end({ kind: "failed" })).toBe("failed");
  expect(end({ kind: "cancelled" })).toBe("over");
  expect(end({ kind: "blocked", reason: "organization-absent" })).toBe(
    "organization-absent",
  );
  expect(end({ kind: "blocked", reason: "other" })).toBe("failed");
});

test("only an installation that is there lets the sign-in follow", () => {
  expect(composioInstalled({ kind: "installed" })).toBeNull();
  expect(composioInstalled({ kind: "already-installed" })).toBeNull();
  expect(composioInstalled({ kind: "blocked", reason: "busy" })).toBe("busy");
  expect(composioInstalled({ kind: "failed" })).toBe("install");
  expect(composioInstalled(null)).toBe("install");
});
