import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { bootElementId } from "../src/launchpad/boot";
import { startLaunchpad } from "../src/launchpad/server";
import { webFilesPath } from "../src/launchpad/web-build";
import { parseMachineContext } from "../src/machine/context";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";
import {
  handoverEntry,
  organizationWithEntry,
  withChatPanel,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import { freePort } from "./fixtures/ports";
import { readZip } from "./fixtures/zip-reader";

// `<lazurio-screen>` in a real browser (F36's addendum of 2026-12-26): what a
// frame could break and the unit tests cannot see. A real hosted Launchpad
// serves the Files screen over a temporary Documents folder; a page as small
// as it can be stands for Chat on the Environment's own Chat origin, a
// different one, and keeps the address as Chat does. Both are HTTPS behind
// one local gateway of this test, which gives the Launchpad its session.
// Skipped where no Chrome or no `openssl` is installed;
// `LAZURIO_TEST_CHROME` names a Chrome.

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
const runs =
  chrome !== null &&
  Bun.which("openssl") !== null &&
  process.platform !== "win32";

const host = "workspace.example.lazurio.io";
const chat = `https://t3code.${host}`;
const launchpad = `https://launchpad.${host}`;
const elsewhere = "https://elsewhere.example.org";

// Chat, as far as a screen can tell: it hands the place over from its
// address and changes that address when the screen asks.
const chatPage = `<!doctype html><html lang="cs"><title>Chat</title>
<style>:root { color-scheme: dark; --background: rgb(1, 2, 3); } html, body { height: 100%; margin: 0; } lazurio-screen { height: 90%; }</style>
<textarea id="draft"></textarea>
<lazurio-screen lang="cs"></lazurio-screen>
<button id="after">after</button>
<script type="module">
  import "/.lazurio/shell.js";
  const screen = document.querySelector("lazurio-screen");
  window.heard = [];
  const show = () => {
    screen.setAttribute("at", new URLSearchParams(location.search).get("at") ?? "");
    screen.setAttribute("screen", location.pathname.slice(1));
  };
  addEventListener("popstate", show);
  addEventListener("lazurio-screen", ({ detail }) => {
    heard.push(detail);
    if (detail.kind !== "navigate") return;
    history.pushState(null, "", detail.at === "" ? location.pathname : "?" + new URLSearchParams({ at: detail.at }));
    show();
  });
  show();
</script></html>`;

// The same frame on an origin that is not the Environment's.
const foreignPage = `<!doctype html><title>elsewhere</title>
<iframe src="${launchpad}/screen/files"></iframe>`;

const folder = "Nabídky 2026";
const inner = "100% hotovo";
const report = "zpráva.txt";

async function world() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "screen-")));
  const home = join(parent, "home");
  const documents = join(home, "Documents");
  const base = join(home, "Lazurio");
  await mkdir(join(documents, folder, inner), { recursive: true });
  const content = randomBytes(300_000);
  await writeFile(join(documents, folder, inner, report), content);
  for (const path of ["", "organizations", "personalspace"])
    await mkdir(join(base, path), { recursive: true, mode: 0o700 });
  const preset = "hosted-organization-personal";
  const port = freePort();
  await initializeHandoverFolder(base, {
    preset,
    machine: organizationWithEntry(port, host),
    profile: presetProfile(preset, executionOs(process.platform)),
  });
  const { team: _, ...owner } = organization.owner;
  const cookie = "__Secure-lazurio-workspace=valid";
  const app = await startLaunchpad(
    base,
    undefined,
    undefined,
    undefined,
    {
      fetcher: async (_url, init) =>
        new Response(null, {
          status:
            new Headers(init.headers).get("cookie") === cookie ? 200 : 401,
        }),
      liveContext: async () =>
        parseMachineContext(
          Buffer.from(
            JSON.stringify({
              ...organization,
              owner,
              entry: withChatPanel(handoverEntry(host, port)),
            }),
          ),
        ),
    },
    undefined,
    undefined,
    undefined,
    undefined,
    { home, folder: base },
  );

  const shell = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "src", "shell", "index.ts")],
    target: "browser",
    format: "esm",
  });
  const script = await shell.outputs[0]?.text();
  const key = join(parent, "key.pem");
  const cert = join(parent, "cert.pem");
  const made = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=example -keyout ${key} -out ${cert}`.split(
      " ",
    ),
    { stdout: "ignore", stderr: "pipe" },
  );
  if (!made.success) throw new Error(made.stderr.toString());

  const state = {
    signedIn: true,
    slow: false,
    /** Whether the Launchpad does not answer behind the gateway. */
    down: false,
    /** How long the gateway holds an answer, in ms. */
    held: (_path: string): number => 0,
    /** Resolves once the gateway may pass on the answer it already has. */
    late: async (_path: string): Promise<void> => {},
  };
  const asked: string[] = [];
  const html = (page: string) =>
    new Response(page, { headers: { "content-type": "text/html" } });
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    async fetch(request) {
      const url = new URL(request.url);
      const name = url.hostname;
      asked.push(`${name}${url.pathname}`);
      if (name === new URL(elsewhere).hostname) return html(foreignPage);
      if (name === new URL(chat).hostname) {
        if (url.pathname === "/.lazurio/shell.js")
          return new Response(script, {
            headers: { "content-type": "text/javascript" },
          });
        if (!url.pathname.startsWith("/.lazurio/")) return html(chatPage);
      }
      await Bun.sleep(state.held(url.pathname));
      if (name !== new URL(chat).hostname && !state.signedIn)
        // The gateway's own sign-in page, which nobody may frame.
        return new Response("sign in", {
          status: 401,
          headers: { "content-security-policy": "frame-ancestors 'none'" },
        });
      if (state.down)
        return new Response("<h1>Bad gateway</h1>", { status: 502 });
      const headers = new Headers(request.headers);
      headers.set("host", `launchpad.${host}`);
      headers.set("cookie", cookie);
      headers.delete("accept-encoding");
      const answer = await fetch(
        `http://127.0.0.1:${port}${url.pathname}${url.search}`,
        {
          method: request.method,
          headers,
          body:
            state.slow && request.body !== null
              ? request.body.pipeThrough(
                  new TransformStream({
                    async transform(chunk, controller) {
                      if (state.slow) await Bun.sleep(20);
                      controller.enqueue(chunk);
                    },
                  }),
                )
              : request.body,
          redirect: "manual",
          signal: request.signal,
        },
      );
      await state.late(url.pathname);
      return answer;
    },
  });

  const profile = join(parent, "chrome");
  const downloads = join(parent, "downloads");
  await mkdir(downloads);
  const child = Bun.spawn(
    [
      chrome as string,
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      // Only this test's own hosts, on this computer.
      `--host-resolver-rules=MAP * 127.0.0.1:${gateway.port}`,
      "--ignore-certificate-errors",
      // One DevTools session sees the frame too.
      "--disable-site-isolation-trials",
      "--disable-features=IsolateOrigins,site-per-process",
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    {
      stdout: "ignore",
      stderr: "ignore",
      // Chrome names a saved file as the system can write it.
      env: { ...process.env, LC_ALL: "C.UTF-8" },
    },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloads,
  });
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  const { sessionId } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  const send = (method: string, params: Record<string, unknown> = {}) =>
    cdp.send(method, params, sessionId);
  await send("Page.enable");

  type Tree = Readonly<{
    frame: Readonly<{ id: string; url: string }>;
    childFrames?: readonly Tree[];
  }>;
  async function evaluate(expression: string, contextId?: number) {
    const { result, exceptionDetails } = (await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
      ...(contextId === undefined ? {} : { contextId }),
    })) as { result: { value: unknown }; exceptionDetails?: unknown };
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    return result.value;
  }
  const frameId = async () =>
    ((await send("Page.getFrameTree")) as { frameTree: Tree }).frameTree
      .childFrames?.[0]?.frame.id ?? null;
  return {
    asked,
    content,
    documents,
    downloads,
    state,
    page: (expression: string) => evaluate(expression),
    /** Inside the frame; null while there is none. */
    async frame(expression: string) {
      const id = await frameId();
      if (id === null) return null;
      const { executionContextId } = (await send("Page.createIsolatedWorld", {
        frameId: id,
      })) as { executionContextId: number };
      return evaluate(expression, executionContextId);
    },
    open: (url: string) => send("Page.navigate", { url }),
    /** The colour that a person sees at a point of the window. */
    async seen(x: number, y: number) {
      const { data } = (await send("Page.captureScreenshot", {
        clip: { x, y, width: 1, height: 1, scale: 1 },
      })) as { data: string };
      return evaluate(`fetch("data:image/png;base64,${data}")
        .then((answer) => answer.blob())
        .then(createImageBitmap)
        .then((picture) => {
          const canvas = new OffscreenCanvas(1, 1).getContext("2d");
          canvas.drawImage(picture, 0, 0);
          return canvas.getImageData(0, 0, 1, 1).data.join();
        })`);
    },
    /** Whether the browser may use what it loaded before. */
    async caches(allowed: boolean) {
      await send("Network.enable");
      await send("Network.setCacheDisabled", { cacheDisabled: !allowed });
    },
    async press(key: string, modifiers = 0, repeats = 0) {
      const code = { Escape: 27, Tab: 9 }[key];
      const held = Array.from({ length: repeats }, () => "rawKeyDown");
      for (const [index, type] of ["rawKeyDown", ...held, "keyUp"].entries())
        await send("Input.dispatchKeyEvent", {
          type,
          key,
          code: key,
          windowsVirtualKeyCode: code,
          modifiers,
          autoRepeat: type === "rawKeyDown" && index > 0,
        });
    },
    wheel: (x: number, y: number, down: number) =>
      send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: 0,
        deltaY: down,
      }),
    size: (width: number) =>
      send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      }),
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      gateway.stop(true);
      await app.close();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

