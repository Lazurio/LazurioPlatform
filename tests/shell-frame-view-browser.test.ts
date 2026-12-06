import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserSocketUrl, connectCdp } from "../src/browser/people/cdp";
import { deliverElement } from "../src/launchpad/delivered-element";
import { servedView, viewTurn } from "../src/shell/view-preview";

// The view preview in the version frame's label, in a real browser (Matěj,
// 2026-12-06: „Přepínač pohledu: postavit teď.“ and „Přepínač pohledu: A,
// ve štítku STAGING“), with the page's real cookies, address and loads
// (tests/fixtures/frame-view-page.ts). A choice that changes the app's role
// is an ordinary navigation with `?lazurio-view`, nothing is written before
// the page that is to show it loads, and the label says what the page shows
// (review of #1464; the coordinator of the personal modules, 2026-12-06).
// The server is the app: it records the cookie of every page it serves, and
// its `get_app_context` answers as the cookie `test-app` says (`new`, `old`
// for an older module kit, `hang`), after `test-delay` ms. Headless Chrome
// over DevTools, as tests/shell-buddy-frame-browser.test.ts; skipped where no
// Chrome is installed. `LAZURIO_TEST_CHROME` names one.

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

type Page = { href: string; cookie: string };

async function served(pages: Page[]) {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures", "frame-view-page.ts")],
    target: "browser",
  });
  if (!built.success) throw new Error("The page did not build");
  const script = await built.outputs[0]?.text();
  if (script === undefined) throw new Error("The page did not build");
  const cookieOf = (cookie: string, name: string) =>
    new RegExp(`(?:^|; )${name}=([^;]*)`).exec(cookie)?.[1] ?? null;
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const cookie = request.headers.get("cookie") ?? "";
      if (url.pathname === "/page.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        });
      if (url.pathname === "/api/agent-tools/get_app_context") {
        const mode = cookieOf(cookie, "test-app") ?? "new";
        await Bun.sleep(Number(cookieOf(cookie, "test-delay") ?? "0"));
        if (mode === "hang") await Bun.sleep(10_000);
        if (mode === "old")
          return Response.json({ ok: true, data: { app_role: "admin" } });
        const user = cookieOf(cookie, "lazurio-view") === "user";
        return Response.json({
          ok: true,
          data: {
            app_role: user ? "user" : "admin",
            preview_supported: true,
            preview: user ? "user" : null,
          },
        });
      }
      // Only the pages count, not the browser's own asks (favicon).
      if (url.pathname !== "/") return new Response("", { status: 404 });
      pages.push({ href: url.search, cookie });
      // As the Launchpad serves a STAGING page (module-page.ts): a page asked
      // for with a view is turned before the app runs, any other delivered
      // with the view it was served with.
      const turn = viewTurn(`${url.pathname}${url.search}`, request.method);
      if (turn !== null) {
        const headers = new Headers({ location: turn.location });
        for (const set of turn.cookies) headers.append("set-cookie", set);
        return new Response(null, { status: 303, headers });
      }
      return deliverElement(
        new Response(
          '<!doctype html><title>page</title><body><p>app</p><script type="module" src="/page.js"></script></body>',
          { headers: { "content-type": "text/html; charset=utf-8" } },
        ),
        "staging",
        url.origin,
        servedView(cookie),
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
  await cdp.send("Page.enable", {}, sessionId);
  // The answer to the next "leave the page?", and how many were asked.
  const dialogs = { accept: true, asked: 0 };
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
  const send = (method: string, params: Record<string, unknown> = {}) =>
    cdp.send(method, params, sessionId);
  const evaluate = async (expression: string): Promise<unknown> => {
    const { result } = (await send("Runtime.evaluate", {
      returnByValue: true,
      awaitPromise: true,
      expression,
    })) as { result: { value?: unknown } };
    return result.value;
  };
  return {
    evaluate,
    send,
    dialogs,
    navigate: (url: string) => send("Page.navigate", { url }),
    reload: () => send("Page.reload"),
    // A real click gives the page the activation "leave the page?" needs.
    async activate() {
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", {
          type,
          x: 20,
          y: 60,
          button: "left",
          clickCount: 1,
        });
    },
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
}

