// The AI of an Environment (root decision 0201 points 1, 3 and 6, and its
// amendment of 2026-12-06): whether an agent can work here, as Codex, Claude
// Code and Lazurio Chat's Antigravity provider say it themselves. No flag or
// Organization setting says it.
//
// - Codex answers through its app-server's `account/read`: an account (a
//   ChatGPT sign-in or an API key) is usable, and `requiresOpenaiAuth: false`
//   means the configured model provider needs no OpenAI sign-in. That is how
//   an Organization's AI pool (root decision 0181) configures Codex on its
//   work Environments, so its AI is provided and the step is done without the
//   person.
// - Claude Code reports its login and helper through `claude auth status
//   --json`. A helper needs corroboration from the managed pool files.
// - Antigravity signs in directly inside Lazurio Chat's Settings → Providers
//   and records its live readiness in `~/.t3/userdata/settings.json` and
//   `~/.t3/caches/<instanceId>.json`.
//
// The AI step of Začínáme and the shell's prompt read this. The Launchpad's
// CLI sign-in (`lazurio tools login codex|claude`) stays on Codex and Claude
// only and makes a reading change. Pure: the processes and files are
// ai-probe.ts, so the page can parse the route's answer with this module.

/** The CLI session limits, also used by the page if polling never ends. */
export const aiSignInMs = {
  browser: 10 * 60_000,
  device: 15 * 60_000,
  services: 3 * 60_000,
} as const;

export const aiProviders = ["codex", "claude"] as const;
export type AiProvider = (typeof aiProviders)[number];

export const isAiProvider = (name: string): name is AiProvider =>
  (aiProviders as readonly string[]).includes(name);

/** AI providers Začínáme reads: the two CLIs with Launchpad sign-in and
 * Antigravity, which signs in inside Lazurio Chat's Settings → Providers
 * (root decision 0201, amended 2026-12-06). */
export const aiReadingProviders = ["codex", "claude", "antigravity"] as const;
export type AiReadingProvider = (typeof aiReadingProviders)[number];

export const isAiReadingProvider = (name: string): name is AiReadingProvider =>
  (aiReadingProviders as readonly string[]).includes(name);

/** What people sign in to: the subscription, not the program. */
export const aiProviderName: Readonly<Record<AiProvider, string>> = {
  codex: "ChatGPT",
  claude: "Claude",
};

/** OpenAI's page for ChatGPT's sign-in by code (root decision 0201 point 10,
 * F19's addendum of 2026-10-21): the one address `codex login --device-auth`
 * prints, `{issuer}/codex/device` with Codex's default issuer
 * `https://auth.openai.com` (read in Codex 0.162.0's
 * `codex-rs/login/src/device_code_auth.rs` and `server.rs`, and in the
 * strings of the Codex 0.163.0 binary). Only this exact page is shown to a
 * person; the core and the page check it alike. */
export const codexDevicePage = "https://auth.openai.com/codex/device";

/** The one-time code of that sign-in as Codex prints it: groups of capital
 * letters and digits joined by dashes (`ABCD-1234` in Codex's app-server
 * documentation). Nothing else is shown as the code. */
export const codexDeviceCode = /^[A-Z0-9]{2,16}(?:-[A-Z0-9]{2,16}){1,3}$/;

// After `lazurio tools login codex|claude` (F19's addendum of 2026-10-15) the
// running services read the new sign-in (root decision 0201 point 4): the
// Codex app-server unit Lazurio manages, and T3 Code. What became of them is
// part of the sign-in's answer; ai-services.ts asks them.

/** One provider as T3 Code answered after the refresh. */
export type T3Provider = Readonly<{
  provider: string;
  instanceId: string;
  enabled: boolean;
  status: string;
  auth: string;
}>;

/** An instance under a default provider's ID that runs another driver: T3
 * then turned nothing on and refreshed nothing. */
export type T3Mismatch = Readonly<{
  provider: string;
  instanceId: string;
  driver: string;
}>;

