import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { acquireFileLock, type FileLock } from "../platform/flock";
import { readOwnFile, replaceFile } from "../ssh-access/environments";
import { chatT3Home } from "../t3-links/settings";
import { t3OffersAll } from "../tools/ai-services";
import type { ToolsEnvironment } from "../tools/overview";
import { resolveOnPath } from "../tools/status";
import { chatPairing } from "./chat";
import { isLazurioUsername } from "./hosted-trust";

// Dedicated native Lazurio Chat pairing and target-enforced five-minute
// revocation (decisions 0157, 0214 and 0252):
//
// - Browser cookie self-pairing stays untouched on `GET /.lazurio/chat/pairing`.
// - Native clients (Lazurio App and native Chat clients) pair through the
//   Environment's gateway helper, which authenticates the client, holds the
//   bounded `<= 300s` lease (and `<= 28800s` session ceiling), and calls
//   Launchpad on loopback (`POST /api/internal/native-chat/pairing`) to mint a
//   one-time T3 pairing token.
// - Launchpad verifies the lease server-to-server against the gateway helper
//   (`GET /native-chat/lease/<leaseId>`), persists the lease record in
//   `~/.local/state/lazurio/native-chat-leases.json` (0600, kernel `flock`)
//   BEFORE minting, requires BOTH `nativeLeaseBinding: true` and
//   `nativeLeaseExtend: true` from `t3 lazurio capabilities` (failing closed
//   without guessing), clamps the stored local lease deadline to
//   `<= min(incomingExpiresAt, sessionExpiresAt, now + 240s)` (reserving a 60s
//   enforcement & stream-closure budget within the 300s 0252 limit), clamps
//   `--ttl` to `min(60, floor((leaseExpiresAt - now) / 1000))`, and binds the
//   exact absolute UTC deadline in T3 via:
//     `t3 lazurio pairing --base-dir <dir> --ttl <sec>s --lease-id <leaseId> --session-expires-at <ISO-UTC> --label "..." --json`
// - Every T3 session created from that pairing carries the exact subject
//   `lazurio-native-lease:<leaseId>` in `t3 auth session list --json` and an
//   exact target-side `auth_sessions.expires_at` bound to the clamped
//   `<= 240s` lease deadline (never an 8-hour TTL). On periodic enforcement,
//   confirmed helper renewals advance live sessions forward via
//   `t3 lazurio lease-extend --base-dir <dir> --lease-id <leaseId> --expires-at <ISO-UTC> --json`
//   (strictly `<= min(helper.expiresAt, sessionExpiresAt, now + 240s)`), only
//   advancing local `expiresAt` when `lease-extend` succeeds.
// - Revocation under decision 0252 is enforced locally on the target
//   Environment: on explicit revoke (`POST /api/internal/native-chat/revoke`),
//   helper refusal (`404` / inactive), local wall-clock UTC expiry
//   (`expiresAt <= now` or `sessionExpiresAt <= now`, including during an
//   authority/network outage or immediately upon waking from offline before
//   serving requests), or damaged state, Launchpad persists bounded revocation
//   tombstones (`revokedLeases`) under the file lock, revokes all unspent
//   `pairingIds` FIRST and THEN lists and revokes every session whose
//   `subject === "lazurio-native-lease:<leaseId>"`. Even if `t3 auth session
//   revoke` fails or times out repeatedly, the session's target-side
//   `auth_sessions.expires_at` is never extended past the last confirmed
//   `<= 240s` lease deadline, stopping WS/RPC traffic at `<= 240s` and SSE
//   streams at `<= 240s + 30s = 270s <= 300s`.
// - On empty Environments (no state file or zero active leases), the 15-second
//   background enforcement loop returns immediately with zero `t3` spawns.

export const nativeChatPairingPath = "/api/internal/native-chat/pairing";
export const nativeChatRevokePath = "/api/internal/native-chat/revoke";
export const defaultNativeChatLeaseCheckUrl =
  "http://127.0.0.1:4182/native-chat/lease";

/** Explicit subject prefix set by `t3 lazurio pairing --lease-id <leaseId>`. */
export const nativeLeaseSubjectPrefix = "lazurio-native-lease:";

/** Allowed native chat admission grant kinds across all Environment kinds. */
export const nativeChatGrants = Object.freeze([
  "assignee",
  "service",
  "team-member",
] as const);
export type NativeChatGrant = (typeof nativeChatGrants)[number];

/** Hard ceiling for any native chat lease under decision 0252 (five minutes). */
export const maxNativeChatLeaseSeconds = 300;
export const maxNativeChatLeaseMs = maxNativeChatLeaseSeconds * 1_000;
/** Reserved enforcement & stream-closure budget within the 300-second 0252
 * limit: 15s polling tick + 15s concurrent helper/CLI revocation + 30s T3
 * linked-thread SSE re-check window. */
export const nativeChatEnforcementBudgetSeconds = 60;
export const nativeChatEnforcementBudgetMs =
  nativeChatEnforcementBudgetSeconds * 1_000;
/** Effective local lease deadline ceiling stored and returned by Launchpad
 * (`300s - 60s = 240s`) so end-to-end revocation stays strictly within 300s
 * even if a push-revoke is lost immediately after renewal. */
export const maxEffectiveNativeChatLeaseSeconds =
  maxNativeChatLeaseSeconds - nativeChatEnforcementBudgetSeconds;
export const maxEffectiveNativeChatLeaseMs =
  maxEffectiveNativeChatLeaseSeconds * 1_000;
/** Hard ceiling for any native chat session lifetime (eight hours). */
export const maxNativeChatSessionSeconds = 28_800;
export const maxNativeChatSessionMs = maxNativeChatSessionSeconds * 1_000;
/** Maximum lifetime of a minted one-time native pairing credential (seconds). */
export const maxNativeChatPairingTtlSeconds = 60;
/** How long an in-flight `t3 lazurio pairing` marker stays active before being
 * treated as abandoned/crashed during enforcement (matches the 60s max pairing
 * credential lifetime). */
export const nativeChatInFlightMintTtlMs =
  maxNativeChatPairingTtlSeconds * 1_000;
/** How long revocation tombstones are retained before pruning (24 hours,
 * strictly exceeding the 8-hour session ceiling). */
export const nativeChatRevokedTombstoneTtlMs = 24 * 60 * 60_000;
const maxRevokedLeaseTombstones = 4_096;
/** How often the target Environment reconciles and enforces native chat leases. */
export const nativeChatLeaseEnforceEveryMs = 15_000;
/** Per-request timeout for loopback helper lease checks (ms). */
export const nativeChatHelperTimeoutMs = 2_000;
/** Tight timeout for T3 CLI revocation calls so one stalled invocation cannot
 * consume the 60-second enforcement budget (ms). */
export const nativeChatCliRevokeTimeoutMs = 5_000;
/** Legacy unowned sessions whose lifetime exceeds 30 days (e.g. 365-day TTL). */
export const legacySessionThresholdMs = 30 * 24 * 60 * 60_000;
/** Label prefix given to native app pairings. */
export const nativeChatPairingLabelPrefix = "Lazurio App";

export const nativeChatLeaseIdPattern = /^[A-Za-z0-9_-]{16,128}$/;
export const nativeChatUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const githubOrgIdPattern = /^[1-9][0-9]{0,19}$/;
const nativeLeaseSessionSubjectPattern =
  /^lazurio-native-lease:([A-Za-z0-9_-]{16,128})$/;
const idTokenPattern = /^[A-Za-z0-9_-]{1,128}$/;
const credentialPattern = /^[A-Za-z0-9._~+/=-]{8,512}$/;
const utcInstantPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:Z|\+00:00)$/;
const loopbackCheckUrlPattern =
  /^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}(?:\/[A-Za-z0-9._~-]+)+$/;
const maxHelperBodyBytes = 4_096;
const maxPairingBodyBytes = 4_096;
const maxRevokeBodyBytes = 4_096;
const defaultLockTimeoutMs = 10_000;
const cliTimeoutMs = 30_000;

const pairingBodyAllowedKeys = new Set([
  "leaseId",
  "subject",
  "grant",
  "expiresAt",
  "sessionExpiresAt",
  "organization",
  "username",
]);
const helperAnswerAllowedKeys = new Set([
  "active",
  "leaseId",
  "subject",
  "grant",
  "expiresAt",
  "sessionExpiresAt",
  "organization",
  "username",
]);

export function isNativeChatGrant(value: unknown): value is NativeChatGrant {
  return value === "assignee" || value === "service" || value === "team-member";
}

export function isValidNativeChatOrganization(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (nativeChatUuidPattern.test(value) || githubOrgIdPattern.test(value))
  );
}

export function nativeLeaseSessionSubject(leaseId: string): string {
  return `${nativeLeaseSubjectPrefix}${leaseId}`;
}

export function isNativeLeaseSessionSubject(subject: string): boolean {
  return nativeLeaseSessionSubjectPattern.test(subject);
}

export function leaseIdFromSessionSubject(subject: string): string | null {
  const match = nativeLeaseSessionSubjectPattern.exec(subject);
  return match?.[1] ?? null;
}

/** True when a T3 pairing subject (`lazurio-native-lease:<leaseId>` or
 * `lazurio-native-lease:<leaseId>;exp=...` / `;ttl=...`) belongs strictly to
 * `leaseId`. */
export function pairingSubjectMatchesLease(
  subject: string,
  leaseId: string,
): boolean {
  const prefix = nativeLeaseSessionSubject(leaseId);
  return subject === prefix || subject.startsWith(`${prefix};`);
}

function isNativeLeasePairingSubject(subject: string): boolean {
  if (!subject.startsWith(nativeLeaseSubjectPrefix)) return false;
  const rest = subject.slice(nativeLeaseSubjectPrefix.length);
  const semi = rest.indexOf(";");
  const leaseId = semi === -1 ? rest : rest.slice(0, semi);
  return nativeChatLeaseIdPattern.test(leaseId);
}

export function isValidNativeChatLeaseCheckUrl(value: string): boolean {
  return value.length <= 128 && loopbackCheckUrlPattern.test(value);
}

/** Derive the native chat lease check URL from an explicit override, env var,
 * an existing loopback helper URL (e.g. `computers.sessionCheckUrl`), or the
 * standard local helper address on hosted non-public Environments. */
export function resolveNativeChatLeaseCheckUrl(options: {
  explicit?: string | undefined;
  envUrl?: string | undefined;
  computersCheckUrl?: string | undefined;
  hostedNonPublic: boolean;
}): string | null {
  if (
    options.explicit !== undefined &&
    isValidNativeChatLeaseCheckUrl(options.explicit)
  )
    return options.explicit;
  if (
    options.envUrl !== undefined &&
    isValidNativeChatLeaseCheckUrl(options.envUrl)
  )
    return options.envUrl;
  if (
    options.computersCheckUrl !== undefined &&
    isValidNativeChatLeaseCheckUrl(options.computersCheckUrl)
  ) {
    const origin = new URL(options.computersCheckUrl).origin;
    return `${origin}/native-chat/lease`;
  }
  return options.hostedNonPublic ? defaultNativeChatLeaseCheckUrl : null;
}

export const nativeChatLeasesStatePath = (home: string) =>
  join(home, ".local", "state", "lazurio", "native-chat-leases.json");
const nativeChatLeasesLockPath = (home: string) =>
  join(home, ".local", "state", "lazurio", "native-chat-leases.lock");

export type ConfirmedNativeChatLease = Readonly<{
  leaseId: string;
  subject: string;
  organization: string | null;
  grant: NativeChatGrant;
  username: string | null;
  expiresAt: string;
  sessionExpiresAt: string;
}>;

export type LeaseCheckAnswer =
  | Readonly<{ kind: "confirmed"; lease: ConfirmedNativeChatLease }>
  | Readonly<{ kind: "unconfirmed" }>
  | Readonly<{ kind: "unavailable" }>;

export type NativeChatLeaseRecord = Readonly<{
  leaseId: string;
  subject: string;
  organization: string | null;
  grant: NativeChatGrant;
  username: string | null;
  issuedAt: string;
  expiresAt: string;
  sessionExpiresAt: string;
  pairingIds: readonly string[];
  revoking: boolean;
  /** True when a failed/timed-out/busy mint may have left an unindexed pairing
   * in T3 and lease-scoped pairing discovery + revocation has not yet been
   * confirmed. */
  pairingSweepPending?: boolean | undefined;
  /** Active in-flight `t3 lazurio pairing` calls (`mintId -> expiry ISO UTC`)
   * recorded before spawning T3 so concurrent malformed-output cleanup on
   * another lease never revokes this lease's unindexed pairing. */
  inFlightMints?: Readonly<Record<string, string>> | undefined;
  /** True when this lease was minted with `--native-lease-authorization-v1`
   * (decision 0252). Omitted on legacy leases; once true, every subsequent
   * `t3 lazurio lease-extend` for this lease must use
   * `--native-lease-authorization-v1` and fail closed if T3 lacks
   * `nativeLeaseAuthorization: true`. */
  nativeLeaseAuthorizationV1?: true | undefined;
}>;

export type NativeChatLeasesState = Readonly<{
  version: 1;
  leases: Readonly<Record<string, NativeChatLeaseRecord>>;
  /** Bounded tombstones (`leaseId -> revokedAt ISO UTC`), pruned after 24h,
   * preventing stale in-flight or post-revoke mints from resurrecting a
   * revoked lease. */
  revokedLeases?: Readonly<Record<string, string>> | undefined;
  /** Monotonic revocation sequence incremented on every revocation call so
   * pairing requests detect concurrent `subject`/`organization`/`all`
   * revocations that raced with helper confirmation. */
  revocationSeq?: number | undefined;
}>;

export const emptyNativeChatLeasesState: NativeChatLeasesState = Object.freeze({
  version: 1,
  leases: Object.freeze({}),
  revokedLeases: Object.freeze({}),
  revocationSeq: 0,
});

export type RecordedLeaseState =
  | Readonly<{ kind: "recorded"; state: NativeChatLeasesState }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "damaged" }>;

export type T3SessionInfo = Readonly<{
  sessionId: string;
  subject: string;
  label: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
}>;

export type T3PairingInfo = Readonly<{
  id: string;
  label: string | null;
  subject: string | null;
}>;

export type LegacyChatSession = Readonly<{
  sessionId: string;
  subject: string;
  label: string | null;
  issuedAt: string;
  expiresAt: string;
  lifetimeDays: number;
}>;

export type NativeChatIssuanceEvent = Readonly<{
  event: "lazurio.native_chat_pairing.issued";
  leaseId: string;
  subject: string;
  organization: string | null;
  grant: NativeChatGrant;
  pairingId: string;
  issuedAt: string;
  expiresAt: string;
  sessionExpiresAt: string;
  pairingTtlSeconds: number;
}>;

export type NativeChatEnforceReport = Readonly<{
  result: "enforced" | "closed-damaged" | "t3-missing" | "busy" | "failed";
  activeLeases: number;
  expiredLeases: number;
  revokedLeases: number;
  revokedSessions: number;
  pendingRetries: number;
  legacySessions: readonly LegacyChatSession[];
  revokedLegacySessions: number;
}>;

export type EnforceNativeChatLeasesOptions = Readonly<{
  skipHelperRefresh?: boolean;
  auditLegacy?: boolean;
  revokeLegacy?: boolean;
}>;

export type NativeChatRevokeSelector =
  | Readonly<{ leaseId: string }>
  | Readonly<{ subject: string }>
  | Readonly<{ organization: string }>
  | Readonly<{ all: true }>;

