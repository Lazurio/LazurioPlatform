import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { type SigningKeys, signedRequestHeadersForUrl } from "mogh_auth_client";

// What a Repository Maintainer asks of Komodo, over its documented HTTP
// interface (https://komo.do/docs/ecosystem/api), each request signed with the
// Environment's own key. Komodo decides every one of them by that key: an
// Application the person does not maintain is refused there and named in no
// list. Komodo's own client is under the GPL and is not part of this product;
// only its signing library is (docs/licensing.md).

export type KomodoCall = Readonly<{
  /** The local end of the way to it. */
  socket: string;
  /** What the request is signed for: Komodo's address on its own host. */
  address: string;
  keys: SigningKeys;
}>;

export class KomodoError extends Error {
  constructor(
    /** 0 where Komodo gave no answer. */
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const answerMs = 30_000;

async function send(
  call: KomodoCall,
  path: string,
  params: unknown,
  signal: AbortSignal,
): Promise<Response> {
  const url = `http://${call.address}${path}`;
  const body = JSON.stringify(params);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        // With its post-quantum half too, where the runtime has one.
        ...(await signedRequestHeadersForUrl(call.keys, "POST", url, body)),
      },
      redirect: "error",
      signal,
      unix: call.socket,
    });
  } catch (error) {
    throw new KomodoError(0, error instanceof Error ? error.message : "");
  }
  if (response.ok) return response;
  const said = await response.text().catch(() => "");
  let message = said.slice(0, 500);
  try {
    const { error } = JSON.parse(said) as { error?: unknown };
    if (typeof error === "string") message = error;
  } catch {}
  throw new KomodoError(response.status, message);
}

const ask = async <T>(call: KomodoCall, path: string, params: unknown) =>
  (await (
    await send(call, path, params, AbortSignal.timeout(answerMs))
  ).json()) as T;

export type ApplicationState = Readonly<{
  name: string;
  /** Komodo's word: running, restarting, unhealthy, stopped, down… */
  state: string;
  /** Docker's own words, such as `Up 3 hours` or `Exited (1) 5 seconds ago`. */
  status: string | null;
  services: readonly Readonly<{ service: string; image: string }>[];
}>;

type Listed = Readonly<{
  name: string;
  info: Readonly<{ state: string }>;
}>;
type Service = Readonly<{
  service: string;
  image: string;
  container?: Readonly<{ status?: string | null }> | null;
}>;

/** The person's Applications, by name. */
export async function applications(
  call: KomodoCall,
): Promise<readonly ApplicationState[]> {
  const listed = await ask<Listed[]>(call, "/read/ListStacks", {});
  return Promise.all(
    [...listed]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(async ({ name, info }) => {
        const services = await ask<Service[]>(call, "/read/ListStackServices", {
          stack: name,
        });
        return Object.freeze({
          name,
          state: info.state,
          status:
            services
              .flatMap(({ container }) => container?.status ?? [])
              .join("; ") || null,
          services: services.map(({ service, image }) => ({ service, image })),
        });
      }),
  );
}

type Log = Readonly<{ stdout: string; stderr: string; success: boolean }>;

/** Its last `tail` lines, or the lines among them all that hold `grep`. */
export async function logs(
  call: KomodoCall,
  name: string,
  wanted: Readonly<{ tail: number; grep?: string | undefined }>,
): Promise<Log> {
  return wanted.grep === undefined
    ? ask<Log>(call, "/read/GetStackLog", {
        stack: name,
        services: [],
        tail: wanted.tail,
        timestamps: true,
      })
    : ask<Log>(call, "/read/SearchStackLog", {
        stack: name,
        services: [],
        terms: [wanted.grep],
        combinator: "Or",
        invert: false,
        timestamps: true,
      });
}

type Update = Readonly<{
  _id?: Readonly<{ $oid: string }>;
  status: string;
  success: boolean;
  logs: readonly Log[];
}>;
const restartMs = 180_000;

/** Runs the operation Machines keeps for it: the right to run anything on the
 * Application itself would include its deletion. */
export async function restart(
  call: KomodoCall,
  name: string,
): Promise<Readonly<{ success: boolean; said: string }>> {
  let update = await ask<Update>(call, "/execute/RunAction", {
    action: `restart-${name}`,
  });
  const id = update._id?.$oid;
  const until = Date.now() + restartMs;
  while (update.status !== "Complete" && id !== undefined) {
    if (Date.now() > until) throw new KomodoError(0, "restart-not-finished");
    await delay(500);
    update = await ask<Update>(call, "/read/GetUpdate", { id });
  }
  return Object.freeze({
    success: update.success,
    said: update.logs
      .flatMap(({ stdout, stderr, success }) =>
        success ? [] : [stdout, stderr],
      )
      .filter((text) => text.trim() !== "")
      .join("\n"),
  });
}

