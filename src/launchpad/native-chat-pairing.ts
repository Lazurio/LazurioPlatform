import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { acquireFileLock, type FileLock } from "../platform/flock";
import { readOwnFile, replaceFile } from "../ssh-access/environments";
import { chatT3Home } from "../t3-links/settings";
import { t3Offers } from "../tools/ai-services";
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
//   BEFORE minting, requires `nativeLeaseBinding: true` from
//   `t3 lazurio capabilities` (failing closed without guessing), and calls:
//     `t3 lazurio pairing --ttl 60s --lease-id <leaseId> --session-ttl <sec>s --label "..."`
// - Every T3 session created from that pairing carries the exact subject
//   `lazurio-native-lease:<leaseId>` in `t3 auth session list --json` and a
//   hard session TTL bounded to `sessionExpiresAt`. Concurrent pairings never
//   block each other and never touch browser (`one-time-token`), PeerLink
//   (`mcp-client`), or other active native lease sessions.
// - Revocation under decision 0252 is enforced locally on the target
//   Environment: on explicit revoke (`POST /api/internal/native-chat/revoke`),
//   helper refusal (`404` / inactive), local wall-clock UTC expiry
//   (`expiresAt <= now` or `sessionExpiresAt <= now`, including during an
//   authority/network outage or immediately upon waking from offline before
//   serving requests), or damaged state, Launchpad revokes all unspent
//   `pairingIds` FIRST and THEN lists and revokes every session whose
//   `subject === "lazurio-native-lease:<leaseId>"`.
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
/** Hard ceiling for any native chat session lifetime (eight hours). */
export const maxNativeChatSessionSeconds = 28_800;
export const maxNativeChatSessionMs = maxNativeChatSessionSeconds * 1_000;
/** How often the target Environment reconciles and enforces native chat leases. */
export const nativeChatLeaseEnforceEveryMs = 15_000;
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
const helperTimeoutMs = 3_000;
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
}>;

export type NativeChatLeasesState = Readonly<{
  version: 1;
  leases: Readonly<Record<string, NativeChatLeaseRecord>>;
}>;

export const emptyNativeChatLeasesState: NativeChatLeasesState = Object.freeze({
  version: 1,
  leases: {},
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
  pairingId: string | null;
  issuedAt: string;
  expiresAt: string;
  sessionExpiresAt: string;
  sessionTtlSeconds: number;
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

export function computeNativeChatSessionTtlSeconds(
  sessionExpiresAtMs: number,
  nowMs: number,
): number {
  return Math.max(
    1,
    Math.min(
      maxNativeChatSessionSeconds,
      Math.ceil((sessionExpiresAtMs - nowMs) / 1_000),
    ),
  );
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
      signal: AbortSignal.timeout(helperTimeoutMs),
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

/** Parse `~/.local/state/lazurio/native-chat-leases.json` strictly; null on any drift. */
export function parseNativeChatLeasesState(
  value: unknown,
): NativeChatLeasesState | null {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.leases))
    return null;
  const leases: Record<string, NativeChatLeaseRecord> = {};
  for (const [key, item] of Object.entries(value.leases)) {
    if (
      !nativeChatLeaseIdPattern.test(key) ||
      !isRecord(item) ||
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
      typeof item.revoking !== "boolean"
    )
      return null;
    leases[key] = Object.freeze({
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
    });
  }
  return Object.freeze({ version: 1, leases: Object.freeze(leases) });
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
): Promise<T | Readonly<{ result: "busy" }>> {
  const path = nativeChatLeasesLockPath(home);
  let lock: FileLock;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    lock = await acquireFileLock(path, { timeoutMs: 10_000 });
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
) {
  const res = await tools
    .run([launcher, ...args], cliTimeoutMs, t3Env(tools))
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
): { id: string; label: string | null }[] | undefined {
  const value = jsonFrom(stdout, "[");
  if (!Array.isArray(value)) return undefined;
  const out: { id: string; label: string | null }[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !idTokenPattern.test(item.id)
    )
      return undefined;
    out.push({
      id: item.id,
      label: typeof item.label === "string" ? item.label : null,
    });
  }
  return out;
}

