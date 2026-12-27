import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mcpLauncher,
  mcpLauncherText,
  writeMcpFiles,
} from "../src/executor/mcp-files";
import { executorPin } from "../src/executor/pin";
import {
  digest,
  pinnedVersion,
  play,
  randomSession,
  scenarios,
  scriptedDaemon,
  seeds,
  startHarness,
  token,
  writeRecord,
} from "./fixtures/executor-mcp";
import recorded from "./fixtures/executor-mcp-recorded.json";
import { writeExecutable } from "./fixtures/fake-executor";

// `executor mcp` through the launcher and the bridge (decision F44, addendum
// of 2026-12-27), compared with what the pinned program did in the same
// exchanges (`fixtures/executor-mcp-record.ts`). The Bun that runs the bridge
// is this test's, or the pinned program's own with
// EXECUTOR_PROGRAM=<the program>. Linux only, as Executor's setup is.

const linux = test.skipIf(process.platform !== "linux");
const engine = process.env.EXECUTOR_PROGRAM ?? process.execPath;

let root = "";
const program = () => join(root, "bin", "executor");
const launcher = () => mcpLauncher(program());

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "executor bridge's ")));
  await mkdir(join(root, "bin"));
  // The program: a Bun when asked to be one, otherwise it says how it ran.
  await writeExecutable(
    program(),
    `#!/bin/sh
if [ "$BUN_BE_BUN" = 1 ]; then
  case "$*" in *" run "*) [ -z "$GONE" ] || rm "$GONE" ;; esac
  exec '${engine}' "$@"
fi
[ -z "$BUN_BE_BUN" ] || echo 'still a Bun'
printf 'program:%s:' "$*"
cat
`,
  );
});
afterAll(() => rm(root, { recursive: true, force: true }));

test("the exchanges were recorded from the version this release pins", () => {
  expect(executorPin.version).toBe(pinnedVersion);
  expect(Object.keys(recorded.exchanges)).toEqual(Object.keys(scenarios));
  expect(Object.keys(recorded.random)).toEqual(seeds.map(String));
});

for (const [name, scenario] of Object.entries(scenarios))
  linux(
    `as the program: ${name}`,
    async () => {
      const seen = await play(async (port) => {
        await writeMcpFiles(pinnedVersion, program(), { port });
        return [launcher(), "mcp"];
      }, scenario);
      expect(seen.transcript as unknown).toEqual(
        recorded.exchanges[name as keyof typeof recorded.exchanges] as unknown,
      );
      expect(new Set(seen.secrets)).toEqual(new Set([`Bearer ${token}`]));
      expect(seen.stderr).not.toContain(token);
    },
    30_000,
  );

for (const seed of seeds)
  linux(
    `as the program: random session ${seed}`,
    async () => {
      const seen = await play(
        async (port) => {
          await writeMcpFiles(pinnedVersion, program(), { port });
          return [launcher(), "mcp"];
        },
        randomSession(seed),
        true,
      );
      expect(digest(seen.transcript)).toBe(recorded.random[`${seed}`]);
    },
    60_000,
  );

/** A daemon, its record and one run of the launcher. */
async function world() {
  const home = await mkdtemp(join(tmpdir(), "executor-mcp-"));
  const data = join(home, "data");
  const daemon = scriptedDaemon();
  await writeRecord(data, daemon.port);
  await writeMcpFiles(pinnedVersion, program(), { port: daemon.port });
  const start = (args: readonly string[], env: Record<string, string> = {}) =>
    startHarness([launcher(), ...args], {
      cwd: home,
      env: {
        PATH: "/usr/bin:/bin",
        HOME: home,
        EXECUTOR_DATA_DIR: data,
        EXECUTOR_DISABLE_ANALYTICS: "1",
        EXECUTOR_DISABLE_UPDATE_CHECK: "1",
        ...env,
      },
    });
  return {
    home,
    data,
    daemon,
    start,
    /** Which of the two answered, with stdin whole. */
    async ran(args: readonly string[], env: Record<string, string> = {}) {
      const child = Bun.spawn([launcher(), ...args], {
        cwd: home,
        env: {
          PATH: "/usr/bin:/bin",
          HOME: home,
          EXECUTOR_DATA_DIR: data,
          ...env,
        },
        stdin: new Blob(['{"jsonrpc":"2.0","id":1,"method":"initialize"}\n']),
        stdout: "pipe",
        stderr: "pipe",
      });
      const out = await new Response(child.stdout).text();
      await child.exited;
      return out ===
        `program:${args.join(" ")}:{"jsonrpc":"2.0","id":1,"method":"initialize"}\n`
        ? "program"
        : out.startsWith("program:")
          ? `unexpected: ${out}`
          : "bridge";
    },
    async close() {
      daemon.stop();
      await rm(home, { recursive: true, force: true });
    },
  };
}