export type NativeChatRevokeReport = Readonly<{
  result: "revoked" | "t3-missing" | "busy" | "failed";
  revokedLeases: number;
  revokedSessions: number;
}>;

export type NativeChatPairingSeams = Readonly<{
  tools: ToolsEnvironment;
  now: () => number;
  uid: number | undefined;
  leaseCheckUrl: string | null;
  assignedSubject?: string | null | undefined;
  machineKind?: string | null | undefined;
  fetcher?:
    | ((input: string, init: RequestInit) => Promise<Response>)
    | undefined;
  onIssued?: ((record: NativeChatIssuanceEvent) => void) | undefined;
  lockTimeoutMs?: number | undefined;
  /** Opt-in activation for `--native-lease-authorization-v1` on newly minted
   * native chat leases (decision 0252). Trusted composition only (never HTTP
   * input); defaults to `false` so rollout stays decoupled from code
   * deployment. Already-persisted `v1` leases remain bound to `v1` even when
   * this activation switch is false. */
  nativeLeaseAuthorizationV1?: boolean | undefined;
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every((item) => typeof item === "string" && idTokenPattern.test(item));

const iso = (ms: number) => new Date(ms).toISOString();

/** Strictly parse a UTC RFC3339/ISO-8601 instant (`Z` or `+00:00`), rejecting
 * calendar rollovers such as `2026-02-30` and non-UTC offsets. */
export function parseUtcInstant(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = utcInstantPattern.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  const check = new Date(parsed);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  )
    return null;
  return parsed;
}

/** Compute the integer-second pairing TTL strictly bounded to
 * `min(60, floor((leaseExpiresAtMs - nowMs) / 1000))`. Returns null when
 * fewer than 1 second remains before the clamped absolute lease deadline. */
export function computeNativeChatPairingTtlSeconds(
  leaseExpiresAtMs: number,
  nowMs: number,
): number | null {
  const remainingSec = Math.floor((leaseExpiresAtMs - nowMs) / 1_000);
  if (remainingSec < 1) return null;
  return Math.min(maxNativeChatPairingTtlSeconds, remainingSec);
}

function jsonFrom(stdout: string, open: "[" | "{"): unknown {
  const lines = stdout.split("\n");
  const start = lines.findIndex((line) => line.trimStart().startsWith(open));
  if (start === -1) return undefined;
  try {
    return JSON.parse(lines.slice(start).join("\n"));
  } catch {
    return undefined;
  }
}

export function nativeChatPairingLabel(username: string | null): string {
  return username !== null && isLazurioUsername(username)
    ? `${nativeChatPairingLabelPrefix} · ${username}`
    : nativeChatPairingLabelPrefix;
}

function leasePermittedForEnvironment(
  lease: Pick<ConfirmedNativeChatLease, "subject" | "grant">,
  options?: Readonly<{
    assignedSubject?: string | null | undefined;
    machineKind?: string | null | undefined;
  }>,
): boolean {
  if (options?.machineKind === "personal-vm" && lease.grant !== "assignee")
    return false;
  if (
    lease.grant === "assignee" &&
    options?.assignedSubject !== undefined &&
    options.assignedSubject !== null &&
    lease.subject !== options.assignedSubject
  )
    return false;
  return true;
}

function parseOptionalOrganization(
  value: unknown,
): Readonly<{ ok: true; value: string | null }> | Readonly<{ ok: false }> {
  if (value === undefined || value === null) return { ok: true, value: null };
  return isValidNativeChatOrganization(value)
    ? { ok: true, value }
    : { ok: false };
}

function parseOptionalUsername(
  value: unknown,
): Readonly<{ ok: true; value: string | null }> | Readonly<{ ok: false }> {
  if (value === undefined || value === null) return { ok: true, value: null };
  return typeof value === "string" && isLazurioUsername(value)
    ? { ok: true, value }
    : { ok: false };
}

/** Validate the loopback JSON request body for
 * `POST /api/internal/native-chat/pairing`. */
export function parseNativeChatPairingBody(
  text: string,
  nowMs: number,
): ConfirmedNativeChatLease | null {
  if (text.length === 0 || text.length > maxPairingBodyBytes) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  for (const key of Object.keys(value)) {
    if (!pairingBodyAllowedKeys.has(key)) return null;
  }
  const { leaseId, subject, grant, expiresAt, sessionExpiresAt } = value;
  if (
    typeof leaseId !== "string" ||
    !nativeChatLeaseIdPattern.test(leaseId) ||
    typeof subject !== "string" ||
    !nativeChatUuidPattern.test(subject) ||
    !isNativeChatGrant(grant)
  )
    return null;
  const expiresAtMs = parseUtcInstant(expiresAt);
  const sessionExpiresAtMs = parseUtcInstant(sessionExpiresAt);
  if (
    expiresAtMs === null ||
    sessionExpiresAtMs === null ||
    expiresAtMs <= nowMs ||
    expiresAtMs > nowMs + maxNativeChatLeaseMs ||
    sessionExpiresAtMs <= nowMs ||
    sessionExpiresAtMs > nowMs + maxNativeChatSessionMs
  )
    return null;
  const organization = parseOptionalOrganization(value.organization);
  const username = parseOptionalUsername(value.username);
  if (!organization.ok || !username.ok) return null;
  return Object.freeze({
    leaseId,
    subject,
    organization: organization.value,
    grant,
    username: username.value,
    expiresAt: iso(expiresAtMs),
    sessionExpiresAt: iso(sessionExpiresAtMs),
  });
}

/** Validate the gateway helper's loopback confirmation for
 * `GET /native-chat/lease/<leaseId>`. */
export function readLeaseCheckAnswer(
  status: number,
  body: unknown,
  leaseId: string,
  nowMs: number,
  options?: Readonly<{
    assignedSubject?: string | null | undefined;
    machineKind?: string | null | undefined;
  }>,
): LeaseCheckAnswer {
  if (status >= 500) return { kind: "unavailable" };
  if (status !== 200 || !isRecord(body)) return { kind: "unconfirmed" };
  for (const key of Object.keys(body)) {
    if (!helperAnswerAllowedKeys.has(key)) return { kind: "unconfirmed" };
  }
  if (body.active !== true) return { kind: "unconfirmed" };
  if (body.leaseId !== undefined && body.leaseId !== leaseId)
    return { kind: "unconfirmed" };
  const { subject, grant, expiresAt, sessionExpiresAt } = body;
  if (
    typeof subject !== "string" ||
    !nativeChatUuidPattern.test(subject) ||
    !isNativeChatGrant(grant)
  )
    return { kind: "unconfirmed" };
  const expiresAtMs = parseUtcInstant(expiresAt);
  const sessionExpiresAtMs = parseUtcInstant(sessionExpiresAt);
  if (
    expiresAtMs === null ||
    sessionExpiresAtMs === null ||
    expiresAtMs <= nowMs ||
    expiresAtMs > nowMs + maxNativeChatLeaseMs ||
    sessionExpiresAtMs <= nowMs ||
    sessionExpiresAtMs > nowMs + maxNativeChatSessionMs
  )
    return { kind: "unconfirmed" };
  const organization = parseOptionalOrganization(body.organization);
  const username = parseOptionalUsername(body.username);
  if (!organization.ok || !username.ok) return { kind: "unconfirmed" };
  if (!leasePermittedForEnvironment({ subject, grant }, options))
    return { kind: "unconfirmed" };
  return {
    kind: "confirmed",
    lease: Object.freeze({
      leaseId,
      subject,
      organization: organization.value,
      grant,
      username: username.value,
      expiresAt: iso(expiresAtMs),
      sessionExpiresAt: iso(sessionExpiresAtMs),
    }),
  };
}

export async function checkLeaseAtHelper(
  leaseId: string,
  seams: Pick<
    NativeChatPairingSeams,
    "leaseCheckUrl" | "assignedSubject" | "machineKind" | "fetcher" | "now"
  >,
): Promise<LeaseCheckAnswer> {
  if (!nativeChatLeaseIdPattern.test(leaseId) || seams.leaseCheckUrl === null)
    return { kind: "unconfirmed" };
  const fetcher = seams.fetcher ?? fetch;
  const checkUrl = `${seams.leaseCheckUrl.replace(/\/+$/, "")}/${leaseId}`;
  let response: Response;
  try {
    response = await fetcher(checkUrl, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(nativeChatHelperTimeoutMs),
    });
  } catch {
    return { kind: "unavailable" };
  }
  let body: unknown = null;
  if (response.status === 200) {
    try {
      const text = await response.text();
      body = text.length > maxHelperBodyBytes ? null : JSON.parse(text);
    } catch {
      body = null;
    }
  } else {
    await response.body?.cancel().catch(() => undefined);
  }
  return readLeaseCheckAnswer(response.status, body, leaseId, seams.now(), {
    assignedSubject: seams.assignedSubject,
    machineKind: seams.machineKind,
  });
}

const leaseStateAllowedKeys = new Set([
  "version",
  "leases",
  "revokedLeases",
  "revocationSeq",
]);
const leaseRecordAllowedKeys = new Set([
  "leaseId",
  "subject",
  "organization",
  "grant",
  "username",
  "issuedAt",
  "expiresAt",
  "sessionExpiresAt",
  "pairingIds",
  "revoking",
  "pairingSweepPending",
  "inFlightMints",
  "nativeLeaseAuthorizationV1",
]);

function freezeInFlightMints(
  inFlightMints: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> | undefined {
  if (inFlightMints === undefined) return undefined;
  const entries = Object.entries(inFlightMints);
  if (entries.length === 0) return undefined;
  return Object.freeze(Object.fromEntries(entries));
}

function buildLeaseRecord(
  record: NativeChatLeaseRecord,
): NativeChatLeaseRecord {
  const inFlightMints = freezeInFlightMints(record.inFlightMints);
  return Object.freeze({
    leaseId: record.leaseId,
    subject: record.subject,
    organization: record.organization,
    grant: record.grant,
    username: record.username,
    issuedAt: record.issuedAt,
    expiresAt: record.expiresAt,
    sessionExpiresAt: record.sessionExpiresAt,
    pairingIds: Object.freeze([...record.pairingIds]),
    revoking: record.revoking,
    ...(record.pairingSweepPending === true
      ? { pairingSweepPending: true }
      : {}),
    ...(inFlightMints !== undefined ? { inFlightMints } : {}),
    ...(record.nativeLeaseAuthorizationV1 === true
      ? { nativeLeaseAuthorizationV1: true as const }
      : {}),
  });
}

function partitionInFlightMints(
  inFlightMints: Readonly<Record<string, string>> | undefined,
  nowMs: number,
  treatAllAsAbandoned = false,
): {
  active: Readonly<Record<string, string>> | undefined;
  hadExpired: boolean;
} {
  if (inFlightMints === undefined) {
    return { active: undefined, hadExpired: false };
  }
  const active: Record<string, string> = {};
  let hadExpired = false;
  for (const [mintId, until] of Object.entries(inFlightMints)) {
    const untilMs = parseUtcInstant(until);
    if (treatAllAsAbandoned || untilMs === null || nowMs >= untilMs) {
      hadExpired = true;
    } else {
      active[mintId] = until;
    }
  }
  return {
    active: freezeInFlightMints(active),
    hadExpired,
  };
}

function hasActiveInFlightMints(
  inFlightMints: Readonly<Record<string, string>> | undefined,
  nowMs: number,
): boolean {
  if (inFlightMints === undefined) return false;
  for (const until of Object.values(inFlightMints)) {
    const untilMs = parseUtcInstant(until);
    if (untilMs !== null && nowMs < untilMs) return true;
  }
  return false;
}

function removeInFlightMint(
  inFlightMints: Readonly<Record<string, string>> | undefined,
  mintId: string,
): Readonly<Record<string, string>> | undefined {
  if (inFlightMints === undefined || !(mintId in inFlightMints))
    return freezeInFlightMints(inFlightMints);
  const next: Record<string, string> = {};
  for (const [id, until] of Object.entries(inFlightMints)) {
    if (id !== mintId) next[id] = until;
  }
  return freezeInFlightMints(next);
}

type DeferredMintAction =
  | Readonly<{
      kind: "cleanup-unindexed";
      leaseId: string;
      mintId: string;
      fallbackRecord: NativeChatLeaseRecord;
    }>
  | Readonly<{
      kind: "clear-in-flight";
      leaseId: string;
      mintId: string;
    }>
  | Readonly<{
      kind: "revoke-pairing";
      leaseId: string;
      mintId: string;
      pairingId: string;
      fallbackRecord: NativeChatLeaseRecord;
    }>;

// Process-local fallback queue for lock-busy post-mint/cleanup paths so the
// very next locked state transition persists `pairingSweepPending: true` or
// removes abandoned `inFlightMints` without waiting for the 60s in-flight TTL.
const deferredMintActions = new Map<string, DeferredMintAction[]>();

function hasDeferredMintActions(home: string): boolean {
  const queue = deferredMintActions.get(nativeChatLeasesStatePath(home));
  return queue !== undefined && queue.length > 0;
}

function enqueueDeferredMintAction(
  home: string,
  action: DeferredMintAction,
): void {
  const key = nativeChatLeasesStatePath(home);
  const queue = deferredMintActions.get(key);
  if (queue === undefined) {
    deferredMintActions.set(key, [action]);
  } else {
    queue.push(action);
  }
}

function applyDeferredMintActions(
  home: string,
  state: NativeChatLeasesState,
): { state: NativeChatLeasesState; appliedCount: number; mutated: boolean } {
  const queue = deferredMintActions.get(nativeChatLeasesStatePath(home));
  if (queue === undefined || queue.length === 0) {
    return { state, appliedCount: 0, mutated: false };
  }
  const snapshot = queue.slice();
  const nextLeases: Record<string, NativeChatLeaseRecord> = {
    ...state.leases,
  };
  let mutated = false;
  for (const action of snapshot) {
    if (action.kind === "clear-in-flight") {
      const existing = nextLeases[action.leaseId];
      if (
        existing !== undefined &&
        existing.inFlightMints !== undefined &&
        action.mintId in existing.inFlightMints
      ) {
        nextLeases[action.leaseId] = buildLeaseRecord({
          ...existing,
          inFlightMints: removeInFlightMint(
            existing.inFlightMints,
            action.mintId,
          ),
        });
        mutated = true;
      }
      continue;
    }
    if (action.kind === "cleanup-unindexed") {
      const base = nextLeases[action.leaseId] ?? action.fallbackRecord;
      nextLeases[action.leaseId] = buildLeaseRecord({
        ...base,
        revoking: true,
        pairingSweepPending: true,
        inFlightMints: removeInFlightMint(base.inFlightMints, action.mintId),
      });
      mutated = true;
      continue;
    }
    const base = nextLeases[action.leaseId] ?? action.fallbackRecord;
    nextLeases[action.leaseId] = buildLeaseRecord({
      ...base,
      pairingIds: Object.freeze([
        ...new Set([...base.pairingIds, action.pairingId]),
      ]),
      revoking: true,
      inFlightMints: removeInFlightMint(base.inFlightMints, action.mintId),
    });
    mutated = true;
  }
  return {
    state: mutated
      ? Object.freeze({
          version: 1,
          leases: Object.freeze(nextLeases),
          revokedLeases: state.revokedLeases,
          revocationSeq: state.revocationSeq,
        })
      : state,
    appliedCount: snapshot.length,
    mutated,
  };
}

function clearAppliedDeferredMintActions(
  home: string,
  appliedCount: number,
): void {
  if (appliedCount <= 0) return;
  const key = nativeChatLeasesStatePath(home);
  const queue = deferredMintActions.get(key);
  if (queue === undefined) return;
  queue.splice(0, appliedCount);
  if (queue.length === 0) deferredMintActions.delete(key);
}

function clearAllDeferredMintActions(home: string): void {
  deferredMintActions.delete(nativeChatLeasesStatePath(home));
}

/** Prune expired revocation tombstones (`>= 24h`) and enforce a hard count cap
 * so `native-chat-leases.json` stays bounded. */
export function pruneRevokedLeases(
  revoked: Readonly<Record<string, string>> | undefined,
  nowMs: number,
): Readonly<Record<string, string>> {
  if (revoked === undefined) return Object.freeze({});
  const entries: [string, string, number][] = [];
  for (const [leaseId, revokedAt] of Object.entries(revoked)) {
    if (!nativeChatLeaseIdPattern.test(leaseId)) continue;
    const atMs = parseUtcInstant(revokedAt);
    if (atMs === null) continue;
    if (nowMs - atMs >= nativeChatRevokedTombstoneTtlMs) continue;
    entries.push([leaseId, revokedAt, atMs]);
  }
  if (entries.length > maxRevokedLeaseTombstones) {
    entries.sort((a, b) => b[2] - a[2]);
    entries.length = maxRevokedLeaseTombstones;
  }
  const out: Record<string, string> = {};
  for (const [leaseId, revokedAt] of entries) out[leaseId] = revokedAt;
  return Object.freeze(out);
}

/** Parse `~/.local/state/lazurio/native-chat-leases.json` strictly; null on any drift. */
export function parseNativeChatLeasesState(
  value: unknown,
): NativeChatLeasesState | null {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.leases))
    return null;
  for (const key of Object.keys(value)) {
    if (!leaseStateAllowedKeys.has(key)) return null;
  }
  const leases: Record<string, NativeChatLeaseRecord> = {};
  for (const [key, item] of Object.entries(value.leases)) {
    if (
      !nativeChatLeaseIdPattern.test(key) ||
      !isRecord(item) ||
      Object.keys(item).some((k) => !leaseRecordAllowedKeys.has(k)) ||
      item.leaseId !== key ||
      typeof item.subject !== "string" ||
      !nativeChatUuidPattern.test(item.subject) ||
      !(
        item.organization === null ||
        isValidNativeChatOrganization(item.organization)
      ) ||
      !isNativeChatGrant(item.grant) ||
      !(
        item.username === null ||
        (typeof item.username === "string" && isLazurioUsername(item.username))
      ) ||
      parseUtcInstant(item.issuedAt) === null ||
      parseUtcInstant(item.expiresAt) === null ||
      parseUtcInstant(item.sessionExpiresAt) === null ||
      !isIdList(item.pairingIds) ||
      typeof item.revoking !== "boolean" ||
      !(
        item.pairingSweepPending === undefined ||
        typeof item.pairingSweepPending === "boolean"
      ) ||
      !(
        item.nativeLeaseAuthorizationV1 === undefined ||
        item.nativeLeaseAuthorizationV1 === true
      )
    )
      return null;
    let inFlightMints: Readonly<Record<string, string>> | undefined;
    if (item.inFlightMints !== undefined) {
      if (!isRecord(item.inFlightMints)) return null;
      const parsedInFlight: Record<string, string> = {};
      for (const [mintId, until] of Object.entries(item.inFlightMints)) {
        if (
          !idTokenPattern.test(mintId) ||
          typeof until !== "string" ||
          parseUtcInstant(until) === null
        )
          return null;
        parsedInFlight[mintId] = until;
      }
      inFlightMints = freezeInFlightMints(parsedInFlight);
    }
    leases[key] = buildLeaseRecord({
      leaseId: key,
      subject: item.subject,
      organization: item.organization,
      grant: item.grant,
      username: item.username,
      issuedAt: item.issuedAt as string,
      expiresAt: item.expiresAt as string,
      sessionExpiresAt: item.sessionExpiresAt as string,
      pairingIds: Object.freeze([...item.pairingIds]),
      revoking: item.revoking,
      ...(item.pairingSweepPending === true
        ? { pairingSweepPending: true }
        : {}),
      ...(inFlightMints !== undefined ? { inFlightMints } : {}),
      ...(item.nativeLeaseAuthorizationV1 === true
        ? { nativeLeaseAuthorizationV1: true as const }
        : {}),
    });
  }
  const revokedLeases: Record<string, string> = {};
  if (value.revokedLeases !== undefined) {
    if (!isRecord(value.revokedLeases)) return null;
    for (const [leaseId, revokedAt] of Object.entries(value.revokedLeases)) {
      if (
        !nativeChatLeaseIdPattern.test(leaseId) ||
        typeof revokedAt !== "string" ||
        parseUtcInstant(revokedAt) === null
      )
        return null;
      revokedLeases[leaseId] = revokedAt;
    }
  }
  let revocationSeq = 0;
  if (value.revocationSeq !== undefined) {
    if (
      typeof value.revocationSeq !== "number" ||
      !Number.isSafeInteger(value.revocationSeq) ||
      value.revocationSeq < 0
    )
      return null;
    revocationSeq = value.revocationSeq;
  }
  return Object.freeze({
    version: 1,
    leases: Object.freeze(leases),
    revokedLeases: Object.freeze(revokedLeases),
    revocationSeq,
  });
}