function parseMintedPairing(stdout: string): Readonly<{
  id: string | null;
  credential: string;
  expiresAt: string;
}> | null {
  const value = jsonFrom(stdout, "{");
  if (!isRecord(value)) return null;
  const { id, credential, expiresAt } = value;
  if (
    typeof credential !== "string" ||
    !credentialPattern.test(credential) ||
    typeof expiresAt !== "string" ||
    parseUtcInstant(expiresAt) === null
  )
    return null;
  const parsedId =
    typeof id === "string" && idTokenPattern.test(id) ? id : null;
  return Object.freeze({ id: parsedId, credential, expiresAt });
}

async function listSessions(
  tools: ToolsEnvironment,
  launcher: string,
): Promise<T3SessionInfo[] | undefined> {
  const stdout = await runT3(tools, launcher, [
    "auth",
    "session",
    "list",
    "--base-dir",
    baseDir(tools.home as string),
    "--json",
  ]);
  return stdout === undefined ? undefined : parseT3Sessions(stdout);
}

async function listPairings(
  tools: ToolsEnvironment,
  launcher: string,
): Promise<{ id: string; label: string | null }[] | undefined> {
  const stdout = await runT3(tools, launcher, [
    "auth",
    "pairing",
    "list",
    "--base-dir",
    baseDir(tools.home as string),
    "--json",
  ]);
  return stdout === undefined ? undefined : parseT3PairingList(stdout);
}

async function revokePairing(
  tools: ToolsEnvironment,
  launcher: string,
  pairingId: string,
): Promise<boolean> {
  if (!idTokenPattern.test(pairingId)) return false;
  return (
    (await runT3(tools, launcher, [
      "auth",
      "pairing",
      "revoke",
      "--base-dir",
      baseDir(tools.home as string),
      pairingId,
    ])) !== undefined
  );
}

