import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { embeddedIdentity } from "../src/update/identity";
import { runVaultCommand } from "../src/vault/cli";
import type { VaultHost, VaultJournalEntry } from "../src/vault/flow";
import {
  at,
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  launchpad,
  oldPages,
  press,
  says,
  settles,
  type Tab,
  types,
} from "./fixtures/chat-browser";
import {
  cloudHost,
  type FakeBitwardenCloud,
  startFakeBitwardenCloud,
} from "./fixtures/fake-bitwarden-cloud";
import { fakeBw, fakePin, fakeRelease, zipOf } from "./fixtures/fake-vault";

// The vault from Chat in a real browser (F36's addendum of 2026-12-29): the
// section of Settings in Chat's frame, each step in a tab of its own, and a
// stand-in for Bitwarden. Nothing a person enters is anywhere but in the one
// request that takes it, and no step leads to the Launchpad's own pages.

const agents = "agents.example+lazurio@example.com";
const person = "person.example@example.com";
const password = "Correct horse battery staple 7";
const wrongPassword = "Wrong horse battery staple 8";
const requested = "requestedCanary-5b1e";

let it: ChatBrowser;
let cloud: FakeBitwardenCloud;
let vault: VaultHost;
let parent: string;
let key: Readonly<{ clientId: string; clientSecret: string }>;
const journal: VaultJournalEntry[] = [];
const lines: string[] = [];
const logs = (["log", "warn", "error"] as const).map((name) =>
  spyOn(console, name),
);
/** Everything the pages said to their console or put in a storage. */
const kept: string[] = [];

beforeAll(async () => {
  if (!chatBrowserRuns) return;
  for (const log of logs)
    log.mockImplementation((...values: unknown[]) => {
      lines.push(values.map(String).join(" "));
    });
  parent = await realpath(await mkdtemp(join(tmpdir(), "vault-step-")));
  const home = join(parent, "home");
  cloud = await startFakeBitwardenCloud(home);
  const zip = zipOf("bw", fakeBw);
  const pin = fakePin(zip);
  vault = {
    ...cloudHost({
      home,
      cloud,
      pin,
      download: fakeRelease(pin, zip).fetch,
      journal,
    }),
    enableForAgents: async () => undefined,
  };
  key = await cloud.account(agents, password, {
    type: 1,
    iterations: 2,
    memory: 16,
    parallelism: 1,
  });
  it = await chatBrowser({ vault });
}, 120_000);
afterAll(async () => {
  await it?.close();
  cloud?.stop();
  for (const log of logs) log.mockRestore();
  if (parent !== undefined) await rm(parent, { recursive: true, force: true });
});

const open = () => it.chat.open(`${chat}/lazurio/settings?at=vault`);
/** The step's tab closes by itself and the person is back in Chat, which
 * reads the vault again unless it did within these two seconds. The headless
 * browser hides no tab, so the return is said to it. */
async function closes() {
  await settles(it.tabs, (count) => count === 1);
  await Bun.sleep(2_100);
  await it.chat.frame(
    "document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))",
  );
}
const step = (place: string) =>
  `${launchpad}/step/settings?at=${encodeURIComponent(`vault/${place}`)}`;
/** What is in the step's fields, by their names. */
const fields = (tab: Tab) =>
  tab.page(
    "Object.fromEntries([...document.querySelectorAll('input[name]')].map(({ name, value, type }) => [name, [value, type]]))",
  );
/** Nothing of these is in the tab's addresses, page or storages. */
async function nowhere(tab: Tab, secrets: readonly string[]) {
  const all = JSON.stringify([
    await tab.history(),
    await tab.page(
      "[location.href, document.title, document.documentElement.outerHTML, history.state, { ...localStorage }, { ...sessionStorage }, document.cookie]",
    ),
  ]);
  kept.push(all);
  for (const secret of secrets) expect(all).not.toContain(secret);
}

