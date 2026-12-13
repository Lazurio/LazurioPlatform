import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";
import { chatT3Home } from "../t3-links/settings";
import {
  type AiProviderReading,
  type AiReading,
  type AiReadingProvider,
  type AntigravityCacheEntry,
  aiReadingProviders,
  aiState,
  antigravityReading,
  claudeReading,
  codexReading,
  enabledAntigravityInstances,
} from "./ai";
import type { ToolsEnvironment } from "./overview";
import { resolveOnPath } from "./status";
import { readSettings } from "./t3-settings";

// Asks Codex and Claude Code whether an agent can work in this Environment
// (root decision 0201 point 6; the rules are ai.ts). Codex is asked through
// a short-lived app-server of its own (`codex app-server`, JSON lines over
// stdio): `initialize`, then `account/read` without refreshing a token, then
// it is stopped. Claude Code through `claude auth status --json`. Both run as
// the operator with this Environment's PATH and home, as Settings → Nástroje
// runs the tools, and only on request: Začínáme, the shell document's
// `setup` and nothing else ask, and an answer is kept a minute. Chat's
// defaults (chat/defaults.ts) ask the same app-server for `config/read`.

/** A conversation with a process over its standard streams: `input` is
 * written and stdin stays open until a line of stdout satisfies `until` or
 * the time is up; then stdin is closed and the process (its group) stopped.
 * The lines read up to the one that satisfied it, `timeout`, or `failed`
 * when it could not start or ended first. */
export type Converse = (
  command: readonly string[],
  env: Readonly<Record<string, string>>,
  input: string,
  until: (line: string) => boolean,
  timeoutMs: number,
) => Promise<readonly string[] | "timeout" | "failed">;

const maxAnswerBytes = 256 * 1024;

export const converse: Converse = (command, env, input, until, timeoutMs) =>
  new Promise((resolve) => {
    const [executable, ...args] = command;
    if (!executable) {
      resolve("failed");
      return;
    }
    const group = process.platform !== "win32";
    const child = spawn(executable, args, {
      env: { ...env },
      stdio: ["pipe", "pipe", "ignore"],
      detached: group,
      windowsHide: true,
    });
    const lines: string[] = [];
    let buffer = "";
    let bytes = 0;
    let done = false;
    const stop = () => {
      try {
        if (group && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {}
    };
    const finish = (value: readonly string[] | "timeout" | "failed") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // The process ends on its own once its input closes; whatever is
      // still running a moment later is stopped.
      child.stdin?.end();
      setTimeout(stop, 1_000).unref?.();
      resolve(value);
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    child.once("error", () => finish("failed"));
    child.once("close", () => finish("failed"));
    child.stdin?.on("error", () => undefined);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      bytes += chunk.length;
      if (bytes > maxAnswerBytes) return finish("failed");
      buffer += chunk;
      for (
        let index = buffer.indexOf("\n");
        index >= 0;
        index = buffer.indexOf("\n")
      ) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        lines.push(line);
        if (until(line)) return finish(lines);
      }
    });
    child.stdin?.write(input);
  });

const answerId = 1;

/** The messages that ask Codex's app-server one question, `method` with
 * `params`, after the handshake. */
const codexQuestion = (method: string, params: unknown): string =>
  `${[
    {
      method: "initialize",
      id: 0,
      params: {
        clientInfo: { name: "lazurio", title: "Lazurio", version: "1" },
      },
    },
    { method: "initialized" },
    { method, id: answerId, params },
  ]
    .map((message) => JSON.stringify(message))
    .join("\n")}\n`;

