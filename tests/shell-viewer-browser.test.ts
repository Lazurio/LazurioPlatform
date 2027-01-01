import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { launchpadBoot, withBoot } from "../src/launchpad/boot-document";
import { accountDocument } from "./fixtures/account-document";
import { chromeDevToolsSocket } from "./fixtures/chrome-devtools";
import { organizationWithEntry } from "./fixtures/machine-bindings";

// The coordinator's decision of 2026-11-25 08:31Z, in a real browser (review
// of #1255): a page that holds nothing of Lazurio's but the element a
// deliverer put there, `<lazurio-buddy version="staging">` or
// `"production"`, asks for the narrowed `viewer` and never for the whole
// account; a page whose element names no version asks for the whole
// document. The built shell is served by a local Bun server that answers
// the shell's document with 404, as an application host and a Module's
// origin without the Launchpad do, and records every path asked. Skipped
// where no Chrome is installed; `LAZURIO_TEST_CHROME` names one.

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

async function served(element: string) {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "src", "shell", "index.ts")],
    target: "browser",
    format: "esm",
  });
  if (!built.success) throw new Error("the shell did not build");
  const script = await built.outputs[0]?.text();
  const asked: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      asked.push(path);
      if (path === "/.lazurio/shell.js")
        return new Response(script, {
          headers: { "content-type": "text/javascript" },
        });
      if (path === "/")
        return new Response(
          `<!doctype html><title>app</title><body><main>App</main><script type="module" src="/.lazurio/shell.js"></script>${element}</body>`,
          {
            headers: {
              "content-type": "text/html",
              "content-security-policy":
                "img-src data: blob:; connect-src 'self'",
            },
          },
        );
      return new Response("not found", { status: 404 });
    },
  });
  return { server, asked };
}

async function headlessChrome(executable: string) {
  const profile = await realpath(
    await mkdtemp(join(tmpdir(), "viewer-chrome-")),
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
  return {
    async visit(url: string, expression: string) {
      await cdp.send("Page.enable", {}, sessionId);
      const loaded = Promise.withResolvers<void>();
      cdp.onEvent((event) => {
        if (
          event.sessionId === sessionId &&
          event.method === "Page.loadEventFired"
        )
          loaded.resolve();
      });
      await cdp.send("Page.navigate", { url }, sessionId);
      await loaded.promise;
      const { result, exceptionDetails } = await cdp.send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
      return (result as { value: unknown }).value;
    },
    navigate: (url: string) => cdp.send("Page.navigate", { url }, sessionId),
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      await rm(profile, { recursive: true, force: true });
    },
  };
}

// Chrome reports the window's own focus whenever the system delivers it, on a
// slow host only after the shell has loaded. To the shell that is a return to
// the page: one more read than the test's steps answer, and every later answer
// would settle the read before it. Only the returns a test sends pass; an
// element's focus is left alone. Runs before the page's deferred module.
const ownReturns = `
      const returns = new WeakSet();
      const comeBack = (name = "focus", target = window) => {
        const event = new Event(name);
        returns.add(event);
        target.dispatchEvent(event);
      };
      for (const name of ["focus", "visibilitychange", "online"])
        addEventListener(name, event => {
          if ((event.target === window || event.target === document) && !returns.has(event))
            event.stopImmediatePropagation();
        }, true);`;

const accountPaths = (asked: readonly string[]) =>
  asked.filter((path) => path.startsWith("/.lazurio/account/"));

async function askedFor(executable: string, element: string) {
  const { server, asked } = await served(element);
  const browser = await headlessChrome(executable);
  try {
    await browser.navigate(`http://127.0.0.1:${server.port}/`);
    const started = Date.now();
    while (accountPaths(asked).length === 0 && Date.now() - started < 15_000)
      await Bun.sleep(100);
    // A little longer, so a second read would show too.
    await Bun.sleep(500);
    return accountPaths(asked);
  } finally {
    await browser.close();
    server.stop(true);
  }
}

