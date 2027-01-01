import { describe, expect, test } from "bun:test";
import { parseShell, type Shell } from "../src/shell/contract";
import {
  acceptScreenHostMessage,
  acceptScreenPageMessage,
  isDarkScheme,
  parseScreenHostMessage,
  parseScreenPageMessage,
  type ScreenName,
  screenChatOrigin,
  screenFrameSource,
  screenHostMessageOf,
  screenHostOrigins,
  screenNames,
  screenPagePaths,
  screenPlace,
  screenText,
  settingsSections,
  settingsSectionsOf,
  stepPagePaths,
  stepUrl,
} from "../src/shell/screen-protocol";
import { botsChatOrigin } from "../src/shell/view";

// F36's addendum of 2026-12-26: a screen of the Platform inside Chat. The
// element and the page read every message field by field, the element from
// its own frame on the page's origin, the page from its parent on the origin
// of its Environment's own Chat, and neither posts anywhere else. What they
// do with them runs in a real browser (tests/shell-screen-browser.test.ts).

const launchpad = "https://launchpad.vm-01.example.lazurio.io";
const chat = "https://t3code.vm-01.example.lazurio.io";
const shellOf = (
  apps: object = {},
  current: string | null = "vm-01.example",
): Shell => {
  const shell = parseShell({
    schema: "lazurio.shell.v1",
    locale: "cs",
    current,
    operator: { initials: "EU", login: "example-user", avatar: null },
    environments: [
      {
        id: "vm-01.example",
        label: null,
        kind: "work",
        organizations: ["example"],
        assignee: "example-user",
        apps: {
          apps: `${launchpad}/`,
          chat: `${chat}/`,
          automate: "https://mausbot.vm-01.example.lazurio.io/",
          ...apps,
        },
      },
    ],
    organizations: [
      {
        slug: "example",
        name: "Example Company",
        avatar: null,
        dashboard: "https://dashboard.lazurio.ai/orgs/example",
      },
    ],
    dashboard: "https://dashboard.lazurio.ai/",
    account: "https://dashboard.lazurio.ai/settings",
    addOrganization: null,
  });
  if (shell === null) throw new Error("The fixture is a shell document");
  return shell;
};