let it: Awaited<ReturnType<typeof world>>;
beforeAll(async () => {
  if (runs) it = await world();
}, 120_000);
afterAll(async () => {
  await it?.close();
});

/** Asks until the answer is the expected one; the last answer otherwise. */
async function settles(
  ask: () => Promise<unknown>,
  expected: unknown,
  withinMs = 15_000,
) {
  const deadline = Date.now() + withinMs;
  let answer: unknown;
  do {
    answer = await ask().catch((error) => String(error));
    if (Bun.deepEquals(answer, expected)) break;
    await Bun.sleep(50);
  } while (Date.now() < deadline);
  expect(answer).toEqual(expected);
}

const heading = () => it.frame("document.querySelector('h1')?.textContent");
/** The current folder ends the path; the Documents folder has no path. */
const place = () =>
  it.frame(
    "document.querySelector('[aria-current=page]')?.textContent ?? document.querySelector('h1')?.textContent",
  );
/** Clicks what is there, once it is. */
const press = (found: string) =>
  settles(
    () =>
      it.frame(
        `(() => { const found = ${found}; found?.click(); return found != null; })()`,
      ),
    true,
  );
/** The link to a folder or a file, which its name's title tells from the
 * path above and from the download beside it. */
const link = (name: string) =>
  `document.querySelector('a:has([title="${name}"])')`;