export type T3Reload =
  /** T3 Code turned the providers on and read them again. */
  | Readonly<{ state: "refreshed"; providers: readonly T3Provider[] }>
  /** No `t3` here (a workstation): nothing to tell. */
  | Readonly<{ state: "not-installed" }>
  /** A T3 Code without the refresh: it reads the sign-in at its own next
   * check, within about five minutes. */
  | Readonly<{ state: "not-supported" }>
  | Readonly<{ state: "driver-mismatch"; mismatches: readonly T3Mismatch[] }>
  | Readonly<{
      state: "failed";
      reason: "not-running" | "refused" | "unreadable" | "timeout";
    }>
  /** T3 Code answered, but not with an enabled instance of each CLI it was
   * asked to turn on (`providers`): it did not turn them on. A provider still
   * being checked right after it was turned on is enabled. */
  | Readonly<{
      state: "failed";
      reason: "not-enabled";
      providers: readonly AiProvider[];
    }>;

/** Chat's default model after the sign-in (F51's addendum of 2026-11-24):
 * the Platform's recommended model (`managed`), the person's own (`custom`),
 * or the recommended one not set (`outdated`, `unavailable`). `ai`: whose
 * model the Platform recommends here, which is not always the AI just
 * signed in (Codex stays recommended where it works), once that is known.
 * Only on a hosted Environment. */
export type ChatModelAfterSignIn = Readonly<{
  state: "managed" | "custom" | "outdated" | "unavailable";
  ai?: AiProvider;
}>;

export type AiServices = Readonly<{
  /** codex only: the Codex app-server unit, restarted, not Lazurio's here,
   * or failed. */
  appServer?: Readonly<{ state: "restarted" | "not-managed" | "failed" }>;
  t3: T3Reload;
  chat?: ChatModelAfterSignIn;
}>;

/** Whether Chat's default model follows the sign-in or is the person's own;
 * true where it was not asked (a workstation, an older answer). */
export function chatModelReady(services: AiServices): boolean {
  return (
    services.chat === undefined ||
    services.chat.state === "managed" ||
    services.chat.state === "custom"
  );
}

/** Whether the services read the sign-in, or will by themselves: false for a
 * failed restart, a refused or failed refresh, a driver mismatch and a Chat
 * model that was not set to follow the sign-in, which the person or the
 * Operator must see. The sign-in itself stands either way. */
export function aiServicesReady(services: AiServices): boolean {
  return (
    services.appServer?.state !== "failed" &&
    ["refreshed", "not-installed", "not-supported"].includes(
      services.t3.state,
    ) &&
    chatModelReady(services)
  );
}

/** One CLI's answer: signed in (`account` its e-mail when it names one),
 * signed out, provided by the configuration (no sign-in needed), not on the
 * operator's PATH, restricted by Chat policy, or no answer. */
export type AiProviderState =
  | "signed-in"
  | "signed-out"
  | "provided"
  | "restricted"
  | "not-installed"
  | "unknown";

export type AiProviderReading = Readonly<{
  provider: AiReadingProvider;
  state: AiProviderState;
  /** Codex signed out because the OpenAI sign-in it holds no longer works:
   * revoked, expired or stored without its account (`codexReading`). Only
   * with `signed-out`. */
  lapsed?: true;
  /** Codex signed in: a ChatGPT account or an API key. */
  method?: "chatgpt" | "api-key";
  /** The account's e-mail, when the CLI or provider names one. */
  account?: string;
}>;

/** The Environment's AI: provided by its Organization, connected by the
 * person, missing (every CLI answered and none can work), or not known. */
export type AiState = "organization" | "connected" | "missing" | "unknown";

export type AiReading = Readonly<{
  state: AiState;
  providers: readonly AiProviderReading[];
}>;

type Data = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Data =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** An e-mail as a label: one line, no control characters, at most 254. */
function email(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim();
  return clean !== "" &&
    clean.length <= 254 &&
    !/[\p{Cc}\s]/u.test(clean) &&
    clean.includes("@")
    ? clean
    : undefined;
}

