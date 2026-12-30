import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CdpConnection, connectCdp } from "../src/browser/people/cdp";
import { isShellVersion } from "../src/shell/contract";
import { accountDocument } from "./fixtures/account-document";
import { chromeDevToolsSocket, testChrome } from "./fixtures/chrome-devtools";

// The switch Lazurio Chat · Lazurio Bots in a real browser, on both of its
// origins (F36's addendum of 2026-12-29): one page places it as Chat does,
// under the head that says where the person is (its addendum of 2026-12-30),
// the other places `<lazurio-column-head active="automate">` exactly as
// MausBot does. An older Chat has the name alone, without `layout`. Another
// page has the profile at the foot of Chat's panel, which
// announces a newer Lazurio. Chrome's own requests are answered here, so the addresses are
// the real shape of an Environment's and nothing leaves the test. Skipped
// where no Chrome is installed; `LAZURIO_TEST_CHROME` names one.

const chrome = testChrome();

const account = accountDocument();
const own = account.environments[2];
if (own === undefined || own.apps.chat === null)
  throw new Error("Missing work fixture");
const chat = own.apps.chat;
const launchpad = own.apps.apps;
const bots = chat.replace("t3code.", "mausbot.");
const on = {
  schema: "lazurio.shell.v1",
  locale: "en",
  current: own.id,
  setup: { ai: "missing", github: "connected", content: "ready" },
  operator: account.operator,
  environments: [{ ...own, apps: { ...own.apps, automate: bots } }],
  organizations: account.organizations,
  dashboard: "https://dashboard.lazurio.ai/",
  account: "https://dashboard.lazurio.ai/settings",
  addOrganization: null,
  chatPanel: true,
};
const { chatPanel: _, ...off } = on;
const withoutBots = {
  ...on,
  environments: [{ ...own, apps: { ...own.apps, automate: null } }],
};

const page = (body: string) => `<!doctype html><html><meta charset="utf-8">
<style>body { margin: 0; font: 14px sans-serif } aside { width: 256px; padding: 12px; overflow: hidden }</style>
<script type="module" src="/.lazurio/shell.js"></script>
<body><button id="before">before</button><aside>${body}</aside><button id="after">after</button></body></html>`;
const pages: Readonly<Record<string, string>> = {
  [new URL(chat).host]: page(
    `<lazurio-product active="chat" layout="place"></lazurio-product><lazurio-product active="chat" layout="switch"></lazurio-product><lazurio-tools product></lazurio-tools><lazurio-profile layout="row"></lazurio-profile>`,
  ),
  [new URL(bots).host]: page(
    `<lazurio-column-head active="automate"></lazurio-column-head>`,
  ),
};

/** The page of a Chat that does not say where the person is. */
const older = `${chat}older`;
const olderPage = page(
  `<lazurio-product active="chat"></lazurio-product><lazurio-tools product></lazurio-tools>`,
);

/** Chat's page with the profile at the foot of its panel, whose Settings Chat
 * draws itself. */
const foot = `${chat}foot`;
const footPage = page(
  `<lazurio-profile layout="row" screens='{"settings":"/settings/lazurio/environment"}'></lazurio-profile>`,
);

/** Chat's header on a phone: the Environment's name in a button of its own
 * and the profile that draws none. */
const phone = `${chat}phone`;
const phonePage = page(
  `<button style="max-width: 100%"><lazurio-environment>Environment</lazurio-environment></button><lazurio-profile layout="none"></lazurio-profile>`,
);

let cdp: CdpConnection;
let session = "";
let close = async () => {};
let shell: object = on;
/** The hosts whose pages were opened. */
let opened: string[] = [];

