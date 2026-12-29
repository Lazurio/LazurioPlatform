import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Holds, noHolds } from "../src/browser/contract/node";
import { chatStrip } from "../src/browser/contract/pure";
import {
  type CdpConnection,
  type CdpEvent,
  connectCdp,
} from "../src/browser/people/cdp";
import { onlyWatches } from "../src/browser/people/protocol";
import {
  startViewService,
  type ViewService,
} from "../src/browser/people/service";
import { words } from "../src/browser/people/words";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";
import { freePort } from "./fixtures/ports";

// The view's own page while the running Lazurio Chat (Beta) controls the tab
// (F39's addendum of 2026-12-29), in a real browser: the page and its script
// come from the real view service, whose remote browser is scripted, and the
// person's pointer and keys are Chrome's own. The service refuses the same
// input again (tests/environment-browser-view.test.ts). Skipped where no
// Chrome is installed; `LAZURIO_TEST_CHROME` names one.

const chrome: string | null = (() => {
  const named = process.env.LAZURIO_TEST_CHROME;
  if (named !== undefined && named !== "") return named;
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

const id = (n: number) => n.toString(16).toUpperCase().padStart(32, "0");
const page = id(1);
const popup = id(2);
const width = 700;
const height = 500;

async function until(
  check: () => boolean | Promise<boolean>,
  what: string,
  ms = 5_000,
): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`not reached: ${what}`);
    await Bun.sleep(10);
  }
}

/** A picture of the remote page, made by the person's own Chrome. */
let picture = "";

/** The Environment's browser as the view's service sees it: one page and,
 * once `open` is called, its pop-up, each answered as Chrome answers. */
class RemoteBrowser {
  readonly asked: { method: string; params: Record<string, unknown> }[] = [];
  private readonly targets = new Map<string, Record<string, unknown>>([
    [id(0xb1), { targetId: id(0xb1), url: "about:blank", title: "" }],
    [page, { targetId: page, url: "https://example.com/form", title: "Form" }],
  ]);
  private listener: (event: CdpEvent) => void = () => {};

  connect = async (): Promise<CdpConnection> => ({
    send: async (method, params = {}, sessionId) => {
      this.asked.push({ method, params: { ...params } });
      return this.answer(method, { ...params }, sessionId);
    },
    onEvent: (listener) => {
      this.listener = listener;
    },
    onClose: () => {},
    close: () => {},
  });

  emit(method: string, params: Record<string, unknown>, target = page): void {
    this.listener({ method, params, sessionId: `S-${target}` });
  }

  /** The page's `window.open`. */
  open(): void {
    const target = {
      targetId: popup,
      url: "https://example.com/sign-in",
      title: "Sign in",
      openerId: page,
      canAccessOpener: true,
    };
    this.targets.set(popup, target);
    this.listener({
      method: "Target.targetCreated",
      params: { targetInfo: { type: "page", attached: false, ...target } },
    });
  }

  /** The page closed itself, or the Chat closed it. */
  end(targetId: string): void {
    this.targets.delete(targetId);
    this.listener({ method: "Target.targetDestroyed", params: { targetId } });
  }

  called(prefix: string) {
    return this.asked.filter(({ method }) => method.startsWith(prefix));
  }

  private answer(
    method: string,
    params: Record<string, unknown>,
    sessionId?: string,
  ): Record<string, unknown> {
    const infos = () =>
      [...this.targets.values()].map((target) => ({
        type: "page",
        attached: false,
        ...target,
      }));
    switch (method) {
      case "Target.setDiscoverTargets":
        for (const targetInfo of infos())
          this.listener({
            method: "Target.targetCreated",
            params: { targetInfo },
          });
        return {};
      case "Target.getTargets":
        return { targetInfos: infos() };
      case "Target.attachToTarget":
        return { sessionId: `S-${params.targetId}` };
      case "Page.getFrameTree":
        return { frameTree: { frame: { id: `F-${sessionId}` } } };
      case "Page.getNavigationHistory":
        return {
          currentIndex: 1,
          entries: [{ id: 1 }, { id: 2 }, { id: 3 }],
        };
      case "Page.captureScreenshot":
        return { data: picture };
      case "Page.startScreencast":
        queueMicrotask(() =>
          this.listener({
            method: "Page.screencastFrame",
            params: {
              data: picture,
              sessionId: 1,
              metadata: {
                deviceWidth: width,
                deviceHeight: height,
                offsetTop: 0,
                pageScaleFactor: 1,
              },
            },
            ...(sessionId === undefined ? {} : { sessionId }),
          }),
        );
        return {};
      case "Browser.getWindowForTarget":
        return { windowId: 1, bounds: { width: 1280, height: 885 } };
      case "Page.getLayoutMetrics": {
        const viewport = { clientWidth: 1280, clientHeight: 800 };
        return { cssLayoutViewport: viewport, cssVisualViewport: viewport };
      }
      case "Page.createIsolatedWorld":
        return { executionContextId: 3 };
      case "Runtime.evaluate":
        return { result: { value: "" } };
      default:
        return {};
    }
  }
}

