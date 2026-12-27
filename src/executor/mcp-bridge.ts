import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// `executor mcp` without loading Executor (decision F44, addendum of
// 2026-12-27). This file is not part of the product's process: Lazurio places
// its text beside the pinned program and the launcher of `mcp-files.ts` runs
// it with the Bun inside that program (`BUN_BE_BUN=1`), so it may use only
// what that Bun has and imports nothing but `node:` modules.
//
// The program's own `mcp` command is a bridge too: it owns no data and
// forwards JSON-RPC between stdio and `POST|GET /mcp` of the daemon
// (`runMcpHttpBridge`, `apps/cli/src/main.ts` of v1.6.10, over the MCP SDK
// 1.29.0's `StdioServerTransport` and `StreamableHTTPClientTransport`). What
// follows does the same steps in the same order, its failures included; the
// two deliberate differences are named where they are (`timeout`, the
// address). Change it only together with the pin and the comparison against
// the program (`tests/fixtures/executor-mcp-record.ts`).
//
//   check <version> <port>   prints `ready` when the bridge may be used
//   run <version> <port> <program>   the bridge itself

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Daemon = Readonly<{ host: string; token: string }>;

/** Settings of the caller or of a `.env` in its directory that change what
 * the program does: where one is there, the program itself runs. The program
 * loads those files (Bun does for every compiled program), the bridge never. */
function plainEnvironment(): boolean {
  const known = [
    "EXECUTOR_DATA_DIR",
    "EXECUTOR_DISABLE_ANALYTICS",
    "EXECUTOR_DISABLE_UPDATE_CHECK",
    "EXECUTOR_DISABLE_INTEGRATIONS_FETCH",
  ];
  for (const [name, value] of Object.entries(process.env)) {
    if (name.startsWith("EXECUTOR_") && !known.includes(name)) return false;
    // Bun's fetch would send even a loopback request to a proxy.
    if (/^(http|https|all)_proxy$/i.test(name) && value !== "") return false;
  }
  for (const mode of ["", ".development", ".production", ".test"])
    for (const local of ["", ".local"]) {
      let text: string;
      try {
        const file = `.env${mode}${local}`;
        // Reading a pipe would take its text from the program.
        if (!statSync(file).isFile()) return false;
        text = readFileSync(file, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        return false;
      }
      if (/EXECUTOR_|_PROXY|BUN_/i.test(text)) return false;
    }
  return true;
}

/** The daemon the program would attach to, from the record it keeps for that
 * (`server-control/server.json`), when it is the pinned one on its loopback
 * port; null for anything else. The credential is read from there and only
 * there, as the program does. */
function daemonOf(version: string, port: string): Daemon | null {
  try {
    const file = join(
      resolve(process.env.EXECUTOR_DATA_DIR ?? join(homedir(), ".executor")),
      "server-control",
      "server.json",
    );
    const found = statSync(file);
    if (
      !found.isFile() ||
      found.uid !== process.getuid?.() ||
      (found.mode & 0o077) !== 0
    )
      return null;
    const record: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (
      !isObject(record) ||
      record.version !== 1 ||
      record.kind !== "cli-daemon" ||
      !isObject(record.owner) ||
      record.owner.client !== "cli" ||
      record.owner.version !== version ||
      !isObject(record.connection)
    )
      return null;
    const { kind, origin, auth, headers } = record.connection;
    const host = [`localhost:${port}`, `127.0.0.1:${port}`].find(
      (name) => origin === `http://${name}`,
    );
    if (
      kind !== "http" ||
      host === undefined ||
      headers !== undefined ||
      !isObject(auth) ||
      auth.kind !== "bearer" ||
      typeof auth.token !== "string" ||
      !/^[\x21-\x7e]+$/.test(auth.token)
    )
      return null;
    return { host, token: auth.token };
  } catch {
    return null;
  }
}

/** The program's own question before it attaches, without the credential. */
async function healthy(daemon: Daemon, port: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { host: daemon.host },
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    });
    return response.ok && (await response.text()).trim() === "ok";
  } catch {
    return false;
  }
}

// The SDK's `JSONRPCMessageSchema`: a message of another form is reported and
// dropped, in both directions.

const isId = (value: unknown) =>
  typeof value === "string" || Number.isSafeInteger(value);
const only = (value: Json, names: readonly string[]) =>
  Object.keys(value).every((name) => names.includes(name));
const relatedTask = "io.modelcontextprotocol/related-task";

function metaOk(value: unknown): boolean {
  if (!isObject(value)) return false;
  const meta = value._meta;
  if (meta === undefined) return true;
  if (!isObject(meta)) return false;
  const task = meta[relatedTask];
  return (
    (meta.progressToken === undefined || isId(meta.progressToken)) &&
    (task === undefined || (isObject(task) && typeof task.taskId === "string"))
  );
}

type Kind = "request" | "notification" | "result" | "error";

