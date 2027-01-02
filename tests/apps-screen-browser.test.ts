import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCdp } from "../src/browser/people/cdp";
import { skillBytesMax } from "../src/folder/read-skills";
import { withBoot } from "../src/launchpad/boot-document";
import {
  builtInMarketplace,
  screenshotsFor,
  screenshotUrl,
} from "../src/launchpad/marketplace";
import { skillText } from "../src/launchpad/skill-text";
import type { SkillAnswer, SkillGroup } from "../src/launchpad/skills-view";
import { screenPageHeaders } from "../src/launchpad/web";
import { builtWeb, webFilesPath } from "../src/launchpad/web-build";
import type { CatalogOrganization } from "../src/organizations/catalog";
import { parseShell } from "../src/shell/contract";
import { screenPagePaths } from "../src/shell/screen-protocol";
import { accountDocument } from "./fixtures/account-document";
import { chromeDevToolsSocket, testChrome } from "./fixtures/chrome-devtools";

// The Apps screen, and the skills of Settings, in a real browser: what its pure rules
// (apps/web/src/screens/apps/appsView.test.ts) cannot see, which is where the
// keyboard stands after a card moved, what another tab stored, and what is
// still written once somebody else signed in. The built screen is framed by
// a page that says no more than Chat's element does, and every answer of the
// Launchpad and of the account is this test's own. Skipped where no Chrome or
// no `openssl` is installed; `LAZURIO_TEST_CHROME` names a Chrome.

const chrome = testChrome();
const runs = chrome !== null && Bun.which("openssl") !== null;

const base = "vm-03.example.lazurio.io";
const origin = `https://launchpad.${base}`;
const host = `<!doctype html><title>Chat</title>
<iframe src="/screen/apps" style="width: 1000px; height: 700px"></iframe>
<script>
  addEventListener("message", ({ data, source }) => {
    if (data.type === "lazurio-screen:ready")
      source.postMessage({ type: "lazurio-screen:host", at: new URLSearchParams(location.search).get("at") ?? "", lang: "en", dark: false, theme: {} }, origin);
  });
</script>`;

/** A Chat that keeps the place and takes a message a screen prepares. */
const composingHost = (
  screen: "apps" | "settings",
) => `<!doctype html><title>Chat</title>
<style>body { margin: 0; } iframe { width: 100%; height: 700px; border: 0; }</style>
<iframe src="/screen/${screen}"></iframe>
<script>
  window.messages = [];
  window.closes = 0;
  const screen = document.querySelector("iframe");
  const say = () => screen.contentWindow.postMessage({ type: "lazurio-screen:host", at: new URLSearchParams(location.search).get("at") ?? "", lang: "en", dark: false, theme: {}, compose: true }, origin);
  addEventListener("popstate", say);
  addEventListener("message", ({ data }) => {
    if (data.type === "lazurio-screen:compose") messages.push(data);
    if (data.type === "lazurio-screen:close") window.closes += 1;
    if (data.type === "lazurio-screen:navigate")
      history.pushState(null, "", "?" + new URLSearchParams({ at: data.at }));
    if (data.type === "lazurio-screen:ready" || data.type === "lazurio-screen:navigate") say();
  });
</script>`;

const module = (id: string) => ({
  organization: "example",
  module: id,
  path: `workspace/${id}`,
  teams: ["workspace"],
  teamsSource: "default" as const,
  apps: [{ package: "app/package.json", kind: "runtime-declared" as const }],
  defaultApp: "app/package.json",
  state: "current" as const,
  executable: true,
});
const example: CatalogOrganization = {
  directory: "example_GEN3",
  organization: "example",
  displayName: "Example Works",
  forgeLogin: "example",
  state: "current",
  issues: [],
  executable: true,
  teams: [],
  modules: [module("deals"), module("stock")],
  repositories: [],
};

/** What the Launchpad and the account answer; each test sets its own. */
type Answers = {
  /** Who is signed in; null where there is no account. */
  login: string | null;
  /** Each person's starred modules, as the account holds them. */
  stars: Record<string, string[]>;
  /** Every write as it arrived: who was signed in, and what was asked. */
  writes: string[];
  /** What the first write waits for. */
  held: Promise<void> | null;
  /** What reading the account waits for. */
  reading: Promise<void> | null;
  /** What the Folder has. */
  organization: CatalogOrganization;
  /** The other Organizations in the same Folder. */
  others: CatalogOrganization[];
  /** Whether apps have an address of their own here. */
  hosted: boolean;
  /** How the app of a module is, and what it answers a start. */
  app: Record<string, unknown>;
  start: Record<string, unknown>;
  /** What was asked of it: the last part of the address and the body. */
  acts: string[];
  /** GitHub's answers; null where it does not answer. */
  roles: { owner: boolean; member: boolean; founds?: boolean } | null;
  maintain: boolean | null;
  picture: string | null;
  /** The skills' groups; null where they cannot be read. */
  skills: readonly SkillGroup[] | null;
  /** Whether the person may change them; null where nobody knows. */
  mayWrite: boolean | null;
  /** What every skill says, in Markdown. */
  skillText: string;
};
/** What the Launchpad says of an app (src/modules/module-operations.ts). */
const appAnswer = (state: string, extra: Record<string, unknown> = {}) => ({
  kind: "module",
  operation: "status",
  organization: "example",
  module: "stock",
  app: "app/package.json",
  runner: "session",
  survivesLaunchpadRestart: false,
  outcome: "status",
  state,
  healthy: false,
  service: null,
  runtime: null,
  ...extra,
});
let skillReads = 0;
let answers: Answers;
let person: Person;
beforeEach(async () => {
  answers = {
    login: null,
    stars: {},
    writes: [],
    held: null,
    reading: null,
    organization: example,
    others: [],
    hosted: true,
    app: appAnswer("stopped"),
    start: appAnswer("starting", { outcome: "started" }),
    acts: [],
    roles: { owner: false, member: false },
    maintain: false,
    picture: null,
    skills: [],
    mayWrite: false,
    skillText: "## Steps\n\n1. Read <b>it</b>.",
  };
  if (runs) person = await it.person();
});
afterEach(async () => {
  if (runs) await person.leave();
});

