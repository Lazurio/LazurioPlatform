import { expect, test } from "bun:test";
import { launchpadBoot } from "../src/launchpad/boot-document";
import {
  parseShell,
  parseShellAccount,
  type Shell,
} from "../src/shell/contract";
import { mergeAccount } from "../src/shell/merge";
import { shellMessages } from "../src/shell/messages";
import { parseHostScreens } from "../src/shell/screen-protocol";
import { panelTools } from "../src/shell/view";
import { accountDocument } from "./fixtures/account-document";
import { organizationWithEntry } from "./fixtures/machine-bindings";

// F36's addendum of 2026-12-23: the member of `lazurio.shell.v1` that lets
// Chat's own panel draw, and the tools it draws. What the elements do with
// them runs in a real browser (tests/shell-viewer-browser.test.ts).

const account = parseShellAccount(accountDocument());
const own = account?.environments[2];
if (account === null || own === undefined)
  throw new Error("Missing work fixture");
const input = {
  schema: "lazurio.shell.v1",
  locale: "en",
  current: own.id as string | null,
  operator: account.operator,
  environments: [own],
  organizations: account.organizations,
  dashboard: "https://dashboard.lazurio.ai/",
  account: "https://dashboard.lazurio.ai/settings",
  addOrganization: null,
};
const parsed = (extra: object = {}): Shell => {
  const shell = parseShell({ ...input, ...extra });
  if (shell === null) throw new Error("The fixture is a valid document");
  return shell;
};

test("`chatPanel` in lazurio.shell.v1: optional and additive, kept only when true, refused in another shape or without a current Environment", () => {
  expect(parsed()).not.toHaveProperty("chatPanel");
  expect(parsed({ chatPanel: false })).toEqual(parsed());
  expect(parsed({ chatPanel: true })).toEqual({ ...parsed(), chatPanel: true });
  for (const wrong of [null, "true", 1, {}])
    expect(parseShell({ ...input, chatPanel: wrong })).toBeNull();
  for (const value of [true, false])
    expect(
      parseShell({ ...input, current: null, chatPanel: value }),
    ).toBeNull();
});

test("the account neither turns the panel on nor off", () => {
  expect(mergeAccount(parsed(), account)).not.toHaveProperty("chatPanel");
  expect(mergeAccount(parsed({ chatPanel: true }), account).chatPanel).toBe(
    true,
  );
});

test("a Launchpad permits the panel only when told so (tests/shell-panel-permission.test.ts)", () => {
  const machine = organizationWithEntry(20000, "work.example.lazurio.io");
  const boot = {
    preset: "hosted-organization-personal",
    machine,
    locale: "en",
    entry: machine.entry ?? null,
    catalog: { kind: "catalog", organizations: [] },
    tailnet: null,
  } as const;
  const { shell } = launchpadBoot(boot);
  expect(shell?.current).toBeString();
  expect(shell).not.toHaveProperty("chatPanel");
  expect(launchpadBoot({ ...boot, chatPanel: false }).shell).toEqual(shell);
  expect(launchpadBoot({ ...boot, chatPanel: true }).shell).toEqual({
    ...shell,
    chatPanel: true,
  } as Shell);
});

test("the panel's tools are the current Environment's own pages", () => {
  const at = (apps: object, extra: object = {}) =>
    panelTools(
      parsed({
        environments: [{ ...own, apps: { ...own.apps, ...apps } }],
        ...extra,
      }),
      shellMessages("en"),
    ).map(({ label, href }) => [label, href]);
  const { apps } = own.apps;
  expect(at({ automate: null })).toEqual([
    ["Apps", apps],
    ["Files", `${apps}files`],
    ["Integrations", `${apps}integrations`],
  ]);
  const automate = apps.replace("launchpad.", "mausbot.");
  expect(at({ automate }).at(-1)).toEqual(["Automate", automate]);
  // A public Environment offers its visitors no Integrations.
  expect(at({ automate: null }, { audience: "public" })).toEqual([
    ["Apps", apps],
    ["Files", `${apps}files`],
  ]);
  expect(panelTools(parsed({ current: null }), shellMessages("en"))).toEqual(
    [],
  );
});

test("a tool whose screen Chat draws itself leads to Chat's own address, the others stay", () => {
  const tools = (screens: string | null) =>
    panelTools(
      parsed({ environments: [{ ...own, apps: { ...own.apps } }] }),
      shellMessages("en"),
      parseHostScreens(screens),
    ).map(({ label, href }) => [label, href]);
  const { apps } = own.apps;
  expect(tools('{"files":"/lazurio/files"}').slice(0, 3)).toEqual([
    ["Apps", apps],
    ["Files", "/lazurio/files"],
    ["Integrations", `${apps}integrations`],
  ]);
  expect(
    tools(
      '{"apps":"/lazurio/apps","connections":"/lazurio/connections"}',
    ).slice(0, 3),
  ).toEqual([
    ["Apps", "/lazurio/apps"],
    ["Files", `${apps}files`],
    ["Integrations", "/lazurio/connections"],
  ]);
  // Anything but a path of the page's own origin is as if it were not there.
  for (const wrong of [
    null,
    "",
    "files",
    "[]",
    '{"files":"https://example.com/"}',
    '{"files":"//example.com"}',
    '{"files":"/\\\\example.com"}',
    '{"files":"javascript:alert(1)"}',
    '{"files":7}',
    '{"unknown":"/lazurio/unknown"}',
  ])
    expect(tools(wrong)).toEqual(tools(null));
  expect(tools(null)[1]).toEqual(["Files", `${apps}files`]);
});