linux(
  "only exactly `mcp` with a plain environment uses the bridge; anything else is the program's, with its arguments and stdin untouched",
  async () => {
    const w = await world();
    try {
      expect(await w.ran(["mcp"])).toBe("bridge");
      const asked = w.daemon.http.length;
      for (const args of [
        [],
        ["mcp", "--elicitation-mode", "browser"],
        ["mcp", ""],
        ["--version"],
        ["call", "it's", "a b"],
      ])
        expect(await w.ran(args)).toBe("program");
      expect(w.daemon.http.length).toBe(asked);
      for (const env of [
        { EXECUTOR_SCOPE_DIR: w.home },
        { EXECUTOR_SENTRY_DSN: "x" },
        // The switch: a name the program does not know either.
        { EXECUTOR_MCP_BRIDGE: "off" },
        { HTTP_PROXY: "http://127.0.0.1:9" },
        { all_proxy: "http://127.0.0.1:9" },
        { BUN_OPTIONS: "--smol" },
        { EXECUTOR_DATA_DIR: join(w.home, "elsewhere") },
      ])
        expect([env, await w.ran(["mcp"], env)]).toEqual([env, "program"]);
      // A project's own .env, which the program would read.
      await writeFile(join(w.home, ".env"), "NAME=value\n");
      expect(await w.ran(["mcp"])).toBe("bridge");
      await writeFile(join(w.home, ".env.local"), "EXECUTOR_DATA_DIR=/x\n");
      expect(await w.ran(["mcp"])).toBe("program");
      expect(
        w.daemon.secrets.every((value) => value === `Bearer ${token}`),
      ).toBe(true);
    } finally {
      await w.close();
    }
  },
  60_000,
);

linux(
  "a daemon that is stopped, unhealthy, of another version or not described exactly as the pinned one is the program's, and is never shown the credential",
  async () => {
    const w = await world();
    try {
      const changes: Record<string, Parameters<typeof writeRecord>[2]> = {
        "another version": (r) => {
          r.owner.version = "1.6.9";
        },
        "a desktop's": (r) => {
          r.kind = "desktop-sidecar";
        },
        "a later record": (r) => {
          r.version = 2;
        },
        "another host": (r) => {
          r.connection.origin = `http://192.0.2.1:${w.daemon.port}`;
        },
        "a host that begins alike": (r) => {
          r.connection.origin = `http://localhost:${w.daemon.port}@192.0.2.1`;
        },
        "another port": (r) => {
          r.connection.origin = "http://localhost:9";
        },
        "another scheme": (r) => {
          r.connection.origin = `https://localhost:${w.daemon.port}`;
        },
        "more headers": (r) => {
          r.connection.headers = {};
        },
        "another credential": (r) => {
          r.connection.auth = { kind: "basic", password: token };
        },
        "no credential": (r) => {
          r.connection.auth = undefined;
        },
        "a credential of two lines": (r) => {
          r.connection.auth = { kind: "bearer", token: "a\r\nb" };
        },
      };
      for (const [name, change] of Object.entries(changes)) {
        await writeRecord(w.data, w.daemon.port, change);
        expect([name, await w.ran(["mcp"])]).toEqual([name, "program"]);
      }
      await writeRecord(w.data, w.daemon.port, undefined, 0o644);
      expect(await w.ran(["mcp"])).toBe("program");
      await writeFile(join(w.data, "server-control", "server.json"), "{");
      expect(await w.ran(["mcp"])).toBe("program");
      await writeRecord(w.data, w.daemon.port);
      w.daemon.setHealth("starting");
      expect(await w.ran(["mcp"])).toBe("program");
      w.daemon.stop();
      expect(await w.ran(["mcp"])).toBe("program");
      expect(w.daemon.secrets).toEqual([]);
    } finally {
      await w.close();
    }
  },
  60_000,
);

linux(
  "without the bridge, or with one that does not run, it is the program",
  async () => {
    const w = await world();
    const bridge = join(root, "bin", "lazurio-mcp-bridge.ts");
    try {
      for (const text of ["syntax error (", "process.exit(0);", ""]) {
        await writeFile(bridge, text);
        expect(await w.ran(["mcp"])).toBe("program");
      }
      await rm(bridge);
      expect(await w.ran(["mcp"])).toBe("program");
    } finally {
      await w.close();
    }
  },
  30_000,
);

