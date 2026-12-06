import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";

// The view preview changes the page only the browser's ordinary way
// (coordinator of the personal modules, 2026-12-06): the app's own guard of
// unsaved work ("leave the page?") applies, the overlay adds no question of
// its own, and a person who stays keeps the view and the label as they were.
// The page (tests/fixtures/frame-leave-page.ts) uses the page's real cookies
// and loads; the server records the cookie of every page it serves. Headless
// Chrome over DevTools, as tests/shell-buddy-frame-browser.test.ts; skipped
// where no Chrome is installed. `LAZURIO_TEST_CHROME` names one.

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

async function served(pages: string[]) {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "frame-leave-page.ts")],
    target: "browser",
  });
  if (!built.success) throw new Error("The page did not build");
  const script = await built.outputs[0]?.text();
  if (script === undefined) throw new Error("The page did not build");
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/page.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        });
      const cookie = request.headers.get("cookie") ?? "";
      if (url.pathname === "/api/agent-tools/get_app_context") {
        // A page reached with `?old` is an app on an older module kit, which
        // answers late enough for the test to touch the page first.
        if ((request.headers.get("referer") ?? "").includes("old"))
          return Bun.sleep(1500).then(() =>
            Response.json({ ok: true, data: { app_role: "admin" } }),
          );
        const preview = /(?:^|; )lazurio-view=user(?:;|$)/.test(cookie);
        return Response.json({
          ok: true,
          data: { preview_supported: true, preview: preview ? "user" : null },
        });
      }
      // Only the page itself counts, not the browser's own asks (favicon).
      if (url.pathname !== "/") return new Response("", { status: 404 });
      // `?elsewhere` is the same page reached another way.
      pages.push(cookie);
      return new Response(
        '<!doctype html><title>page</title><body><p>app</p><script src="/page.js"></script>',
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    },
  });
}

async function headlessChrome(executable: string) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "frame-leave-chrome-")),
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
  await cdp.send("Page.enable", {}, sessionId);
  // The answer to the next "leave the page?", and how many were asked.
  const dialogs = { accept: false, asked: 0 };
  cdp.onEvent((event) => {
    if (
      event.method !== "Page.javascriptDialogOpening" ||
      event.sessionId !== sessionId
    )
      return;
    dialogs.asked++;
    void cdp
      .send(
        "Page.handleJavaScriptDialog",
        { accept: dialogs.accept },
        sessionId,
      )
      .catch(() => undefined);
  });
  const evaluate = async (expression: string): Promise<unknown> => {
    const { result } = (await cdp.send(
      "Runtime.evaluate",
      { returnByValue: true, awaitPromise: true, expression },
      sessionId,
    )) as { result: { value?: unknown } };
    return result.value;
  };
  // A real click on the page gives it the activation that "leave the
  // page?" needs.
  const activate = async () => {
    for (const type of ["mousePressed", "mouseReleased"])
      await cdp.send(
        "Input.dispatchMouseEvent",
        { type, x: 20, y: 60, button: "left", clickCount: 1 },
        sessionId,
      );
  };
  return {
    evaluate,
    activate,
    dialogs,
    navigate: (url: string) => cdp.send("Page.navigate", { url }, sessionId),
    reload: () => cdp.send("Page.reload", {}, sessionId),
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
}

type Read = {
  preview: string | null;
  cookie: string;
  loaded: number;
  mark: string | null;
  menuOpen: boolean;
  userNote: string | null;
};

