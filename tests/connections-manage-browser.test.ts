import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  answer,
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  composioOrganization,
  launchpad,
  oldPages,
  press,
  reaches,
  says,
  settles,
  types,
} from "./fixtures/chat-browser";
import { fakeCodes } from "./fixtures/fake-login-tools";

// What a person does with a connection from Chat besides signing in to an
// app (F36's addendum of 2026-12-29): tools with a sign-in of their own, own
// servers and their keys, Applications, and disconnecting; in a real browser
// and never on a page of the Launchpad's own.

const orders = {
  organization: "example",
  module: "orders",
  name: "Orders",
  url: "https://orders.example.lazurio.app",
  role: "user",
  mcp: true,
};
let it: ChatBrowser;
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({
    world: {
      composio: {
        signedIn: true,
        removeYes: true,
        organization: composioOrganization,
        organizations: [{ id: "org_1", name: composioOrganization }],
        accounts: [
          {
            id: "ca_1",
            toolkit: "gmail",
            alias: null,
            word_id: "gmail_first-word",
            status: "ACTIVE",
          },
        ],
      },
    },
    tools: ["composio"],
    login: ["gh", "wacli"],
    applications: [orders],
  });
  for (const url of [
    "https://mcp.linear.app/mcp",
    "https://signs.example.com/mcp",
    `${orders.url}/mcp`,
  ])
    it.world.executor.probes.set(url, { requiresOAuth: true });
  it.world.executor.probes.set("https://keys.example.com/mcp", {
    requiresOAuth: false,
    authorization: `Bearer ${secret}`,
  });
}, 120_000);
afterAll(async () => {
  await it?.close();
});

const secret = "bearerCanary0123456789";
const open = (place: string) =>
  it.chat.open(`${chat}/lazurio/connections?at=${encodeURIComponent(place)}`);
const approve = () => writeFile(join(it.world.home, "approve"), "");
/** Presses it in Chat; the tab it opened. */
const opens = async (name: string) => {
  await press(it.chat.frame, name);
  return it.opened();
};
const neverAnOldPage = () => expect(oldPages(it.asked)).toEqual([]);

