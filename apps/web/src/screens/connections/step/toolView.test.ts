import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import { toolStart, toolSwitch, wholly } from "./toolView";

const copy = messages("en");
const tool = (extra: Readonly<Record<string, unknown>>) => ({
  name: "wacli",
  command: "wacli",
  tier: "optional",
  setup: "launchpad",
  enabled: false,
  offered: true,
  installed: true,
  purpose: "WhatsApp",
  usage: "wacli",
  source: "https://example.com",
  prompt: "Set it up",
  ...extra,
});
const status = (extra: Readonly<Record<string, unknown>>, shared = false) => ({
  kind: "tools-status",
  revision: 7,
  locale: "en",
  sharedEnvironment: shared,
  hosted: true,
  mcpPrompt: "x",
  tools: [tool(extra), tool({ name: "composio", enabled: true })],
});
const start = (extra: Readonly<Record<string, unknown>>, shared = false) =>
  toolStart(status(extra, shared), "wacli", copy);

test("a tool's step begins with what is missing, and never takes unknown for signed out", () => {
  expect(start({ installed: false })).toMatchObject({
    kind: "sign-in",
    install: true,
    shared: false,
  });
  expect(start({ signIn: { state: "signed-out" } }, true)).toMatchObject({
    kind: "sign-in",
    install: false,
    shared: true,
  });
  expect(start({ signIn: { state: "signed-in" } })).toMatchObject({
    kind: "manage",
    actions: { logout: true },
  });
  expect(start({ signIn: { state: "unknown" } }).kind).toBe("unread");
  expect(start({ offered: false }).kind).toBe("not-offered");
  expect(start({ setup: "agent", signIn: { state: "signed-out" } }).kind).toBe(
    "manage",
  );
  expect(toolStart({ error: "x" }, "wacli", copy).kind).toBe("unread");
  // A Team's GitHub is the Organization's: nobody signs in to it.
  const gh = status({ name: "gh", signIn: { state: "signed-out" } }, true);
  expect(toolStart(gh, "gh", copy).kind).toBe("manage");
});

test("switching a tool on keeps the others and the revision it was read at", () => {
  expect(toolSwitch(status({}), "wacli", true)).toEqual({
    expectedRevision: 7,
    tools: ["composio", "wacli"],
  });
  expect(toolSwitch(status({ enabled: true }), "wacli", true)).toBe("kept");
  expect(toolSwitch(status({ tier: "required" }), "wacli", true)).toBe("kept");
  expect(toolSwitch(null, "wacli", true)).toBeNull();
});

test("a tool switched on again has its note back, beside those of the others", () => {
  const noted = {
    ...status({}),
    tools: [tool({}), tool({ name: "gh", tier: "required", note: "Ours" })],
  };
  expect(toolSwitch(noted, "wacli", true, "Family")).toEqual({
    expectedRevision: 7,
    tools: ["wacli"],
    notes: { gh: "Ours", wacli: "Family" },
  });
});

test("a tab closes by itself only where nothing of the sign-in is left to do", () => {
  const end = { kind: "signed-in", tool: "gh", account: "octocat" } as const;
  expect(wholly({ kind: "signed-in", tool: "wacli" })).toBe(true);
  expect(wholly(end)).toBe(false);
  const key = {
    path: "~/.ssh/id",
    fingerprint: "SHA256:x",
    created: true,
  } as const;
  const linked = { ...end, ssh: { state: "linked", key } } as never;
  expect(wholly(linked)).toBe(true);
  expect(
    wholly({
      ...(linked as object),
      gitIdentity: { state: "unset", reason: "x" },
    } as never),
  ).toBe(false);
});