export async function readNativeChatLeasesState(
  home: string,
  uid: number | undefined,
): Promise<RecordedLeaseState> {
  const observed = await readOwnFile(
    nativeChatLeasesStatePath(home),
    uid,
  ).catch(() => ({ kind: "refused" }) as const);
  if (observed.kind === "missing") return { kind: "missing" };
  if (observed.kind !== "file") return { kind: "damaged" };
  try {
    const parsed = parseNativeChatLeasesState(
      JSON.parse(observed.bytes.toString("utf8")),
    );
    return parsed === null
      ? { kind: "damaged" }
      : { kind: "recorded", state: parsed };
  } catch {
    return { kind: "damaged" };
  }
}

export async function writeNativeChatLeasesState(
  home: string,
  state: NativeChatLeasesState,
): Promise<void> {
  const path = nativeChatLeasesStatePath(home);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await replaceFile(
    dirname(path),
    "native-chat-leases.json",
    Buffer.from(`${JSON.stringify(state, null, 2)}\n`, "utf8"),
    0o600,
  );
}

export async function withNativeChatLeasesLock<T>(
  home: string,
  work: () => Promise<T>,
  timeoutMs: number = defaultLockTimeoutMs,
): Promise<T | Readonly<{ result: "busy" }>> {
  const path = nativeChatLeasesLockPath(home);
  let lock: FileLock;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    lock = await acquireFileLock(path, { timeoutMs });
  } catch {
    return { result: "busy" };
  }
  try {
    return await work();
  } finally {
    await lock.release();
  }
}

// ---- T3 CLI helpers ---------------------------------------------------------

function t3Env(tools: ToolsEnvironment): Record<string, string> {
  return {
    ...(tools.home ? { HOME: tools.home } : {}),
    ...(tools.path ? { PATH: tools.path } : {}),
  };
}

async function resolveT3(tools: ToolsEnvironment): Promise<string | undefined> {
  if (!tools.home) return undefined;
  return resolveOnPath(chatPairing.command, tools.path, tools.platform);
}

async function runT3(
  tools: ToolsEnvironment,
  launcher: string,
  args: readonly string[],
  timeoutMs: number = cliTimeoutMs,
) {
  const res = await tools
    .run([launcher, ...args], timeoutMs, t3Env(tools))
    .catch(() => "timeout" as const);
  if (res === "timeout" || res.exitCode !== 0) return undefined;
  return res.stdout;
}

function baseDir(home: string): string {
  return join(home, chatT3Home);
}

export function parseT3Sessions(stdout: string): T3SessionInfo[] | undefined {
  const value = jsonFrom(stdout, "[");
  if (!Array.isArray(value)) return undefined;
  const out: T3SessionInfo[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.sessionId !== "string" ||
      !idTokenPattern.test(item.sessionId) ||
      typeof item.subject !== "string"
    )
      return undefined;
    const client = isRecord(item.client) ? item.client : {};
    const issuedAt =
      typeof item.issuedAt === "string" &&
      parseUtcInstant(item.issuedAt) !== null
        ? item.issuedAt
        : typeof item.createdAt === "string" &&
            parseUtcInstant(item.createdAt) !== null
          ? item.createdAt
          : null;
    const expiresAt =
      typeof item.expiresAt === "string" &&
      parseUtcInstant(item.expiresAt) !== null
        ? item.expiresAt
        : null;
    out.push(
      Object.freeze({
        sessionId: item.sessionId,
        subject: item.subject,
        label: typeof client.label === "string" ? client.label : null,
        issuedAt,
        expiresAt,
      }),
    );
  }
  return out;
}

export function parseT3PairingList(
  stdout: string,
): T3PairingInfo[] | undefined {
  const value = jsonFrom(stdout, "[");
  if (!Array.isArray(value)) return undefined;
  const out: T3PairingInfo[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !idTokenPattern.test(item.id)
    )
      return undefined;
    out.push(
      Object.freeze({
        id: item.id,
        label: typeof item.label === "string" ? item.label : null,
        subject: typeof item.subject === "string" ? item.subject : null,
      }),
    );
  }
  return out;
}

/** Strictly parse `t3 lazurio pairing` JSON output. Requires a valid revocable
 * `id` matching `idTokenPattern`, a valid `credential`, and a valid UTC
 * `expiresAt` instant; returns null on any missing or malformed field so an
 * unindexed pairing credential is never returned to a caller. */
export function parseT3PairingOutput(stdout: string): Readonly<{
  id: string;
  credential: string;
  expiresAt: string;
}> | null {
  const value = jsonFrom(stdout, "{");
  if (!isRecord(value)) return null;
  const { id, credential, expiresAt } = value;
  if (
    typeof id !== "string" ||
    !idTokenPattern.test(id) ||
    typeof credential !== "string" ||
    !credentialPattern.test(credential) ||
    typeof expiresAt !== "string" ||
    parseUtcInstant(expiresAt) === null
  )
    return null;
  return Object.freeze({ id, credential, expiresAt });
}

async function listSessions(
  tools: ToolsEnvironment,
  launcher: string,
  timeoutMs: number = cliTimeoutMs,
): Promise<T3SessionInfo[] | undefined> {
  const stdout = await runT3(
    tools,
    launcher,
    [
      "auth",
      "session",
      "list",
      "--base-dir",
      baseDir(tools.home as string),
      "--json",
    ],
    timeoutMs,
  );
  return stdout === undefined ? undefined : parseT3Sessions(stdout);
}

async function listPairings(
  tools: ToolsEnvironment,
  launcher: string,
  timeoutMs: number = cliTimeoutMs,
): Promise<T3PairingInfo[] | undefined> {
  const stdout = await runT3(
    tools,
    launcher,
    [
      "auth",
      "pairing",
      "list",
      "--base-dir",
      baseDir(tools.home as string),
      "--json",
    ],
    timeoutMs,
  );
  return stdout === undefined ? undefined : parseT3PairingList(stdout);
}

async function revokePairing(
  tools: ToolsEnvironment,
  launcher: string,
  pairingId: string,
  timeoutMs: number = nativeChatCliRevokeTimeoutMs,
): Promise<boolean> {
  if (!idTokenPattern.test(pairingId)) return false;
  return (
    (await runT3(
      tools,
      launcher,
      [
        "auth",
        "pairing",
        "revoke",
        "--base-dir",
        baseDir(tools.home as string),
        pairingId,
      ],
      timeoutMs,
    )) !== undefined
  );
}

async function revokeSession(
  tools: ToolsEnvironment,
  launcher: string,
  sessionId: string,
  timeoutMs: number = nativeChatCliRevokeTimeoutMs,
): Promise<boolean> {
  if (!idTokenPattern.test(sessionId)) return false;
  return (
    (await runT3(
      tools,
      launcher,
      [
        "auth",
        "session",
        "revoke",
        "--base-dir",
        baseDir(tools.home as string),
        sessionId,
      ],
      timeoutMs,
    )) !== undefined
  );
}

async function extendLeaseInT3(
  tools: ToolsEnvironment,
  launcher: string,
  leaseId: string,
  expiresAt: string,
  timeoutMs: number = nativeChatCliRevokeTimeoutMs,
  options?: Readonly<{
    authorizationV1?: boolean | undefined;
    supportsAuthorizationV1?: boolean | undefined;
  }>,
): Promise<boolean> {
  const requestedExpiresAtMs = parseUtcInstant(expiresAt);
  if (!nativeChatLeaseIdPattern.test(leaseId) || requestedExpiresAtMs === null)
    return false;
  const authorizationV1 = options?.authorizationV1 === true;
  if (authorizationV1) {
    const supported =
      options?.supportsAuthorizationV1 !== undefined
        ? options.supportsAuthorizationV1
        : await t3OffersAll(launcher, t3Env(tools), tools.run, [
            "nativeLeaseAuthorization",
          ]);
    if (!supported) return false;
  }
  const stdout = await runT3(
    tools,
    launcher,
    [
      "lazurio",
      "lease-extend",
      "--base-dir",
      baseDir(tools.home as string),
      "--lease-id",
      leaseId,
      "--expires-at",
      expiresAt,
      ...(authorizationV1 ? ["--native-lease-authorization-v1"] : []),
      "--json",
    ],
    timeoutMs,
  );
  if (stdout === undefined) return false;
  const parsed = jsonFrom(stdout, "{");
  if (!isRecord(parsed)) return false;
  const parsedExpiresAtMs =
    typeof parsed.expiresAt === "string"
      ? parseUtcInstant(parsed.expiresAt)
      : null;
  if (authorizationV1) {
    return (
      parsed.leaseId === leaseId &&
      parsedExpiresAtMs !== null &&
      parsedExpiresAtMs === requestedExpiresAtMs &&
      parsed.matched === 1 &&
      (parsed.extended === 0 || parsed.extended === 1)
    );
  }
  return (
    parsed.leaseId === leaseId &&
    parsedExpiresAtMs !== null &&
    typeof parsed.extended === "number" &&
    Number.isSafeInteger(parsed.extended) &&
    parsed.extended >= 0
  );
}

/** Identify unowned long-lived sessions (e.g. legacy 365-day sessions) that
 * exceed the 30-day threshold and are not bound to any active native lease. */
export function inventoryLegacyChatSessions(
  sessions: readonly T3SessionInfo[],
  state: NativeChatLeasesState,
): readonly LegacyChatSession[] {
  const found: LegacyChatSession[] = [];
  for (const session of sessions) {
    const leaseId = leaseIdFromSessionSubject(session.subject);
    if (leaseId !== null && leaseId in state.leases) continue;
    if (session.issuedAt === null || session.expiresAt === null) continue;
    const lifetimeMs =
      Date.parse(session.expiresAt) - Date.parse(session.issuedAt);
    if (lifetimeMs <= legacySessionThresholdMs) continue;
    found.push(
      Object.freeze({
        sessionId: session.sessionId,
        subject: session.subject,
        label: session.label,
        issuedAt: session.issuedAt,
        expiresAt: session.expiresAt,
        lifetimeDays: Math.round(lifetimeMs / (24 * 60 * 60_000)),
      }),
    );
  }
  return Object.freeze(found);
}