function answerOf(line: string): unknown {
  try {
    const value = JSON.parse(line) as { id?: unknown };
    return value?.id === answerId ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The tool's environment: PATH, home and XDG as Settings → Nástroje give
 * them, and the account's name, by which Claude Code finds its sign-in in
 * the macOS keychain (without it, it answers signed out). */
function toolEnv(environment: ToolsEnvironment): Record<string, string> {
  const env: Record<string, string> = { HOME: environment.home ?? "" };
  try {
    const { username } = userInfo();
    env.USER = username;
    env.LOGNAME = username;
  } catch {}
  if (environment.path) env.PATH = environment.path;
  for (const [name, value] of Object.entries(environment.xdg ?? {}))
    env[name] = value;
  return env;
}

/** One question to a short-lived app-server of this Environment's Codex,
 * as the operator: `{ result }` of its answer, or `{ error }` when it
 * answered with one, `not-installed` without `codex` on PATH, or
 * `no-answer` when it could not be asked, ended first or did not answer in
 * time. */
export async function askCodex(
  environment: ToolsEnvironment,
  talk: Converse,
  timeoutMs: number,
  method: string,
  params: unknown,
): Promise<
  | Readonly<{ result?: unknown; error?: unknown }>
  | "not-installed"
  | "no-answer"
> {
  const codex = await resolveOnPath(
    "codex",
    environment.path,
    environment.platform,
  );
  if (codex === undefined) return "not-installed";
  if (!environment.home) return "no-answer";
  const lines = await talk(
    [codex, "app-server"],
    toolEnv(environment),
    codexQuestion(method, params),
    (line) => answerOf(line) !== undefined,
    timeoutMs,
  ).catch(() => "failed" as const);
  if (typeof lines === "string") return "no-answer";
  const answer = answerOf(lines.at(-1) ?? "") as
    | { result?: unknown; error?: unknown }
    | undefined;
  return answer?.result === undefined && answer?.error !== undefined
    ? { error: answer.error }
    : { result: answer?.result };
}

export async function readCodex(
  environment: ToolsEnvironment,
  talk: Converse,
  timeoutMs: number,
): Promise<AiProviderReading> {
  const answer = await askCodex(environment, talk, timeoutMs, "account/read", {
    refreshToken: false,
  });
  if (answer === "not-installed")
    return { provider: "codex", state: "not-installed" };
  if (answer === "no-answer") return { provider: "codex", state: "unknown" };
  return codexReading(answer.result, answer.error);
}

export async function readClaude(
  environment: ToolsEnvironment,
  timeoutMs: number,
): Promise<AiProviderReading> {
  const claude = await resolveOnPath(
    "claude",
    environment.path,
    environment.platform,
  );
  if (claude === undefined)
    return { provider: "claude", state: "not-installed" };
  if (!environment.home) return { provider: "claude", state: "unknown" };
  const result = await environment
    .run([claude, "auth", "status", "--json"], timeoutMs, toolEnv(environment))
    .catch(() => "timeout" as const);
  return result === "timeout"
    ? { provider: "claude", state: "unknown" }
    : claudeReading(result.stdout, await managedClaude(environment));
}

const absent = Symbol("absent");
const maxCacheFileBytes = 512 * 1024;

async function readJson(path: string): Promise<unknown> {
  try {
    const stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > maxCacheFileBytes
    )
      return undefined;
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.size > maxCacheFileBytes ||
        opened.ino !== stat.ino ||
        opened.dev !== stat.dev
      )
        return undefined;
      return JSON.parse(await handle.readFile("utf8")) as unknown;
    } finally {
      await handle.close();
    }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? absent
      : undefined;
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function managedClaude(environment: ToolsEnvironment): Promise<boolean> {
  if (environment.platform !== "linux") return false;
  const root = environment.systemConfigDir ?? "/etc";
  const settings = await readJson(
    join(root, "claude-code/managed-settings.json"),
  );
  if (
    object(settings) &&
    typeof settings.$comment === "string" &&
    settings.$comment.startsWith(
      "Managed by Lazurio Machines: server AI pool ",
    ) &&
    settings.apiKeyHelper === "/usr/local/lib/lazurio/ai-pool-token"
  )
    return true;
  const client = await readJson(join(root, "lazurio/ai-pool/client.json"));
  // v1 omits clients when both layers are present.
  return (
    object(client) &&
    client.schema_version === "machines.ai-pool-client.v1" &&
    (client.clients === undefined ||
      (Array.isArray(client.clients) && client.clients.includes("claude")))
  );
}

const drivers: Record<AiReadingProvider, string> = {
  codex: "codex",
  claude: "claudeAgent",
  antigravity: "antigravity",
};

/** An omitted list leaves providers unrestricted. Never offer sign-in on
 * the strength of an unreadable policy or an invalid list. */
export async function allowedAiDrivers(
  environment: Pick<ToolsEnvironment, "platform" | "systemConfigDir">,
): Promise<readonly string[] | undefined> {
  if (environment.platform !== "linux") return undefined;
  const policy = await readJson(
    join(environment.systemConfigDir ?? "/etc", "t3code/policy.json"),
  );
  if (policy === absent) return undefined;
  if (!object(policy)) return [];
  const { limits } = policy;
  if (limits === undefined) return undefined;
  if (!object(limits)) return [];
  const { providers } = limits;
  if (providers === undefined) return undefined;
  if (!object(providers)) return [];
  const list = providers.allowedDrivers;
  if (list === undefined) return undefined;
  return Array.isArray(list) && list.every((item) => typeof item === "string")
    ? list
    : [];
}

/** Whether `provider` is permitted by an `allowedAiDrivers` policy reading. */
export function aiProviderAllowed(
  allowed: readonly string[] | undefined,
  provider: AiReadingProvider,
): boolean {
  return allowed === undefined || allowed.includes(drivers[provider]);
}

/** Reads Lazurio Chat's Antigravity provider status for enabled instances
 * (`~/.t3/userdata/settings.json` + `~/.t3/caches/<instanceId>.json`). Disabled
 * instances stay visible for setup. */
export async function readAntigravity(
  environment: ToolsEnvironment,
): Promise<AiProviderReading> {
  const unknown = { provider: "antigravity", state: "unknown" } as const;
  if (!environment.home) return unknown;
  const t3Home = join(environment.home, chatT3Home);
  const settings = await readSettings(
    [t3Home, join(t3Home, "userdata")],
    join(t3Home, "userdata", "settings.json"),
  );
  if (settings === "unsafe") return unknown;
  const instanceIds = enabledAntigravityInstances(settings.document);
  if (instanceIds.length === 0) return antigravityReading([]);
  const cachesDir = join(t3Home, "caches");
  const cachesSafe = await lstat(cachesDir).then(
    (stat) => stat.isDirectory() && !stat.isSymbolicLink(),
    () => false,
  );
  const entries: AntigravityCacheEntry[] = await Promise.all(
    instanceIds.map(async (instanceId) => ({
      instanceId,
      cache: cachesSafe
        ? await readJson(join(cachesDir, `${instanceId}.json`))
        : undefined,
    })),
  );
  return antigravityReading(entries);
}

/** This Environment's AI, CLIs and enabled Chat providers asked side by side. */
export async function readAi(
  environment: ToolsEnvironment,
  options: Readonly<{ converse?: Converse; timeoutMs?: number }> = {},
): Promise<AiReading> {
  const timeout = options.timeoutMs ?? 10_000;
  const allowed = await allowedAiDrivers(environment);
  const probes: Record<AiReadingProvider, () => Promise<AiProviderReading>> = {
    codex: () => readCodex(environment, options.converse ?? converse, timeout),
    claude: () => readClaude(environment, timeout),
    antigravity: () => readAntigravity(environment),
  };
  const providers = Object.freeze(
    await Promise.all(
      aiReadingProviders.map(async (provider): Promise<AiProviderReading> => {
        if (!aiProviderAllowed(allowed, provider))
          return { provider, state: "restricted" };
        return probes[provider]().catch(() => ({
          provider,
          state: "unknown" as const,
        }));
      }),
    ),
  );
  return Object.freeze({ state: aiState(providers), providers });
}

/** The AI as last read, kept `ttlMs` (a minute) so that the shell document
 * and Začínáme do not start Codex on every read; one reading at a time.
 * `forget` drops it (a sign-in or sign-out through this Launchpad, task 742)
 * and makes a reading running then stale. */
export function createAiProbe(
  environment: ToolsEnvironment,
  options: Readonly<{
    ttlMs?: number;
    timeoutMs?: number;
    now?: () => number;
    converse?: Converse;
  }> = {},
) {
  const ttl = options.ttlMs ?? 60_000;
  const now = options.now ?? Date.now;
  let known: Readonly<{ reading: AiReading; at: number }> | null = null;
  // The reading under way and the generation it was asked in: after
  // forget() a caller never joins one asked before it (a sign-in that just
  // ended, or Začínáme's "Zkontrolovat znovu", would get the CLIs as they
  // were before).
  let asking: Readonly<{
    generation: number;
    reading: Promise<AiReading>;
  }> | null = null;
  let generation = 0;
  return {
    async state(): Promise<AiReading> {
      if (known !== null && now() - known.at < ttl) return known.reading;
      if (asking === null || asking.generation !== generation) {
        const asked = generation;
        const mine = readAi(environment, options)
          .catch(
            (): AiReading => Object.freeze({ state: "unknown", providers: [] }),
          )
          .then((reading) => {
            if (asked === generation) known = { reading, at: now() };
            return reading;
          })
          .finally(() => {
            if (asking?.reading === mine) asking = null;
          });
        asking = { generation: asked, reading: mine };
      }
      return asking.reading;
    },
    forget() {
      generation += 1;
      known = null;
    },
  };
}

export type AiProbe = ReturnType<typeof createAiProbe>;
