import { describe, expect, test } from "bun:test";
import type { FilesEntry } from "../src/launchpad/files-view";
import {
  filesShown,
  fileType,
  screenFolder,
} from "../src/launchpad/screen-files-view";
import { parseShell, type Shell } from "../src/shell/contract";
import {
  acceptScreenHostMessage,
  acceptScreenPageMessage,
  isDarkScheme,
  parseScreenHostMessage,
  parseScreenPageMessage,
  screenFrameSource,
  screenHostMessageOf,
  screenHostOrigins,
  screenPagePaths,
  screenPlace,
} from "../src/shell/screen-protocol";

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

  test("the page's messages: ready with its version, navigate with a place, close and unavailable", () => {
    for (const message of [
      { type: "lazurio-screen:ready", version: 1 },
      { type: "lazurio-screen:navigate", at: "Smlouvy" },
      { type: "lazurio-screen:close" },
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
      { type: "lazurio-screen:host", at: "", lang: "cs" },
    ])
      expect(parseScreenPageMessage(wrong)).toBeNull();
  });

  test("the element's message: the place, the language, dark and known colour roles", () => {
    const message = screenHostMessageOf({
      at: "Smlouvy/2026",
      lang: "cs",
      locale: "en",
      dark: true,
      role: (name) =>
        name === "--lazurio-ink"
          ? " #fff "
          : name === "--lazurio-line"
            ? "url(https://example.com/x)"
            : "",
    });
    expect(message).toEqual({
      type: "lazurio-screen:host",
      at: "Smlouvy/2026",
      lang: "cs",
      dark: true,
      theme: { "--lazurio-ink": "#fff" },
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
        theme: { "--lazurio-ink": "url(x)" },
      })?.theme,
    ).toEqual({});
    // Without its own language the element says the document's, and an
    // unusable place is the screen's start.
    expect(
      screenHostMessageOf({
        at: "a\nb",
        lang: null,
        locale: "en",
        dark: false,
        role: () => "",
      }),
    ).toMatchObject({ at: "", lang: "en", theme: {} });
  });

  test("each side hears only the other: its frame on the page's origin, its parent on the Chat's", () => {
    const data = { type: "lazurio-screen:close" };
    const heard = (origin: string, fromFrame: boolean) =>
      acceptScreenPageMessage({ data, origin, fromFrame }, launchpad);
    expect(heard(launchpad, true)).toEqual({ type: "lazurio-screen:close" });
    expect(heard(launchpad, false)).toBeNull();
    expect(heard(chat, true)).toBeNull();

    const origins = screenHostOrigins(shellOf(), launchpad);
    // Neither the Launchpad itself nor Automate, which may place Nová karta.
    expect(origins).toEqual([chat]);
    const hello = { type: "lazurio-screen:hello" };
    const said = (origin: string, fromParent: boolean) =>
      acceptScreenHostMessage({ data: hello, origin, fromParent }, origins);
    expect(said(chat, true)).toBe("hello");
    expect(said(chat, false)).toBeNull();
    expect(said(launchpad, true)).toBeNull();
    expect(said("https://mausbot.vm-01.example.lazurio.io", true)).toBeNull();
    expect(said("null", true)).toBeNull();
    expect(screenHostOrigins(null, launchpad)).toEqual([]);
    expect(screenHostOrigins(shellOf({ chat: null }), launchpad)).toEqual([]);
    expect(screenHostOrigins(shellOf({}, null), launchpad)).toEqual([]);
  });

  test("the frame's address is the current Environment's Launchpad", () => {
    expect(screenPagePaths).toEqual(["/screen/files"]);
    expect(screenFrameSource(shellOf(), `${chat}/x`, "files")?.href).toBe(
      `${launchpad}/screen/files`,
    );
    expect(screenFrameSource(shellOf({}, null), chat, "files")).toBeNull();
    expect(screenFrameSource(null, chat, "files")).toBeNull();
  });

  test("dark is the element's computed color-scheme, the device's where it allows both", () => {
    expect(isDarkScheme("dark", false)).toBe(true);
    expect(isDarkScheme("light", true)).toBe(false);
    expect(isDarkScheme("normal", true)).toBe(false);
    expect(isDarkScheme("light dark", true)).toBe(true);
    expect(isDarkScheme("light dark", false)).toBe(false);
  });
});

describe("the Files screen", () => {
  test("a place names a folder of the Documents, never a hidden one or one outside", () => {
    expect(screenFolder("")).toEqual([]);
    expect(screenFolder("Smlouvy/100 % hotovo")).toEqual([
      "Smlouvy",
      "100 % hotovo",
    ]);
    for (const wrong of ["..", "a/../b", "/etc", "a//b", ".ssh", "a/"])
      expect(screenFolder(wrong)).toBeNull();
  });

  test("a file's type is its short extension", () => {
    expect(
      ["a.pdf", "a.tar.gz", "README", ".env", "a.", "a.příloha1", "a.b c"].map(
        fileType,
      ),
    ).toEqual(["PDF", "GZ", "", "", "", "", ""]);
  });

  test("the search ignores case and diacritics; the type and the order apply to what it found", () => {
    const entry = (
      name: string,
      day: number,
      kind: "file" | "directory" = "file",
    ): FilesEntry => ({
      name,
      kind,
      size: kind === "file" ? 1 : null,
      modifiedAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    });
    const entries = [
      entry("Účty", 1, "directory"),
      entry("Účet 10.pdf", 3),
      entry("Účet 9.pdf", 2),
      entry("ucet.csv", 4),
      entry("Plán.txt", 5),
    ];
    const names = (search: string, type: string, order: "recent" | "name") => {
      const shown = filesShown(entries, { search, type, order }, "cs");
      return [
        shown.folders.map((each) => each.name),
        shown.files.map((each) => each.name),
        shown.types,
        shown.type,
      ];
    };
    expect(names("", "", "recent")).toEqual([
      ["Účty"],
      ["Plán.txt", "ucet.csv", "Účet 10.pdf", "Účet 9.pdf"],
      ["CSV", "PDF", "TXT"],
      "",
    ]);
    expect(names(" UCET ", "PDF", "name")).toEqual([
      [],
      ["Účet 9.pdf", "Účet 10.pdf"],
      ["CSV", "PDF"],
      "PDF",
    ]);
    // A type no found file has is no choice any more.
    expect(names("plan", "PDF", "name")).toEqual([[], ["Plán.txt"], [], ""]);
  });
});
