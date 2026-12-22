import { lstat, readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import type { MachineEntry } from "../folder/machine-binding";
import { t3Offers } from "../tools/ai-services";
import type { ToolsEnvironment } from "../tools/overview";
import { resolveOnPath } from "../tools/status";
import { userUnitDirectory } from "../update/service-control";
import { type AdmittedPerson, isLazurioUsername, nobody } from "./hosted-trust";
import { t3codeUnit } from "./new-tab/memory";
import { ownerAnswerMs } from "./owner-answer";
import { isPublicEnvironment } from "./public-environment";

// Chat into T3 Code (launchpad-parity B8, slice P7), with every value from
// the recorded entry. The Launchpad runs as the same Machine user as T3
// Code, so it mints a one-time pairing token with T3's own CLI; whoever holds
// a shell on the Machine can mint the same token, and this only shortens the
// path for a browser the gateway already admitted. Nothing is recorded; the
// token is never logged, never in an error and never in a URL.
//
// The Environment pairs its own browser (decision of the Organization Admin,
// 2026-10-17, docs/launchpad-development.md "Chat entry"): T3 Code's web
// client asks `GET /.lazurio/chat/pairing` on its own origin whenever it has
// no session, so every way into Chat is paired. Since the addendum of
// 2026-10-31 that is the only way: the Launchpad's click and `lazurio chat
// link` follow the plain T3 Code origin, and nothing mints a pairing link.
// `mintChatPairing` mints T3's operator pairing where the installed T3 Code
// offers it, the standard one on a public Environment and on an older T3
// Code. The operator pairing's scopes are T3's own word; the standard one
// names its scopes itself (`standardPairingScopes`), so a newer T3 Code's
// wider default grant never reaches a browser paired here.
//
// Buddy GEN4's window on his own origin is the shared T3 Code (plan LZD-0033,
// R3) and pairs as the Chat. Buddy GEN3's own T3 Code, which paired apart, is
// gone with him (plan LZD-0033 R9).

/** The public parts of the recorded entry (`GET /api/entry`): the origins the
 * page links to, so the page composes none. The admission values (auth
 * endpoint, cookie name, ports) stay on the server. `mausbotOrigin` only on a
 * Machine that runs Lazurio MausBot; `browserOrigin` only where the gateway
 * routes the Environment browser's view (decision F38): the page opens the
 * view through `/.lazurio/browser.json`, never by this origin alone.
 * `audience` only on a public Environment (root decision 0204, decision
 * F55): the page then runs the demo onboarding and has no Integrace and no
 * Trezor; the server withholds them by the same recorded entry.
 * `buddyOrigin` only on an Osobní Prostředí whose entry names Buddy (decision
 * F60): the page knows from it that Buddy is here, also while the shell
 * document leaves his bubble out because he does not run yet (F60's addendum
 * of 2026-11-09). */
export type PublicEntry = Readonly<{
  launchpadOrigin: string;
  t3codeOrigin: string;
  moduleOriginTemplate: string;
  mausbotOrigin?: string;
  browserOrigin?: string;
  audience?: "public";
  buddyOrigin?: string;
}>;

export function publicEntry(entry: MachineEntry | null): PublicEntry | null {
  if (entry === null) return null;
  return Object.freeze({
    launchpadOrigin: entry.externalOrigin,
    t3codeOrigin: entry.t3codeOrigin,
    moduleOriginTemplate: entry.moduleOriginTemplate,
    ...(entry.mausbotOrigin === undefined
      ? {}
      : { mausbotOrigin: entry.mausbotOrigin }),
    ...(entry.browserOrigin === undefined
      ? {}
      : { browserOrigin: entry.browserOrigin }),
    ...(entry.audience === undefined ? {} : { audience: entry.audience }),
    ...(entry.buddyOrigin === undefined
      ? {}
      : { buddyOrigin: entry.buddyOrigin }),
  });
}

/** Where T3 Code's web client asks for a pairing on its own origin, a path
 * of the gateway's segment grammar it forwards here; answered for `GET`
 * only. */
export const chatPairingPath = "/.lazurio/chat/pairing";

/** T3's own CLI mints a 60-second single-use pairing. */
export const chatPairing = Object.freeze({
  command: "t3",
  ttl: "60s",
  timeoutMs: 15_000,
});
const credentialPattern = /^[A-Za-z0-9_-]{8,128}$/;
// When the token expires, as T3 prints it (`toISOString`, UTC).
const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

/** What a standard pairing grants: T3 Code v0.1.0's standard client scopes,
 * passed as `--scope`, which replaces T3's default set. From v0.1.1 that
 * default also holds access:read, access:write and relay:write
 * (pingdotgg/t3code#20432): a browser paired the standard way, a visitor's on
 * a public Environment above all, must never manage the Environment's access
 * or its T3 Connect (Lazurio/t3code#97). */
export const standardPairingScopes = Object.freeze([
  "orchestration:read",
  "orchestration:operate",
  "settings:write",
  "providers:manage",
  "environment:maintain",
  "preview:operate",
  "diagnostics:read",
  "terminal:read",
  "terminal:operate",
  "source-control:write",
  "filesystem:read",
  "filesystem:write",
  "relay:read",
] as const);

/** One browser's pairing, minted on this Machine: the answer of
 * `GET /.lazurio/chat/pairing` exactly. */
export type ChatPairing = Readonly<{
  kind: "chat-pairing";
  credential: string;
  expiresAt: string;
}>;

/** No pairing: no `t3` on PATH (nothing run), or the call failed. */
export type ChatPairingBlocked = Readonly<{
  kind: "blocked";
  reason: "t3-launcher-missing" | "t3-pairing-failed";
}>;

/** The label of a minted pairing, which T3 Code's Settings → Connections
 * shows beside the session, so a person sees whose browser each one is:
 * `Lazurio · <username>` for the person the gateway's admission named, and
 * `Lazurio` where it names nobody (a session from before the Lazurio
 * username, `lazurio chat link` in a terminal). The username counts only by
 * its own rule (`isLazurioUsername`: 3 to 39 lowercase letters, digits and
 * single dashes), so the label is at most 49 characters of plain text that
 * no command line reads as an option; T3's `--label` takes any non-empty
 * trimmed text. */
export function chatPairingLabel(person: AdmittedPerson = nobody): string {
  return isLazurioUsername(person.username)
    ? `Lazurio · ${person.username}`
    : "Lazurio";
}

/** Whether a request is a page's own script fetching on its own origin, the
 * one request the self-pairings answer (`GET /.lazurio/chat/pairing` and
 * `GET /.lazurio/mausbot/pairing`): `Sec-Fetch-Site:
 * same-origin`, the mode of a script's fetch (`cors` or `same-origin`) in
 * `Sec-Fetch-Mode`, and no prefetch or prerender named by `Sec-Purpose` or
 * the older `Purpose`. A browser sets these headers itself; no page's script
 * can. So a navigation (a link, a bookmark, a typed address), a subresource
 * (`no-cors`), a speculative load, another site and a client that sends no
 * Fetch Metadata mint nothing. A rule after admission, never an access
 * decision: whom the gateway admits decides who may enter. */
export function isOwnScriptFetch(headers: Headers): boolean {
  const mode = headers.get("sec-fetch-mode");
  const purpose = `${headers.get("sec-purpose") ?? ""};${headers.get("purpose") ?? ""}`;
  return (
    headers.get("sec-fetch-site") === "same-origin" &&
    (mode === "cors" || mode === "same-origin") &&
    !/\bpre(?:fetch|render)\b/i.test(purpose)
  );
}

/** Use only the installed Chat unit (F29). Its T3CODE_HOME and the
 * runtime it starts must agree before the CLI can write a pairing. Older
 * installations without this unit keep the original default. */
async function pairingBaseDir(
  home: string,
  environment: ToolsEnvironment,
): Promise<string | undefined> {
  const standard = join(home, ".t3");
  if (environment.platform !== "linux") return standard;
  const units = userUnitDirectory({
    HOME: home,
    XDG_CONFIG_HOME: environment.xdg?.XDG_CONFIG_HOME,
  });
  if (!units) return undefined;
  const unit = join(units, t3codeUnit);
  const info = await lstat(unit).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return standard;
  if (!info.isFile() || info.size > 64 * 1024) return undefined;

  const text = await readFile(unit, "utf8");
  const homes = [...text.matchAll(/^Environment=T3CODE_HOME=(.*)$/gm)];
  const starts = [...text.matchAll(/^ExecStart=(.*)$/gm)];
  if (homes.length !== 1 || starts.length !== 1) return undefined;

  // Match the launcher's unit format. Like T3's systemdUnsafeValue,
  // reject quotes, backslashes and control characters in the executable.
  const runtime =
    /^("?)([^"]+)\/runtime\/versions\/[\w.+-]+\/t3\1 __service-launcher$/.exec(
      starts[0]?.[1] ?? "",
    );
  const encoded = runtime?.[2];
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the installer rejects these characters
  if (!encoded || /[\x00-\x1f\x7f"'\\]/.test(encoded)) return undefined;
  const quote = /\s/.test(encoded) ? '"' : "";
  const base = encoded.replaceAll("%%", "%");
  if (
    runtime?.[1] !== quote ||
    homes[0]?.[1] !== `${quote}${encoded}${quote}` ||
    base.replaceAll("%", "%%") !== encoded
  )
    return undefined;
  return dirname(base) === home && normalize(base) === base ? base : undefined;
}

/** A fresh pairing of one browser with this Machine's T3 Code, for `person`
 * (the label). `t3` is the launcher on this process's PATH (Machines
 * DEV-6624, `~/.local/bin/t3`); without it the answer is
 * `t3-launcher-missing` and nothing runs. Where the installed T3 Code says
 * it offers its operator pairing (`operatorPairing` in `t3 lazurio
 * capabilities`, read as the provider refresh reads it), that is `t3 lazurio
 * pairing`, Team Environments included; on a public Environment, and with a
 * T3 Code that does not say so, it is the standard `t3 auth pairing create`,
 * and a public Environment does not even ask. The standard one grants
 * `standardPairingScopes` only (a T3 Code that refuses `--scope` pairs
 * nobody). Both print the same JSON: the standard one with
 * `--json`, the operator one always, and it takes no `--json`
 * (Lazurio/t3code#84; T3's CLI refuses a flag it does not know). Any failure
 * is `t3-pairing-failed`: the output can hold the credential and is never
 * passed on. */
export async function mintChatPairing(
  entry: MachineEntry,
  environment: ToolsEnvironment,
  person: AdmittedPerson = nobody,
): Promise<ChatPairing | ChatPairingBlocked> {
  const launcher = await resolveOnPath(
    chatPairing.command,
    environment.path,
    environment.platform,
  );
  if (launcher === undefined)
    return Object.freeze({ kind: "blocked", reason: "t3-launcher-missing" });
  const failed = Object.freeze({
    kind: "blocked" as const,
    reason: "t3-pairing-failed" as const,
  });
  if (!environment.home) return failed;
  const env: Record<string, string> = { HOME: environment.home };
  if (environment.path) env.PATH = environment.path;
  try {
    const base = await pairingBaseDir(environment.home, environment);
    if (!base) return failed;
    const operator =
      !isPublicEnvironment(entry) &&
      (await t3Offers(launcher, env, environment.run, "operatorPairing"));
    const result = await environment.run(
      [
        launcher,
        ...(operator ? ["lazurio", "pairing"] : ["auth", "pairing", "create"]),
        "--base-dir",
        base,
        "--ttl",
        chatPairing.ttl,
        "--label",
        chatPairingLabel(person),
        ...(operator
          ? []
          : [
              "--json",
              ...standardPairingScopes.flatMap((scope) => ["--scope", scope]),
            ]),
      ],
      chatPairing.timeoutMs,
      env,
    );
    if (result === "timeout" || result.exitCode !== 0) return failed;
    return pairingOf(result.stdout) ?? failed;
  } catch {
    return failed;
  }
}

/** The pairing a T3 call printed (`t3 auth pairing create --json`, `t3
 * lazurio pairing`): its `credential` and `expiresAt`, each of its own shape,
 * and nothing else of T3's answer; null for anything else. */
function pairingOf(stdout: string): ChatPairing | null {
  let answer: { credential?: unknown; expiresAt?: unknown } | null;
  try {
    answer = JSON.parse(stdout);
  } catch {
    return null;
  }
  const credential = answer?.credential;
  const expiresAt = answer?.expiresAt;
  if (
    typeof credential !== "string" ||
    !credentialPattern.test(credential) ||
    typeof expiresAt !== "string" ||
    !instantPattern.test(expiresAt) ||
    Number.isNaN(Date.parse(expiresAt))
  )
    return null;
  return Object.freeze({ kind: "chat-pairing", credential, expiresAt });
}

// Whether Chat on this Environment takes a prepared prompt by link
// (Lazurio/t3code#35): "+ Nový modul" then opens Chat with the prompt's id
// in the link and copies nothing; otherwise the prompt goes to the clipboard
// as before. The one honest source is the T3 Code installed here: the
// Launchpad asks the `t3` launcher the pairing runs for its version, and
// only a Lazurio fork release says yes: the hand-off is in every fork
// release from stable 0.0.45-lazurio.2 and preview 0.0.45-preview.20261004.1,
// older than any T3 Code an Environment runs. Any
// failure, a vanilla upstream build or an unknown shape is no, so the
// clipboard is the fallback, never the guess.

/** A Lazurio T3 Code fork release, per channel (`X.Y.Z-lazurio.N` stable,
 * `X.Y.Z-preview.YYYYMMDD.N` preview, the fork's release runbook). */
const forkVersion =
  /^v?\d{1,6}\.\d{1,6}\.\d{1,6}-(?:lazurio\.\d{1,6}|preview\.\d{8}\.\d{1,6})$/;

/** Whether a T3 Code version is a Lazurio fork release, whose Chat takes a
 * prepared prompt by link. A vanilla upstream version and any other shape
 * are no. */
export function chatTakesPromptsAt(version: string): boolean {
  return forkVersion.test(version);
}

/** The version `t3 --version` prints (`t3 v0.1.2-lazurio.3`): its one token
 * of a fork release's shape, or null. */
export function t3Version(stdout: string): string | null {
  const tokens = stdout
    .split(/\s+/)
    .filter(
      (token) => forkVersion.test(token) || /^v?\d+\.\d+\.\d+$/.test(token),
    );
  return tokens.length === 1 ? (tokens[0] as string).replace(/^v/, "") : null;
}

/** Whether this Environment's Chat takes a prepared prompt by link, from
 * `t3 --version` of the launcher on this process's PATH (the one the pairing
 * runs). Kept as long as an Organization Owner answer; one call at a time. */
export function createChatPromptCheck(
  environment: ToolsEnvironment,
  now: () => number = Date.now,
  cacheMs = ownerAnswerMs,
) {
  let known: Readonly<{ accepted: boolean; until: number }> | null = null;
  let asking: Promise<boolean> | null = null;
  async function ask(): Promise<boolean> {
    const launcher = await resolveOnPath(
      chatPairing.command,
      environment.path,
      environment.platform,
    );
    if (launcher === undefined || !environment.home) return false;
    const env: Record<string, string> = { HOME: environment.home };
    if (environment.path) env.PATH = environment.path;
    try {
      const result = await environment.run(
        [launcher, "--version"],
        chatPairing.timeoutMs,
        env,
      );
      if (result === "timeout" || result.exitCode !== 0) return false;
      const version = t3Version(result.stdout);
      return version !== null && chatTakesPromptsAt(version);
    } catch {
      return false;
    }
  }
  return {
    async accepted(): Promise<boolean> {
      if (known !== null && known.until > now()) return known.accepted;
      asking ??= ask()
        .catch(() => false)
        .then((accepted) => {
          known = { accepted, until: now() + cacheMs };
          asking = null;
          return accepted;
        });
      return asking;
    },
  };
}

/** Why `lazurio chat link` answers without a pairing: T3 Code pairs the
 * browser itself (the addendum of 2026-10-31 to the decision of 2026-10-17),
 * or there is no recorded entry. A contract for automation: never renamed or
 * reused. `plain-requested`, `t3-launcher-missing` and `t3-pairing-failed`
 * were the reasons while the command minted a pairing link; they are
 * retired, not reused. */
export const chatLinkReasons = ["t3-pairs-itself", "not-hosted"] as const;
export type ChatLinkReason = (typeof chatLinkReasons)[number];

/** The answer of `lazurio chat link` (B8's CLI, C.5 item 10): the plain T3
 * Code origin the Launchpad's Chat entry follows, which pairs the browser
 * itself; no link at all without a recorded entry. `pairing` stays in the
 * shape, always false: the command mints nothing. */
export type ChatLinkAnswer =
  | Readonly<{
      kind: "chat-link";
      url: string;
      pairing: false;
      reason: "t3-pairs-itself";
    }>
  | Readonly<{
      kind: "chat-link";
      url: null;
      pairing: false;
      reason: "not-hosted";
    }>;

export function chatLinkAnswer(entry: MachineEntry | null): ChatLinkAnswer {
  const recorded = publicEntry(entry);
  return recorded === null
    ? Object.freeze({
        kind: "chat-link",
        url: null,
        pairing: false,
        reason: "not-hosted",
      })
    : Object.freeze({
        kind: "chat-link",
        url: recorded.t3codeOrigin,
        pairing: false,
        reason: "t3-pairs-itself",
      });
}