function isNativeAppLabel(label: string | null): boolean {
  return (
    label !== null &&
    (label === nativeChatPairingLabelPrefix ||
      label.startsWith(`${nativeChatPairingLabelPrefix} · `))
  );
}

/** Fail-closed cleanup when `~/.local/state/lazurio/native-chat-leases.json`
 * is damaged: revoke every native-app pairing code FIRST, and THEN list and
 * revoke every T3 session whose subject carries `lazurio-native-lease:<id>`,
 * leaving browser (`one-time-token`) and PeerLink (`mcp-client`) sessions
 * completely untouched. */
async function closeDamagedState(
  tools: ToolsEnvironment,
  launcher: string,
  revokedLeases: Readonly<Record<string, string>> = Object.freeze({}),
  revocationSeq = 0,
): Promise<{ ok: boolean; revokedSessions: number }> {
  const pairings = await listPairings(
    tools,
    launcher,
    nativeChatCliRevokeTimeoutMs,
  );
  if (pairings === undefined) return { ok: false, revokedSessions: 0 };
  const nativePairings = pairings.filter((pairing) =>
    pairing.subject !== null
      ? isNativeLeasePairingSubject(pairing.subject)
      : isNativeAppLabel(pairing.label),
  );
  const pairingResults = await Promise.all(
    nativePairings.map((pairing) =>
      revokePairing(tools, launcher, pairing.id, nativeChatCliRevokeTimeoutMs),
    ),
  );
  if (pairingResults.some((ok) => !ok))
    return { ok: false, revokedSessions: 0 };
  const sessions = await listSessions(
    tools,
    launcher,
    nativeChatCliRevokeTimeoutMs,
  );
  if (sessions === undefined) return { ok: false, revokedSessions: 0 };
  const nativeSessions = sessions.filter((session) =>
    isNativeLeaseSessionSubject(session.subject),
  );
  const sessionResults = await Promise.all(
    nativeSessions.map((session) =>
      revokeSession(
        tools,
        launcher,
        session.sessionId,
        nativeChatCliRevokeTimeoutMs,
      ),
    ),
  );
  if (sessionResults.some((ok) => !ok))
    return { ok: false, revokedSessions: 0 };
  await writeNativeChatLeasesState(
    tools.home as string,
    Object.freeze({
      version: 1,
      leases: Object.freeze({}),
      revokedLeases: Object.freeze({ ...revokedLeases }),
      revocationSeq,
    }),
  );
  return { ok: true, revokedSessions: nativeSessions.length };
}

type LeaseRevocationContext = Readonly<{
  otherIndexedPairingIds: ReadonlySet<string>;
  hasOtherInFlightMints: boolean;
}>;

const emptyRevocationContext: LeaseRevocationContext = Object.freeze({
  otherIndexedPairingIds: new Set<string>(),
  hasOtherInFlightMints: false,
});

function buildRevocationContext(
  allLeases: Readonly<Record<string, NativeChatLeaseRecord>>,
  revokingLeaseIds: ReadonlySet<string>,
  nowMs: number,
  ignoreInFlight = false,
): LeaseRevocationContext {
  const otherIndexedPairingIds = new Set<string>();
  let hasOtherInFlightMints = false;
  for (const [id, lease] of Object.entries(allLeases)) {
    if (revokingLeaseIds.has(id)) continue;
    for (const pairingId of lease.pairingIds) {
      otherIndexedPairingIds.add(pairingId);
    }
    if (!ignoreInFlight && hasActiveInFlightMints(lease.inFlightMints, nowMs)) {
      hasOtherInFlightMints = true;
    }
  }
  return { otherIndexedPairingIds, hasOtherInFlightMints };
}

type LeaseRevocationPlan = Readonly<{
  lease: NativeChatLeaseRecord;
  remainingPairingIds: readonly string[];
  pairingSweepPending: boolean;
}>;

type ExecuteLeaseRevocationsOptions = Readonly<{
  extraSubjects?: readonly string[];
  revokeAllNativeLeaseSubjects?: boolean;
  context?: LeaseRevocationContext;
}>;

/** Revoke all unspent `pairingIds` FIRST (performing lease-scoped pairing
 * discovery for any lease with `pairingSweepPending: true`, never sweeping
 * another lease's in-flight mint) and THEN list & revoke every live T3 session
 * whose `subject === "lazurio-native-lease:" + leaseId`. Closing the pairing
 * BEFORE listing sessions eliminates the redeem-vs-revoke race without
 * touching browser (`one-time-token`), PeerLink (`mcp-client`), or any other
 * active native lease sessions. Pairing and session revocations run
 * concurrently with a tight 5s CLI timeout so a stalled invocation cannot blow
 * the 60-second enforcement budget. */
async function executeLeaseRevocations(
  tools: ToolsEnvironment,
  launcher: string,
  leasesToRevoke: readonly NativeChatLeaseRecord[],
  options?: ExecuteLeaseRevocationsOptions,
): Promise<{
  sessions: T3SessionInfo[] | undefined;
  completedLeaseIds: ReadonlySet<string>;
  failedLeases: readonly LeaseRevocationPlan[];
  revokedSessions: number;
  extraFailed: boolean;
}> {
  const extraSubjects = options?.extraSubjects ?? [];
  const revokeAllNativeLeaseSubjects =
    options?.revokeAllNativeLeaseSubjects === true;
  const context = options?.context ?? emptyRevocationContext;

  // Step 0: For any revoking lease with `pairingSweepPending: true`, discover
  // unindexed pairings strictly scoped to that lease. When T3 includes
  // `subject` on pairing list items, match strictly by
  // `pairingSubjectMatchesLease(subject, leaseId)`. When T3 omits `subject`,
  // defer unindexed native-app pairing sweeps whenever any other non-revoking
  // lease has an active in-flight mint so another lease's pairing is never
  // revoked mid-mint; never mark discovery resolved until listing + revokes
  // confirm cleanly.
  const needsDiscovery = leasesToRevoke.some(
    (lease) => lease.pairingSweepPending === true,
  );
  const listedPairings = needsDiscovery
    ? await listPairings(tools, launcher, nativeChatCliRevokeTimeoutMs)
    : undefined;

  const unindexedNoSubjectIds =
    listedPairings === undefined
      ? []
      : listedPairings
          .filter(
            (pairing) =>
              pairing.subject === null &&
              isNativeAppLabel(pairing.label) &&
              !context.otherIndexedPairingIds.has(pairing.id),
          )
          .map((pairing) => pairing.id);

  const leaseTargetPairings = new Map<
    string,
    Readonly<{ pairingIds: readonly string[]; sweepResolved: boolean }>
  >();
  for (const lease of leasesToRevoke) {
    if (lease.pairingSweepPending !== true) {
      leaseTargetPairings.set(lease.leaseId, {
        pairingIds: lease.pairingIds,
        sweepResolved: true,
      });
      continue;
    }
    if (listedPairings === undefined) {
      leaseTargetPairings.set(lease.leaseId, {
        pairingIds: lease.pairingIds,
        sweepResolved: false,
      });
      continue;
    }
    const subjectMatchedIds = listedPairings
      .filter(
        (pairing) =>
          pairing.subject !== null &&
          pairingSubjectMatchesLease(pairing.subject, lease.leaseId),
      )
      .map((pairing) => pairing.id);
    if (unindexedNoSubjectIds.length > 0 && context.hasOtherInFlightMints) {
      // Another active lease has an in-flight mint and T3 did not return
      // pairing subjects: revoke only known + subject-matched pairings now and
      // keep `pairingSweepPending: true` so the retry sweeps after the other
      // lease records its pairing ID.
      leaseTargetPairings.set(lease.leaseId, {
        pairingIds: Object.freeze([
          ...new Set([...lease.pairingIds, ...subjectMatchedIds]),
        ]),
        sweepResolved: false,
      });
    } else {
      leaseTargetPairings.set(lease.leaseId, {
        pairingIds: Object.freeze([
          ...new Set([
            ...lease.pairingIds,
            ...subjectMatchedIds,
            ...unindexedNoSubjectIds,
          ]),
        ]),
        sweepResolved: true,
      });
    }
  }

  // Step 1: Revoke every unspent pairingId FIRST (concurrently, idempotent in T3 CLI).
  const uniquePairingIds = [
    ...new Set(
      leasesToRevoke.flatMap(
        (lease) =>
          leaseTargetPairings.get(lease.leaseId)?.pairingIds ??
          lease.pairingIds,
      ),
    ),
  ];
  const revokedPairingSet = new Set<string>();
  if (uniquePairingIds.length > 0) {
    const results = await Promise.all(
      uniquePairingIds.map(
        async (pairingId) =>
          [
            pairingId,
            await revokePairing(
              tools,
              launcher,
              pairingId,
              nativeChatCliRevokeTimeoutMs,
            ),
          ] as const,
      ),
    );
    for (const [pairingId, ok] of results) {
      if (ok) revokedPairingSet.add(pairingId);
    }
  }
  const afterPairings: LeaseRevocationPlan[] = leasesToRevoke.map((lease) => {
    const target = leaseTargetPairings.get(lease.leaseId);
    const allIds = target?.pairingIds ?? lease.pairingIds;
    const remainingPairingIds = Object.freeze(
      allIds.filter((id) => !revokedPairingSet.has(id)),
    );
    const pairingSweepPending =
      lease.pairingSweepPending === true
        ? !(target?.sweepResolved === true) || remainingPairingIds.length > 0
        : false;
    return {
      lease,
      remainingPairingIds,
      pairingSweepPending,
    };
  });

  // Step 2: STRICTLY AFTER revoking pairings, list live sessions once.
  const sessions = await listSessions(
    tools,
    launcher,
    nativeChatCliRevokeTimeoutMs,
  );
  if (sessions === undefined) {
    return {
      sessions: undefined,
      completedLeaseIds: new Set(),
      failedLeases: afterPairings,
      revokedSessions: 0,
      extraFailed: extraSubjects.length > 0 || revokeAllNativeLeaseSubjects,
    };
  }

  // Step 3: Collect unique matching sessions across revoking leases + extra
  // explicit targets (still strictly `lazurio-native-lease:*`), then revoke
  // them concurrently under the 5s CLI revoke timeout.
  const leaseSubjectMap = new Map<string, readonly T3SessionInfo[]>();
  const targetSessionIds = new Set<string>();
  for (const plan of afterPairings) {
    const expectedSubject = nativeLeaseSessionSubject(plan.lease.leaseId);
    const matching = sessions.filter((s) => s.subject === expectedSubject);
    leaseSubjectMap.set(plan.lease.leaseId, matching);
    for (const session of matching) targetSessionIds.add(session.sessionId);
  }
  const extraSessionIds = new Set<string>();
  if (extraSubjects.length > 0 || revokeAllNativeLeaseSubjects) {
    const extraSet = new Set(extraSubjects);
    for (const session of sessions) {
      const matches = revokeAllNativeLeaseSubjects
        ? isNativeLeaseSessionSubject(session.subject)
        : extraSet.has(session.subject);
      if (!matches) continue;
      if (!targetSessionIds.has(session.sessionId)) {
        extraSessionIds.add(session.sessionId);
        targetSessionIds.add(session.sessionId);
      }
    }
  }

  const revokedSessionSet = new Set<string>();
  if (targetSessionIds.size > 0) {
    const results = await Promise.all(
      [...targetSessionIds].map(
        async (sessionId) =>
          [
            sessionId,
            await revokeSession(
              tools,
              launcher,
              sessionId,
              nativeChatCliRevokeTimeoutMs,
            ),
          ] as const,
      ),
    );
    for (const [sessionId, ok] of results) {
      if (ok) revokedSessionSet.add(sessionId);
    }
  }

  const completedLeaseIds = new Set<string>();
  const failedLeases: LeaseRevocationPlan[] = [];
  for (const plan of afterPairings) {
    const matching = leaseSubjectMap.get(plan.lease.leaseId) ?? [];
    const allSessionsRevoked = matching.every((session) =>
      revokedSessionSet.has(session.sessionId),
    );
    if (
      plan.remainingPairingIds.length === 0 &&
      !plan.pairingSweepPending &&
      allSessionsRevoked
    ) {
      completedLeaseIds.add(plan.lease.leaseId);
    } else {
      failedLeases.push(plan);
    }
  }
  const extraFailed = [...extraSessionIds].some(
    (sessionId) => !revokedSessionSet.has(sessionId),
  );

  return {
    sessions,
    completedLeaseIds,
    failedLeases,
    revokedSessions: revokedSessionSet.size,
    extraFailed,
  };
}

/** Clear an in-flight mint marker after `t3 lazurio pairing` exited non-zero
 * (no pairing created). If the state lock is busy, queues a deferred removal
 * so the next locked pass clears it immediately. */
async function clearInFlightMint(
  home: string,
  seams: NativeChatPairingSeams,
  leaseId: string,
  mintId: string,
): Promise<void> {
  const locked = await withNativeChatLeasesLock(
    home,
    async () => {
      const recorded = await readNativeChatLeasesState(home, seams.uid);
      if (recorded.kind !== "recorded") return;
      const deferred = applyDeferredMintActions(home, recorded.state);
      const state = deferred.state;
      const current = state.leases[leaseId];
      if (
        current === undefined ||
        current.inFlightMints === undefined ||
        !(mintId in current.inFlightMints)
      ) {
        if (deferred.mutated) {
          await writeNativeChatLeasesState(home, state);
        }
        clearAppliedDeferredMintActions(home, deferred.appliedCount);
        return;
      }
      const nextLeases: Record<string, NativeChatLeaseRecord> = {
        ...state.leases,
        [leaseId]: buildLeaseRecord({
          ...current,
          inFlightMints: removeInFlightMint(current.inFlightMints, mintId),
        }),
      };
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze(nextLeases),
          revokedLeases: state.revokedLeases,
          revocationSeq: state.revocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferred.appliedCount);
    },
    seams.lockTimeoutMs,
  );
  if (locked !== undefined && "result" in locked) {
    enqueueDeferredMintAction(home, {
      kind: "clear-in-flight",
      leaseId,
      mintId,
    });
  }
}

/** Fail-closed cleanup when `t3 lazurio pairing` timed out or exited 0 with
 * missing/invalid `id` or malformed output. Under the state lock, removes
 * `mintId`, marks the lease `revoking: true, pairingSweepPending: true`, runs
 * lease-scoped pairing discovery & revocation FIRST (never sweeping another
 * lease's in-flight mint), and then sweeps every session with
 * `subject === "lazurio-native-lease:" + leaseId`. If listing, revoking, or
 * lock acquisition fails, keeps `pairingSweepPending: true` durably (or queued
 * for the next locked pass on lock-busy) until discovery + revokes succeed. */