/** One argument as `sh` reads it. */
export const shellWord = (value: string) =>
  /^[A-Za-z0-9_./:=@%+,-]+$/.test(value)
    ? value
    : `'${value.replaceAll("'", `'\\''`)}'`;

/** The arguments as one line of ASCII, which is all a terminal takes. What is
 * more than that goes as `printf` escapes of the whole line, so that every byte
 * of every argument arrives. */
export function shellLine(words: readonly string[]): string {
  const line = words.map(shellWord).join(" ");
  if (/^[\x20-\x7e]*$/.test(line)) return line;
  const escaped = [...Buffer.from(line, "utf8")]
    .map((byte) =>
      byte >= 0x20 && byte < 0x7f && byte !== 0x5c && byte !== 0x27
        ? String.fromCharCode(byte)
        : `\\0${byte.toString(8).padStart(3, "0")}`,
    )
    .join("");
  return `eval "$(printf '%b' '${escaped}')"`;
}

/** A terminal hands a program at most this much in one line. */
export const commandBytes = 3_500;
const watchMs = 5_000;

/** Komodo runs a command in a terminal. This one reads nothing and writes to a
 * pipe, as in any script: no colours, no pager, nothing that waits for a key.
 * Its exit status goes around the pipe, and the last line says it behind a mark
 * nobody can know: whatever the command writes is its output. */
export const asScript = (command: string, mark: string) =>
  `{ { { { ${command}; echo "$?" >&3; } </dev/null 2>&1 | cat >&4; } 3>&1; } | { read -r code; exit "$code"; }; } 4>&1; printf '\\n%s%s\\n' ${mark} "$?"`;

/** Runs one command in the Application's container as the Application's own
 * account, in a shell of its own that ends with it, and hands on each line of
 * its output, which carries errors too. Answers its exit code, or null where
 * it ended without one: the Application restarted, or the right to it ended. */
export async function execute(
  call: KomodoCall,
  target: Readonly<{ name: string; service: string }>,
  command: string,
  onLine: (line: string) => void,
  signal: AbortSignal,
): Promise<number | null> {
  const terminal = `lazurio-${randomBytes(6).toString("hex")}`;
  const mark = `lazurio-exit-${randomBytes(16).toString("hex")}:`;
  const run = (line: string, ended: AbortSignal) =>
    send(
      call,
      "/terminal/execute",
      {
        target: {
          type: "Stack",
          params: { stack: target.name, service: target.service },
        },
        terminal,
        command: line,
        init: { command: "sh", recreate: "Never" },
      },
      ended,
    );
  // Komodo leaves the answer open when the shell ends under the command.
  const gone = new AbortController();
  const response = await run(
    asScript(command, mark),
    AbortSignal.any([signal, gone.signal]),
  );
  const watch = setInterval(async () => {
    const open = await ask<{ name: string }[]>(call, "/read/ListTerminals", {
      use_names: true,
    }).catch(() => null);
    // Its last lines may still be on their way.
    if (open !== null && !open.some(({ name }) => name === terminal))
      setTimeout(() => gone.abort(), 1_000);
  }, watchMs);
  let code: number | null = null;
  let rest = "";
  // Komodo puts one empty line before the output, the script one before its mark.
  let begun = false;
  let empty = false;
  const take = (line: string) => {
    // What follows the mark is Komodo's.
    if (code !== null) return;
    const text = line.replace(/\r$/, "");
    const status = text.startsWith(mark) ? text.slice(mark.length) : "";
    if (/^\d{1,3}$/.test(status)) {
      code = Number(status);
      return;
    }
    if (empty) onLine("");
    empty = begun && text === "";
    if (begun && text !== "") onLine(text);
    begun = true;
  };
  try {
    const decoder = new TextDecoder();
    for await (const bytes of response.body ?? []) {
      const lines = `${rest}${decoder.decode(bytes, { stream: true })}`.split(
        "\n",
      );
      rest = lines.pop() ?? "";
      for (const line of lines) take(line);
    }
    // Only a whole line tells the exit status.
    if (rest !== "" && !rest.startsWith(mark)) take(rest);
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  } finally {
    clearInterval(watch);
  }
  // Komodo would keep the shell open for a next command.
  if (code !== null)
    await run("exit", AbortSignal.timeout(3_000))
      .then((answer) => answer.body?.cancel())
      .catch(() => undefined);
  return code;
}
