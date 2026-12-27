import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// The Apps home after a dropped connection (#1610), in a real Chrome: the
// catalog read again brings back the whole page, the applications colleagues
// share included, and nothing more is asked once it is whole. Skipped where
// no Chrome is installed; `LAZURIO_TEST_CHROME` names one.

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

const frame =
  '<!doctype html><title>page</title><a id="catalog-home"></a><div id="catalog-favorites"></div><header id="catalog-head"><div id="catalog-head-name"></div></header><p id="catalog-status"></p><div id="catalog-body"></div><div id="toast"></div><script src="/page.js"></script>';

test.skipIf(chrome === null)(
  "the catalog read again after a drop brings back what the account shares, asked once",
  async () => {
    const built = await Bun.build({
      entrypoints: [join(import.meta.dir, "fixtures", "catalog-panel-page.ts")],
      target: "browser",
    });
    if (!built.success) throw new Error("the page did not build");
    const script = (await built.outputs[0]?.text()) ?? "";
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) =>
        new URL(request.url).pathname === "/page.js"
          ? new Response(script, {
              headers: { "content-type": "text/javascript; charset=utf-8" },
            })
          : new Response(frame, { headers: { "content-type": "text/html" } }),
    });
    const profile = await realpath(
      await mkdtemp(join(tmpdir(), "catalog-recovery-chrome-")),
    );
    const child = Bun.spawn(
      [
        chrome as string,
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
    try {
      const cdp = await connectCdp(await chromeDevToolsSocket(profile));
      const { targetId } = (await cdp.send("Target.createTarget", {
        url: `http://127.0.0.1:${server.port}/`,
      })) as { targetId: string };
      const { sessionId } = (await cdp.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      })) as { sessionId: string };
      const evaluate = async (expression: string) =>
        (
          (await cdp.send(
            "Runtime.evaluate",
            { expression, awaitPromise: true, returnByValue: true },
            sessionId,
          )) as { result: { value?: unknown } }
        ).result.value;
      const deadline = Date.now() + 20_000;
      while ((await evaluate("typeof window.catalogTest")) !== "object") {
        if (Date.now() > deadline) throw new Error("the page did not start");
        await Bun.sleep(50);
      }
      const seen = (await evaluate("window.catalogTest.run()")) as Record<
        "before" | "dropped" | "stillDown" | "back" | "later",
        {
          message: string;
          module: boolean;
          shared: boolean;
          asked: { catalog: number; account: number };
        }
      >;
      const whole = { message: "", module: true, shared: true };
      expect(seen.before).toMatchObject(whole);
      expect(seen.dropped).toMatchObject({ module: true, shared: false });
      expect(seen.dropped.message).not.toBe("");
      // A retry that fails too changes nothing and leaves the account alone.
      expect(seen.stillDown).toEqual({
        ...seen.dropped,
        asked: {
          ...seen.dropped.asked,
          catalog: seen.dropped.asked.catalog + 1,
        },
      });
      expect(seen.back).toEqual({
        ...whole,
        asked: {
          catalog: seen.stillDown.asked.catalog + 1,
          account: seen.stillDown.asked.account + 1,
        },
      });
      expect(seen.later).toEqual(seen.back);
    } finally {
      child.kill();
      await child.exited;
      server.stop(true);
      await rm(profile, { recursive: true, force: true });
    }
  },
  60_000,
);
