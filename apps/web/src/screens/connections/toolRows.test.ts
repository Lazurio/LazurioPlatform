import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import type {
  ToolOverview,
  ToolsOverview,
} from "@lazurio/platform/tools/overview";
import { toolRows } from "./toolRows";
import type { ExecutorReading } from "./toolsAtoms";

const copy = messages("en", "work");
const tool = (
  name: string,
  more: Partial<ToolOverview> = {},
): ToolOverview => ({
  name,
  command: name,
  tier: "optional",
  setup: "launchpad",
  enabled: false,
  offered: true,
  purpose: "",
  usage: "",
  source: "",
  installed: true,
  version: "1.0.0",
  standardPath: true,
  signIn: { state: "signed-in", account: "octocat" },
  prompt: `Connect ${name}`,
  ...more,
});
const row = (
  one: ToolOverview,
  more: Partial<ToolsOverview> = {},
  executor: ExecutorReading | null = null,
) => {
  const [first] = toolRows(
    {
      kind: "tools-status",
      revision: 1,
      locale: "en",
      sharedEnvironment: false,
      hosted: true,
      tools: [one],
      mcpPrompt: "",
      ...more,
    },
    executor,
    "Manage",
    copy,
  );
  if (first === undefined) throw new Error("no row");
  return first;
};
const gh = (
  signIn: ToolOverview["signIn"] | null,
  more: Partial<ToolOverview> = {},
) =>
  tool("gh", {
    tier: "required",
    enabled: true,
    ...(signIn == null ? {} : { signIn }),
    ...more,
  });

test("GitHub offers its sign-in while it is signed out, then its key, then what can be managed", () => {
  const out = row(gh({ state: "signed-out" }));
  expect(out).toMatchObject({
    name: "GitHub",
    command: "gh",
    step: { label: "Connect", first: true },
    agents: "always",
  });
  expect(row(gh(null, { installed: false })).step?.first).toBe(true);
  const ssh = (state: "linked" | "not-linked") =>
    row(
      gh({
        state: "signed-in",
        account: "octocat",
        ssh: { state } as NonNullable<ToolOverview["signIn"]>["ssh"],
      } as ToolOverview["signIn"]),
    );
  expect(ssh("not-linked").step?.label).toBe("Link SSH key");
  expect(ssh("linked")).toMatchObject({
    state: { tone: "good" },
    step: { label: "Manage", first: false },
  });
});

test("a Team's GitHub is signed in to by nobody; where it is missing it is installed in the row", () => {
  const team = { sharedEnvironment: true };
  const app = { state: "signed-in", identity: "app", account: "bot" } as const;
  expect(row(gh(app), team)).toMatchObject({ step: null, act: null });
  expect(row(gh(null, { installed: false }), team)).toMatchObject({
    step: null,
    act: { kind: "install" },
  });
});

test("a tool is updated in its row, only where the update can work", () => {
  const old = { pinned: "1.0.1" };
  expect(row(tool("composio", old)).act).toEqual({
    kind: "update",
    label: "Update",
  });
  expect(row(tool("composio", { pinned: "1.0.0" })).act).toBeNull();
  expect(
    row(tool("composio", { ...old, organization: { allowed: false } })).act,
  ).toBeNull();
  expect(
    row(tool("composio", { ...old, standardPath: false, path: "/opt/c" })),
  ).toMatchObject({
    astray: "/opt/c",
    act: null,
    byAgent: [{ label: "Fix with an agent" }],
  });
});

test("whether agents use a tool is the person's choice, unless the Organization decides or it is always on", () => {
  expect(row(tool("wacli", { enabled: true })).agents).toEqual({
    on: true,
    locked: false,
  });
  const locked = row(
    tool("composio", { enabled: true, organization: { allowed: false } }),
  );
  expect(locked.agents).toEqual({ on: false, locked: true });
  expect(locked.notes.length).toBeGreaterThan(0);
  // One not offered here can only be switched off.
  expect(row(tool("wacli", { offered: false, enabled: true }))).toMatchObject({
    agents: { on: true },
    step: null,
  });
});

test("an agent connects a tool that has no sign-in of its own here", () => {
  expect(row(tool("gogcli", { setup: "agent" }))).toMatchObject({
    name: "Google",
    byAgent: [{ text: "Connect gogcli" }],
    agents: { on: false },
  });
});

test("Executor is set up or repaired in its row; while a setup runs nothing is offered", () => {
  const status = {
    kind: "executor-status",
    state: "outdated",
  } as unknown as ExecutorReading["status"];
  const executor = tool("executor", { tier: "required", enabled: true });
  expect(row(executor, {}, { status, phase: null })).toMatchObject({
    name: "Executor",
    act: { kind: "setup", label: "Update" },
    step: null,
  });
  expect(row(executor, {}, { status: null, phase: "install" })).toMatchObject({
    act: null,
    state: { text: "Installing…" },
  });
});

test("the vault says how it stands on its own page", () => {
  expect(row(tool("bitwarden", { command: "bw" }))).toMatchObject({
    state: null,
    step: null,
    act: null,
  });
});