async function cleanupUnindexedMint(
  home: string,
  seams: NativeChatPairingSeams,
  launcher: string,
  leaseId: string,
  mintId: string,
  preMintRecord: NativeChatLeaseRecord,
): Promise<void> {
  const locked = await withNativeChatLeasesLock(
    home,
    async () => {
      const recorded = await readNativeChatLeasesState(home, seams.uid);
      if (recorded.kind === "damaged") {
        await closeDamagedState(seams.tools, launcher);
        clearAllDeferredMintActions(home);
        return;
      }
      const rawState =
        recorded.kind === "recorded"
          ? recorded.state
          : emptyNativeChatLeasesState;
      const deferred = applyDeferredMintActions(home, rawState);
      const state = deferred.state;
      const nowMs = seams.now();
      const prunedRevoked = pruneRevokedLeases(state.revokedLeases, nowMs);
      const revocationSeq = state.revocationSeq ?? 0;
      const current = state.leases[leaseId];
      const baseLease = current ?? preMintRecord;
      const cleanupLease = buildLeaseRecord({
        ...baseLease,
        revoking: true,
        pairingSweepPending: true,
        inFlightMints: removeInFlightMint(baseLease.inFlightMints, mintId),
      });
      const context = buildRevocationContext(
        state.leases,
        new Set([leaseId]),
        nowMs,
      );
      const outcome = await executeLeaseRevocations(
        seams.tools,
        launcher,
        [cleanupLease],
        { context },
      );
      const nextLeases: Record<string, NativeChatLeaseRecord> = {
        ...state.leases,
      };
      if (outcome.failedLeases.length > 0) {
        const failed = outcome.failedLeases[0] as LeaseRevocationPlan;
        nextLeases[leaseId] = buildLeaseRecord({
          ...failed.lease,
          pairingIds: failed.remainingPairingIds,
          revoking: true,
          pairingSweepPending: failed.pairingSweepPending,
        });
      } else {
        delete nextLeases[leaseId];
      }
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze(nextLeases),
          revokedLeases: prunedRevoked,
          revocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferred.appliedCount);
    },
    seams.lockTimeoutMs,
  );
  if (locked !== undefined && "result" in locked) {
    // Lock busy: queue a deferred discovery-needed cleanup so the very next
    // locked pass persists `revoking: true, pairingSweepPending: true` and
    // sweeps unindexed pairings safely. Also run a strictly lease-scoped
    // best-effort sweep right now without touching pairings lacking a matching
    // subject.
    enqueueDeferredMintAction(home, {
      kind: "cleanup-unindexed",
      leaseId,
      mintId,
      fallbackRecord: preMintRecord,
    });
    const listed = await listPairings(
      seams.tools,
      launcher,
      nativeChatCliRevokeTimeoutMs,
    ).catch(() => undefined);
    if (listed !== undefined) {
      const subjectMatched = listed.filter(
        (pairing) =>
          pairing.subject !== null &&
          pairingSubjectMatchesLease(pairing.subject, leaseId),
      );
      await Promise.all(
        subjectMatched.map((pairing) =>
          revokePairing(
            seams.tools,
            launcher,
            pairing.id,
            nativeChatCliRevokeTimeoutMs,
          ).catch(() => false),
        ),
      );
    }
    await executeLeaseRevocations(seams.tools, launcher, [], {
      extraSubjects: [nativeLeaseSessionSubject(leaseId)],
    }).catch(() => undefined);
  }
}

const emptyEnforceReport = (
  result: NativeChatEnforceReport["result"],
  overrides?: Partial<NativeChatEnforceReport>,
): NativeChatEnforceReport =>
  Object.freeze({
    result,
    activeLeases: 0,
    expiredLeases: 0,
    revokedLeases: 0,
    revokedSessions: 0,
    pendingRetries: 0,
    legacySessions: Object.freeze([]),
    revokedLegacySessions: 0,
    ...overrides,
  });

async function enforceUnlocked(
  seams: NativeChatPairingSeams,
  options?: EnforceNativeChatLeasesOptions,
  isStartup = false,
): Promise<NativeChatEnforceReport> {
  const home = seams.tools.home;
  if (!home) return emptyEnforceReport("failed");

  const auditLegacy =
    options?.auditLegacy === true || options?.revokeLegacy === true;
  const recorded = await readNativeChatLeasesState(home, seams.uid);

  // Zero-spawn fast path: when there is no state file or zero active leases,
  // no deferred lock-busy actions, and legacy audit was not explicitly
  // requested, return immediately without spawning `t3` at all.
  if (
    !auditLegacy &&
    !hasDeferredMintActions(home) &&
    (recorded.kind === "missing" ||
      (recorded.kind === "recorded" &&
        Object.keys(recorded.state.leases).length === 0))
  ) {
    return emptyEnforceReport("enforced");
  }

  if (recorded.kind === "damaged") {
    const launcher = await resolveT3(seams.tools);
    if (launcher === undefined)
      return emptyEnforceReport("t3-missing", { pendingRetries: 1 });
    const closed = await closeDamagedState(seams.tools, launcher);
    if (closed.ok) clearAllDeferredMintActions(home);
    return emptyEnforceReport(closed.ok ? "closed-damaged" : "failed", {
      revokedSessions: closed.revokedSessions,
      pendingRetries: closed.ok ? 0 : 1,
    });
  }

  const rawState: NativeChatLeasesState =
    recorded.kind === "recorded" ? recorded.state : emptyNativeChatLeasesState;
  const deferred = applyDeferredMintActions(home, rawState);
  let deferredAppliedCount = deferred.appliedCount;
  const state = deferred.state;
  const nowMs = seams.now();
  const revocationSeq = state.revocationSeq ?? 0;
  const nextRevoked: Record<string, string> = {
    ...pruneRevokedLeases(state.revokedLeases, nowMs),
  };
  let mutated =
    deferred.mutated ||
    Object.keys(nextRevoked).length !==
      Object.keys(state.revokedLeases ?? {}).length;

  // Phase A: Process already-expired, abandoned-mint, and `revoking: true`
  // leases FIRST so local deadline enforcement is NEVER delayed behind helper
  // HTTP checks for other active leases (decision 0252 <= 300s end-to-end budget).
  const locallyDue: NativeChatLeaseRecord[] = [];
  const activeCandidates: NativeChatLeaseRecord[] = [];
  let expiredLeases = 0;

  for (const lease of Object.values(state.leases)) {
    const { active: activeMints, hadExpired: hasAbandonedMint } =
      partitionInFlightMints(lease.inFlightMints, nowMs, isStartup);
    const expiredLocally =
      !lease.revoking &&
      (nowMs >= Date.parse(lease.expiresAt) ||
        nowMs >= Date.parse(lease.sessionExpiresAt));
    if (lease.revoking || expiredLocally || hasAbandonedMint) {
      if (expiredLocally) expiredLeases += 1;
      const revokingLease = buildLeaseRecord({
        ...lease,
        revoking: true,
        pairingSweepPending:
          lease.pairingSweepPending === true || hasAbandonedMint,
        inFlightMints: activeMints,
      });
      if (
        !lease.revoking ||
        hasAbandonedMint ||
        revokingLease.pairingSweepPending !== lease.pairingSweepPending
      ) {
        mutated = true;
      }
      if (!(lease.leaseId in nextRevoked)) {
        nextRevoked[lease.leaseId] = iso(nowMs);
        mutated = true;
      }
      locallyDue.push(revokingLease);
    } else {
      activeCandidates.push(lease);
    }
  }

  let launcher: string | undefined;
  let cachedSessions: T3SessionInfo[] | undefined;
  let revokedLeases = 0;
  let revokedSessions = 0;
  const failedMap: Record<string, NativeChatLeaseRecord> = {};

  if (locallyDue.length > 0) {
    const frozenRevoked = pruneRevokedLeases(nextRevoked, nowMs);
    const pendingLeases: Record<string, NativeChatLeaseRecord> = {
      ...Object.fromEntries(activeCandidates.map((l) => [l.leaseId, l])),
      ...Object.fromEntries(locallyDue.map((l) => [l.leaseId, l])),
    };
    // Persist `revoking: true`, `pairingSweepPending`, and tombstones durably
    // BEFORE calling `t3`.
    if (mutated) {
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze(pendingLeases),
          revokedLeases: frozenRevoked,
          revocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferredAppliedCount);
      deferredAppliedCount = 0;
      mutated = false;
    }

    launcher = await resolveT3(seams.tools);
    if (launcher === undefined) {
      return emptyEnforceReport("t3-missing", {
        activeLeases: Object.keys(pendingLeases).length,
        expiredLeases,
        pendingRetries: locallyDue.length,
      });
    }

    const phaseAContext = buildRevocationContext(
      pendingLeases,
      new Set(locallyDue.map((l) => l.leaseId)),
      nowMs,
      isStartup,
    );
    const outcome = await executeLeaseRevocations(
      seams.tools,
      launcher,
      locallyDue,
      { context: phaseAContext },
    );
    cachedSessions = outcome.sessions;
    revokedSessions += outcome.revokedSessions;
    revokedLeases += outcome.completedLeaseIds.size;
    for (const failed of outcome.failedLeases) {
      failedMap[failed.lease.leaseId] = buildLeaseRecord({
        ...failed.lease,
        pairingIds: failed.remainingPairingIds,
        revoking: true,
        pairingSweepPending: failed.pairingSweepPending,
      });
    }
    // Commit Phase A revocations immediately before any helper HTTP round-trip.
    await writeNativeChatLeasesState(
      home,
      Object.freeze({
        version: 1,
        leases: Object.freeze({
          ...Object.fromEntries(activeCandidates.map((l) => [l.leaseId, l])),
          ...failedMap,
        }),
        revokedLeases: frozenRevoked,
        revocationSeq,
      }),
    );
    clearAppliedDeferredMintActions(home, deferredAppliedCount);
    deferredAppliedCount = 0;
    mutated = false;
  }

  // Phase B: Check active leases against the loopback helper CONCURRENTLY
  // (2s timeout per request) so multiple leases or a helper outage cannot
  // linearly inflate the enforcement tick.
  const kept: Record<string, NativeChatLeaseRecord> = {};
  const helperToRevoke: NativeChatLeaseRecord[] = [];
  const pendingExtensions: {
    lease: NativeChatLeaseRecord;
    targetExpiresMs: number;
    nextSessionExpiresMs: number;
  }[] = [];

  if (
    !options?.skipHelperRefresh &&
    seams.leaseCheckUrl !== null &&
    activeCandidates.length > 0
  ) {
    const checks = await Promise.all(
      activeCandidates.map(
        async (lease) =>
          [lease, await checkLeaseAtHelper(lease.leaseId, seams)] as const,
      ),
    );
    const checkNowMs = Math.max(nowMs, seams.now());

    for (const [lease, check] of checks) {
      let currentLease = lease;
      let shouldRevoke = false;
      let expiredNow = false;

      if (check.kind === "unconfirmed") {
        // Helper returned 404 or inactive: revoke NOW.
        shouldRevoke = true;
      } else if (check.kind === "confirmed") {
        const orgMismatch =
          check.lease.organization !== null &&
          currentLease.organization !== null &&
          check.lease.organization !== currentLease.organization;
        if (
          check.lease.subject !== currentLease.subject ||
          check.lease.grant !== currentLease.grant ||
          orgMismatch
        ) {
          shouldRevoke = true;
        } else {
          // Enforce the no-shortening & immutable session-wall authority
          // contract: `sessionExpiresAt` must never shrink and `expiresAt`
          // must never move earlier than T3's committed target-side bound
          // (early termination is always a 404 / push revocation).
          const storedSessionExpiresMs = Date.parse(
            currentLease.sessionExpiresAt,
          );
          const incomingSessionExpiresMs = Date.parse(
            check.lease.sessionExpiresAt,
          );
          const nextSessionExpiresMs = Math.min(
            storedSessionExpiresMs,
            incomingSessionExpiresMs,
          );
          const storedExpiresMs = Date.parse(currentLease.expiresAt);
          const targetExpiresMs = Math.min(
            Date.parse(check.lease.expiresAt),
            checkNowMs + maxEffectiveNativeChatLeaseMs,
            nextSessionExpiresMs,
          );
          if (
            checkNowMs >= targetExpiresMs ||
            checkNowMs >= nextSessionExpiresMs
          ) {
            shouldRevoke = true;
            expiredNow = true;
          } else if (
            incomingSessionExpiresMs < storedSessionExpiresMs ||
            targetExpiresMs < storedExpiresMs
          ) {
            // Wire contract violation: the authority must never shorten
            // `expiresAt` or `sessionExpiresAt` on an active `leaseId`. Fail
            // closed identically to a 404 revocation: keep the committed
            // target-side deadline on the `revoking: true` record, tombstone
            // the lease, stop all extensions, and revoke all existing unspent
            // pairings and live sessions (retrying durably if T3 revoke fails
            // while target-side `expires_at <= 240s` enforces <= 300s 0252).
            currentLease = buildLeaseRecord({
              ...currentLease,
              revoking: true,
              pairingSweepPending: true,
            });
            shouldRevoke = true;
          } else if (targetExpiresMs > storedExpiresMs) {
            // Helper confirmed a later deadline (still <= 240s and <= 8h wall):
            // defer updating stored `expiresAt` until `t3 lazurio lease-extend`
            // confirms T3's target-side session deadline moved forward too.
            pendingExtensions.push({
              lease: currentLease,
              targetExpiresMs,
              nextSessionExpiresMs,
            });
            continue;
          }
        }
      } else {
        // On `unavailable` (helper/authority outage): NEVER extend `expiresAt`
        // or `sessionExpiresAt`; re-check local wall-clock UTC expiry in case
        // the deadline passed during the helper wait.
        if (
          checkNowMs >= Date.parse(currentLease.expiresAt) ||
          checkNowMs >= Date.parse(currentLease.sessionExpiresAt)
        ) {
          shouldRevoke = true;
          expiredNow = true;
        }
      }

      if (shouldRevoke) {
        if (expiredNow) expiredLeases += 1;
        helperToRevoke.push(Object.freeze({ ...currentLease, revoking: true }));
        nextRevoked[currentLease.leaseId] = iso(checkNowMs);
        mutated = true;
      } else {
        kept[currentLease.leaseId] = currentLease;
      }
    }

    // Phase B2: For confirmed leases whose deadline advanced, extend active T3
    // sessions concurrently via `t3 lazurio lease-extend`. Only advance stored
    // `lease.expiresAt` when `lease-extend` succeeds; on failure, keep the
    // shorter bound so local state never outpaces T3's target-side deadline.
    if (pendingExtensions.length > 0) {
      launcher ??= await resolveT3(seams.tools);
      const anyV1Extension = pendingExtensions.some(
        (item) => item.lease.nativeLeaseAuthorizationV1 === true,
      );
      const supportsAuthorizationV1 =
        launcher !== undefined && anyV1Extension
          ? await t3OffersAll(launcher, t3Env(seams.tools), seams.tools.run, [
              "nativeLeaseAuthorization",
            ])
          : false;
      const extensionResults =
        launcher === undefined
          ? pendingExtensions.map((item) => [item, false] as const)
          : await Promise.all(
              pendingExtensions.map(
                async (item) =>
                  [
                    item,
                    await extendLeaseInT3(
                      seams.tools,
                      launcher as string,
                      item.lease.leaseId,
                      iso(item.targetExpiresMs),
                      nativeChatCliRevokeTimeoutMs,
                      {
                        authorizationV1:
                          item.lease.nativeLeaseAuthorizationV1 === true,
                        supportsAuthorizationV1,
                      },
                    ),
                  ] as const,
              ),
            );
      const postExtendNowMs = Math.max(checkNowMs, seams.now());
      for (const [item, extended] of extensionResults) {
        const storedExpiresMs = Math.min(
          Date.parse(item.lease.expiresAt),
          item.nextSessionExpiresMs,
        );
        const effectiveExpiresMs = extended
          ? item.targetExpiresMs
          : storedExpiresMs;
        const nextExpiresAt = iso(effectiveExpiresMs);
        const nextSessionExpiresAt = iso(item.nextSessionExpiresMs);
        const updated =
          nextExpiresAt !== item.lease.expiresAt ||
          nextSessionExpiresAt !== item.lease.sessionExpiresAt
            ? Object.freeze({
                ...item.lease,
                expiresAt: nextExpiresAt,
                sessionExpiresAt: nextSessionExpiresAt,
              })
            : item.lease;
        if (updated !== item.lease) mutated = true;
        if (
          postExtendNowMs >= effectiveExpiresMs ||
          postExtendNowMs >= item.nextSessionExpiresMs
        ) {
          expiredLeases += 1;
          helperToRevoke.push(Object.freeze({ ...updated, revoking: true }));
          nextRevoked[updated.leaseId] = iso(postExtendNowMs);
          mutated = true;
        } else {
          kept[updated.leaseId] = updated;
        }
      }
    }
  } else {
    for (const lease of activeCandidates) kept[lease.leaseId] = lease;
  }

  // Phase C: Revoke any leases marked invalid/expired during Phase B.
  const remaining: Record<string, NativeChatLeaseRecord> = {
    ...kept,
    ...failedMap,
  };
  const finalNowMs = Math.max(nowMs, seams.now());
  const finalRevoked = pruneRevokedLeases(nextRevoked, finalNowMs);

  if (helperToRevoke.length > 0) {
    const pendingState: NativeChatLeasesState = Object.freeze({
      version: 1,
      leases: Object.freeze({
        ...remaining,
        ...Object.fromEntries(helperToRevoke.map((l) => [l.leaseId, l])),
      }),
      revokedLeases: finalRevoked,
      revocationSeq,
    });
    await writeNativeChatLeasesState(home, pendingState);
    clearAppliedDeferredMintActions(home, deferredAppliedCount);
    deferredAppliedCount = 0;
    mutated = false;

    launcher ??= await resolveT3(seams.tools);
    if (launcher === undefined) {
      return emptyEnforceReport("t3-missing", {
        activeLeases: Object.keys(pendingState.leases).length,
        expiredLeases,
        revokedLeases,
        revokedSessions,
        pendingRetries: Object.keys(failedMap).length + helperToRevoke.length,
      });
    }

    const phaseCContext = buildRevocationContext(
      pendingState.leases,
      new Set(helperToRevoke.map((l) => l.leaseId)),
      finalNowMs,
      isStartup,
    );
    const outcome = await executeLeaseRevocations(
      seams.tools,
      launcher,
      helperToRevoke,
      { context: phaseCContext },
    );
    cachedSessions = outcome.sessions;
    revokedSessions += outcome.revokedSessions;
    revokedLeases += outcome.completedLeaseIds.size;
    for (const failed of outcome.failedLeases) {
      remaining[failed.lease.leaseId] = buildLeaseRecord({
        ...failed.lease,
        pairingIds: failed.remainingPairingIds,
        revoking: true,
        pairingSweepPending: failed.pairingSweepPending,
      });
    }
    mutated = true;
  }

  const pendingRetries = Object.values(remaining).filter(
    (lease) => lease.revoking,
  ).length;
  const finalState: NativeChatLeasesState = Object.freeze({
    version: 1,
    leases: Object.freeze(remaining),
    revokedLeases: finalRevoked,
    revocationSeq,
  });
  if (mutated) {
    await writeNativeChatLeasesState(home, finalState);
  }
  clearAppliedDeferredMintActions(home, deferredAppliedCount);
  deferredAppliedCount = 0;

  let legacySessions: readonly LegacyChatSession[] = Object.freeze([]);
  let revokedLegacySessions = 0;
  let auditFailed = false;
  if (auditLegacy) {
    launcher ??= await resolveT3(seams.tools);
    if (launcher === undefined) {
      return emptyEnforceReport("t3-missing", {
        activeLeases: Object.keys(remaining).length,
        expiredLeases,
        revokedLeases,
        revokedSessions,
        pendingRetries,
      });
    }
    const sessions =
      cachedSessions ?? (await listSessions(seams.tools, launcher));
    if (sessions === undefined) {
      auditFailed = true;
    } else {
      legacySessions = inventoryLegacyChatSessions(sessions, finalState);
      if (options?.revokeLegacy) {
        for (const legacy of legacySessions) {
          if (await revokeSession(seams.tools, launcher, legacy.sessionId))
            revokedLegacySessions += 1;
          else auditFailed = true;
        }
      }
    }
  }

  return Object.freeze({
    result: pendingRetries > 0 || auditFailed ? "failed" : "enforced",
    activeLeases: Object.keys(remaining).length,
    expiredLeases,
    revokedLeases,
    revokedSessions,
    pendingRetries,
    legacySessions,
    revokedLegacySessions,
  });
}