// What Codex's `account/read` answers with an error when the configured
// provider needs an OpenAI sign-in and the one Codex holds no longer works
// (read in Codex 0.167.1: `codex-rs/login/src/auth/manager.rs`, the app-
// server's `account_processor/workspace_routing.rs` and the model
// provider's `account_state`). Each arises only where the provider requires
// OpenAI auth: a provider of the Organization's AI pool never checks a
// ChatGPT account, so these never stand for it.
// - The refresh of the ChatGPT tokens refused for good: "Your access token
//   could not be refreshed because your refresh token was revoked | has
//   expired | was already used. Please log out and sign in again.", "… could
//   not be refreshed. Please log out and sign in again." and "… because you
//   have since logged out or signed in to another account. Please sign in
//   again." (JSON-RPC -32603).
// - The account's check refused by OpenAI even after a refresh: "workspace
//   routing discovery unauthorized (401)" (-32603).
// - A ChatGPT sign-in stored without its plan, half written: "plan type is
//   required for chatgpt authentication" (-32600).
// Any other error is not known (fail closed, root decision 0201 point 4).
const codexLapsedSignIn: readonly RegExp[] = [
  /^Your access token could not be refreshed\b.*\bsign in again\.?$/i,
  /^workspace routing discovery unauthorized \(401\)$/i,
  /^plan type is required for chatgpt authentication$/i,
];

/** Whether an `account/read` error says the OpenAI sign-in is no longer
 * usable (`codexLapsedSignIn`), by its message alone. */
export function codexSignInLapsed(error: unknown): boolean {
  if (!isRecord(error) || typeof error.message !== "string") return false;
  const message = error.message.trim();
  return codexLapsedSignIn.some((pattern) => pattern.test(message));
}

/** Codex's `account/read` answer: its result (`{ account,
 * requiresOpenaiAuth }`), or the error it answered instead. An error that
 * says the OpenAI sign-in no longer works reads signed out (`lapsed`), so
 * Začínáme offers a new sign-in; any other error is not known. */
export function codexReading(
  result: unknown,
  error?: unknown,
): AiProviderReading {
  const unknown = { provider: "codex", state: "unknown" } as const;
  if (error !== undefined)
    return codexSignInLapsed(error)
      ? { provider: "codex", state: "signed-out", lapsed: true }
      : unknown;
  if (!isRecord(result)) return unknown;
  if (result.requiresOpenaiAuth === false)
    return { provider: "codex", state: "provided" };
  const account = result.account;
  if (account === null) return { provider: "codex", state: "signed-out" };
  if (!isRecord(account)) return unknown;
  if (account.type === "apiKey")
    return { provider: "codex", state: "signed-in", method: "api-key" };
  if (account.type === "chatgpt") {
    const label = email(account.email);
    return {
      provider: "codex",
      state: "signed-in",
      method: "chatgpt",
      ...(label === undefined ? {} : { account: label }),
    };
  }
  return unknown;
}

/** `claude auth status --json` as Claude Code prints it, whatever its exit
 * code: `loggedIn` true or false, and the e-mail. */
export function claudeReading(
  stdout: string,
  managed = false,
): AiProviderReading {
  let value: unknown;
  try {
    value = JSON.parse(stdout.trim());
  } catch {
    return { provider: "claude", state: "unknown" };
  }
  if (!isRecord(value) || typeof value.loggedIn !== "boolean")
    return { provider: "claude", state: "unknown" };
  if (!value.loggedIn) return { provider: "claude", state: "signed-out" };
  // A personal helper uses the same auth method as a managed one.
  if (
    managed &&
    (value.authMethod === "api_key_helper" ||
      value.apiKeySource === "apiKeyHelper")
  )
    return { provider: "claude", state: "provided" };
  const label = email(value.email);
  return {
    provider: "claude",
    state: "signed-in",
    ...(label === undefined ? {} : { account: label }),
  };
}

/** One Antigravity provider status cache entry read for an enabled instance. */
export type AntigravityCacheEntry = Readonly<{
  instanceId: string;
  cache: unknown;
}>;

/** Enabled Antigravity instance IDs in Lazurio Chat's `settings.json`
 * (`providerInstances`). Antigravity defaults to disabled in Chat, so an
 * instance counts only when `driver === "antigravity"` and enabled is true
 * (and neither `enabled` nor `config.enabled` is false). Safe filename
 * check prevents path traversal when reading `caches/<instanceId>.json`. */
