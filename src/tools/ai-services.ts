import { join } from "node:path";
import { type ChatDefaults, chatDefaults } from "../chat/defaults";
import { restartCodexAppServer } from "../update/codex-app-server";
import {
  type AiProvider,
  type AiServices,
  aiProviders,
  type T3Mismatch,
  type T3Provider,
  type T3Reload,
} from "./ai";
import { aiProviderAllowed, allowedAiDrivers } from "./ai-probe";
import { resolveOnPath, signInLabel, type ToolRunner } from "./status";

// After `lazurio tools login codex|claude` confirmed the sign-in, the running
// services read it again (root decision 0201 point 4, F19's addendum of
// 2026-10-15): a running Codex app-server never rereads `auth.json`, and T3
// Code checks its providers only about every five minutes. So Lazurio
// restarts the Codex app-server unit it manages and asks T3 Code to turn the
// signed-in providers on and read them again (`t3 lazurio providers`,
// Lazurio/t3code#72), where `t3 lazurio capabilities` says it can.

const capabilitiesMs = 15_000;
// The command waits up to 60 s for the service (`t3 lazurio providers`):
// reading a provider's sign-in starts its CLI.
const providersMs = 70_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The first JSON object in a text: the whole of it, or what follows the
 * first `{` (the service's body inside `t3`'s error line). */
function objectIn(text: string): Record<string, unknown> | undefined {
  const start = text.indexOf("{");
  for (const candidate of [text.trim(), start < 0 ? "" : text.slice(start)]) {
    try {
      const value: unknown = JSON.parse(candidate.trim());
      if (isRecord(value)) return value;
    } catch {}
  }
  return undefined;
}

const label = (value: unknown, limit = 80) => {
  const text = signInLabel(value);
  return text === undefined ? undefined : text.slice(0, limit);
};

/** T3 Code's answer to `t3 lazurio providers` (`{version: 1, providers}`),
 * field by field; undefined when it is not that. */
export function t3ProvidersAnswer(
  stdout: string,
): readonly T3Provider[] | undefined {
  const value = objectIn(stdout);
  if (value?.version !== 1 || !Array.isArray(value.providers)) return undefined;
  const providers: T3Provider[] = [];
  for (const entry of value.providers.slice(0, 16)) {
    if (!isRecord(entry) || typeof entry.enabled !== "boolean")
      return undefined;
    const provider = label(entry.provider);
    const instanceId = label(entry.instanceId);
    const status = label(entry.status, 40);
    const auth = label(entry.auth, 40);
    if (
      provider === undefined ||
      instanceId === undefined ||
      status === undefined ||
      auth === undefined
    )
      return undefined;
    providers.push(
      Object.freeze({
        provider,
        instanceId,
        enabled: entry.enabled,
        status,
        auth,
      }),
    );
  }
  return Object.freeze(providers);
}

/** The flags of `t3 lazurio capabilities` the Platform reads, each by its
 * own consumer: the provider refresh here, the operator pairing of a browser
 * (`mintChatPairing` in launchpad/chat.ts, the decision of 2026-10-17), and
 * explicit native-lease pairing binding and bounded session extension
 * (`mintNativeChatPairing` and `enforceNativeChatLeases` in
 * launchpad/native-chat-pairing.ts, decision 0252). */
export type T3Capability =
  | "providerRefresh"
  | "operatorPairing"
  | "nativeLeaseBinding"
  | "nativeLeaseExtend"
  | "nativeLeaseAuthorization";

/** Whether this Environment's T3 Code says it offers every capability in
 * `capabilities`: `true` for each in the one JSON object `t3 lazurio
 * capabilities` prints (the Lazurio/t3code fork's versioned hosting contract,
 * which reads and changes nothing). A T3 Code without the command (a vanilla
 * upstream build), a failure, a timeout and any other answer are no. */
export async function t3OffersAll(
  t3: string,
  env: Readonly<Record<string, string>>,
  run: ToolRunner,
  capabilities: readonly T3Capability[],
): Promise<boolean> {
  if (capabilities.length === 0) return true;
  const answer = await run(
    [t3, "lazurio", "capabilities"],
    capabilitiesMs,
    env,
    {
      maxBytes: 16 * 1024,
    },
  ).catch(() => "timeout" as const);
  if (answer === "timeout" || answer.exitCode !== 0) return false;
  const parsed = objectIn(answer.stdout);
  if (
    capabilities.includes("nativeLeaseAuthorization") &&
    parsed?.version !== 1
  ) {
    return false;
  }
  return capabilities.every((capability) => parsed?.[capability] === true);
}

/** Whether this Environment's T3 Code says it offers `capability`: `true`
 * for it in the one JSON object `t3 lazurio capabilities` prints (the
 * Lazurio/t3code fork's versioned hosting contract, which reads and changes
 * nothing). A T3 Code without the command (a vanilla upstream build), a
 * failure, a timeout and any other answer are no. */
export async function t3Offers(
  t3: string,
  env: Readonly<Record<string, string>>,
  run: ToolRunner,
  capability: T3Capability,
): Promise<boolean> {
  return t3OffersAll(t3, env, run, [capability]);
}