async function revokeSession(
  tools: ToolsEnvironment,
  launcher: string,
  sessionId: string,
): Promise<boolean> {
  if (!idTokenPattern.test(sessionId)) return false;
  return (
    (await runT3(tools, launcher, [
      "auth",
      "session",
      "revoke",
      "--base-dir",
      baseDir(tools.home as string),
      sessionId,
    ])) !== undefined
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
): Promise<{ ok: boolean; revokedSessions: number }> {
  const pairings = await listPairings(tools, launcher);
  if (pairings === undefined) return { ok: false, revokedSessions: 0 };
  for (const pairing of pairings) {
    if (!isNativeAppLabel(pairing.label)) continue;
    if (!(await revokePairing(tools, launcher, pairing.id)))
      return { ok: false, revokedSessions: 0 };
  }
  const sessions = await listSessions(tools, launcher);
  if (sessions === undefined) return { ok: false, revokedSessions: 0 };
  let revokedSessions = 0;
  for (const session of sessions) {
    if (!isNativeLeaseSessionSubject(session.subject)) continue;
    if (!(await revokeSession(tools, launcher, session.sessionId)))
      return { ok: false, revokedSessions: 0 };
    revokedSessions += 1;
  }
  await writeNativeChatLeasesState(
    tools.home as string,
    emptyNativeChatLeasesState,
  );
  return { ok: true, revokedSessions };
}

type LeaseRevocationPlan = Readonly<{
  lease: NativeChatLeaseRecord;
  remainingPairingIds: readonly string[];
}>;

/** Revoke all unspent `pairingIds` FIRST and THEN list & revoke every live T3
 * session whose `subject === "lazurio-native-lease:" + leaseId`. Closing the
 * pairing BEFORE listing sessions eliminates the redeem-vs-revoke race without
 * touching browser (`one-time-token`), PeerLink (`mcp-client`), or any other
 * active native lease sessions. */
async function executeLeaseRevocations(
  tools: ToolsEnvironment,
  launcher: string,
  leasesToRevoke: readonly NativeChatLeaseRecord[],
  extraSubjects: readonly string[] = [],
  revokeAllNativeLeaseSubjects = false,
): Promise<{
  sessions: T3SessionInfo[] | undefined;
  completedLeaseIds: ReadonlySet<string>;
  failedLeases: readonly LeaseRevocationPlan[];
  revokedSessions: number;
  extraFailed: boolean;
}> {
  // Step 1: Revoke every unspent pairingId FIRST (idempotent in T3 CLI).
  const afterPairings: LeaseRevocationPlan[] = [];
  for (const lease of leasesToRevoke) {
    const remainingPairingIds: string[] = [];
    for (const pairingId of lease.pairingIds) {
      if (!(await revokePairing(tools, launcher, pairingId))) {
        remainingPairingIds.push(pairingId);
      }
    }
    afterPairings.push({
      lease,
      remainingPairingIds: Object.freeze(remainingPairingIds),
    });
  }

  // Step 2: STRICTLY AFTER revoking pairings, list live sessions once.
  const sessions = await listSessions(tools, launcher);
  if (sessions === undefined) {
    return {
      sessions: undefined,
      completedLeaseIds: new Set(),
      failedLeases: afterPairings,
      revokedSessions: 0,
      extraFailed: extraSubjects.length > 0 || revokeAllNativeLeaseSubjects,
    };
  }

  const completedLeaseIds = new Set<string>();
  const failedLeases: LeaseRevocationPlan[] = [];
  const handledSessionIds = new Set<string>();
  let revokedSessions = 0;

  // Step 3: Revoke every session matching each revoking lease's exact subject.
  for (const plan of afterPairings) {
    const expectedSubject = nativeLeaseSessionSubject(plan.lease.leaseId);
    const matching = sessions.filter((s) => s.subject === expectedSubject);
    let allSessionsRevoked = true;
    for (const session of matching) {
      if (handledSessionIds.has(session.sessionId)) continue;
      if (await revokeSession(tools, launcher, session.sessionId)) {
        handledSessionIds.add(session.sessionId);
        revokedSessions += 1;
      } else {
        allSessionsRevoked = false;
      }
    }
    if (plan.remainingPairingIds.length === 0 && allSessionsRevoked) {
      completedLeaseIds.add(plan.lease.leaseId);
    } else {
      failedLeases.push(plan);
    }
  }

  // Step 4: Revoke any unrecorded orphan sessions explicitly targeted by
  // `{ leaseId }` or `{ all: true }` (still strictly `lazurio-native-lease:*`).
  let extraFailed = false;
  if (extraSubjects.length > 0 || revokeAllNativeLeaseSubjects) {
    const extraSet = new Set(extraSubjects);
    for (const session of sessions) {
      if (handledSessionIds.has(session.sessionId)) continue;
      const matches = revokeAllNativeLeaseSubjects
        ? isNativeLeaseSessionSubject(session.subject)
        : extraSet.has(session.subject);
      if (!matches) continue;
      if (await revokeSession(tools, launcher, session.sessionId)) {
        handledSessionIds.add(session.sessionId);
        revokedSessions += 1;
      } else {
        extraFailed = true;
      }
    }
  }

  return {
    sessions,
    completedLeaseIds,
    failedLeases,
    revokedSessions,
    extraFailed,
  };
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
): Promise<NativeChatEnforceReport> {
  const home = seams.tools.home;
  if (!home) return emptyEnforceReport("failed");

  const auditLegacy =
    options?.auditLegacy === true || options?.revokeLegacy === true;
  const recorded = await readNativeChatLeasesState(home, seams.uid);

  // Zero-spawn fast path: when there is no state file or zero active leases
  // and legacy audit was not explicitly requested, return immediately without
  // spawning `t3` at all.
  if (
    !auditLegacy &&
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
    return emptyEnforceReport(closed.ok ? "closed-damaged" : "failed", {
      revokedSessions: closed.revokedSessions,
      pendingRetries: closed.ok ? 0 : 1,
    });
  }

  const state: NativeChatLeasesState =
    recorded.kind === "recorded" ? recorded.state : emptyNativeChatLeasesState;
  const nowMs = seams.now();

  // Check local expiry (both <=300s lease deadline and <=28800s session wall)
  // and helper liveness/revocation.
  let mutated = false;
  const kept: Record<string, NativeChatLeaseRecord> = {};
  const toRevoke: NativeChatLeaseRecord[] = [];
  let expiredLeases = 0;

  for (const [id, lease] of Object.entries(state.leases)) {
    let currentLease = lease;
    let shouldRevoke = currentLease.revoking;
    let expiredLocally = false;

    if (
      !shouldRevoke &&
      (nowMs >= Date.parse(currentLease.expiresAt) ||
        nowMs >= Date.parse(currentLease.sessionExpiresAt))
    ) {
      shouldRevoke = true;
      expiredLocally = true;
    }

    if (
      !shouldRevoke &&
      !options?.skipHelperRefresh &&
      seams.leaseCheckUrl !== null
    ) {
      const check = await checkLeaseAtHelper(id, seams);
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
          // Slide lease deadline strictly bounded to <= 5 minutes from now,
          // and never extend sessionExpiresAt past the original 8h ceiling.
          const nextSessionExpiresMs = Math.min(
            Date.parse(currentLease.sessionExpiresAt),
            Date.parse(check.lease.sessionExpiresAt),
          );
          const nextExpiresMs = Math.min(
            Date.parse(check.lease.expiresAt),
            nowMs + maxNativeChatLeaseMs,
            nextSessionExpiresMs,
          );
          const nextExpiresAt = iso(nextExpiresMs);
          const nextSessionExpiresAt = iso(nextSessionExpiresMs);
          if (
            nextExpiresAt !== currentLease.expiresAt ||
            nextSessionExpiresAt !== currentLease.sessionExpiresAt
          ) {
            currentLease = Object.freeze({
              ...currentLease,
              expiresAt: nextExpiresAt,
              sessionExpiresAt: nextSessionExpiresAt,
            });
            mutated = true;
          }
          if (
            nowMs >= Date.parse(currentLease.expiresAt) ||
            nowMs >= Date.parse(currentLease.sessionExpiresAt)
          ) {
            shouldRevoke = true;
            expiredLocally = true;
          }
        }
      }
      // On `unavailable` (helper/authority outage): NEVER extend `expiresAt`
      // or `sessionExpiresAt`; local wall-clock UTC expiry enforces <= 5 min.
    }

    if (shouldRevoke) {
      if (expiredLocally) expiredLeases += 1;
      if (!currentLease.revoking) {
        currentLease = Object.freeze({ ...currentLease, revoking: true });
        mutated = true;
      }
      toRevoke.push(currentLease);
    } else {
      kept[id] = currentLease;
    }
  }

  let cachedSessions: T3SessionInfo[] | undefined;
  let revokedLeases = 0;
  let revokedSessions = 0;
  let pendingRetries = 0;
  const remaining: Record<string, NativeChatLeaseRecord> = { ...kept };

  if (toRevoke.length > 0) {
    // Persist `revoking: true` durably BEFORE calling `t3`, so a crash or
    // transient failure is always retried on the next tick.
    const pendingState: NativeChatLeasesState = Object.freeze({
      version: 1,
      leases: Object.freeze({
        ...kept,
        ...Object.fromEntries(toRevoke.map((lease) => [lease.leaseId, lease])),
      }),
    });
    if (mutated) {
      await writeNativeChatLeasesState(home, pendingState);
      mutated = false;
    }

    const launcher = await resolveT3(seams.tools);
    if (launcher === undefined) {
      return emptyEnforceReport("t3-missing", {
        activeLeases: Object.keys(pendingState.leases).length,
        expiredLeases,
        pendingRetries: toRevoke.length,
      });
    }

    const outcome = await executeLeaseRevocations(
      seams.tools,
      launcher,
      toRevoke,
    );
    cachedSessions = outcome.sessions;
    revokedSessions += outcome.revokedSessions;
    revokedLeases += outcome.completedLeaseIds.size;
    for (const failed of outcome.failedLeases) {
      remaining[failed.lease.leaseId] = Object.freeze({
        ...failed.lease,
        pairingIds: failed.remainingPairingIds,
        revoking: true,
      });
      pendingRetries += 1;
    }
    mutated = true;
  }

  const finalState: NativeChatLeasesState = Object.freeze({
    version: 1,
    leases: Object.freeze(remaining),
  });
  if (mutated) await writeNativeChatLeasesState(home, finalState);

  let legacySessions: readonly LegacyChatSession[] = Object.freeze([]);
  let revokedLegacySessions = 0;
  let auditFailed = false;
  if (auditLegacy) {
    const launcher = await resolveT3(seams.tools);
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

/** Run one enforcement pass over all native chat leases. On idle Environments
 * (state file absent or zero active leases) and without `auditLegacy` /
 * `revokeLegacy`, returns immediately with zero `t3` process spawns. */
export async function enforceNativeChatLeases(
  seams: NativeChatPairingSeams,
  options?: EnforceNativeChatLeasesOptions,
): Promise<NativeChatEnforceReport> {
  const home = seams.tools.home;
  if (!home) return emptyEnforceReport("failed");

  const auditLegacy =
    options?.auditLegacy === true || options?.revokeLegacy === true;
  if (!auditLegacy) {
    const quick = await readNativeChatLeasesState(home, seams.uid);
    if (
      quick.kind === "missing" ||
      (quick.kind === "recorded" &&
        Object.keys(quick.state.leases).length === 0)
    ) {
      return emptyEnforceReport("enforced");
    }
  }

  const locked = await withNativeChatLeasesLock(home, () =>
    enforceUnlocked(seams, options),
  );
  if ("activeLeases" in locked) return locked;
  return emptyEnforceReport("busy");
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
 * `selector` (`leaseId`, `subject`, `organization`, or `all`). */
export async function revokeNativeChatLeases(
  seams: NativeChatPairingSeams,
  selector: NativeChatRevokeSelector,
): Promise<NativeChatRevokeReport> {
  const home = seams.tools.home;
  if (!home) return { result: "failed", revokedLeases: 0, revokedSessions: 0 };
  const locked = await withNativeChatLeasesLock(home, async () => {
    const launcher = await resolveT3(seams.tools);
    if (launcher === undefined)
      return {
        result: "t3-missing" as const,
        revokedLeases: 0,
        revokedSessions: 0,
      };
    const recorded = await readNativeChatLeasesState(home, seams.uid);
    if (recorded.kind === "damaged") {
      const closed = await closeDamagedState(seams.tools, launcher);
      return {
        result: closed.ok ? ("revoked" as const) : ("failed" as const),
        revokedLeases: 0,
        revokedSessions: closed.revokedSessions,
      };
    }

    const state =
      recorded.kind === "recorded"
        ? recorded.state
        : emptyNativeChatLeasesState;
    const kept: Record<string, NativeChatLeaseRecord> = {};
    const toRevoke: NativeChatLeaseRecord[] = [];
    for (const [id, lease] of Object.entries(state.leases)) {
      if (matchesSelector(lease, selector)) {
        toRevoke.push(
          lease.revoking ? lease : Object.freeze({ ...lease, revoking: true }),
        );
      } else {
        kept[id] = lease;
      }
    }

    const extraSubjects =
      "leaseId" in selector &&
      !toRevoke.some((lease) => lease.leaseId === selector.leaseId)
        ? [nativeLeaseSessionSubject(selector.leaseId)]
        : [];
    const revokeAllSubjects = "all" in selector;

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

    // Persist `revoking: true` before invoking `t3` so any crash or transient
    // failure is durably retried by the enforcement loop.
    if (toRevoke.length > 0) {
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze({
            ...kept,
            ...Object.fromEntries(
              toRevoke.map((lease) => [lease.leaseId, lease]),
            ),
          }),
        }),
      );
    }

    const outcome = await executeLeaseRevocations(
      seams.tools,
      launcher,
      toRevoke,
      extraSubjects,
      revokeAllSubjects,
    );

    const remaining: Record<string, NativeChatLeaseRecord> = { ...kept };
    for (const failed of outcome.failedLeases) {
      remaining[failed.lease.leaseId] = Object.freeze({
        ...failed.lease,
        pairingIds: failed.remainingPairingIds,
        revoking: true,
      });
    }
    if (recorded.kind === "recorded" || Object.keys(remaining).length > 0) {
      await writeNativeChatLeasesState(
        home,
        Object.freeze({ version: 1, leases: Object.freeze(remaining) }),
      );
    }

    const anyFailed = outcome.failedLeases.length > 0 || outcome.extraFailed;
    return {
      result: anyFailed ? ("failed" as const) : ("revoked" as const),
      revokedLeases: outcome.completedLeaseIds.size,
      revokedSessions: outcome.revokedSessions,
    };
  });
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
        | "t3-launcher-missing"
        | "t3-native-lease-unsupported"
        | "lease-state-damaged"
        | "lease-revoked"
        | "lease-state-busy"
        | "t3-pairing-failed";
    }>;