const shellDocument = () => {
  const { operator, environments, organizations } = accountDocument();
  return {
    schema: "lazurio.shell.v1",
    locale: "en",
    operator,
    dashboard: "https://dashboard.lazurio.ai/",
    account: "https://dashboard.lazurio.ai/account",
    addOrganization: null,
    current: "vm-03.example",
    organizations,
    environments: environments
      .filter((each) => each.id === "vm-03.example")
      .map((each) => ({
        ...each,
        apps: { ...each.apps, chat: `${origin}/` },
      })),
  };
};

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const favourite = /^\/\.lazurio\/account\/favourites\/example\/module\/(.+)$/;
  const starred = favourite.exec(pathname)?.[1];
  if (starred !== undefined) {
    // The gateway adds whoever is signed in as the request comes.
    const { login } = answers;
    if (login === null) return new Response(null, { status: 404 });
    answers.writes.push(`${login} ${request.method} ${starred}`);
    const wait = answers.held;
    answers.held = null;
    await wait;
    const others = (answers.stars[login] ?? []).filter((id) => id !== starred);
    answers.stars[login] =
      request.method === "PUT" ? [...others, starred] : others;
    return Response.json({});
  }
  const operation = /^\/api\/modules\/example\/stock\/(\w+)$/.exec(
    pathname,
  )?.[1];
  if (operation === "status") return Response.json(answers.app);
  if (operation !== undefined) {
    answers.acts.push(`${operation} ${await request.text()}`);
    if (operation === "stop") {
      answers.app = appAnswer("stopped");
      return Response.json(appAnswer("stopped", { outcome: "group-stopped" }));
    }
    if (answers.start.kind === "module") answers.app = answers.start;
    return Response.json(answers.start, {
      status: answers.start.kind === "module" ? 200 : 409,
    });
  }
  switch (pathname) {
    case "/api/catalog":
      return Response.json({
        kind: "catalog",
        organizations: [answers.organization, ...answers.others],
      });
    case "/api/entry":
      return Response.json({
        kind: "entry",
        entry: answers.hosted
          ? {
              launchpadOrigin: origin,
              t3codeOrigin: origin,
              moduleOriginTemplate: `https://{module}.${base}`,
            }
          : null,
      });
    case "/.lazurio/shell.json":
      return Response.json(shellDocument());
    case "/.lazurio/account/environments": {
      await answers.reading;
      const { login } = answers;
      if (login === null) return new Response(null, { status: 404 });
      return Response.json(
        accountDocument({
          operator: { initials: null, login, avatar: null },
          favourites: {
            example: (answers.stars[login] ?? []).map((id) => ({
              kind: "module",
              id,
            })),
          },
        }),
      );
    }
    case "/api/marketplace":
      return Response.json(builtInMarketplace);
    case "/api/skills":
      skillReads += 1;
      return answers.skills === null
        ? new Response(null, { status: 503 })
        : Response.json({ kind: "skills", groups: answers.skills });
    case "/api/skills/document": {
      const path = new URL(request.url).searchParams.get("path");
      for (const { skills, unread: _, ...home } of answers.skills ?? []) {
        const skill = skills.find(
          (each) => each.path === path && each.name !== "gone",
        );
        if (skill !== undefined)
          return Response.json({
            kind: "skill",
            home,
            skill,
            text: skillText(answers.skillText, skill.name),
          } satisfies SkillAnswer);
      }
      return new Response(null, { status: 404 });
    }
    case "/api/skills/write":
      return answers.mayWrite === null
        ? new Response(null, { status: 503 })
        : Response.json({ kind: "skills-write", write: answers.mayWrite });
    case "/api/organizations/example/owner":
      return answers.roles === null
        ? new Response(null, { status: 503 })
        : Response.json(answers.roles);
  }
  if (pathname.endsWith("/maintain"))
    return answers.maintain === null
      ? new Response(null, { status: 503 })
      : Response.json({ maintain: answers.maintain });
  return new Response(null, { status: 404 });
}

