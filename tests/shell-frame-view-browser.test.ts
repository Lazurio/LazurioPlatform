import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";

// The view preview in the version frame's label, in a real browser (Matěj,
// 2026-12-06: „Přepínač pohledu: postavit teď.“ and „Přepínač pohledu: A,
// ve štítku STAGING“). The page is the frame layer as `<lazurio-buddy>`
// draws it (tests/fixtures/frame-view-page.ts), with the page's cookies, a
// fresh load and the app's `get_app_context` answered by the test. Run in
// headless Chrome over DevTools, as tests/shell-buddy-frame-browser.test.ts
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
    entrypoints: [join(import.meta.dir, "fixtures", "frame-view-page.ts")],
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
        '<!doctype html><title>page</title><body><script src="/page.js"></script>',
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    },
  });
}

async function headlessChrome(executable: string) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "frame-view-chrome-")),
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
      { returnByValue: true, awaitPromise: true, expression },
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

type Read = {
  label: string | null;
  version: string | null;
  button: boolean;
  preview: string | null;
  open: boolean;
  menu: boolean;
  items: { view: string; text: string; checked: string; disabled: boolean }[];
  card: string | null;
  bodyInert: boolean;
  menuInert: boolean | null;
  focusedClass: string | null;
  focused: string | null;
  jar: string;
  reloads: number;
  asked: number;
};

