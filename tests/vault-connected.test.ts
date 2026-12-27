import { expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTool } from "../src/tools/status";
import { bwCli } from "../src/vault/bw";
import {
  type ConnectBw,
  connectBw,
  connectedVersion,
} from "../src/vault/connected";
import { vaultSecrets, vaultSetup, vaultStatus } from "../src/vault/flow";
import { bitwardenPin } from "../src/vault/pin";
import {
  fakeBw,
  fakeHost,
  fakePin,
  fakeRelease,
  organizationId,
  ownContext,
  startFakeVault,
  workAccount,
  workHandover,
  zipOf,
} from "./fixtures/fake-vault";

// Several reads from one bw process (`src/vault/connected.ts`), against a fake
// bw that answers `serve --hostname fd+connected://3` on the socket it
// inherits, and every other command as a process of its own. It logs its start
// and its end, so a test sees whether two ever ran at once. Values invented.

const posix = process.platform !== "win32";
const session = "c3ludGhldGljLXNlc3Npb24=";

/** Lives `TAIL` ms after its last answer, as the real one does. */
const fakeSource = String.raw`
import { appendFileSync, readFileSync, readSync, writeSync } from "node:fs";
const home = process.env.HOME;
const mode = readFileSync(home + "/mode", "utf8");
const args = process.argv.slice(2);
const log = (line) => appendFileSync(home + "/log", line + "\n");
const name = args[0] === "list" ? args[1] : args[0];
log("start " + name + " " + process.pid);
const items = [{ object: "item", type: 1, name: "ŽLUŤOUČKÝ_🔑", organizationId: "${organizationId}", collectionIds: [], login: { password: "hodnota-ěščř-🔐" } }];
const organizations = [{ object: "organization", id: "${organizationId}", name: "Příklad 🔑", status: 2 }];
const status = { serverUrl: "https://vault.example", lastSync: null, userEmail: "a@example.test", userId: null, status: "unlocked" };
const end = () => { log("end " + name + " " + process.pid); process.exit(0); };
if (name !== "serve") {
  if (mode === "locked" && name !== "status") { process.stderr.write("Vault is locked."); log("end " + name + " " + process.pid); process.exit(1); }
  process.stdout.write(name === "status" ? JSON.stringify(status) : name === "sync" ? "Syncing complete." : JSON.stringify(name === "items" ? items : organizations));
  setTimeout(end, 100);
} else {
  log("env " + Object.keys(process.env).filter((key) => key.startsWith("BW_") || key.startsWith("BITWARDEN")).sort().join(","));
  const send = (bytes) => { for (let at = 0; at < bytes.length; ) at += writeSync(3, bytes, at); };
  const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const chunk = Buffer.alloc(65536);
  let text = "";
  for (;;) {
    let read = 0;
    try { read = readSync(3, chunk); } catch (error) { if (error.code === "EAGAIN") { pause(5); continue; } break; }
    if (read === 0) break;
    text += chunk.toString("latin1", 0, read);
    if (!text.includes("\r\n\r\n")) continue;
    const line = text.slice(0, text.indexOf("\r\n"));
    text = "";
    log(line);
    const first = line.includes("/status");
    const data = first ? { object: "template", template: status }
      : { object: "list", data: line.includes("/items") ? items : organizations };
    let code = "200 OK";
    let answer = { success: true, data };
    if (!first) {
      if (mode === "hang") { pause(60000); }
      if (mode === "stderr") { process.stderr.write("warning"); pause(200); }
      if (mode === "locked") { code = "400 Bad Request"; answer = { success: false, message: "Vault is locked." }; }
      if (mode === "refused") answer = { success: false, message: "An error has occurred." };
      if (mode === "shape") answer = { success: true, data: { object: "list", data: "no" } };
    }
    const body = Buffer.from(JSON.stringify(answer));
    const extra = !first && mode === "extra" ? "{}" : "";
    const length = !first && mode === "length" ? "" : "Content-Length: " + (!first && mode === "huge" ? 9e9 : body.length) + "\r\n";
    const whole = Buffer.concat([Buffer.from("HTTP/1.1 " + code + "\r\n" + length + "\r\n"), body, Buffer.from(extra)]);
    if (!first && mode === "cut") { send(whole.subarray(0, whole.length - 5)); break; }
    if (mode === "bytes") for (let at = 0; at < whole.length; at += 1) { send(whole.subarray(at, at + 1)); if (at % 16 === 0) pause(1); }
    else send(whole);
  }
  setTimeout(end, 300);
}
`;

