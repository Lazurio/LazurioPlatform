import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// MCP exchanges to compare `executor mcp` of the pinned program with the
// bridge that stands in for it (decision F44, addendum of 2026-12-27): a
// daemon of our own that answers by script, a harness of our own that talks
// to the command over stdio, and a transcript of what each side saw. The
// program's own transcripts are recorded in `executor-mcp-recorded.json` by
// `executor-mcp-record.ts`.

type Json = Record<string, unknown>;

/** Invented; only its presence is recorded. */
export const token = "canary-token-0123456789abcdef";
export const pinnedVersion = "1.6.10";

export type Transcript = Readonly<{
  /** What the harness read from stdout, in order. */
  stdout: readonly unknown[];
  /** What the daemon was asked, in order. */
  http: readonly Json[];
  exit: number | string | null;
}>;

const encoder = new TextEncoder();
const event = (message: unknown) =>
  `event: message\ndata: ${JSON.stringify(message)}\n\n`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Numbers in [0, 1) that depend only on the seed (mulberry32). */
export function dice(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Text of about `size` characters with everything that is awkward to cut. */
function words(seed: number, size: number): string {
  const next = dice(seed);
  const parts = [
    "a",
    "ž",
    "🐎",
    "\n",
    "\r\n",
    '"',
    "\\",
    "\u2028",
    "data: ",
    "\0",
  ];
  let text = "";
  for (let at = 0; at < Math.min(size, 500); at++)
    text += parts[Math.floor(next() * parts.length)];
  return text.repeat(Math.max(1, Math.ceil(size / 500)));
}

/** The bytes in at most some twenty pieces, cut at random places. */
function cut(seed: number, bytes: Uint8Array): Uint8Array[] {
  const next = dice(seed + 1);
  const places = Array.from({ length: Math.floor(next() * 20) }, () =>
    Math.floor(next() * bytes.length),
  ).sort((a, b) => a - b);
  return [0, ...places]
    .map((from, index) => bytes.slice(from, places[index] ?? bytes.length))
    .filter((piece) => piece.length > 0);
}

/** The scripted daemon: what it answers depends only on the method asked. */
export function scriptedDaemon() {
  const http: Json[] = [];
  const secrets: string[] = [];
  const standing: ReadableStreamDefaultController<Uint8Array>[] = [];
  const waiting = new Map<unknown, (message: Json) => void>();
  const cancelled = new Set<string>();
  let sessionAlive = true;
  let health = "ok";
  let getsRefused = 0;
  const say = (
    write: (
      send: (text: string | Uint8Array) => void,
      end: (error?: Error) => void,
    ) => void | Promise<void>,
    headers: Record<string, string> = {},
  ) => {
    // The command may go at any moment; what is left is then for no one.
    let left = false;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          void write(
            (text) => {
              if (!left)
                controller.enqueue(
                  typeof text === "string" ? encoder.encode(text) : text,
                );
            },
            (error) => {
              if (left) return;
              if (error === undefined) controller.close();
              else controller.error(error);
            },
          );
        },
        cancel() {
          left = true;
        },
      }),
      { headers: { "content-type": "text/event-stream", ...headers } },
    );
  };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    maxRequestBodySize: 1 << 30,
    error: () => new Response("failed", { status: 500 }),
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/api/health") {
        http.push({
          health: true,
          credential: request.headers.has("authorization"),
        });
        return new Response(health);
      }
      const body = request.method === "POST" ? await request.text() : "";
      const message = (body === "" ? {} : JSON.parse(body)) as Json;
      const authorization = request.headers.get("authorization");
      if (authorization !== null) secrets.push(authorization);
      http.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        host: request.headers.get("host")?.replace(/:\d+$/, ":port"),
        authorized: authorization === `Bearer ${token}`,
        session: request.headers.get("mcp-session-id"),
        protocol: request.headers.get("mcp-protocol-version"),
        accept: request.headers.get("accept"),
        contentType: request.headers.get("content-type"),
        lastEventId: request.headers.get("last-event-id"),
        body: body.length > 10_000 ? { length: body.length } : message,
      });
      if (request.method === "GET") {
        const last = request.headers.get("last-event-id");
        if (last === "resume-7")
          return say((send, end) => {
            send(
              `id: resume-8\n${event({ jsonrpc: "2.0", id: "resumable", result: { replayed: true } })}`,
            );
            end();
          });
        if (getsRefused > 0) {
          getsRefused--;
          return new Response("later", { status: 503 });
        }
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              standing.push(controller);
              controller.enqueue(encoder.encode(": open\n\n"));
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      if (!sessionAlive)
        return Response.json(
          {
            jsonrpc: "2.0",
            error: { code: -32001, message: "Session not found" },
            id: null,
          },
          { status: 404 },
        );
      const { id, method } = message;
      const result = (value: Json) => ({ jsonrpc: "2.0", id, result: value });
      const push = (text: string) =>
        standing.at(-1)?.enqueue(encoder.encode(text));
      switch (method) {
        case "initialize":
          return say(
            (send, end) => {
              send(
                event(
                  result({
                    protocolVersion: "2025-06-18",
                    capabilities: {},
                    serverInfo: { name: "scripted", version: "1" },
                  }),
                ),
              );
              end();
            },
            { "mcp-session-id": "session-1" },
          );
        case "test/json":
          return Response.json(result({ as: "json" }));
        case "test/batch":
          return Response.json([
            {
              jsonrpc: "2.0",
              method: "notifications/message",
              params: { n: 1 },
            },
            result({ as: "batch" }),
          ]);
        case "test/progress":
          return say(async (send, end) => {
            for (let step = 1; step <= 3; step++) {
              send(
                event({
                  jsonrpc: "2.0",
                  method: "notifications/progress",
                  params: { progressToken: 5, progress: step },
                }),
              );
              await wait(20);
            }
            send(event(result({ done: true })));
            end();
          });
        case "test/framing":
          // Every line ending, comments, an event of another type, fields
          // without a space, data over several lines, a message cut inside a
          // character and one that is not JSON-RPC.
          return say(async (send, end) => {
            send(": keep-alive\r\n\r\n");
            send(
              `event: other\ndata: ${JSON.stringify(result({ wrong: true }))}\n\n`,
            );
            send(
              `data:${JSON.stringify({ jsonrpc: "2.0", method: "notifications/a" })}\r\r`,
            );
            send(
              'data: {"jsonrpc":"2.0",\r\ndata: "method":"notifications/b"}\r',
            );
            await wait(20);
            send("\n\r");
            await wait(20);
            send("\n");
            send(
              event({ jsonrpc: "2.0", method: "notifications/c", extra: 1 }),
            );
            send("data: not json\n\n");
            const bytes = encoder.encode(
              event(result({ text: "Příliš žluťoučký 🐎" })),
            );
            for (const byte of bytes) {
              send(new Uint8Array([byte]));
              if (byte > 127) await wait(1);
            }
            end();
          });
        case "test/elicit":
          return say((send, end) => {
            waiting.set("ask-1", (answer) => {
              send(event(result({ answered: answer.result as Json })));
              end();
            });
            send(
              event({
                jsonrpc: "2.0",
                id: "ask-1",
                method: "elicitation/create",
                params: {
                  message: "Allow?",
                  requestedSchema: { type: "object", properties: {} },
                },
              }),
            );
          });
        case "test/slow":
          return say((send, end) => {
            waiting.set(`cancel-${String(id)}`, () => {
              send(
                event({
                  jsonrpc: "2.0",
                  id,
                  error: {
                    code: -32800,
                    message: "cancelled",
                    data: { by: "client" },
                  },
                }),
              );
              end();
            });
            // The cancellation may overtake the call.
            if (cancelled.has(String(id)))
              waiting.get(`cancel-${String(id)}`)?.(message);
          });
        case "test/cut": {
          // The answer says what arrived, in pieces cut anywhere.
          const { seed, size, progress, text } = message.params as {
            seed: number;
            size: number;
            progress: number;
            text: string;
          };
          const answer = result({
            got: String(Bun.hash(text)),
            text: words(seed, size),
          });
          return say(async (send, end) => {
            const events = Array.from({ length: progress }, (_, step) =>
              event({
                jsonrpc: "2.0",
                method: "notifications/progress",
                params: { progressToken: id, progress: step },
              }),
            );
            for (const piece of cut(
              seed,
              encoder.encode(`${events.join("")}${event(answer)}`),
            )) {
              send(piece);
              await wait(0);
            }
            end();
          });
        }
        case "test/never":
          return say(() => undefined);
        case "test/notify":
          push(
            event({
              jsonrpc: "2.0",
              method: "notifications/tools/list_changed",
            }),
          );
          push(event({ jsonrpc: "2.0", id: 900, method: "roots/list" }));
          await wait(50);
          return Response.json(result({ notified: true }));
        case "test/drop-standing":
          if ((message.params as Json | undefined)?.refuse === true)
            getsRefused = 1;
          standing.pop()?.close();
          return Response.json(result({ dropped: true }));
        case "test/drop-answer":
          return say((send, end) => {
            send(event({ jsonrpc: "2.0", method: "notifications/before" }));
            setTimeout(() => end(new Error("gone")), 50);
          });
        case "test/resume":
          return say((send, end) => {
            send("retry: 30\nid: resume-7\ndata:\n\n");
            setTimeout(end, 20);
          });
        case "test/large":
          return say((send, end) => {
            const text = event(result({ text: "ž".repeat(4 << 20) }));
            for (let at = 0; at < text.length; at += 65_536)
              send(text.slice(at, at + 65_536));
            end();
          });
        case "test/error":
          return Response.json({
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: "Method not found" },
          });
        case "test/plain":
          return new Response("hello", {
            headers: { "content-type": "text/plain" },
          });
        case "test/500":
          return new Response("broken", { status: 500 });
        case "test/expire":
          sessionAlive = false;
          return Response.json(result({ expired: true }));
        case "notifications/cancelled":
          cancelled.add(String((message.params as Json).requestId));
          waiting.get(`cancel-${String((message.params as Json).requestId)}`)?.(
            message,
          );
          return new Response(null, { status: 202 });
        default:
          if (method === undefined) waiting.get(id)?.(message);
          return id !== undefined && method !== undefined
            ? say((send, end) => {
                send(event(result({ method, params: message.params ?? null })));
                end();
              })
            : new Response(null, { status: 202 });
      }
    },
  });
  return {
    port: Number(server.port),
    http,
    secrets,
    standing,
    setHealth: (value: string) => {
      health = value;
    },
    stop: () => server.stop(true),
  };
}

