// The intake from WhatsApp as `lazurio intake run` runs it: by its settings file, over HTTP with a server that keeps the
// contract of Lazurio Bots, and with a stand-in for wacli whose follower signs its webhook. Every id and name is made up.
import { afterEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type IntakeReport, runIntake } from "../../../src/intake/service";
import { intakePaths, readSettings } from "../../../src/intake/settings";
import { emptyWhatsappState } from "../../../src/intake/whatsapp/state";
import {
  SIGNATURE_HEADER,
  type WaChange,
  type Wacli,
  type WaMessage,
  wacliSignature,
} from "../../../src/intake/whatsapp/wacli";

const SELF = "15550000001@s.whatsapp.net";
const OPERATOR = "15550000002@s.whatsapp.net";
const CLIENT = "15550000101@s.whatsapp.net";
const A = "120363000000000001@g.us";
const B = "120363000000000002@g.us";

const clean: Array<() => unknown> = [];
afterEach(async () => {
  for (const step of clean.splice(0).reverse()) await step();
});
const until = async (what: () => unknown) => {
  for (const end = Date.now() + 15_000; !what(); await Bun.sleep(20))
    if (Date.now() > end) throw new Error(`never: ${what}`);
};

type Work = {
  id: string;
  run: string;
  state: string;
  createdAt: number;
  [member: string]: unknown;
};