/** Mint one short-lived native T3 pairing code explicitly bound to `leaseId`
 * and `sessionExpiresAt` via `t3 lazurio pairing --lease-id --session-ttl`.
 * Requires `nativeLeaseBinding: true` from `t3 lazurio capabilities` (fails
 * closed otherwise), records the lease on disk BEFORE calling `t3`, and never
 * blocks concurrent pairings with a global pairing lock. */
export async function mintNativeChatPairing(
  lease: ConfirmedNativeChatLease,
  seams: NativeChatPairingSeams,
): Promise<MintNativeChatPairingOutcome> {
  const home = seams.tools.home;
  if (!home)
    return { kind: "refused", status: 500, reason: "t3-pairing-failed" };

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

  const launcher = await resolveT3(seams.tools);
  if (launcher === undefined) {
    return { kind: "refused", status: 409, reason: "t3-launcher-missing" };
  }

  const env = t3Env(seams.tools);
  const supportsNativeLease = await t3Offers(
    launcher,
    env,
    seams.tools.run,
    "nativeLeaseBinding",
  );
  if (!supportsNativeLease) {
    return {
      kind: "refused",
      status: 501,
      reason: "t3-native-lease-unsupported",
    };
  }

  const issuedAt = iso(nowMs);
  const clampedSessionExpiresMs = Math.min(
    sessionExpiresAtMs,
    nowMs + maxNativeChatSessionMs,
  );
  const clampedLeaseExpiresMs = Math.min(
    expiresAtMs,
    nowMs + maxNativeChatLeaseMs,
    clampedSessionExpiresMs,
  );

  // Step 1 (short lock): persist lease record BEFORE invoking `t3`, so even a
  // crash or timeout mid-mint leaves a durable record for local expiry cleanup.
  const preMint = await withNativeChatLeasesLock(home, async () => {
    const recorded = await readNativeChatLeasesState(home, seams.uid);
    if (recorded.kind === "damaged") {
      await closeDamagedState(seams.tools, launcher);
      return {
        kind: "refused" as const,
        status: 503,
        reason: "lease-state-damaged" as const,
      };
    }
    const state =
      recorded.kind === "recorded"
        ? recorded.state
        : emptyNativeChatLeasesState;
    const previous = state.leases[lease.leaseId];
    if (previous?.revoking) {
      return {
        kind: "refused" as const,
        status: 409,
        reason: "lease-revoked" as const,
      };
    }
    if (
      previous !== undefined &&
      (previous.subject !== lease.subject ||
        previous.grant !== lease.grant ||
        (previous.organization !== null &&
          lease.organization !== null &&
          previous.organization !== lease.organization))
    ) {
      return {
        kind: "refused" as const,
        status: 400,
        reason: "invalid-lease" as const,
      };
    }
    const effectiveSessionExpiresMs =
      previous !== undefined
        ? Math.min(
            Date.parse(previous.sessionExpiresAt),
            clampedSessionExpiresMs,
          )
        : clampedSessionExpiresMs;
    if (effectiveSessionExpiresMs <= nowMs) {
      return {
        kind: "refused" as const,
        status: 400,
        reason: "invalid-lease" as const,
      };
    }
    const effectiveLeaseExpiresMs = Math.min(
      clampedLeaseExpiresMs,
      effectiveSessionExpiresMs,
    );
    const nextRecord: NativeChatLeaseRecord = Object.freeze({
      leaseId: lease.leaseId,
      subject: lease.subject,
      organization: previous?.organization ?? lease.organization,
      grant: lease.grant,
      username: lease.username ?? previous?.username ?? null,
      issuedAt: previous?.issuedAt ?? issuedAt,
      expiresAt: iso(effectiveLeaseExpiresMs),
      sessionExpiresAt: iso(effectiveSessionExpiresMs),
      pairingIds: previous?.pairingIds ?? Object.freeze([]),
      revoking: false,
    });
    await writeNativeChatLeasesState(
      home,
      Object.freeze({
        version: 1,
        leases: Object.freeze({
          ...state.leases,
          [lease.leaseId]: nextRecord,
        }),
      }),
    );
    return {
      kind: "ok" as const,
      record: nextRecord,
      sessionTtlSeconds: computeNativeChatSessionTtlSeconds(
        effectiveSessionExpiresMs,
        nowMs,
      ),
    };
  });
  if ("result" in preMint) {
    return { kind: "refused", status: 503, reason: "lease-state-busy" };
  }
  if (preMint.kind === "refused") return preMint;
  const sessionTtlSeconds = preMint.sessionTtlSeconds;

  // Step 2 (unlocked): mint one-time pairing token explicitly bound to leaseId
  // and bounded session TTL. Concurrent pairings proceed in parallel.
  const minted = await seams.tools.run(
    [
      launcher,
      "lazurio",
      "pairing",
      "--base-dir",
      baseDir(home),
      "--ttl",
      chatPairing.ttl,
      "--lease-id",
      lease.leaseId,
      "--session-ttl",
      `${sessionTtlSeconds}s`,
      "--label",
      nativeChatPairingLabel(lease.username),
    ],
    chatPairing.timeoutMs,
    env,
  );
  if (minted === "timeout" || minted.exitCode !== 0) {
    return { kind: "refused", status: 500, reason: "t3-pairing-failed" };
  }
  const parsed = parseMintedPairing(minted.stdout);
  if (parsed === null) {
    return { kind: "refused", status: 500, reason: "t3-pairing-failed" };
  }

  // Step 3 (short lock): attach pairingId or immediately revoke if this lease
  // was revoked concurrently while `t3 lazurio pairing` was running.
  const postMint = await withNativeChatLeasesLock(home, async () => {
    const recorded = await readNativeChatLeasesState(home, seams.uid);
    if (recorded.kind === "damaged") {
      if (parsed.id !== null)
        await revokePairing(seams.tools, launcher, parsed.id);
      await closeDamagedState(seams.tools, launcher);
      return {
        kind: "refused" as const,
        status: 503,
        reason: "lease-state-damaged" as const,
      };
    }
    const state =
      recorded.kind === "recorded"
        ? recorded.state
        : emptyNativeChatLeasesState;
    const current = state.leases[lease.leaseId];
    if (current === undefined || current.revoking) {
      const cleanupLease: NativeChatLeaseRecord = Object.freeze({
        ...(current ?? preMint.record),
        pairingIds: Object.freeze(
          parsed.id !== null
            ? [...new Set([...(current?.pairingIds ?? []), parsed.id])]
            : [...(current?.pairingIds ?? [])],
        ),
        revoking: true,
      });
      const cleanup = await executeLeaseRevocations(seams.tools, launcher, [
        cleanupLease,
      ]);
      if (cleanup.failedLeases.length > 0) {
        const failed = cleanup.failedLeases[0] as LeaseRevocationPlan;
        await writeNativeChatLeasesState(
          home,
          Object.freeze({
            version: 1,
            leases: Object.freeze({
              ...state.leases,
              [lease.leaseId]: Object.freeze({
                ...failed.lease,
                pairingIds: failed.remainingPairingIds,
                revoking: true,
              }),
            }),
          }),
        );
      }
      return {
        kind: "refused" as const,
        status: 409,
        reason: "lease-revoked" as const,
      };
    }
    const nextPairingIds =
      parsed.id !== null && !current.pairingIds.includes(parsed.id)
        ? Object.freeze([...current.pairingIds, parsed.id])
        : current.pairingIds;
    if (nextPairingIds !== current.pairingIds) {
      await writeNativeChatLeasesState(
        home,
        Object.freeze({
          version: 1,
          leases: Object.freeze({
            ...state.leases,
            [lease.leaseId]: Object.freeze({
              ...current,
              pairingIds: nextPairingIds,
            }),
          }),
        }),
      );
    }
    return { kind: "ok" as const };
  });
  if ("result" in postMint) {
    return { kind: "refused", status: 503, reason: "lease-state-busy" };
  }
  if (postMint.kind === "refused") return postMint;

  const issuanceEvent: NativeChatIssuanceEvent = Object.freeze({
    event: "lazurio.native_chat_pairing.issued",
    leaseId: lease.leaseId,
    subject: lease.subject,
    organization: preMint.record.organization,
    grant: lease.grant,
    pairingId: parsed.id,
    issuedAt,
    expiresAt: preMint.record.expiresAt,
    sessionExpiresAt: preMint.record.sessionExpiresAt,
    sessionTtlSeconds,
  });
  if (seams.onIssued) seams.onIssued(issuanceEvent);
  else console.log(JSON.stringify(issuanceEvent));

  return {
    kind: "issued",
    credential: parsed.credential,
    expiresAt: parsed.expiresAt,
    leaseExpiresAt: preMint.record.expiresAt,
    sessionExpiresAt: preMint.record.sessionExpiresAt,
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

      const outcome = await mintNativeChatPairing(verifiedLease, seams);
      if (outcome.kind === "refused")
        return json({ error: outcome.reason }, outcome.status);
      return json({
        kind: "native-chat-pairing",
        credential: outcome.credential,
        expiresAt: outcome.expiresAt,
        leaseExpiresAt: outcome.leaseExpiresAt,
        sessionExpiresAt: outcome.sessionExpiresAt,
      });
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