const click = (name: string) => press(link(name));
/** Chooses a file to upload, as the button of the folder does. */
const choose = (name: string, bytes: number) =>
  it.frame(`(() => {
    const content = new Uint8Array(${bytes}).map((_, index) => index % 251);
    const chosen = new DataTransfer();
    chosen.items.add(new File([content], ${JSON.stringify(name)}));
    const input = document.querySelector("input[type=file]");
    input.files = chosen.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
const notice = () =>
  it.page(
    "document.querySelector('lazurio-screen').shadowRoot.querySelector('[role=alert] p')?.textContent ?? null",
  );

test.skipIf(!runs)(
  "each folder is one step of Chat's own history, the frame stays and Chat keeps what is written in it",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    await it.page("document.getElementById('draft').value = 'a draft'");
    const steps = (await it.page("history.length")) as number;
    // A page that loaded again would lose this.
    await it.frame("document.documentElement.dataset.kept = 'yes'");
    const kept = () => it.frame("document.documentElement.dataset.kept");

    for (let round = 1; round <= 3; round += 1) {
      await click(folder);
      await settles(place, folder);
      await click(inner);
      await settles(place, inner);
      await it.page("history.back()");
      await settles(place, folder);
      await it.page("history.forward()");
      await settles(place, inner);
      await it.page("history.go(-2)");
      await settles(place, "Dokumenty");
      expect(await it.page("location.search")).toBe("");
    }
    // Two folders, however often they were walked: no step of the frame's.
    expect(await it.page("history.length")).toBe(steps + 2);
    expect(await kept()).toBe("yes");
    expect(await it.page("document.getElementById('draft').value")).toBe(
      "a draft",
    );
  },
  60_000,
);

test.skipIf(!runs)(
  "a link to a folder opens it, whatever characters its name has, in Chat's language and colours",
  async () => {
    const at = `${folder}/${inner}`;
    await it.open(`${chat}/files?${new URLSearchParams({ at })}`);
    await settles(place, inner);
    expect(await it.frame("document.documentElement.lang")).toBe("cs");
    expect(
      await it.frame(
        "[document.documentElement.classList.contains('dark'), getComputedStyle(document.documentElement).getPropertyValue('--background').trim()]",
      ),
    ).toEqual([true, "rgb(1, 2, 3)"]);
    await click(report);
    await settles(heading, report);
    // The old page answers until the new one is there.
    await it.page("window.reloading = true; location.reload()");
    await settles(() => it.page("typeof window.reloading"), "undefined");
    await settles(heading, report);
    for (const width of [390, 1280]) {
      await it.size(width);
      expect(
        await it.frame(
          "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
        ),
      ).toBe(true);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "what a screen has no room for is reached with the wheel",
  async () => {
    /** Whether the last thing on the screen lies under its edge. */
    const more = () =>
      it.frame(
        "[...document.querySelectorAll('main *')].at(-1).getBoundingClientRect().bottom > innerHeight",
      );
    for (const path of ["apps", "connections", "files", "settings?at=agents"]) {
      await it.open(`${chat}/${path}`);
      await settles(
        () => it.frame("document.querySelector('main') !== null"),
        true,
      );
      await it.page(
        "void (document.querySelector('lazurio-screen').style.height = '150px')",
      );
      await settles(more, true);
      const middle = (await it.page(`(() => {
        const { left, top, width } = document.querySelector("lazurio-screen").getBoundingClientRect();
        return [left + width / 2, top + 75];
      })()`)) as [number, number];
      await settles(async () => {
        await it.wheel(...middle, 5_000);
        return more();
      }, false);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "until a screen has Chat's look, a dark Chat shows through it and nothing light flashes",
  async () => {
    const code = Promise.withResolvers<void>();
    it.state.late = async (path) => {
      if (path.endsWith(".js") && path.startsWith(webFilesPath))
        await code.promise;
    };
    await it.caches(false);
    try {
      await it.open(`${chat}/files`);
      // The page and its stylesheet are there, the code that asks Chat is not.
      await settles(
        () => it.frame("getComputedStyle(document.body).overflow"),
        "hidden",
      );
      expect(
        await it.frame("document.documentElement.hasAttribute('data-dressed')"),
      ).toBe(false);
      const [inside, beside] = (await it.page(`(() => {
        const { left, top, bottom } = document.querySelector("lazurio-screen").getBoundingClientRect();
        return [[left + 20, top + 200], [left + 200, bottom + 10]];
      })()`)) as [[number, number], [number, number]];
      const around = await it.seen(...beside);
      expect(await it.seen(...inside)).toBe(around as string);
      code.resolve();
      await settles(() => it.seen(...inside), "1,2,3,255");
    } finally {
      code.resolve();
      it.state.late = async () => {};
      await it.caches(true);
    }
  },
  30_000,
);

test.skipIf(!runs)(
  "a screen looks as on a phone and in the neutral look exactly while Chat says so",
  async () => {
    await it.open(`${chat}/settings?at=theme`);
    const look = () =>
      it.frame(`(() => {
        const card = document.querySelector("[data-slot=settings-group]");
        return [getComputedStyle(card).borderRadius, document.documentElement.hasAttribute("data-lazurio-neutral")];
      })()`);
    await settles(look, ["12px", false]);
    await it.page(`(() => {
      document.querySelector("lazurio-screen").toggleAttribute("phone", true);
      document.documentElement.style.setProperty("--lazurio-button", "#dce7ff");
    })()`);
    await settles(look, ["23px", true]);
    await it.page(`(() => {
      document.querySelector("lazurio-screen").toggleAttribute("phone", false);
      document.documentElement.style.removeProperty("--lazurio-button");
    })()`);
    await settles(look, ["12px", false]);
  },
  30_000,
);

test.skipIf(!runs)(
  "a file goes in and out of the frame byte for byte, a folder as a ZIP, and a cancelled upload leaves nothing",
  async () => {
    await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
    await settles(place, folder);
    await choose("příloha.bin", 200_000);
    const stored = join(it.documents, folder, "příloha.bin");
    await settles(async () => existsSync(stored), true);
    await settles(
      async () => Buffer.compare(await readFile(stored), pattern(200_000)),
      0,
    );
    // The list shows it without being asked.
    await settles(() => it.frame(`${link("příloha.bin")} !== null`), true);

    it.state.slow = true;
    try {
      await choose("první.bin", 50_000_000);
      await choose("druhý.bin", 200_000);
      await press("document.querySelector('button[aria-label*=druhý]')");
      await press("document.querySelector('button[aria-label*=první]')");
      // Only the one that still waited is surely not stored.
      await settles(
        async () =>
          /první\.binZrušeno\. Pokud se soubor stihl nahrát, .*druhý\.binZrušeno$/.test(
            String(await uploads()),
          ),
        true,
      );
    } finally {
      it.state.slow = false;
    }
    await settles(
      async () => (await readdir(join(it.documents, folder))).sort(),
      [inner, "příloha.bin"].sort(),
    );

    const saved = async (name: string) => {
      const path = join(it.downloads, name);
      await settles(async () => existsSync(path), true);
      return readFile(path);
    };
    await it.frame(
      'document.querySelector(\'a[href*="zip"], a[href*="ZIP"]\').click()',
    );
    const { entries } = readZip(await saved(`${folder}.zip`));
    const zipped = entries.find(({ name }) =>
      name.endsWith(`${inner}/${report}`),
    );
    expect(Buffer.compare(zipped?.data ?? Buffer.of(), it.content)).toBe(0);
    await click(inner);
    await settles(place, inner);
    await press(`document.querySelector('a[aria-label*="${report}"]')`);
    expect(Buffer.compare(await saved(report), it.content)).toBe(0);
  },
  120_000,
);

/** What the screen says of its uploads; null where it says nothing. */
const uploads = () =>
  it.frame(
    "document.querySelector('[aria-labelledby=uploads]')?.textContent ?? null",
  );

test.skipIf(!runs)(
  "an upload cancelled once the server has the file: the screen says that it may be there, and the list shows it",
  async () => {
    await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
    await settles(place, folder);
    const stored = join(it.documents, folder, "pozdě.bin");
    const passes = Promise.withResolvers<void>();
    it.state.late = async (path) => {
      if (path === "/api/files/upload") await passes.promise;
    };
    try {
      await choose("pozdě.bin", 200_000);
      await settles(async () => existsSync(stored), true);
      await press("document.querySelector('button[aria-label*=pozdě]')");
      await settles(
        async () =>
          /pozdě\.binZrušeno\. Pokud se soubor stihl nahrát, /.test(
            String(await uploads()),
          ),
        true,
      );
    } finally {
      it.state.late = async () => {};
      passes.resolve();
    }
    // The list says what became of it.
    await settles(() => it.frame(`${link("pozdě.bin")} !== null`), true);
    await rm(stored);
  },
  60_000,
);

test.skipIf(!runs)(
  "an upload whose answer the screen did not wait for is said when it opens again, once",
  async () => {
    const open = async () => {
      await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
      await settles(place, folder);
    };
    await open();
    const before = (await readdir(join(it.documents, folder))).sort();
    it.state.slow = true;
    try {
      await choose("nedošlo.bin", 50_000_000);
      await settles(
        () => it.frame("document.querySelector('[role=progressbar]') !== null"),
        true,
      );
      await open();
      expect(await uploads()).toMatch(/nedošlo\.bin.*nepodařilo ověřit/);
      await open();
      expect(await uploads()).toBeNull();
    } finally {
      it.state.slow = false;
    }
    await settles(
      async () => (await readdir(join(it.documents, folder))).sort(),
      before,
    );
  },
  60_000,
);

test.skipIf(!runs)(
  "while a folder is read, nothing acts on the one still shown",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    const before = await readdir(it.documents);
    it.state.held = (path) => (path === "/api/files/list" ? 2_000 : 0);
    try {
      await click(folder);
      await settles(() => it.page("location.search !== ''"), true);
      const upload =
        "[...document.querySelectorAll('button')].find((each) => each.textContent.includes('Nahrát'))";
      await settles(
        () => it.frame(`${upload}.closest('[inert]') !== null`),
        true,
      );
      expect(await place()).toBe("Dokumenty");
      expect(
        await it.frame(`(() => {
          const dragged = new DataTransfer();
          dragged.items.add(new File(["x"], "omylem.txt"));
          const over = new DragEvent("dragover", { dataTransfer: dragged, bubbles: true, cancelable: true });
          document.body.dispatchEvent(over);
          document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dragged, bubbles: true, cancelable: true }));
          return over.defaultPrevented;
        })()`),
      ).toBe(true);
      await settles(place, folder);
      expect(await it.frame("document.querySelector('[inert]') === null")).toBe(
        true,
      );
    } finally {
      it.state.held = () => 0;
    }
    expect(await readdir(it.documents)).toEqual(before);
    expect(await readdir(join(it.documents, folder))).not.toContain(
      "omylem.txt",
    );
  },
  60_000,
);

test.skipIf(!runs)(
  "a long folder shows its first rows and then all of them, and read again it keeps the rows that say the same",
  async () => {
    const name = "dlouhá";
    const long = join(it.documents, name);
    await mkdir(long);
    const then = new Date("2026-10-02T08:30:00.000Z");
    for (let index = 0; index < 300; index += 1) {
      const file = join(long, `${String(index).padStart(3, "0")}.txt`);
      await writeFile(file, "x");
      await utimes(file, then, then);
    }
    const rows = "[...document.querySelectorAll('li a span[title]')]";
    const names = () =>
      it.frame(`${rows}.map((row) => row.title).sort().join()`);
    const all = (await readdir(long)).sort();
    try {
      await it.open(`${chat}/files`);
      await settles(place, "Dokumenty");
      // What stood on the page after each change of it: rows, and the count
      // that the heading says.
      await it.frame(`(() => {
        const drawn = document.documentElement.dataset;
        drawn.drawn = "";
        new MutationObserver(() => {
          if (document.querySelector('[aria-current=page]')?.textContent !== ${JSON.stringify(name)}) return;
          const now = ${rows}.length + "/" + document.querySelector('h2 span')?.textContent + " ";
          if (!drawn.drawn.endsWith(now)) drawn.drawn += now;
        }).observe(document.getElementById('root'), { childList: true, subtree: true });
      })()`);
      await click(name);
      await settles(names, all.join());
      expect(await it.frame("document.documentElement.dataset.drawn")).toBe(
        "100/300 300/300 ",
      );

      // A row in focus and a selection in another one outlive a new reading.
      await it.frame(`(() => {
        const drawn = ${rows};
        for (const row of drawn) row.dataset.kept = "yes";
        drawn[250].closest('a').focus();
        getSelection().selectAllChildren(drawn[200]);
      })()`);
      const held = () =>
        it.frame(
          "[document.activeElement.textContent, getSelection().toString()]",
        );
      const before = await held();
      await writeFile(join(long, all[7] as string), "changed");
      await rm(join(long, all[8] as string));
      await writeFile(join(long, "nový.txt"), "new");
      await Bun.sleep(2_100);
      await it.frame(
        "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
      const now = (await readdir(long)).sort();
      await settles(names, now.join());
      expect(
        await it.frame(`${rows}.filter((row) => row.dataset.kept).length`),
      ).toBe(299);
      expect(await held()).toEqual(before);

      // The list follows the search, and comes back whole.
      const search = (text: string) =>
        it.frame(`(() => {
          const field = document.querySelector('input[type=search]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(text)});
          field.dispatchEvent(new Event('input', { bubbles: true }));
          return field.value;
        })()`);
      expect(await search("29")).toBe("29");
      await settles(names, now.filter((each) => each.includes("29")).join());
      await search("nothing like this");
      await settles(
        () =>
          it.frame(
            "document.querySelector('section p[role=status]')?.textContent",
          ),
        "Žádný soubor neodpovídá hledání.",
      );
      await search("");
      await settles(names, now.join());
    } finally {
      await rm(long, { recursive: true, force: true });
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "a download of a file that is gone leaves the screen and Chat's history as they were",
  async () => {
    const gone = join(it.documents, folder, "smazáno.txt");
    await writeFile(gone, "soon gone");
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    await click(folder);
    await settles(place, folder);
    const steps = await it.page("history.length");
    await rm(gone);
    await press("document.querySelector('a[aria-label*=\"smazáno.txt\"]')");
    // What is gone leaves the list.
    await settles(() => it.frame(`${link("smazáno.txt")} === null`), true);
    await Bun.sleep(500);
    expect(await place()).toBe(folder);
    expect(await notice()).toBeNull();
    expect(await it.page("history.length")).toBe(steps);
    await it.page("history.back()");
    await settles(place, "Dokumenty");
  },
  60_000,
);

const pattern = (size: number) =>
  Buffer.from(new Uint8Array(size).map((_, index) => index % 251));

test.skipIf(!runs)(
  "Escape and Tab leave the frame, and Escape something used does not",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    await it.page(
      "document.querySelector('lazurio-screen').shadowRoot.querySelector('iframe').focus()",
    );
    await settles(
      () =>
        it.frame(
          "document.querySelector('input[type=search]')?.focus(); document.activeElement.type",
        ),
      "search",
    );
    // What is typed there goes first, and only by itself: not while its
    // characters are being composed.
    const typed = () => it.frame("document.activeElement.value");
    await it.frame("document.execCommand('insertText', false, 'zpráva')");
    await it.frame(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown",
      { key: "Escape", isComposing: true, bubbles: true, cancelable: true }))`);
    expect(await typed()).toBe("zpráva");
    await it.press("Escape");
    await settles(typed, "");
    // Time enough for the word to Chat that must not come.
    await Bun.sleep(300);
    expect(await it.page("heard")).toEqual([]);
    await it.press("Escape");
    await settles(() => it.page("heard.at(-1)"), { kind: "close" });

    await it.page("heard.length = 0");
    const order = "document.querySelector('[aria-label=\"Řadit podle\"]')";
    const opened = () => it.frame(`${order}.ariaExpanded`);
    await press(order);
    await settles(opened, "true");
    // Held a little too long, it still closes only that.
    await it.press("Escape", 0, 3);
    await settles(opened, "false");
    expect(await it.page("heard.length")).toBe(0);

    // Forward to Chat's next control, and back in.
    const active = () => it.page("document.activeElement.localName");
    for (let step = 0; step < 40 && (await active()) !== "button"; step += 1)
      await it.press("Tab");
    expect(await active()).toBe("button");
    await it.press("Tab", 8);
    expect(await active()).toBe("lazurio-screen");
  },
  60_000,
);