async function world() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "apps-screen-")));
  const key = join(parent, "key.pem");
  const cert = join(parent, "cert.pem");
  const made = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=example -keyout ${key} -out ${cert}`.split(
      " ",
    ),
    { stdout: "ignore", stderr: "pipe" },
  );
  if (!made.success) throw new Error(made.stderr.toString());
  const web = builtWeb();
  const html = (page: string) =>
    new Response(page, { headers: { "content-type": "text/html" } });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") return html(host);
      // Chat's own address of the screen: without a page there Chrome shows
      // an error on an address of its own.
      if (pathname === "/lazurio/apps") return html("<title>Chat</title>");
      if (pathname === "/composing") return html(composingHost("apps"));
      if (pathname === "/settings") return html(composingHost("settings"));
      if (screenPagePaths.includes(pathname))
        // As a hosted Launchpad serves it: with what the page asks first.
        return withBoot(
          new Response(web.page, {
            headers: {
              "content-type": "text/html",
              ...screenPageHeaders({ t3codeOrigin: origin }, pathname),
            },
          }),
          {
            locale: "en",
            shell: parseShell(shellDocument()),
            catalog: null,
            entry: null,
            vaultInApps: null,
          },
        );
      if (
        pathname.startsWith("/.lazurio/stones/") ||
        (request.url === answers.picture && !request.headers.has("referer"))
      )
        return new Response(
          '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"/>',
          {
            headers: { "content-type": "image/svg+xml" },
          },
        );
      const file = pathname.startsWith(webFilesPath)
        ? web.files[pathname.slice(webFilesPath.length)]
        : undefined;
      if (file === undefined) return answer(request);
      return new Response(file, {
        headers: {
          "content-type": pathname.endsWith(".css")
            ? "text/css"
            : "text/javascript",
        },
      });
    },
  });
  const profile = join(parent, "chrome");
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
      `--host-resolver-rules=MAP * 127.0.0.1:${server.port}`,
      "--ignore-certificate-errors",
      "--no-sandbox",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const cdp = await connectCdp(await chromeDevToolsSocket(profile));

  /** Tabs that share what they store, with nobody else's. */
  async function person() {
    const { browserContextId } = (await cdp.send(
      "Target.createBrowserContext",
    )) as { browserContextId: string };
    return {
      tab: (path = "/") => tab(browserContextId, path),
      leave: () =>
        cdp.send("Target.disposeBrowserContext", { browserContextId }),
    };
  }
  /** A tab with the screen in its frame. */
  async function tab(browserContextId: string, path: string) {
    const { targetId } = (await cdp.send("Target.createTarget", {
      url: `${origin}${path}`,
      browserContextId,
    })) as { targetId: string };
    const { sessionId } = (await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as { sessionId: string };
    const send = (method: string, params: Record<string, unknown> = {}) =>
      cdp.send(method, params, sessionId);
    // Every tab takes the keys as if it were the one in front.
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    /** In the frame, which is on this page's own origin. */
    const frame = (expression: string) =>
      page(`(({ document, window }) => (${expression}))(frames[0])`);
    async function page(expression: string) {
      const { result, exceptionDetails } = (await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      })) as { result: { value: unknown }; exceptionDetails?: unknown };
      if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
      return result.value;
    }
    return {
      frame,
      page,
      /** Whether the main pointer is a finger. */
      touch: (enabled: boolean) =>
        send("Emulation.setTouchEmulationEnabled", { enabled }),
      /** Types into what has the focus. */
      type: (text: string) => send("Input.insertText", { text }),
      async key(key: string, code: number, text?: string) {
        for (const type of ["keyDown", "keyUp"])
          await send("Input.dispatchKeyEvent", {
            type,
            key,
            windowsVirtualKeyCode: code,
            ...(type === "keyDown" && text !== undefined ? { text } : {}),
          });
      },
    };
  }
  return {
    person,
    async close() {
      cdp.close();
      child.kill();
      await child.exited;
      server.stop(true);
      await rm(parent, { recursive: true, force: true });
    },
  };
}
type Person = Awaited<ReturnType<Awaited<ReturnType<typeof world>>["person"]>>;
type Tab = Awaited<ReturnType<Person["tab"]>>;

let it: Awaited<ReturnType<typeof world>>;
beforeAll(async () => {
  if (runs) it = await world();
}, 120_000);
afterAll(async () => {
  await it?.close();
});

/** Asks until the answer is the expected one; the last answer otherwise. */
async function settles(ask: () => unknown, expected: unknown) {
  const deadline = Date.now() + 10_000;
  let last: unknown;
  do {
    last = await Promise.resolve()
      .then(ask)
      .catch((error) => String(error));
    if (Bun.deepEquals(last, expected)) break;
    await Bun.sleep(50);
  } while (Date.now() < deadline);
  expect(last).toEqual(expected);
}

/** Loads the page again. The old one answers until the new one is there. */
async function reload(tab: Tab) {
  await tab.page("window.reloading = true; location.reload()");
  await settles(() => tab.page("typeof window.reloading"), "undefined");
}

const star = (name: string) =>
  `document.querySelector('button[aria-label="Favourite: ${name}"]')`;
const starredIn = (tab: Tab) => () =>
  tab.frame(
    "[...document.querySelectorAll('button[aria-label^=\"Favourite: \"][aria-pressed=true]')].map((each) => each.ariaLabel.slice(11)).sort()",
  );
const drawn = (tab: Tab) =>
  settles(() => tab.frame(`${star("deals")}?.disabled`), false);
const click = (tab: Tab, name: string) =>
  tab.frame(`void ${star(name)}.click()`);
/** Whether a star's last click is still being saved. */
const saving = (tab: Tab, name: string) => () =>
  tab.frame(`${star(name)}.ariaDisabled`);
/** Coming back to the window, once what was read is no longer fresh. */
async function comeBack(tab: Tab) {
  await Bun.sleep(2_100);
  await tab.frame("void window.dispatchEvent(new Event('visibilitychange'))");
}

test.skipIf(!runs)(
  "Apps are rows in a narrow panel and stay cards on a phone, with the focus kept",
  async () => {
    const tab = await person.tab();
    await drawn(tab);
    // An Organization's part is named by its name alone.
    expect(
      await tab.frame(`[...document.querySelectorAll("section[aria-labelledby]")]
        .map((each) => document.getElementById(each.getAttribute("aria-labelledby"))?.textContent)
        .some((name) => !name || name.includes("new tab"))`),
    ).toBe(false);
    await tab.frame(`void ${star("stock")}.focus()`);
    const measure = async (width: number) => {
      await tab.page(
        `void (document.querySelector("iframe").style.width = "${width}px")`,
      );
      return tab.frame(`(() => {
      const button = ${star("stock")};
      const card = button.closest("li");
      const style = (of) => window.getComputedStyle(of);
      return [
        style(card.closest("ul")).gridTemplateColumns.split(" ").length,
        card.offsetHeight,
        card.firstElementChild.offsetWidth,
        style(document.querySelector("h1")).fontSize,
        button === document.activeElement,
      ];
    })()`);
    };
    const row = [1, 60, 34, "18px", true];
    const card = [2, expect.any(Number), 44, "26px", true];
    expect(await measure(512)).toEqual(row);
    expect(await measure(513)).toEqual(card);
    expect(await measure(390)).toEqual(row);
    await tab.touch(true);
    expect(await measure(390)).toEqual(card);
    await tab.touch(false);
    expect(await measure(390)).toEqual(row);
  },
);

test.skipIf(!runs)(
  "the page shows the names of Organizations only where there are more, and none of them leads away",
  async () => {
    const names = (tab: Tab) =>
      tab.frame(`[...document.querySelectorAll("section[aria-labelledby] h2")]
        .map((each) => [each.textContent, each.offsetWidth > 1, each.closest("a") ?? each.querySelector("a")])`);
    const alone = await person.tab();
    await drawn(alone);
    expect(await names(alone)).toEqual([["Example Works", false, null]]);

    answers.others = [
      {
        ...example,
        directory: "other_GEN3",
        organization: "other",
        displayName: "Other Works",
        forgeLogin: "other",
        modules: [{ ...module("orders"), organization: "other" }],
      },
    ];
    const both = await person.tab();
    await drawn(both);
    expect(await names(both)).toEqual([
      ["Example Works", true, null],
      ["Other Works", true, null],
    ]);
    // Whose app it is stays readable when the search leaves one of them.
    await both.frame(`void document.querySelector("input").focus()`);
    await both.type("orders");
    await settles(() => names(both), [["Other Works", true, null]]);
  },
);

test.skipIf(!runs)(
  "a star set with the keyboard keeps the focus, though its card moves",
  async () => {
    const tab = await person.tab();
    await drawn(tab);
    const focused = () =>
      tab.frame(
        "document.activeElement.ariaLabel ?? document.activeElement.tagName",
      );
    await tab.frame(`void ${star("stock")}.focus()`);
    for (const starred of [["stock"], []]) {
      await tab.key("Enter", 13, "\r");
      await settles(starredIn(tab), starred);
      expect(await focused()).toBe("Favourite: stock");
    }
    // The same from the card's menu, whose first item is the star.
    await tab.key("Tab", 9);
    await tab.key("Enter", 13, "\r");
    await settles(() => tab.frame("document.activeElement.role"), "menuitem");
    await tab.key("Enter", 13, "\r");
    await settles(starredIn(tab), ["stock"]);
    await settles(focused, "Favourite: stock");
    await Bun.sleep(300);
    expect(await focused()).toBe("Favourite: stock");
  },
  30_000,
);

test.skipIf(!runs)(
  "without an account two tabs agree on the favourites, and a click does what its star said",
  async () => {
    const [first, second] = [await person.tab(), await person.tab()];
    await drawn(first);
    await drawn(second);
    await click(first, "deals");
    await settles(starredIn(first), ["deals"]);
    await settles(starredIn(second), ["deals"]);
    await click(second, "stock");
    await settles(starredIn(second), ["deals", "stock"]);
    await settles(starredIn(first), ["deals", "stock"]);
  },
  30_000,
);

test.skipIf(!runs)(
  "a star being saved takes no other click, so none is written for whoever signed in meanwhile",
  async () => {
    const release = Promise.withResolvers<void>();
    answers.login = "ada";
    answers.stars = { ada: [], bob: ["stock"] };
    answers.held = release.promise;
    const tab = await person.tab();
    await drawn(tab);
    await click(tab, "deals");
    await settles(() => answers.writes, ["ada PUT deals"]);
    await settles(saving(tab, "deals"), "true");
    await click(tab, "deals");
    // Another star is not held back.
    await click(tab, "stock");
    await settles(() => answers.writes, ["ada PUT deals", "ada PUT stock"]);
    await settles(starredIn(tab), ["deals", "stock"]);
    answers.login = "bob";
    release.resolve();
    // The screen is bob's now, with the star bob has.
    await settles(starredIn(tab), ["stock"]);
    await Bun.sleep(300);
    expect(answers.writes).toEqual(["ada PUT deals", "ada PUT stock"]);
    expect(answers.stars).toEqual({ ada: ["stock", "deals"], bob: ["stock"] });
    expect(
      await tab.frame("document.querySelector('[role=alert]')"),
    ).toBeNull();
  },
  30_000,
);

test.skipIf(!runs)(
  "a saved star stands while the account is read again",
  async () => {
    answers.login = "ada";
    const tab = await person.tab();
    await drawn(tab);
    const release = Promise.withResolvers<void>();
    answers.reading = release.promise;
    await click(tab, "deals");
    await settles(() => answers.stars.ada, ["deals"]);
    await settles(saving(tab, "deals"), "false");
    await Bun.sleep(300);
    expect(await starredIn(tab)()).toEqual(["deals"]);
    release.resolve();
    await Bun.sleep(300);
    expect(await starredIn(tab)()).toEqual(["deals"]);
  },
  30_000,
);

test.skipIf(!runs)(
  "what only a role allows leaves the menu once the role cannot be verified",
  async () => {
    const tab = await person.tab();
    const access = async () => {
      await tab.frame(
        "void document.querySelector('button[aria-label*=deals][aria-haspopup=menu]').click()",
      );
      await settles(
        () => tab.frame("document.querySelectorAll('[role=menu]').length"),
        1,
      );
      // The maintainer's answer joins the open menu.
      await Bun.sleep(400);
      const listed = await tab.frame(
        "[...document.querySelectorAll('[role=menuitem]')].map((each) => each.textContent.replace('(opens in a new tab)', '')).filter((text) => ['Access to the app\\'s repository', 'Move to a tab'].includes(text))",
      );
      await tab.key("Escape", 27);
      await settles(
        () => tab.frame("document.querySelectorAll('[role=menu]').length"),
        0,
      );
      return listed;
    };
    answers.roles = { owner: true, member: true };
    await drawn(tab);
    await settles(access, ["Access to the app's repository", "Move to a tab"]);
    answers.roles = null;
    await comeBack(tab);
    await settles(access, []);
    answers.roles = { owner: false, member: true };
    answers.maintain = true;
    await comeBack(tab);
    await settles(access, ["Access to the app's repository"]);
    answers.maintain = null;
    await comeBack(tab);
    await settles(access, []);
  },
  60_000,
);

/** Clicks the link or the button of this name, once it is there. */
const press = (tab: Tab, name: string) =>
  settles(
    () =>
      tab.frame(
        `(() => { const found = [...document.querySelectorAll("a, button")].find((each) => each.textContent.includes(${JSON.stringify(name)}) && !each.disabled); found?.click(); return found !== undefined; })()`,
      ),
    true,
  );
const title = (tab: Tab) => () =>
  tab.frame("document.querySelector('h1')?.textContent");
const field = "document.querySelector('textarea')";
const prepared = (tab: Tab) => tab.page("messages") as Promise<unknown[]>;

test.skipIf(!runs)(
  "a new app from scratch: the person's words survive leaving and a reload and go to Chat as one unsent message",
  async () => {
    answers.roles = { owner: true, member: true };
    const tab = await person.tab("/composing");
    await press(tab, "New app");
    await settles(title(tab), "New app");
    await press(tab, "Build from scratch");
    await settles(title(tab), "What should the new app do?");
    const submit = "document.querySelector('button[type=submit]')";
    expect(await tab.frame(`${submit}.disabled`)).toBe(true);
    // Nothing to hand over: not even by a form sent past the button.
    await tab.frame("document.querySelector('form').requestSubmit()");
    await tab.frame(`${field}.focus()`);
    await tab.type("Trips of our team\nwith dates & places");
    await settles(() => tab.frame(`${submit}.disabled`), false);

    await tab.page("history.back()");
    await settles(title(tab), "New app");
    await tab.page("history.forward()");
    await settles(
      () => tab.frame(`${field}.value`),
      "Trips of our team\nwith dates & places",
    );
    await reload(tab);
    await settles(
      () => tab.frame(`${field}.value`),
      "Trips of our team\nwith dates & places",
    );
    await settles(() => prepared(tab), []);
    await press(tab, "Continue in Chat");
    await settles(async () => (await prepared(tab)).length, 1);
    const [message] = (await prepared(tab)) as { type: string; text: string }[];
    expect(Object.keys(message ?? {}).sort()).toEqual(["text", "type"]);
    expect(message?.text).toContain("Example Works");
    expect(message?.text).toContain("Trips of our team\nwith dates & places");

    // More than a brief takes is said and never handed over without it.
    await tab.frame(`${field}.focus()`);
    await tab.type("x".repeat(4_000));
    await settles(() => tab.frame(`${submit}.disabled`), true);
    expect(
      await tab.frame("document.querySelector('[role=alert]').textContent"),
    ).toContain("4000 characters");
    expect(
      await tab.frame(
        "document.documentElement.scrollWidth <= window.innerWidth",
      ),
    ).toBe(true);
  },
  60_000,
);

test.skipIf(!runs)(
  "template cards load only the first localised picture without a referrer and keep a usable fallback",
  async () => {
    const [first, second] = builtInMarketplace.offers;
    if (!first || !second) throw new Error("Two offers needed");
    const shot = screenshotsFor(first, "en")[0];
    if (!shot) throw new Error("A screenshot is needed");
    answers.picture = screenshotUrl(first, shot.path);
    answers.roles = { owner: true, member: true };
    const tab = await person.tab("/composing?at=templates");
    const card = (id: string) =>
      `document.querySelector('a[data-template][href$="${id}"]')`;
    await settles(
      () =>
        tab.frame(
          `[...${card(first.id)}.querySelectorAll('img[loading]')].map(img => [img.src, img.loading, img.naturalWidth])`,
        ),
      [[answers.picture, "lazy", 160]],
    );
    await settles(
      () =>
        tab.frame(
          `${card(second.id)}.querySelector('img')?.naturalWidth > 0 && ${card(second.id)}.innerText.includes(${JSON.stringify(second.title.en)})`,
        ),
      true,
    );
    expect(
      await tab.frame(
        `${card(second.id)}.querySelector('img').src.startsWith("https://raw.githubusercontent.com/")`,
      ),
    ).toBe(false);
    // The picture's window takes the same room with the picture and without.
    for (const { id } of [first, second])
      expect(
        await tab.frame(
          `(({ width, height }) => width / height)(${card(id)}.firstElementChild.getBoundingClientRect())`,
        ),
      ).toBeCloseTo(1.6, 2);
  },
  60_000,
);

test.skipIf(!runs)(
  "the old place of the templates is New app, whose templates go by keyboard: the search, none that matches, all of them again and one in detail",
  async () => {
    answers.roles = { owner: true, member: true };
    const tab = await person.tab("/composing?at=templates");
    await settles(title(tab), "New app");
    const shown = () =>
      tab.frame(
        "[...document.querySelectorAll('a[data-template] h3')].map((each) => each.textContent)",
      );
    const all = builtInMarketplace.offers.map((offer) => offer.title.en);
    await settles(shown, all);
    const offer = builtInMarketplace.offers.find(
      ({ id }) => id === "mission-control",
    );
    if (offer === undefined) throw new Error("The offer is needed");
    await tab.frame("void document.querySelector('input').focus()");
    await tab.type("nothing like it");
    await settles(
      () => tab.frame("document.querySelector('[role=status]')?.textContent"),
      "No matching template.",
    );
    await tab.key("Escape", 27);
    await settles(shown, all);
    expect(await tab.frame("document.querySelector('input').value")).toBe("");
    await tab.type("mission-control");
    await settles(shown, [offer.title.en]);
    await tab.key("Enter", 13, "\r");
    await tab.key("Enter", 13, "\r");
    await settles(title(tab), `New app from the template ${offer.title.en}`);
    // What it can do is said here, not on another page.
    expect(
      await tab.frame(
        "[...document.querySelectorAll('section h3')].map((each) => each.textContent)",
      ),
    ).toEqual(offer.features.map((feature) => feature.title.en));
    expect(
      await tab.frame("document.querySelectorAll('main a[target]').length"),
    ).toBe(0);
    // An address that somebody sent holds one of them alone.
    const sent = await person.tab("/composing?at=templates%2Fmission-control");
    await settles(title(sent), `New app from the template ${offer.title.en}`);
  },
  60_000,
);

test.skipIf(!runs)(
  "Apps hold the applications alone, and the places of what moved to Settings say where it is",
  async () => {
    const tab = await person.tab("/composing");
    await drawn(tab);
    expect(await tab.frame("document.querySelectorAll('nav').length")).toBe(0);
    for (const [at, section] of [
      ["skills", "skills"],
      ["skills/organizations/example_GEN3/a/SKILL.md", "skills"],
      ["preferences", "agents"],
    ] as const) {
      const moved = await person.tab(`/composing?at=${at}`);
      await settles(
        () =>
          moved.frame(
            "[...document.querySelectorAll('main a[target=_blank]')].map((each) => each.href)",
          ),
        [`${origin}/settings/lazurio/${section}`],
      );
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "a new app from a template hands over what the person chose, a member's as a request",
  async () => {
    answers.roles = { owner: false, member: true };
    const tab = await person.tab("/composing?at=new/example");
    await settles(title(tab), "New app");
    const { title: name } = builtInMarketplace.offers[0] as {
      title: { en: string };
    };
    await press(tab, name.en);
    await settles(title(tab), `New app from the template ${name.en}`);
    await press(tab, "Continue in Chat");
    await settles(async () => (await prepared(tab)).length, 1);
    const [message] = (await prepared(tab)) as { text: string }[];
    expect(message?.text).toContain("Example Works");
    expect(message?.text).toContain("Admin");
  },
  60_000,
);

test.skipIf(!runs)(
  "a Member whom the Organization lets starts a private app: who has it, its own brief, and a template as a request",
  async () => {
    answers.roles = { owner: false, member: true, founds: true };
    const tab = await person.tab("/composing?at=new/example");
    await settles(title(tab), "New app");
    // The heading is there before the answer that says what the person may.
    const says = (page: Tab, words: string) => () =>
      page.frame(
        `document.querySelector('main').textContent.includes(${JSON.stringify(words)})`,
      );
    const own = "At first only you and the Organization Owners have it.";
    const byAdmin = "The Organization Admin creates new apps";
    await settles(says(tab, own), true);
    expect(await says(tab, byAdmin)()).toBe(false);
    await press(tab, "Build from scratch");
    await settles(title(tab), "What should the new app do?");
    await tab.frame(`${field}.focus()`);
    await tab.type("Trips of our team");
    await press(tab, "Continue in Chat");
    await settles(async () => (await prepared(tab)).length, 1);
    const [brief] = (await prepared(tab)) as { text: string }[];
    expect(brief?.text).toContain("private and only mine at first");
    expect(brief?.text).toContain("`new-module`");
    expect(brief?.text).not.toContain("admin-request");

    // An Organization Owner takes a template over: there it is a request.
    const other = await person.tab("/composing?at=new/example");
    await settles(title(other), "New app");
    const { title: name } = builtInMarketplace.offers[0] as {
      title: { en: string };
    };
    await press(other, name.en);
    await settles(title(other), `New app from the template ${name.en}`);
    await settles(says(other, byAdmin), true);
    expect(await says(other, own)()).toBe(false);
    await press(other, "Continue in Chat");
    await settles(async () => (await prepared(other)).length, 1);
    const [request] = (await prepared(other)) as { text: string }[];
    expect(request?.text).toContain("Admin");
  },
  60_000,
);

test.skipIf(!runs)(
  "what was written stays, but is not handed over, once the role cannot be verified",
  async () => {
    answers.roles = { owner: true, member: true };
    const tab = await person.tab("/composing?at=new/example/describe");
    await settles(title(tab), "What should the new app do?");
    await tab.frame(`${field}.focus()`);
    await tab.type("Trips");
    answers.roles = null;
    await comeBack(tab);
    await settles(
      () => tab.frame("document.querySelector('button[type=submit]').disabled"),
      true,
    );
    await tab.frame("document.querySelector('form').requestSubmit()");
    await Bun.sleep(300);
    expect(await prepared(tab)).toEqual([]);
    expect(await tab.frame(`${field}.value`)).toBe("Trips");
    answers.roles = { owner: true, member: true };
    await press(tab, "Try again");
    await settles(
      () => tab.frame("document.querySelector('button[type=submit]').disabled"),
      false,
    );
    await press(tab, "Continue in Chat");
    await settles(async () => (await prepared(tab)).length, 1);
  },
  60_000,
);

test.skipIf(!runs)(
  "a Chat that takes no message says where a new app begins",
  async () => {
    answers.roles = { owner: true, member: true };
    const tab = await person.tab("/?at=new");
    await settles(title(tab), "New app");
    await says(tab, "Describe the app to an agent in a new conversation");
  },
  30_000,
);

const skillsOf = (
  name: string,
  root: string,
  ...names: readonly string[]
): SkillGroup => ({
  kind: "organization",
  root,
  name,
  avatar: null,
  listed: true,
  unread: 0,
  skills: names.map((name) => ({
    path: `${root}/.agents/skills/${name}/SKILL.md`,
    name,
    description: `What ${name} does.`,
  })),
});
const someSkills = () => [
  skillsOf(
    "Example Works",
    "organizations/example_GEN3",
    "one",
    "check-delivery",
  ),
  skillsOf("Second Company", "organizations/second", "ours"),
];
const deliveryPath =
  "organizations/example_GEN3/.agents/skills/check-delivery/SKILL.md";
const skillNamesIn = (tab: Tab) => () =>
  tab.frame(
    "[...document.querySelectorAll('button[data-skill]')].map((each) => each.querySelector('span > span').textContent)",
  );
const focusedText = (tab: Tab) => () =>
  tab.frame("document.activeElement.textContent");
/** The name of the skill whose window is open. */
const opened = (tab: Tab) => () =>
  tab.frame(
    "document.querySelector('[role=dialog]:not([data-ending-style]) [data-slot=dialog-title]')?.textContent ?? null",
  );
const buttonsOf = (tab: Tab) => () =>
  tab.frame(
    "[...document.querySelectorAll('[data-slot=dialog-footer] button')].map((each) => each.textContent)",
  );

test.skipIf(!runs)(
  "the skills by keyboard: the search over every Organization, one skill in a window and back to its row",
  async () => {
    answers.skills = someSkills();
    const tab = await person.tab("/settings?at=skills");
    const all = ["one", "check-delivery", "ours"];
    await settles(skillNamesIn(tab), all);
    // Whose each list is, is said.
    expect(
      await tab.frame(
        "[...document.querySelectorAll('h2')].map((each) => each.textContent)",
      ),
    ).toEqual(["Example Works", "Second Company"]);
    await tab.frame("void document.querySelector('input').focus()");
    await tab.type("example delivery");
    await settles(skillNamesIn(tab), ["check-delivery"]);
    await tab.key("Enter", 13, "\r");
    await tab.key("Enter", 13, "\r");
    await settles(opened(tab), "check-delivery");
    // The Markdown is drawn, and the HTML in it is its text.
    await settles(
      () =>
        tab.frame(
          "[...document.querySelectorAll('ol > li')].map((each) => each.textContent)",
        ),
      ["Read <b>it</b>."],
    );
    // Escape closes the window, and leaves Settings open.
    await tab.key("Escape", 27);
    await settles(opened(tab), null);
    expect(await tab.page("closes")).toBe(0);
    await settles(
      async () =>
        ((await focusedText(tab)()) as string).includes("check-delivery"),
      true,
    );
    await tab.frame("void document.querySelector('input').focus()");
    await tab.type("nothing like it");
    await settles(
      () => tab.frame("document.querySelector('[role=status]')?.textContent"),
      "No skill matches the search.",
    );
    await tab.key("Escape", 27);
    await settles(skillNamesIn(tab), all);
    expect(await tab.frame("document.querySelector('input').value")).toBe("");
  },
  60_000,
);

test.skipIf(!runs)(
  "a skill's text has its headings under the name, links only to the web, loads nothing and scrolls inside the window",
  async () => {
    answers.skills = someSkills();
    const wide = "x".repeat(2_000);
    answers.skillText = `# ours\n\n## When\n\n### More\n\n[web](https://example.com/a) [file](references/a.md) [script](javascript:alert(1))\n\n![A plan](https://example.com/plan.png)\n\n- [x] checked\n- [ ] open\n\n\`\`\`\n${wide}\n\`\`\`\n\n|${"a|".repeat(30)}\n|${"-|".repeat(30)}\n|${"b|".repeat(30)}\n${"\nA line.\n".repeat(60)}`;
    const tab = await person.tab("/settings?at=skills");
    await press(tab, "What ours does.");
    const inside = "document.querySelector('[role=dialog]')";
    await settles(
      () =>
        tab.frame(
          `[...${inside}.querySelectorAll('h1, h2, h3')].map((each) => each.tagName + ' ' + each.textContent)`,
        ),
      ["H2 ours", "H2 When", "H3 More"],
    );
    expect(
      await tab.frame(
        `[...${inside}.querySelectorAll('a[target]')].map((each) => [each.href, each.target, each.rel, each.textContent])`,
      ),
    ).toEqual([
      [
        "https://example.com/a",
        "_blank",
        "noopener noreferrer",
        "web (opens in a new tab)",
      ],
    ]);
    const text = await tab.frame(`${inside}.textContent`);
    for (const said of ["file", "script", "A plan"])
      expect(text).toContain(said);
    expect(await tab.frame(`${inside}.querySelectorAll('img').length`)).toBe(0);
    expect(
      await tab.frame(
        "[...document.querySelectorAll('[role=checkbox]')].map((each) => [each.ariaChecked, each.ariaDisabled, each.ariaLabel])",
      ),
    ).toEqual([
      ["true", "true", "Done"],
      ["false", "true", "Not done"],
    ]);
    const moves = (selector: string, side: "Width" | "Height" = "Width") =>
      tab.frame(
        `((each) => each.scroll${side} > each.client${side})(document.querySelector(${JSON.stringify(selector)}))`,
      );
    const viewport = "[data-slot=scroll-area-viewport]";
    expect(await moves(`${viewport}:has(> pre)`)).toBe(true);
    expect(await moves(`${viewport}:has(> table)`)).toBe(true);
    const panel = `${viewport}:has([data-slot=dialog-panel])`;
    expect(await moves(panel)).toBe(false);
    expect(await moves(panel, "Height")).toBe(true);
    expect(
      await tab.frame(
        `${inside}.getBoundingClientRect().bottom <= window.innerHeight`,
      ),
    ).toBe(true);

    // The most a skill may hold is still a window, whatever is in it.
    const fill = (part: string) =>
      part.repeat(Math.floor(skillBytesMax / part.length));
    for (const most of [fill("> "), fill("- a\n"), fill("A line. **b**\n\n")]) {
      answers.skillText = most;
      const full = await person.tab("/settings?at=skills");
      await press(full, "What ours does.");
      await settles(
        async () =>
          ((await full.frame(`${inside}.textContent.length`)) as number) >
          100_000,
        true,
      );
      await full.key("Escape", 27);
      await settles(opened(full), null);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "a skill goes to Chat as a message that is not sent: whoever writes into the Organization's repository changes it, anybody else suggests it",
  async () => {
    answers.skills = someSkills();
    answers.mayWrite = true;
    const tab = await person.tab("/settings?at=skills");
    await press(tab, "What check-delivery does.");
    await settles(buttonsOf(tab), ["Change with an agent", "Use in Chat"]);
    await press(tab, "Use in Chat");
    await press(tab, "Change with an agent");
    await tab.key("Escape", 27);
    await settles(opened(tab), null);
    await press(tab, "New skill");
    await settles(async () => (await prepared(tab)).length, 3);
    const [use, change, created] = (await prepared(tab)) as { text: string }[];
    for (const message of [use, change]) {
      expect(message?.text).toContain("check-delivery");
      expect(message?.text).toContain("Organization Example Works");
      expect(message?.text).toContain(deliveryPath);
    }
    expect(change?.text).toContain("review");
    expect(created?.text).toContain("Organization's root repository");
    expect(created?.text).toContain(
      "organizations/example_GEN3/.agents/skills/",
    );
    expect(created?.text).toContain("review");

    // What a person may not, or what nobody knows now, is not offered.
    for (const mayWrite of [false, null]) {
      answers.mayWrite = mayWrite;
      const reader = await person.tab("/settings?at=skills");
      await press(reader, "What check-delivery does.");
      await settles(buttonsOf(reader), ["Suggest a change", "Use in Chat"]);
      expect(
        await reader.frame(
          "[...document.querySelectorAll('button')].some((each) => each.textContent === 'New skill')",
        ),
      ).toBe(false);
      await press(reader, "Suggest a change");
      await settles(async () => (await prepared(reader)).length, 1);
      const [suggestion] = (await prepared(reader)) as { text: string }[];
      expect(suggestion?.text).toContain("Do not change it yourself");
      expect(suggestion?.text).toContain(deliveryPath);
    }
  },
  60_000,
);