type Read = {
  loaded: number;
  href: string;
  history: number;
  cookie: string;
  served: string | null;
  version: string | null;
  button: boolean;
  preview: string | null;
  open: boolean;
  menu: boolean;
  menuInert: boolean | null;
  items: { view: string; text: string; checked: string; disabled: boolean }[];
  card: string | null;
  bodyInert: boolean;
  focused: string | null;
  focusedClass: string | null;
};

test.skipIf(chrome === null || !posix || uid === 0)(
  "the label switches the view as the approved prototype does, writes nothing before the page that shows it, and says what the page shows",
  async () => {
    if (chrome === null) return;
    const pages: Page[] = [];
    const server = await served(pages);
    const browser = await headlessChrome(chrome);
    // localhost is a secure context, so the Secure cookie is kept.
    const origin = `http://localhost:${server.port}`;
    const read = async () =>
      (await browser.evaluate("frameTest.read()")) as Read;
    const run = (code: string) =>
      browser.evaluate(`(async () => { ${code} })()`);
    let last = 0;
    // The page loaded after the last one seen, settled: no load of its own
    // pending.
    const ready = async (settleMs = 400) => {
      const started = Date.now();
      for (;;) {
        const page = (await browser
          .evaluate("typeof frameTest === 'object' && frameTest.read()")
          .catch(() => false)) as Read | false;
        if (page !== false && page.loaded > last) {
          await Bun.sleep(settleMs);
          const now = (await browser
            .evaluate("typeof frameTest === 'object' && frameTest.read()")
            .catch(() => false)) as Read | false;
          if (now !== false && now.loaded === page.loaded) {
            last = now.loaded;
            return now;
          }
          continue;
        }
        if (Date.now() - started > 15_000) throw new Error("no page");
        await Bun.sleep(50);
      }
    };
    const open = (path = "/") =>
      browser.navigate(`${origin}${path}`).then(() => ready());
    const setCookie = (pair: string) =>
      run(`document.cookie = "${pair}; Path=/; SameSite=Lax; Secure"`);
    const choose = async (view: string) => {
      await run(`frameTest.click("button.open")`);
      await Bun.sleep(150);
      await run(`frameTest.click('[data-view="${view}"]')`);
    };
    try {
      // A page of a shared Environment that is no Module's app: no switch.
      let page = await open("/?version=none");
      expect(page.button).toBe(false);
      expect(page.menu).toBe(false);

      // STAGING, the person's own view: the menu as approved, the closed
      // menu out of reach; Escape and a click outside close it.
      page = await open("/?x=1");
      expect(page.version).toBe("STAGING");
      expect(page.preview).toBe(null);
      expect(page.menuInert).toBe(true);
      await run(`frameTest.click("button.open")`);
      await Bun.sleep(200);
      page = await read();
      expect(page.open).toBe(true);
      expect(page.menuInert).toBe(false);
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
      await run(`frameTest.key("Escape")`);
      expect((await read()).open).toBe(false);
      await run(`frameTest.click("button.open")`);
      await run(`frameTest.outside()`);
      expect((await read()).open).toBe(false);

      // The Application User: a navigation with the view; the page that
      // comes writes it, cleans its address and history, and loads once
      // more, so the app is drawn for it; the label once the app confirms.
      const history = page.history;
      pages.length = 0;
      await choose("user");
      page = await ready(800);
      expect(pages).toEqual([
        { href: "?x=1&lazurio-view=user", cookie: "" },
        { href: "?x=1", cookie: "lazurio-view=user" },
      ]);
      expect(page.href).toBe(`${origin}/?x=1`);
      expect(page.history).toBe(history);
      expect(page.cookie).toBe("lazurio-view=user");
      expect(page.preview).toBe("Náhled: Uživatel aplikace");

      // The way back, the same way.
      pages.length = 0;
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);
      expect(pages.map((entry) => entry.cookie)).toEqual([
        "lazurio-view=user",
        "",
      ]);
      expect(page.href).toBe(`${origin}/?x=1`);
      expect(page.cookie).toBe("");
      expect(page.preview).toBe(null);

      // The app's own query entries keep their exact form, and the
      // fragment stays.
      page = await open("/?q=a%20b&flag#part");
      await choose("user");
      page = await ready(800);
      expect(page.href).toBe(`${origin}/?q=a%20b&flag#part`);
      expect(page.preview).toBe("Náhled: Uživatel aplikace");
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);
      expect(page.href).toBe(`${origin}/?q=a%20b&flag#part`);
      page = await open("/?x=1");

      // No access: the gateway's card over the page, in place; the app
      // under it out of reach, the card focused, the way back in the label.
      pages.length = 0;
      await choose("none");
      await Bun.sleep(200);
      page = await read();
      expect(pages).toEqual([]);
      expect(page.card).toBe("K této aplikaci nemáte přístup");
      expect(page.preview).toBe("Náhled: bez přístupu");
      // This tab's own: no cookie, so no other tab and not the app.
      expect(page.cookie).toBe("");
      expect(page.bodyInert).toBe(true);
      expect(page.focusedClass).toBe("card-button");
      await run(`frameTest.click(".preview .x")`);
      await Bun.sleep(200);
      page = await read();
      expect(page.card).toBe(null);
      expect(page.bodyInert).toBe(false);

      // Unsaved work, and the person stays: nothing is written, now or when
      // they then reload with the browser at once.
      page = await open("/");
      await run("frameTest.dirty()");
      await browser.activate();
      browser.dialogs.accept = false;
      pages.length = 0;
      await choose("user");
      await Bun.sleep(800);
      expect(browser.dialogs.asked).toBe(1);
      page = await read();
      expect(page.loaded).toBe(last);
      expect(page.cookie).toBe("");
      expect(page.href).toBe(`${origin}/`);
      expect(pages).toEqual([]);
      browser.dialogs.accept = true;
      await browser.reload();
      page = await ready();
      expect(browser.dialogs.asked).toBe(2);
      expect(page.cookie).toBe("");
      expect(page.preview).toBe(null);

      // Unsaved work, and the person leaves: the view, as without it.
      await run("frameTest.dirty()");
      await browser.activate();
      await choose("user");
      page = await ready(800);
      expect(browser.dialogs.asked).toBe(3);
      expect(page.cookie).toBe("lazurio-view=user");
      expect(page.preview).toBe("Náhled: Uživatel aplikace");
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);
      expect(page.cookie).toBe("");

      // No access over an Application User page, then back: a person who
      // stays at the app's question keeps the card; leaving, the person's
      // own view comes, uncovered.
      await choose("user");
      page = await ready(800);
      expect(page.preview).toBe("Náhled: Uživatel aplikace");
      await choose("none");
      await Bun.sleep(200);
      await run("frameTest.dirty()");
      await browser.activate();
      browser.dialogs.accept = false;
      const asked = browser.dialogs.asked;
      await run(`frameTest.click(".preview .x")`);
      await Bun.sleep(800);
      page = await read();
      expect(browser.dialogs.asked).toBe(asked + 1);
      expect(page.loaded).toBe(last);
      expect(page.card).toBe("K této aplikaci nemáte přístup");
      expect(page.preview).toBe("Náhled: bez přístupu");
      browser.dialogs.accept = true;
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);
      expect(browser.dialogs.asked).toBe(asked + 2);
      expect(page.card).toBe(null);
      expect(page.served).toBe("admin");
      expect(page.preview).toBe(null);

      // Another tab changed the view; this one comes back into view and
      // loads again. With unsaved work and the person staying, its label
      // keeps saying what it shows.
      page = await open("/");
      await run("frameTest.dirty()");
      await browser.activate();
      await setCookie("lazurio-view=user");
      browser.dialogs.accept = false;
      await run(`document.dispatchEvent(new Event("visibilitychange"))`);
      await Bun.sleep(600);
      expect(browser.dialogs.asked).toBe(6);
      page = await read();
      expect(page.loaded).toBe(last);
      expect(page.preview).toBe(null);
      // The same change seen again (back from the cache) asks nothing more:
      // the person chose to stay with what this page shows.
      await run(
        `window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`,
      );
      await Bun.sleep(400);
      expect(browser.dialogs.asked).toBe(6);
      expect((await read()).loaded).toBe(last);
      // Leaving, the next page shows the view the app now has.
      browser.dialogs.accept = true;
      page = await open("/");
      expect(browser.dialogs.asked).toBe(7);
      expect(page.served).toBe("user");
      expect(page.preview).toBe("Náhled: Uživatel aplikace");
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);

      // An app on an older module kit, loaded as the Application User: the
      // label claims nothing and marks no view, and the menu opens to say
      // why. The page does not move; the person's own view is one choice
      // away, by the same turn.
      await setCookie("test-app=old");
      await setCookie("lazurio-view=user");
      page = await open("/?y=2");
      await Bun.sleep(400);
      page = await read();
      expect(page.href).toBe(`${origin}/?y=2`);
      expect(page.served).toBe("user");
      expect(page.cookie).toContain("lazurio-view=user");
      expect(page.preview).toBe(null);
      expect(page.open).toBe(true);
      expect(page.items.map((item) => item.checked)).toEqual([
        "false",
        "false",
        "false",
      ]);
      expect(page.items[1]).toEqual({
        view: "user",
        text: "Uživatel aplikaceTato aplikace to zatím neumí.",
        checked: "false",
        disabled: true,
      });
      expect(page.focused).toBe("admin");
      await run(`frameTest.click('[data-view="user"]')`);
      expect((await read()).loaded).toBe(last);
      await run(`frameTest.click('[data-view="admin"]')`);
      page = await ready(800);
      expect(page.href).toBe(`${origin}/?y=2`);
      expect(page.served).toBe("admin");
      expect(page.cookie).toBe("test-app=old");
      expect(page.open).toBe(false);

      // The same with unsaved work from its first moment and a slow answer:
      // nothing asks the person, nothing is claimed or written; going to
      // their own view asks, and a person who stays keeps the page as it is.
      await setCookie("test-delay=1500");
      await setCookie("lazurio-view=user");
      browser.dialogs.accept = false;
      page = await open("/?guard");
      await browser.activate();
      await Bun.sleep(2200);
      page = await read();
      expect(browser.dialogs.asked).toBe(7);
      expect(page.preview).toBe(null);
      expect(page.open).toBe(true);
      await run(`frameTest.click('[data-view="admin"]')`);
      await Bun.sleep(800);
      page = await read();
      expect(browser.dialogs.asked).toBe(8);
      expect(page.loaded).toBe(last);
      expect(page.preview).toBe(null);
      expect(page.cookie).toContain("lazurio-view=user");
      expect(page.items[0]?.checked).toBe("false");
      browser.dialogs.accept = true;
      await setCookie("test-delay=0");
      await choose("admin");
      page = await ready(800);
      expect(browser.dialogs.asked).toBe(9);
      expect(page.served).toBe("admin");
      expect(page.cookie).toBe("test-app=old; test-delay=0");

      // An app that does not answer: the menu opens at once, the
      // Application User waits, and after the short wait it cannot.
      await setCookie("test-app=hang");
      page = await open("/?answer=300");
      await run(`frameTest.click("button.open")`);
      page = await read();
      expect(page.open).toBe(true);
      expect(page.items[1]?.disabled).toBe(true);
      expect(page.items[1]?.text).toBe("Uživatel aplikace");
      await Bun.sleep(600);
      page = await read();
      expect(page.items[1]?.text).toBe(
        "Uživatel aplikaceTato aplikace to zatím neumí.",
      );
      await setCookie("test-app=new");

      // A link that carries a view: one turn and the clean address, never a
      // second one (the address it goes to carries no view).
      pages.length = 0;
      page = await open("/?lazurio-view=user&z=3");
      expect(pages.map((entry) => entry.href)).toEqual([
        "?lazurio-view=user&z=3",
        "?z=3",
      ]);
      expect(page.href).toBe(`${origin}/?z=3`);
      expect(page.served).toBe("user");
      await run(`frameTest.click(".preview .x")`);
      page = await ready(800);
      expect(page.served).toBe("admin");

      // DEV states no person: no Application User there; English says it.
      page = await open("/?version=DEV&lang=en");
      await run(`frameTest.click("button.open")`);
      await Bun.sleep(200);
      page = await read();
      expect(page.version).toBe("DEV");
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
  120_000,
);