async function enforceNativeChatLeasesWithMode(
  seams: NativeChatPairingSeams,
  options: EnforceNativeChatLeasesOptions | undefined,
  isStartup: boolean,
): Promise<NativeChatEnforceReport> {
  const home = seams.tools.home;
  if (!home) return emptyEnforceReport("failed");

  const auditLegacy =
    options?.auditLegacy === true || options?.revokeLegacy === true;
  if (!auditLegacy && !hasDeferredMintActions(home)) {
    const quick = await readNativeChatLeasesState(home, seams.uid);
    if (
      quick.kind === "missing" ||
      (quick.kind === "recorded" &&
        Object.keys(quick.state.leases).length === 0)
    ) {
      return emptyEnforceReport("enforced");
    }
  }

  const locked = await withNativeChatLeasesLock(
    home,
    () => enforceUnlocked(seams, options, isStartup),
    seams.lockTimeoutMs,
  );
  if ("activeLeases" in locked) return locked;
  return emptyEnforceReport("busy");
}

/** Run one enforcement pass over all native chat leases. On idle Environments
 * (state file absent or zero active leases) and without `auditLegacy` /
 * `revokeLegacy`, returns immediately with zero `t3` process spawns. */
export async function enforceNativeChatLeases(
  seams: NativeChatPairingSeams,
  options?: EnforceNativeChatLeasesOptions,
): Promise<NativeChatEnforceReport> {
  return enforceNativeChatLeasesWithMode(seams, options, false);
}

/** Typed startup refusal when offline-wake / startup native chat lease
 * enforcement cannot prove expired or damaged sessions are closed. */
export class NativeChatStartupEnforceError extends Error {
  readonly reason: NativeChatEnforceReport["result"] | "exception";
  readonly report: NativeChatEnforceReport | null;
  constructor(
    reason: NativeChatEnforceReport["result"] | "exception",
    report: NativeChatEnforceReport | null = null,
    cause?: unknown,
  ) {
    super(
      `Native chat startup lease enforcement failed closed: ${reason}${
        report !== null && report.pendingRetries > 0
          ? ` (${report.pendingRetries} pending retries)`
          : ""
      }`,
      cause !== undefined ? { cause } : undefined,
    );
    this.name = "NativeChatStartupEnforceError";
    this.reason = reason;
    this.report = report;
  }
}

/** Fail-closed startup enforcement run before Launchpad binds or serves
 * requests (decision 0252):
 * - Missing `native-chat-leases.json` (empty Environment): returns immediately
 *   with 0 `t3` spawns.
 * - Persisted or damaged state: revokes offline-expired or damaged native
 *   sessions locally (`skipHelperRefresh: true`). Throws
 *   `NativeChatStartupEnforceError` if enforcement throws, returns `failed`,
 *   `busy`, `t3-missing`, or leaves `pendingRetries > 0`. */
export async function enforceNativeChatStartup(
  seams: NativeChatPairingSeams,
): Promise<NativeChatEnforceReport> {
  const home = seams.tools.home;
  if (!home) throw new NativeChatStartupEnforceError("failed", null);

  let quick: RecordedLeaseState;
  try {
    quick = await readNativeChatLeasesState(home, seams.uid);
  } catch (error) {
    throw new NativeChatStartupEnforceError("exception", null, error);
  }
  if (quick.kind === "missing" && !hasDeferredMintActions(home))
    return emptyEnforceReport("enforced");

  let report: NativeChatEnforceReport;
  try {
    report = await enforceNativeChatLeasesWithMode(
      seams,
      { skipHelperRefresh: true },
      true,
    );
  } catch (error) {
    throw new NativeChatStartupEnforceError("exception", null, error);
  }
  const closedCleanly =
    (report.result === "enforced" || report.result === "closed-damaged") &&
    report.pendingRetries === 0;
  if (!closedCleanly) {
    throw new NativeChatStartupEnforceError(report.result, report);
  }
  return report;
}

function matchesSelector(
  lease: NativeChatLeaseRecord,
  selector: NativeChatRevokeSelector,
): boolean {
  if ("all" in selector) return true;
  if ("leaseId" in selector) return lease.leaseId === selector.leaseId;
  if ("subject" in selector) return lease.subject === selector.subject;
  return lease.organization === selector.organization;
}

/** Actively revoke every bound T3 pairing code and T3 session matching
 * `selector` (`leaseId`, `subject`, `organization`, or `all`). Persists
 * bounded revocation tombstones (`revokedLeases`) for every matched lease and
 * any explicit `leaseId` selector (even when absent from `leases`) BEFORE
 * releasing the lock. */
export async function revokeNativeChatLeases(
  seams: NativeChatPairingSeams,
  selector: NativeChatRevokeSelector,
): Promise<NativeChatRevokeReport> {
  const home = seams.tools.home;
  if (!home) return { result: "failed", revokedLeases: 0, revokedSessions: 0 };
  const locked = await withNativeChatLeasesLock(
    home,
    async () => {
      const nowMs = seams.now();
      const revokedAt = iso(nowMs);
      const recorded = await readNativeChatLeasesState(home, seams.uid);
      if (recorded.kind === "damaged") {
        const launcher = await resolveT3(seams.tools);
        if (launcher === undefined)
          return {
            result: "t3-missing" as const,
            revokedLeases: 0,
            revokedSessions: 0,
          };
        const tombstones =
          "leaseId" in selector
            ? Object.freeze({ [selector.leaseId]: revokedAt })
            : Object.freeze({});
        const closed = await closeDamagedState(
          seams.tools,
          launcher,
          tombstones,
          1,
        );
        if (closed.ok) clearAllDeferredMintActions(home);
        return {
          result: closed.ok ? ("revoked" as const) : ("failed" as const),
          revokedLeases: 0,
          revokedSessions: closed.revokedSessions,
        };
      }

      const rawState =
        recorded.kind === "recorded"
          ? recorded.state
          : emptyNativeChatLeasesState;
      const deferred = applyDeferredMintActions(home, rawState);
      const state = deferred.state;
      const kept: Record<string, NativeChatLeaseRecord> = {};
      const toRevoke: NativeChatLeaseRecord[] = [];
      for (const [id, lease] of Object.entries(state.leases)) {
        if (matchesSelector(lease, selector)) {
          const { active: activeMints, hadExpired } = partitionInFlightMints(
            lease.inFlightMints,
            nowMs,
            false,
          );
          toRevoke.push(
            buildLeaseRecord({
              ...lease,
              revoking: true,
              pairingSweepPending:
                lease.pairingSweepPending === true || hadExpired,
              inFlightMints: activeMints,
            }),
          );
        } else {
          kept[id] = lease;
        }
      }

      const nextRevocationSeq = (state.revocationSeq ?? 0) + 1;
      const nextRevokedMutable: Record<string, string> = {
        ...pruneRevokedLeases(state.revokedLeases, nowMs),
      };
      for (const lease of toRevoke)
        nextRevokedMutable[lease.leaseId] = revokedAt;
      if ("leaseId" in selector)
        nextRevokedMutable[selector.leaseId] = revokedAt;
      const frozenRevoked = pruneRevokedLeases(nextRevokedMutable, nowMs);

      const extraSubjects =
        "leaseId" in selector &&
        !toRevoke.some((lease) => lease.leaseId === selector.leaseId)
          ? [nativeLeaseSessionSubject(selector.leaseId)]
          : [];
      const revokeAllSubjects = "all" in selector;

      const preRevokeLeases: Record<string, NativeChatLeaseRecord> = {
        ...kept,
        ...Object.fromEntries(toRevoke.map((lease) => [lease.leaseId, lease])),
      };

      // Always persist tombstones, `revocationSeq`, and `revoking: true` BEFORE
      // invoking `t3` and BEFORE releasing the lock so no stale in-flight or
      // future mint for a revoked lease can slip through.
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze(preRevokeLeases),
          revokedLeases: frozenRevoked,
          revocationSeq: nextRevocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferred.appliedCount);

      if (
        toRevoke.length === 0 &&
        extraSubjects.length === 0 &&
        !revokeAllSubjects
      ) {
        return {
          result: "revoked" as const,
          revokedLeases: 0,
          revokedSessions: 0,
        };
      }

      const launcher = await resolveT3(seams.tools);
      if (launcher === undefined)
        return {
          result: "t3-missing" as const,
          revokedLeases: 0,
          revokedSessions: 0,
        };

      const context = buildRevocationContext(
        preRevokeLeases,
        new Set(toRevoke.map((lease) => lease.leaseId)),
        nowMs,
      );
      const outcome = await executeLeaseRevocations(
        seams.tools,
        launcher,
        toRevoke,
        {
          extraSubjects,
          revokeAllNativeLeaseSubjects: revokeAllSubjects,
          context,
        },
      );

      const remaining: Record<string, NativeChatLeaseRecord> = { ...kept };
      for (const failed of outcome.failedLeases) {
        remaining[failed.lease.leaseId] = buildLeaseRecord({
          ...failed.lease,
          pairingIds: failed.remainingPairingIds,
          revoking: true,
          pairingSweepPending: failed.pairingSweepPending,
        });
      }
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze(remaining),
          revokedLeases: frozenRevoked,
          revocationSeq: nextRevocationSeq,
        }),
      );

      const anyFailed = outcome.failedLeases.length > 0 || outcome.extraFailed;
      return {
        result: anyFailed ? ("failed" as const) : ("revoked" as const),
        revokedLeases: outcome.completedLeaseIds.size,
        revokedSessions: outcome.revokedSessions,
      };
    },
    seams.lockTimeoutMs,
  );
  return "revokedLeases" in locked
    ? locked
    : { result: "busy", revokedLeases: 0, revokedSessions: 0 };
}

export type MintNativeChatPairingOutcome =
  | Readonly<{
      kind: "issued";
      credential: string;
      expiresAt: string;
      leaseExpiresAt: string;
      sessionExpiresAt: string;
    }>
  | Readonly<{
      kind: "refused";
      status: number;
      reason:
        | "invalid-lease"
        | "lease-unconfirmed"
        | "lease-expired"
        | "t3-launcher-missing"
        | "t3-native-lease-unsupported"
        | "lease-state-damaged"
        | "lease-state-busy"
        | "t3-pairing-failed";
    }>;

type MintInternalOptions = Readonly<{
  expectedRevocationSeq?: number;
  onRevocationSeqMismatch?: () => void;
}>;

/** Mint one short-lived native T3 pairing code explicitly bound to `leaseId`
 * and an exact target-side absolute session deadline (`<= 240s`, `<= 8h` wall)
 * via `t3 lazurio pairing --base-dir --ttl --lease-id --session-expires-at`.
 * Requires BOTH `nativeLeaseBinding: true` and `nativeLeaseExtend: true` from
 * `t3 lazurio capabilities` (fails closed otherwise), requires a valid
 * revocable `pairingId` in T3 output (cleaning up fail-closed on malformed
 * output), honors revocation tombstones under the file lock both before and
 * after minting, and verifies the post-mint clock has not passed the clamped
 * absolute lease deadline. */