/** The view service of one Environment whose Chat holds tabs, as the test
 * says: which of them it controls, and whether its server runs. */
async function viewWith(remote: RemoteBrowser, controls: readonly string[]) {
  const port = freePort();
  const origin = `http://127.0.0.1:${port}`;
  let held = controls;
  let runs = true;
  let changed = () => {};
  const holds = async (): Promise<Holds> => ({
    ...noHolds,
    holders: new Map(
      held.map((tab) => [
        tab,
        [
          {
            strip: chatStrip,
            label: "Lazurio Chat",
            server: { pid: 4_711, start: 1 },
          },
        ],
      ]),
    ),
  });
  const uploads = await realpath(await mkdtemp(join(tmpdir(), "view-chat-")));
  folders.push(uploads);
  const start = () => {
    const service = startViewService({
      origin,
      port,
      log: () => {},
      hub: {
        connect: remote.connect,
        holds,
        watchHolds: (callback) => {
          changed = callback;
          return { retry: () => {}, stop: () => {} };
        },
        serverRuns: () => runs,
        controlEveryMs: 20,
        uploadDirectory: uploads,
        screen: { width: 1920, height: 1080 },
        log: () => {},
      },
    });
    services.push(service);
    return service;
  };
  let service = start();
  await until(() => service.hub.ready, "the service knows the browser");
  return {
    address: `${origin}/t/${page}`,
    /** The tabs the Chat controls from now on. */
    controls: (tabs: readonly string[]) => {
      held = tabs;
      changed();
    },
    /** The Chat's server starts or ends, with no file changed. */
    runs: (now: boolean) => {
      runs = now;
    },
    /** As when an update restarts the service. */
    restart: async (meanwhile: () => void) => {
      await service.stop();
      meanwhile();
      service = start();
    },
  };
}

/** The person's own Chrome, each page of it in a tab of its own. */
type Person = Readonly<{
  open: (address: string) => Promise<PersonsPage>;
  close: () => Promise<void>;
}>;
type PersonsPage = Awaited<ReturnType<typeof personsPage>>;

