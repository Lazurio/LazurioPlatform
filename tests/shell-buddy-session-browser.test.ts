import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// F60's addendum of 2026-12-10 (A10, variant d) in a real Chrome: the page's
// `no-cors` request to Buddy's origin resolves whatever the gateway answers,
// a 401 without a body included, and only a network error (no tailnet)
// rejects it. So a reachable origin bounces the page once through his
// sign-in and an unreachable one leaves it alone. Every request to his
// origin is failed or fulfilled by the test. Skipped where no Chrome is
// installed; `LAZURIO_TEST_CHROME` names one.

const chrome: string | null = (() => {
  const named = process.env.LAZURIO_TEST_CHROME;
  if (named !== undefined && named !== "") return named;
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (process.platform === "darwin" && existsSync(mac)) return mac;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const found = Bun.which(name);
    if (found !== null) return found;
  }
  return null;
})();
const posix = process.platform !== "win32";
const uid = process.getuid?.() ?? -1;
const buddyOrigin = "https://buddy.example.lazurio.io";

async function served() {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "buddy-session-page.ts")],
    target: "browser",
  });
  if (!built.success) throw new Error("The page did not build");
  const script = await built.outputs[0]?.text();
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname === "/page.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript" },
        });
      return new Response(
        '<!doctype html><title>page</title><body><script src="/page.js"></script>',
        { headers: { "content-type": "text/html" } },
      );
    },
  });
}

type Answer = "refused" | "unreachable";

async function headlessChrome(executable: string, answer: () => Answer) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "buddy-session-chrome-")),
  );
  const child = Bun.spawn(
    [
      executable,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  const asked: string[] = [];
  cdp.onEvent((event) => {
    if (event.method !== "Fetch.requestPaused" || event.sessionId !== sessionId)
      return;
    const { requestId, request } = event.params as {
      requestId: string;
      request: { url: string };
    };
    asked.push(new URL(request.url).pathname);
    void (
      answer() === "refused"
        ? // The gateway's answer to a refused fetch: 401 without a body.
          cdp.send(
            "Fetch.fulfillRequest",
            { requestId, responseCode: 401, responseHeaders: [] },
            sessionId,
          )
        : cdp.send(
            "Fetch.failRequest",
            { requestId, errorReason: "AddressUnreachable" },
            sessionId,
          )
    ).catch(() => undefined);
  });
  await cdp.send(
    "Fetch.enable",
    { patterns: [{ urlPattern: `${buddyOrigin}/*` }] },
    sessionId,
  );
  const evaluate = async (expression: string): Promise<unknown> => {
    const { result } = (await cdp.send(
      "Runtime.evaluate",
      { returnByValue: true, awaitPromise: true, expression },
      sessionId,
    )) as { result: { value?: unknown } };
    return result.value;
  };
  return {
    asked,
    evaluate,
    navigate: (url: string) => cdp.send("Page.navigate", { url }, sessionId),
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
}

test.skipIf(chrome === null || !posix || uid === 0)(
  "a refusing gateway is reachable and the page bounces once; an unreachable one leaves the page alone",
  async () => {
    if (chrome === null) return;
    let answer: Answer = "refused";
    const server = await served();
    const browser = await headlessChrome(chrome, () => answer);
    try {
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      const started = Date.now();
      while (
        !((await browser.evaluate(
          "typeof sessionTest === 'object'",
        )) as boolean)
      ) {
        if (Date.now() - started > 15_000) throw new Error("No page");
        await Bun.sleep(50);
      }
      expect(await browser.evaluate("sessionTest.run()")).toEqual({
        outcome: "bounced",
        went: [
          `https://example.lazurio.io/oauth2/start?rd=${encodeURIComponent(
            "https://notes.vm-01.example.lazurio.io/items/42",
          )}`,
        ],
      });
      answer = "unreachable";
      expect(await browser.evaluate("sessionTest.run()")).toEqual({
        outcome: "unreachable",
        went: [],
      });
      expect(browser.asked).toEqual(["/signed-in", "/signed-in"]);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);