test.skipIf(!runs)(
  "the skills show the Organization's picture, and say that there are none, that they could not be read, and that one is gone",
  async () => {
    const said = (tab: Tab) => () =>
      tab.frame("document.querySelector('[role=status]')?.textContent");
    const tab = await person.tab("/settings?at=skills");
    await settles(
      said(tab),
      "There is no Organization here yet, so there are no skills.",
    );
    answers.picture = "https://github.com/example.png?size=96";
    answers.skills = [
      {
        ...skillsOf("Example Works", "organizations/example_GEN3"),
        avatar: answers.picture,
      },
      {
        ...skillsOf("Second Company", "organizations/second"),
        listed: false,
        avatar: "https://github.com/second.png?size=96",
      },
    ];
    const empty = await person.tab("/settings?at=skills");
    await settles(
      () =>
        empty.frame(
          "[...document.querySelectorAll('h3')].map((each) => each.textContent)",
        ),
      ["There are no skills here yet.", "These skills could not be read."],
    );
    // One without a picture keeps its sign.
    await settles(
      () =>
        empty.frame(
          "[...document.querySelectorAll('h2 img')].map((each) => [each.src, each.naturalWidth])",
        ),
      [[answers.picture, 160]],
    );
    answers.skills = null;
    skillReads = 0;
    const failed = await person.tab("/settings?at=skills");
    // A screen reads once more by itself as it opens; only then may the
    // answer change, or the failure is gone before it is tried again.
    await settles(async () => skillReads >= 2, true);
    await settles(
      () => failed.frame("document.querySelector('[role=alert]')?.textContent"),
      "SkillsThis could not be read.Try again",
    );
    answers.skills = [
      skillsOf("Second Company", "organizations/second", "gone"),
    ];
    await press(failed, "Try again");
    await settles(skillNamesIn(failed), ["gone"]);
    await press(failed, "What gone does.");
    await settles(
      () =>
        failed.frame(
          "document.querySelector('[role=dialog] [role=status]')?.textContent",
        ),
      "This skill is not here any more, or it cannot be read.",
    );
    expect(await buttonsOf(failed)()).toEqual([]);
  },
  60_000,
);