test.skipIf(chrome === null)(
  "a page with only the element a deliverer named STAGING or production asks for the narrowed viewer, never the whole account",
  async () => {
    for (const version of ["staging", "production"]) {
      const paths = await askedFor(
        chrome as string,
        `<lazurio-buddy version="${version}"></lazurio-buddy>`,
      );
      expect(paths.length).toBeGreaterThan(0);
      expect(new Set(paths)).toEqual(new Set(["/.lazurio/account/viewer"]));
    }
    // Without a deliverer's version: the whole document, as before.
    const plain = await askedFor(
      chrome as string,
      "<lazurio-buddy></lazurio-buddy>",
    );
    expect(plain.length).toBeGreaterThan(0);
    expect(new Set(plain)).toEqual(new Set(["/.lazurio/account/environments"]));
  },
  120_000,
);

const apps = (locale: "cs" | "en", host = "work.example.lazurio.io") => {
  const machine = organizationWithEntry(20000, host);
  return launchpadBoot({
    preset: "hosted-organization-personal",
    machine,
    locale,
    entry: machine.entry ?? null,
    catalog: { kind: "catalog", organizations: [] },
    tailnet: null,
  });
};

// A fork loads the script once and subscribes through the same module URL.
// The local document is the one Apps renders. The host keeps lang="en".
test.skipIf(chrome === null)(
  "a v1 consumer follows the Apps language across reads, loss and departure",
  async () => {
    const cs = apps("cs");
    const en = apps("en");
    const other = apps("en", "other.example.lazurio.io");
    expect(cs.shell?.current).not.toBe(other.shell?.current);
    for (const [boot, label] of [
      [cs, "Všechny moduly"],
      [en, "All modules"],
    ] as const) {
      const page = withBoot(
        new Response(
          '<html><body><span data-message="appsAll"></span></body></html>',
          {
            headers: { "content-type": "text/html" },
          },
        ),
        boot,
      );
      expect(await page.text()).toContain(`>${label}</span>`);
    }
    const { server, asked } = await served(`
      <lazurio-rail app="chat" lang="en"></lazurio-rail>
      <lazurio-column-head active="automate" lang="en"></lazurio-column-head>
      <script>
        document.documentElement.dataset.lazurioAccount = "host";
        const requests = [];
        let answer;
        window.fetch = path => {
          if (path.startsWith("https://avatars.githubusercontent.com/"))
            return Promise.resolve(new Response(null, {status:404}));
          requests.push(path);
          return new Promise(resolve => { answer = resolve; });
        };
        let clock = Date.now();
        Date.now = () => clock;
        const refresh = () => {
          clock += 1100;
          dispatchEvent(new Event("focus"));
        };
        const finish = async value => {
          if (!answer) throw new Error("Missing read " + (requests.length + 1));
          answer(value === null ? new Response(null, {status:404}) : {ok:true, json:async () => value});
          answer = null;
          await new Promise(resolve => setTimeout(resolve, 0));
        };
      </script>`);
    const browser = await headlessChrome(chrome as string);
    try {
      const result = await browser.visit(
        `http://127.0.0.1:${server.port}/`,
        `(async () => {
        const api = await import("/.lazurio/shell.js");
        const cs = ${JSON.stringify(cs.shell)}, en = ${JSON.stringify(en.shell)};
        const early = [], late = [];
        api.subscribeAppsLocale?.((...args) => early.push(args));
        await finish(cs);
        const stop = api.subscribeAppsLocale?.((...args) => late.push(args));
        refresh(); await finish(en);
        refresh(); await finish(null);
        refresh(); await finish(en);
        stop?.();
        refresh(); await finish({...cs, locale:"de"});
        refresh(); await finish(cs);
        refresh();
        api.provideShell(api.parseShell(${JSON.stringify(other.shell)}));
        await finish(cs);
        refresh();
        dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
        clock += 500;
        dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
        dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
        await finish(cs); // The old answer arrives after the return.
        const afterReturn = early.at(-1);
        await finish(en);
        clock += 400;
        dispatchEvent(new Event("focus"));
        const afterFocus = requests.length;
        refresh();
        dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
        await finish(cs);
        clock += 500;
        let hidden = true;
        Object.defineProperty(document, "hidden", {get: () => hidden});
        dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
        dispatchEvent(new Event("focus"));
        const whileHidden = requests.length;
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
        dispatchEvent(new Event("focus"));
        await finish(en);
        api.provideShell(api.parseShell({...en, current:null}));
        api.provideShell(api.parseShell(cs));
        api.provideShell(api.parseShellSignedOut({
          schema:"lazurio.shell-signed-out.v1", locale:"en", signIn:"/login"
        }));
        return {early, late, requests, afterReturn, afterFocus, whileHidden, rail:document.querySelector("lazurio-rail").lang};
      })()`,
      );
      expect(result).toEqual({
        early: [
          [null],
          ["cs"],
          ["en"],
          [null],
          ["en"],
          [null],
          ["cs"],
          ["en"],
          [null],
          ["en"],
          [null],
          ["en"],
          [null],
          ["cs"],
          [null],
        ],
        afterReturn: [null],
        afterFocus: 9,
        whileHidden: 10,
        late: [["cs"], ["en"], [null], ["en"]],
        requests: Array(11).fill("/.lazurio/shell.json"),
        rail: "en",
      });
      expect(
        asked.filter((path) => path === "/.lazurio/shell.js"),
      ).toHaveLength(1);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  120_000,
);

test.skipIf(chrome === null)(
  "a host restores its own Apps language after a fast return without fetching",
  async () => {
    const { shell } = apps("cs");
    const { server, asked } = await served(`<script>
      document.documentElement.dataset.lazurioShell = "host";
      document.documentElement.dataset.lazurioAccount = "host";
    </script>`);
    const browser = await headlessChrome(chrome as string);
    try {
      expect(
        await browser.visit(
          `http://127.0.0.1:${server.port}/`,
          `(async () => {
            const api = await import("/.lazurio/shell.js");
            const seen = [];
            api.provideShell(api.parseShell(${JSON.stringify(shell)}));
            api.subscribeAppsLocale(locale => seen.push(locale));
            let clock = Date.now();
            Date.now = () => clock;
            dispatchEvent(new Event("focus"));
            dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
            clock += 500;
            dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
            document.dispatchEvent(new Event("visibilitychange"));
            dispatchEvent(new Event("focus"));
            return seen;
          })()`,
        ),
      ).toEqual(["cs", null, "cs"]);
      expect(asked).not.toContain("/.lazurio/shell.json");
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  120_000,
);

test.skipIf(chrome === null)(
  "Bots hear of a new Chat and of none while the panel stays ready",
  async () => {
    const { shell } = apps("cs");
    const chat = "https://t3code.vm-03.example.lazurio.io/";
    const moved = "https://chat.vm-03.example.lazurio.io/";
    const { server } = await served(`<script>
      document.documentElement.dataset.lazurioShell = "host";
      document.documentElement.dataset.lazurioAccount = "host";
    </script>`);
    const browser = await headlessChrome(chrome as string);
    try {
      expect(
        await browser.visit(
          `http://127.0.0.1:${server.port}/`,
          `(async () => {
            const api = await import("/.lazurio/shell.js");
            const base = {...${JSON.stringify(shell)}, chatPanel: true};
            const give = (chat, panel = true) => {
              const environments = base.environments.map(each =>
                each.id === base.current ? {...each, apps: {...each.apps, chat}} : each);
              const {chatPanel, ...rest} = base;
              api.provideShell(api.parseShell(panel ? {...rest, environments, chatPanel} : {...rest, environments}));
            };
            const chats = [], panels = [];
            give(${JSON.stringify(chat)});
            const stop = api.subscribeBotsChat(origin => chats.push(origin));
            api.subscribePanel(ready => panels.push(ready));
            give(${JSON.stringify(chat)});
            give(${JSON.stringify(moved)});
            give(null);
            give(${JSON.stringify(chat)});
            const whileReady = [...panels];
            give(${JSON.stringify(chat)}, false);
            stop();
            give(${JSON.stringify(moved)});
            return {chats, whileReady};
          })()`,
        ),
      ).toEqual({
        chats: [chat, moved, null, chat, null].map(
          (address) => address?.replace(/\/$/, "") ?? null,
        ),
        whileReady: [true],
      });
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  120_000,
);

test.skipIf(chrome === null)(
  "returning to the same Environment refreshes the hidden launcher's frame in both directions",
  async () => {
    const owner = { subject: "https://auth.example/realms/example/1" };
    const account = accountDocument({ identity: owner });
    const work = account.environments[2];
    if (!work) throw new Error("Missing work fixture");
    const target = { ...work, ownerIdentity: owner };
    const shell = {
      schema: "lazurio.shell.v1",
      locale: "en",
      current: target.id,
      environments: [target],
      operator: account.operator,
      organizations: account.organizations,
      dashboard: "/",
      account: "/",
      addOrganization: null,
    };
    const { server } = await served(`
      <lazurio-buddy hidden></lazurio-buddy>
      <script>
        ${ownReturns}
        const local = ${JSON.stringify(shell)}, owner = ${JSON.stringify(account)};
        const guest = {...owner, identity:{subject:"https://auth.example/realms/example/2"}};
        let viewer = owner, targets = 0, accounts = 0;
        window.fetch = async path => {
          if (path === "/.lazurio/shell.json") {
            targets++;
            return {ok:true, json:async () => local};
          }
          if (path === "/.lazurio/account/environments") {
            accounts++;
            if (viewer === null) return new Response(null, {status:401});
            return {ok:true, json:async () => viewer};
          }
          return new Response(null, {status:404});
        };
      </script>`);
    const browser = await headlessChrome(chrome as string);
    try {
      const result = await browser.visit(
        `http://127.0.0.1:${server.port}/`,
        `(async () => {
          const snapshots = [];
          const capture = async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
            const frame = document.querySelector("[data-lazurio-page-frame]");
            snapshots.push([targets, accounts, frame?.shadowRoot.querySelector(".frame").dataset.tone ?? null, frame?.ariaLabel ?? null]);
          };
          let hidden = false;
          Object.defineProperty(document, "hidden", {get: () => hidden});
          // The browser's own focus, at the moment that used to break this test.
          dispatchEvent(new Event("focus"));
          await capture();
          for (const next of [guest, owner, guest, null, guest]) {
            hidden = true;
            comeBack("visibilitychange", document);
            viewer = next;
            hidden = false;
            comeBack("visibilitychange", document);
            comeBack();
            await capture();
          }
          return snapshots;
        })()`,
      );
      expect(result).toEqual([
        [1, 1, null, null],
        [2, 2, "red", "ada · Work Environment"],
        [3, 3, null, null],
        [4, 4, "red", "ada · Work Environment"],
        [5, 5, null, null],
        [6, 6, "red", "ada · Work Environment"],
      ]);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);

// F36's addendum of 2026-12-23: Chat's own panel, off until the document
// permits it, and never offering what the page has not just been told.
test.skipIf(chrome === null)(
  "Chat's panel draws only what this visit's document and account allow",
  async () => {
    const account = accountDocument();
    const own = account.environments[2];
    if (!own) throw new Error("Missing work fixture");
    const off = {
      schema: "lazurio.shell.v1",
      locale: "en",
      current: own.id,
      environments: [own],
      operator: account.operator,
      organizations: account.organizations,
      dashboard: "https://dashboard.lazurio.ai/",
      account: "https://dashboard.lazurio.ai/settings",
      addOrganization: null,
      signOut: "/gateway/sign-out",
    };
    const { server } = await served(`
      <button id="header">Environment</button>
      <lazurio-tools></lazurio-tools>
      <lazurio-profile></lazurio-profile>
      <div style="display:none"><lazurio-profile layout="icon"></lazurio-profile></div>
      <script>
        const off = ${JSON.stringify(off)}, account = ${JSON.stringify(account)};
        localStorage.setItem("lazurio.account.v1", JSON.stringify(account));
        let answers = {};
        const asked = [];
        window.fetch = path => {
          asked.push(path);
          if (!path.startsWith("/.lazurio/")) return Promise.resolve(new Response(null, {status:404}));
          return new Promise(resolve => { answers[path] = resolve; });
        };
        const answer = async (path, value) => {
          if (!answers[path]) throw new Error("Nothing asked for " + path);
          answers[path](typeof value === "number" ? new Response(null, {status:value}) : {ok:true, json:async () => value});
          delete answers[path];
          await new Promise(resolve => setTimeout(resolve, 0));
        };
        const shell = value => answer("/.lazurio/shell.json", value);
        const viewer = value => answer("/.lazurio/account/environments", value);
        let clock = Date.now();
        Date.now = () => clock;
        ${ownReturns}
        const refresh = () => { clock += 1100; comeBack(); };
        const heard = [];
        document.addEventListener("keydown", event => heard.push(event.key));
        const press = (key, target = document.body, init = {}) => {
          const event = new KeyboardEvent("keydown", {key, bubbles:true, composed:true, cancelable:true, ...init});
          target.dispatchEvent(event);
          return event.defaultPrevented;
        };
        const jump = () => press("E", document.body, {ctrlKey:true, shiftKey:true});
      </script>`);
    const browser = await headlessChrome(chrome as string);
    try {
      const result = (await browser.visit(
        `http://127.0.0.1:${server.port}/`,
        `(async () => {
          const api = await import("/.lazurio/shell.js");
          const on = {...off, chatPanel:true};
          const [profile, hidden] = document.querySelectorAll("lazurio-profile");
          const tools = document.querySelector("lazurio-tools");
          const drawn = () => [tools, profile, hidden].map(e => e.shadowRoot.childElementCount > 0);
          const open = () => [profile, hidden].flatMap(e => [...e.shadowRoot.querySelectorAll("dialog[open]")]);
          const offered = () => profile.shadowRoot.querySelectorAll(".switcher-row[href^='https://t3code.'], .switcher-dialog .switcher-row").length;
          const seen = [], out = {};
          const stop = api.subscribePanel(value => seen.push(value));
          // The browser's own focus, at the moment that used to break this test.
          dispatchEvent(new Event("focus"));
          await shell(off); await viewer(account);
          out.off = [drawn(), jump(), profile.showEnvironments(), profile.show(), open().length, [...seen]];

          refresh(); await shell(on);
          out.on = drawn();
          const extras = ["Usage", "Settings"].map(label => {
            const button = document.createElement("button");
            button.textContent = label;
            return button;
          });
          tools.append(...extras);
          const slot = () => tools.shadowRoot.querySelector("slot");
          out.tiles = [customElements.get("lazurio-tools").supportsTileSlot, slot()];
          tools.shadowRoot.querySelector("a").focus();
          tools.setAttribute("layout", "tiles");
          out.tiles.push(tools.shadowRoot.activeElement === tools.shadowRoot.querySelector("a"));
          out.tiles.push(slot().previousElementSibling === tools.shadowRoot.querySelector("a:last-of-type"),
            slot().assignedElements().map(e => e.textContent),
            extras.every(e => e.getBoundingClientRect().width > 0));
          tools.setAttribute("layout", "rows");
          out.tiles.push(slot(), extras[0].getClientRects().length);
          out.tools = [...tools.shadowRoot.querySelectorAll("a")].map(a => [a.textContent, a.href]);
          heard.length = 0;
          header.focus();
          out.jump = [jump(), open().length, heard.length, profile.shadowRoot.activeElement?.localName];
          const field = profile.shadowRoot.querySelector("input");
          press("a", field);
          out.leaked = heard.length;
          out.beforeAccount = offered();
          await viewer(account);
          out.withAccount = [offered(), open().length];
          out.again = [jump(), open().length];
          press("Escape", field);
          out.closed = [open().length, document.activeElement.id];

          out.header = [profile.showEnvironments(), open().length];
          refresh(); await viewer(401); await shell(on);
          out.accountLost = [offered(), open().length];
          refresh(); await shell(403);
          out.refused = [drawn(), open().length, jump()];
          refresh(); await shell(on); await viewer(account);
          out.proved = drawn();

          profile.showEnvironments();
          dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
          out.left = [seen.at(-1), drawn(), open().length];
          clock += 500;
          dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
          out.returned = [seen.at(-1), drawn(), jump()];
          await shell(on);
          const reopened = open().length, jumped = jump();
          out.unverified = [seen.at(-1), reopened, offered(), jumped, open().length];
          await viewer(account);
          out.verified = [offered(), open().length];
          open()[0].close();

          // Left with a read unanswered: its answer is not this visit's.
          refresh();
          dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
          clock += 500;
          dispatchEvent(new PageTransitionEvent("pageshow", {persisted:true}));
          await shell(on);
          out.stale = [seen.at(-1), drawn(), jump(), open().length];
          await shell(on);
          out.current = [seen.at(-1), drawn(), jump(), open().length];
          await viewer(account);
          open()[0].close();

          const announced = [];
          document.addEventListener("lazurio-navigate", event => announced.push(event.detail.href));
          document.addEventListener("click", event => event.preventDefault());
          const settings = () => profile.shadowRoot.querySelector(".profile-menu a.switcher-row");
          out.labels = [settings().textContent];
          out.settings = [settings().getAttribute("href")];
          profile.setAttribute("screens", '{"settings":"/settings/lazurio/environment"}');
          out.settings.push(settings().getAttribute("href"));
          out.labels.push(settings().textContent);
          profile.show();
          settings().addEventListener("click", event => event.preventDefault());
          settings().click();
          out.settings.push(announced.splice(0), open().length);
          profile.setAttribute("screens", '{"settings":"https://elsewhere.example/"}');
          out.settings.push(settings().getAttribute("href"));
          profile.shadowRoot.querySelector("button.profile").click();
          const leave = profile.shadowRoot.querySelector("[data-entry=sign-out]");
          leave.addEventListener("click", event => event.preventDefault());
          out.signOut = [open().length, leave.getAttribute("href")];
          leave.click();
          out.afterSignOut = [open().length, announced];
          stop();
          const {signOut, ...without} = on;
          refresh(); await shell({...without, locale:"cs", audience:"public"}); await viewer(account);
          out.noSignOut = profile.shadowRoot.querySelector("[data-entry=sign-out]");
          out.labels.push(settings().textContent);
          profile.setAttribute("screens", '{"settings":"/settings"}');
          out.labels.push(settings().textContent);
          out.czech = [...tools.shadowRoot.querySelectorAll("a")].map(a => a.textContent);
          refresh(); await shell(off);
          out.turnedOff = drawn();
          out.seen = seen;
          return out;
        })()`,
      )) as Record<string, unknown>;
      const none = [false, false, false];
      const all = [true, true, true];
      const apps = own.apps.apps;
      const offered = result.withAccount as number[];
      expect(offered[0]).toBeGreaterThan(1);
      expect(result).toEqual({
        off: [none, false, false, null, 0, [false]],
        on: all,
        tiles: [true, null, true, true, ["Usage", "Settings"], true, null, 0],
        tools: [
          ["Apps", apps],
          ["Files", `${apps}files`],
          ["Integrations", `${apps}integrations`],
          ...(own.apps.automate === null
            ? []
            : [["Automate", own.apps.automate]]),
        ],
        jump: [true, 1, 0, "input"],
        leaked: 0,
        beforeAccount: 1,
        withAccount: [offered[0], 1],
        again: [true, 1],
        closed: [0, "header"],
        header: [true, 1],
        accountLost: [1, 1],
        refused: [none, 0, false],
        proved: all,
        left: [false, none, 0],
        returned: [false, none, false],
        unverified: [true, 0, 1, true, 1],
        verified: [offered[0], 1],
        stale: [false, none, false, 0],
        current: [true, all, true, 1],
        labels: [
          "Work Environment Settings",
          "Settings",
          "Nastavení Pracovního Prostředí",
          "Nastavení",
        ],
        settings: [
          `${apps}settings`,
          "/settings/lazurio/environment",
          ["/settings/lazurio/environment"],
          0,
          `${apps}settings`,
        ],
        signOut: [1, "/gateway/sign-out"],
        afterSignOut: [0, []],
        noSignOut: null,
        czech: [
          "Aplikace",
          "Soubory",
          ...(own.apps.automate === null ? [] : ["Automatizace"]),
        ],
        turnedOff: none,
        seen: [false, true, false, true, false, true, false, true],
      });
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);

// Root decision 0185 S8 in Chat's panel, which stands where the rail and the
// column head would report: the last Environment, once per full page load.
test.skipIf(chrome === null)(
  "Chat's panel reports the last Environment once, and only while it is on and the account just answered",
  async () => {
    const account = accountDocument();
    const own = account.environments[2];
    const slug = own?.organizations[0];
    if (!own || slug === undefined) throw new Error("Missing work fixture");
    const local = {
      schema: "lazurio.shell.v1",
      locale: "en",
      current: own.id,
      environments: [own],
      operator: account.operator,
      organizations: account.organizations,
      dashboard: "https://dashboard.lazurio.ai/",
      account: "https://dashboard.lazurio.ai/settings",
      addOrganization: null,
    };
    const { server } = await served(`<script>
      const account = ${JSON.stringify(account)}, off = ${JSON.stringify(local)};
      const on = {...off, chatPanel:true};
      // A refused session would load the page again; this one already did.
      sessionStorage.setItem("lazurio.account.reentry", String(Date.now()));
      localStorage.setItem("lazurio.account.v1", JSON.stringify(account));
      const answers = {}, writes = [];
      window.fetch = (path, init) => {
        if (init?.method === "PUT") {
          writes.push([path, JSON.parse(init.body)]);
          return Promise.resolve(new Response(null, {status:204}));
        }
        if (!path.startsWith("/.lazurio/")) return Promise.resolve(new Response(null, {status:404}));
        return new Promise(resolve => { answers[path] = resolve; });
      };
      const answer = async (path, value) => {
        if (!answers[path]) throw new Error("Nothing asked for " + path);
        answers[path](typeof value === "number" ? new Response(null, {status:value}) : {ok:true, json:async () => value});
        delete answers[path];
        await new Promise(resolve => setTimeout(resolve, 0));
      };
      const shell = value => answer("/.lazurio/shell.json", value);
      const viewer = value => answer("/.lazurio/account/environments", value);
      let clock = Date.now();
      Date.now = () => clock;
      ${ownReturns}
      const refresh = () => { clock += 1100; comeBack(); };
      const place = html => document.body.insertAdjacentHTML("beforeend", html);
      const panel = "<lazurio-tools></lazurio-tools><lazurio-profile></lazurio-profile><lazurio-profile layout=icon></lazurio-profile><lazurio-profile layout=none></lazurio-profile>";
    </script>`);
    const browser = await headlessChrome(chrome as string);
    // Each on a full page load of its own.
    const load = (steps: string) =>
      browser.visit(
        `http://127.0.0.1:${server.port}/`,
        // With the browser's own focus before the first answer.
        `(async () => { await import("/.lazurio/shell.js"); dispatchEvent(new Event("focus")); ${steps} })()`,
      );
    const visit = (app: string) => [
      "/.lazurio/account/last",
      { environment: own.id, app, organization: slug },
    ];
    try {
      const on = await load(`
        place(panel);
        await shell(on);
        const before = writes.length;
        await viewer(account);
        const after = [...writes];
        place(panel);
        refresh(); await shell(on); await viewer(account);
        return {before, after, later: writes.length};`);
      expect(on).toEqual({ before: 0, after: [visit("chat")], later: 1 });
      // A refusal or no relay, whatever this origin remembers.
      for (const status of [401, 403, 404])
        expect([
          status,
          await load(
            `place(panel); await shell(on); await viewer(${status}); place(panel); return writes;`,
          ),
        ]).toEqual([status, []]);
      expect(
        await load(
          "place(panel); await shell(off); await viewer(account); return writes;",
        ),
      ).toEqual([]);
      // Turned off or left while the account was still being asked.
      expect(
        await load(`
          place(panel); await shell(on);
          refresh(); await shell(off);
          await viewer(account);
          return writes;`),
      ).toEqual([]);
      expect(
        await load(`
          place(panel); await shell(on);
          dispatchEvent(new PageTransitionEvent("pagehide", {persisted:true}));
          await viewer(account);
          return writes;`),
      ).toEqual([]);
      // The rail and the column head report as before, with the panel off
      // or on.
      for (const document of ["off", "on"])
        expect(
          await load(`
            place('<lazurio-rail app="chat"></lazurio-rail><lazurio-column-head active="chat"></lazurio-column-head>');
            await shell(${document}); await viewer(account); return writes;`),
        ).toEqual([visit("chat")]);
    } finally {
      await browser.close();
      server.stop(true);
    }
  },
  60_000,
);
