import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { viewScript } from "../src/browser/people/bundle";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";
import { viewPage } from "../src/browser/people/page";

// The "?" in the label of a Module's version (Matěj, 2026-12-07), in a real
// browser: it plays Lazurio's explanation of DEV, STAGING and PROD where the
// page has the guide, and is otherwise a link to the documentation that
// opens in a new tab; it takes a click, while the rest of the frame lets
// every click through to the page. A page with no version has no "?". Run
// in headless Chrome over DevTools, as tests/shell-buddy-frame-browser.test.ts
// does; skipped where no Chrome is installed. `LAZURIO_TEST_CHROME` names one.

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

async function served() {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "frame-layer-page.ts")],
    target: "browser",
  });
  if (!built.success) throw new Error("The page did not build");
  const script = await built.outputs[0]?.text();
  if (script === undefined) throw new Error("The page did not build");
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname === "/page.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        });
      return new Response(
        '<!doctype html><title>page</title><body style="margin:0;height:100vh"><button style="width:100%;height:44px">Save</button><script src="/page.js"></script>',
        { headers: { "content-type": "text/html" } },
      );
    },
  });
}

/** A headless Chrome of its own profile with one tab. */
async function headlessChrome(executable: string) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "frame-help-chrome-")),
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
      // The runners' Linux user namespaces refuse Chrome's own sandbox;
      // only this test's loopback page is opened.
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  const started = Date.now();
  while (!existsSync(portFile)) {
    if (Date.now() - started > 45_000) throw new Error("Chrome did not start");
    await Bun.sleep(100);
  }
  const port = Number((await readFile(portFile, "utf8")).split("\n")[0]);
  const cdp = await connectCdp(await browserSocketUrl(port));
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  const evaluate = async (expression: string): Promise<unknown> => {
    const { result } = (await cdp.send(
      "Runtime.evaluate",
      { returnByValue: true, expression },
      sessionId,
    )) as { result: { value?: unknown } };
    return result.value;
  };
  return {
    evaluate,
    phone: () =>
      cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 320, height: 640, deviceScaleFactor: 1, mobile: false },
        sessionId,
      ),
    navigate: (url: string) => cdp.send("Page.navigate", { url }, sessionId),
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
}

/** Polls `read` until `done`, at most `withinMs`. */
async function until<A>(
  read: () => Promise<A>,
  done: (value: A) => boolean,
  withinMs: number,
): Promise<A> {
  const started = Date.now();
  for (;;) {
    const value = await read().catch(() => undefined);
    if (value !== undefined && done(value)) return value;
    if (Date.now() - started > withinMs) throw new Error("The page never did");
    await Bun.sleep(50);
  }
}

type Help = {
  href: string | null;
  target: string | null;
  rel: string | null;
  label: string | null;
  text: string | null;
  hit: string;
} | null;