const whole: CatalogOrganization = {
  ...example,
  modules: [
    { ...module("deals"), url: "https://github.com/example/deals" },
    { ...module("stock"), url: "https://github.com/example/stock" },
    { ...module("prices"), executable: false, reason: "default-app-invalid" },
  ],
  repositories: [
    {
      slug: "relay",
      path: "productionspace/relay",
      checkedOut: true,
      url: "https://github.com/example/relay",
      services: [
        { id: "relay", kind: "http", page: "http://127.0.0.1:8080/" },
        {
          id: "relay-log",
          kind: "diagnostics",
          page: "http://127.0.0.1:8081/",
        },
      ],
    },
  ],
  guests: [
    {
      organization: "example",
      module: "handbook",
      path: "workspace/Home_GEN3/handbook",
      homeOrganization: "Home",
      guest: true,
      checkedOut: true,
      url: "https://github.com/Home/handbook",
    },
  ],
};
/** What the page says besides its name, on one line. */
const said = (tab: Tab) =>
  tab.frame(
    "document.querySelector('main').textContent.replace(/\\s+/g, ' ')",
  ) as Promise<string>;
const says = (tab: Tab, text: string) =>
  settles(async () => (await said(tab)).includes(text), true);
const stateOf = (tab: Tab) => () =>
  tab.frame(
    "document.querySelector('[data-app-state]')?.getAttribute('data-app-state')",
  );

