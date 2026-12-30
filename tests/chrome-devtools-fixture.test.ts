import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl } from "../src/browser/people/cdp";
import { chromeDevToolsSocket, testChrome } from "./fixtures/chrome-devtools";

test("an explicit Chrome path wins verbatim, even when it cannot be found", () => {
  for (const path of ["/custom/chrome", "/missing", " "]) {
    expect(
      testChrome(path, () => {
        throw new Error("unexpected PATH lookup");
      }),
    ).toBe(path);
  }
});

test("an empty override uses the first installed browser, or none", () => {
  const commands = [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ];
  for (let first = 0; first <= commands.length; first++) {
    const installed = commands.slice(first);
    const asked: string[] = [];
    const chrome = testChrome("", (name) => {
      asked.push(name);
      return installed.includes(name) ? `/bin/${name}` : null;
    });
    expect(chrome).toBe(
      first === commands.length ? null : `/bin/${commands[first]}`,
    );
    expect(asked).toEqual(commands.slice(0, first + 1));
  }
});

// The browser tests' wait for a Chrome they started (issue #1545): Chrome
// writes DevToolsActivePort once its port is bound, and a loaded one answers
// /json/version later than browserSocketUrl's 3 s. Stand-in Chromes here
// bind a port, answer /json/version with their own socket, and the test
// writes the file as Chrome would.

/** A stand-in Chrome answering, after `delayMs`, with its socket at `id`. */
function standIn(id: string, delayMs = 0) {
  const answersAt = Date.now() + delayMs;
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request): Promise<Response> {
      await Bun.sleep(Math.max(0, answersAt - Date.now()));
      return Response.json({
        webSocketDebuggerUrl: `ws://${new URL(request.url).host}/devtools/browser/${id}`,
      });
    },
  });
}

async function withProfile(use: (profile: string) => Promise<void>) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "chrome-devtools-")),
  );
  try {
    await use(profile);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

test("a Chrome that answers its DevTools port late is waited for, not given up on after one 3 s ask", async () => {
  const chrome = standIn("own", 5_000);
  try {
    await withProfile(async (profile) => {
      await writeFile(
        join(profile, "DevToolsActivePort"),
        `${chrome.port}\n/devtools/browser/own`,
      );
      // One ask, as the tests did before: it gives up while Chrome is slow.
      await expect(browserSocketUrl(chrome.port as number)).rejects.toThrow(
        "The operation timed out.",
      );
      expect(await chromeDevToolsSocket(profile, 15_000)).toBe(
        `ws://127.0.0.1:${chrome.port}/devtools/browser/own`,
      );
    });
  } finally {
    chrome.stop(true);
  }
}, 30_000);

test("a port file read while Chrome writes it is not used: another browser on the partial port is never taken", async () => {
  // Another browser listens where a partial read of the port points.
  const other = standIn("other");
  const chrome = standIn("own");
  try {
    await withProfile(async (profile) => {
      const file = join(profile, "DevToolsActivePort");
      // The port alone, then the port with part of the path: Chrome is
      // still writing.
      await writeFile(file, `${other.port}`);
      const socket = chromeDevToolsSocket(profile, 10_000);
      await Bun.sleep(300);
      await writeFile(file, `${other.port}\n/devtools/browser/ow`);
      await Bun.sleep(300);
      await writeFile(file, `${chrome.port}\n/devtools/browser/own`);
      expect(await socket).toBe(
        `ws://127.0.0.1:${chrome.port}/devtools/browser/own`,
      );
    });
  } finally {
    other.stop(true);
    chrome.stop(true);
  }
});

test("a Chrome that never writes its port is reported within the deadline", async () => {
  await withProfile(async (profile) => {
    await expect(chromeDevToolsSocket(profile, 300)).rejects.toThrow(
      "Chrome did not start",
    );
  });
});

test("an ask still running at the deadline ends with it", async () => {
  const chrome = standIn("own", 2_000);
  try {
    await withProfile(async (profile) => {
      await writeFile(
        join(profile, "DevToolsActivePort"),
        `${chrome.port}\n/devtools/browser/own`,
      );
      const started = Date.now();
      await expect(chromeDevToolsSocket(profile, 300)).rejects.toThrow(
        "Chrome did not start",
      );
      expect(Date.now() - started).toBeLessThan(1_000);
    });
  } finally {
    chrome.stop(true);
  }
});
