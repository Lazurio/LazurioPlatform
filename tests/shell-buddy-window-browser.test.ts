import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { accountDocument } from "./fixtures/account-document";
import { chromeDevToolsSocket, testChrome } from "./fixtures/chrome-devtools";

// F60's addendum of 2026-12-27 in a real browser: a host page reads and sets
// `open` of the real `<lazurio-buddy>` of the built shell and hears
// `lazurio-buddy`. The page provides both documents itself, as a host does;
// Buddy's origin is answered inside the browser (his picture, and a page
// with a text field for his frame), so nothing leaves this computer. What
// needs a browser is here: where the focus really goes, real keys, a frame
// that keeps its text. Skipped where no Chrome is installed;
// `LAZURIO_TEST_CHROME` names one.

const chrome = testChrome();
const skipped = chrome === null || process.getuid?.() === 0;

const buddyOrigin = "https://buddy.ada.lazurio.io";
// A one-pixel PNG for his picture.
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==",
  "base64",
);

// Buddy's frame: a field with a draft, and the size the test tells it to ask
// the host for.
const framePage = `<!doctype html><title>Buddy</title><input id="draft"><script>
addEventListener("message", ({ data }) => {
  if (data.test === "ask") parent.postMessage({ type: "lazurio.buddy.layout", v: 1, mode: data.mode }, "*");
  if (data.test === "write") document.getElementById("draft").value = data.text;
  if (data.test === "ready") parent.postMessage({ type: "lazurio.buddy.ready", v: 1 }, "*");
  if (data.test === "read") parent.postMessage({ draft: document.getElementById("draft").value }, "*");
});
parent.postMessage({ type: "lazurio.buddy.ready", v: 1 }, "*");
</script>`;

const shell = {
  schema: "lazurio.shell.v1",
  locale: "en",
  current: "vm-03.example",
  operator: { initials: "A", login: "ada", avatar: null },
  environments: [
    {
      id: "vm-03.example",
      label: null,
      kind: "work",
      organizations: ["example"],
      assignee: "ada",
      apps: {
        apps: "https://launchpad.vm-03.example.lazurio.io/",
        chat: "https://t3code.vm-03.example.lazurio.io/",
        automate: "https://mausbot.vm-03.example.lazurio.io/",
      },
    },
  ],
  organizations: [
    {
      slug: "example",
      name: "Example Works",
      avatar: null,
      dashboard: "https://dashboard.lazurio.ai/orgs/example",
    },
  ],
  dashboard: "https://dashboard.lazurio.ai/home",
  account: "https://dashboard.lazurio.ai/settings/account",
  addOrganization: null,
};

// The host page. It sets `open` before the shell defines the element, as a
// page that did not wait for the script would.
const hostPage = `<!doctype html>
<html lang="en" data-lazurio-shell="host" data-lazurio-account="host">
<title>host</title><body><input id="field"><lazurio-buddy></lazurio-buddy>
<script type="module">
const buddy = document.querySelector("lazurio-buddy");
buddy.open = true;
const api = await import("/.lazurio/shell.js");
const account = (extra) =>
  api.provideAccount(api.parseShellAccount({ ...${JSON.stringify(accountDocument())}, ...extra }));
const events = [];
document.addEventListener("lazurio-buddy", (event) => events.push({
  detail: event.detail,
  open: buddy.open,
  target: event.target === buddy,
  composed: event.composed,
  cancelable: event.cancelable,
}));
const root = () => buddy.shadowRoot;
const frame = () => root()?.querySelector("iframe")?.contentWindow;
window.host = {
  buddy, events,
  withBuddy: (extra) => account({ buddy: { origin: ${JSON.stringify(buddyOrigin)}, ...extra } }),
  withoutBuddy: () => account({}),
  // Buddy whose sign the page follows, on an origin the browser has not
  // asked about notices yet; what it is asked is counted.
  withNotices: () => {
    host.questions = 0;
    Object.defineProperty(Notification, "permission", { get: () => "default" });
    Notification.requestPermission = async () => (host.questions++, "default");
    account({ buddy: { origin: ${JSON.stringify(buddyOrigin)},
      signal: { state: "quiet", since: null, request: null, startedBy: null } } });
  },
  launcher: () => root()?.querySelector(".launcher"),
  // What stands on the page instead of him, and what his window explains.
  greyed: () => host.launcher()?.dataset.out ?? null,
  explains: () => {
    const section = root()?.querySelector(".explain");
    return !section || section.getBoundingClientRect().width === 0
      ? null : section.querySelector("h2").textContent;
  },
  frames: () => root()?.querySelectorAll("iframe").length ?? 0,
  frameShown: () => (root()?.querySelector("iframe")?.getBoundingClientRect().height ?? 0) > 0,
  layout: () => {
    const dialog = root()?.querySelector("dialog");
    return !dialog?.open || dialog.getBoundingClientRect().width === 0
      ? "none" : dialog.matches(":modal") ? "fullscreen" : "panel";
  },
  focused: () => document.activeElement?.id || root()?.activeElement?.className ||
    root()?.activeElement?.localName || "nothing",
  tell: (message) => frame().postMessage(message, "*"),
  draft: () => new Promise((resolve) => {
    addEventListener("message", ({ data }) => "draft" in data && resolve(data.draft));
    // The frame has not loaded yet: the caller asks again.
    setTimeout(resolve, 200, null);
    frame().postMessage({ test: "read" }, "*");
  }),
};
api.provideShell(api.parseShell(${JSON.stringify(shell)}));
window.host.withoutBuddy();
</script></body></html>`;