test.skipIf(chrome === null || !posix || uid === 0)(
  "the label switches the view as the approved prototype does, and never claims a view the app does not show",
  async () => {
    if (chrome === null) return;
    const server = await served();
    const browser = await headlessChrome(chrome);
    const read = async () =>
      (await browser.evaluate("frameTest.read()")) as Read;
    const run = (code: string) =>
      browser.evaluate(`(async () => { ${code} })()`);
    const settle = () => Bun.sleep(80);
    try {
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      const started = Date.now();
      while ((await browser.evaluate("typeof frameTest")) !== "object") {
        if (Date.now() - started > 15_000) throw new Error("no page");
        await Bun.sleep(50);
      }

      // A page of a shared Environment that is no Module's app: no switch.
      await run(`frameTest.draw(null)`);
      let page = await read();
      expect(page.button).toBe(false);
      expect(page.menu).toBe(false);

      // STAGING: the version opens "Zobrazit jako", the person's own view
      // checked, the Application User offered once the app says it can.
      await run(`frameTest.draw("STAGING")`);
      page = await read();
      expect(page.version).toBe("STAGING");
      expect(page.button).toBe(true);
      expect(page.open).toBe(false);
      await run(`frameTest.click("button.open")`);
      await settle();
      page = await read();
      expect(page.open).toBe(true);
      expect(page.asked).toBe(1);
      expect(page.items).toEqual([
        {
          view: "admin",
          text: "Admin aplikaceVáš přístup",
          checked: "true",
          disabled: false,
        },
        {
          view: "user",
          text: "Uživatel aplikace",
          checked: "false",
          disabled: false,
        },
        {
          view: "none",
          text: "Bez přístupu",
          checked: "false",
          disabled: false,
        },
      ]);
      expect(page.focused).toBe("admin");
      // Escape closes it; a click outside too.
      await run(`frameTest.key("Escape")`);
      expect((await read()).open).toBe(false);
      await run(`frameTest.click("button.open")`);
      await run(`frameTest.outside()`);
      expect((await read()).open).toBe(false);

      // The Application User: the cookie, and the page loads again.
      await run(`frameTest.click("button.open")`);
      await run(`frameTest.click('[data-view="user"]')`);
      page = await read();
      expect(page.jar).toBe("lazurio-view=user");
      expect(page.reloads).toBe(1);

      // After the load: a fresh layer reads the cookie and the app confirms.
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      while ((await browser.evaluate("typeof frameTest")) !== "object")
        await Bun.sleep(50);
      await run(
        `frameTest.io.jar = "lazurio-view=user"; frameTest.draw("STAGING")`,
      );
      await settle();
      page = await read();
      expect(page.preview).toBe("Náhled: Uživatel aplikace");
      expect(page.jar).toBe("lazurio-view=user");
      expect(page.open).toBe(false);
      // The way back: one click, the cookie goes, the page loads again.
      await run(`frameTest.click(".preview .x")`);
      page = await read();
      expect(page.jar).toBe("");
      expect(page.reloads).toBe(1);

      // An app on an older module kit: a preview it does not confirm goes
      // back to the person's own view by a load, and that load's menu says
      // why, with the Application User greyed.
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      while ((await browser.evaluate("typeof frameTest")) !== "object")
        await Bun.sleep(50);
      await run(
        `frameTest.io.answer = "old"; frameTest.io.jar = "lazurio-view=user"; frameTest.draw("STAGING")`,
      );
      await settle();
      page = await read();
      expect(page.jar).toBe("");
      expect(page.reloads).toBe(1);
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      while ((await browser.evaluate("typeof frameTest")) !== "object")
        await Bun.sleep(50);
      await run(`frameTest.io.answer = "old"; frameTest.draw("STAGING")`);
      await settle();
      page = await read();
      expect(page.preview).toBe(null);
      expect(page.open).toBe(true);
      expect(page.items[1]).toEqual({
        view: "user",
        text: "Uživatel aplikaceTato aplikace to zatím neumí.",
        checked: "false",
        disabled: true,
      });
      await run(`frameTest.click('[data-view="user"]')`);
      expect((await read()).jar).toBe("");
      await run(`frameTest.key("Escape")`);

      // An app that does not answer: the menu opens at once, the
      // Application User waits, and after the short wait it cannot.
      await browser.navigate(`http://127.0.0.1:${server.port}/`);
      while ((await browser.evaluate("typeof frameTest")) !== "object")
        await Bun.sleep(50);
      await run(
        `frameTest.io.answer = "hang"; frameTest.draw("STAGING"); frameTest.click("button.open")`,
      );
      page = await read();
      expect(page.open).toBe(true);
      expect(page.items[1]).toEqual({
        view: "user",
        text: "Uživatel aplikace",
        checked: "false",
        disabled: true,
      });
      await Bun.sleep(450);
      page = await read();
      expect(page.items[1]?.text).toBe(
        "Uživatel aplikaceTato aplikace to zatím neumí.",
      );
      expect(page.items[1]?.disabled).toBe(true);

      // Without access: the gateway's card over the page, no load needed;
      // back to the person's own view in one click.
      await run(`frameTest.click('[data-view="none"]')`);
      page = await read();
      expect(page.card).toBe("K této aplikaci nemáte přístup");
      expect(page.preview).toBe("Náhled: bez přístupu");
      expect(page.jar).toBe("lazurio-view=none");
      expect(page.reloads).toBe(0);
      // The app under the card takes no focus and no input; the card has
      // the focus, and the way back stays in the label.
      expect(page.bodyInert).toBe(true);
      expect(page.focusedClass).toBe("card-button");
      expect(page.menuInert).toBe(true);
      await run(`frameTest.click(".preview .x")`);
      page = await read();
      expect(page.card).toBe(null);
      expect(page.preview).toBe(null);
      expect(page.jar).toBe("");
      expect(page.bodyInert).toBe(false);

      // DEV has the same switch; English says the same.
      await run(`frameTest.draw("DEV", "en")`);
      await run(`frameTest.click("button.open")`);
      page = await read();
      expect(page.version).toBe("DEV");
      // DEV states no person, so the Application User is not offered there,
      // whatever the app says; No access is.
      expect(page.items.map((item) => [item.text, item.disabled])).toEqual([
        ["Application AdminYour access", false],
        ["Application UserNot in DEV, only in STAGING.", true],
        ["No access", false],
      ]);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  90_000,
);