test.skipIf(!runs)(
  "a file can start an unsent question with its path only when Chat offers compose",
  async () => {
    const name = 'Nabídka "50 %" #1 🎉.txt';
    const file = join(it.documents, folder, name);
    await writeFile(file, "private text");
    try {
      const query = new URLSearchParams({ at: `${folder}/${name}` });
      await it.open(`${chat}/files?${query}`);
      await settles(heading, name);
      const ask = `[...document.querySelectorAll("button")].find(button => button.textContent.includes("Zeptat se v chatu"))`;
      expect(await it.frame(`Boolean(${ask})`)).toBe(false);
      await it.page(
        "document.querySelector('lazurio-screen').toggleAttribute('compose', true)",
      );
      await settles(() => it.frame(`Boolean(${ask})`), true);
      expect(await it.page("heard")).toEqual([]);
      await press(ask);
      await settles(
        () => it.page("heard"),
        [{ kind: "compose", text: `~/Documents/${folder}/${name}\n\n` }],
      );
      expect(await heading()).toBe(name);
    } finally {
      await rm(file);
    }
  },
  30_000,
);

test.skipIf(!runs)(
  "a text for a new conversation reaches only a Chat that takes one, as it was written",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    const text = "Nová aplikace\n\tpro výjezdy <b>& lidi</b>";
    const hand = (value: string) =>
      it.frame(
        `parent.postMessage({ type: "lazurio-screen:compose", text: ${JSON.stringify(value)} }, "${chat}")`,
      );
    await hand(text);
    await Bun.sleep(300);
    expect(await it.page("heard")).toEqual([]);

    await it.page(
      "document.querySelector('lazurio-screen').toggleAttribute('compose', true)",
    );
    await hand("\u001b[2Jnot this");
    await hand("");
    await hand(text);
    await settles(() => it.page("heard"), [{ kind: "compose", text }]);
    // The place and the page in the frame stay as they were.
    expect(await place()).toBe("Dokumenty");
  },
  30_000,
);