/** The record `executor mcp` finds the daemon by, in a private data
 * directory. */
export async function writeRecord(
  data: string,
  port: number,
  change: (record: Json & { connection: Json; owner: Json }) => void = () =>
    undefined,
  mode = 0o600,
) {
  const origin = `http://localhost:${port}`;
  const record = {
    version: 1,
    kind: "cli-daemon",
    pid: process.pid,
    startedAt: "2026-12-27T00:00:00.000Z",
    dataDir: data,
    scopeDir: data,
    connection: {
      kind: "http",
      key: `http:${origin}`,
      origin,
      apiBaseUrl: `${origin}/api`,
      displayName: "CLI daemon",
      auth: { kind: "bearer", token },
    } as Json,
    owner: {
      client: "cli",
      version: pinnedVersion,
      executablePath: "/nowhere/executor",
    } as Json,
  };
  change(record);
  const directory = join(data, "server-control");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, "server.json");
  await writeFile(file, JSON.stringify(record));
  await chmod(file, mode);
}

export type Harness = ReturnType<typeof startHarness>;

/** The command as an agent's harness runs it. */
export function startHarness(
  command: readonly string[],
  options: Readonly<{ cwd: string; env: Record<string, string> }>,
) {
  const child = spawn(command[0] as string, command.slice(1), {
    ...options,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stdout: Json[] = [];
  let stderr = "";
  let rest: Buffer[] = [];
  let changed = () => {};
  child.stdin.on("error", () => undefined);
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdout.on("data", (chunk: Buffer) => {
    let tail = chunk;
    for (;;) {
      const end = tail.indexOf(10);
      if (end === -1) break;
      stdout.push(
        JSON.parse(Buffer.concat([...rest, tail.subarray(0, end)]).toString()),
      );
      rest = [];
      tail = tail.subarray(end + 1);
    }
    rest.push(tail);
    changed();
  });
  const exited = new Promise<number | string | null>((resolve) =>
    child.on("close", (code, signal) => {
      resolve(code ?? signal);
      changed();
    }),
  );
  const until = async (found: () => boolean, ms = 15_000) => {
    const deadline = performance.now() + ms;
    while (!found()) {
      if (performance.now() > deadline)
        throw new Error(`nothing came: ${stderr.slice(0, 500)}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 20);
        changed = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  };
  return {
    child,
    stdout,
    stderr: () => stderr,
    exited,
    until,
    raw: (text: string) => child.stdin.write(text),
    send: (message: Json) =>
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`),
    /** The answer of a request, waited for. */
    async ask(id: string | number, method: string, params?: Json) {
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })}\n`,
      );
      await until(() =>
        stdout.some((message) => message.id === id && !("method" in message)),
      );
    },
  };
}

type Scenario = (
  harness: Harness,
  daemon: ReturnType<typeof scriptedDaemon>,
) => Promise<void>;

async function open(harness: Harness, daemon: { standing: unknown[] }) {
  await harness.ask(0, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: { elicitation: {} },
    clientInfo: { name: "test", version: "1" },
  });
  harness.send({ method: "notifications/initialized" });
  await harness.until(() => daemon.standing.length === 1);
}
const close = (harness: Harness) => {
  harness.child.stdin.end();
};

/** Every exchange; each ends with the command gone. */
export const scenarios: Readonly<Record<string, Scenario>> = {
  "a session: requests, JSON and streamed answers, an error": async (h, d) => {
    await open(h, d);
    await h.ask(1, "tools/list", {});
    await h.ask("two", "tools/call", {
      name: "execute",
      arguments: { code: "1" },
      _meta: { progressToken: 5 },
    });
    await h.ask(3, "test/json");
    await h.ask(4, "test/batch");
    await h.ask(5, "test/error");
    close(h);
  },
  "streaming: progress before the answer": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/progress");
    close(h);
  },
  "the event stream's framing": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/framing");
    close(h);
  },
  "the server's own notifications and requests": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/notify");
    await h.until(() => h.stdout.some((message) => message.id === 900));
    h.send({ id: 900, result: { roots: [] } });
    await h.ask(2, "tools/list");
    close(h);
  },
  "elicitation inside a call": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/elicit" });
    await h.until(() => h.stdout.some((message) => message.id === "ask-1"));
    h.send({
      id: "ask-1",
      result: { action: "accept", content: { yes: true } },
    });
    await h.until(() => h.stdout.some((message) => message.id === 1));
    close(h);
  },
  "cancelling a call": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/slow" });
    await h.until(() =>
      d.http.some(
        (entry) => (entry.body as Json | undefined)?.method === "test/slow",
      ),
    );
    h.send({
      method: "notifications/cancelled",
      params: { requestId: 1, reason: "user" },
    });
    await h.until(() => h.stdout.some((message) => message.id === 1));
    await h.ask(2, "tools/list");
    close(h);
  },
  "large payloads both ways": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/large", { code: "ř".repeat(4 << 20) });
    close(h);
  },
  "what is not JSON-RPC on stdin is dropped": async (h, d) => {
    await open(h, d);
    for (const line of [
      "",
      "not json",
      "null",
      '[{"jsonrpc":"2.0","id":1,"method":"a"}]',
      '{"jsonrpc":"1.0","id":1,"method":"a"}',
      '{"jsonrpc":"2.0","id":1.5,"method":"a"}',
      '{"jsonrpc":"2.0","id":9007199254740993,"method":"a"}',
      '{"jsonrpc":"2.0","id":null,"method":"a"}',
      '{"jsonrpc":"2.0","id":1,"method":"a","extra":1}',
      '{"jsonrpc":"2.0","id":1,"method":"a","params":[]}',
      '{"jsonrpc":"2.0","id":1,"method":"a","params":null}',
      '{"jsonrpc":"2.0","id":1,"method":"a","params":{"_meta":1}}',
      '{"jsonrpc":"2.0","id":1,"method":"a","params":{"_meta":{"progressToken":{}}}}',
      '{"jsonrpc":"2.0","id":1,"method":"a","params":{"_meta":{"io.modelcontextprotocol/related-task":{}}}}',
      '{"jsonrpc":"2.0","id":1}',
      '{"jsonrpc":"2.0","id":1,"result":[]}',
      '{"jsonrpc":"2.0","id":1,"error":{"code":"x","message":"m"}}',
      '{"jsonrpc":"2.0","id":1,"result":{},"error":{"code":1,"message":"m"}}',
    ])
      h.raw(`${line}\n`);
    // And what is, in unusual clothes.
    h.raw('{"jsonrpc":"2.0","id":"crlf","method":"a"}\r\n');
    await h.until(() => h.stdout.some((message) => message.id === "crlf"));
    h.raw('{"jsonrpc":"2.0","id":7,"error":{"code":1,"message":"m"}}\n');
    await h.until(() =>
      d.http.some((entry) => (entry.body as Json | undefined)?.id === 7),
    );
    h.raw('{"jsonrpc":"2.0","id":"split","me');
    await wait(30);
    h.raw('thod":"b","params":{"_meta":{"progressToken":"t","x":1},"y":2}}\n');
    await h.until(() => h.stdout.some((message) => message.id === "split"));
    close(h);
  },
  "the standing stream drops, is refused once and comes back": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/drop-standing", { refuse: true });
    await h.until(() => d.standing.length === 1);
    await h.ask(2, "test/notify");
    await h.until(() => h.stdout.some((message) => message.id === 900));
    close(h);
  },
  "a stream with event ids is resumed": async (h, d) => {
    await open(h, d);
    h.send({ id: "resumable", method: "test/resume" });
    await h.until(() => h.stdout.some((message) => message.id === "resumable"));
    close(h);
  },
  "an answer that breaks off: the session goes on": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/drop-answer" });
    await h.until(() =>
      h.stdout.some((message) => message.method === "notifications/before"),
    );
    await wait(200);
    await h.ask(2, "tools/list");
    close(h);
  },
  "an expired session ends the command": async (h, d) => {
    await open(h, d);
    await h.ask(1, "test/expire");
    h.send({ id: 2, method: "tools/list" });
  },
  "a failing server ends the command": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/500" });
  },
  "an answer of another type ends the command": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/plain" });
  },
  "the daemon stops during a session": async (h, d) => {
    await open(h, d);
    d.stop();
    await wait(100);
    h.send({ id: 1, method: "tools/list" });
  },
  "stdin closes during a call": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/never" });
    await h.until(() =>
      d.http.some(
        (entry) => (entry.body as Json | undefined)?.method === "test/never",
      ),
    );
    close(h);
  },
  "SIGTERM during a call": async (h, d) => {
    await open(h, d);
    h.send({ id: 1, method: "test/never" });
    await h.until(() =>
      d.http.some(
        (entry) => (entry.body as Json | undefined)?.method === "test/never",
      ),
    );
    h.child.kill("SIGTERM");
  },
  "SIGINT at rest": async (h, d) => {
    await open(h, d);
    h.child.kill("SIGINT");
  },
};

export const seeds = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** A session made up from `seed`: up to 40 calls at once, small and large,
 * plain and streamed, some cancelled at a random moment, and the bytes of
 * stdin cut anywhere. */
export function randomSession(seed: number): Scenario {
  return async (h, d) => {
    await open(h, d);
    const next = dice(seed);
    const pick = (count: number) => Math.floor(next() * count);
    const size = () =>
      next() < 0.05
        ? 1_000_000 + pick(2_000_000)
        : pick(next() < 0.3 ? 200_000 : 300);
    const calls = 5 + pick(36);
    const lines: Json[] = [];
    for (let id = 1; id <= calls; id++) {
      const kind = pick(6);
      const at = pick(lines.length + 1);
      if (kind === 0) {
        lines.splice(at, 0, { id, method: "test/slow" });
        // Anywhere after it.
        lines.splice(at + 1 + pick(lines.length - at), 0, {
          method: "notifications/cancelled",
          params: { requestId: id },
        });
      } else if (kind === 1) lines.splice(at, 0, { id, method: "test/json" });
      else if (kind === 2) lines.splice(at, 0, { id, method: "test/error" });
      else {
        const own = pick(1 << 30);
        lines.splice(at, 0, {
          id,
          method: "test/cut",
          params: {
            seed: own,
            size: size(),
            progress: pick(6),
            text: words(own, size()),
          },
        });
        // A cancellation that comes to nothing: the answer is on its way.
        if (kind === 3)
          lines.splice(at + 1 + pick(lines.length - at), 0, {
            method: "notifications/cancelled",
            params: { requestId: id, reason: "late" },
          });
      }
    }
    const bytes = encoder.encode(
      lines
        .map((line) => `${JSON.stringify({ jsonrpc: "2.0", ...line })}\n`)
        .join(""),
    );
    for (const piece of cut(seed, bytes)) {
      h.child.stdin.write(piece);
      await wait(pick(8));
    }
    await h.until(
      () =>
        new Set(h.stdout.filter((m) => !("method" in m)).map((m) => m.id))
          .size ===
        calls + 1,
      40_000,
    );
    close(h);
  };
}

/** What a random session came to, without what no one promises: the order of
 * calls among themselves. The order inside each call stays. */
export function settled(transcript: Transcript) {
  const calls: Record<string, unknown[]> = {};
  for (const message of transcript.stdout as Json[]) {
    const params = message.params as Json | undefined;
    const call = String(message.id ?? params?.progressToken);
    calls[call] = [...(calls[call] ?? []), message];
  }
  return {
    calls,
    http: transcript.http.map((entry) => JSON.stringify(entry)).sort(),
    exit: transcript.exit,
  };
}
export const digest = (transcript: Transcript) =>
  new Bun.CryptoHasher("sha256")
    .update(JSON.stringify(settled(transcript)))
    .digest("hex");

/** A long text by its length, so a transcript stays readable. */
const shorten = (value: unknown): unknown =>
  typeof value === "string"
    ? value.length > 1000
      ? `${value.slice(0, 5)}… (${value.length})`
      : value
    : Array.isArray(value)
      ? value.map(shorten)
      : typeof value === "object" && value !== null
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, shorten(item)]),
          )
        : value;

/** One scenario with `command` in a private home; also what was written to
 * stderr and every credential the daemon was shown. */
export async function play(
  command: readonly string[] | ((port: number) => Promise<readonly string[]>),
  scenario: Scenario,
  whole = false,
) {
  const home = await mkdtemp(join(tmpdir(), "executor-mcp-"));
  const daemon = scriptedDaemon();
  try {
    await writeRecord(join(home, "data"), daemon.port);
    const harness = startHarness(
      typeof command === "function" ? await command(daemon.port) : command,
      {
        cwd: home,
        env: {
          PATH: "/usr/bin:/bin",
          HOME: home,
          EXECUTOR_DATA_DIR: join(home, "data"),
          EXECUTOR_DISABLE_ANALYTICS: "1",
          EXECUTOR_DISABLE_UPDATE_CHECK: "1",
          EXECUTOR_DISABLE_INTEGRATIONS_FETCH: "1",
        },
      },
    );
    let exit: number | string | null;
    try {
      await scenario(harness, daemon);
      exit = await Promise.race([
        harness.exited,
        wait(10_000).then(() => "still running"),
      ]);
    } finally {
      harness.child.kill("SIGKILL");
    }
    const transcript: Transcript = {
      stdout: whole ? harness.stdout : harness.stdout.map(shorten),
      http: daemon.http,
      exit,
    };
    return {
      transcript,
      stderr: harness.stderr(),
      secrets: daemon.secrets,
    };
  } finally {
    daemon.stop();
    await rm(home, { recursive: true, force: true });
  }
}
