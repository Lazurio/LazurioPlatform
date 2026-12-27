import { spawn } from "node:child_process";
import type { Socket } from "node:net";

// Several reads from one bw process (decision F43, addendum 2026-12-27).
// Every bw process takes about a second to start and stays one to two seconds
// more after its answer, for the cleanup timers of its state store; it may
// still write data.json in that time (a late answer to its GET /config), so
// it can be neither cut short nor overlapped with the next one. `bw serve
// --hostname fd+connected://3` answers the same reads one after another over
// a socket it inherits already connected: a pair without a name, an address
// or a port, whose only other end is this process. bw exits by itself once
// that end closes, also when this process dies.
//
// Only reads. A sync empties the items in bw's store before it writes the new
// ones, and the process keeps what it last read of them for a second: in 4 of
// 204 runs a list after a sync in the same process was empty and a success.
// After a sync the items are read by another process.

/** The bw this was read in the source of and measured with, never another. */
export const connectedVersion = "2026.7.0";

/** One read of `bw serve`. */
export type ConnectedRequest = Readonly<{
  method: "GET";
  path: string;
}>;

export type ConnectedBw = Readonly<{
  /** The body of a 200, or null for anything else: an error, a byte on
   * stdout or stderr, an answer cut short, over `maxBytes` or of another
   * framing. After null or "timeout" (the process group is then killed, as
   * `runTool` does) it answers nothing more. One request at a time. */
  ask(
    request: ConnectedRequest,
    timeoutMs: number,
    maxBytes: number,
  ): Promise<string | null | "timeout">;
  /** Closes the connection and resolves once bw is gone: by itself, or
   * killed when it is still there after `timeoutMs`. */
  close(timeoutMs: number): Promise<void>;
}>;

export type ConnectBw = (
  binary: string,
  env: Readonly<Record<string, string>>,
) => ConnectedBw;

const headEnd = Buffer.from("\r\n\r\n");
const headMaxBytes = 16 * 1024;

/** The body of a complete 200 answer with a length and nothing after it;
 * undefined while more must come, null when it is anything else. */
function bodyOf(
  chunks: Buffer[],
  length: number,
  maxBytes: number,
): string | null | undefined {
  // The head arrives in the first chunk or few; the whole is joined only
  // once it is all here, so a large list is not copied for every chunk.
  let head = chunks[0] ?? Buffer.alloc(0);
  let end = head.indexOf(headEnd);
  if (end < 0 && chunks.length > 1) {
    head = Buffer.concat(chunks);
    chunks.splice(0, chunks.length, head);
    end = head.indexOf(headEnd);
  }
  if (end < 0) return length > headMaxBytes ? null : undefined;
  const lines = head.subarray(0, end).toString("latin1").split("\r\n");
  const sizes = lines.filter((line) => /^content-length:/i.test(line));
  const size = /^content-length: *(\d{1,12})$/i.exec(sizes[0] ?? "")?.[1];
  if (
    !/^HTTP\/1\.1 200(?: |$)/.test(lines[0] ?? "") ||
    sizes.length !== 1 ||
    size === undefined ||
    lines.some((line) => /^transfer-encoding:/i.test(line)) ||
    Number(size) > maxBytes
  )
    return null;
  const total = end + headEnd.byteLength + Number(size);
  if (length < total) return undefined;
  if (length > total) return null;
  return Buffer.concat(chunks)
    .subarray(end + headEnd.byteLength)
    .toString("utf8");
}

export const connectBw: ConnectBw = (binary, env) => {
  const child = spawn(
    binary,
    ["serve", "--hostname", "fd+connected://3", "--nointeraction"],
    {
      env: { ...env },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      detached: true,
    },
  );
  const socket = child.stdio[3] as Socket | null | undefined;
  let usable = socket !== null && socket !== undefined;
  let changed: () => void = () => undefined;
  const spoil = () => {
    usable = false;
    changed();
  };
  let chunks: Buffer[] = [];
  let length = 0;
  let asked = false;
  socket?.on("data", (chunk: Buffer) => {
    if (!usable) return;
    if (!asked) return spoil();
    chunks.push(chunk);
    length += chunk.byteLength;
    changed();
  });
  for (const event of ["end", "error", "close"] as const)
    socket?.on(event, spoil);
  // Neither stream has anything to say while bw serves: whatever comes is
  // read away, so bw never waits for it, and never kept.
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on("data", spoil);
    stream?.on("error", spoil);
  }
  const gone = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", () => {
      spoil();
      // Never started: there is no process, and no "close" to wait for.
      if (child.pid === undefined) resolve();
    });
  });
  const kill = () => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  };

  return Object.freeze({
    async ask(
      request: ConnectedRequest,
      timeoutMs: number,
      maxBytes: number,
    ): Promise<string | null | "timeout"> {
      if (!usable || asked || !socket) {
        spoil();
        return null;
      }
      chunks = [];
      length = 0;
      asked = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await new Promise<string | null | "timeout">((resolve) => {
          changed = () => {
            const body = usable ? bodyOf(chunks, length, maxBytes) : null;
            if (body === undefined) return;
            if (body === null) usable = false;
            resolve(body);
          };
          timer = setTimeout(() => {
            usable = false;
            kill();
            resolve("timeout");
          }, timeoutMs);
          // The Host is one of the names bw admits by default.
          socket.write(
            `${request.method} ${request.path} HTTP/1.1\r\nHost: localhost:8087\r\nContent-Length: 0\r\n\r\n`,
          );
        });
      } finally {
        clearTimeout(timer);
        changed = () => undefined;
        chunks = [];
        asked = false;
      }
    },
    async close(timeoutMs: number): Promise<void> {
      usable = false;
      socket?.end();
      const timer = setTimeout(kill, timeoutMs);
      try {
        await gone;
      } finally {
        clearTimeout(timer);
        socket?.destroy();
      }
    },
  });
};