test.skipIf(!runs)(
  "a theme and a language chosen in a screen are Chat's at once",
  async () => {
    // The person never leaves the frame, so nothing else makes the shell read.
    await it.open(`${chat}/settings?at=theme`);
    const theme = () =>
      it.page("document.documentElement.dataset.lazurioEnvironmentTheme");
    await settles(theme, "lazurio");
    await press("document.querySelector('[role=radio][aria-label=Ocean]')");
    await settles(theme, "ocean");

    await it.open(`${chat}/settings?at=agents`);
    await it.page(`import("/.lazurio/shell.js").then(({ subscribeAppsLocale }) =>
      void subscribeAppsLocale((language) => (window.language = language)))`);
    await settles(() => it.page("language"), "en");
    await press("document.querySelector('[role=combobox][aria-label=Jazyk]')");
    await press(
      "[...document.querySelectorAll('[role=option]')].find(({ textContent }) => textContent === 'Čeština')",
    );
    await settles(() => it.page("language"), "cs");
  },
  60_000,
);

test.skipIf(!runs)(
  "a screen that is one part of a page of Chat is as tall as what it shows, also when that changes",
  async () => {
    await it.open(`${chat}/settings?at=theme`);
    await it.page(`(() => {
      const screen = document.querySelector("lazurio-screen");
      screen.style.height = "auto";
      screen.toggleAttribute("fit", true);
    })()`);
    const tall = () =>
      it.page("document.querySelector('lazurio-screen').offsetHeight");
    const fits = () =>
      settles(
        async () =>
          (await tall()) ===
          (await it.frame(
            "Math.ceil(document.querySelector('main')?.getBoundingClientRect().height)",
          )),
        true,
      );
    const stones = "[...document.querySelectorAll('[role=radio]')]";
    await settles(() => it.frame(`${stones}.length > 1`), true);
    await fits();
    const before = (await tall()) as number;
    await press(`${stones}.find((stone) => stone.ariaChecked !== "true")`);
    await settles(
      () => it.frame("document.querySelector('main [role=status]').innerText"),
      "Uloženo.",
    );
    await fits();
    expect(await tall()).toBeGreaterThan(before);
    try {
      await it.size(390);
      await fits();
    } finally {
      await it.size(1280);
    }
  },
  30_000,
);

