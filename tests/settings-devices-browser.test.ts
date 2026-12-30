import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { qrMatrix, qrSvg } from "../src/tools/qr";
import {
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  launchpad,
  oldPages,
  press,
  says,
  settles,
  types,
} from "./fixtures/chat-browser";

// The phone, the computer and the keys of Chat's Settings (F36's addendum of
// 2026-12-29), each in a tab of its own, in a real browser and never on a
// page of the Launchpad's own. Codex, the tailnet and the computers for
// agents are stood in for; the keys are really written.

const section = `${chat}/lazurio/settings?at=devices`;
const fingerprint = /SHA256:[A-Za-z0-9+/]{43}/;
/** A public key of nobody. */
const key = (filler: number) => {
  const wire = (bytes: Buffer) =>
    Buffer.concat([Buffer.from([0, 0, 0, bytes.length]), bytes]);
  return `ssh-ed25519 ${Buffer.concat([
    wire(Buffer.from("ssh-ed25519")),
    wire(Buffer.alloc(32, filler)),
  ]).toString("base64")}`;
};
const phone = {
  clientId: "client-1",
  name: "Ada's phone",
  deviceType: "phone",
  platform: "iOS",
  model: null,
  appVersion: null,
  lastSeenAt: null,
};

let it: ChatBrowser;
let phones: Record<string, unknown>;
let computers: Record<string, unknown>[];
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({ world: { composio: false } });
}, 120_000);
afterAll(async () => {
  await it?.close();
});
beforeEach(() => {
  if (!chatBrowserRuns) return;
  phones = { kind: "connections", state: "ready", devices: [], restart: false };
  computers = [];
  const { answers } = it.state;
  answers.clear();
  answers.set("/api/connections", async () => phones);
  answers.set("/api/computers", async () => ({
    kind: "computers",
    supported: true,
    computers,
  }));
});

const row = (title: string) =>
  `[...document.querySelectorAll('[data-slot="settings-row"]')].find((each) => each.querySelector("h3")?.innerText === ${JSON.stringify(title)})`;
const opens = async (name: string, inside?: string) => {
  await press(it.chat.frame, name, inside);
  return it.opened();
};
const rowSays = (title: string, text: string) =>
  settles(
    () => it.chat.frame(`${row(title)}?.innerText`),
    (shown) => typeof shown === "string" && shown.includes(text),
  );
const rowGone = (title: string) =>
  settles(
    () => it.chat.frame(`${row(title)} === undefined`),
    (gone) => gone === true,
  );
const neverAnOldPage = () => expect(oldPages(it.asked)).toEqual([]);

