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
import { columnHead, panelTools, products } from "../src/shell/view";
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

test("`updateTo` in lazurio.shell.v1: optional and additive, a version or null, refused in another shape or without a current Environment, and the account keeps it", () => {
  expect(parsed()).not.toHaveProperty("updateTo");
  expect(parsed({ updateTo: null })).toEqual(parsed());
  for (const updateTo of ["1.0.0", "0.1.44", "1.2.3-rc.1"]) {
    expect(parsed({ updateTo })).toEqual({ ...parsed(), updateTo });
    expect(mergeAccount(parsed({ updateTo }), account).updateTo).toBe(updateTo);
  }
  for (const wrong of ["", "v1.0.0", "1.0", `1.0.0-${"a".repeat(64)}`, 1, {}])
    expect(parseShell({ ...input, updateTo: wrong })).toBeNull();
  for (const updateTo of [null, "1.0.0"])
    expect(parseShell({ ...input, current: null, updateTo })).toBeNull();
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

const bots = own.apps.apps.replace("launchpad.", "mausbot.");
const chat = own.apps.chat as string;
const withBots = (extra: object = {}, apps: object = {}) =>
  parsed({
    environments: [{ ...own, apps: { ...own.apps, automate: bots, ...apps } }],
    ...extra,
  });

// F36's addendum of 2026-12-29: the switch Lazurio Chat · Lazurio Bots.
test("the switch offers the product the page is and the other one the Environment has, only where the new Chat is permitted", () => {
  const on = withBots({ chatPanel: true });
  const at = (shell: Shell, active: string | null, locale: "cs" | "en") =>
    products(shell, shellMessages(locale), active).map(
      ({ name, href, current }) => [name, href, current],
    );
  for (const locale of ["cs", "en"] as const) {
    expect(at(on, "chat", locale)).toEqual([
      ["Lazurio Chat", "/", true],
      ["Lazurio Bots", bots, false],
    ]);
    expect(at(on, "automate", locale)).toEqual([
      ["Lazurio Chat", chat, false],
      ["Lazurio Bots", "/", true],
    ]);
  }
  expect(
    at(withBots({ chatPanel: true }, { automate: null }), "chat", "en"),
  ).toEqual([["Lazurio Chat", "/", true]]);
  expect(at(withBots(), "chat", "en")).toEqual([]);
  for (const other of [null, "", "apps", "settings"])
    expect(at(on, other, "en")).toEqual([]);
});

test("a host with the switch has no row for Bots, and a tile under its name; any other keeps Automate", () => {
  const last = (locale: "cs" | "en", product: boolean, tiles: boolean) =>
    panelTools(
      withBots({ chatPanel: true }),
      shellMessages(locale),
      {},
      { product, tiles },
    ).at(-1)?.label;
  expect(last("en", true, false)).toBe("Integrations");
  for (const locale of ["cs", "en"] as const)
    expect(last(locale, true, true)).toBe("Lazurio Bots");
  for (const tiles of [false, true]) {
    expect(last("en", false, tiles)).toBe("Automate");
    expect(last("cs", false, tiles)).toBe("Automatizace");
  }
});

test("Lazurio Bots beside the new Chat has the switch of products and that Chat's Settings; without it nothing changes", () => {
  const setup = { ai: "missing", github: "connected", content: "ready" };
  const head = (extra: object, active: string, settings: string | null) =>
    columnHead(withBots({ setup, ...extra }), shellMessages("cs"), {
      space: null,
      active,
      settings,
    });
  const now = head({ chatPanel: true }, "automate", null);
  expect(now).toMatchObject({ tabs: null, product: true });
  expect(now?.gear.href).toBe(`${chat}settings/lazurio/environment`);
  expect(now?.setup?.href).toBe(`${chat}settings/lazurio/start`);
  expect(head({ chatPanel: true }, "automate", "/own")?.gear.href).toBe("/own");

  // What the head of MausBot is today, word for word.
  const { apps } = own.apps;
  const today = head({}, "automate", null);
  expect(today).not.toHaveProperty("product");
  expect(today?.tabs).toEqual([
    { app: "chat", label: "Chat", href: chat, missing: null, active: false },
    {
      app: "apps",
      label: "Aplikace",
      href: apps,
      missing: null,
      active: false,
    },
    {
      app: "automate",
      label: "Automatizace",
      href: bots,
      missing: null,
      active: true,
    },
  ]);
  expect(today?.gear).toEqual({
    href: `${apps}settings`,
    label: "Nastavení Pracovního Prostředí",
    current: false,
  });
  expect(today?.setup).toMatchObject({
    text: "Dokončit nastavení (2 ze 3)",
    href: `${apps}settings/start`,
  });
  // Apps and the older Chat keep the switch also beside the new Chat.
  for (const active of ["apps", "chat"])
    expect(head({ chatPanel: true }, active, null)).toEqual(
      head({}, active, null),
    );
});