async function openHost(executable: string) {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "src", "shell", "index.ts")],
    target: "browser",
    format: "esm",
  });
  if (!built.success) throw new Error("The shell did not build");
  const script = await built.outputs[0]?.text();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/.lazurio/shell.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript" },
        });
      if (pathname === "/")
        return new Response(hostPage, {
          headers: { "content-type": "text/html" },
        });
      // The Launchpad's: the choice of notices, and a write of it.
      if (pathname === "/.lazurio/buddy/notice")
        return Response.json({ choice: "on", version: 1, saved: true });
      return new Response(null, { status: 404 });
    },
  });
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "buddy-window-chrome-")),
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
      // The tab's own interception answers the frame too.
      "--disable-site-isolation-trials",
      "--disable-features=IsolateOrigins,site-per-process",
      "--no-sandbox",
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
  // `frame`: his page as it is, without its first `ready`, or refused by
  // his gateway's `frame-ancestors`.
  const network = {
    reaches: true,
    frame: "ready" as "ready" | "silent" | "refused",
    asked: 0,
  };
  type Reply = (reaches: boolean) => Promise<unknown>;
  let onProbe: ((reply: Reply) => void) | undefined;
  cdp.onEvent((event) => {
    if (event.method !== "Fetch.requestPaused" || event.sessionId !== sessionId)
      return;
    const { requestId, request } = event.params as {
      requestId: string;
      request: { url: string };
    };
    const url = new URL(request.url);
    const picture = url.pathname === "/assets/avatar.webp";
    if (!picture) network.asked += 1;
    const html =
      network.frame === "silent"
        ? framePage.replace(
            /parent\.postMessage\([^)]*\);\n<\/script>/,
            "</script>",
          )
        : framePage;
    const reply: Reply = (reaches) =>
      reaches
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
                ...(!picture && network.frame === "refused"
                  ? [
                      {
                        name: "content-security-policy",
                        value: "frame-ancestors https://other.lazurio.io",
                      },
                    ]
                  : []),
              ],
              body: (picture ? pixel : Buffer.from(html)).toString("base64"),
            },
            sessionId,
          )
        : cdp.send(
            "Fetch.failRequest",
            { requestId, errorReason: "AddressUnreachable" },
            sessionId,
          );
    // Only the fresh check for this open waits. The launcher picture and
    // the frame still get their usual answers.
    if (picture && url.searchParams.has("lazurio-reach") && onProbe) {
      onProbe(reply);
      onProbe = undefined;
    } else {
      void reply(network.reaches).catch(() => undefined);
    }
  });
  await cdp.send(
    "Fetch.enable",
    { patterns: [{ urlPattern: `${buddyOrigin}/*` }] },
    sessionId,
  );
  const run = async (expression: string): Promise<unknown> => {
    const { result, exceptionDetails } = (await cdp.send(
      "Runtime.evaluate",
      { returnByValue: true, awaitPromise: true, expression },
      sessionId,
    )) as { result: { value?: unknown }; exceptionDetails?: unknown };
    if (exceptionDetails !== undefined)
      throw new Error(`${expression}: ${JSON.stringify(exceptionDetails)}`);
    return result.value;
  };
  const page = {
    network,
    run,
    pauseNextProbe() {
      const probe = Promise.withResolvers<Reply>();
      onProbe = probe.resolve;
      return probe.promise;
    },
    /** Waits until `expression` is true on the page. */
    async until(expression: string) {
      const started = Date.now();
      while (
        (await run(`(async () => Boolean(await (${expression})))()`)) !== true
      ) {
        if (Date.now() - started > 15_000)
          throw new Error(
            `Never: ${expression}; ${await run("JSON.stringify([host.events, host.layout()])")}`,
          );
        await Bun.sleep(25);
      }
    },
    /** The events since the last call, only what each said. */
    events: () =>
      run("host.events.splice(0).map((event) => event.detail.open)"),
    /** A real click in the middle of the launcher. */
    async clickLauncher() {
      const at = (await run(
        "(() => { const b = host.launcher().getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()",
      )) as { x: number; y: number };
      for (const type of ["mousePressed", "mouseReleased"])
        await cdp.send(
          "Input.dispatchMouseEvent",
          { type, ...at, button: "left", clickCount: 1 },
          sessionId,
        );
    },
    async enter() {
      const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
      await cdp.send(
        "Input.dispatchKeyEvent",
        { type: "keyDown", text: "\r", ...key },
        sessionId,
      );
      await cdp.send(
        "Input.dispatchKeyEvent",
        { type: "keyUp", ...key },
        sessionId,
      );
    },
    async escape() {
      const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
      for (const type of ["keyDown", "keyUp"])
        await cdp.send("Input.dispatchKeyEvent", { type, ...key }, sessionId);
    },
    /** The page anew, with Buddy available. */
    async fresh() {
      network.reaches = true;
      network.frame = "ready";
      network.asked = 0;
      onProbe = undefined;
      await cdp.send(
        "Page.navigate",
        { url: `http://127.0.0.1:${server.port}/` },
        sessionId,
      );
      await page.until("typeof host === 'object'");
      // The size of the window an earlier test left in this tab.
      await run("sessionStorage.clear()");
    },
    async withBuddy(extra: Readonly<Record<string, unknown>> = {}) {
      await page.fresh();
      await run(`host.withBuddy(${JSON.stringify(extra)})`);
      await page.until("host.launcher()?.getBoundingClientRect().width > 0");
    },
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      server.stop(true);
      await rm(profile, { recursive: true, force: true });
    },
  };
  return page;
}

