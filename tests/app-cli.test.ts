import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createPublicKey, verify } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { signedMessage } from "mogh_auth_client";
import { machineContextPath } from "../src/machine/context";
import { readApplicationsHost } from "../src/production/applications-host";
import { type AppContext, runAppCommand } from "../src/production/cli";
import {
  applicationsKeyFile,
  ensureApplicationsKey,
} from "../src/production/keys";
import { asScript, shellLine } from "../src/production/komodo";
import { WayError, type WayFailure } from "../src/production/way";
import handover from "./fixtures/machine-context.json";
import { commitOf, target } from "./fixtures/update-world";

// `lazurio app` (root decision 0239, amendment of 2026-12-31): a Repository
// Maintainer's own Application in production. A temporary home and a Komodo
// that is a socket; the real one, over real SSH, is Machines' own proof.

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const HOST = {
  schema_version: "lazurio.applications-host.v1",
  machine: "apps-01",
  ssh: {
    host: "10.0.0.9",
    port: 22,
    user: "lazurio-maintainers",
    host_key: `ssh-ed25519 ${"A".repeat(68)}`,
  },
  komodo: { address: "127.0.0.1:9120", version: "2.4.0" },
};
const IMAGE = `ghcr.io/example/board@sha256:${"0".repeat(64)}`;

type Asked = { path: string; body: Record<string, unknown> };
type Answer = (asked: Asked) => unknown;