test.skipIf(!chatBrowserRuns)(
  "GitHub: its code is confirmed at GitHub, and disconnecting says what it does first",
  async () => {
    // Chat says its language first; the step then speaks it too.
    await open("");
    await says(it.chat.frame, "GitHub");
    // Signed out, the app goes through Composio; `gh` has a step of its own.
    await it.chat.open(`${launchpad}/step/connections?at=tool/gh`);
    await says(it.chat.page, fakeCodes.gh);
    expect(await it.chat.page("document.querySelector('a[href]').href")).toBe(
      "https://github.com/login/device",
    );
    await approve();
    await says(it.chat.page, "Připojeno: GitHub");

    await open("app/github");

    const manage = await opens("Spravovat");
    await press(manage.page, "Odpojit");
    await says(manage.page, "přestanou s aplikací GitHub pracovat");
    await press(manage.page, "Odpojit");
    await says(manage.page, "Odpojeno: GitHub");
    await says(it.chat.frame, "Připojit");
    await manage.close();
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "WhatsApp: a QR code to scan, or a pairing code for the typed number",
  async () => {
    await open("app/whatsapp");
    const step = await opens("Připojit");
    await settles(
      () => step.page("document.querySelector('img')?.naturalWidth > 0"),
      (drawn) => drawn === true,
    );
    await types(step, "Vaše telefonní číslo", "12");
    await press(step.page, "Získat párovací kód");
    await settles(
      () => step.page("document.querySelector('input').ariaInvalid"),
      (wrong) => wrong === "true",
    );
    await types(step, "Vaše telefonní číslo", "+420 123 456 789");
    await press(step.page, "Získat párovací kód");
    await says(step.page, fakeCodes.pair);
    await approve();
    await writeFile(join(it.world.home, "synced"), "");
    await says(step.page, "Připojeno: WhatsApp");
    await says(it.chat.frame, "Spravovat");
    await step.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "an own server with a key: added, changed and removed; the key is in no address, history, storage or word to Chat",
  async () => {
    await open("");
    const add = await opens("Přidat vlastní MCP server");
    await types(add, "Název", "Keys");
    await types(add, "URL", "https://keys.example.com/mcp");
    await types(add, "Bearer token", secret);
    // It stays open here to be looked at.
    await add.page("window.close = () => {}");
    await press(add.page, "Uložit");
    await says(add.page, "Server je uložený");
    expect(it.world.executor.connections).toMatchObject([
      { integration: "keys" },
    ]);
    const kept = JSON.stringify([
      await add.history(),
      await add.page("document.documentElement.outerHTML"),
      await add.page(
        "JSON.stringify([{...localStorage}, {...sessionStorage}])",
      ),
      await it.chat.history(),
      await it.chat.page("heard"),
      it.asked,
    ]);
    expect(kept).toContain("/step/connections?at=server");
    expect(kept).not.toContain(secret);
    await add.close();

    await open("");
    await says(it.chat.frame, "Keys");
    const edit = await opens("Upravit");
    await types(edit, "Název", "Keys renamed");
    expect(
      await edit.page(
        "[...document.querySelectorAll('input')].map((x) => x.value).join()",
      ),
    ).not.toContain(secret);
    await press(edit.page, "Uložit");
    await says(it.chat.frame, "Keys renamed");
    await edit.close().catch(() => undefined);

    const remove = await opens("Upravit");
    await press(remove.page, "Odebrat server…");
    await says(remove.page, "Keys renamed");
    await press(remove.page, "Odebrat");
    await settles(
      () => it.chat.frame("document.body.innerText.includes('Keys renamed')"),
      (still) => still === false,
    );
    expect(it.world.executor.integrations).toEqual([]);
    await remove.close().catch(() => undefined);
    neverAnOldPage();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "an own server that signs in: refused it stays without an account, signed in again it has one",
  async () => {
    await open("");
    const add = await opens("Přidat vlastní MCP server");
    await types(add, "Název", "Signs");
    await types(add, "URL", "https://signs.example.com/mcp");
    await press(add.page, "Uložit");
    await reaches(add, "https://auth.example.test/authorize");
    await answer(add, "deny");
    await reaches(add, `${launchpad}/step/connections?at=done`);
    await says(add.page, "Nepřipojeno: Signs");
    expect(it.world.executor.connections).toEqual([]);
    await press(add.page, "Zkusit znovu");
    await reaches(add, "https://auth.example.test/authorize");
    await answer(add, "deny");
    await says(add.page, "Nepřipojeno: Signs");
    await add.close();

    await says(it.chat.frame, "Signs");
    const again = await opens("Připojit znovu");
    await reaches(again, "https://auth.example.test/authorize");
    await answer(again, "allow");
    await settles(
      async () => it.world.executor.connections.length,
      (count) => count === 1,
    );
    await again.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "an account is disconnected, direct and at Composio, once the person confirmed it",
  async () => {
    await open("app/gmail");
    const gmail = await opens("Odpojit");
    await says(gmail.page, "Odpojit aplikaci Gmail?");
    expect((await it.composio()).accounts).toHaveLength(1);
    await press(gmail.page, "Odpojit");
    await says(it.chat.frame, "Připojit");
    expect((await it.composio()).accounts).toEqual([]);
    await gmail.close().catch(() => undefined);

    await open("app/linear");
    const linear = await opens("Připojit");
    await reaches(linear, "https://auth.example.test/authorize");
    await answer(linear, "allow");
    await says(it.chat.frame, "Odpojit");
    await linear.close().catch(() => undefined);
    const leave = await opens("Odpojit");
    // Lazurio not answering is no word that the account is gone.
    await says(leave.page, "Účet:");
    it.state.down = true;
    await press(leave.page, "Odpojit");
    await says(leave.page, "neví, jak to dopadlo");
    it.state.down = false;
    await press(leave.page, "Odpojit");
    await says(it.chat.frame, "Připojit");
    await leave.close().catch(() => undefined);
    neverAnOldPage();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "an Application of the Organization: connected with the person's Lazurio account, then disconnected",
  async () => {
    const accounts = async () =>
      it.world.executor.connections.filter(({ integration }) =>
        integration.startsWith("app_"),
      ).length;
    await open("");
    await press(it.chat.frame, "Orders");
    await says(it.chat.frame, "účtem Lazurio.");
    const step = await opens("Připojit");
    await reaches(step, "https://auth.example.test/authorize");
    await answer(step, "allow");
    await settles(accounts, (count) => count === 1);
    await says(it.chat.frame, "Odpojit");
    await step.close().catch(() => undefined);
    const leave = await opens("Odpojit");
    await says(leave.page, "Odpojit aplikaci Orders?");
    await press(leave.page, "Odpojit");
    await settles(accounts, (count) => count === 0);
    await leave.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "Tools: GitHub waits there for its sign-in, and which tools agents use is set in the row and stays in the Folder",
  async () => {
    const row = (tool: string) =>
      `document.querySelector('[data-tool="${tool}"]')`;
    const uses = (tool: string) =>
      it.chat.frame(
        `${row(tool)}?.querySelector('[role="switch"]')?.ariaChecked`,
      );
    await open("");
    await press(it.chat.frame, "Otevřít Nástroje");
    await reaches(it.chat, `${chat}/lazurio/connections?at=tools`);
    await says(it.chat.frame, "Používají agenti");
    expect(await it.chat.frame(`${row("gh")}.innerText`)).toContain("Připojit");
    expect(
      await it.chat.frame(
        `${row("gh")}.querySelector('a').getAttribute('href')`,
      ),
    ).toBe("/step/connections?at=tool%2Fgh");

    const before = await uses("wacli");
    const after = before === "true" ? "false" : "true";
    await it.chat.frame(
      `${row("wacli")}.querySelector('[role="switch"]').click()`,
    );
    await settles(
      () => uses("wacli"),
      (now) => now === after,
    );
    // Saved, not only shown.
    await settles(
      () =>
        it.chat.frame(
          `${row("wacli")}.querySelector('[role="switch"]').hasAttribute("data-disabled")`,
        ),
      (waits) => waits === false,
    );
    // The Folder says so to whoever reads it anew.
    await open("tools");
    await says(it.chat.frame, "Používají agenti");
    expect(await uses("wacli")).toBe(after);
    // The build itself comes from the network, so its answer is the test's.
    const upgrades: unknown[] = [];
    it.state.answers.set("/api/tools/upgrade", async (request) => {
      upgrades.push(await request.json());
      return { kind: "tool-updated", tool: "composio" };
    });
    await press(it.chat.frame, "Aktualizovat", row("composio"));
    await says(it.chat.frame, "Aktualizováno: Composio.");
    expect(upgrades).toEqual([{ tool: "composio" }]);
    it.state.answers.delete("/api/tools/upgrade");
    neverAnOldPage();
  },
  60_000,
);