async function world(mode: string) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "vault-served-")));
  await writeFile(join(home, "bw.mjs"), fakeSource);
  await writeFile(join(home, "mode"), mode);
  const binary = join(home, "bw");
  await writeFile(
    binary,
    `#!/bin/sh\nexec '${process.execPath}' '${join(home, "bw.mjs")}' "$@"\n`,
  );
  await chmod(binary, 0o755);
  const bw = (connect: ConnectBw = connectBw, own = session) =>
    bwCli({
      binary,
      data: join(home, "data"),
      home,
      path: process.env.PATH,
      run: runTool,
      reading: { session: own, connect },
    });
  const log = async () =>
    (await readFile(join(home, "log"), "utf8").catch(() => ""))
      .split("\n")
      .filter((line) => line !== "");
  return {
    home,
    bw,
    log,
    async started() {
      return (await log())
        .filter((line) => line.startsWith("start "))
        .map((line) => line.split(" ")[1]);
    },
    remove: () => rm(home, { recursive: true, force: true }),
  };
}

/** Every process ended before the next one started, and none is left. */
function oneAtATime(log: readonly string[]) {
  let running: string | null = null;
  for (const line of log) {
    const [word, , pid = ""] = line.split(" ");
    if (word === "start") {
      expect(running).toBeNull();
      running = pid;
    } else if (word === "end") {
      expect(pid).toBe(running ?? "");
      running = null;
    }
  }
  expect(running).toBeNull();
}

const names = new Set(["ŽLUŤOUČKÝ_🔑"]);
const readAll = async (bw: ReturnType<typeof bwCli>) => ({
  status: await bw.status(session),
  organizations: await bw.organizations(session),
  count: await bw.itemCount(session, organizationId),
});