let page: Awaited<ReturnType<typeof openHost>>;
beforeAll(async () => {
  if (!skipped) page = await openHost(chrome as string);
}, 60_000);
afterAll(async () => {
  if (!skipped) await page?.close();
});

test.skipIf(skipped)(
  "without Buddy `open` is false and setting it does nothing, set before the script too",
  async () => {
    await page.fresh();
    expect(
      await page.run("[Object.hasOwn(host.buddy, 'open'), host.buddy.open]"),
    ).toEqual([false, false]);
    await page.run("host.buddy.open = true");
    await Bun.sleep(200);
    expect(await page.run("host.buddy.open")).toBe(false);
    expect(await page.events()).toEqual([]);
  },
  30_000,
);

test.skipIf(skipped)(
  "the page opens the window as a click does and closes it without moving the focus; the text inside stays",
  async () => {
    await page.withBuddy();
    // A fast answer can arrive between two evaluations.
    expect(await page.run("host.buddy.open = true; host.buddy.open")).toBe(
      false,
    );
    await page.until("host.buddy.open");
    expect(await page.run("host.layout()")).toBe("panel");
    expect(await page.run("host.focused()")).toBe("iframe");
    expect(await page.run("host.events.splice(0)")).toEqual([
      {
        detail: { open: true },
        open: true,
        target: true,
        composed: true,
        cancelable: false,
      },
    ]);
    await page.until("host.draft().then((draft) => draft === '')");
    await page.run("host.tell({ test: 'write', text: 'unsent' })");
    // Open already: the same value asks nothing and closes nothing.
    await page.run("host.buddy.open = true");
    await Bun.sleep(200);
    expect(await page.run("host.layout()")).toBe("panel");
    // The person works in the page's own field when the page closes it.
    await page.run("document.getElementById('field').focus()");
    await page.run("host.buddy.open = false");
    expect(
      await page.run("[host.buddy.open, host.layout(), host.focused()]"),
    ).toEqual([false, "none", "field"]);
    await page.run("host.buddy.open = false");
    expect(await page.events()).toEqual([false]);
    expect(await page.run("host.draft()")).toBe("unsent");
  },
  30_000,
);