test.skipIf(!runs)(
  "a screen that cannot be one part of a page of Chat fills its place though Chat asks it to fit, and so do the words said instead of it",
  async () => {
    const fit = () =>
      it.page(
        "document.querySelector('lazurio-screen').toggleAttribute('fit', true)",
      );
    /** Whether a part of the element takes all of its place. */
    const fills = (part: string) =>
      it.page(`(() => {
        const screen = document.querySelector("lazurio-screen");
        const place = screen.getBoundingClientRect();
        const found = screen.shadowRoot.querySelector("${part}").getBoundingClientRect();
        return place.height > 0 && found.top === place.top && found.height === place.height;
      })()`);
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    await fit();
    expect(await fills("iframe")).toBe(true);

    it.state.signedIn = false;
    try {
      await click(folder);
      await settles(async () => (await notice()) !== null, true);
      expect(await fills(".notice")).toBe(true);
    } finally {
      it.state.signedIn = true;
    }

    // One this release does not have is said as tall as its words, where
    // Chat left the height to the screen.
    await it.open(`${chat}/nothing-like-this`);
    await settles(async () => (await notice()) !== null, true);
    await it.page(
      "void (document.querySelector('lazurio-screen').style.height = 'auto')",
    );
    await fit();
    expect(await fills(".notice")).toBe(true);
  },
  30_000,
);