export async function mintNativeChatPairing(
  lease: ConfirmedNativeChatLease,
  seams: NativeChatPairingSeams,
  options?: MintInternalOptions,
): Promise<MintNativeChatPairingOutcome> {
  const home = seams.tools.home;
  if (!home)
    return { kind: "refused", status: 503, reason: "t3-pairing-failed" };

  const nowMs = seams.now();
  const expiresAtMs = parseUtcInstant(lease.expiresAt);
  const sessionExpiresAtMs = parseUtcInstant(lease.sessionExpiresAt);
  if (
    !nativeChatLeaseIdPattern.test(lease.leaseId) ||
    !nativeChatUuidPattern.test(lease.subject) ||
    !isNativeChatGrant(lease.grant) ||
    (lease.organization !== null &&
      !isValidNativeChatOrganization(lease.organization)) ||
    (lease.username !== null && !isLazurioUsername(lease.username)) ||
    expiresAtMs === null ||
    sessionExpiresAtMs === null ||
    expiresAtMs <= nowMs ||
    expiresAtMs > nowMs + maxNativeChatLeaseMs ||
    sessionExpiresAtMs <= nowMs ||
    sessionExpiresAtMs > nowMs + maxNativeChatSessionMs ||
    !leasePermittedForEnvironment(lease, {
      assignedSubject: seams.assignedSubject,
      machineKind: seams.machineKind,
    })
  ) {
    return { kind: "refused", status: 400, reason: "invalid-lease" };
  }

  const clampedSessionExpiresMs = Math.min(
    sessionExpiresAtMs,
    nowMs + maxNativeChatSessionMs,
  );
  const initialLeaseExpiresMs = Math.min(
    expiresAtMs,
    nowMs + maxEffectiveNativeChatLeaseMs,
    clampedSessionExpiresMs,
  );
  if (
    computeNativeChatPairingTtlSeconds(initialLeaseExpiresMs, nowMs) === null
  ) {
    return { kind: "refused", status: 403, reason: "lease-expired" };
  }

  const launcher = await resolveT3(seams.tools);
  if (launcher === undefined) {
    return { kind: "refused", status: 409, reason: "t3-launcher-missing" };
  }

  const env = t3Env(seams.tools);
  const wantAuthorizationV1 = seams.nativeLeaseAuthorizationV1 === true;
  const supportsNativeLease = await t3OffersAll(
    launcher,
    env,
    seams.tools.run,
    wantAuthorizationV1
      ? ["nativeLeaseBinding", "nativeLeaseExtend", "nativeLeaseAuthorization"]
      : ["nativeLeaseBinding", "nativeLeaseExtend"],
  );
  if (!supportsNativeLease) {
    return {
      kind: "refused",
      status: 501,
      reason: "t3-native-lease-unsupported",
    };
  }

  // Step 1 (short lock): check tombstones, persist lease record + in-flight
  // mint marker BEFORE invoking `t3`, so a crash or timeout mid-mint leaves a
  // durable record for local expiry cleanup, concurrent malformed-output
  // cleanup on another lease never sweeps this mint, and revoked leases can
  // never be recreated. On a same-lease remint, never advance stored
  // `expiresAt` past `previous.expiresAt` before existing live T3 sessions are
  // extended via `t3 lazurio lease-extend`.
  const mintId = `mint_${randomUUID().replaceAll("-", "")}`;
  const preMint = await withNativeChatLeasesLock(
    home,
    async () => {
      const recorded = await readNativeChatLeasesState(home, seams.uid);
      if (recorded.kind === "damaged") {
        await closeDamagedState(seams.tools, launcher);
        clearAllDeferredMintActions(home);
        return {
          kind: "refused" as const,
          status: 503,
          reason: "lease-state-damaged" as const,
        };
      }
      const rawState =
        recorded.kind === "recorded"
          ? recorded.state
          : emptyNativeChatLeasesState;
      const deferred = applyDeferredMintActions(home, rawState);
      const state = deferred.state;
      const preMintNowMs = Math.max(nowMs, seams.now());
      const prunedRevoked = pruneRevokedLeases(
        state.revokedLeases,
        preMintNowMs,
      );
      const revocationSeq = state.revocationSeq ?? 0;
      const previous = state.leases[lease.leaseId];
      if (lease.leaseId in prunedRevoked || previous?.revoking) {
        if (deferred.mutated) {
          await writeNativeChatLeasesState(
            home,
            Object.freeze({
              version: 1,
              leases: state.leases,
              revokedLeases: prunedRevoked,
              revocationSeq,
            }),
          );
          clearAppliedDeferredMintActions(home, deferred.appliedCount);
        }
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-unconfirmed" as const,
        };
      }
      if (
        options?.expectedRevocationSeq !== undefined &&
        revocationSeq !== options.expectedRevocationSeq
      ) {
        options.onRevocationSeqMismatch?.();
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-unconfirmed" as const,
        };
      }
      if (
        previous !== undefined &&
        (previous.subject !== lease.subject ||
          previous.grant !== lease.grant ||
          (previous.organization !== null &&
            lease.organization !== null &&
            previous.organization !== lease.organization) ||
          (previous.nativeLeaseAuthorizationV1 === true) !==
            wantAuthorizationV1)
      ) {
        return {
          kind: "refused" as const,
          status: 400,
          reason: "invalid-lease" as const,
        };
      }
      const previousExpiresMs =
        previous !== undefined ? Date.parse(previous.expiresAt) : null;
      const previousSessionExpiresMs =
        previous !== undefined ? Date.parse(previous.sessionExpiresAt) : null;
      const effectiveSessionExpiresMs =
        previousSessionExpiresMs !== null
          ? Math.min(previousSessionExpiresMs, clampedSessionExpiresMs)
          : clampedSessionExpiresMs;
      const effectiveLeaseExpiresMs = Math.min(
        expiresAtMs,
        nowMs + maxEffectiveNativeChatLeaseMs,
        effectiveSessionExpiresMs,
      );
      const violatesNoShortening =
        previous !== undefined &&
        (clampedSessionExpiresMs < (previousSessionExpiresMs as number) ||
          effectiveLeaseExpiresMs < (previousExpiresMs as number));
      if (violatesNoShortening && previous !== undefined) {
        // Wire contract violation: `expiresAt` is monotonically non-decreasing
        // and `sessionExpiresAt` is immutable for an active `leaseId`. Early
        // termination must be a revocation, never an in-place shortening. Fail
        // closed: tombstone `leaseId`, preserve the committed target-side
        // deadline on `revoking: true`, revoke all existing unspent pairings
        // and live sessions (retaining durable retry on failure), and refuse
        // issuance with `403 lease-unconfirmed`.
        const revokedAt = iso(preMintNowMs);
        const nextRevoked = pruneRevokedLeases(
          { ...prunedRevoked, [lease.leaseId]: revokedAt },
          preMintNowMs,
        );
        const nextRevocationSeq = revocationSeq + 1;
        const revokeTarget = buildLeaseRecord({
          ...previous,
          revoking: true,
          pairingSweepPending: true,
        });
        const preRevokeLeases: Record<string, NativeChatLeaseRecord> = {
          ...state.leases,
          [lease.leaseId]: revokeTarget,
        };
        await writeNativeChatLeasesState(
          home,
          Object.freeze({
            version: 1,
            leases: Object.freeze(preRevokeLeases),
            revokedLeases: nextRevoked,
            revocationSeq: nextRevocationSeq,
          }),
        );
        clearAppliedDeferredMintActions(home, deferred.appliedCount);
        const revokeContext = buildRevocationContext(
          preRevokeLeases,
          new Set([lease.leaseId]),
          preMintNowMs,
        );
        const revokeOutcome = await executeLeaseRevocations(
          seams.tools,
          launcher,
          [revokeTarget],
          { context: revokeContext },
        );
        const nextLeases: Record<string, NativeChatLeaseRecord> = {
          ...state.leases,
        };
        const failed = revokeOutcome.failedLeases[0];
        if (failed !== undefined) {
          nextLeases[lease.leaseId] = buildLeaseRecord({
            ...previous,
            pairingIds: failed.remainingPairingIds,
            revoking: true,
            pairingSweepPending: failed.pairingSweepPending,
          });
        } else {
          delete nextLeases[lease.leaseId];
        }
        await writeNativeChatLeasesState(
          home,
          Object.freeze({
            version: 1,
            leases: Object.freeze(nextLeases),
            revokedLeases: nextRevoked,
            revocationSeq: nextRevocationSeq,
          }),
        );
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-unconfirmed" as const,
        };
      }
      const pairingTtlSeconds = computeNativeChatPairingTtlSeconds(
        effectiveLeaseExpiresMs,
        preMintNowMs,
      );
      if (
        pairingTtlSeconds === null ||
        effectiveLeaseExpiresMs <= preMintNowMs
      ) {
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-expired" as const,
        };
      }
      const issuedAt = iso(preMintNowMs);
      // On same-lease remint, keep stored `expiresAt` at `previous.expiresAt`
      // until `t3 lazurio lease-extend` confirms existing live sessions moved
      // forward too (no-shortening above ensures `effectiveLeaseExpiresMs >= previous.expiresAt`).
      const storedLeaseExpiresMs =
        previous !== undefined
          ? Math.min(Date.parse(previous.expiresAt), effectiveLeaseExpiresMs)
          : effectiveLeaseExpiresMs;
      const nextInFlightMints: Record<string, string> = {
        ...(previous?.inFlightMints ?? {}),
        [mintId]: iso(preMintNowMs + nativeChatInFlightMintTtlMs),
      };
      const nextRecord = buildLeaseRecord({
        leaseId: lease.leaseId,
        subject: lease.subject,
        organization: previous?.organization ?? lease.organization,
        grant: lease.grant,
        username: lease.username ?? previous?.username ?? null,
        issuedAt: previous?.issuedAt ?? issuedAt,
        expiresAt: iso(storedLeaseExpiresMs),
        sessionExpiresAt: iso(effectiveSessionExpiresMs),
        pairingIds: previous?.pairingIds ?? Object.freeze([]),
        revoking: false,
        pairingSweepPending: previous?.pairingSweepPending === true,
        inFlightMints: nextInFlightMints,
        ...(wantAuthorizationV1
          ? { nativeLeaseAuthorizationV1: true as const }
          : {}),
      });
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze({
            ...state.leases,
            [lease.leaseId]: nextRecord,
          }),
          revokedLeases: prunedRevoked,
          revocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferred.appliedCount);
      return {
        kind: "ok" as const,
        issuedAt,
        record: nextRecord,
        pairingTtlSeconds,
        effectiveLeaseExpiresMs,
        storedLeaseExpiresMs,
      };
    },
    seams.lockTimeoutMs,
  );
  if ("result" in preMint) {
    return { kind: "refused", status: 503, reason: "lease-state-busy" };
  }
  if (preMint.kind === "refused") return preMint;
  const { pairingTtlSeconds, effectiveLeaseExpiresMs, storedLeaseExpiresMs } =
    preMint;
  const targetSessionExpiresAt = iso(effectiveLeaseExpiresMs);

  // Step 2 (unlocked): mint one-time pairing token explicitly bound to leaseId
  // and the exact target-side absolute session deadline (`<= 240s`, `<= 8h`
  // wall). Delayed creation or redemption can never shift session expiry past
  // `--session-expires-at`. Concurrent pairings proceed in parallel.
  const minted = await seams.tools.run(
    [
      launcher,
      "lazurio",
      "pairing",
      "--base-dir",
      baseDir(home),
      "--ttl",
      `${pairingTtlSeconds}s`,
      "--lease-id",
      lease.leaseId,
      "--session-expires-at",
      targetSessionExpiresAt,
      ...(wantAuthorizationV1 ? ["--native-lease-authorization-v1"] : []),
      "--label",
      nativeChatPairingLabel(lease.username),
      "--json",
    ],
    chatPairing.timeoutMs,
    env,
  );
  const parsed =
    minted === "timeout" || minted.exitCode !== 0
      ? null
      : parseT3PairingOutput(minted.stdout);
  if (parsed === null) {
    // Fail closed: if `t3 lazurio pairing` timed out or exited 0 with
    // missing/invalid `id` or malformed JSON, a pairing may still exist
    // unindexed in T3. Clean up any lease-scoped unindexed pairings and
    // matching lease sessions immediately, and never return an unindexed
    // credential. On non-zero exit, still clear our in-flight marker so other
    // leases are not blocked by it.
    if (minted === "timeout" || minted.exitCode === 0) {
      await cleanupUnindexedMint(
        home,
        seams,
        launcher,
        lease.leaseId,
        mintId,
        preMint.record,
      );
    } else {
      await clearInFlightMint(home, seams, lease.leaseId, mintId);
    }
    return { kind: "refused", status: 503, reason: "t3-pairing-failed" };
  }

  // Step 3 (short lock): attach the required revocable `pairingId`, clear
  // `mintId`, extend existing live T3 sessions on same-lease remint before
  // advancing stored `expiresAt`, or immediately revoke if this lease was
  // revoked concurrently or if subprocess execution delayed past
  // `effectiveLeaseExpiresMs`.
  const postMint = await withNativeChatLeasesLock(
    home,
    async () => {
      const recorded = await readNativeChatLeasesState(home, seams.uid);
      if (recorded.kind === "damaged") {
        await revokePairing(seams.tools, launcher, parsed.id);
        await closeDamagedState(seams.tools, launcher);
        clearAllDeferredMintActions(home);
        return {
          kind: "refused" as const,
          status: 503,
          reason: "lease-state-damaged" as const,
        };
      }
      const rawState =
        recorded.kind === "recorded"
          ? recorded.state
          : emptyNativeChatLeasesState;
      const deferred = applyDeferredMintActions(home, rawState);
      const state = deferred.state;
      const postMintNowMs = Math.max(nowMs, seams.now());
      const prunedRevoked = pruneRevokedLeases(
        state.revokedLeases,
        postMintNowMs,
      );
      const revocationSeq = state.revocationSeq ?? 0;
      const current = state.leases[lease.leaseId];
      if (
        lease.leaseId in prunedRevoked ||
        current === undefined ||
        current.revoking
      ) {
        const base = current ?? preMint.record;
        const cleanupLease = buildLeaseRecord({
          ...base,
          pairingIds: Object.freeze([
            ...new Set([...(current?.pairingIds ?? []), parsed.id]),
          ]),
          revoking: true,
          inFlightMints: removeInFlightMint(base.inFlightMints, mintId),
        });
        const context = buildRevocationContext(
          state.leases,
          new Set([lease.leaseId]),
          postMintNowMs,
        );
        const cleanup = await executeLeaseRevocations(
          seams.tools,
          launcher,
          [cleanupLease],
          { context },
        );
        const nextRevoked = pruneRevokedLeases(
          {
            ...prunedRevoked,
            [lease.leaseId]: prunedRevoked[lease.leaseId] ?? iso(postMintNowMs),
          },
          postMintNowMs,
        );
        if (cleanup.failedLeases.length > 0) {
          const failed = cleanup.failedLeases[0] as LeaseRevocationPlan;
          await writeNativeChatLeasesState(
            home,
            Object.freeze({
              version: 1,
              leases: Object.freeze({
                ...state.leases,
                [lease.leaseId]: buildLeaseRecord({
                  ...failed.lease,
                  pairingIds: failed.remainingPairingIds,
                  revoking: true,
                  pairingSweepPending: failed.pairingSweepPending,
                }),
              }),
              revokedLeases: nextRevoked,
              revocationSeq,
            }),
          );
          clearAppliedDeferredMintActions(home, deferred.appliedCount);
        } else if (
          !(lease.leaseId in prunedRevoked) ||
          current !== undefined ||
          deferred.mutated
        ) {
          const nextLeases: Record<string, NativeChatLeaseRecord> = {
            ...state.leases,
          };
          delete nextLeases[lease.leaseId];
          await writeNativeChatLeasesState(
            home,
            Object.freeze({
              version: 1,
              leases: Object.freeze(nextLeases),
              revokedLeases: nextRevoked,
              revocationSeq,
            }),
          );
          clearAppliedDeferredMintActions(home, deferred.appliedCount);
        }
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-unconfirmed" as const,
        };
      }
      const currentExpiresMs = Date.parse(current.expiresAt);
      const currentSessionExpiresMs = Date.parse(current.sessionExpiresAt);
      if (
        postMintNowMs >= effectiveLeaseExpiresMs ||
        postMintNowMs >= currentExpiresMs ||
        postMintNowMs >= currentSessionExpiresMs
      ) {
        const nextInFlight = removeInFlightMint(current.inFlightMints, mintId);
        if (
          postMintNowMs >= currentExpiresMs ||
          postMintNowMs >= currentSessionExpiresMs
        ) {
          const cleanupLease = buildLeaseRecord({
            ...current,
            pairingIds: Object.freeze([
              ...new Set([...current.pairingIds, parsed.id]),
            ]),
            revoking: true,
            inFlightMints: nextInFlight,
          });
          const context = buildRevocationContext(
            state.leases,
            new Set([lease.leaseId]),
            postMintNowMs,
          );
          const cleanup = await executeLeaseRevocations(
            seams.tools,
            launcher,
            [cleanupLease],
            { context },
          );
          const nextRevoked = pruneRevokedLeases(
            {
              ...prunedRevoked,
              [lease.leaseId]:
                prunedRevoked[lease.leaseId] ?? iso(postMintNowMs),
            },
            postMintNowMs,
          );
          const nextLeases: Record<string, NativeChatLeaseRecord> = {
            ...state.leases,
          };
          if (cleanup.failedLeases.length > 0) {
            const failed = cleanup.failedLeases[0] as LeaseRevocationPlan;
            nextLeases[lease.leaseId] = buildLeaseRecord({
              ...failed.lease,
              pairingIds: failed.remainingPairingIds,
              revoking: true,
              pairingSweepPending: failed.pairingSweepPending,
            });
          } else {
            delete nextLeases[lease.leaseId];
          }
          await writeNativeChatLeasesState(
            home,
            Object.freeze({
              version: 1,
              leases: Object.freeze(nextLeases),
              revokedLeases: nextRevoked,
              revocationSeq,
            }),
          );
          clearAppliedDeferredMintActions(home, deferred.appliedCount);
        } else {
          const revoked = await revokePairing(seams.tools, launcher, parsed.id);
          const updatedPairingIds =
            !revoked && !current.pairingIds.includes(parsed.id)
              ? Object.freeze([...current.pairingIds, parsed.id])
              : current.pairingIds;
          await writeNativeChatLeasesState(
            home,
            Object.freeze({
              version: 1,
              leases: Object.freeze({
                ...state.leases,
                [lease.leaseId]: buildLeaseRecord({
                  ...current,
                  pairingIds: updatedPairingIds,
                  inFlightMints: nextInFlight,
                }),
              }),
              revokedLeases: prunedRevoked,
              revocationSeq,
            }),
          );
          clearAppliedDeferredMintActions(home, deferred.appliedCount);
        }
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-expired" as const,
        };
      }
      if (
        effectiveLeaseExpiresMs > currentSessionExpiresMs ||
        currentExpiresMs < storedLeaseExpiresMs ||
        (current.nativeLeaseAuthorizationV1 === true) !== wantAuthorizationV1
      ) {
        // A concurrent mint or enforcement pass shortened this lease's wall
        // below the `--session-expires-at` already baked into this pairing:
        // revoke the over-wall pairing and refuse so no credential whose T3
        // session outlives the shortened wall is ever issued.
        const nextInFlight = removeInFlightMint(current.inFlightMints, mintId);
        const revoked = await revokePairing(seams.tools, launcher, parsed.id);
        const updatedPairingIds =
          !revoked && !current.pairingIds.includes(parsed.id)
            ? Object.freeze([...current.pairingIds, parsed.id])
            : current.pairingIds;
        await writeNativeChatLeasesState(
          home,
          Object.freeze({
            version: 1,
            leases: Object.freeze({
              ...state.leases,
              [lease.leaseId]: buildLeaseRecord({
                ...current,
                pairingIds: updatedPairingIds,
                inFlightMints: nextInFlight,
              }),
            }),
            revokedLeases: prunedRevoked,
            revocationSeq,
          }),
        );
        clearAppliedDeferredMintActions(home, deferred.appliedCount);
        return {
          kind: "refused" as const,
          status: 403,
          reason: "lease-unconfirmed" as const,
        };
      }
      const nextInFlight = removeInFlightMint(current.inFlightMints, mintId);
      const nextPairingIds = !current.pairingIds.includes(parsed.id)
        ? Object.freeze([...current.pairingIds, parsed.id])
        : current.pairingIds;
      const desiredExtendExpiresMs = Math.min(
        effectiveLeaseExpiresMs,
        currentSessionExpiresMs,
      );
      let nextExpiresAt = current.expiresAt;
      if (desiredExtendExpiresMs > currentExpiresMs) {
        const extended = await extendLeaseInT3(
          seams.tools,
          launcher,
          lease.leaseId,
          iso(desiredExtendExpiresMs),
          nativeChatCliRevokeTimeoutMs,
          {
            authorizationV1: current.nativeLeaseAuthorizationV1 === true,
          },
        );
        if (extended) {
          nextExpiresAt = iso(desiredExtendExpiresMs);
        }
      }
      const updatedRecord = buildLeaseRecord({
        ...current,
        expiresAt: nextExpiresAt,
        pairingIds: nextPairingIds,
        inFlightMints: nextInFlight,
      });
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze({
            ...state.leases,
            [lease.leaseId]: updatedRecord,
          }),
          revokedLeases: prunedRevoked,
          revocationSeq,
        }),
      );
      clearAppliedDeferredMintActions(home, deferred.appliedCount);
      return { kind: "ok" as const, record: updatedRecord };
    },
    seams.lockTimeoutMs,
  );
  if ("result" in postMint) {
    const revoked = await revokePairing(seams.tools, launcher, parsed.id).catch(
      () => false,
    );
    if (revoked) {
      enqueueDeferredMintAction(home, {
        kind: "clear-in-flight",
        leaseId: lease.leaseId,
        mintId,
      });
    } else {
      enqueueDeferredMintAction(home, {
        kind: "revoke-pairing",
        leaseId: lease.leaseId,
        mintId,
        pairingId: parsed.id,
        fallbackRecord: preMint.record,
      });
    }
    return { kind: "refused", status: 503, reason: "lease-state-busy" };
  }
  if (postMint.kind === "refused") return postMint;

  const finalRecord = postMint.record;
  const clampedPairingExpiresAt = iso(
    Math.min(Date.parse(parsed.expiresAt), effectiveLeaseExpiresMs),
  );
  const issuanceEvent: NativeChatIssuanceEvent = Object.freeze({
    event: "lazurio.native_chat_pairing.issued",
    leaseId: lease.leaseId,
    subject: lease.subject,
    organization: finalRecord.organization,
    grant: lease.grant,
    pairingId: parsed.id,
    issuedAt: preMint.issuedAt,
    expiresAt: finalRecord.expiresAt,
    sessionExpiresAt: finalRecord.sessionExpiresAt,
    pairingTtlSeconds,
  });
  if (seams.onIssued) seams.onIssued(issuanceEvent);
  else console.log(JSON.stringify(issuanceEvent));

  return {
    kind: "issued",
    credential: parsed.credential,
    expiresAt: clampedPairingExpiresAt,
    leaseExpiresAt: finalRecord.expiresAt,
    sessionExpiresAt: finalRecord.sessionExpiresAt,
  };
}