async function personsPage(cdp: CdpConnection, address: string) {
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  const send = (method: string, params: Record<string, unknown> = {}) =>
    cdp.send(method, params, sessionId);
  const evaluate = async (expression: string): Promise<unknown> => {
    const answer = (await send("Runtime.evaluate", {
      returnByValue: true,
      awaitPromise: true,
      expression,
    })) as {
      result: { value?: unknown };
      exceptionDetails?: { exception?: { description?: string } };
    };
    if (answer.exceptionDetails !== undefined)
      throw new Error(
        answer.exceptionDetails.exception?.description ?? "page error",
      );
    return answer.result.value;
  };
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1000,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // What the page itself sends, whatever the service would do with it, and
  // every time its row appears or goes.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      globalThis.sent = [];
      globalThis.rows = [];
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        globalThis.sent.push(JSON.parse(data));
        return send.call(this, data);
      };
      document.addEventListener("DOMContentLoaded", () => {
        const row = document.getElementById("watching");
        new MutationObserver(() => globalThis.rows.push(!row.hidden))
          .observe(row, { attributes: true, attributeFilter: ["hidden"] });
      });`,
  });
  if (address !== "about:blank") {
    await send("Page.navigate", { url: address });
    await until(
      async () =>
        (await evaluate(
          "document.querySelector('.page > .status')?.hidden === true",
        )) === true,
      "the page is drawn",
    );
  }
  const seen = async () =>
    JSON.parse(
      String(
        await evaluate(`JSON.stringify({
          lang: document.documentElement.lang,
          row: !document.getElementById("watching").hidden,
          words: document.querySelector("#watching .watching-text").innerText,
          off: ["back", "forward", "reload"].filter((id) => document.getElementById(id).disabled),
          readOnly: document.getElementById("address").readOnly,
          address: document.getElementById("address").value,
          keys: !document.querySelector(".page > .keys").disabled,
        })`),
      ),
    ) as {
      lang: keyof typeof words;
      row: boolean;
      words: string;
      off: string[];
      readOnly: boolean;
      address: string;
      keys: boolean;
    };
  return {
    send,
    evaluate,
    seen,
    /** The kinds of messages the page sent since the last call that act in
     * the tab. */
    acted: async () => {
      const all = JSON.parse(
        String(await evaluate("JSON.stringify(sent.splice(0))")),
      ) as Parameters<typeof onlyWatches>[0][];
      return [
        ...new Set(
          all
            .filter((message) => !onlyWatches(message))
            .map((message) => message.t),
        ),
      ];
    },
    /** A click, a turn of the wheel and two keys over the picture. */
    act: async () => {
      const at = { x: 500, y: 400, button: "left", clickCount: 1 };
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", { type, ...at });
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: 500,
        y: 400,
        deltaX: 0,
        deltaY: 100,
      });
      for (const type of ["keyDown", "keyUp"])
        await send("Input.dispatchKeyEvent", {
          type,
          key: "a",
          code: "KeyA",
          windowsVirtualKeyCode: 65,
          ...(type === "keyDown" ? { text: "a" } : {}),
        });
      // The move and the wheel wait for the next frame.
      await evaluate(
        "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
      );
    },
    close: () => cdp.send("Target.closeTarget", { targetId }),
  };
}

let person: Person | null = null;
const services: ViewService[] = [];
const folders: string[] = [];

beforeAll(async () => {
  if (chrome === null) return;
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "view-chat-chrome-")),
  );
  const child = Bun.spawn(
    [
      chrome,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      // The runners' Linux user namespaces refuse Chrome's own sandbox; the
      // tabs only open this test's own pages.
      "--no-sandbox",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));
  person = {
    open: (address) => personsPage(cdp, address),
    close: async () => {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
  const blank = await person.open("about:blank");
  picture = String(
    await blank.evaluate(`(() => {
      const canvas = document.createElement("canvas");
      canvas.width = ${width};
      canvas.height = ${height};
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, ${width}, ${height});
      context.fillStyle = "#222";
      context.font = "28px sans-serif";
      context.fillText("The remote page", 40, 80);
      return canvas.toDataURL("image/jpeg").split(",")[1];
    })()`),
  );
  await blank.close();
}, 90_000);

afterEach(async () => {
  for (const service of services.splice(0)) await service.stop();
});

afterAll(async () => {
  await person?.close();
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

const tools = ["back", "forward", "reload"];

test.skipIf(chrome === null)(
  "a tab the Chat controls is shown with a row that says so, and the page sends none of its person's clicks, keys or addresses; once the Chat stopped it is theirs",
  async () => {
    const remote = new RemoteBrowser();
    const view = await viewWith(remote, [page]);
    const mine = await (person as Person).open(view.address);
    const watched = await mine.seen();
    const say = words[watched.lang];
    expect(watched).toMatchObject({
      row: true,
      words: say.chatControls,
      off: tools,
      readOnly: true,
      address: "https://example.com/form",
      keys: false,
    });
    await mine.act();
    // An address written into the bar goes nowhere either.
    await mine.evaluate("document.getElementById('address').focus()");
    for (const type of ["keyDown", "keyUp"])
      await mine.send("Input.dispatchKeyEvent", {
        type,
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
      });
    expect(await mine.acted()).toEqual([]);
    expect(remote.called("Input.")).toEqual([]);
    view.runs(false);
    await until(async () => !(await mine.seen()).row, "the row went");
    expect(await mine.seen()).toMatchObject({
      off: [],
      readOnly: false,
      keys: true,
    });
    await mine.act();
    expect((await mine.acted()).sort()).toEqual(["key", "mouse"]);
    await until(
      () =>
        remote.called("Input.dispatchMouseEvent").length >= 3 &&
        remote.called("Input.dispatchKeyEvent").length >= 2,
      "the person's input reached the tab",
    );
    await mine.close();
  },
  30_000,
);

test.skipIf(chrome === null)(
  "a dialog in a tab the Chat controls is only read here, over the page and without taking the focus; it is answered here once the tab is the person's",
  async () => {
    const remote = new RemoteBrowser();
    const view = await viewWith(remote, [page]);
    const mine = await (person as Person).open(view.address);
    await mine.evaluate("document.getElementById('address').focus()");
    const dialog = async () =>
      JSON.parse(
        String(
          await mine.evaluate(`JSON.stringify([...document.querySelectorAll("dialog")].map((dialog) => ({
            modal: dialog.matches(":modal"),
            words: [...dialog.querySelectorAll("p")].map((p) => p.textContent),
            answers: dialog.querySelectorAll("button, input").length,
            inPage: dialog.closest(".page") !== null,
            shown: dialog.getBoundingClientRect().height > 0,
          })))`),
        ),
      ) as unknown[];
    remote.emit("Page.javascriptDialogOpening", {
      type: "prompt",
      message: "Your name?",
      defaultPrompt: "",
    });
    await until(async () => (await dialog()).length > 0, "the dialog shows");
    const say = words[(await mine.seen()).lang];
    const read = {
      modal: false,
      words: ["Your name?", say.chatAnswers],
      answers: 0,
      inPage: true,
      shown: true,
    };
    expect(await dialog()).toEqual([read]);
    expect(await mine.evaluate("document.activeElement.id")).toBe("address");
    // The Chat's server ended while it waited: the person answers it.
    view.runs(false);
    await until(async () => !(await mine.seen()).row, "the row went");
    await until(
      async () => (await dialog()).some((d) => (d as typeof read).modal),
      "the dialog can be answered",
    );
    expect(await dialog()).toEqual([
      {
        ...read,
        modal: true,
        words: ["Your name?"],
        answers: 3,
        inPage: false,
      },
    ]);
    // The Chat is back before they did: only read again.
    view.runs(true);
    view.controls([page]);
    await until(async () => (await mine.seen()).row, "the row is back");
    await until(
      async () => (await dialog()).some((d) => !(d as typeof read).modal),
      "the dialog is only read",
    );
    expect(await dialog()).toEqual([read]);
    view.runs(false);
    await until(
      async () => (await dialog()).some((d) => (d as typeof read).modal),
      "the dialog can be answered again",
    );
    await mine.evaluate(`(() => {
      const dialog = document.querySelector("dialog");
      dialog.querySelector("input").value = "Alena";
      dialog.querySelector(".button.primary").click();
    })()`);
    await until(
      () => remote.called("Page.handleJavaScriptDialog").length > 0,
      "the answer reached the tab",
    );
    expect(remote.called("Page.handleJavaScriptDialog")[0]?.params).toEqual({
      accept: true,
      promptText: "Alena",
    });
    expect(await dialog()).toEqual([]);
    await mine.close();
  },
  30_000,
);

test.skipIf(chrome === null)(
  "a tab the Chat takes over while its person writes an address gives it up; a restarted service leaves the row in place, and takes it away when the Chat ended meanwhile",
  async () => {
    const remote = new RemoteBrowser();
    const view = await viewWith(remote, []);
    const mine = await (person as Person).open(view.address);
    expect((await mine.seen()).row).toBe(false);
    await mine.evaluate("document.getElementById('address').focus()");
    await mine.send("Input.insertText", { text: "https://example.org/" });
    expect((await mine.seen()).address).toBe("https://example.org/");
    view.controls([page]);
    await until(async () => (await mine.seen()).row, "the row shows");
    expect(await mine.seen()).toMatchObject({
      address: "https://example.com/form",
      readOnly: true,
    });
    await mine.evaluate("rows.splice(0)");
    const connected = () =>
      mine.evaluate("sent.filter((m) => m.t === 'hello').length");
    const before = Number(await connected());
    await view.restart(() => {});
    await until(
      async () => Number(await connected()) > before,
      "the page came back",
    );
    await Bun.sleep(100);
    expect(await mine.evaluate("JSON.stringify(rows)")).toBe("[]");
    expect((await mine.seen()).row).toBe(true);
    await view.restart(() => view.runs(false));
    await until(async () => !(await mine.seen()).row, "the row went");
    expect((await mine.seen()).off).toEqual([]);
    await mine.close();
  },
  30_000,
);

test.skipIf(chrome === null)(
  "a pop-up the Chat takes over says it in its own panel, which stays inside a low window, and cannot be closed or given a file here, beside a page that is the person's",
  async () => {
    const remote = new RemoteBrowser();
    const view = await viewWith(remote, []);
    const mine = await (person as Person).open(view.address);
    await mine.send("Emulation.setDeviceMetricsOverride", {
      width: 1000,
      height: 330,
      deviceScaleFactor: 1,
      mobile: false,
    });
    remote.open();
    const panel = async () =>
      JSON.parse(
        String(
          await mine.evaluate(`(() => {
            const panel = document.querySelector(".popup");
            if (panel === null || panel.querySelector(".page > .status")?.hidden !== true) return "null";
            const row = panel.querySelector(".watching");
            const room = document.querySelector(".area").getBoundingClientRect();
            const whole = panel.getBoundingClientRect();
            const body = panel.querySelector(".popup-body").getBoundingClientRect();
            return JSON.stringify({
              row: !row.hidden,
              words: row.innerText,
              lines: Math.round((row.offsetHeight - 15) / 18),
              inside: whole.top >= room.top && whole.bottom <= room.bottom,
              width: Math.round(whole.width),
              close: !panel.querySelector(".popup-head .tool").disabled,
              x: Math.round(body.left + body.width / 2),
              y: Math.round(body.top + body.height / 2),
            });
          })()`),
        ),
      ) as null | {
        row: boolean;
        words: string;
        lines: number;
        inside: boolean;
        width: number;
        close: boolean;
        x: number;
        y: number;
      };
    // A file dragged over it, and whether the panel offers to take it.
    const file = join(folders.at(-1) as string, "invoice.txt");
    await Bun.write(file, "an invoice");
    const drag = async (...types: readonly string[]) => {
      const at = await panel();
      for (const type of types)
        await mine.send("Input.dispatchDragEvent", {
          type,
          x: at?.x,
          y: at?.y,
          data: { items: [], files: [file], dragOperationsMask: 1 },
        });
    };
    const offers = () =>
      mine.evaluate(
        "[...document.querySelectorAll('.drop-veil, .transfer')].filter((note) => !note.hidden).length",
      );
    await until(async () => (await panel()) !== null, "the pop-up shows");
    expect(await panel()).toMatchObject({
      row: false,
      inside: true,
      close: true,
    });
    await drag("dragEnter", "dragOver");
    expect(await offers()).toBe(1);
    await drag("dragCancel");
    await until(async () => (await offers()) === 0, "the offer went");
    view.controls([popup]);
    await until(async () => (await panel())?.row === true, "the panel says it");
    const seen = await mine.seen();
    const taken = await panel();
    expect(taken).toMatchObject({
      words: words[seen.lang].chatControls,
      inside: true,
      close: false,
    });
    // Not one word a line under a picture that got narrow, nor all in one
    // line past it.
    expect(taken?.lines).toBeLessThanOrEqual(3);
    expect(taken?.width).toBeLessThanOrEqual(330);
    expect(seen).toMatchObject({ row: false, off: [], readOnly: false });
    // The drop does not replace the view with the file either.
    await mine.evaluate("globalThis.stayed = true");
    await drag("dragEnter", "dragOver");
    expect(await offers()).toBe(0);
    await drag("drop");
    await Bun.sleep(100);
    expect(await offers()).toBe(0);
    expect(await mine.evaluate("globalThis.stayed")).toBe(true);
    expect(remote.called("Input.dispatchDragEvent")).toEqual([]);
    view.controls([]);
    await until(async () => (await panel())?.row === false, "the row went");
    await mine.evaluate(
      "document.querySelector('.popup .popup-head .tool').click()",
    );
    await until(
      () => remote.called("Target.closeTarget").length > 0,
      "the pop-up closes",
    );
    await mine.close();
  },
  30_000,
);

test.skipIf(chrome === null)(
  "a tab that ends while the Chat controls it says only that",
  async () => {
    const remote = new RemoteBrowser();
    const view = await viewWith(remote, [page]);
    const mine = await (person as Person).open(view.address);
    expect((await mine.seen()).row).toBe(true);
    remote.end(page);
    const say = words[(await mine.seen()).lang];
    await until(
      async () =>
        String(await mine.evaluate("document.body.innerText")).includes(
          say.closed,
        ),
      "the page says it",
    );
    expect((await mine.seen()).row).toBe(false);
    await mine.close();
  },
  30_000,
);