function environment() {
  const home = mkdtempSync(join(tmpdir(), "lazurio-whatsapp-service-"));
  clean.push(() => rmSync(home, { recursive: true, force: true }));
  const paths = intakePaths({ HOME: home });
  const botsData = join(home, ".openmausbot");
  const bundle = join(home, "bundle");
  for (const folder of [botsData, bundle, dirname(paths.settings)])
    mkdirSync(folder, { recursive: true });
  writeFileSync(join(bundle, "guide.md"), "# Guide\n");
  for (const key of ["a", "b"])
    writeFileSync(join(home, `${key}.md`), `Note of group ${key}.`);
  const group = (key: string) => ({
    key,
    name: `Group ${key.toUpperCase()}`,
    mode: "auto",
    note: `${key}.md`,
  });
  writeFileSync(
    join(home, "groups.json"),
    JSON.stringify({
      version: 1,
      groups: { [A]: group("a"), [B]: group("b") },
    }),
  );
  writeFileSync(
    paths.settings,
    [
      "LAZURIO_WHATSAPP_INTAKE=1",
      "LAZURIO_WHATSAPP_INTAKE_BOT=Support",
      `LAZURIO_WHATSAPP_INTAKE_GROUPS=${home}/groups.json`,
      `LAZURIO_WHATSAPP_INTAKE_OPERATOR=${OPERATOR}`,
      `LAZURIO_WHATSAPP_INTAKE_BUNDLE=${bundle}`,
    ].join("\n"),
  );
  const bots = {
    takes: true,
    opened: {} as Record<string, Record<string, unknown>>,
    work: {} as Record<string, Work[]>,
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/health") return Response.json({ pid: 42 });
      if (!bots.takes)
        return pathname === "/api/github-intake"
          ? Response.json({ enabled: true })
          : Response.json({ error: "no" }, { status: 404 });
      if (pathname === "/api/lazurio/work")
        return Response.json({ contract: 1 });
      const source = pathname.split("/").at(-1) ?? "";
      bots.work[source] ??= [];
      const work = bots.work[source];
      if (request.method === "GET") return Response.json({ work });
      const body = await request.json();
      if (request.method === "PUT") {
        bots.opened[source] = body;
        return Response.json({ bot: { id: "b1", name: "Support" } });
      }
      const known = work.find((one) => one.id === body.id);
      if (known) return Response.json({ duplicate: true, work: known });
      const said = JSON.stringify({
        action: "reply",
        reply: `Odpověď pro ${body.payload.group}.`,
        commitment: false,
        confidence: "high",
      });
      const taken: Work = {
        id: body.id,
        run: `${source}-${work.length + 1}`,
        state: "ended",
        outcome: "completed",
        createdAt: Date.now(),
        report: said,
        trace: {
          engine: "claudeAgent",
          tools: [
            {
              name: "Read",
              input: JSON.stringify({ file_path: join(bundle, "guide.md") }),
            },
          ],
          folder: bundle,
          said,
        },
      };
      work.push(taken);
      return Response.json({ duplicate: false, work: taken }, { status: 201 });
    },
  });
  clean.push(() => server.stop(true));
  writeFileSync(
    join(botsData, "listen-url.json"),
    JSON.stringify({ url: `http://127.0.0.1:${server.port}`, pid: 42 }),
  );

  const phone = {
    store: [] as WaMessage[],
    journal: [] as WaChange[],
    sent: [] as Array<{ to: string; text: string }>,
    follows: 0,
    hook: undefined as { url: string; secret: string } | undefined,
  };
  const wacli: Wacli = {
    account: async () => ({ authenticated: true, jid: SELF }),
    messages: async (chat, limit) =>
      phone.store.filter((one) => one.chat === chat).slice(-limit),
    message: async (chat, id) =>
      phone.store.find((one) => one.chat === chat && one.id === id) ?? null,
    editedAt: async () => ({ at: 0 }),
    checkpoint: async () => String(phone.journal.length),
    changes: async (since, limit) => {
      const rest = phone.journal.slice(Number(since));
      const changes = rest.slice(0, limit);
      return {
        changes,
        more: rest.length > limit,
        next: String(Number(since) + changes.length),
      };
    },
    sendText: async (to, text) => {
      phone.sent.push({ to, text });
      return `3EB0SENT${phone.sent.length}`;
    },
    follow: (hook) => {
      phone.hook = hook;
      phone.follows++;
      return {
        stop: async () => {
          phone.follows--;
        },
      };
    },
  };
  /** A message wacli stores and, unless it drops it, posts to the intake. */
  const arrives = async (chat: string, text: string, dropped = false) => {
    const message: WaMessage = {
      chat,
      id: `3EB0IN${phone.store.length + 1}`,
      sender: chat === OPERATOR ? OPERATOR : CLIENT,
      senderName: "Client One",
      at: Date.now(),
      fromMe: false,
      text,
    };
    phone.store.push(message);
    phone.journal.push({
      sequence: phone.journal.length + 1,
      operation: "upsert",
      chat,
      id: message.id,
      at: message.at,
    });
    if (dropped || !phone.hook) return;
    const body = JSON.stringify({
      Chat: chat,
      ID: message.id,
      SenderJID: message.sender,
      Timestamp: new Date(message.at).toISOString(),
      FromMe: false,
      Text: text,
      PushName: message.senderName,
    });
    const { url, secret } = phone.hook;
    const headers = { [SIGNATURE_HEADER]: wacliSignature(secret, body) };
    const posted = await fetch(url, { method: "POST", headers, body });
    expect(posted.ok).toBe(true);
  };
  const run = async (options: { free?: () => Promise<number> } = {}) => {
    const settings = await readSettings({ HOME: home });
    if (!settings) throw new Error("no settings");
    const end = new AbortController();
    const ended = runIntake({
      paths,
      settings,
      signal: end.signal,
      wacli,
      log: () => {},
      waitMs: 20,
      reportMs: 50,
      mausbot: async () => `http://127.0.0.1:${server.port}`,
      ...options,
    });
    const stop = async () => {
      end.abort();
      return ended;
    };
    clean.push(stop);
    return stop;
  };
  const report = (): IntakeReport | null =>
    existsSync(paths.status)
      ? JSON.parse(readFileSync(paths.status, "utf8"))
      : null;
  return { home, paths, botsData, bots, phone, arrives, run, report };
}