beforeAll(async () => {
  if (chrome === null) return;
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "src", "shell", "index.ts")],
    target: "browser",
    format: "esm",
  });
  const script = await built.outputs[0]?.text();
  if (!built.success || script === undefined)
    throw new Error("the shell did not build");
  const profile = await realpath(await mkdtemp(join(tmpdir(), "product-")));
  const child = Bun.spawn(
    [
      chrome,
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
  cdp = await connectCdp(await chromeDevToolsSocket(profile));
  close = async () => {
    cdp.close();
    child.kill();
    await child.exited;
    await rm(profile, { recursive: true, force: true });
  };
  const { targetId } = (await cdp.send("Target.createTarget", {
    url: "about:blank",
  })) as { targetId: string };
  ({ sessionId: session } = (await cdp.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string });
  cdp.onEvent((event) => {
    if (event.method !== "Fetch.requestPaused") return;
    const { requestId, request, resourceType } = event.params as {
      requestId: string;
      request: { url: string };
      resourceType: string;
    };
    const url = new URL(request.url);
    if (resourceType === "Document") opened.push(url.host);
    const [body, type] =
      resourceType === "Document"
        ? [
            url.href === foot
              ? footPage
              : url.href === phone
                ? phonePage
                : url.href === older
                  ? olderPage
                  : pages[url.host],
            "text/html",
          ]
        : url.pathname === "/.lazurio/shell.js"
          ? [script, "text/javascript"]
          : url.pathname === "/.lazurio/shell.json"
            ? [JSON.stringify(shell), "application/json"]
            : [undefined, "text/plain"];
    // A page that is left takes its open requests with it, and Chrome then
    // refuses their answer. A page that misses one it needs fails in `until`.
    void cdp
      .send(
        "Fetch.fulfillRequest",
        {
          requestId,
          responseCode: body === undefined ? 404 : 200,
          responseHeaders: [{ name: "content-type", value: type }],
          body: Buffer.from(body ?? "").toString("base64"),
        },
        event.sessionId,
      )
      .catch(() => {});
  });
  await cdp.send(
    "Fetch.enable",
    { patterns: [{ urlPattern: "http*" }] },
    session,
  );
  await cdp.send("Page.enable", {}, session);
}, 90_000);
afterAll(() => close());