for (const reaches of [true, false]) {
  test.skipIf(skipped)(
    `opening waits for the reachability probe to ${reaches ? "succeed" : "fail"}`,
    async () => {
      await page.withBuddy();
      const probe = page.pauseNextProbe();
      await page.run("host.buddy.open = true");
      const reply = await probe;
      try {
        expect(
          await page.run(
            "[host.buddy.open, host.layout(), host.events.length]",
          ),
        ).toEqual([false, "none", 0]);
      } finally {
        await reply(reaches);
      }

      if (reaches) {
        await page.until("host.buddy.open");
        expect(await page.run("[host.layout(), host.focused()]")).toEqual([
          "panel",
          "iframe",
        ]);
        expect(await page.events()).toEqual([true]);
      } else {
        // Greyed, and his window explains instead of an empty frame.
        await page.until("host.buddy.open");
        expect(
          await page.run(
            "[host.greyed(), host.layout(), host.explains(), host.frames(), host.focused()]",
          ),
        ).toEqual([
          "silent",
          "panel",
          "Buddy is not answering right now",
          0,
          "h2",
        ]);
        expect(await page.events()).toEqual([true]);
      }
    },
    30_000,
  );
}

test.skipIf(skipped)(
  "the event follows the person's click, Escape and the frame's own controls, never the way between the panel and full screen",
  async () => {
    await page.withBuddy();
    await page.clickLauncher();
    await page.until("host.buddy.open");
    expect(await page.events()).toEqual([true]);
    await page.clickLauncher();
    expect(await page.run("host.buddy.open")).toBe(false);
    expect(await page.events()).toEqual([false]);
    await page.clickLauncher();
    await page.until("host.buddy.open");
    await page.until("host.draft().then((draft) => draft === '')");
    await page.events();
    await page.run("host.tell({ test: 'ask', mode: 'fullscreen' })");
    await page.until("host.layout() === 'fullscreen'");
    expect(await page.run("host.buddy.open")).toBe(true);
    await page.run("host.tell({ test: 'ask', mode: 'panel' })");
    await page.until("host.layout() === 'panel'");
    expect(await page.events()).toEqual([]);
    await page.run("host.launcher().focus()");
    await page.escape();
    expect(await page.run("host.layout()")).toBe("none");
    expect(await page.events()).toEqual([false]);
    await page.clickLauncher();
    await page.until("host.buddy.open");
    await page.run("host.tell({ test: 'ask', mode: 'closed' })");
    await page.until("!host.buddy.open");
    expect(await page.events()).toEqual([true, false]);
    // Full screen closed by the page.
    await page.clickLauncher();
    await page.until("host.buddy.open");
    await page.run("host.tell({ test: 'ask', mode: 'fullscreen' })");
    await page.until("host.layout() === 'fullscreen'");
    expect(await page.run("host.focused()")).toBe("iframe");
    await page.run("host.buddy.open = false");
    // The focus was inside, so the browser returns it to where it was.
    expect(await page.run("[host.layout(), host.focused()]")).toEqual([
      "none",
      "launcher",
    ]);
    expect(await page.events()).toEqual([true, false]);
  },
  30_000,
);

test.skipIf(skipped)(
  "the event says the window left with Buddy or with the hidden element, and that it came back",
  async () => {
    await page.withBuddy();
    await page.run("host.buddy.open = true");
    await page.until("host.buddy.open");
    await page.run("host.buddy.hidden = true");
    expect(await page.run("[host.buddy.open, host.layout()]")).toEqual([
      false,
      "none",
    ]);
    // Hidden there is nothing to open, and nothing closes by it either.
    await page.run("host.buddy.open = true");
    await page.run("host.buddy.hidden = false");
    expect(await page.run("[host.buddy.open, host.layout()]")).toEqual([
      true,
      "panel",
    ]);
    expect(await page.events()).toEqual([true, false, true]);
    await page.run("host.withoutBuddy()");
    await page.until("!host.buddy.open");
    expect(await page.events()).toEqual([false]);
  },
  30_000,
);