test.skipIf(!runs)(
  "a late answer does not bring back the theme that another tab has just replaced",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    await it.page(`(() => {
      window.themes = [];
      document.addEventListener("lazurio-theme", ({ detail }) => themes.push(detail.id));
    })()`);
    const before = it.page(
      "document.documentElement.dataset.lazurioEnvironmentTheme",
    );
    expect(await before).not.toBe("ember");

    // The answer with the old theme is ready, and stays on its way.
    const ready = Promise.withResolvers<void>();
    const arrives = Promise.withResolvers<void>();
    it.state.late = async (path) => {
      if (path !== "/.lazurio/shell.json") return;
      it.state.late = async () => {};
      ready.resolve();
      await arrives.promise;
    };
    await it.page("document.dispatchEvent(new Event('visibilitychange'))");
    await ready.promise;
    // The person chooses Ember elsewhere, and this tab hears of it.
    await it.frame(`fetch("/api/theme")
      .then((answer) => answer.json())
      .then(({ revision }) => fetch("/api/theme/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: "ember", revision }),
      }))
      .then(({ status }) => status)`);
    await it.page(`fetch("/.lazurio/shell.json")
      .then((answer) => answer.json())
      .then(({ theme }) => void dispatchEvent(new StorageEvent("storage", {
        key: "lazurio.shell.theme",
        newValue: JSON.stringify(theme),
      })))`);
    await settles(() => it.page("themes"), ["ember"]);
    const asked = it.asked.length;
    arrives.resolve();
    // It is asked again, and says what is so.
    await settles(
      async () =>
        it.asked.slice(asked).includes(`t3code.${host}/.lazurio/shell.json`),
      true,
    );
    await Bun.sleep(500);
    expect(await it.page("themes")).toEqual(["ember"]);
  },
  30_000,
);

test.skipIf(!runs)(
  "a theme whose record another tab removed comes back with the page, though the document says the same",
  async () => {
    await it.open(`${chat}/files`);
    await settles(place, "Dokumenty");
    const theme = () =>
      it.page(
        "document.documentElement.dataset.lazurioEnvironmentTheme ?? null",
      );
    const named = await theme();
    expect(named).toBeString();
    await it.page(`(() => {
      localStorage.removeItem("lazurio.shell.theme");
      dispatchEvent(new StorageEvent("storage", { key: "lazurio.shell.theme", newValue: null }));
    })()`);
    expect(await theme()).toBeNull();
    // Coming back to the page asks again, at most once a second.
    await Bun.sleep(1_000);
    await it.page("document.dispatchEvent(new Event('visibilitychange'))");
    await settles(theme, named);
    expect(
      await it.page("localStorage.getItem('lazurio.shell.theme')"),
    ).toContain(String(named));
  },
  30_000,
);

test.skipIf(!runs)(
  "a page of another origin gets nothing of a screen",
  async () => {
    const before = it.asked.length;
    await it.open(elsewhere);
    await settles(
      async () =>
        it.asked.slice(before).includes(`launchpad.${host}/screen/files`),
      true,
    );
    await Bun.sleep(1_000);
    expect(
      it.asked.slice(before).filter((path) => path.includes("/api/")),
    ).toEqual([]);
    // The browser's own page says it was refused.
    expect(await it.frame("location.protocol")).toBe("chrome-error:");
    expect(
      await it.frame(`document.getElementById("${bootElementId}") === null`),
    ).toBe(true);
  },
  30_000,
);

test.skipIf(!runs)(
  "a lost session and an unknown screen are said beside a Chat that goes on, and coming back tries again",
  async () => {
    it.state.signedIn = false;
    try {
      await it.open(`${chat}/files`);
      const started = Date.now();
      await settles(async () => (await notice()) !== null, true);
      expect(Date.now() - started).toBeLessThan(8_000);
      await it.page("document.getElementById('draft').value = 'goes on'");
    } finally {
      it.state.signedIn = true;
    }
    await it.page(
      "document.querySelector('lazurio-screen').shadowRoot.querySelector('button').click()",
    );
    await settles(place, "Dokumenty");
    expect(await notice()).toBeNull();

    // The session ends while the screen is open.
    it.state.signedIn = false;
    try {
      await click(folder);
      await settles(async () => (await notice()) !== null, true);
    } finally {
      it.state.signedIn = true;
    }
    await it.page("document.dispatchEvent(new Event('visibilitychange'))");
    await settles(place, folder);

    await it.open(`${chat}/nothing-like-this`);
    await settles(notice, "Tuto část Lazurio v tomto Prostředí zatím nemá.");
  },
  60_000,
);