async function evaluate(expression: string): Promise<unknown> {
  const { result, exceptionDetails } = (await cdp.send(
    "Runtime.evaluate",
    {
      // The product's root, in Chat's page or in the column head's.
      expression: `(() => {
        const head = document.querySelector("lazurio-column-head")?.shadowRoot;
        const place = document.querySelector("lazurio-product[layout=place]")?.shadowRoot.querySelector(".place");
        const product = (head ?? document).querySelector("lazurio-product:not([layout=place])")?.shadowRoot;
        const control = product?.querySelector(".product");
        const menu = product?.querySelector("[role=menu]");
        const profile = document.querySelector("lazurio-profile")?.shadowRoot;
        const list = profile?.querySelector("dialog.switcher-dialog");
        const card = profile?.querySelector(".update:not([hidden])");
        const focused = () => { let at = document.activeElement; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement; return at?.id || at?.textContent; };
        return (${expression});
      })()`,
      awaitPromise: true,
      returnByValue: true,
    },
    session,
  )) as { result: { value: unknown }; exceptionDetails?: unknown };
  if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
  return result.value;
}
/** Waits until `expression` is true; a page on its way has no context. */
async function until(expression: string) {
  const deadline = Date.now() + 10_000;
  while (!(await evaluate(expression).catch(() => false))) {
    if (Date.now() > deadline) throw new Error(`never: ${expression}`);
    await Bun.sleep(20);
  }
}
async function visit(url: string, document: object = on) {
  shell = document;
  opened = [];
  await cdp.send("Page.navigate", { url }, session);
  await until(
    `location.href === ${JSON.stringify(url)} && document.readyState === "complete" && customElements.get("lazurio-product") !== undefined`,
  );
}
async function press(key: string, code = key, text?: string) {
  const windowsVirtualKeyCode = (
    {
      Tab: 9,
      Enter: 13,
      Escape: 27,
      ArrowUp: 38,
      ArrowDown: 40,
      " ": 32,
    } as Record<string, number>
  )[key];
  for (const type of ["keyDown", "keyUp"])
    await cdp.send(
      "Input.dispatchKeyEvent",
      {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        ...(text !== undefined && type === "keyDown" ? { text } : {}),
      },
      session,
    );
}
async function click(target: string, modifiers = 0) {
  const at = (await evaluate(
    `(() => { const box = ${target}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
  )) as { x: number; y: number };
  for (const type of ["mousePressed", "mouseReleased"])
    await cdp.send(
      "Input.dispatchMouseEvent",
      { type, ...at, button: "left", clickCount: 1, modifiers },
      session,
    );
}
const isOpen = `menu.matches(":popover-open") && control.getAttribute("aria-expanded") === "true"`;
const isClosed = `!menu.matches(":popover-open") && control.getAttribute("aria-expanded") === "false"`;
const rows = `[...menu.children].map(row => [row.getAttribute("role"), row.querySelector("span").textContent, row.href, row.getAttribute("aria-current")])`;

test.skipIf(chrome === null)(
  "a person goes from Chat to Bots and back, and never meets the Launchpad",
  async () => {
    await visit(chat);
    await until("control");
    expect(
      await evaluate(
        `[...document.querySelector("lazurio-tools").shadowRoot.querySelectorAll("a")].map(a => a.textContent)`,
      ),
    ).toEqual(["Apps", "Files", "Integrations"]);
    await click("control");
    await until(isOpen);
    expect(await evaluate(rows)).toEqual([
      ["menuitem", "Lazurio Chat", chat, "page"],
      ["menuitem", "Lazurio Bots", bots, null],
    ]);
    await click("menu.children[1]");

    await until(`location.href === ${JSON.stringify(bots)} && control`);
    expect(
      await evaluate(
        `[control.textContent, head.querySelector("nav.switch"), head.querySelector(".pick").getBoundingClientRect().bottom <= control.getBoundingClientRect().top, head.querySelector(".gear").href, head.querySelector(".setup-prompt").href]`,
      ),
    ).toEqual([
      "Lazurio Bots",
      null,
      true,
      `${chat}settings/lazurio/environment`,
      `${chat}settings/lazurio/start`,
    ]);
    expect(
      await evaluate(
        `[...head.querySelectorAll("a")].some(a => a.href.startsWith(${JSON.stringify(launchpad)}))`,
      ),
    ).toBe(false);
    await click("control");
    await until(isOpen);
    expect(await evaluate(rows)).toEqual([
      ["menuitem", "Lazurio Chat", chat, null],
      ["menuitem", "Lazurio Bots", bots, "page"],
    ]);
    await click("menu.children[0]");
    await until(`location.href === ${JSON.stringify(chat)} && control`);
    expect(opened).toEqual([chat, bots, chat].map((url) => new URL(url).host));
  },
  60_000,
);

test.skipIf(chrome === null)(
  "the head says whose the Environment is and what it is called, and opens the list of Environments",
  async () => {
    const said = `[place.querySelector(".place-title").innerText, place.querySelector(".place-sub").innerText, place.getAttribute("aria-label"), place.title]`;
    await visit(chat);
    // The picture is refused here, so the mark holds the Organization's letters.
    await until(`place?.querySelector(".org-mark")?.textContent && control`);
    expect(
      await evaluate(
        `[${said}, place.querySelector(".org-mark").textContent, place.getBoundingClientRect().bottom <= control.getBoundingClientRect().top]`,
      ),
    ).toEqual([
      [
        "Example Works",
        "ada",
        "Example Works · ada, switch Environment",
        "Example Works · ada",
      ],
      "EW",
      true,
    ]);

    await click("place");
    await until("list.open");
    expect(
      await evaluate(
        `[...list.querySelectorAll(".switcher-row")].map(row => row.querySelector(".switcher-name").textContent)`,
      ),
    ).toEqual(["ada"]);
    await press("Escape");
    await until("!list.open");
    expect(await evaluate(`place.matches(":focus")`)).toBe(true);
    await press("Enter", "Enter", "\r");
    await until("list.open");
    await press("Escape");
    await until("!list.open");

    // Long names give way inside the column.
    await visit(chat, {
      ...on,
      organizations: on.organizations.map((entry) => ({
        ...entry,
        name: "A very long name of an Organization that no column holds",
      })),
    });
    await until("place");
    expect(
      await evaluate(
        `(() => { const title = place.querySelector(".place-title"), box = document.querySelector("aside").getBoundingClientRect(); return [title.scrollWidth > title.clientWidth, place.getBoundingClientRect().right <= box.right, place.querySelector("svg").getBoundingClientRect().right <= box.right]; })()`,
      ),
    ).toEqual([true, true, true]);

    // A personal Environment is the person's, and without Bots there is
    // nothing to switch.
    const personal = account.environments[0];
    await visit(chat, {
      ...on,
      locale: "cs",
      current: personal?.id,
      environments: [personal],
    });
    await until("place");
    expect(await evaluate(`[${said}, product.childElementCount]`)).toEqual([
      [
        "ada",
        "Ada personal",
        "ada · Ada personal, přepnout Prostředí",
        "ada · Ada personal",
      ],
      0,
    ]);

    // Without the new Chat neither part is drawn.
    await visit(chat, off);
    await until(`document.querySelector("lazurio-product").shadowRoot`);
    await Bun.sleep(200);
    expect(
      await evaluate(
        `[...document.querySelectorAll("lazurio-product")].map(part => part.shadowRoot.childElementCount)`,
      ),
    ).toEqual([0, 0]);
  },
  60_000,
);

test.skipIf(chrome === null)(
  "the keyboard opens, walks and leaves the menu, and the page never hears its keys",
  async () => {
    await visit(chat);
    await until("control");
    await evaluate(
      `(window.heard = [], document.addEventListener("keydown", event => heard.push(event.key)), document.querySelector("#before").focus())`,
    );
    await press("Tab");
    expect(await evaluate(`place.matches(":focus")`)).toBe(true);
    await press("Tab");
    expect(await evaluate("focused()")).toBe("Lazurio Chat");
    expect(await evaluate(`control.getAttribute("aria-label")`)).toBe(
      "Lazurio Chat, switch",
    );
    await press("Enter", "Enter", "\r");
    await until(isOpen);
    await evaluate("(heard.length = 0, null)");
    await until(`focused().startsWith("Lazurio Chat")`);
    await press("ArrowDown");
    expect(await evaluate("focused()")).toBe("Lazurio Bots");
    await press("ArrowDown");
    expect(await evaluate("focused()")).toBe("Lazurio Chatyou are here");
    await press("ArrowUp");
    expect(await evaluate("focused()")).toBe("Lazurio Bots");
    await press("Escape");
    await until(isClosed);
    expect(await evaluate("[focused(), heard]")).toEqual(["Lazurio Chat", []]);

    // Tab goes on from the button.
    await press("ArrowDown");
    await until(`${isOpen} && focused().startsWith("Lazurio Chat")`);
    await press("Tab");
    await until(isClosed);
    expect(await evaluate("focused()")).toBe("Apps");

    // The product the page is leads to its start, which a host takes over.
    await evaluate(
      `(window.gone = [], document.addEventListener("lazurio-navigate", event => { gone.push(event.detail.href); event.preventDefault(); }), control.focus())`,
    );
    await press(" ", "Space", " ");
    await until(`${isOpen} && focused().startsWith("Lazurio Chat")`);
    await press("Enter", "Enter", "\r");
    await until(isClosed);
    expect(await evaluate("[gone, focused(), location.href]")).toEqual([
      ["/"],
      "Lazurio Chat",
      chat,
    ]);
    await press("ArrowDown");
    await until(isOpen);
    await press("ArrowDown");
    await press("Enter", "Enter", "\r");
    await until(`location.href === ${JSON.stringify(bots)}`);
  },
  60_000,
);

test.skipIf(chrome === null)(
  "a click with Ctrl opens the other product in a tab of its own",
  async () => {
    await visit(chat);
    await until("control");
    await click("control");
    await until(isOpen);
    await click("menu.children[1]", 2);
    const deadline = Date.now() + 10_000;
    let others: { url: string; type: string; targetId: string }[] = [];
    while (others.length === 0 && Date.now() < deadline) {
      const { targetInfos } = (await cdp.send("Target.getTargets")) as {
        targetInfos: { url: string; type: string; targetId: string }[];
      };
      others = targetInfos.filter(
        ({ type, url }) => type === "page" && url === bots,
      );
      await Bun.sleep(50);
    }
    expect(others).toHaveLength(1);
    expect(await evaluate("location.href")).toBe(chat);
    for (const { targetId } of others)
      await cdp.send("Target.closeTarget", { targetId });
  },
  60_000,
);

test.skipIf(chrome === null)(
  "in a narrow column the name gives way before the arrow, and the menu stays in the window",
  async () => {
    await visit(chat);
    await until("control");
    const measure = `(() => { const box = document.querySelector("aside").getBoundingClientRect(); const name = control.querySelector(".product-name"), arrow = control.querySelector("svg").getBoundingClientRect(); return [name.scrollWidth > name.clientWidth, arrow.width, arrow.right <= box.right - 12]; })()`;
    expect(await evaluate(measure)).toEqual([false, 14, true]);
    await evaluate(`document.querySelector("aside").style.width = "90px"`);
    expect(await evaluate(measure)).toEqual([true, 14, true]);
    await evaluate(
      `document.querySelector("aside").style.cssText = "width: 90px; margin-left: auto"`,
    );
    await click("control");
    await until(isOpen);
    expect(
      await evaluate("menu.getBoundingClientRect().right <= innerWidth"),
    ).toBe(true);
    // MausBot's column of icons keeps the mark and the arrow.
    await visit(bots);
    await until("control");
    await evaluate(`document.querySelector("aside").style.width = "56px"`);
    expect(
      await evaluate(
        `[getComputedStyle(control.querySelector(".product-name")).display, control.querySelector("svg").getBoundingClientRect().right <= document.querySelector("aside").getBoundingClientRect().right]`,
      ),
    ).toEqual(["none", true]);
  },
  60_000,
);

test.skipIf(chrome === null)(
  "in an older Chat the name keeps its menu, without Bots it is the link home, and without the new Chat nothing of the switch is drawn",
  async () => {
    await visit(older);
    await until("control");
    await click("control");
    await until(isOpen);
    expect(await evaluate(rows)).toEqual([
      ["menuitem", "Lazurio Chat", chat, "page"],
      ["menuitem", "Lazurio Bots", bots, null],
    ]);
    await visit(older, { ...withoutBots, locale: "cs" });
    await until("control");
    expect(
      await evaluate(
        `[control.localName, control.href, control.getAttribute("aria-label"), control.querySelector("svg"), menu ?? null]`,
      ),
    ).toEqual(["a", chat, "Lazurio Chat · Domů", null, null]);

    await visit(bots, { ...off, locale: "cs" });
    await until(`head?.querySelector(".pick")`);
    expect(
      await evaluate(
        `[product ?? null, [...head.querySelectorAll("nav.switch a")].map(a => [a.textContent, a.href]), head.querySelector(".gear").href, head.querySelector(".setup-prompt").href]`,
      ),
    ).toEqual([
      null,
      [
        ["Chat", chat],
        ["Aplikace", launchpad],
        ["Automatizace", bots],
      ],
      `${launchpad}settings`,
      `${launchpad}settings/start`,
    ]);
    await visit(older, off);
    await until(`document.querySelector("lazurio-product").shadowRoot`);
    // The document is read by now: its theme's mark is on the root.
    await Bun.sleep(200);
    expect(await evaluate("product.childElementCount")).toBe(0);
  },
  60_000,
);

// A newer Lazurio of the Environment (F36's second addendum of 2026-12-29).
const newer = { ...on, locale: "cs", updateTo: "1.1.0" };
const dot = `profile.querySelector(".profile .update-dot")`;
const described = `profile.querySelector(".profile").getAttribute("aria-label")`;
const calling = `[card, card.querySelector(".update-mark svg")].map((of, i) => getComputedStyle(of, i === 0 ? "::before" : null).animationName)`;
const settings = `${chat}settings/lazurio/environment`;
/** The page is shown again, so the shell reads its document again. */
const again = async (document: object) => {
  shell = document;
  await evaluate(
    `(document.dispatchEvent(new Event("visibilitychange")), new Promise(done => setTimeout(done, 1100)).then(() => window.dispatchEvent(new Event("focus"))))`,
  );
};

test.skipIf(chrome === null)(
  "a newer Lazurio stands above the profile and leads to Settings; put off it is a dot, until a later one comes",
  async () => {
    await visit(foot, newer);
    await until("card");
    expect(
      await evaluate(
        `[[...card.children].map(part => [part.localName, part.href ?? part.getAttribute("aria-label"), [...part.querySelectorAll(".update-words > span")].map(line => line.textContent)]), ${dot}, card.getBoundingClientRect().bottom <= profile.querySelector(".profile").getBoundingClientRect().top]`,
      ),
    ).toEqual([
      [
        ["a", settings, ["Zobrazit aktualizaci", "Lazurio 1.1.0"]],
        ["button", "Později", []],
      ],
      null,
      true,
    ]);
    // A press only leads there, and Chat may take it over.
    await evaluate(
      `(window.gone = [], document.addEventListener("lazurio-navigate", event => { gone.push(event.detail.href); event.preventDefault(); }))`,
    );
    await click(`card.querySelector("a")`);
    expect(await evaluate("[gone, location.href]")).toEqual([
      ["/settings/lazurio/environment"],
      foot,
    ]);

    // Later, by the keyboard: a dot, whose words the profile says.
    await evaluate(`card.querySelector("button").focus()`);
    await press("Enter", "Enter", "\r");
    await until("!card");
    expect(
      await evaluate(
        `[${dot} !== null, ${described}, profile.activeElement.className]`,
      ),
    ).toEqual([
      true,
      `Profil: ${account.operator.login}, Example Works · Work. Čeká nová verze: Lazurio 1.1.0`,
      "profile",
    ]);
    // The menu leads to the same place.
    await click(`profile.querySelector(".profile")`);
    await until(`profile.querySelector(".profile-menu").open`);
    expect(
      await evaluate(
        `[...profile.querySelectorAll(".profile-menu a")].slice(0, 2).map(row => [row.textContent, row.href])`,
      ),
    ).toEqual([
      ["Zobrazit aktualizaciLazurio 1.1.0", settings],
      ["Nastavení", settings],
    ]);

    // Kept over a reload; a later version announces itself again, and with
    // none left nothing stays.
    await visit(foot, newer);
    await until(dot);
    expect(await evaluate("card ?? null")).toBeNull();
    await again({ ...newer, updateTo: "1.2.0" });
    await until(`card?.textContent.includes("1.2.0") && !${dot}`);
    await again({ ...on, locale: "cs" });
    await until(`!card && !${dot}`);
    expect(await evaluate(described)).toBe(
      `Profil: ${account.operator.login}, Example Works · Work`,
    );
    await evaluate("localStorage.clear()");
  },
  60_000,
);

const width = (value: number) =>
  cdp.send(
    "Emulation.setDeviceMetricsOverride",
    { width: value, height: 800, deviceScaleFactor: 1, mobile: false },
    session,
  );

test.skipIf(chrome === null)(
  "the profile says whose the Environment is, on the row and in its menu; a personal one is nobody's",
  async () => {
    const seen = `[".profile", ".profile-head"].map(of => profile.querySelector(of)).map(at => [at.querySelector(".profile-where").textContent, at.querySelector(".org-badge")?.textContent ?? null])`;
    const label = `profile.querySelector(".profile").getAttribute("aria-label")`;
    await visit(foot);
    // The picture is refused here, so the badge holds the Organization's letter.
    await until(`profile.querySelector(".org-badge")?.textContent`);
    expect(await evaluate(`[${seen}, ${label}]`)).toEqual([
      [
        ["Example Works · Work", "E"],
        ["Example Works · Work", "E"],
      ],
      "Profile: ada, Example Works · Work",
    ]);
    const personal = account.environments[0];
    await visit(foot, {
      ...on,
      current: personal?.id,
      environments: [personal],
    });
    await until(`profile.querySelector(".profile-where")`);
    expect(await evaluate(`[${seen}, ${label}]`)).toEqual([
      [
        ["Ada personal", null],
        ["Ada personal", null],
      ],
      "Profile: ada, Ada personal",
    ]);
  },
  60_000,
);

test.skipIf(chrome === null)(
  "on a phone Chat's header says whose the Environment is and then what it is called, in one line",
  async () => {
    const words = `document.querySelector("lazurio-environment").shadowRoot.querySelector(".identity-text")`;
    const seen = `[${words}.innerText, ${words}.getClientRects().length, ${words}.scrollWidth > ${words}.clientWidth]`;
    try {
      await width(390);
      await visit(phone);
      await until(words);
      expect(await evaluate(seen)).toEqual(["Example Works · ada", 1, false]);
      // Short of room, the end of the name gives way.
      await evaluate(
        `void document.querySelector("aside").style.setProperty("width", "110px")`,
      );
      expect(await evaluate(seen)).toEqual(["Example Works · ada", 1, true]);
      // A wide window has the mark instead of the words.
      await width(1000);
      expect(await evaluate(`${words}.innerText`)).not.toContain(
        "Example Works",
      );
      const personal = account.environments[0];
      await width(390);
      await visit(phone, {
        ...on,
        current: personal?.id,
        environments: [personal],
      });
      await until(words);
      expect(await evaluate(`${words}.innerText`)).toBe("Ada personal");
    } finally {
      await cdp.send("Emulation.clearDeviceMetricsOverride", {}, session);
    }
  },
  60_000,
);

test.skipIf(chrome === null)(
  "the card also takes the room that a host keeps beside the profile",
  async () => {
    await visit(foot, newer);
    await until("card");
    const beyond =
      "card.getBoundingClientRect().right - profile.host.getBoundingClientRect().right";
    expect(await evaluate(beyond)).toBe(0);
    await evaluate(
      `document.body.style.setProperty("--lazurio-profile-aside", "30px")`,
    );
    expect(
      await evaluate(
        `[${beyond}, card.getBoundingClientRect().left - profile.host.getBoundingClientRect().left]`,
      ),
    ).toEqual([30, 0]);
  },
  60_000,
);

test.skipIf(chrome === null)(
  "the longest version a document takes wraps under its words, on the card and in the menu, and squeezes neither",
  async () => {
    const longest = `1.2.3-rc.${"1234567890".repeat(6)}`.slice(0, 64);
    expect(isShellVersion(longest)).toBe(true);
    // The words on one line, the version under them, all of it inside.
    const wraps = (within: string, words: string) =>
      evaluate(
        `(() => { const [title, version] = ${words}.map(of => { const range = new Range(); range.selectNodeContents(of); return [...range.getClientRects()]; }), box = ${within}.getBoundingClientRect(); return [title.length, version.length > 1, version[0].top >= title[0].bottom - 1, [...title, ...version].every(line => line.left >= box.left && line.right <= box.right), ${within}.scrollWidth <= ${within}.clientWidth]; })()`,
      );
    const wrapped = [1, true, true, true, true];
    try {
      for (const value of [390, 1440]) {
        await width(value);
        await visit(foot, { ...newer, updateTo: longest });
        await until("card");
        expect(
          await wraps(
            "card",
            `[...card.querySelectorAll(".update-words > span")]`,
          ),
        ).toEqual(wrapped);
        await click(`profile.querySelector(".profile")`);
        await until(`profile.querySelector(".profile-menu").open`);
        expect(
          await wraps(
            `profile.querySelector(".profile-menu")`,
            `[...profile.querySelector(".profile-menu a > :last-child").children]`,
          ),
        ).toEqual(wrapped);
      }
    } finally {
      await cdp.send("Emulation.clearDeviceMetricsOverride", {}, session);
    }
  },
  60_000,
);

test.skipIf(chrome === null)(
  "the notice calls once in 9 seconds, and stands still under the pointer, with less motion and on a phone; as an icon the profile has the dot alone",
  async () => {
    const media = (value: string) =>
      cdp.send(
        "Emulation.setEmulatedMedia",
        { features: [{ name: "prefers-reduced-motion", value }] },
        session,
      );
    const point = (x: number, y: number) =>
      cdp.send(
        "Input.dispatchMouseEvent",
        { type: "mouseMoved", x, y },
        session,
      );
    try {
      await width(1440);
      await point(1000, 700);
      await visit(foot, newer);
      await until("card");
      expect(
        await evaluate(
          `[${calling}, getComputedStyle(card, "::before").animationDuration]`,
        ),
      ).toEqual([["update-flash", "update-nod"], "9s"]);
      const still = ["none", "none"];
      const { x, y } = (await evaluate(
        "card.getBoundingClientRect().toJSON()",
      )) as { x: number; y: number };
      await point(x + 20, y + 20);
      await until(`${calling}.join() === "none,none"`);
      await point(1000, 700);
      await until(`${calling}[0] === "update-flash"`);
      await media("reduce");
      expect(await evaluate(calling)).toEqual(still);
      await media("");
      await width(390);
      expect(await evaluate(calling)).toEqual(still);
      await evaluate(
        `document.querySelector("lazurio-profile").setAttribute("layout", "icon")`,
      );
      await until(`${dot} && !card`);
    } finally {
      await media("");
      await cdp.send("Emulation.clearDeviceMetricsOverride", {}, session);
    }
  },
  60_000,
);

test.skipIf(chrome === null)(
  "without the new Chat no version is announced, whatever the document says",
  async () => {
    const { chatPanel: _panel, ...old } = newer;
    await visit(foot, old);
    await until(
      `performance.getEntriesByName(location.origin + "/.lazurio/shell.json")[0]?.responseEnd > 0`,
    );
    await Bun.sleep(200);
    expect(await evaluate("[profile.childElementCount, card ?? null]")).toEqual(
      [0, null],
    );
  },
  60_000,
);