test.skipIf(!runs)(
  "the apps that do not open are listed with the others; folded, they stay so but for a search",
  async () => {
    answers.organization = whole;
    const tab = await person.tab();
    await drawn(tab);
    const listed = () =>
      tab.frame(
        "[...document.querySelectorAll('[data-slot=collapsible-panel] h4')].map((each) => each.textContent)",
      );
    const all = ["handbook", "prices"];
    await settles(async () => ((await listed()) as string[]).sort(), all);
    await tab.frame(
      "void document.querySelector('[data-slot=collapsible-trigger]').click()",
    );
    await settles(listed, []);
    await tab.frame("void document.querySelector('input').focus()");
    await tab.type("prices");
    await settles(listed, ["prices"]);
    await tab.key("Escape", 27);
    await settles(listed, []);
  },
);

test.skipIf(!runs)(
  "nothing in Apps leads to an old page of the Launchpad: not a card, a row, a menu or a page inside",
  async () => {
    answers.organization = whole;
    answers.roles = { owner: true, member: true };
    // A hosted Environment opens the apps themselves; a workstation starts
    // them on their page.
    for (const hosted of [true, false]) {
      answers.hosted = hosted;
      for (const at of [
        "",
        "new",
        "templates",
        "templates/mission-control",
        "skills",
        "preferences",
        "vault",
        "app/example/deals",
        "app/example/prices",
        "app/example/guest/Home/handbook",
        "app/example/productionspace/relay",
        "app/example/missing",
      ]) {
        const tab = await person.tab(
          `/composing?${new URLSearchParams({ at })}`,
        );
        await settles(
          () =>
            tab.frame(
              "document.querySelector('h1') !== null && document.querySelector('[aria-busy=true], .animate-late') === null",
            ),
          true,
        );
        const menus = Number(
          await tab.frame(
            "document.querySelectorAll('[aria-haspopup=menu]').length",
          ),
        );
        const links = async () =>
          (await tab.frame(
            "[...document.querySelectorAll('a')].map((each) => each.href)",
          )) as string[];
        const all = await links();
        for (let menu = 0; menu < menus; menu++) {
          await tab.frame(
            `void document.querySelectorAll('[aria-haspopup=menu]')[${menu}].click()`,
          );
          // Escape goes to the menu only once it has the focus.
          await settles(
            () =>
              tab.frame(
                "document.activeElement.closest('[role=menu]') !== null",
              ),
            true,
          );
          all.push(...(await links()));
          await tab.key("Escape", 27);
          await settles(
            () => tab.frame("document.querySelectorAll('[role=menu]').length"),
            0,
          );
        }
        expect(all.length).toBeGreaterThan(0);
        // Chat is on this test's own origin, under paths the Launchpad has
        // no page on.
        expect(
          all.filter((href) => {
            const url = new URL(href);
            return (
              url.origin === origin &&
              url.pathname !== "/lazurio/apps" &&
              !url.pathname.startsWith("/settings/lazurio/")
            );
          }),
        ).toEqual([]);
      }
    }
  },
  120_000,
);