test("answers each group from a source of its own, and never again after a restart", async () => {
  const at = environment();
  const stop = await at.run();
  await until(() => at.report()?.whatsapp?.groups.length === 2);
  await at.arrives(A, "@15550000001 jak se připojím?");
  await at.arrives(B, "@15550000001 kde je návod?");
  await until(() => at.phone.sent.length === 2);
  expect(at.phone.sent).toEqual([
    { to: A, text: "Odpověď pro Group A." },
    { to: B, text: "Odpověď pro Group B." },
  ]);
  expect(Object.keys(at.bots.opened).sort()).toEqual(["wa-a", "wa-b"]);
  const { instructions, ...opened } = at.bots.opened["wa-a"] ?? {};
  expect(opened).toEqual({ bot: "Support", maxPending: 2, trace: true });
  expect(instructions).toContain("Note of group a.");
  expect(instructions).not.toContain("Note of group b.");
  expect(await stop()).toBe("ended");
  expect(at.phone.follows).toBe(0);
  const again = await at.run();
  await until(() => at.phone.follows === 1);
  await Bun.sleep(200);
  expect(at.phone.sent).toHaveLength(2);
  expect(await again()).toBe("ended");
}, 60_000);

test("starts only once Lazurio Bots answers in MausBot's place, and goes on from its record: its STOP holds, a message from between is found", async () => {
  const at = environment();
  at.bots.takes = false;
  await at.run();
  await until(() => at.report()?.waits);
  await Bun.sleep(100);
  expect(at.phone.follows).toBe(0);
  expect(existsSync(at.paths.whatsapp)).toBe(false);
  // MausBot works on until the last moment: its record is read only now.
  const old = emptyWhatsappState(Date.now() - 60_000);
  old.journal = { checkpoint: "0" };
  old.commands.groups.a = { verb: "stop", at: Date.now() - 1_000, id: "stop" };
  const { pending: _, ...record } = old;
  const earlier = join(at.botsData, "whatsapp-intake.json");
  writeFileSync(earlier, JSON.stringify({ ...record, triggers: { [A]: "w" } }));
  await at.arrives(A, "@15550000001 zpráva z přechodu", true);
  at.bots.takes = true;
  await until(() => at.phone.sent.length === 1);
  expect(at.phone.sent[0]?.to).toBe(OPERATOR);
  expect(at.phone.sent[0]?.text).toContain("pozastavené (STOP)");
  expect(JSON.parse(readFileSync(earlier, "utf8"))).toHaveProperty("triggers");
}, 60_000);

test("hands nothing over while the disk is nearly full", async () => {
  const at = environment();
  let free = 1;
  await at.run({ free: async () => free });
  await until(() => at.phone.follows === 1);
  await at.arrives(A, "@15550000001 pomoc");
  await until(() => at.report()?.whatsapp?.lastError?.includes("MB are free"));
  expect(at.bots.work["wa-a"] ?? []).toEqual([]);
  free = 1e12;
  await until(() => at.phone.sent.length === 1);
  expect(at.phone.sent[0]?.to).toBe(A);
}, 60_000);

test("settings that say nothing usable are refused with the reason", async () => {
  const at = environment();
  const given = readFileSync(at.paths.settings, "utf8");
  const read = (text: string) => {
    writeFileSync(at.paths.settings, text);
    return readSettings({ HOME: at.home });
  };
  expect((await read(given))?.whatsapp?.bot).toBe("Support");
  expect((await read(given.replace("INTAKE=1", "INTAKE=0")))?.whatsapp).toBe(
    null,
  );
  for (const [text, reason] of [
    [`${given}\nLAZURIO_WHATSAPP_INTAKE_GROUP=x`, "is no setting"],
    [given.replace("groups.json", "nowhere.json"), "cannot be read"],
    [given.replace(OPERATOR, "me"), "LAZURIO_WHATSAPP_INTAKE_OPERATOR"],
  ] as const)
    await expect(read(text)).rejects.toThrow(reason);
});
