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
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { startLaunchpad } from "../src/launchpad/server";
import type { LoginJournalEntry } from "../src/tools/login";
import { runTool } from "../src/tools/status";
import { fakeLoginTools } from "./fixtures/fake-login-tools";

// The curated wacli sign-in (#98) driven through the routes the Settings →
// Tools dialog uses, with stand-in executables for `wacli` that behave as the
// real one may on a Machine whose Launchpad runs as a service: no terminal,
// the QR code only as `--events` NDJSON on stderr, late, never, or an exit at
// once. HOME and XDG are temporary; nothing reaches the network.

const posix = process.platform !== "win32";
type Json = Record<string, unknown>;

// A realistic pairing payload shape (a link with the four keys and the client
// type); every value here is made up.
const payload =
  "https://wa.me/settings/linked_devices#2@standinref,AAAAnoisekey=,BBBBidentity=,CCCCadv=,1";
const qrEvent = `{"event":"qr_code","data":{"code":"${payload}"},"ts":2}`;

// `wacli auth status --json` of 0.18.2 as its source prints it
// (`internal/out` WriteJSON wraps every answer in success/data/error), with
// fictional values.
const notSignedIn =
  '{"success":true,"data":{"authenticated":false},"error":null}';
const fictionalPhone = "420000000000";
const fictionalJid = `${fictionalPhone}@s.whatsapp.net`;
const signedIn = `{"success":true,"data":{"authenticated":true,"linked_jid":"${fictionalJid}","phone":"${fictionalPhone}"},"error":null}`;

// `auth status` answers the given status (or runs the given script); `auth`
// records whether any standard stream is a terminal and its pid, then runs
// the variant's body.
const standIn = (
  body: string,
  status: string,
  statusScript?: string,
) => `#!/bin/sh
case "$1 $2" in
"--version ") echo "wacli 0.18.2"; exit 0;;
"auth status") ${statusScript ?? `echo '${status}'`}; exit 0;;
esac
tty=none
[ -t 0 ] && tty=stdin
[ -t 1 ] && tty=stdout
[ -t 2 ] && tty=stderr
echo "$tty" > "$HOME/wacli.tty"
echo $$ > "$HOME/wacli.pid"
echo '{"event":"auth_starting","ts":1}' >&2
${body}
`;

