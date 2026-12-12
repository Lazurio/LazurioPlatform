import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";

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
        '<!doctype html><title>page</title><body style="margin:0;height:100vh"><script src="/page.js"></script>',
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