test.skipIf(!runs)(
  "a card on a workstation leads to the app's page, which starts it, waits for it, opens it and stops it",
  async () => {
    answers.organization = whole;
    answers.hosted = false;
    const tab = await person.tab("/composing");
    await settles(
      () =>
        tab.frame(
          "[...document.querySelectorAll('a[data-app]')].find((each) => each.textContent === 'stock')?.getAttribute('href')",
        ),
      `${origin}/lazurio/apps?at=app%2Fexample%2Fstock`,
    );
    await press(tab, "stock");
    await settles(title(tab), "stock");
    expect(await tab.frame("document.activeElement.tagName")).toBe("H1");
    await settles(stateOf(tab), "stopped");
    // Its source, and no word of a module.
    expect(await said(tab)).toContain("example/stock");
    expect(
      ((await said(tab)) as string).replace("lazurio module logs", ""),
    ).not.toMatch(/module/i);

    await press(tab, "Start");
    await settles(() => answers.acts, ["start {}"]);
    await settles(stateOf(tab), "starting");
    answers.app = appAnswer("running", {
      healthy: true,
      runtime: { url: "http://127.0.0.1:4000/" },
    });
    await settles(stateOf(tab), "running");
    expect(
      await tab.frame(
        "[...document.querySelectorAll('a')].find((each) => each.href === 'http://127.0.0.1:4000/')?.target",
      ),
    ).toBe("_blank");
    await press(tab, "Stop");
    await settles(stateOf(tab), "stopped");
    expect(answers.acts).toEqual(["start {}", "stop {}"]);
    await press(tab, "Back to Apps");
    await settles(title(tab), "Apps");
  },
  60_000,
);