linux(
  "a daemon that goes between the question and the start leaves the session to the program",
  async () => {
    const w = await world();
    try {
      const record = join(w.data, "server-control", "server.json");
      expect(await w.ran(["mcp"], { GONE: record })).toBe("program");
      expect(w.daemon.http).toEqual([{ health: true, credential: false }]);
    } finally {
      await w.close();
    }
  },
  20_000,
);

linux(
  "a harness that reads slowly gets every answer after stdin ended; a signal does not wait for it",
  async () => {
    const w = await world();
    try {
      for (const signal of [false, true]) {
        const h = w.start(["mcp"]);
        await h.ask(0, "initialize", {});
        h.child.stdout.pause();
        h.send({ id: 1, method: "test/large" });
        h.send({ id: 2, method: "test/large" });
        await Bun.sleep(1000);
        if (signal) {
          h.child.kill("SIGTERM");
          // `close` waits for the pipe, `exit` for the process only.
          const code = await new Promise((done) => h.child.once("exit", done));
          expect(code).toBe(130);
          h.child.stdout.destroy();
        } else {
          h.child.stdin.end();
          await Bun.sleep(2500);
          h.child.stdout.resume();
          expect(await h.exited).toBe(0);
          expect(h.stdout.map((message) => message.id).sort()).toEqual([
            0, 1, 2,
          ]);
        }
      }
    } finally {
      await w.close();
    }
  },
  40_000,
);

linux(
  "a started session outlives its files, its daemon's record and a closed stderr",
  async () => {
    const w = await world();
    try {
      const h = w.start(["mcp"]);
      await h.ask(0, "initialize", {});
      // As an update does: the version's directory goes, the record changes.
      await rm(launcher());
      await rm(join(root, "bin", "lazurio-mcp-bridge.ts"));
      await rm(join(w.data, "server-control"), { recursive: true });
      h.child.stderr.destroy();
      for (let step = 0; step < 3; step++) h.raw("not json\n");
      await h.ask(1, "test/progress");
      await h.ask(2, "test/large");
      h.child.stdin.end();
      expect(await h.exited).toBe(0);
    } finally {
      await w.close();
    }
  },
  20_000,
);

linux(
  "the credential goes to the pinned address only: a redirect is not followed",
  async () => {
    const w = await world();
    let elsewhere = 0;
    const other = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        elsewhere++;
        return new Response("ok");
      },
    });
    const redirecting = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        new URL(request.url).pathname === "/api/health"
          ? new Response("ok")
          : Response.redirect(`http://127.0.0.1:${other.port}/mcp`, 307),
    });
    try {
      const port = Number(redirecting.port);
      await writeRecord(w.data, port);
      await writeMcpFiles(pinnedVersion, program(), { port });
      const h = w.start(["mcp"]);
      h.send({ id: 1, method: "initialize" });
      expect(await h.exited).toBe(0);
      expect(h.stderr()).toContain("failed to send to daemon");
      expect(elsewhere).toBe(0);
    } finally {
      redirecting.stop(true);
      other.stop(true);
      await w.close();
    }
  },
  20_000,
);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

linux(
  "one process, whose arguments hold no credential, and which goes when its harness is killed",
  async () => {
    const w = await world();
    try {
      // A harness of its own process, so that it can be killed.
      const harness = Bun.spawn(
        [
          process.execPath,
          "-e",
          `const c = require("node:child_process").spawn(process.argv[1], ["mcp"], { stdio: ["pipe", "pipe", "ignore"] });
c.stdout.once("data", () => console.log(c.pid));
c.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize"}\\n');`,
          launcher(),
        ],
        {
          cwd: w.home,
          env: {
            PATH: "/usr/bin:/bin",
            HOME: w.home,
            EXECUTOR_DATA_DIR: w.data,
          },
          stdout: "pipe",
        },
      );
      const { value } = await harness.stdout.getReader().read();
      const pid = Number(new TextDecoder().decode(value));
      // The launcher became the bridge: no shell stays beside it.
      const line = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0");
      expect(line).toContain("run");
      expect(line.join(" ")).not.toContain(token);
      expect(
        (await readFile(`/proc/${pid}/task/${pid}/children`, "utf8")).trim(),
      ).toBe("");
      harness.kill("SIGKILL");
      await harness.exited;
      for (let step = 0; step < 100 && alive(pid); step++) await Bun.sleep(50);
      expect(alive(pid)).toBe(false);
    } finally {
      await w.close();
    }
  },
  20_000,
);

linux("the launcher's text survives any path", async () => {
  const text = mcpLauncherText("1.6.10", "/a 'b'/$c/executor");
  const file = join(root, "syntax.sh");
  await writeFile(file, text);
  expect(await Bun.spawn(["sh", "-n", file]).exited).toBe(0);
  expect(text).toContain(`program='/a '\\''b'\\''/$c/executor'`);
});
