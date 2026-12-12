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

async function bundle(name: string): Promise<string> {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", name)],
    target: "browser",
  });
  if (!built.success) throw new Error(`${name} did not build`);
  return (await built.outputs[0]?.text()) ?? "";
}

const html = (body: string) =>
  new Response(`<!doctype html><title>page</title><body>${body}`, {
    headers: { "content-type": "text/html" },
  });

async function served() {
  const script = await bundle("buddy-session-page.ts");
  const late = await bundle("buddy-session-late-page.ts");
  // Another origin for a frame on the page, as Nová karta's address is.
  const frame = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      html(
        '<input id="field" style="position:fixed;left:0;top:0;width:200px;height:40px">',
      ),
  });
  const page = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/page.js" || pathname === "/late.js")
        return new Response(pathname === "/page.js" ? script : late, {
          headers: { "content-type": "text/javascript" },
        });
      if (pathname === "/late")
        return html(
          `<iframe id="frame" src="http://localhost:${frame.port}/" style="position:fixed;left:0;top:0;width:300px;height:100px;border:0"></iframe>`,
        );
      return html('<script src="/page.js"></script>');
    },
  });
  return {
    port: page.port,
    stop() {
      page.stop(true);
      frame.stop(true);
    },
  };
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
    /** A real click at a point of the window, as the person's. */
    async click(x: number, y: number) {
      for (const type of ["mousePressed", "mouseReleased"])
        await cdp.send(
          "Input.dispatchMouseEvent",
          { type, x, y, button: "left", clickCount: 1 },
          sessionId,
        );
    },
    /** A real key into whatever has the focus, a frame's field included. */
    async type(text: string) {
      for (const key of text) {
        await cdp.send(
          "Input.dispatchKeyEvent",
          { type: "keyDown", key, text: key },
          sessionId,
        );
        await cdp.send(
          "Input.dispatchKeyEvent",
          { type: "keyUp", key },
          sessionId,
        );
      }
    },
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
      server.stop();
    }
  },
  60_000,
);

test.skipIf(chrome === null || !posix || uid === 0)(
  "a shell that starts late never navigates away from what the person typed in a frame or that has the focus",
  async () => {
    if (chrome === null) return;
    const server = await served();
    const browser = await headlessChrome(chrome, () => "refused");
    const opened = async () => {
      await browser.navigate(`http://127.0.0.1:${server.port}/late`);
      const started = Date.now();
      while (
        !((await browser.evaluate(
          "document.readyState === 'complete' && !!document.getElementById('frame')",
        )) as boolean)
      ) {
        if (Date.now() - started > 15_000) throw new Error("No page");
        await Bun.sleep(50);
      }
      await Bun.sleep(200);
    };
    // The shell's script starts now, after whatever happened before.
    const late = async () => {
      await browser.evaluate(
        "(() => { const s = document.createElement('script'); s.src = '/late.js'; document.body.append(s); return true })()",
      );
      const started = Date.now();
      for (;;) {
        const result = (await browser.evaluate(
          "window.lateShell && window.lateShell.outcome ? window.lateShell : null",
        )) as { outcome: string; went: string[] } | null;
        if (result !== null) return result;
        if (Date.now() - started > 15_000) throw new Error("No outcome");
        await Bun.sleep(50);
      }
    };
    try {
      // Nothing done on the page: his picture fails and the page bounces.
      await opened();
      expect(await late()).toMatchObject({ outcome: "bounced" });
      // Typed into a field of a frame of another origin, then the page's own
      // body took the focus back: no key reached this document, yet the
      // page's user activation holds it.
      await opened();
      await browser.click(20, 20);
      await browser.type("rozepsáno");
      await browser.evaluate(
        "document.activeElement && document.activeElement.blur(), true",
      );
      expect(
        await browser.evaluate("document.activeElement === document.body"),
      ).toBe(true);
      expect(await late()).toEqual({ outcome: "not-now", went: [] });
      // A frame that took the focus without any input (Nová karta's address):
      // the focus holds it.
      await opened();
      await browser.evaluate("document.getElementById('frame').focus(), true");
      expect(
        await browser.evaluate("navigator.userActivation.hasBeenActive"),
      ).toBe(false);
      expect(await late()).toEqual({ outcome: "not-now", went: [] });
    } finally {
      await browser.close();
      server.stop();
    }
  },
  90_000,
);