async function launchpad(
  body: string | null,
  login: Readonly<{
    firstChallengeMs: number;
    challengeMs: number;
    connectedMs?: number;
  }>,
  status = notSignedIn,
  statusScript?: string,
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "launchpad-wacli-")),
  );
  const home = join(parent, "home");
  const path = await fakeLoginTools(home, body === null ? [] : ["wacli"]);
  if (body !== null) {
    const script = join(home, ".local", "bin", "wacli");
    await writeFile(script, standIn(body, status, statusScript));
    await chmod(script, 0o755);
  }
  const folder = join(parent, "Lazurio");
  await initializeFolder(folder, {
    os: executionOs(process.platform),
    access: "local",
    purpose: "human",
    locale: "en",
    detail: "concise",
    coordination: "direct",
  });
  const journal: LoginJournalEntry[] = [];
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    {},
    {
      path,
      home,
      xdg: {
        XDG_STATE_HOME: join(home, ".local", "state"),
        XDG_CONFIG_HOME: join(home, ".config"),
      },
      platform: process.platform,
      run: runTool,
    },
    {
      login: {
        ...login,
        probeIntervalMs: 50,
        journal: (entry) => journal.push(entry),
      },
    },
  );
  const url = new URL(app.url);
  const post = async (route: string, value: unknown) => {
    const response = await fetch(new URL(route, url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: url.origin,
        Authorization: `Bearer ${url.hash.slice(1)}`,
      },
      body: JSON.stringify(value),
    });
    return (await response.json()) as Json;
  };
  const pid = async () =>
    Number((await readFile(join(home, "wacli.pid"), "utf8")).trim());
  let stopped: Promise<unknown> | null = null;
  const stop = () => {
    stopped ??= app.close();
    return stopped;
  };
  return {
    home,
    journal,
    post,
    pid,
    stop,
    async close() {
      await stop();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

async function gone(pid: number): Promise<boolean> {
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    if (Date.now() > deadline) return false;
    await Bun.sleep(25);
  }
}

// The journal names the tool and the outcome only: no payload, no output.
function journaled(journal: readonly LoginJournalEntry[], end: Json): void {
  expect(journal).toEqual([
    { tool: "wacli", event: "start" },
    { tool: "wacli", event: "end", ...end } as LoginJournalEntry,
  ]);
  expect(JSON.stringify(journal)).not.toContain("standinref");
}

test.skipIf(!posix)(
  "wacli without a terminal: a QR code printed late on stderr reaches the dialog through start and poll",
  async () => {
    const opened = await launchpad(
      `sleep 1\necho '${qrEvent}' >&2\nexec sleep 300`,
      {
        firstChallengeMs: 200,
        challengeMs: 10_000,
      },
    );
    try {
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      // The start answered before the code: pending, nothing to show yet.
      expect(started).toMatchObject({ kind: "pending", tool: "wacli" });
      expect(started.challenge).toBeUndefined();
      const session = started.session as string;
      const deadline = Date.now() + 10_000;
      let polled: Json = started;
      while (polled.challenge === undefined && Date.now() < deadline) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toMatchObject({
        kind: "pending",
        challenge: { kind: "qr", payload, sequence: 1 },
      });
      expect(polled.qrSvg as string).toStartWith("<svg ");
      // The tool ran with no terminal on any standard stream.
      expect(
        (await readFile(join(opened.home, "wacli.tty"), "utf8")).trim(),
      ).toBe("none");
      const pid = await opened.pid();
      expect(
        await opened.post("/api/tools/login/cancel", {
          tool: "wacli",
          session,
        }),
      ).toEqual({ kind: "cancelled", tool: "wacli" });
      expect(await gone(pid)).toBe(true);
      journaled(opened.journal, { outcome: "cancelled" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli with its QR code only on stderr and stdout closed: the start answers with the code",
  async () => {
    const opened = await launchpad(
      `exec 1>&-\necho '${qrEvent}' >&2\nexec sleep 300`,
      {
        firstChallengeMs: 5_000,
        challengeMs: 10_000,
      },
    );
    try {
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      expect(started).toMatchObject({
        kind: "pending",
        challenge: { kind: "qr", payload, sequence: 1 },
      });
      expect(started.qrSvg as string).toStartWith("<svg ");
      const pid = await opened.pid();
      await opened.stop();
      expect(await gone(pid)).toBe(true);
      // The owner's shutdown ended it.
      journaled(opened.journal, { outcome: "cancelled" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli that exits at once with a non-zero status ends the start as tool-exit",
  async () => {
    const opened = await launchpad(
      `echo '{"event":"error","data":{"message":"stand-in failure"},"ts":2}' >&2\nexit 1`,
      { firstChallengeMs: 5_000, challengeMs: 10_000 },
    );
    try {
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      expect(started).toEqual({
        kind: "failed",
        tool: "wacli",
        reason: "tool-exit",
      });
      journaled(opened.journal, { outcome: "failed", reason: "tool-exit" });
      expect(JSON.stringify(opened.journal)).not.toContain("stand-in failure");
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli that prints nothing and keeps running ends as no-challenge within the bound and is killed",
  async () => {
    const opened = await launchpad("exec sleep 300", {
      firstChallengeMs: 200,
      challengeMs: 600,
    });
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      expect(started).toMatchObject({ kind: "pending", tool: "wacli" });
      const session = started.session as string;
      let polled: Json = started;
      while (polled.kind === "pending" && Date.now() - began < 5_000) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toEqual({
        kind: "failed",
        tool: "wacli",
        reason: "no-challenge",
      });
      expect(Date.now() - began).toBeLessThan(5_000);
      expect(await gone(await opened.pid())).toBe(true);
      journaled(opened.journal, { outcome: "failed", reason: "no-challenge" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli missing from PATH ends the start as not-installed",
  async () => {
    const opened = await launchpad(null, {
      firstChallengeMs: 5_000,
      challengeMs: 10_000,
    });
    try {
      expect(
        await opened.post("/api/tools/login/start", { tool: "wacli" }),
      ).toEqual({ kind: "failed", tool: "wacli", reason: "not-installed" });
      journaled(opened.journal, { outcome: "failed", reason: "not-installed" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli signed in already: the observed event stream without a QR code ends the start as already signed in, and the state reads signed in",
  async () => {
    // The kinds and order observed on a Machine whose wacli was paired
    // before; the 33 s idle exit is shortened to 1.5 s. No value is real.
    const opened = await launchpad(
      [
        `echo '{"event":"warning","data":{"code":"sync_limits_unset","message":"stand-in"},"ts":1}' >&2`,
        "sleep 0.8",
        `echo '{"event":"connected","ts":2}' >&2`,
        "sleep 0.2",
        `echo '{"event":"offline_sync_completed","data":{"count":0},"ts":3}' >&2`,
        `echo '{"event":"warning","data":{"code":"app_state_sync_failed","message":"stand-in"},"ts":4}' >&2`,
        `echo '{"event":"warning","data":{"code":"app_state_sync_failed","message":"stand-in"},"ts":4}' >&2`,
        `echo '{"event":"app_state_recovery_requested","data":{"name":"regular","id":"stand-in"},"ts":5}' >&2`,
        "sleep 1.5",
        `echo '{"event":"idle_exit","ts":6}' >&2`,
        `echo "Authenticated. Messages stored: 0"`,
        "exit 0",
      ].join("\n"),
      { firstChallengeMs: 10_000, challengeMs: 60_000 },
      signedIn,
    );
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      // Ended at `connected`, well before the idle exit, as signed in
      // before this session; not as no-challenge and not as not-confirmed.
      expect(started).toEqual({
        kind: "signed-in",
        tool: "wacli",
        account: fictionalPhone,
        already: true,
      });
      expect(Date.now() - began).toBeLessThan(5_000);
      // The panel's refresh reads the same probe: signed in.
      const status = await opened.post("/api/tools/status", { signIn: true });
      const wacli = (status.tools as Json[]).find(
        (tool) => tool.name === "wacli",
      );
      expect(wacli?.signIn).toMatchObject({
        state: "signed-in",
        account: fictionalPhone,
      });
      // Signed in before this session: "Používají agenti" stays as the
      // person left it (F19's addendum of 2026-10-28).
      expect(wacli?.enabled).toBe(false);
      // The tool finishes its sync and exits on its own idle.
      expect(await gone(await opened.pid())).toBe(true);
      journaled(opened.journal, { outcome: "signed-in" });
      expect(JSON.stringify(opened.journal)).not.toContain(fictionalPhone);
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli that reports connected while its status check keeps answering not signed in ends as not-confirmed within the bound and is killed",
  async () => {
    // The reviewer's case: `connected`, no QR or pairing code, and the
    // status check never confirms. Only the check confirms a sign-in, so
    // the session ends as not-confirmed 20 s (here 500 ms) after
    // `connected`, not at the 5-minute lifetime.
    const opened = await launchpad(
      [`echo '{"event":"connected","ts":2}' >&2`, "exec sleep 300"].join("\n"),
      { firstChallengeMs: 200, challengeMs: 60_000, connectedMs: 500 },
      notSignedIn,
    );
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      expect(started).toMatchObject({ kind: "pending", tool: "wacli" });
      expect(started.challenge).toBeUndefined();
      const session = started.session as string;
      let polled: Json = started;
      while (polled.kind === "pending" && Date.now() - began < 5_000) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toEqual({
        kind: "failed",
        tool: "wacli",
        reason: "not-confirmed",
      });
      expect(Date.now() - began).toBeLessThan(5_000);
      expect(await gone(await opened.pid())).toBe(true);
      journaled(opened.journal, { outcome: "failed", reason: "not-confirmed" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

// What wacli 0.27.0 prints when WhatsApp refuses its session (#1457), in the
// kinds and order observed: `logged_out`, `stopping` with `reason:
// logged_out`, "Authenticated." on stdout and exit 0. The status check then
// answers not signed in (wacli wrote SESSION_REVOKED). No value is real.
const loggedOutEnd = [
  `echo '{"event":"logged_out","data":{"on_connect":true,"reason":"401: logged out from another device","reason_code":401,"recovery":"stand-in"},"ts":3}' >&2`,
  `echo '{"event":"warning","data":{"code":"refresh_contacts_failed","error":"invalid use of deleted device","message":"stand-in"},"ts":4}' >&2`,
  `echo '{"event":"stopping","data":{"messages_synced":0,"reason":"logged_out"},"ts":5}' >&2`,
  `echo "Authenticated. Messages stored: 0"`,
  "exit 0",
];

test.skipIf(!posix)(
  "wacli with a session WhatsApp no longer accepts: the logged_out run is followed by a fresh one whose QR code reaches the dialog",
  async () => {
    // The first run meets the old session and ends as wacli does (it deletes
    // the device on the way out); the next one shows a QR code.
    const opened = await launchpad(
      [
        `n=$(cat "$HOME/wacli.runs" 2>/dev/null || echo 0); echo $((n + 1)) > "$HOME/wacli.runs"`,
        `if [ "$n" = 0 ]; then`,
        ...loggedOutEnd,
        "fi",
        `echo '${qrEvent}' >&2`,
        "exec sleep 300",
      ].join("\n"),
      { firstChallengeMs: 10_000, challengeMs: 60_000, connectedMs: 500 },
      notSignedIn,
    );
    try {
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      // Not the generic not-confirmed of #1457: the dialog shows a code.
      expect(started).toMatchObject({
        kind: "pending",
        tool: "wacli",
        challenge: { kind: "qr", payload, sequence: 1 },
      });
      expect(started.qrSvg as string).toStartWith("<svg ");
      expect(
        (await readFile(join(opened.home, "wacli.runs"), "utf8")).trim(),
      ).toBe("2");
      const pid = await opened.pid();
      expect(
        await opened.post("/api/tools/login/cancel", {
          tool: "wacli",
          session: started.session as string,
        }),
      ).toEqual({ kind: "cancelled", tool: "wacli" });
      expect(await gone(pid)).toBe(true);
      journaled(opened.journal, { outcome: "cancelled" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli whose pairing WhatsApp ends right after the QR code ends as revoked, without another run",
  async () => {
    const opened = await launchpad(
      [
        `n=$(cat "$HOME/wacli.runs" 2>/dev/null || echo 0); echo $((n + 1)) > "$HOME/wacli.runs"`,
        `echo '${qrEvent}' >&2`,
        "sleep 0.5",
        ...loggedOutEnd,
      ].join("\n"),
      { firstChallengeMs: 10_000, challengeMs: 60_000 },
      notSignedIn,
    );
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      expect(started).toMatchObject({
        kind: "pending",
        challenge: { kind: "qr", payload, sequence: 1 },
      });
      const session = started.session as string;
      let polled: Json = started;
      while (polled.kind === "pending" && Date.now() - began < 5_000) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toEqual({
        kind: "failed",
        tool: "wacli",
        reason: "revoked",
      });
      expect(
        (await readFile(join(opened.home, "wacli.runs"), "utf8")).trim(),
      ).toBe("1");
      journaled(opened.journal, { outcome: "failed", reason: "revoked" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

// The run counter of the stand-ins below: `n` is the number of earlier runs.
const countRun = `n=$(cat "$HOME/wacli.runs" 2>/dev/null || echo 0); echo $((n + 1)) > "$HOME/wacli.runs"`;

test.skipIf(!posix)(
  "wacli that reports connected and then logged_out: the connected bound of that run does not end the next run before its QR code",
  async () => {
    // The review's case on #1458: the first run's `connected` arms the 20 s
    // (here 500 ms) bound; its `logged_out` restarts; the next run shows its
    // QR code only after the bound has passed.
    const opened = await launchpad(
      [
        countRun,
        `if [ "$n" = 0 ]; then`,
        `echo '{"event":"connected","ts":2}' >&2`,
        ...loggedOutEnd,
        "fi",
        "sleep 1",
        `echo '${qrEvent}' >&2`,
        "exec sleep 300",
      ].join("\n"),
      { firstChallengeMs: 200, challengeMs: 60_000, connectedMs: 500 },
      notSignedIn,
    );
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      const session = started.session as string;
      let polled: Json = started;
      while (
        polled.kind === "pending" &&
        polled.challenge === undefined &&
        Date.now() - began < 5_000
      ) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toMatchObject({
        kind: "pending",
        challenge: { kind: "qr", payload, sequence: 1 },
      });
      expect(
        (await readFile(join(opened.home, "wacli.runs"), "utf8")).trim(),
      ).toBe("2");
      expect(
        await opened.post("/api/tools/login/cancel", {
          tool: "wacli",
          session,
        }),
      ).toEqual({ kind: "cancelled", tool: "wacli" });
    } finally {
      await opened.close();
    }
  },
  20_000,
);

test.skipIf(!posix)(
  "wacli restarted after logged_out: a status check of the first run still in flight neither ends the session nor kills the next run",
  async () => {
    // The first status check (started at the first run's `connected`) takes
    // 2 s and answers signed in, because by then the second run has started;
    // every later check answers at once from the run counter. Only the
    // second run's own check may end the session, and it keeps that run's
    // process for its bootstrap sync.
    const statusScript = [
      `c=$(cat "$HOME/status.calls" 2>/dev/null || echo 0); echo $((c + 1)) > "$HOME/status.calls"`,
      `[ "$c" = 0 ] && sleep 2`,
      `if [ "$(cat "$HOME/wacli.runs")" = 2 ]; then echo '${signedIn}'; else echo '${notSignedIn}'; fi`,
    ].join("\n");
    const opened = await launchpad(
      [
        countRun,
        `if [ "$n" = 0 ]; then`,
        `echo '{"event":"connected","ts":2}' >&2`,
        "sleep 0.3",
        ...loggedOutEnd,
        "fi",
        `echo '${qrEvent}' >&2`,
        "exec sleep 300",
      ].join("\n"),
      { firstChallengeMs: 5_000, challengeMs: 60_000, connectedMs: 10_000 },
      notSignedIn,
      statusScript,
    );
    try {
      const began = Date.now();
      const started = await opened.post("/api/tools/login/start", {
        tool: "wacli",
      });
      const session = started.session as string;
      let polled: Json = started;
      while (polled.kind === "pending" && Date.now() - began < 8_000) {
        await Bun.sleep(50);
        polled = await opened.post("/api/tools/login/poll", {
          tool: "wacli",
          session,
        });
      }
      expect(polled).toEqual({
        kind: "signed-in",
        tool: "wacli",
        account: fictionalPhone,
      });
      // The second run (the last pid written) was kept, not killed with the
      // first run's process.
      const pid = await opened.pid();
      expect(() => process.kill(pid, 0)).not.toThrow();
      await opened.stop();
      expect(await gone(pid)).toBe(true);
    } finally {
      await opened.close();
    }
  },
  20_000,
);