export function enabledAntigravityInstances(
  settings: unknown,
): readonly string[] {
  if (!isRecord(settings) || !isRecord(settings.providerInstances)) return [];
  const enabled: string[] = [];
  for (const instanceId of Object.keys(settings.providerInstances).sort()) {
    if (
      instanceId === "" ||
      instanceId === "." ||
      instanceId === ".." ||
      /[/\\\0]/.test(instanceId)
    )
      continue;
    const entry = settings.providerInstances[instanceId];
    if (!isRecord(entry) || entry.driver !== "antigravity") continue;
    const configEnabled =
      isRecord(entry.config) && typeof entry.config.enabled === "boolean"
        ? entry.config.enabled
        : undefined;
    if (entry.enabled === false || configEnabled === false) continue;
    if ((entry.enabled ?? configEnabled ?? false) === true)
      enabled.push(instanceId);
  }
  return Object.freeze(enabled);
}

/** Antigravity's status from Lazurio Chat's enabled-instance caches:
 * signed in when at least one enabled instance matches its filename
 * (`instanceId`), has `driver === "antigravity"`, `enabled === true`,
 * `installed === true`, `status === "ready"`, and
 * `auth.status === "authenticated"`. Disabled instances are available for setup. */
export function antigravityReading(
  entries: readonly AntigravityCacheEntry[],
): AiProviderReading {
  for (const { instanceId, cache } of entries) {
    if (
      !isRecord(cache) ||
      cache.driver !== "antigravity" ||
      cache.instanceId !== instanceId ||
      cache.enabled !== true ||
      cache.installed !== true ||
      cache.status !== "ready" ||
      !isRecord(cache.auth) ||
      cache.auth.status !== "authenticated"
    )
      continue;
    const label = email(cache.auth.email);
    return Object.freeze({
      provider: "antigravity" as const,
      state: "signed-in" as const,
      ...(label === undefined ? {} : { account: label }),
    });
  }
  return Object.freeze({
    provider: "antigravity" as const,
    state: "signed-out" as const,
  });
}

/** The Environment's AI from its providers: provided wins (the Organization's
 * pool), then any sign-in; missing only when every provider answered that it
 * cannot work (signed out, restricted or not installed); otherwise not known. */
export function aiState(providers: readonly AiProviderReading[]): AiState {
  if (providers.some((reading) => reading.state === "provided"))
    return "organization";
  if (providers.some((reading) => reading.state === "signed-in"))
    return "connected";
  return providers.length > 0 &&
    providers.every(
      (reading) =>
        reading.state === "signed-out" ||
        reading.state === "not-installed" ||
        reading.state === "restricted",
    )
    ? "missing"
    : "unknown";
}

const states: readonly AiState[] = [
  "organization",
  "connected",
  "missing",
  "unknown",
];
const providerStates: readonly AiProviderState[] = [
  "signed-in",
  "signed-out",
  "provided",
  "restricted",
  "not-installed",
  "unknown",
];

/** `GET /api/ai` (`{ kind: "ai", state, providers }`) in its exact shape, or
 * null. A provider this page does not know is left out. */
export function parseAiAnswer(value: unknown): AiReading | null {
  if (
    !isRecord(value) ||
    value.kind !== "ai" ||
    !states.includes(value.state as AiState) ||
    !Array.isArray(value.providers)
  )
    return null;
  const providers: AiProviderReading[] = [];
  for (const entry of value.providers) {
    if (!isRecord(entry)) return null;
    if (
      typeof entry.provider !== "string" ||
      !isAiReadingProvider(entry.provider)
    )
      continue;
    if (!providerStates.includes(entry.state as AiProviderState)) return null;
    const method =
      entry.method === "chatgpt" || entry.method === "api-key"
        ? entry.method
        : undefined;
    const account = email(entry.account);
    const lapsed = entry.state === "signed-out" && entry.lapsed === true;
    providers.push(
      Object.freeze({
        provider: entry.provider,
        state: entry.state as AiProviderState,
        ...(lapsed ? { lapsed: true as const } : {}),
        ...(method === undefined ? {} : { method }),
        ...(account === undefined ? {} : { account }),
      }),
    );
  }
  return Object.freeze({
    state: value.state as AiState,
    providers: Object.freeze(providers),
  });
}