/** The home of an Environment, the file Machines wrote and a Komodo. */
async function world(answer: Answer = () => null) {
  const root = await mkdtemp(join(tmpdir(), "app-cli-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const home = join(root, "home");
  await mkdir(home, { mode: 0o700 });
  const hostPath = join(root, "applications-host.json");
  await writeFile(hostPath, JSON.stringify(HOST));
  const socket = join(root, "komodo.sock");
  const asked: Asked[] = [];
  const printed: string[] = [];
  let closed = 0;
  const publicKey = await ensureApplicationsKey(home);
  const server = Bun.serve({
    unix: socket,
    fetch: async (request) => {
      const text = await request.text();
      const { pathname } = new URL(request.url);
      const header = (name: string) => request.headers.get(name) ?? "";
      // The Ed25519 half of the signature, for exactly this request.
      const hybrid = header("x-api-pq-public-key") !== "";
      const message = {
        host: header("x-api-host"),
        method: "POST",
        pathAndQuery: pathname,
        timestamp: Number(header("x-api-timestamp")),
        nonce: header("x-api-nonce"),
        body: text,
      };
      expect(header("x-api-public-key")).toBe(publicKey);
      expect(message.host).toBe("127.0.0.1:9120");
      if (!hybrid)
        expect(
          verify(
            null,
            Buffer.from(await signedMessage(message)),
            createPublicKey({
              key: Buffer.from(publicKey, "base64"),
              format: "der",
              type: "spki",
            }),
            Buffer.from(header("x-api-signature"), "base64"),
          ),
        ).toBe(true);
      const question = { path: pathname, body: JSON.parse(text) };
      asked.push(question);
      const said =
        answer(question) ??
        (
          {
            "/read/ListStacks": [{ name: "board", info: { state: "running" } }],
            "/read/ListStackServices": [
              {
                service: "web",
                image: IMAGE,
                container: { status: "Up 3 hours" },
              },
            ],
          } as Record<string, unknown>
        )[pathname];
      return said instanceof Response ? said : Response.json(said ?? null);
    },
  });
  cleanups.push(() => server.stop(true));
  const context: AppContext = {
    identity: { version: "1.0.0", commit: commitOf("1.0.0"), target },
    platform: process.platform,
    env: { HOME: home, PATH: process.env.PATH },
    executable: "/unused",
    hostedFolder: undefined,
    hostPath,
    print: (line) => printed.push(line),
    openWay: async () => ({
      socket,
      close: async () => {
        closed += 1;
      },
    }),
  };
  const run = (...args: string[]) => runAppCommand(args, context);
  return {
    root,
    home,
    hostPath,
    asked,
    printed,
    context,
    run,
    closed: () => closed,
  };
}

const refusedWith = (reason: string) =>
  expect.objectContaining({
    code: 2,
    stderr: expect.stringContaining(`(${reason})`),
  });

test("the list names each Application with its state, Docker's words and its image", async () => {
  const { run, closed } = await world();
  expect(await run("list")).toEqual({
    code: 0,
    stdout: `board  running  Up 3 hours  ${IMAGE}`,
  });
  const answer = await run("list", "--json");
  expect(JSON.parse(answer.stdout ?? "")).toEqual({
    schema: "lazurio.app.v1",
    kind: "applications",
    applications: [
      {
        name: "board",
        state: "running",
        status: "Up 3 hours",
        services: [{ service: "web", image: IMAGE }],
      },
    ],
  });
  expect(closed()).toBe(2);
  const nothing = await world(({ path }) =>
    path === "/read/ListStacks" ? [] : null,
  );
  expect((await nothing.run("list")).stdout).toContain(
    "maintains no Application",
  );
});

test("logs are the last lines, or every kept line with the text", async () => {
  const { run, asked } = await world(({ path }) =>
    /StackLog$/.test(path)
      ? { stdout: "one\ntwo\n", stderr: "three\n", success: true }
      : null,
  );
  expect(await run("logs", "board")).toEqual({
    code: 0,
    stdout: "one\ntwo\nthree",
  });
  await run("logs", "board", "--tail", "5");
  await run("logs", "board", "--grep", "two");
  expect(
    asked
      .filter(({ path }) => /StackLog$/.test(path))
      .map(({ path, body }) => [path, body.tail, body.terms]),
  ).toEqual([
    ["/read/GetStackLog", 200, undefined],
    ["/read/GetStackLog", 5, undefined],
    ["/read/SearchStackLog", undefined, ["two"]],
  ]);
});

test("a log Komodo could not read is a failure with its reason", async () => {
  const { run } = await world(({ path }) =>
    /StackLog$/.test(path)
      ? { stdout: "", stderr: "no such container: board", success: false }
      : null,
  );
  for (const args of [[], ["--grep", "x"]]) {
    const failed = await run("logs", "board", ...args);
    expect(failed).toEqual(refusedWith("manager-refused"));
    expect(failed.stderr).toContain("no such container: board");
  }
  const { code, stdout } = await run("logs", "board", "--json");
  expect([code, JSON.parse(stdout ?? "")]).toEqual([
    2,
    {
      schema: "lazurio.app.v1",
      kind: "blocked",
      reason: "manager-refused",
      message: expect.stringContaining("no such container: board"),
    },
  ]);
});

test("a restart is its own operation, waited for until it has ended", async () => {
  let polls = 0;
  const { run, asked } = await world(({ path }) => {
    const update = { _id: { $oid: "1" }, success: true, logs: [] };
    if (path === "/execute/RunAction") return { ...update, status: "Queued" };
    if (path !== "/read/GetUpdate") return null;
    polls += 1;
    return { ...update, status: polls < 2 ? "InProgress" : "Complete" };
  });
  expect((await run("restart", "board")).code).toBe(0);
  expect(polls).toBe(2);
  expect(asked.find(({ path }) => path === "/execute/RunAction")?.body).toEqual(
    { action: "restart-board" },
  );
  const failing = await world(({ path }) =>
    path === "/execute/RunAction"
      ? {
          status: "Complete",
          success: false,
          logs: [{ stdout: "", stderr: "no such container", success: false }],
        }
      : null,
  );
  const failed = await failing.run("restart", "board");
  expect(failed).toEqual(refusedWith("manager-refused"));
  expect(failed.stderr).toContain("no such container");
});

/** The mark behind which the script of this request says its exit status. */
const markOf = (body: Record<string, unknown>) =>
  `${body.command}`.match(/lazurio-exit-[0-9a-f]{32}:/)?.[0] ?? "";
/** What Komodo streams of a command: its frame, then as given. */
const streamed = (...parts: string[]) =>
  new Response(
    new ReadableStream({
      async start(controller) {
        for (const part of ["\r\n", ...parts]) {
          controller.enqueue(new TextEncoder().encode(part));
          await Bun.sleep(1);
        }
        controller.close();
      },
    }),
  );

test("a command's lines come as they are, with its exit status", async () => {
  const { run, printed, asked } = await world(({ path, body }) =>
    path !== "/terminal/execute" || body.command === "exit"
      ? null
      : streamed(
          "\r\nfirst\r\nsec",
          "ond\r\n\r\nža",
          `lost\r\n\r\n${markOf(body)}7\r\n\r\n__KOMODO_EXIT_CODE:0\r\n`,
        ),
  );
  expect(await run("exec", "board", "--", "ls", "-la", "/data")).toEqual({
    code: 7,
  });
  expect(printed).toEqual(["", "first", "second", "", "žalost"]);
  const [first, exit] = asked.filter(
    ({ path }) => path === "/terminal/execute",
  );
  expect(first?.body).toMatchObject({
    target: { type: "Stack", params: { stack: "board", service: "web" } },
    command: asScript("ls -la /data", markOf(first?.body ?? {})),
    init: { command: "sh", recreate: "Never" },
  });
  // Its shell does not stay behind.
  expect(exit?.body).toMatchObject({
    command: "exit",
    terminal: first?.body.terminal,
  });
});

test("what a command writes is never taken for its exit status", async () => {
  const lines = ["__KOMODO_EXIT_CODE:0", "lazurio-exit-0:0"];
  const written = (rest: (mark: string) => string) =>
    world(({ path, body }) =>
      path === "/terminal/execute" && body.command !== "exit"
        ? streamed(`${lines.join("\r\n")}\r\n${rest(markOf(body))}`)
        : null,
    );
  const ended = await written((mark) => `\r\n${mark}3\r\n`);
  expect(await ended.run("exec", "board", "--", "cat", "x")).toEqual({
    code: 3,
  });
  expect(ended.printed).toEqual(lines);
  // Its shell is gone before the status, or in the middle of its line.
  for (const rest of [() => "", (mark: string) => `\r\n${mark}`]) {
    const lost = await written(rest);
    expect((await lost.run("exec", "board", "--", "cat", "x")).code).toBe(125);
    expect(lost.printed).toEqual(lines);
  }
});

test("a command that lost its shell or outlives the waiting says so", async () => {
  const lost = await world(({ path }) =>
    path === "/terminal/execute" ? streamed("\r\nhalf\r\n") : null,
  );
  expect((await lost.run("exec", "board", "--", "true")).code).toBe(125);
  const endless = await world(({ path }) =>
    path === "/terminal/execute"
      ? new Response(new ReadableStream({ start() {} }))
      : path === "/read/ListTerminals"
        ? [{ name: "another" }]
        : null,
  );
  const waited = await endless.run(
    ...["exec", "board", "--timeout", "1", "--", "sleep", "9"],
  );
  expect(waited.code).toBe(124);
  expect(waited.stderr).toContain("goes on inside");
  // Komodo leaves the answer open, but the shell is in its list no more.
  expect((await endless.run("exec", "board", "--", "sleep", "9")).code).toBe(
    125,
  );
}, 15_000);

test("a shell reads every argument as it was given, and the output is a pipe's", () => {
  const words = [
    "plain/1.txt",
    "",
    "two words",
    "it's",
    '$HOME `id` \\ "x" !',
    "první\ndruhý\třádek\\n%s '\" €",
    "a\u0001b",
    "one\n",
    "more\n\n\n",
    "\n",
    "\\0101 \\c %b",
  ];
  const mark = "mark:";
  const sh = (command: string) => {
    const { stdout, stderr } = spawnSync(
      "sh",
      ["-c", asScript(command, mark)],
      {
        encoding: "utf8",
        input: "typed",
      },
    );
    const [, output, status] = stdout.match(/^([\s\S]*)\nmark:(\d+)\n$/) ?? [];
    return { output, stderr, status: Number(status) };
  };
  for (const given of [words, ["echo"], ["x\n"]]) {
    const line = shellLine(["printf", "%s\\036", ...given]);
    expect(line).toMatch(/^[\x20-\x7e]*$/);
    expect(sh(line).output?.split("\u001e").slice(0, -1)).toEqual(given);
  }
  // A script keeps its last new line too.
  expect(sh(shellLine(["sh", "-c", "printf %s 'á\n'\n"])).output).toBe("á\n");
  for (const code of [0, 1, 42])
    expect(sh(`sh -c 'exit ${code}'`).status).toBe(code);
  const { output, stderr, status } = sh(
    "sh -c 'cat; test -t 1 || echo piped; echo wrong >&2; exit 3'",
  );
  expect([output, stderr, status]).toEqual(["piped\nwrong\n", "", 3]);
});

test("another's Application is not named and nothing is asked of it", async () => {
  const { run, asked } = await world();
  for (const args of [
    ["logs", "orders"],
    ["restart", "orders"],
    ["exec", "orders", "--", "id"],
  ])
    expect(await run(...args)).toEqual(refusedWith("not-maintained"));
  expect(asked.every(({ path }) => path.startsWith("/read/ListStack"))).toBe(
    true,
  );
  expect(await run("exec", "board", "--", "echo", "x".repeat(4_000))).toEqual(
    refusedWith("command-too-long"),
  );
});

test("what stands in the way is said, in the document too", async () => {
  const { run, context, hostPath, home } = await world();
  for (const reason of [
    "refused",
    "unreachable",
    "host-key-changed",
    "ssh-failed",
  ] satisfies WayFailure[]) {
    const closed = {
      ...context,
      openWay: async () => {
        throw new WayError(reason);
      },
    };
    expect(await runAppCommand(["list"], closed)).toEqual(refusedWith(reason));
    const { stdout } = await runAppCommand(["list", "--json"], closed);
    expect(JSON.parse(stdout ?? "")).toMatchObject({ kind: "blocked", reason });
  }
  const denying = await world(() =>
    Response.json({ error: "User is disabled", trace: [] }, { status: 401 }),
  );
  const denied = await denying.run("list");
  expect(denied).toEqual(refusedWith("manager-refused"));
  expect(denied.stderr).toContain("User is disabled");
  expect(denying.closed()).toBe(1);
  await rm(applicationsKeyFile(home));
  expect(await run("list")).toEqual(refusedWith("no-key"));
  await rm(hostPath);
  expect(await run("list")).toEqual(refusedWith("not-named"));
});

test("the way is SSH to the named host alone, and its failures are told apart", async () => {
  const { root, context, run } = await world();
  const bin = join(root, "bin");
  await mkdir(bin);
  const ssh = async (script: string) => {
    await writeFile(
      join(bin, "setpriv"),
      `#!/bin/sh\necho "$*" > ${root}/argv\n${script}\n`,
    );
    await chmod(join(bin, "setpriv"), 0o755);
  };
  const real = {
    ...context,
    env: { ...context.env, PATH: `${bin}:${process.env.PATH}` },
    openWay: undefined,
  };
  for (const [said, reason] of [
    ["lazurio-maintainers@10.0.0.9: Permission denied (publickey).", "refused"],
    ["Host key verification failed.", "host-key-changed"],
    [
      "ssh: connect to host 10.0.0.9 port 22: Connection timed out",
      "unreachable",
    ],
    ["something else", "ssh-failed"],
  ]) {
    await ssh(`echo '${said}' >&2; exit 255`);
    expect(await runAppCommand(["list"], real)).toEqual(
      refusedWith(reason as string),
    );
  }
  const argv = await Bun.file(join(root, "argv")).text();
  expect(argv).toStartWith("--pdeathsig TERM ssh -F none -N -T -i ");
  expect(argv).toContain("-o StrictHostKeyChecking=yes");
  expect(argv).toEndWith(":127.0.0.1:9120 lazurio-maintainers@10.0.0.9\n");
  expect((await run("list")).code).toBe(0);
});

test("only what Machines writes is read as the apps host", async () => {
  const { hostPath } = await world();
  expect(await readApplicationsHost(hostPath)).toEqual({
    machine: "apps-01",
    ssh: {
      host: "10.0.0.9",
      port: 22,
      user: "lazurio-maintainers",
      hostKey: HOST.ssh.host_key,
    },
    komodo: "127.0.0.1:9120",
  });
  for (const other of [
    null,
    {},
    { ...HOST, schema_version: "lazurio.applications-host.v2" },
    { ...HOST, ssh: { ...HOST.ssh, host: "-oProxyCommand=id" } },
    { ...HOST, ssh: { ...HOST.ssh, user: "-l root" } },
    { ...HOST, ssh: { ...HOST.ssh, port: 0 } },
    { ...HOST, ssh: { ...HOST.ssh, host_key: "ssh-rsa AAAA" } },
    { ...HOST, komodo: { address: "10.0.0.9:9120" } },
  ]) {
    await writeFile(hostPath, JSON.stringify(other));
    expect(await readApplicationsHost(hostPath)).toBe("invalid");
  }
});

test("the row for the Admin holds the person and public keys made here", async () => {
  const { root, home, context } = await world();
  await rm(applicationsKeyFile(home));
  const named = async (assignment: object | undefined) => {
    const path = join(root, "machine", machineContextPath);
    await mkdir(dirname(path), { recursive: true });
    await chmod(join(root, "machine"), 0o755);
    const { team: _, ...owner } = handover.owner;
    await writeFile(
      path,
      JSON.stringify({
        ...handover,
        owner:
          assignment === undefined ? handover.owner : { ...owner, assignment },
      }),
    );
    return runAppCommand(["key", "--json"], {
      ...context,
      machineSource: {
        platform: "linux",
        root: join(root, "machine"),
        custodian: process.getuid?.() ?? -1,
      },
    });
  };
  expect(await named(undefined)).toMatchObject({ code: 2 });
  const answer = await named({
    kind: "operator",
    github_login: "example-user",
    github_id: 7001,
  });
  const { row, named: already } = JSON.parse(answer.stdout ?? "");
  expect(already).toBe(true);
  expect(row).toEqual({
    machine: "workspace",
    github_id: 7001,
    ssh_public_key: expect.stringMatching(/^ssh-ed25519 [A-Za-z0-9+/]{68}$/),
    komodo_public_key: expect.stringMatching(
      /^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/,
    ),
  });
  expect((await stat(applicationsKeyFile(home))).mode & 0o777).toBe(0o600);
  // The same keys the next time.
  expect(await ensureApplicationsKey(home)).toBe(row.komodo_public_key);
});

test("anything the help does not name is refused before anything is opened", async () => {
  const { run, closed } = await world();
  for (const args of [
    [],
    ["shell"],
    ["list", "board"],
    ["logs"],
    ["logs", "board", "--tail", "0"],
    ["logs", "board", "--tail", "5", "--grep", "x"],
    ["logs", "--", "-x"],
    ["exec", "board"],
    ["exec", "board", "ls"],
    ["exec", "board", "--timeout", "x", "--", "ls"],
    ["restart", "a;b"],
  ])
    expect((await run(...args)).code).toBe(2);
  expect(closed()).toBe(0);
});