function kindOf(value: unknown): Kind | null {
  if (!isObject(value) || value.jsonrpc !== "2.0") return null;
  if (typeof value.method === "string") {
    if (value.params !== undefined && !metaOk(value.params)) return null;
    if (only(value, ["jsonrpc", "method", "params"])) return "notification";
    return isId(value.id) && only(value, ["jsonrpc", "id", "method", "params"])
      ? "request"
      : null;
  }
  if (isId(value.id) && only(value, ["jsonrpc", "id", "result"]))
    return metaOk(value.result) ? "result" : null;
  return (value.id === undefined || isId(value.id)) &&
    only(value, ["jsonrpc", "id", "error"]) &&
    isObject(value.error) &&
    Number.isSafeInteger(value.error.code) &&
    typeof value.error.message === "string"
    ? "error"
    : null;
}

function parseMessage(text: string): Readonly<{ kind: Kind; message: Json }> {
  const message: unknown = JSON.parse(text);
  const kind = kindOf(message);
  if (kind === null) throw new Error("not a JSON-RPC message");
  return { kind, message: message as Json };
}

type StreamEvent = Readonly<{
  id: string | undefined;
  type: string | undefined;
  data: string;
}>;

/** Server-sent events as `eventsource-parser` reads them: a line ends with
 * LF, CR or CRLF, an event with an empty line; the pieces of a long line are
 * joined once. */
function eventReader(
  onEvent: (event: StreamEvent) => void,
  onRetry: (milliseconds: number) => void,
): (chunk: string) => void {
  let pieces: string[] = [];
  let id: string | undefined;
  let type: string | undefined;
  let data: string | undefined;
  const line = (text: string) => {
    if (text === "") {
      if (data !== undefined) onEvent({ id, type, data });
      id = type = data = undefined;
      return;
    }
    const colon = text.indexOf(":");
    if (colon === 0) return;
    const field = colon === -1 ? text : text.slice(0, colon);
    const value =
      colon === -1
        ? ""
        : text.slice(text[colon + 1] === " " ? colon + 2 : colon + 1);
    if (field === "data")
      data = data === undefined ? value : `${data}\n${value}`;
    else if (field === "event") type = value || undefined;
    else if (field === "id" && !value.includes("\0")) id = value;
    else if (field === "retry" && /^\d+$/.test(value)) onRetry(Number(value));
  };
  return (chunk) => {
    pieces.push(chunk);
    if (!/[\r\n]/.test(chunk)) return;
    const text = pieces.length === 1 ? chunk : pieces.join("");
    let start = 0;
    for (;;) {
      let end = text.indexOf("\n", start);
      const carriage = text.slice(start, end === -1 ? undefined : end);
      const cr = carriage.indexOf("\r");
      if (cr !== -1) {
        end = start + cr;
        // Perhaps the first half of a CRLF: the next chunk says.
        if (end === text.length - 1) break;
      }
      if (end === -1) break;
      line(text.slice(start, end));
      start = end + (text[end] === "\r" && text[end + 1] === "\n" ? 2 : 1);
    }
    pieces = start === text.length ? [] : [text.slice(start)];
  };
}

/** Messages the harness has not taken from stdout yet. */
let unwritten = 0;

/** The bridge; ends when stdin ends, a signal asks for it or a message could
 * not be delivered to the daemon. Resolves to the program's exit code. */