test.skipIf(!runs)(
  "a document opened before is not shown to who is no longer let in, and an opened one follows its file",
  async () => {
    const file = join(it.documents, folder, "poznámka.txt");
    await writeFile(file, "the first words");
    const words = () => it.frame("document.querySelector('pre')?.textContent");
    const returns = () =>
      it.frame(
        "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
    await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
    await click("poznámka.txt");
    await settles(words, "the first words");

    // An agent writes it anew; the person comes back to the window.
    await writeFile(file, "other words");
    await Bun.sleep(2_100);
    await returns();
    await settles(words, "other words");

    await it.page("history.back()");
    await settles(place, folder);
    it.state.signedIn = false;
    try {
      await click("poznámka.txt");
      await settles(async () => (await notice()) !== null, true);
      expect(await words()).toBeUndefined();
    } finally {
      it.state.signedIn = true;
      await rm(file);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "an empty document says so, and shows its words once somebody writes them",
  async () => {
    const file = join(it.documents, folder, "prázdný.txt");
    await writeFile(file, "");
    try {
      await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
      await click("prázdný.txt");
      await settles(
        () =>
          it.frame("document.body.innerText.includes('Soubor je prázdný.')"),
        true,
      );

      await writeFile(file, "the first words");
      await Bun.sleep(2_100);
      await it.frame(
        "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
      await settles(
        () => it.frame("document.querySelector('pre')?.textContent"),
        "the first words",
      );
    } finally {
      await rm(file);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "a list that cannot be read again stays with what was searched in it, says so, and is read by itself once the Launchpad answers",
  async () => {
    const said = "nemusí být aktuální";
    const words = () => it.frame("document.body.innerText");
    const says = async (text: string) => String(await words()).includes(text);
    const returns = () =>
      it.frame(
        "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
      );
    const late = join(it.documents, folder, "mezitím.txt");
    await it.open(`${chat}/files?${new URLSearchParams({ at: folder })}`);
    await settles(place, folder);
    await settles(() => it.frame(`${link(inner)} !== null`), true);
    await it.frame(`(() => {
      const field = document.querySelector('input[type=search]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, "e");
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.focus();
    })()`);
    const field = () =>
      it.frame(
        "document.activeElement.type === 'search' && document.activeElement.value",
      );
    it.state.down = true;
    try {
      await writeFile(late, "written meanwhile");
      await Bun.sleep(2_100);
      await returns();
      await settles(() => says(said), true);
      expect(await field()).toBe("e");
      expect(await says("mezitím.txt")).toBe(false);

      it.state.down = false;
      await settles(() => says("mezitím.txt"), true, 30_000);
      expect(await says(said)).toBe(false);
      expect(await field()).toBe("e");

      // A folder that is gone is no list to keep.
      await rm(late);
      await it.open(`${chat}/files`);
      await mkdir(join(it.documents, "krátce"));
      await writeFile(join(it.documents, "krátce", "tu.txt"), "here");
      await it.open(`${chat}/files?at=${encodeURIComponent("krátce")}`);
      await settles(() => says("tu.txt"), true);
      await rm(join(it.documents, "krátce"), { recursive: true });
      await Bun.sleep(2_100);
      await returns();
      await settles(() => says("Tato složka nebo soubor neexistuje."), true);
      expect(await says("tu.txt")).toBe(false);
    } finally {
      it.state.down = false;
      await rm(late, { force: true });
      await rm(join(it.documents, "krátce"), { recursive: true, force: true });
    }
  },
  90_000,
);

test.skipIf(!runs)(
  "a page that is slow to refuse and one whose file never comes are said within five seconds",
  async () => {
    const said = async (within: number) => {
      const started = Date.now();
      await settles(async () => (await notice()) !== null, true, within);
      return Date.now() - started;
    };
    it.state.signedIn = false;
    it.state.held = (path) => (path === "/screen/files" ? 2_500 : 0);
    try {
      await it.open(`${chat}/files`);
      expect(await said(8_000)).toBeLessThan(6_000);
    } finally {
      it.state.signedIn = true;
      it.state.held = () => 0;
    }

    // The screen's own code, which the page asks for once it runs.
    await it.caches(false);
    try {
      const before = it.asked.length;
      await it.open(`${chat}/files`);
      await settles(place, "Dokumenty");
      const last = it.asked
        .slice(before)
        .filter((path) => path.includes("/web/") && path.endsWith(".js"))
        .at(-1)
        ?.replace(/^[^/]+/, "");
      expect(last).toBeDefined();
      it.state.held = (path) => (path === last ? 7_000 : 0);
      await it.open(`${chat}/files`);
      expect(await said(8_000)).toBeLessThan(6_000);
      // Late is better than never.
      await settles(async () => (await notice()) === null, true);
      await settles(place, "Dokumenty");
    } finally {
      it.state.held = () => 0;
      await it.caches(true);
    }
  },
  60_000,
);
