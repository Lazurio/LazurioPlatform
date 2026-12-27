import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// The Launchpad's page and its inline script that watches for a page that
// never starts (#1610), in a real browser: a page that starts disarms it, an
// exception or a syntax error in it never keeps the page from starting, and
// a page whose script answers wrongly at first comes back by itself. Skipped
// where no Chrome is installed; `LAZURIO_TEST_CHROME` names one.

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

const marker = "<script data-lazurio-load-retry>";

test.skipIf(chrome === null)(
  "the page starts whatever its load retry does, and the retry ends with the start",
  async () => {
    const built = await Bun.build({
      entrypoints: [
        join(import.meta.dir, "..", "src", "launchpad", "index.html"),
      ],
      target: "browser",
    });
    if (!built.success) throw new Error("the page did not build");
    const files = new Map(
      built.outputs.map((file) => [file.path.replace(/^\.?\//, "/"), file]),
    );
    const page = await [...files]
      .find(([path]) => path.endsWith(".html"))?.[1]
      .text();
    if (page === undefined || !page.includes(marker))
      throw new Error("no load retry in the built page");
    let refusals = 0;
    let documents = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        const html = { headers: { "content-type": "text/html" } };
        if (url.pathname === "/") {
          documents += 1;
          return new Response(
            page.replace(
              marker,
              `${marker}${url.searchParams.get("in") ?? ""}`,
            ),
            html,
          );
        }
        if (url.pathname.endsWith(".js") && refusals-- > 0)
          return new Response("<h1>Sign in</h1>", html);
        const file = files.get(url.pathname);
        return file === undefined
          ? Response.json({ error: "not-found" }, { status: 404 })
          : new Response(file);
      },
    });
    const profile = await realpath(
      await mkdtemp(join(tmpdir(), "load-retry-chrome-")),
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
        url: "about:blank",
      })) as { targetId: string };
      const { sessionId } = (await cdp.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      })) as { sessionId: string };
      const evaluate = async (expression: string) =>
        (
          (await cdp.send(
            "Runtime.evaluate",
            { expression, returnByValue: true },
            sessionId,
          )) as { result: { value?: unknown } }
        ).result.value;
      const started = async (query: string) => {
        documents = 0;
        await cdp.send(
          "Page.navigate",
          { url: `http://127.0.0.1:${server.port}/${query}` },
          sessionId,
        );
        for (let i = 0; i < 200; i += 1) {
          if (
            (await evaluate(
              "location.pathname === '/' && document.documentElement.hasAttribute('data-ready')",
            ).catch(() => false)) === true
          )
            return true;
          await Bun.sleep(50);
        }
        return false;
      };
      for (const broken of ["", "throw new Error('broken');", "((;"]) {
        expect([
          broken,
          await started(`?in=${encodeURIComponent(broken)}`),
        ]).toEqual([broken, true]);
        // Were it still watching, this would show the text and reload.
        expect(
          await evaluate(
            "document.querySelector('script[type=module][src]').dispatchEvent(new Event('error')); document.getElementById('load-retry').hidden",
          ),
        ).toBe(true);
        expect(documents).toBe(1);
      }
      refusals = 1;
      expect(await started("")).toBe(true);
      expect(documents).toBe(2);
    } finally {
      child.kill();
      await child.exited;
      await server.stop(true);
      await rm(profile, { recursive: true, force: true });
    }
  },
  60_000,
);