test.skipIf(!runs)(
  "an app that does not start says why, offers its development version and hands the reason to an agent",
  async () => {
    answers.organization = whole;
    answers.start = {
      kind: "blocked",
      operation: "start",
      reason: "build-script-failed",
    };
    const tab = await person.tab("/composing?at=app/example/stock");
    await settles(stateOf(tab), "stopped");
    await press(tab, "Start");
    await says(tab, "The app could not be built");
    await press(tab, "Fix it with an agent");
    await settles(async () => (await prepared(tab)).length, 1);
    const [message] = (await prepared(tab)) as { text: string }[];
    expect(message?.text).toContain("example/stock");
    expect(message?.text).toContain("The app could not be built");
    answers.start = appAnswer("starting", { outcome: "started" });
    await press(tab, "Start the development version");
    await settles(stateOf(tab), "starting");
    expect(answers.acts).toEqual(["start {}", 'start {"dev":true}']);
  },
  60_000,
);

test.skipIf(!runs)(
  "an app that cannot run, one of another Organization, a repository with services and a missing one say so",
  async () => {
    answers.organization = whole;
    const tab = await person.tab("/composing");
    await drawn(tab);
    await press(tab, "prices");
    await settles(title(tab), "prices");
    await says(tab, "default-app-invalid");
    expect(await stateOf(tab)()).toBeUndefined();
    await press(tab, "Fix it with an agent");
    await settles(async () => (await prepared(tab)).length, 1);
    await tab.page("history.back()");
    await press(tab, "handbook");
    await settles(title(tab), "handbook");
    await says(tab, "Open it in its home Organization");
    await tab.page("history.back()");
    await press(tab, "relay");
    await settles(title(tab), "relay");
    await says(tab, "http://127.0.0.1:8081/");
    const gone = await person.tab("/composing?at=app/example/missing");
    await says(gone, "This app is not here");
    expect(answers.acts).toEqual([]);
  },
  60_000,
);

test.skipIf(!runs)(
  "the Launchpad's page of the screen, to which the Dashboard comes back, leads on to Chat",
  async () => {
    const tab = await person.tab("/screen/apps");
    await settles(() => tab.page("location.href"), `${origin}/lazurio/apps`);
  },
  30_000,
);