test.skipIf(chrome === null || !posix || uid === 0)(
  "the view changes only when the page really leaves, and the app's own question decides",
  async () => {
    if (chrome === null) return;
    const pages: string[] = [];
    const server = await served(pages);
    const browser = await headlessChrome(chrome);
    // localhost is a secure context, so the Secure cookie is kept.
    const origin = `http://localhost:${server.port}`;
    const read = async () =>
      (await browser.evaluate("frameTest.read()")) as Read;
    const ready = async (after = 0) => {
      const started = Date.now();
      for (;;) {
        const page = (await browser
          .evaluate("typeof frameTest === 'object' && frameTest.read()")
          .catch(() => false)) as Read | false;
        if (page !== false && page.loaded > after) return page;
        if (Date.now() - started > 15_000) throw new Error("no page");
        await Bun.sleep(50);
      }
    };
    const choose = async (view: string) => {
      await browser.evaluate(`frameTest.click("button.open")`);
      await Bun.sleep(150);
      await browser.evaluate(`frameTest.click('[data-view="${view}"]')`);
    };
    try {
      // Unsaved work, and the person stays: nothing changes.
      await browser.navigate(`${origin}/`);
      let page = await ready();
      await browser.evaluate("frameTest.dirty()");
      await browser.activate();
      browser.dialogs.accept = false;
      await choose("user");
      await Bun.sleep(800);
      expect(browser.dialogs.asked).toBe(1);
      let now = await read();
      expect(now.loaded).toBe(page.loaded);
      expect(now.cookie).toBe("");
      expect(now.preview).toBe(null);

      // The person stays, and right away reloads with the browser, touching
      // nothing on the page: the change they declined never applies.
      browser.dialogs.accept = true;
      await browser.reload();
      page = await ready(page.loaded);
      await Bun.sleep(300);
      now = await read();
      expect(browser.dialogs.asked).toBe(2);
      expect(now.cookie).toBe("");
      expect(now.preview).toBe(null);
      await browser.evaluate("frameTest.dirty()");
      await browser.activate();

      // Unsaved work, and the person leaves: the page loads with the view
      // and once more, so that its first answer is drawn for it too.
      browser.dialogs.accept = true;
      pages.length = 0;
      await choose("user");
      page = await ready(page.loaded);
      await Bun.sleep(1500);
      now = await read();
      expect(browser.dialogs.asked).toBe(3);
      expect(now.cookie).toBe("lazurio-view=user");
      expect(now.preview).toBe("Náhled: Uživatel aplikace");
      expect(pages.at(-1)).toBe("lazurio-view=user");

      // No guard: the page leaves at once and its first load carries the view.
      await browser.navigate(`${origin}/`);
      page = await ready(now.loaded);
      await browser.evaluate(`frameTest.click(".preview .x")`);
      page = await ready(page.loaded);
      expect((await read()).cookie).toBe("");
      pages.length = 0;
      await choose("user");
      await ready(page.loaded);
      await Bun.sleep(500);
      expect(pages).toEqual(["lazurio-view=user"]);
      expect((await read()).preview).toBe("Náhled: Uživatel aplikace");
      expect(browser.dialogs.asked).toBe(3);

      // The person stays, then does something else on the page and leaves
      // another way: the change they declined never applies (review of
      // #1464).
      await browser.evaluate(`frameTest.click(".preview .x")`);
      page = await ready(page.loaded);
      expect((await read()).cookie).toBe("");
      await browser.evaluate("frameTest.dirty()");
      await browser.activate();
      browser.dialogs.accept = false;
      await choose("user");
      await Bun.sleep(800);
      expect(browser.dialogs.asked).toBe(4);
      expect((await read()).cookie).toBe("");
      await browser.activate();
      browser.dialogs.accept = true;
      pages.length = 0;
      await browser.navigate(`${origin}/?elsewhere`);
      await ready(page.loaded);
      await Bun.sleep(500);
      expect(browser.dialogs.asked).toBe(5);
      expect((await read()).cookie).toBe("");
      expect((await read()).preview).toBe(null);

      // An app that does not confirm the view, and the person stays when the
      // page would go back: the view, the cookie and the label stay as they
      // were, with no mark left behind; once the page goes, it goes back to
      // the person's own view and its menu says why.
      await browser.evaluate(
        "document.cookie = 'lazurio-view=user; Path=/; SameSite=Lax; Secure'",
      );
      browser.dialogs.accept = false;
      await browser.navigate(`${origin}/?old&guard`);
      page = await ready(page.loaded);
      await browser.activate();
      await Bun.sleep(2300);
      now = await read();
      expect(browser.dialogs.asked).toBe(6);
      expect(now.loaded).toBe(page.loaded);
      expect(now.cookie).toBe("lazurio-view=user");
      expect(now.mark).toBe(null);
      expect(now.preview).toBe("Náhled: Uživatel aplikace");
      browser.dialogs.accept = true;
      await browser.navigate(`${origin}/?old`);
      page = await ready(page.loaded);
      page = await ready(page.loaded);
      await Bun.sleep(300);
      now = await read();
      expect(now.cookie).toBe("");
      expect(now.mark).toBe(null);
      expect(now.preview).toBe(null);
      expect(now.menuOpen).toBe(true);
      expect(now.userNote).toBe("Tato aplikace to zatím neumí.");
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  90_000,
);