test.skipIf(!chatBrowserRuns)(
  "a phone is paired by a code, a new one follows an expired one, and it can be removed",
  async () => {
    const { answers } = it.state;
    let made = 0;
    let life = 3_000;
    let poll: Record<string, unknown> = { kind: "gone" };
    const code = () => ({
      kind: "pairing",
      session: String(made).padStart(32, "0"),
      manualCode: `CODE-${made}`,
      expiresAt: Date.now() + life,
      qrSvg: qrSvg(qrMatrix("https://example.com/pair")),
    });
    answers.set("/api/connections/pair", async () => {
      made += 1;
      poll = { kind: "waiting", expiresAt: Date.now() + life };
      const answer = code();
      return answer;
    });
    answers.set("/api/connections/pair/poll", async () => poll);
    await it.chat.open(section);
    const step = await opens("Spárovat telefon", row("Telefon"));
    await says(step.page, "CODE-1");
    await says(step.page, "Kód platí ještě 0:0");
    poll = { kind: "expired" };
    await says(step.page, "Platnost kódu vypršela");
    life = 600_000;
    await press(step.page, "Nový kód");
    await says(step.page, "CODE-2");
    phones = { ...phones, devices: [phone] };
    poll = { kind: "paired", devices: [phone] };
    await says(step.page, "Telefon je spárovaný");
    // Neither the address nor the history has the code.
    expect(await step.history()).toEqual([
      `${launchpad}/step/settings?at=phone`,
    ]);
    await rowSays(phone.name, "Spárovaný telefon");
    await step.close().catch(() => undefined);

    answers.set("/api/connections/revoke", async (request) => {
      expect(await request.json()).toEqual({ clientId: phone.clientId });
      phones = { ...phones, devices: [] };
      return phones;
    });
    const leave = await opens("Odebrat", row(phone.name));
    await says(leave.page, `Odebrat ${phone.name}?`);
    await rowSays(phone.name, "Spárovaný telefon");
    await press(leave.page, "Odebrat přístup");
    await says(leave.page, "Přístup je odebraný.");
    await rowGone(phone.name);
    await leave.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "where no phone can be paired the page says why and what helps",
  async () => {
    const { answers } = it.state;
    answers.set("/api/connections/pair", async () => ({
      kind: "blocked",
      reason: "code-outstanding",
      until: Date.now() + 600_000,
    }));
    await it.chat.open(`${launchpad}/step/settings?at=phone`);
    await says(it.chat.page, "Dřív vytvořený kód může ještě platit.");

    phones = {
      ...phones,
      state: "no-remote-control",
      reason: "errored",
      restart: true,
    };
    let restarted = false;
    answers.set("/api/connections/restart", async () => {
      restarted = true;
      phones = { ...phones, state: "ready", restart: false };
      return phones;
    });
    await it.chat.open(section);
    const restart = await opens("Restartovat Codex", row("Telefon"));
    await says(restart.page, "ukončí chaty");
    expect(restarted).toBe(false);
    await press(restart.page, "Restartovat Codex");
    // Then it pairs at once.
    await says(restart.page, "Dřív vytvořený kód může ještě platit.");
    await restart.close();

    phones = { ...phones, state: "no-chatgpt" };
    await it.chat.open(section);
    await rowSays("Telefon", "Přihlásit se");
    const signIn = await opens("Přihlásit se", row("Telefon"));
    await says(signIn.page, "Připojte AI");
    await signIn.close();

    phones = { ...phones, state: "team" };
    await it.chat.open(section);
    await rowSays("Telefon", "Týmové Prostředí párování telefonu nemá.");
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a device is added by its key and removed again, and a private key is refused",
  async () => {
    const authorized = join(it.world.home, ".ssh", "authorized_keys");
    await mkdir(join(it.world.home, ".ssh"), { recursive: true, mode: 0o700 });
    await writeFile(authorized, `${key(1)} by hand\n`, { mode: 0o600 });
    const fill = (text: string) =>
      settles(
        () =>
          it.chat.page(`(() => {
            const field = document.querySelector("textarea");
            field?.focus();
            field?.select();
            return field !== null && document.execCommand("insertText", false, ${JSON.stringify(text)});
          })()`),
        (typed) => typed === true,
      );
    await it.chat.open(section);
    const add = await opens("Přidat zařízení");
    await add.close();
    await it.chat.open(`${launchpad}/step/settings?at=key`);
    await types(it.chat, "Název zařízení", "ada-laptop");
    await fill(["-----BEGIN OPENSSH", "PRIVATE KEY-----"].join(" "));
    await press(it.chat.page, "Přidat zařízení");
    await says(it.chat.page, "Toto je soukromý klíč.");
    await fill(key(2));
    await press(it.chat.page, "Přidat zařízení");
    await says(it.chat.page, "Zařízení ada-laptop se teď může přihlásit.");
    await says(it.chat.page, "Nastavení pro váš počítač");
    expect(await readFile(authorized, "utf8")).toContain(key(2));

    await it.chat.open(section);
    await rowSays("ada-laptop", "ssh-ed25519");
    // A key added by hand is only shown.
    await rowSays("by hand", "Přidáno mimo Lazurio");
    expect(await it.chat.frame(`${row("by hand")}.querySelector("a")`)).toBe(
      null,
    );
    const leave = await opens("Odebrat", row("ada-laptop"));
    await says(leave.page, "Odebrat ada-laptop?");
    expect(await leave.page("document.body.innerText")).toMatch(fingerprint);
    await press(leave.page, "Odebrat zařízení");
    await says(leave.page, "Zařízení ada-laptop je odebrané");
    await rowGone("ada-laptop");
    await leave.close().catch(() => undefined);
    expect(await readFile(authorized, "utf8")).toBe(`${key(1)} by hand\n`);

    await it.chat.open(
      `${launchpad}/step/settings?at=key-remove%2FSHA256%3Agone`,
    );
    await says(it.chat.page, "Toto zařízení už tu není.");
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a computer connects through a prompt that leads its agent to this very page",
  async () => {
    // The test's own computer is in no network.
    await it.chat.open(`${launchpad}/step/settings?at=computer`);
    await says(it.chat.page, "Prompt se objeví, jakmile");
    await says(it.chat.page, "není nainstalovaný Tailscale");
    const alias = "lazurio.org.example.ada-work";
    it.state.answers.set("/api/ssh", async () => ({
      kind: "ssh-access",
      supported: true,
      keys: [],
      problem: null,
      computer: {
        state: "ready",
        alias,
        keyPath: `~/.ssh/${alias}-ed25519`,
        config: `Host ${alias}\n  User ada`,
        knownHosts: `${alias} ${key(3)}`,
        localProject: true,
      },
    }));
    await it.chat.open(section);
    const step = await opens("Připojit počítač", row("Počítač"));
    await says(step.page, "Prompt pro vašeho agenta");
    const block = (name: string) =>
      step.page(
        `document.querySelector('[data-ssh-block="${name}"]').textContent`,
      );
    const prompt = String(await block("prompt"));
    expect(prompt).toContain(`${launchpad}/step/settings?at=computer`);
    expect(prompt).toContain(
      "Nastavení → Telefon a počítač → Připojit počítač",
    );
    expect(prompt).not.toContain("/settings/ssh");
    expect(prompt).not.toMatch(/\{\w+\}/);
    // What the prompt sends the agent for, by the names it uses.
    expect(await block("config")).toBe(`Host ${alias}\n  User ada`);
    expect(await block("known-hosts")).toBe(`${alias} ${key(3)}`);
    await says(step.page, "Přidat zařízení");
    await step.close();
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a computer for agents is removed after the page said what that stops",
  async () => {
    computers = [
      {
        deviceId: "ada-mac",
        name: "Ada's Mac",
        os: "macos",
        connected: true,
        lastActivity: null,
        agents: "executor",
      },
    ];
    let failed = true;
    it.state.answers.set("/api/computers/remove", async (request) => {
      expect(await request.json()).toEqual({ deviceId: "ada-mac" });
      if (failed) return Response.json({ kind: "blocked" }, { status: 409 });
      computers = [];
      return { kind: "computer-removed" };
    });
    await it.chat.open(section);
    const leave = await opens("Odebrat", row("Ada's Mac"));
    await says(leave.page, "Natrvalo to zastaví jen");
    await press(leave.page, "Odebrat počítač");
    await says(leave.page, "Počítač se nepodařilo odebrat");
    failed = false;
    await press(leave.page, "Odebrat počítač");
    await says(leave.page, "Odebráno");
    await rowGone("Ada's Mac");
    await leave.close().catch(() => undefined);
    neverAnOldPage();
  },
  60_000,
);