test.if(posix)(
  "one bw answers every read, as commands of their own would, and is gone at close",
  async () => {
    const w = await world("ok");
    try {
      const plain = bwCli({
        binary: join(w.home, "bw"),
        data: join(w.home, "data"),
        home: w.home,
        path: process.env.PATH,
        run: runTool,
      });
      const expected = await readAll(plain);
      expect(expected.organizations).toMatchObject({
        ok: true,
        value: [{ name: "Příklad 🔑" }],
      });
      await rm(join(w.home, "log"));
      const bw = w.bw();
      expect(await readAll(bw)).toEqual(expected);
      expect(await w.started()).toEqual(["serve"]);
      await bw.close();
      const log = await w.log();
      expect(log.at(-1)).toStartWith("end serve");
      oneAtATime(log);
      // The session reaches bw in its environment alone, as for a command.
      expect(log).toContain(
        "env BITWARDENCLI_APPDATA_DIR,BW_NOINTERACTION,BW_SESSION",
      );
      // Closed: a later read is a command again.
      expect((await bw.status(session)).ok).toBe(true);
      expect(await w.started()).toEqual(["serve", "status"]);
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test.if(posix)(
  "an answer that arrives byte by byte is whole, its characters too",
  async () => {
    const w = await world("bytes");
    try {
      const bw = w.bw();
      const read = await readAll(bw);
      await bw.close();
      expect(read.organizations).toMatchObject({
        ok: true,
        value: [{ name: "Příklad 🔑" }],
      });
      expect(read.count).toEqual({ ok: true, value: 1 });
      expect(await w.started()).toEqual(["serve"]);
    } finally {
      await w.remove();
    }
  },
  30_000,
);

for (const mode of [
  "cut",
  "stderr",
  "refused",
  "shape",
  "extra",
  "length",
  "huge",
])
  test.if(posix)(
    `an answer that is not a complete success (${mode}) is not taken: the command answers, once that bw is gone`,
    async () => {
      const w = await world(mode);
      try {
        const bw = w.bw();
        expect((await bw.status(session)).ok).toBe(true);
        expect(await bw.organizations(session)).toEqual({
          ok: true,
          value: [{ id: organizationId, name: "Příklad 🔑", status: 2 }],
        });
        expect(await bw.itemCount(session, organizationId)).toEqual({
          ok: true,
          value: 1,
        });
        await bw.close();
        expect(await w.started()).toEqual(["serve", "organizations", "items"]);
        oneAtATime(await w.log());
      } finally {
        await w.remove();
      }
    },
    30_000,
  );

test.if(posix)(
  "a locked session is reported by the command, as before",
  async () => {
    const w = await world("locked");
    try {
      const bw = w.bw();
      expect((await bw.status(session)).ok).toBe(true);
      expect(await bw.organizations(session)).toEqual({
        ok: false,
        reason: "locked",
      });
      await bw.close();
      expect(await w.started()).toEqual(["serve", "organizations"]);
      oneAtATime(await w.log());
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test.if(posix)(
  "a sync and every read after it are commands of their own, never answers of a bw that read before it",
  async () => {
    const w = await world("ok");
    try {
      const bw = w.bw();
      expect((await bw.status(session)).ok).toBe(true);
      expect((await bw.sync(session)).ok).toBe(true);
      expect(await bw.itemCount(session, organizationId)).toEqual({
        ok: true,
        value: 1,
      });
      expect(
        await bw.secretItems(session, { organizationId }, names),
      ).toMatchObject({
        ok: true,
        value: [{ name: "ŽLUŤOUČKÝ_🔑", password: "hodnota-ěščř-🔐" }],
      });
      await bw.close();
      expect(await w.started()).toEqual(["serve", "sync", "items", "items"]);
      oneAtATime(await w.log());
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test.if(posix)(
  "another session and a change are commands of their own, after the bw that served is gone",
  async () => {
    const w = await world("ok");
    try {
      const bw = w.bw();
      expect((await bw.status(session)).ok).toBe(true);
      expect((await bw.status("b3RoZXItc2Vzc2lvbg==")).ok).toBe(true);
      expect((await bw.status(session)).ok).toBe(true);
      const other = w.bw();
      expect((await other.organizations(session)).ok).toBe(true);
      await other.logout(session);
      await other.close();
      expect(await w.started()).toEqual([
        "serve",
        "status",
        "status",
        "serve",
        "logout",
      ]);
      oneAtATime(await w.log());
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test.if(posix)(
  "a read that takes too long is a timeout and its bw is killed",
  async () => {
    const w = await world("hang");
    try {
      const pids: number[] = [];
      const bw = w.bw((binary, env) => {
        const connected = connectBw(binary, env);
        return {
          ...connected,
          // The core's own bound is a minute; the behaviour is the same.
          ask: (request, _timeoutMs, maxBytes) =>
            connected.ask(request, 1_500, maxBytes),
        };
      });
      expect((await bw.status(session)).ok).toBe(true);
      for (const line of await w.log())
        if (line.startsWith("start ")) pids.push(Number(line.split(" ")[2]));
      expect(await bw.organizations(session)).toEqual({
        ok: false,
        reason: "timeout",
      });
      expect(pids).toHaveLength(1);
      expect(() => process.kill(pids[0] as number, 0)).toThrow();
      await bw.close();
      expect(await w.started()).toEqual(["serve"]);
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test.if(posix)(
  "a bw that does not start is reported by the command",
  async () => {
    const w = await world("ok");
    try {
      await rm(join(w.home, "bw"));
      const bw = w.bw();
      expect(await bw.status(session)).toEqual({
        ok: false,
        reason: "spawn-failed",
      });
      await bw.close();
    } finally {
      await w.remove();
    }
  },
);

test.if(posix)(
  "the bw that serves ends by itself when this process is killed",
  async () => {
    const w = await world("ok");
    try {
      const script = join(w.home, "parent.ts");
      await writeFile(
        script,
        `import { connectBw } from ${JSON.stringify(join(import.meta.dir, "../src/vault/connected.ts"))};
const bw = connectBw(${JSON.stringify(join(w.home, "bw"))}, { HOME: ${JSON.stringify(w.home)}, PATH: process.env.PATH ?? "" });
console.log(await bw.ask({ method: "GET", path: "/status" }, 20000, 65536) === null ? "none" : "answered");
setInterval(() => undefined, 1000);`,
      );
      const parent = Bun.spawn([process.execPath, script], { stdout: "pipe" });
      const first = await parent.stdout.getReader().read();
      expect(new TextDecoder().decode(first.value).trim()).toBe("answered");
      parent.kill("SIGKILL");
      await parent.exited;
      const until = Date.now() + 10_000;
      while (
        !(await w.log()).some((line) => line.startsWith("end serve")) &&
        Date.now() < until
      )
        await Bun.sleep(50);
      oneAtATime(await w.log());
    } finally {
      await w.remove();
    }
  },
  30_000,
);

test("reads share a process only with the pinned bw they were proven with", () => {
  // A new pin has to prove `connected.ts` again (or drop it): until then its
  // reads are commands of their own.
  expect(bitwardenPin.version).toBe(connectedVersion);
});

test.if(posix)(
  "the vault's status asks one bw that serves, a start's secrets and any other pin none",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "vault-served-flow-")),
    );
    const home = join(parent, "home");
    const vault = await startFakeVault(home);
    vault.allow(workAccount);
    let connects = 0;
    // The fake CLI has no `serve`: each read falls back to its command.
    const connect: ConnectBw = (binary, env) => {
      connects += 1;
      return connectBw(binary, env);
    };
    const input = {
      company: "Example",
      personalspace: false,
      names: ["EXTERNAL_API_KEY"],
    } as const;
    try {
      for (const version of [connectedVersion, "2026.7.1"]) {
        const zip = zipOf("bw", fakeBw.replaceAll(connectedVersion, version));
        const pin = fakePin(zip, version);
        const plain = fakeHost({
          home,
          vault,
          pin,
          download: fakeRelease(pin, zip).fetch,
          context: async () => ownContext(workHandover(), "work"),
        });
        const host = { ...plain, connect };
        expect((await vaultSetup(host)).state).toBe("connected");
        connects = 0;
        expect(await vaultStatus(host)).toEqual(await vaultStatus(plain));
        expect(connects).toBe(version === connectedVersion ? 1 : 0);
        connects = 0;
        expect(await vaultSecrets(host, input)).toEqual(
          await vaultSecrets(plain, input),
        );
        expect(connects).toBe(0);
      }
    } finally {
      vault.stop();
      await rm(parent, { recursive: true, force: true });
    }
  },
  60_000,
);
