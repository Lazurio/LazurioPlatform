import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// The browser tests' wait for a Chrome they started (issue #1545): Chrome
// writes DevToolsActivePort once its port is bound, and a loaded one answers
// /json/version later than browserSocketUrl's 3 s. A stand-in Chrome here
// binds its port, writes the file, and answers only after 5 s.

test("a Chrome that answers its DevTools port late is waited for, not given up on after one 3 s ask", async () => {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "chrome-devtools-")),
  );
  const answersAt = Date.now() + 5_000;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request): Promise<Response> {
      await Bun.sleep(Math.max(0, answersAt - Date.now()));
      return Response.json({
        webSocketDebuggerUrl: `ws://${new URL(request.url).host}/devtools/browser/stand-in`,
      });
    },
  });
  try {
    // The first line is written before the rest, as a reader may see it.
    await writeFile(join(profile, "DevToolsActivePort"), "");
    await Bun.sleep(200);
    await writeFile(
      join(profile, "DevToolsActivePort"),
      `${server.port}\n/devtools/browser/stand-in`,
    );
    // One ask, as the tests did before: it gives up while Chrome is slow.
    await expect(browserSocketUrl(server.port as number)).rejects.toThrow(
      "The operation timed out.",
    );
    expect(await chromeDevToolsSocket(profile, 15_000)).toBe(
      `ws://127.0.0.1:${server.port}/devtools/browser/stand-in`,
    );
  } finally {
    server.stop(true);
    await rm(profile, { recursive: true, force: true });
  }
}, 30_000);

test("a Chrome that never writes its port is reported within the deadline", async () => {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "chrome-devtools-")),
  );
  try {
    await expect(chromeDevToolsSocket(profile, 300)).rejects.toThrow(
      "Chrome did not start",
    );
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
