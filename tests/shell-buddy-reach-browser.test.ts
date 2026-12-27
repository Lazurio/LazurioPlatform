import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";

// F60's addendum of 2026-12-09, through the view in a real Chrome: where
// the page does not reach Buddy's origin, nothing of his is on the page,
// neither a launcher nor a card; once the origin answers and the person
// comes back to the page, the launcher appears and a click opens his
// frame; lost again, the next click's probe takes the bubble away. The
// browser itself decides whether Buddy's origin answers: every request to
// it is failed or fulfilled by the test (a picture, or his page). Skipped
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
const posix = process.platform !== "win32";
const uid = process.getuid?.() ?? -1;
const buddyOrigin = "https://buddy.example.lazurio.io";
// A one-pixel PNG for his picture.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==",
  "base64",
);

async function served() {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "buddy-reach-page.ts")],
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

async function headlessChrome(executable: string, reaches: () => boolean) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "buddy-reach-chrome-")),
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
      "--disable-site-isolation-trials",
      "--disable-features=IsolateOrigins,site-per-process",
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
  cdp.onEvent((event) => {
    if (event.method !== "Fetch.requestPaused" || event.sessionId !== sessionId)
      return;
    const { requestId, request } = event.params as {
      requestId: string;
      request: { url: string };
    };
    const picture = new URL(request.url).pathname === "/assets/avatar.webp";
    void (
      reaches()
        ? cdp.send(
            "Fetch.fulfillRequest",
            {
              requestId,
              responseCode: 200,
              responseHeaders: [
                {
                  name: "content-type",
                  value: picture ? "image/png" : "text/html",
                },
              ],
              body: (picture
                ? pixel
                : Buffer.from("<!doctype html><title>Buddy</title>")
              ).toString("base64"),
            },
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
      { returnByValue: true, expression },
      sessionId,
    )) as { result: { value?: unknown } };
    return result.value;
  };
  return {
    evaluate,
    viewport: (width: number) =>
      cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width, height: 844, deviceScaleFactor: 1, mobile: false },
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

type State = {
  layout: string | null;
  launcherShown: boolean;
  card: boolean;
  frames: number;
};

async function until(
  read: () => Promise<State>,
  done: (state: State) => boolean,
  withinMs: number,
): Promise<State> {
  const started = Date.now();
  for (;;) {
    const state = await read();
    if (done(state)) return state;
    if (Date.now() - started > withinMs)
      throw new Error(`The page never did: ${JSON.stringify(state)}`);
    await Bun.sleep(50);
  }
}

test.skipIf(chrome === null || !posix || uid === 0)(
  "unreached, nothing of Buddy is on the page; reached and back on the page, his launcher appears and opens his frame; lost again, the next click takes the bubble away",
  async () => {
    if (chrome === null) return;
    let reaches = false;
    const server = await served();
    const browser = await headlessChrome(chrome, () => reaches);
    const read = async () =>
      (await browser.evaluate("buddyTest.state()")) as State;
    try {
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      await until(
        async () =>
          ((await browser.evaluate("typeof buddyTest === 'object'")) as boolean)
            ? read()
            : ({ layout: null } as State),
        (state) => state.layout !== null,
        15_000,
      );
      // His picture failed: no launcher, no card, no frame, and a click
      // where it would be reaches nothing.
      await Bun.sleep(500);
      const off = await read();
      expect(off).toEqual({
        layout: "closed",
        launcherShown: false,
        card: false,
        frames: 0,
      });
      await browser.evaluate("buddyTest.click(), true");
      await Bun.sleep(300);
      expect(await read()).toEqual(off);
      // His origin answers, and the person comes back to the page: the
      // launcher appears, closed.
      reaches = true;
      await browser.evaluate("buddyTest.returned(), true");
      const back = await until(read, (state) => state.launcherShown, 10_000);
      expect(back.layout).toBe("closed");
      expect(back.frames).toBe(0);
      for (const width of [390, 1280]) {
        await browser.viewport(width);
        expect((await read()).launcherShown).toBe(true);
      }
      await browser.evaluate("buddyTest.click(), true");
      const on = await until(read, (state) => state.frames === 1, 10_000);
      expect(on.card).toBe(false);
      expect(on.layout).not.toBe("closed");
      // Lost right after: closed, the next click's probe fails and the
      // bubble goes, with no card.
      await browser.evaluate("buddyTest.click(), true");
      await until(read, (state) => state.layout === "closed", 5_000);
      reaches = false;
      await browser.evaluate("buddyTest.click(), true");
      const lost = await until(read, (state) => !state.launcherShown, 10_000);
      expect(lost.card).toBe(false);
      expect(lost.layout).toBe("closed");
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  90_000,
);