describe("the screen protocol", () => {
  test("a place is text without control characters, of a bounded length", () => {
    for (const good of ["", "Smlouvy/2026", "100 % hotovo", "a?b#c&d"])
      expect(screenPlace(good)).toBe(good);
    for (const wrong of [null, 7, "a\nb", "\u0000", "x".repeat(8193)])
      expect(screenPlace(wrong)).toBeNull();
  });

  test("the page's messages: ready with its version, navigate with a place, close, changed, its height and unavailable", () => {
    for (const message of [
      { type: "lazurio-screen:ready", version: 1 },
      { type: "lazurio-screen:navigate", at: "Smlouvy" },
      { type: "lazurio-screen:close" },
      { type: "lazurio-screen:changed" },
      { type: "lazurio-screen:height", height: 1 },
      { type: "lazurio-screen:height", height: 10_000 },
      { type: "lazurio-screen:unavailable" },
    ]) {
      expect(parseScreenPageMessage({ ...message, extra: "x" })).toEqual(
        message as never,
      );
    }
    for (const wrong of [
      null,
      "lazurio-screen:close",
      [],
      {},
      { type: "lazurio-new-tab:ready", version: 1 },
      { type: "lazurio-screen:ready" },
      { type: "lazurio-screen:navigate" },
      { type: "lazurio-screen:navigate", at: "a\nb" },
      { type: "lazurio-screen:height" },
      { type: "lazurio-screen:height", height: "148" },
      { type: "lazurio-screen:height", height: 0 },
      { type: "lazurio-screen:height", height: Number.NaN },
      { type: "lazurio-screen:height", height: 10_001 },
      { type: "lazurio-screen:host", at: "", lang: "cs" },
    ])
      expect(parseScreenPageMessage(wrong)).toBeNull();
  });

  test("the element's message: the place, the language, dark and known colour roles", () => {
    const message = screenHostMessageOf({
      screen: "files",
      at: "Smlouvy/2026",
      lang: "cs",
      locale: "en",
      dark: true,
      has: () => false,
      role: (name) =>
        name === "--foreground"
          ? " #fff "
          : name === "--border"
            ? "url(https://example.com/x)"
            : name === "font-size"
              ? "17px"
              : "",
    });
    expect(message).toEqual({
      type: "lazurio-screen:host",
      at: "Smlouvy/2026",
      lang: "cs",
      dark: true,
      theme: { "--foreground": "#fff", "font-size": "17px" },
    });
    expect(parseScreenHostMessage(message)).toEqual(message);
    for (const wrong of [
      { ...message, at: 1 },
      { ...message, lang: "de" },
      { ...message, dark: "yes" },
      { ...message, theme: null },
      { ...message, type: "lazurio-new-tab:host" },
    ])
      expect(parseScreenHostMessage(wrong)).toBeNull();
    // A colour that is none is left out.
    expect(
      parseScreenHostMessage({
        ...message,
        theme: { "--foreground": "url(x)", "--unknown": "#fff" },
      })?.theme,
    ).toEqual({});
    // Without its own language the element says the document's, and an
    // unusable place is the screen's start.
    expect(
      screenHostMessageOf({
        screen: "files",
        at: "a\nb",
        lang: null,
        locale: "en",
        dark: false,
        has: () => false,
        role: () => "",
      }),
    ).toMatchObject({ at: "", lang: "en", theme: {} });
  });

  test("compose: a text for a new conversation", () => {
    const longest = "x".repeat(16_384);
    for (const text of ["a", " ", "Řádek\n\tdruhý 🙂", longest]) {
      expect(screenText(text)).toBe(text);
      expect(
        parseScreenPageMessage({
          type: "lazurio-screen:compose",
          text,
          project: "x",
        }),
      ).toEqual({ type: "lazurio-screen:compose", text });
    }
    for (const text of [
      undefined,
      null,
      7,
      "",
      `${longest}x`,
      "a\r\nb",
      "a\u0000",
      "a\u001b[1m",
      "a\u007f",
    ])
      expect(
        parseScreenPageMessage({ type: "lazurio-screen:compose", text }),
      ).toBeNull();
  });

  test("what the app says of itself: `true` for an attribute it has, nothing for one it has not", () => {
    const says = (...flags: readonly string[]) =>
      screenHostMessageOf({
        screen: "settings",
        at: null,
        lang: "cs",
        locale: "cs",
        dark: false,
        has: (flag) => flags.includes(flag),
        role: () => "",
      });
    const plain = says();
    for (const flag of ["compose", "phone", "fit"]) {
      expect(says(flag)).toEqual({ ...plain, [flag]: true });
      expect(parseScreenHostMessage(says(flag))).toEqual(says(flag));
      expect(plain).not.toHaveProperty(flag);
      // Anything but `true` is an app that does not say it.
      for (const wrong of [false, "true", 1, null])
        expect(parseScreenHostMessage({ ...plain, [flag]: wrong })).toEqual(
          plain,
        );
    }
    expect(says("compose", "phone")).toEqual({
      ...plain,
      compose: true,
      phone: true,
    });
  });

  test("only Settings hears that it is one part of a page of the app", () => {
    const hears = (screen: ScreenName | null) => {
      const { compose, phone, fit } = screenHostMessageOf({
        screen,
        at: null,
        lang: "cs",
        locale: "cs",
        dark: false,
        has: () => true,
        role: () => "",
      });
      return { compose, phone, fit };
    };
    for (const screen of [...screenNames, null])
      expect(hears(screen)).toEqual({
        compose: true,
        phone: true,
        fit: screen === "settings" ? true : undefined,
      });
  });

  test("each side hears only the other: its frame on the page's origin, its parent on the Chat's", () => {
    const data = { type: "lazurio-screen:close" };
    const heard = (origin: string, fromFrame: boolean) =>
      acceptScreenPageMessage({ data, origin, fromFrame }, launchpad);
    expect(heard(launchpad, true)).toEqual({ type: "lazurio-screen:close" });
    expect(heard(launchpad, false)).toBeNull();
    expect(heard(chat, true)).toBeNull();

    const origins = screenHostOrigins(shellOf(), launchpad);
    // Chat and Bots of this Environment, not the Launchpad itself.
    const bots = "https://mausbot.vm-01.example.lazurio.io";
    expect(origins).toEqual([chat, bots]);
    const hello = { type: "lazurio-screen:hello" };
    const said = (origin: string, fromParent: boolean) =>
      acceptScreenHostMessage({ data: hello, origin, fromParent }, origins);
    expect(said(chat, true)).toBe("hello");
    expect(said(chat, false)).toBeNull();
    expect(said(launchpad, true)).toBeNull();
    expect(said(bots, true)).toBe("hello");
    expect(said(bots, false)).toBeNull();
    expect(said("https://mausbot.vm-02.example.lazurio.io", true)).toBeNull();
    expect(said("https://t3code.vm-02.example.lazurio.io", true)).toBeNull();
    expect(said("null", true)).toBeNull();
    expect(screenHostOrigins(null, launchpad)).toEqual([]);
    expect(screenHostOrigins(shellOf({ chat: null }), launchpad)).toEqual([
      bots,
    ]);
    expect(screenHostOrigins(shellOf({ automate: null }), launchpad)).toEqual([
      chat,
    ]);
    // The way back from a page opened by itself is always to Chat.
    expect(screenChatOrigin(shellOf(), launchpad)).toBe(chat);
    expect(screenChatOrigin(shellOf({ chat: null }), launchpad)).toBeNull();
    expect(screenHostOrigins(shellOf({}, null), launchpad)).toEqual([]);
  });

  test("the frame's address is the current Environment's Launchpad", () => {
    expect(screenPagePaths).toEqual([
      "/screen/files",
      "/screen/apps",
      "/screen/connections",
      "/screen/settings",
    ]);
    expect(screenFrameSource(shellOf(), `${chat}/x`, "files")?.href).toBe(
      `${launchpad}/screen/files`,
    );
    expect(screenFrameSource(shellOf({}, null), chat, "files")).toBeNull();
    expect(screenFrameSource(null, chat, "files")).toBeNull();
  });

  test("a step has an address of its own, which says where and nothing else", () => {
    expect(stepPagePaths).toEqual(["/step/connections", "/step/settings"]);
    expect(stepUrl("connections", "again/linear/user/a b")).toBe(
      "/step/connections?at=again%2Flinear%2Fuser%2Fa%20b",
    );
  });

  test("Settings have skills only where there is an Organization, or the Environment is the person's own", () => {
    const here = (kind: "work" | "personal", organizations: string[]) => {
      const shell = shellOf();
      return settingsSectionsOf({
        ...shell,
        environments: shell.environments.map((each) => ({
          ...each,
          kind,
          organizations,
        })),
      });
    };
    expect(here("work", ["example"])).toEqual(settingsSections);
    expect(here("personal", [])).toEqual(settingsSections);
    const without = settingsSections.filter((name) => name !== "skills");
    expect(here("work", [])).toEqual(without);
    expect(settingsSectionsOf(shellOf({}, null))).toEqual(without);
    expect(settingsSectionsOf(null)).toEqual(without);
  });

  test("dark is the element's computed color-scheme, the device's where it allows both", () => {
    expect(isDarkScheme("dark", false)).toBe(true);
    expect(isDarkScheme("light", true)).toBe(false);
    expect(isDarkScheme("normal", true)).toBe(false);
    expect(isDarkScheme("light dark", true)).toBe(true);
    expect(isDarkScheme("light dark", false)).toBe(false);
  });
});

test("Bots know the origin of their own Chat, and of none where they have no switch to it", () => {
  const chat = "https://t3code.vm-01.example.lazurio.io";
  const here = "https://mausbot.vm-01.example.lazurio.io";
  const withPanel = (apps = {}) =>
    ({ ...shellOf(apps), chatPanel: true }) as const;
  expect(botsChatOrigin(withPanel(), here)).toBe(chat);
  expect(botsChatOrigin(withPanel({ chat: null }), here)).toBeNull();
  expect(botsChatOrigin(shellOf(), here)).toBeNull();
});