test.skipIf(chrome === null || !posix || uid === 0)(
  'the version\'s "?" opens the explanation in a new tab and is the only part of the frame that takes a click',
  async () => {
    if (chrome === null) return;
    const server = await served();
    const browser = await headlessChrome(chrome);
    try {
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      await until(
        () => browser.evaluate("typeof frameTest === 'object'"),
        (ready) => ready === true,
        15_000,
      );
      await browser.evaluate("frameTest.draw('staging', 'cs')");
      const staging = (await browser.evaluate("frameTest.help()")) as Help;
      expect(staging).toEqual({
        href: "https://documentation.lazurio.ai/cs/guide/app-versions/?utm_source=frame&utm_medium=product&utm_campaign=app-versions",
        target: "_blank",
        rel: "noopener noreferrer",
        label: "Co znamená STAGING?",
        text: "?",
        hit: "help",
      });
      // The toolbar fills the top row. The relocated help link still takes
      // clicks, and the same point on the row above still reaches Save.
      expect(
        await browser.evaluate(`(() => {
          const link = document.querySelector("[data-lazurio-page-frame]").shadowRoot.querySelector("a.help");
          const { left, width, top } = link.getBoundingClientRect();
          const save = document.querySelector("button");
          const { bottom } = save.getBoundingClientRect();
          return top >= bottom && document.elementFromPoint(left + width / 2, 10) === save;
        })()`),
      ).toBe(true);
      // Where the page has the guide, the "?" plays Lazurio's explanation
      // and the link does not open as well; where it has none, the link
      // opens the documentation.
      expect(await browser.evaluate("frameTest.clickHelp(true)")).toEqual({
        opens: false,
        asked: 1,
      });
      expect(await browser.evaluate("frameTest.clickHelp(false)")).toEqual({
        opens: true,
        asked: 2,
      });
      // The frame itself never takes a click: the page's middle is the page's.
      expect(await browser.evaluate("frameTest.middle()")).toBe("BODY");
      await browser.evaluate("frameTest.draw('dev', 'en')");
      expect(
        ((await browser.evaluate("frameTest.help()")) as Help)?.label,
      ).toBe("What does DEV mean?");
      // Only whose Environment it is (0248): no version, no "?".
      await browser.evaluate("frameTest.draw(null, 'cs')");
      expect(await browser.evaluate("frameTest.help()")).toBeNull();
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);

// Both the panel and the standalone window run view.js without the shell.
test.skipIf(chrome === null || !posix || uid === 0)(
  "the browser toolbar keeps one focused help link until the version disappears",
  async () => {
    if (chrome === null) return;
    const script = viewScript();
    const path = `/t/${"A".repeat(32)}`;
    const info = (version: "dev" | "staging" | null) =>
      JSON.stringify({
        t: "info",
        version,
        url: "https://example.test/",
        title: "Notes",
        favicon: null,
        canGoBack: false,
        canGoForward: false,
        loading: false,
      });
    const server = Bun.serve({
      id: "version-help-toolbar",
      hostname: "127.0.0.1",
      port: 0,
      fetch(request, server) {
        const route = new URL(request.url).pathname;
        if (route === `${path}/live` && server.upgrade(request)) return;
        if (route === "/assets/view.js")
          return new Response(script, {
            headers: { "content-type": "text/javascript" },
          });
        return new Response(viewPage(), {
          headers: { "content-type": "text/html" },
        });
      },
      websocket: {
        open(socket) {
          socket.subscribe("tab");
          socket.send(info("dev"));
        },
        message() {
          // Client input is irrelevant to this view-only fixture.
        },
      },
    });
    const browser = await headlessChrome(chrome);
    try {
      await browser.phone();
      await browser.navigate(`http://127.0.0.1:${server.port}${path}`);
      const waitFor = (version: string) =>
        until(
          () =>
            browser.evaluate(
              "document.getElementById('version-text')?.textContent",
            ),
          (text) => text === version,
          5000,
        );
      await waitFor("DEV");
      const cs =
        (await browser.evaluate("document.documentElement.lang")) === "cs";
      expect(
        await browser.evaluate(`(() => {
        const link = document.querySelector('#version-label a');
        link.focus();
        return [link.textContent, link.href, link.target, link.rel, link.ariaLabel];
      })()`),
      ).toEqual([
        "?",
        `https://documentation.lazurio.ai/${cs ? "cs" : "en"}/guide/app-versions/?utm_source=frame&utm_medium=product&utm_campaign=app-versions`,
        "_blank",
        "noopener noreferrer",
        cs ? "Co znamená DEV?" : "What does DEV mean?",
      ]);
      server.publish("tab", info("staging"));
      await waitFor("STAGING");
      expect(await browser.evaluate("document.activeElement.ariaLabel")).toBe(
        cs ? "Co znamená STAGING?" : "What does STAGING mean?",
      );
      expect(
        await browser.evaluate(
          "document.querySelector('header').scrollWidth <= innerWidth && document.getElementById('address').clientWidth > 90",
        ),
      ).toBe(true);
      server.publish("tab", info(null));
      await waitFor("");
      expect(
        await browser.evaluate(`(() => {
        const link = document.querySelector('#version-label a');
        document.getElementById('reload').focus();
        link.focus();
        return !link.getClientRects().length && document.activeElement !== link;
      })()`),
      ).toBe(true);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);