function bridge(daemon: Daemon, port: string): Promise<number> {
  const url = `http://127.0.0.1:${port}/mcp`;
  const stop = new AbortController();
  let session: string | undefined;
  let retryMs: number | undefined;
  let reconnection: ReturnType<typeof setTimeout> | undefined;
  const { promise, resolve: finished } = Promise.withResolvers<number>();

  const report = (context: string, cause: unknown) => {
    if (stop.signal.aborted) return;
    const text = cause instanceof Error ? cause.message : String(cause);
    console.error(`Executor MCP bridge ${context}: ${text}`);
  };
  const end = (code: number) => {
    if (stop.signal.aborted) return;
    clearTimeout(reconnection);
    stop.abort();
    process.stdin.pause();
    finished(code);
  };
  const shutdown = () => end(0);
  const interrupted = () => end(130);

  const request = (method: "GET" | "POST", headers: Json, body?: string) =>
    fetch(url, {
      method,
      headers: {
        // The pinned address, never what a name resolves to; the daemon sees
        // the address of its own record.
        host: daemon.host,
        authorization: `Bearer ${daemon.token}`,
        ...(session === undefined ? {} : { "mcp-session-id": session }),
        ...(headers as Record<string, string>),
      },
      ...(body === undefined ? {} : { body }),
      signal: stop.signal,
      // The credential goes to this one address only.
      redirect: "manual",
      // Bun gives up on a response that is silent for five minutes. The
      // program keeps that limit, and a longer call ends its session; here a
      // call may be silent for as long as the harness waits.
      timeout: false,
    } as RequestInit);

  const toClient = (message: Json) => {
    unwritten++;
    process.stdout.write(`${JSON.stringify(message)}\n`, () => {
      unwritten--;
    });
  };

  type Resume = Readonly<{ lastEventId: string | undefined }>;
  const listen = async ({ lastEventId }: Resume): Promise<void> => {
    try {
      const response = await request("GET", {
        accept: "text/event-stream",
        ...(lastEventId === undefined ? {} : { "last-event-id": lastEventId }),
      });
      if (response.ok) {
        void stream(response, true);
        return;
      }
      await response.body?.cancel();
      // 405: the server has no stream of its own to offer.
      if (response.status !== 405)
        throw new Error(`Failed to open SSE stream: ${response.statusText}`);
    } catch (error) {
      report("daemon transport error", error);
      throw error;
    }
  };
  const reconnect = (resume: Resume, attempt: number) => {
    if (stop.signal.aborted) return;
    if (attempt >= 2) {
      report(
        "daemon transport error",
        "Maximum reconnection attempts (2) exceeded.",
      );
      return;
    }
    reconnection = setTimeout(
      () => {
        listen(resume).catch(() => reconnect(resume, attempt + 1));
      },
      retryMs ?? 1000 * 1.5 ** attempt,
    );
  };
  /** One event stream: the answer of a request, or (`standing`) the server's
   * own messages, which is opened again when it ends. */
  const stream = async (response: Response, standing: boolean) => {
    let lastEventId: string | undefined;
    let answered = false;
    const feed = eventReader(
      (event) => {
        if (event.id) lastEventId = event.id;
        if (event.data === "") return;
        if (event.type !== undefined && event.type !== "message") return;
        try {
          const { kind, message } = parseMessage(event.data);
          if (kind === "result") answered = true;
          toClient(message);
        } catch (error) {
          report("daemon transport error", error);
        }
      },
      (milliseconds) => {
        retryMs = milliseconds;
      },
    );
    try {
      const decoder = new TextDecoder();
      if (response.body !== null)
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>)
          feed(decoder.decode(chunk, { stream: true }));
    } catch (error) {
      report(
        "daemon transport error",
        `SSE stream disconnected: ${String(error)}`,
      );
    }
    if ((standing || lastEventId !== undefined) && !answered)
      reconnect({ lastEventId }, 0);
  };

  const toDaemon = async (kind: Kind, message: Json): Promise<void> => {
    const response = await request(
      "POST",
      {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      JSON.stringify(message),
    );
    session = response.headers.get("mcp-session-id") || session;
    if (!response.ok)
      throw new Error(
        `Streamable HTTP error: Error POSTing to endpoint: ${await response.text().catch(() => null)}`,
      );
    if (response.status === 202) {
      await response.body?.cancel();
      if (message.method === "notifications/initialized")
        listen({ lastEventId: undefined }).catch(() => undefined);
      return;
    }
    const type = response.headers.get("content-type");
    if (kind !== "request") await response.body?.cancel();
    else if (type?.includes("text/event-stream")) void stream(response, false);
    else if (type?.includes("application/json")) {
      const answer: unknown = await response.json();
      for (const item of Array.isArray(answer) ? answer : [answer])
        if (kindOf(item) === null) throw new Error("not a JSON-RPC message");
        else toClient(item as Json);
    } else {
      await response.body?.cancel();
      throw new Error(
        `Streamable HTTP error: Unexpected content type: ${type}`,
      );
    }
  };

  let pieces: Buffer[] = [];
  process.stdin.on("data", (chunk: Buffer) => {
    let rest = chunk;
    for (;;) {
      const end = rest.indexOf(10);
      if (end === -1) break;
      pieces.push(rest.subarray(0, end));
      rest = rest.subarray(end + 1);
      const line = Buffer.concat(pieces).toString("utf8");
      pieces = [];
      let parsed: ReturnType<typeof parseMessage>;
      try {
        parsed = parseMessage(line);
      } catch (error) {
        report("stdio transport error", error);
        continue;
      }
      toDaemon(parsed.kind, parsed.message).catch((error: unknown) => {
        report("failed to send to daemon", error);
        shutdown();
      });
    }
    if (rest.length > 0) pieces.push(rest);
  });
  process.stdin.once("end", shutdown);
  process.stdin.once("close", shutdown);
  process.stdin.once("error", shutdown);
  // The harness is gone: nobody reads the answers.
  process.stdout.once("error", shutdown);
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  return promise;
}

const [mode, version = "", port = "", executable = ""] = process.argv.slice(2);
const daemon = daemonOf(version, port);
if (mode === "check") {
  const ready =
    plainEnvironment() && daemon !== null && (await healthy(daemon, port));
  if (ready) console.log("ready");
  process.exit(ready ? 0 : 1);
}
if (mode !== "run") process.exit(1);
if (daemon === null) {
  // The daemon went or was replaced since `check`: the program knows what to
  // do then. Nothing of stdin has been read yet.
  const { BUN_BE_BUN: _, ...env } = process.env;
  const program = Bun.spawn([executable, "mcp"], {
    env,
    stdio: ["inherit", "inherit", "inherit"],
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => program.kill(signal));
  process.exit(await program.exited);
}
process.exitCode = await bridge(daemon, port);
// A signal ends it at once, whatever is unwritten.
if (process.exitCode !== 0) process.exit();
// What was written to stdout goes out first, however slowly the harness reads
// it, as with the program; nothing else may keep the process alive.
setTimeout(function leave() {
  if (unwritten === 0) process.exit();
  setTimeout(leave, 100);
}, 1000).unref();