test.skipIf(!chatBrowserRuns)(
  "the person's Bitwarden is connected in a tab of its own, and what they enter goes nowhere else",
  async () => {
    await open();
    await says(it.chat.frame, "Propojte svůj Bitwarden");
    await press(it.chat.frame, "Připojit");
    const tab = await it.opened();
    await says(tab.page, "Účet pro agenty");
    expect(await at(tab)).toBe(step("connect"));
    // Nothing is filled in beforehand, and a secret is masked.
    expect(await fields(tab)).toEqual({
      clientId: ["", "text"],
      clientSecret: ["", "password"],
      masterPassword: ["", "password"],
    });

    await types(tab, "client_id", key.clientId);
    await types(tab, "client_secret", key.clientSecret);
    await types(tab, "Hlavní heslo", wrongPassword);
    await nowhere(tab, [key.clientSecret, wrongPassword]);
    await press(tab.page, "Připojit");
    await says(tab.page, "Toto není hlavní heslo účtu pro agenty");
    // The secrets are gone from the page; what is none stays.
    expect(await fields(tab)).toEqual({
      clientId: [key.clientId, "text"],
      clientSecret: ["", "password"],
      masterPassword: ["", "password"],
    });

    await types(tab, "client_secret", key.clientSecret);
    await types(tab, "Hlavní heslo", password);
    await press(tab.page, "Připojit");
    await says(tab.page, "Váš Bitwarden je připojený");
    expect(await at(tab)).toBe(step("connect"));
    await nowhere(tab, [key.clientSecret, password, wrongPassword]);
    // Done, the tab closes by itself, and Chat knows.
    await closes();
    await says(it.chat.frame, "Chcete hesla agentů vidět");
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "the person asks for an invitation with the address of their own account",
  async () => {
    await open();
    await press(it.chat.frame, "Pozvat mě");
    const tab = await it.opened();
    await says(tab.page, "Váš e-mail v Bitwardenu");
    expect(await at(tab)).toBe(step("invite"));
    expect(await fields(tab)).toEqual({ email: ["", "email"] });
    await types(tab, "Váš e-mail", agents);
    await press(tab.page, "Pozvat mě");
    await says(tab.page, "To je účet pro agenty");
    await types(tab, "Váš e-mail", person);
    await press(tab.page, "Pozvat mě");
    await says(tab.page, "Přijměte pozvánku");
    expect(cloud.mails).toEqual([person]);
    await nowhere(tab, [person]);
    await closes();
    await says(it.chat.frame, "Přijměte pozvánku");
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "an agent's request is filled in, or declined, and the values go to the vault alone",
  async () => {
    const ask = async (item: string) => {
      const { stdout } = await runVaultCommand(
        [
          "request",
          "--item",
          item,
          "--need",
          "přihlášení do obchodu",
          "--why",
          "Abych mohl číst objednávky.",
          "--where",
          "Najdete ho v nastavení obchodu.",
          "--field",
          "Uživatel",
          "--field",
          "Heslo:secret",
          "--json",
        ],
        {
          identity: embeddedIdentity(),
          platform: "linux",
          env: { HOME: vault.home, PATH: "/usr/bin:/bin" },
          executable: process.execPath,
          host: vault,
          launchpadOrigin: async () => launchpad,
        },
      );
      return (JSON.parse(stdout ?? "{}") as { id: string }).id;
    };
    const id = await ask("Obchod");
    await open();
    await says(it.chat.frame, "Přihlášení do obchodu");
    await press(it.chat.frame, "Vyplnit");
    const tab = await it.opened();
    await says(tab.page, "Najdete ho v nastavení obchodu.");
    expect(await at(tab)).toBe(step(`request/${id}`));
    expect(await fields(tab)).toEqual({
      "field-0": ["", "text"],
      "field-1": ["", "password"],
    });
    await types(tab, "Uživatel", "ada");
    await types(tab, "Heslo", requested);
    await press(tab.page, "Uložit do Trezoru");
    await says(tab.page, "Uloženo do Trezoru");
    await nowhere(tab, [requested]);
    await closes();
    await settles(
      () => it.chat.frame("document.body.innerText"),
      (text) => typeof text === "string" && !text.includes("obchodu"),
    );

    await ask("Sklad");
    await open();
    await press(it.chat.frame, "Vyplnit");
    const declined = await it.opened();
    await press(declined.page, "Odmítnout");
    await says(declined.page, "nic se neuložilo");
    await closes();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "disconnecting says what it does before it does it",
  async () => {
    await open();
    await press(it.chat.frame, "Odpojit");
    const tab = await it.opened();
    await says(tab.page, "ztratí přístup k heslům");
    await says(tab.page, "Trezor i hesla v Bitwardenu zůstanou");
    expect(await at(tab)).toBe(step("disconnect"));
    // Nothing happened by opening it.
    const disconnected = () =>
      journal.some(({ operation }) => operation === "disconnect");
    expect(disconnected()).toBe(false);
    await press(tab.page, "Odpojit");
    await says(tab.page, "Bitwarden je odpojený");
    expect(disconnected()).toBe(true);
    await closes();
    await says(it.chat.frame, "Propojte svůj Bitwarden");
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "an address that names no step says so",
  async () => {
    await it.chat.open(`${launchpad}/step/settings?at=vault%2Fopen`);
    await says(it.chat.page, "Tato adresa k žádnému kroku nevede");
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "no value a person entered is in an address, a log, a word to Chat or the journal, and no old page opened",
  async () => {
    await open();
    await says(it.chat.frame, "Propojte svůj Bitwarden");
    const heard = JSON.stringify(await it.chat.page("heard"));
    const all = [
      heard,
      ...it.asked,
      ...lines,
      ...kept,
      JSON.stringify(journal),
    ];
    expect(kept).not.toHaveLength(0);
    expect(journal).not.toHaveLength(0);
    for (const secret of [
      password,
      wrongPassword,
      key.clientSecret,
      requested,
      person,
    ])
      for (const each of all) {
        expect(each).not.toContain(secret);
        expect(each).not.toContain(encodeURIComponent(secret));
      }
    expect(oldPages(it.asked)).toEqual([]);
  },
  60_000,
);