/** The service's 409 `driver-mismatch` in `t3`'s error output. */
export function t3Mismatches(
  output: string,
): readonly T3Mismatch[] | undefined {
  const value = objectIn(output);
  if (value?.error !== "driver-mismatch") return undefined;
  const mismatches: T3Mismatch[] = [];
  for (const entry of Array.isArray(value.mismatches)
    ? value.mismatches.slice(0, 16)
    : []) {
    if (!isRecord(entry)) continue;
    const provider = label(entry.provider);
    const instanceId = label(entry.instanceId);
    const driver = label(entry.driver);
    if (provider && instanceId && driver)
      mismatches.push(Object.freeze({ provider, instanceId, driver }));
  }
  return Object.freeze(mismatches);
}

/** Asks this Environment's T3 Code to turn `providers` on and read their
 * sign-in again. */
export async function refreshT3Providers(
  input: Readonly<{
    providers: readonly AiProvider[];
    path: string | undefined;
    home: string | undefined;
    platform: string;
    run: ToolRunner;
  }>,
): Promise<T3Reload> {
  const t3 = await resolveOnPath("t3", input.path, input.platform);
  if (t3 === undefined || !input.home)
    return Object.freeze({ state: "not-installed" });
  const env: Record<string, string> = { HOME: input.home };
  if (input.path) env.PATH = input.path;
  if (!(await t3Offers(t3, env, input.run, "providerRefresh")))
    return Object.freeze({ state: "not-supported" });
  const requested = aiProviders.filter((tool) =>
    input.providers.includes(tool),
  );
  const request = JSON.stringify({ providers: requested, enable: true });
  const answer = await input
    .run(
      [
        t3,
        "lazurio",
        "providers",
        "--base-dir",
        join(input.home, ".t3"),
        request,
      ],
      providersMs,
      env,
      { maxBytes: 64 * 1024 },
    )
    .catch(() => "timeout" as const);
  if (answer === "timeout")
    return Object.freeze({ state: "failed", reason: "timeout" });
  if (answer.exitCode === 0) {
    const providers = t3ProvidersAnswer(answer.stdout);
    if (providers === undefined)
      return Object.freeze({ state: "failed", reason: "unreadable" });
    // Turned on is what T3 Code answers: an enabled instance of each CLI it
    // was asked about (Pablo's review of #441). Its sign-in may still be
    // being checked; that is reported, not required.
    const off = requested.filter(
      (cli) =>
        !providers.some((entry) => entry.provider === cli && entry.enabled),
    );
    return off.length > 0
      ? Object.freeze({
          state: "failed",
          reason: "not-enabled",
          providers: Object.freeze(off),
        })
      : Object.freeze({ state: "refreshed", providers });
  }
  const output = `${answer.stderr}\n${answer.stdout}`;
  const mismatches = t3Mismatches(output);
  if (mismatches !== undefined)
    return Object.freeze({ state: "driver-mismatch", mismatches });
  return Object.freeze({
    state: "failed",
    reason: /must be running/i.test(output) ? "not-running" : "refused",
  });
}

/** After a confirmed sign-in of `tool`: the Codex app-server unit restarted
 * (codex only), then T3 Code asked about every AI CLI signed in now, and
 * with the hosted Folder the Chat defaults applied again (F51's addendum of
 * 2026-11-24): the recommended model follows the AI signed in now, and T3
 * keeps a model the person chose. Not on a workstation, which has no
 * managed Chat. */
export async function reloadAiServices(
  input: Readonly<{
    tool: AiProvider;
    signedIn: readonly AiProvider[];
    path: string | undefined;
    home: string | undefined;
    platform: string;
    systemConfigDir?: string | undefined;
    run: ToolRunner;
    /** The process environment `systemctl --user` needs (its runtime
     * directory and bus). */
    env: Readonly<Record<string, string | undefined>>;
    /** The hosted Folder whose Chat defaults follow the sign-in; none on a
     * workstation. */
    folder?: string | undefined;
    /** Tests only: the Chat defaults' step. */
    chat?: typeof chatDefaults;
  }>,
): Promise<AiServices> {
  const allowed = await allowedAiDrivers({
    platform: input.platform,
    ...(input.systemConfigDir === undefined
      ? {}
      : { systemConfigDir: input.systemConfigDir }),
  });
  const appServer =
    input.tool === "codex"
      ? await restartCodexAppServer({
          platform: input.platform,
          env: input.env,
          run: input.run,
        }).catch(() => Object.freeze({ state: "failed" as const }))
      : undefined;
  const signedInProviders = input.signedIn.includes(input.tool)
    ? input.signedIn
    : [...input.signedIn, input.tool];
  const allowedProviders = signedInProviders.filter((provider) =>
    aiProviderAllowed(allowed, provider),
  );
  const t3 = await refreshT3Providers({
    providers: allowedProviders,
    path: input.path,
    home: input.home,
    platform: input.platform,
    run: input.run,
  }).catch(() =>
    Object.freeze({ state: "failed" as const, reason: "refused" as const }),
  );
  const chat =
    input.folder === undefined
      ? undefined
      : await (input.chat ?? chatDefaults)(
          {
            path: input.path,
            home: input.home,
            platform: input.platform,
            ...(input.systemConfigDir === undefined
              ? {}
              : { systemConfigDir: input.systemConfigDir }),
            run: input.run,
          },
          { apply: true, folder: input.folder },
        ).catch(
          (): ChatDefaults => ({
            kind: "chat-defaults",
            state: "unavailable",
            reason: "t3-defaults-unavailable",
          }),
        );
  return Object.freeze({
    ...(appServer === undefined ? {} : { appServer }),
    t3,
    ...(chat === undefined
      ? {}
      : {
          chat: {
            state: chat.state,
            ...(chat.ai === undefined ? {} : { ai: chat.ai }),
          },
        }),
  });
}