function parseRevokeBody(text: string): NativeChatRevokeSelector | null {
  if (text.length === 0 || text.length > maxRevokeBodyBytes) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1) return null;
  if (
    keys[0] === "leaseId" &&
    typeof value.leaseId === "string" &&
    nativeChatLeaseIdPattern.test(value.leaseId)
  )
    return { leaseId: value.leaseId };
  if (
    keys[0] === "subject" &&
    typeof value.subject === "string" &&
    nativeChatUuidPattern.test(value.subject)
  )
    return { subject: value.subject };
  if (
    keys[0] === "organization" &&
    isValidNativeChatOrganization(value.organization)
  )
    return { organization: value.organization };
  if (keys[0] === "all" && value.all === true) return { all: true };
  return null;
}

const noStoreHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

function hasBrowserOrProxyHeaders(headers: Headers): boolean {
  if (
    headers.has("cookie") ||
    headers.has("origin") ||
    headers.has("x-forwarded-for") ||
    headers.has("x-forwarded-host") ||
    headers.has("x-forwarded-proto")
  )
    return true;
  for (const name of headers.keys()) {
    if (name.toLowerCase().startsWith("sec-fetch-")) return true;
  }
  return false;
}

function isJsonContentType(headers: Headers): boolean {
  const contentType = headers.get("content-type") ?? "";
  return contentType.split(";")[0]?.trim().toLowerCase() === "application/json";
}

export function createNativeChatPairingRoutes(options: {
  seams: () => NativeChatPairingSeams;
  enabled: () => boolean;
  isClosing: () => boolean;
}) {
  const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: noStoreHeaders });

  return {
    handles(pathname: string): boolean {
      return (
        pathname === nativeChatPairingPath || pathname === nativeChatRevokePath
      );
    },

    async handle(request: Request, url: URL): Promise<Response> {
      if (options.isClosing()) return json({ error: "closing" }, 503);
      if (request.method !== "POST")
        return json({ error: "method-not-allowed" }, 405);
      if ([...url.searchParams.keys()].length > 0)
        return json({ error: "invalid-request" }, 400);
      // Disjoint from browser sessions and reverse-proxied traffic: Cookie,
      // Origin, Sec-Fetch-*, and X-Forwarded-* headers are always refused.
      if (hasBrowserOrProxyHeaders(request.headers))
        return json({ error: "browser-request" }, 403);

      if (!options.enabled()) return json({ error: "not-found" }, 404);
      if (!isJsonContentType(request.headers))
        return json({ error: "invalid-request" }, 400);

      if (url.pathname === nativeChatRevokePath) {
        const text = await request.text().catch(() => "");
        const selector = parseRevokeBody(text);
        if (selector === null) return json({ error: "invalid-request" }, 400);
        const report = await revokeNativeChatLeases(options.seams(), selector);
        if (report.result === "busy") return json({ error: "busy" }, 503);
        if (report.result === "failed" || report.result === "t3-missing")
          return json({ error: report.result }, 503);
        return json({
          kind: "native-chat-revoked",
          revokedLeases: report.revokedLeases,
          revokedSessions: report.revokedSessions,
        });
      }

      // POST /api/internal/native-chat/pairing
      const seams = options.seams();
      const text = await request.text().catch(() => "");
      const bodyLease = parseNativeChatPairingBody(text, seams.now());
      if (bodyLease === null) return json({ error: "invalid-request" }, 400);
      if (
        !leasePermittedForEnvironment(bodyLease, {
          assignedSubject: seams.assignedSubject,
          machineKind: seams.machineKind,
        })
      )
        return json({ error: "lease-unconfirmed" }, 403);

      // Capture revocationSeq before confirming at helper. If a concurrent
      // subject/organization/all revocation completes between helper
      // confirmation and acquiring the pre-mint lock (without tombstoning this
      // leaseId directly), re-confirm once at the helper before minting.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let expectedRevocationSeq: number | undefined;
        if (seams.tools.home) {
          const preCheck = await readNativeChatLeasesState(
            seams.tools.home,
            seams.uid,
          );
          if (preCheck.kind === "recorded") {
            const revoked = pruneRevokedLeases(
              preCheck.state.revokedLeases,
              seams.now(),
            );
            if (bodyLease.leaseId in revoked)
              return json({ error: "lease-unconfirmed" }, 403);
            expectedRevocationSeq = preCheck.state.revocationSeq ?? 0;
          } else if (preCheck.kind === "missing") {
            expectedRevocationSeq = 0;
          }
        }

        const check = await checkLeaseAtHelper(bodyLease.leaseId, seams);
        if (check.kind === "unavailable")
          return json({ error: "helper-unavailable" }, 503);
        if (check.kind !== "confirmed")
          return json({ error: "lease-unconfirmed" }, 403);

        const orgMismatch =
          bodyLease.organization !== null &&
          check.lease.organization !== null &&
          bodyLease.organization !== check.lease.organization;
        if (
          check.lease.subject !== bodyLease.subject ||
          check.lease.grant !== bodyLease.grant ||
          orgMismatch
        )
          return json({ error: "lease-unconfirmed" }, 403);

        const verifiedLease: ConfirmedNativeChatLease = Object.freeze({
          leaseId: bodyLease.leaseId,
          subject: bodyLease.subject,
          organization: check.lease.organization ?? bodyLease.organization,
          grant: bodyLease.grant,
          username: check.lease.username ?? bodyLease.username,
          expiresAt: iso(
            Math.min(
              Date.parse(bodyLease.expiresAt),
              Date.parse(check.lease.expiresAt),
            ),
          ),
          sessionExpiresAt: iso(
            Math.min(
              Date.parse(bodyLease.sessionExpiresAt),
              Date.parse(check.lease.sessionExpiresAt),
            ),
          ),
        });

        let seqChanged = false;
        const outcome = await mintNativeChatPairing(verifiedLease, seams, {
          ...(expectedRevocationSeq !== undefined
            ? {
                expectedRevocationSeq,
                onRevocationSeqMismatch: () => {
                  seqChanged = true;
                },
              }
            : {}),
        });
        if (seqChanged && attempt === 0) continue;
        if (outcome.kind === "refused")
          return json({ error: outcome.reason }, outcome.status);
        return json({
          kind: "native-chat-pairing",
          credential: outcome.credential,
          expiresAt: outcome.expiresAt,
          leaseExpiresAt: outcome.leaseExpiresAt,
          sessionExpiresAt: outcome.sessionExpiresAt,
        });
      }
      return json({ error: "lease-unconfirmed" }, 403);
    },
  };
}

/** Background loop enforcing native chat leases every 15 seconds. One pass at
 * a time; never throws. */
export function runNativeChatLeaseEnforcer(
  tick: () => Promise<unknown>,
  timer: Readonly<{
    everyMs: number;
    setInterval: (tick: () => void, ms: number) => unknown;
    clearInterval: (handle: unknown) => void;
  }>,
): () => void {
  let stopped = false;
  let running = false;
  const once = () => {
    if (stopped || running) return;
    running = true;
    void tick()
      .catch(() => undefined)
      .finally(() => {
        running = false;
      });
  };
  const handle = timer.setInterval(once, timer.everyMs);
  return () => {
    stopped = true;
    timer.clearInterval(handle);
  };
}