test.skipIf(skipped)(
  "in another network he is greyed at once and explains; nothing is loaded from him but his picture; Escape and Close give the focus back",
  async () => {
    // A device in both networks: his picture loads all the same.
    await page.withBuddy({ otherNetwork: true });
    await page.until("host.launcher().querySelector('img').naturalWidth === 1");
    expect(
      await page.run(
        "[host.greyed(), host.launcher().getAttribute('aria-label'), host.launcher().querySelector('.info').getBoundingClientRect().width]",
      ),
    ).toEqual([
      "network",
      "Buddy cannot reach this page, more information",
      24,
    ]);
    await page.clickLauncher();
    expect(
      await page.run(
        "[host.buddy.open, host.explains(), host.frames(), host.focused()]",
      ),
    ).toEqual([true, "Buddy cannot reach this page", 0, "h2"]);
    // Trying again cannot help here; what is unfolded fits in the window.
    expect(
      await page.run(`(() => {
        const dialog = host.buddy.shadowRoot.querySelector("dialog");
        const before = dialog.getBoundingClientRect();
        dialog.querySelector("summary").click();
        const after = dialog.getBoundingClientRect();
        return [
          [...dialog.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.textContent),
          after.height > before.height && after.top >= 0 && after.bottom === before.bottom,
          dialog.getAttribute("aria-labelledby") === dialog.querySelector("h2:not(.meet-line)").id,
        ];
      })()`),
    ).toEqual([["Close"], true, true]);
    await page.escape();
    expect(await page.run("[host.layout(), host.focused()]")).toEqual([
      "none",
      "launcher",
    ]);
    // By the keyboard, and closed by its own button.
    await page.enter();
    await page.until("host.buddy.open");
    await page.run(
      "[...host.buddy.shadowRoot.querySelectorAll('.explain button')].at(-1).click()",
    );
    expect(await page.run("[host.layout(), host.focused()]")).toEqual([
      "none",
      "launcher",
    ]);
    expect(await page.events()).toEqual([true, false, true, false]);
    expect(page.network.asked).toBe(0);
    // Moved to the top left, he explains below himself, as tall as the words.
    await page.run(
      "localStorage.setItem('lazurio.buddy.place', JSON.stringify({ h: 'left', x: 20, v: 'top', y: 20 }))",
    );
    await page.withBuddy({ otherNetwork: true });
    await page.clickLauncher();
    expect(
      await page.run(`(() => {
        localStorage.removeItem("lazurio.buddy.place");
        const dialog = host.buddy.shadowRoot.querySelector("dialog");
        const at = dialog.getBoundingClientRect();
        return [at.left, at.top, at.width, dialog.scrollHeight - dialog.clientHeight];
      })()`),
    ).toEqual([20, 90, 340, 0]);
  },
  30_000,
);

test.skipIf(skipped)(
  "a frame that stays silent gives way to the explanation, and comes back with what is written in it once it says ready",
  async () => {
    await page.withBuddy();
    page.network.frame = "silent";
    await page.clickLauncher();
    await page.until("host.frameShown()");
    await page.until("host.explains() === 'Buddy is not answering right now'");
    // The focus moved out of the hidden frame to the words.
    expect(
      await page.run("[host.greyed(), host.frameShown(), host.focused()]"),
    ).toEqual(["silent", false, "h2"]);
    await page.run("host.tell({ test: 'write', text: 'unsent' })");
    await page.run("host.tell({ test: 'ready' })");
    await page.until("host.frameShown()");
    expect(
      await page.run("[host.greyed(), host.explains(), host.focused()]"),
    ).toEqual([null, null, "iframe"]);
    expect(await page.run("host.draft()")).toBe("unsent");
    expect(await page.events()).toEqual([true]);
  },
  30_000,
);

test.skipIf(skipped)(
  "a frame his gateway refuses is no empty window: it explains, and Try again opens him once he answers",
  async () => {
    await page.withBuddy();
    page.network.frame = "refused";
    await page.clickLauncher();
    await page.until("host.explains() === 'Buddy is not answering right now'");
    page.network.frame = "ready";
    await page.run(
      "host.buddy.shadowRoot.querySelector('.explain-retry').click()",
    );
    await page.until("host.frameShown()");
    await page.until("host.draft().then((draft) => draft === '')");
    expect(
      await page.run("[host.greyed(), host.explains(), host.frames()]"),
    ).toEqual([null, null, 1]);
    expect(page.network.asked).toBe(2);
  },
  30_000,
);

test.skipIf(skipped)(
  "opened by the page without the person's gesture, the browser's one question about notices waits for the person's click",
  async () => {
    await page.fresh();
    await page.run("host.withNotices()");
    await page.until("host.launcher()?.getBoundingClientRect().width > 0");
    // The Launchpad's choice is read by then.
    await Bun.sleep(300);
    await page.run("host.buddy.open = true");
    await page.until("host.buddy.open");
    expect(await page.run("host.questions")).toBe(0);
    await page.run("host.buddy.open = false");
    await page.clickLauncher();
    await page.until("host.buddy.open");
    expect(await page.run("host.questions")).toBe(1);
  },
  30_000,
);
