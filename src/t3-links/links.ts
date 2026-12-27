import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  assignedEnvironments,
  isEnvironmentId,
  type MachineBinding,
} from "../folder/machine-binding";
import {
  acquireFileLock,
  type FileLock,
  FileLockError,
} from "../platform/flock";
import {
  type AccessServiceFetch,
  accessServiceOf,
  askT3LinkSources,
  askTargets,
  clampT3LinkValidUntil,
  type T3LinkSource,
  type T3LinkSourcesAnswer,
  type T3LinkSourceTarget,
  t3LinkLeaseMaxTtlMs,
  utcInstant,
} from "../ssh-access/access-service";
import { readOwnFile, replaceFile } from "../ssh-access/environments";
import type { ToolRunner } from "../tools/status";
import type { OpenT3Rpc, RpcAnswer, T3Rpc } from "./rpc";
import {
  chatT3Home,
  linkedEnvironmentsKey,
  linkedEnvironmentsOn,
} from "./settings";

// Links between T3 Code servers along the edge from a person's Personal
// Environment to the Work Environments assigned to them (root decision 0157,
// amended 2026-11-17, with 0246, 0247 and 0091). The Organization records the
// edge in its Deployment Repo and its Owner confirms it; Lazurio never
// creates or removes one. Inside an edge that exists Lazurio pairs, renews
// and ends the link itself, and T3 Code stays as it is: threads use its
// standard tools. The whole behaviour is described in `docs/t3-links.md`.
//
// What Lazurio owns, it knows only by identifiers T3 Code itself gave in
// answer to Lazurio's own requests, never by a label, an address or a time.
// An outcome that is not certain is never taken as ownership; it is kept as
// an intent until it can no longer change anything.
//
// - **The source**, a personal Machine, links its running Chat to each
//   assigned Work Environment through the Chat's own RPC (`rpc.ts`): the beta
//   switch through `server.updateSettings`, the link through `peerLinks.link`
//   with a one-time code the target issues for it over the managed SSH route
//   (`lazurio machine t3-link-pair` there). A link is Lazurio's by its peer id
//   and the moment T3 Code linked it (`linkedAt`); T3 Code keeps one link per
//   peer, so a link the person made over it is the person's from then on.
//   Only T3 Code's answer to Lazurio's own request proves a link Lazurio's:
//   after a lost answer or a refusal nothing is ever taken as Lazurio's, and
//   the pairing under way only holds the Environment until its code has
//   certainly expired, also when the edge went meanwhile.
// - **The target**, a work Machine, issues one code at a time, and none
//   while another code is out. Before it does,
//   it records which source it is for and which sessions of linked T3 Code
//   exist already; the new session that appears after it belongs to that
//   source, by its id. Renewal revokes the source's earlier sessions once its
//   new one is there; removal of the edge revokes exactly the sessions it
//   owns, and with the last edge the switch goes off where Lazurio turned it
//   on.
//
// Every change that opens something is written to the state first. A state
// that is there but cannot be read, or that is missing while something may
// be open, closes: the switch goes off and, on the target, every session of a
// linked T3 Code is revoked; only then is a new state written.
//
// The pairing code goes from the target's T3 Code to its Lazurio, over SSH
// into this process and into the RPC request on loopback; it is never on a
// command line, in a file, a log, the state or a report.

/** Renew a link once it has this little left of T3 Code's 30 days. */
export const renewBeforeMs = 7 * 24 * 60 * 60_000;
/** Wait this long after a refused attempt before the next one. */
export const retryAfterMs = 15 * 60_000;
/** How long a pairing code the target issues lives. */
export const pairingTtl = "2m";
/** After this, a code has certainly expired and its session, if any, been
 * issued: T3 Code's code lives two minutes and the sign-in that spends it
 * ends within its request's time. */
export const pairingSettledAfterMs = 5 * 60_000;
/** A source's pairing under way is certainly over after this. */
export const pendingSettledAfterMs = 10 * 60_000;
/** What the source's agents may do in a linked Work Environment. */
export const linkAccess = "full-access";
/** How T3 Code names a linked T3 Code's session on the target. */
export const linkClientPrefix = "T3 Code · ";
/** How often the Launchpad looks at the links. */
export const t3LinksEveryMs = 5 * 60_000;
/** Hard ceiling for a single PeerLink lease window (root decision 0252). */
export { t3LinkLeaseMaxTtlMs };
/** How often the Launchpad runs bounded PeerLink lease enforcement and
 * prompt transient-outage recovery. */
export const t3LinkLeaseEveryMs = 15_000;
/** Max HTTP wait for `GET /v1/t3-link-sources` during lease enforcement,
 * pre-pair, and settle so revocation stays strictly inside the `<= 30 s`
 * tick + revoke budget (root decision 0252). */
export const t3LinkAuthorityTimeoutMs = 2_000;
/** Max timeout per local `t3` CLI call during lease enforcement, pairing
 * settlement, and session/pairing revocation (never the 60 s default). */
export const t3LinkRevokeCliTimeoutMs = 5_000;
/** Max wait for `t3-links.lock` during 15-second lease enforcement before
 * falling back to lock-free out-of-band revocation so slow or sustained target
 * pairing/settlement requests can never starve expiry revocation or stall the
 * 15-second timer. */
export const t3LinkEnforceLockTimeoutMs = 2_000;
/** How often the 15-second lease tick probes local `peerLinks.list` over
 * loopback on a source with recorded links so target-revoked sessions are
 * detected and re-paired promptly even when source discovery stays healthy. */
export const t3LinkSourceHealthEveryMs = 60_000;
/** Short bounded exponential backoff (30 s -> 60 s -> 120 s) used for
 * transient pairing/outage failures instead of the 15-minute hard-refusal wait. */
export const transientRetryBackoffMs = Object.freeze([
  30_000, 60_000, 120_000,
] as const);

/** The address of a Work Environment's T3 Code, from its Environment id
 * (`<machine>.<organization>`); null for anything else. */
export function t3LinkOrigin(environment: string): string | null {
  return isEnvironmentId(environment)
    ? `https://t3code.${environment}.lazurio.io`
    : null;
}

/** Minimal outbound target for one-way T3 links (`Personal -> Work` or
 * `Work -> Team`, decision 0157). */
export type T3LinkTarget = Readonly<{
  environment: string;
  organization: string;
}>;

export type T3LinkRole =
  | Readonly<{ kind: "source"; targets: readonly T3LinkTarget[] }>
  | Readonly<{ kind: "target"; sources: readonly string[] }>
  | Readonly<{
      kind: "both";
      sources: readonly string[];
      targets: readonly T3LinkTarget[];
    }>
  | Readonly<{ kind: "none" }>;

const t3CodePeerHost =
  /^t3code\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.lazurio\.io$/;

function ownEnvironmentId(machine: MachineBinding): string | null {
  const origin = machine.entry?.t3codeOrigin;
  if (origin === undefined) return null;
  try {
    const match = t3CodePeerHost.exec(new URL(origin).hostname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Expected `target.kind` for `GET /v1/t3-link-sources` from the local
 * Machine binding (`work` or `team`); null for Personal, Services, or absent. */
function expectedTargetKind(
  machine: MachineBinding | null | undefined,
): "work" | "team" | null {
  if (machine?.kind !== "workspace-vm") return null;
  if (
    machine.owner.kind === "organization" &&
    machine.owner.assignment?.kind === "services"
  )
    return null;
  if (
    machine.owner.kind === "organization" &&
    machine.owner.assignment?.kind === "team"
  )
    return "team";
  return "work";
}

/** Live outbound targets for a Personal (`Personal -> Work`) or Work
 * (`Work -> Team`, strictly same-Organization and non-self) source from
 * `GET /v1/targets`. Never returns targets for Team or Services Environments. */
export function liveTargetsForSource(
  machine: MachineBinding,
  rawTargets: readonly Readonly<{ environment: string }>[],
): readonly T3LinkTarget[] {
  const seen = new Set<string>();
  const targets: T3LinkTarget[] = [];
  if (machine.kind === "personal-vm") {
    for (const item of rawTargets) {
      if (t3LinkOrigin(item.environment) === null || seen.has(item.environment))
        continue;
      seen.add(item.environment);
      const org = item.environment.split(".")[1] as string;
      targets.push(
        Object.freeze({ environment: item.environment, organization: org }),
      );
    }
    return Object.freeze(targets);
  }
  if (
    machine.kind === "workspace-vm" &&
    machine.owner.kind === "organization" &&
    machine.owner.assignment?.kind !== "team" &&
    machine.owner.assignment?.kind !== "services"
  ) {
    const ownOrg = machine.owner.organization;
    const ownEnv = ownEnvironmentId(machine);
    const ownOrgSlug =
      ownEnv === null
        ? ownOrg.toLowerCase()
        : (ownEnv.split(".")[1] ?? ownOrg.toLowerCase());
    const fallbackOwnEnv = `${machine.name.toLowerCase()}.${ownOrgSlug}`;
    for (const item of rawTargets) {
      if (t3LinkOrigin(item.environment) === null || seen.has(item.environment))
        continue;
      const orgPart = item.environment.split(".")[1];
      if (
        orgPart !== ownOrgSlug ||
        item.environment === ownEnv ||
        item.environment === fallbackOwnEnv
      )
        continue;
      seen.add(item.environment);
      targets.push(
        Object.freeze({ environment: item.environment, organization: ownOrg }),
      );
    }
    return Object.freeze(targets);
  }
  return [];
}

/** Already-known outbound targets from recorded state, preserved during a
 * transient `GET /v1/targets` outage so healthy links are not torn down
 * while the target independently enforces its `<= 210 s` lease deadline. */
function preservedSourceTargets(
  machine: MachineBinding,
  state: T3LinksState,
): readonly T3LinkTarget[] {
  const names = [
    ...new Set([
      ...Object.keys(state.links),
      ...Object.keys(state.attempts),
      ...Object.keys(state.pending),
    ]),
  ];
  return liveTargetsForSource(
    machine,
    names.map((environment) => ({ environment })),
  );
}

/** Outbound `Work -> Team` link targets declared in a Work Environment's own
 * handover (decision 0157, amended 2026-12-05): same-Organization
 * `workspace-vm` peers carrying an explicit `t3code.<env>.lazurio.io` HTTPS
 * edge. Never emitted for Team, Personal, or Services Environments, and never
 * cross-Organization or self-targeting. */
function workToTeamTargets(machine: MachineBinding): readonly T3LinkTarget[] {
  if (
    machine.kind !== "workspace-vm" ||
    machine.owner.kind !== "organization" ||
    machine.owner.assignment?.kind === "team" ||
    machine.owner.assignment?.kind === "services"
  )
    return [];
  const ownOrg = machine.owner.organization;
  const ownEnv = ownEnvironmentId(machine);
  const ownOrgSlug = ownEnv === null ? null : (ownEnv.split(".")[1] ?? null);
  const seen = new Set<string>();
  const targets: T3LinkTarget[] = [];
  for (const peer of machine.relationships?.peers ?? []) {
    if (peer.kind !== "workspace-vm" || peer.organization !== ownOrg) continue;
    for (const host of peer.https) {
      const match = t3CodePeerHost.exec(host);
      if (!match) continue;
      const environment = match[1] as string;
      const orgPart = environment.split(".")[1];
      if (
        !isEnvironmentId(environment) ||
        (ownOrgSlug !== null && orgPart !== ownOrgSlug) ||
        environment === ownEnv ||
        seen.has(environment)
      )
        continue;
      seen.add(environment);
      targets.push(Object.freeze({ environment, organization: ownOrg }));
    }
  }
  return Object.freeze(targets);
}

/** What this Machine is for one-way `Personal -> Work -> Team` links, from
 * its own handover only (decision 0157, amended 2026-12-05):
 * - Personal Environment: source-only (`Personal -> Work`, never target).
 * - Work Environment: target for inbound `Personal -> Work` edges, and
 *   simultaneously source when same-Organization `Work -> Team` targets are
 *   declared (`kind: "both"`).
 * - Team Environment: target-only for inbound same-Organization `Work -> Team`
 *   edges (never `Personal -> Team`, never outbound source).
 * - Services Environment: none. */
export function t3LinkRole(
  machine: MachineBinding | null | undefined,
): T3LinkRole {
  if (machine?.kind === "personal-vm")
    return {
      kind: "source",
      targets: assignedEnvironments(machine).filter(
        (target) => t3LinkOrigin(target.environment) !== null,
      ),
    };
  if (machine?.kind === "workspace-vm") {
    if (
      machine.owner.kind === "organization" &&
      machine.owner.assignment?.kind === "services"
    )
      return { kind: "none" };
    if (
      machine.owner.kind === "organization" &&
      machine.owner.assignment?.kind === "team"
    ) {
      const ownOrg = machine.owner.organization;
      const sources = [
        ...new Set(
          (machine.relationships?.peers ?? [])
            .filter(
              (peer) =>
                peer.kind === "workspace-vm" &&
                peer.organization === ownOrg &&
                peer.ssh !== null &&
                (peer.ssh.direction === "inbound" ||
                  peer.ssh.direction === "both"),
            )
            .map((peer) => peer.name),
        ),
      ].sort();
      return { kind: "target", sources };
    }
    const sources = [
      ...new Set(
        (machine.relationships?.peers ?? [])
          .filter(
            (peer) =>
              peer.kind === "personal-vm" &&
              peer.ssh !== null &&
              (peer.ssh.direction === "inbound" ||
                peer.ssh.direction === "both"),
          )
          .map((peer) => peer.name),
      ),
    ].sort();
    const targets = workToTeamTargets(machine);
    return targets.length > 0
      ? { kind: "both", sources, targets }
      : { kind: "target", sources };
  }
  return { kind: "none" };
}

// ---- State ----------------------------------------------------------------

export type LinkFailure =
  | "node-unknown"
  | "target-unreachable"
  | "authority-unavailable"
  | "pairing-busy"
  | "pairing-refused"
  | "link-refused";

/** Whether a pairing failure is a transient outage/contention condition that
 * should use short bounded exponential backoff (`30s -> 60s -> 120s`) rather
 * than the 15-minute hard-refusal wait. */
export function isTransientLinkFailure(cause: LinkFailure): boolean {
  return (
    cause === "target-unreachable" ||
    cause === "authority-unavailable" ||
    cause === "pairing-busy"
  );
}

function transientBackoffForCount(count: number): number {
  const index = Math.min(
    Math.max(1, count) - 1,
    transientRetryBackoffMs.length - 1,
  );
  return transientRetryBackoffMs[index] as number;
}

/** Retry wait for a failed pairing attempt: short bounded backoff for
 * transient failures, `retryAfterMs` (15 min) for hard refusals. */
export function retryDelayMs(
  attempt: Readonly<{ cause: LinkFailure; count?: number }>,
): number {
  if (!isTransientLinkFailure(attempt.cause)) return retryAfterMs;
  return transientBackoffForCount(attempt.count ?? 1);
}

export type RecordedLink = Readonly<{
  peerEnvironmentId: string;
  linkedAt: string;
  expiresAt: string;
}>;
type FailedAttempt = Readonly<{
  at: string;
  cause: LinkFailure;
  count?: number;
}>;
type TargetsRetry = Readonly<{
  at: string;
  count: number;
}>;
/** Target: a code issued for a source, not yet settled. */
type IssuedPairing = Readonly<{
  /** T3 Code's id of the code; null until it is known. */
  pairingId: string | null;
  issuedAt: string;
  /** The sessions of linked T3 Code that existed before the code. */
  before: readonly string[];
}>;
type Inbound = Readonly<{
  /** The sessions this source owns, by T3 Code's id. */
  sessions: readonly string[];
  pairing: IssuedPairing | null;
  /** RFC 3339 UTC second lease deadline, locally clamped `<= now + 210_000`. */
  validUntil?: string;
  /** Authoritative Headscale node id of the source when lease-managed. */
  sourceNodeId?: string;
  /** Authoritative source Environment identity when lease-managed. */
  sourceEnvironment?: string;
  /** Authoritative source assignment generation (positive integer or null). */
  assignmentGeneration?: number | null;
  /** Authoritative target assignment generation (positive integer or null). */
  targetAssignmentGeneration?: number | null;
  /** True when admitted and bounded by live `GET /v1/t3-link-sources`. */
  leaseManaged?: boolean;
  /** Durable pending-revocation flag persisted before any `t3` revoke call. */
  revoking?: boolean;
}>;

export type T3LinksState = Readonly<{
  version: 3;
  /** Lazurio turned the Chat's beta switch on, or is turning it on. */
  enabledByLazurio: boolean;
  /** Source: the links Lazurio made, by Environment id. */
  links: Readonly<Record<string, RecordedLink>>;
  /** Source: a pairing under way, by Environment id, since when. */
  pending: Readonly<Record<string, string>>;
  /** Source: the last refused attempt, by Environment id. */
  attempts: Readonly<Record<string, FailedAttempt>>;
  /** Target: the inbound sources and what each owns. */
  inbound: Readonly<Record<string, Inbound>>;
  /** Source: transient backoff when live target discovery failed. */
  targetsRetry?: TargetsRetry;
}>;

/** True when a source's recorded state has a due transient outage recovery
 * retry (`attempts[name]` with a transient cause or a failed `GET /v1/targets`
 * discovery) whose short backoff (`30s -> 60s -> 120s`) has elapsed. */
export function hasDueTransientT3LinkRecovery(
  state: T3LinksState,
  now: number,
): boolean {
  if (state.targetsRetry !== undefined) {
    const delay = transientBackoffForCount(state.targetsRetry.count);
    if (now - Date.parse(state.targetsRetry.at) >= delay) return true;
  }
  for (const attempt of Object.values(state.attempts)) {
    if (!isTransientLinkFailure(attempt.cause)) continue;
    if (now - Date.parse(attempt.at) >= retryDelayMs(attempt)) return true;
  }
  return false;
}

export const emptyT3LinksState: T3LinksState = Object.freeze({
  version: 3,
  enabledByLazurio: false,
  links: {},
  pending: {},
  attempts: {},
  inbound: {},
});

export const t3LinksStatePath = (home: string) =>
  join(home, ".local", "state", "lazurio", "t3-links.json");
const t3LinksLockPath = (home: string) =>
  join(home, ".local", "state", "lazurio", "t3-links.lock");
const t3LinksSourceLockPath = (home: string) =>
  join(home, ".local", "state", "lazurio", "t3-links-source.lock");
const t3LinksEnforceLockPath = (home: string) =>
  join(home, ".local", "state", "lazurio", "t3-links-enforce.lock");

const failures: readonly LinkFailure[] = [
  "node-unknown",
  "target-unreachable",
  "authority-unavailable",
  "pairing-busy",
  "pairing-refused",
  "link-refused",
];
const idToken = /^[A-Za-z0-9-]{1,64}$/;
const peerName = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const instant = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));
const ids = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.every((id) => typeof id === "string" && idToken.test(id));
const isPositiveSafeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isNonEmptyText = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 256 &&
  value.trim() === value &&
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reject control characters
  !/[\x00-\x1f\x7f]/.test(value);
const stateAllowedKeys = new Set([
  "version",
  "enabledByLazurio",
  "links",
  "pending",
  "attempts",
  "inbound",
  "targetsRetry",
]);
const attemptAllowedKeys = new Set(["at", "cause", "count"]);
const targetsRetryAllowedKeys = new Set(["at", "count"]);
const inboundAllowedKeys = new Set([
  "sessions",
  "pairing",
  "validUntil",
  "sourceNodeId",
  "sourceEnvironment",
  "assignmentGeneration",
  "targetAssignmentGeneration",
  "leaseManaged",
  "revoking",
]);

/** The state as recorded, exactly; null for anything else. */
export function parseT3LinksState(value: unknown): T3LinksState | null {
  if (
    !isRecord(value) ||
    !Object.keys(value).every((key) => stateAllowedKeys.has(key)) ||
    value.version !== 3 ||
    typeof value.enabledByLazurio !== "boolean" ||
    !isRecord(value.links) ||
    !isRecord(value.pending) ||
    !isRecord(value.attempts) ||
    !isRecord(value.inbound)
  )
    return null;
  let targetsRetry: TargetsRetry | undefined;
  if (value.targetsRetry !== undefined) {
    if (
      !isRecord(value.targetsRetry) ||
      !Object.keys(value.targetsRetry).every((key) =>
        targetsRetryAllowedKeys.has(key),
      ) ||
      !instant(value.targetsRetry.at) ||
      !isPositiveSafeInt(value.targetsRetry.count)
    )
      return null;
    targetsRetry = {
      at: value.targetsRetry.at,
      count: value.targetsRetry.count,
    };
  }
  const links: Record<string, RecordedLink> = {};
  for (const [name, link] of Object.entries(value.links)) {
    if (
      !isEnvironmentId(name) ||
      !isRecord(link) ||
      typeof link.peerEnvironmentId !== "string" ||
      !idToken.test(link.peerEnvironmentId) ||
      !instant(link.linkedAt) ||
      !instant(link.expiresAt)
    )
      return null;
    links[name] = {
      peerEnvironmentId: link.peerEnvironmentId,
      linkedAt: link.linkedAt,
      expiresAt: link.expiresAt,
    };
  }
  const pending: Record<string, string> = {};
  for (const [name, at] of Object.entries(value.pending)) {
    if (!isEnvironmentId(name) || !instant(at)) return null;
    pending[name] = at;
  }
  const attempts: Record<string, FailedAttempt> = {};
  for (const [name, attempt] of Object.entries(value.attempts)) {
    if (
      !isEnvironmentId(name) ||
      !isRecord(attempt) ||
      !Object.keys(attempt).every((key) => attemptAllowedKeys.has(key)) ||
      !instant(attempt.at) ||
      !failures.includes(attempt.cause as LinkFailure) ||
      (attempt.count !== undefined && !isPositiveSafeInt(attempt.count))
    )
      return null;
    attempts[name] = {
      at: attempt.at,
      cause: attempt.cause as LinkFailure,
      ...(attempt.count !== undefined ? { count: attempt.count } : {}),
    };
  }
  const inbound: Record<string, Inbound> = {};
  for (const [name, entry] of Object.entries(value.inbound)) {
    if (
      !peerName.test(name) ||
      !isRecord(entry) ||
      !Object.keys(entry).every((key) => inboundAllowedKeys.has(key)) ||
      !ids(entry.sessions)
    )
      return null;
    const pairing = entry.pairing;
    if (
      pairing !== null &&
      !(
        isRecord(pairing) &&
        (pairing.pairingId === null ||
          (typeof pairing.pairingId === "string" &&
            idToken.test(pairing.pairingId))) &&
        instant(pairing.issuedAt) &&
        ids(pairing.before)
      )
    )
      return null;
    if (
      (entry.validUntil !== undefined &&
        utcInstant(entry.validUntil) === null) ||
      (entry.sourceNodeId !== undefined &&
        !isNonEmptyText(entry.sourceNodeId)) ||
      (entry.sourceEnvironment !== undefined &&
        !isNonEmptyText(entry.sourceEnvironment)) ||
      (entry.assignmentGeneration !== undefined &&
        entry.assignmentGeneration !== null &&
        !isPositiveSafeInt(entry.assignmentGeneration)) ||
      (entry.targetAssignmentGeneration !== undefined &&
        entry.targetAssignmentGeneration !== null &&
        !isPositiveSafeInt(entry.targetAssignmentGeneration)) ||
      (entry.leaseManaged !== undefined &&
        typeof entry.leaseManaged !== "boolean") ||
      (entry.revoking !== undefined && typeof entry.revoking !== "boolean")
    )
      return null;
    inbound[name] = {
      sessions: [...entry.sessions],
      pairing:
        pairing === null
          ? null
          : {
              pairingId: pairing.pairingId as string | null,
              issuedAt: pairing.issuedAt as string,
              before: [...(pairing.before as string[])],
            },
      ...(entry.validUntil !== undefined
        ? { validUntil: entry.validUntil as string }
        : {}),
      ...(entry.sourceNodeId !== undefined
        ? { sourceNodeId: entry.sourceNodeId }
        : {}),
      ...(entry.sourceEnvironment !== undefined
        ? { sourceEnvironment: entry.sourceEnvironment }
        : {}),
      ...(entry.assignmentGeneration !== undefined
        ? { assignmentGeneration: entry.assignmentGeneration }
        : {}),
      ...(entry.targetAssignmentGeneration !== undefined
        ? { targetAssignmentGeneration: entry.targetAssignmentGeneration }
        : {}),
      ...(entry.leaseManaged !== undefined
        ? { leaseManaged: entry.leaseManaged }
        : {}),
      ...(entry.revoking !== undefined ? { revoking: entry.revoking } : {}),
    };
  }
  return {
    version: 3,
    enabledByLazurio: value.enabledByLazurio,
    links,
    pending,
    attempts,
    inbound,
    ...(targetsRetry !== undefined ? { targetsRetry } : {}),
  };
}

export type RecordedState =
  | Readonly<{ kind: "recorded"; state: T3LinksState }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "damaged" }>;

/** The recorded state: missing, recorded, or damaged (a file is there that
 * is not the state, or cannot be read). */
export async function readT3LinksState(
  home: string,
  uid: number | undefined,
): Promise<RecordedState> {
  const observed = await readOwnFile(t3LinksStatePath(home), uid).catch(
    () => ({ kind: "refused" }) as const,
  );
  if (observed.kind === "missing") return { kind: "missing" };
  if (observed.kind !== "file") return { kind: "damaged" };
  try {
    const state = parseT3LinksState(
      JSON.parse(observed.bytes.toString("utf8")),
    );
    return state === null ? { kind: "damaged" } : { kind: "recorded", state };
  } catch {
    return { kind: "damaged" };
  }
}

export async function writeT3LinksState(home: string, state: T3LinksState) {
  const path = t3LinksStatePath(home);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await replaceFile(
    dirname(path),
    "t3-links.json",
    Buffer.from(`${JSON.stringify(state, null, 2)}\n`, "utf8"),
    0o600,
  );
}

// ---- T3 Code's answers ------------------------------------------------------

export type LinkSummary = Readonly<{
  environmentId: string;
  urls: readonly string[];
  linkedAt: number;
  expiresAt: number;
  status: string;
  lastError: string | null;
}>;
export type LinkSession = Readonly<{
  sessionId: string;
  subject: string;
  label: string | null;
}>;

function linkSummary(item: unknown): LinkSummary | undefined {
  if (
    !isRecord(item) ||
    typeof item.environmentId !== "string" ||
    !idToken.test(item.environmentId) ||
    !Array.isArray(item.urls) ||
    !item.urls.every((url) => typeof url === "string") ||
    !instant(item.linkedAt) ||
    !instant(item.expiresAt) ||
    !(item.lastError === null || typeof item.lastError === "string")
  )
    return undefined;
  return {
    environmentId: item.environmentId,
    urls: item.urls as string[],
    linkedAt: Date.parse(item.linkedAt),
    expiresAt: Date.parse(item.expiresAt),
    status: typeof item.status === "string" ? item.status : "reachable",
    lastError: item.lastError,
  };
}

/** `peerLinks.list`'s answer. */
export function parseLinkList(value: unknown): LinkSummary[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.links)) return undefined;
  const links = value.links.map(linkSummary);
  return links.every((link) => link !== undefined)
    ? (links as LinkSummary[])
    : undefined;
}

// T3 Code may log before its answer (Lazurio/t3code#210), so the answer is
// read from the first line that opens it.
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

/** `t3 auth session list --json`, without anything but what is needed. */
export function parseSessions(stdout: string): LinkSession[] | undefined {
  const value = jsonFrom(stdout, "[");
  if (!Array.isArray(value)) return undefined;
  const sessions: LinkSession[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.sessionId !== "string" ||
      !idToken.test(item.sessionId) ||
      typeof item.subject !== "string"
    )
      return undefined;
    const client = isRecord(item.client) ? item.client : {};
    sessions.push({
      sessionId: item.sessionId,
      subject: item.subject,
      label: typeof client.label === "string" ? client.label : null,
    });
  }
  return sessions;
}

/** The label Lazurio gives every code it issues, so a code of its own can
 * be found and revoked without a state that records it. */
export const lazurioCodeLabel = "lazurio-link";

/** `t3 auth pairing list --json`: the codes still active, with their label. */
export function parsePairingList(
  stdout: string,
): { id: string; label: string | null }[] | undefined {
  const value = jsonFrom(stdout, "[");
  if (!Array.isArray(value)) return undefined;
  const found: { id: string; label: string | null }[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !idToken.test(item.id)
    )
      return undefined;
    found.push({
      id: item.id,
      label: typeof item.label === "string" ? item.label : null,
    });
  }
  return found;
}

/** The ids of the codes still active. */
export const parsePairingIds = (stdout: string) =>
  parsePairingList(stdout)?.map((code) => code.id);

/** A pairing as T3 Code prints it (`t3 auth pairing create --json`) and as
 * `lazurio machine t3-link-pair` passes it on: its id and the code, which
 * never leaves memory but for the RPC request that spends it. */
export function parsePairing(
  stdout: string,
): Readonly<{ id: string; credential: string }> | undefined {
  const value = jsonFrom(stdout, "{");
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !idToken.test(value.id) ||
    typeof value.credential !== "string" ||
    !/^[A-Za-z0-9._~+/=-]{8,512}$/.test(value.credential)
  )
    return undefined;
  return { id: value.id, credential: value.credential };
}

/** A pairing refusal printed by `lazurio machine t3-link-pair` (or a direct
 * `issueLinkPairing` payload): its machine-readable `reason` token, if any. */
export function parsePairingRefusalReason(stdout: string): string | undefined {
  const value = jsonFrom(stdout, "{");
  if (
    !isRecord(value) ||
    (value.kind !== "t3-link-pair" && value.kind !== "refused") ||
    typeof value.reason !== "string" ||
    value.reason.length === 0
  )
    return undefined;
  return value.reason;
}

function mapPairingRefusalReason(reason: string): LinkFailure {
  if (reason === "authority-unavailable") return "authority-unavailable";
  if (reason === "busy") return "pairing-busy";
  if (reason === "server-down") return "target-unreachable";
  return "pairing-refused";
}

/** A session of a linked T3 Code. Only for closing, which errs on the side
 * of revoking: ownership never rests on this. */
const isLinkSession = (session: LinkSession) =>
  session.subject === "mcp-client" &&
  session.label !== null &&
  session.label.startsWith(linkClientPrefix);

/** A refusal T3 Code answered: certain that nothing was linked. A timeout, a
 * closed socket or a defect is not: the link may exist. */
const certainRefusal = (answer: RpcAnswer) =>
  !answer.ok &&
  (answer.error.startsWith("PeerLinkError") ||
    answer.error.startsWith("EnvironmentAuthorizationError"));

// ---- Effects ------------------------------------------------------------------

/** Short-lived lock protecting `t3-links.json` state commits and target-side
 * inbound operations (`t3-links.lock`), never held across slow outbound work. */
export type T3LinkStateLock = <T>(
  work: () => Promise<T>,
) => Promise<T | Readonly<{ result: "busy" }>>;

/** Thrown internally when a short-lived `withStateLock` acquisition times out
 * as `busy`; `syncLiveT3Links` translates this to `{ result: "busy" }`. */
export class T3LinksLockBusyError extends Error {
  constructor() {
    super("T3 links state lock busy");
    this.name = "T3LinksLockBusyError";
  }
}

export type T3LinkSeams = Readonly<{
  run: ToolRunner;
  now: () => number;
  /** The user's home, absolute. */
  home: string;
  uid: number | undefined;
  /** The PATH the commands run with. */
  path: string | undefined;
  /** The local `t3`, absolute. */
  t3: string;
  /** This Machine's tailnet node, as the edges name it; none when unknown. */
  node: string | null;
  /** The running Chat's RPC, for one look. */
  rpc: OpenT3Rpc;
  /** Optional fetch implementation for the Conglomerate Host access service
   * (`GET /v1/targets` and `GET /v1/t3-link-sources`); defaults to `fetch`. */
  accessServiceFetch?: AccessServiceFetch | undefined;
  /** Optional short-lived state-file lock (`t3-links.lock`) acquired only for
   * atomic `t3-links.json` commits and target-side inbound operations during
   * `syncT3Links`, while slow outbound `askTargets`, RPC, and SSH `pairAndLink`
   * run OUTSIDE `t3-links.lock` (serialized by `t3-links-source.lock`). */
  withStateLock?: T3LinkStateLock | undefined;
}>;

const remoteTimeoutMs = 45_000;
const localTimeoutMs = 60_000;
const safeToken = /^[A-Za-z0-9._:-]+$/;

const base = (seams: T3LinkSeams) => join(seams.home, chatT3Home);
const environment = (seams: T3LinkSeams) => ({
  HOME: seams.home,
  ...(seams.path ? { PATH: seams.path } : {}),
});
const iso = (time: number) => new Date(time).toISOString();

/** A command on the target over `ssh <id>`, returning the raw exit code and
 * output so callers can inspect structured non-zero refusal JSON. */
async function onTargetRaw(
  seams: T3LinkSeams,
  target: string,
  program: "t3" | "lazurio",
  command: readonly string[],
  positional: string | null = null,
) {
  if (
    !isEnvironmentId(target) ||
    !command.every((part) => safeToken.test(part)) ||
    (positional !== null && !idToken.test(positional))
  )
    return undefined;
  const remote = [
    `"$HOME/.local/bin/${program}"`,
    ...command,
    ...(program === "t3" ? ["--base-dir", '"$HOME/.t3"'] : []),
    ...(positional === null ? [] : [positional]),
  ].join(" ");
  return seams
    .run(
      [
        "ssh",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=10",
        "--",
        target,
        remote,
      ],
      remoteTimeoutMs,
      environment(seams),
      { maxBytes: 256 * 1024 },
    )
    .catch(() => "timeout" as const);
}

/** A command on the target, over the managed route `ssh <id>`, as its
 * account: its `t3` on its Chat's home, or its `lazurio`. Every argument is
 * one checked token. */
async function onTarget(
  seams: T3LinkSeams,
  target: string,
  program: "t3" | "lazurio",
  command: readonly string[],
  positional: string | null = null,
) {
  const result = await onTargetRaw(seams, target, program, command, positional);
  return result === undefined || result === "timeout" || result.exitCode !== 0
    ? undefined
    : result;
}

function isBusyLockResult<T>(
  value: T | Readonly<{ result: "busy" }>,
): value is Readonly<{ result: "busy" }> {
  return (
    typeof value === "object" &&
    value !== null &&
    "result" in value &&
    (value as { result?: unknown }).result === "busy" &&
    Object.keys(value).length === 1
  );
}

async function runUnderStateLock<T>(
  seams: T3LinkSeams,
  work: () => Promise<T>,
): Promise<T> {
  if (seams.withStateLock === undefined) return work();
  const res = await seams.withStateLock(work);
  if (isBusyLockResult(res)) throw new T3LinksLockBusyError();
  return res;
}

async function local(
  seams: T3LinkSeams,
  command: readonly string[],
  timeoutMs = localTimeoutMs,
) {
  const result = await seams
    .run([seams.t3, ...command], timeoutMs, environment(seams))
    .catch(() => "timeout" as const);
  return result === "timeout" || result.exitCode !== 0 ? undefined : result;
}

const localSessions = async (
  seams: T3LinkSeams,
  timeoutMs = localTimeoutMs,
) => {
  const listed = await local(
    seams,
    ["auth", "session", "list", "--base-dir", base(seams), "--json"],
    timeoutMs,
  );
  return listed === undefined ? undefined : parseSessions(listed.stdout);
};

const localPairings = async (
  seams: T3LinkSeams,
  timeoutMs = localTimeoutMs,
) => {
  const listed = await local(
    seams,
    ["auth", "pairing", "list", "--base-dir", base(seams), "--json"],
    timeoutMs,
  );
  return listed === undefined ? undefined : parsePairingList(listed.stdout);
};

/** Revokes these sessions here concurrently and returns the subset that could
 * not be revoked. A session already gone counts as revoked (T3 Code answers it
 * so). */
async function revokeSessionsProgress(
  seams: T3LinkSeams,
  sessions: readonly string[],
  timeoutMs = localTimeoutMs,
): Promise<readonly string[]> {
  if (sessions.length === 0) return [];
  const outcomes = await Promise.all(
    sessions.map(async (sessionId) => {
      const res = await local(
        seams,
        ["auth", "session", "revoke", "--base-dir", base(seams), sessionId],
        timeoutMs,
      );
      return res === undefined ? sessionId : null;
    }),
  );
  return outcomes.filter((id): id is string => id !== null);
}

/** Revokes these sessions here concurrently; false when T3 Code refused one.
 * A session already gone counts as revoked (T3 Code answers it so). */
async function revokeSessions(
  seams: T3LinkSeams,
  sessions: readonly string[],
  timeoutMs = localTimeoutMs,
) {
  return (
    (await revokeSessionsProgress(seams, sessions, timeoutMs)).length === 0
  );
}

/** The running Chat's RPC, opened at most once per look and closed after. */
function lazyRpc(seams: T3LinkSeams) {
  let opened: Promise<T3Rpc | "server-down" | "refused"> | undefined;
  return {
    get: () => {
      opened ??= seams.rpc();
      return opened;
    },
    async close() {
      if (opened === undefined) return;
      const rpc = await opened;
      if (typeof rpc !== "string") await rpc.close();
    },
  };
}

async function setSwitch(rpc: T3Rpc, on: boolean) {
  const answer = await rpc.request("server.updateSettings", {
    patch: { [linkedEnvironmentsKey]: on },
  });
  return answer.ok;
}

type Persist = (state: T3LinksState) => Promise<void>;
function stateUpdater(initial: T3LinksState, persist: Persist) {
  let state = initial;
  return {
    get: () => state,
    async set(next: T3LinksState) {
      state = next;
      await persist(state);
    },
  };
}

/** Outbound-only atomic state updater: every commit acquires `t3-links.lock`
 * briefly, re-reads the freshest on-disk `t3-links.json`, preserves the latest
 * `inbound` map untouched, and writes back. Concurrent target-side lease
 * revocations or pairings are never clobbered or resurrected. */
function outboundStateUpdater(seams: T3LinkSeams, initial: T3LinksState) {
  let state = initial;
  return {
    get: () => state,
    async update(
      transform: (latest: T3LinksState) => T3LinksState,
    ): Promise<boolean> {
      const committed = await runUnderStateLock(seams, async () => {
        const fresh = await readT3LinksState(seams.home, seams.uid);
        if (fresh.kind !== "recorded") return null;
        const next = transform(fresh.state);
        const merged: T3LinksState = {
          ...next,
          inbound: fresh.state.inbound,
        };
        await writeT3LinksState(seams.home, merged);
        return merged;
      });
      if (committed === null) return false;
      state = committed;
      return true;
    },
    setCached(next: T3LinksState) {
      state = next;
    },
  };
}
const without = <T>(record: Readonly<Record<string, T>>, key: string) => {
  const { [key]: _gone, ...rest } = record;
  return rest;
};
const withoutTargetsRetry = (state: T3LinksState): T3LinksState => {
  if (state.targetsRetry === undefined) return state;
  const { targetsRetry: _gone, ...rest } = state;
  return rest;
};

// ---- The source -------------------------------------------------------------

export type T3LinkResult =
  | Readonly<{ environment: string; result: "current"; expiresAt: string }>
  | Readonly<{
      environment: string;
      result: "linked" | "renewed";
      expiresAt: string;
    }>
  | Readonly<{
      environment: string;
      result: "waiting" | "failed";
      cause: LinkFailure;
    }>
  | Readonly<{ environment: string; result: "uncertain" | "person-link" }>;

export type SwitchResult = "on" | "off" | "kept" | "unknown" | "failed";

export type T3LinksReport =
  | Readonly<{ role: "none" }>
  | Readonly<{ role: "source" | "target" | "both"; result: "idle" }>
  | Readonly<{
      role: "source" | "target" | "both" | "none";
      result: "server-down" | "closed" | "close-failed";
      state?: "missing" | "damaged";
    }>
  | Readonly<{
      role: "none";
      result: "synced";
      switch: SwitchResult;
      revoked: number | "failed";
      settling: readonly string[];
      unlinked: readonly string[];
    }>
  | Readonly<{
      role: "source";
      result: "synced";
      switch: SwitchResult;
      links: readonly T3LinkResult[];
      unlinked: readonly string[];
    }>
  | Readonly<{
      role: "target";
      result: "synced";
      switch: SwitchResult;
      sources: readonly string[];
      revoked: number | "failed";
      /** Removed sources whose last code is still being settled. */
      settling: readonly string[];
    }>
  | Readonly<{
      role: "both";
      result: "synced";
      switch: SwitchResult;
      sources: readonly string[];
      revoked: number | "failed";
      settling: readonly string[];
      links: readonly T3LinkResult[];
      unlinked: readonly string[];
    }>;

/** Is this link the one Lazurio recorded: the same peer and the same moment
 * T3 Code linked it? A link the person made over it has another moment. */
export const isRecorded = (
  link: LinkSummary,
  recorded: RecordedLink | undefined,
) =>
  recorded !== undefined &&
  link.environmentId === recorded.peerEnvironmentId &&
  link.linkedAt === Date.parse(recorded.linkedAt);

const recordOf = (link: LinkSummary): RecordedLink => ({
  peerEnvironmentId: link.environmentId,
  linkedAt: iso(link.linkedAt),
  expiresAt: iso(link.expiresAt),
});

type PairOutcome =
  | Readonly<{ kind: "linked"; link: LinkSummary }>
  | Readonly<{ kind: "refused"; cause: LinkFailure }>
  | Readonly<{ kind: "uncertain" }>;

/** One pairing and link into `target`. The target settles its sessions
 * after it (`t3-link-settle`), and again on its own look. */
async function pairAndLink(
  seams: T3LinkSeams,
  rpc: T3Rpc,
  target: string,
  origin: string,
  node: string,
): Promise<PairOutcome> {
  const issued = await onTargetRaw(seams, target, "lazurio", [
    "machine",
    "t3-link-pair",
    "--source",
    node,
  ]);
  if (issued === undefined || issued === "timeout")
    return { kind: "refused", cause: "target-unreachable" };
  if (issued.exitCode !== 0) {
    const reason = parsePairingRefusalReason(issued.stdout);
    return {
      kind: "refused",
      cause:
        reason === undefined
          ? "target-unreachable"
          : mapPairingRefusalReason(reason),
    };
  }
  const pairing = parsePairing(issued.stdout);
  if (pairing === undefined) {
    const reason = parsePairingRefusalReason(issued.stdout);
    return {
      kind: "refused",
      cause:
        reason === undefined
          ? "pairing-refused"
          : mapPairingRefusalReason(reason),
    };
  }
  const answer = await rpc.request("peerLinks.link", {
    url: origin,
    pairingCode: pairing.credential,
    access: linkAccess,
  });
  const link = answer.ok ? linkSummary(answer.value) : undefined;
  if (link === undefined && certainRefusal(answer))
    // An unspent code is not left behind.
    await onTarget(
      seams,
      target,
      "t3",
      ["auth", "pairing", "revoke"],
      pairing.id,
    );
  await onTarget(seams, target, "lazurio", [
    "machine",
    "t3-link-settle",
    "--source",
    node,
  ]);
  if (link !== undefined) return { kind: "linked", link };
  return certainRefusal(answer)
    ? { kind: "refused", cause: "link-refused" }
    : { kind: "uncertain" };
}

async function reconcileSource(
  seams: T3LinkSeams,
  rpc: T3Rpc,
  targets: readonly T3LinkTarget[],
  initial: T3LinksState,
  keepSwitchOn = false,
): Promise<{
  report: Extract<T3LinksReport, { role: "source"; result: "synced" }>;
  state: T3LinksState;
}> {
  const now = seams.now();
  const state = outboundStateUpdater(seams, initial);
  const desired = new Set(targets.map((target) => target.environment));
  const on = await linkedEnvironmentsOn(seams.home);
  let switched: SwitchResult = on === null ? "unknown" : "kept";
  if (desired.size > 0 && on === false) {
    // Intent first: Lazurio owns the switch from before it turns it on.
    await state.update((latest) => ({ ...latest, enabledByLazurio: true }));
    switched = (await setSwitch(rpc, true)) ? "on" : "failed";
  }
  const results: T3LinkResult[] = [];
  const unlinked: string[] = [];
  const listing = await rpc.request("peerLinks.list", {});
  const listed = listing.ok ? parseLinkList(listing.value) : undefined;
  // Without T3 Code's list nothing is settled, forgotten or linked.
  if (listed !== undefined) {
    const at = (name: string) =>
      listed.find((link) => link.urls.includes(t3LinkOrigin(name) as string));
    // A pairing whose answer never came is never taken as Lazurio's: T3
    // Code's list cannot tell its link from one the person made after it,
    // and nothing else proves it. It holds the Environment until its code
    // has certainly expired, so no second pairing runs over it, and then
    // ends, wherever its edge is now. A link it may have made is the
    // person's from then on; the target revokes the session of its code by
    // its own record when the edge goes, so nothing stays open.
    for (const [name, since] of Object.entries(state.get().pending))
      if (now - Date.parse(since) >= pendingSettledAfterMs)
        await state.update((latest) => ({
          ...latest,
          pending: without(latest.pending, name),
        }));
    // Lazurio's own links whose edge went, by their recorded identity.
    for (const [name, recorded] of Object.entries(state.get().links)) {
      if (desired.has(name)) continue;
      const found = at(name);
      if (found !== undefined && isRecorded(found, recorded)) {
        const answer = await rpc.request("peerLinks.unlink", {
          environmentId: recorded.peerEnvironmentId,
        });
        if (!answer.ok) continue;
        unlinked.push(name);
      }
      // Gone already, or the person's now: no longer Lazurio's either way.
      await state.update((latest) => ({
        ...latest,
        links: without(latest.links, name),
      }));
    }
    for (const name of Object.keys(state.get().attempts))
      if (!desired.has(name))
        await state.update((latest) => ({
          ...latest,
          attempts: without(latest.attempts, name),
        }));
    const switchOn = on === true || switched === "on";
    for (const name of desired) {
      if (!switchOn) break;
      const origin = t3LinkOrigin(name) as string;
      const found = at(name);
      const recorded = state.get().links[name];
      if (state.get().pending[name] !== undefined) {
        results.push({ environment: name, result: "uncertain" });
        continue;
      }
      const ours = found !== undefined && isRecorded(found, recorded);
      if (recorded !== undefined && !ours)
        // Lazurio's link is gone or was replaced by the person's.
        await state.update((latest) => ({
          ...latest,
          links: without(latest.links, name),
        }));
      // A link Lazurio did not record is the person's whatever its status:
      // an expired one stays theirs to renew or remove (docs/t3-links.md).
      if (found !== undefined && !ours) {
        results.push({ environment: name, result: "person-link" });
        continue;
      }
      if (
        found !== undefined &&
        ours &&
        found.status !== "expired" &&
        found.lastError === null &&
        found.expiresAt - now > renewBeforeMs
      ) {
        if (state.get().attempts[name] !== undefined)
          await state.update((latest) => ({
            ...latest,
            attempts: without(latest.attempts, name),
          }));
        results.push({
          environment: name,
          result: "current",
          expiresAt: iso(found.expiresAt),
        });
        continue;
      }
      const attempt = state.get().attempts[name];
      if (
        attempt !== undefined &&
        now - Date.parse(attempt.at) < retryDelayMs(attempt)
      ) {
        results.push({
          environment: name,
          result: "waiting",
          cause: attempt.cause,
        });
        continue;
      }
      if (seams.node === null) {
        await state.update((latest) => ({
          ...latest,
          attempts: {
            ...latest.attempts,
            [name]: { at: iso(now), cause: "node-unknown" },
          },
        }));
        results.push({
          environment: name,
          result: "failed",
          cause: "node-unknown",
        });
        continue;
      }
      // Intent first: commit `pending[name]` briefly under `t3-links.lock`,
      // then run the slow outbound SSH `pairAndLink` OUTSIDE `t3-links.lock`
      // so concurrent target lease enforcement is never starved.
      await state.update((latest) => ({
        ...latest,
        pending: { ...latest.pending, [name]: iso(now) },
      }));
      const outcome = await pairAndLink(seams, rpc, name, origin, seams.node);
      // Only T3 Code's own answer to this request proves a link Lazurio's.
      if (outcome.kind === "uncertain") {
        results.push({ environment: name, result: "uncertain" });
        continue;
      }
      if (outcome.kind === "refused") {
        const previous = state.get().attempts[name];
        const nextAttempt: FailedAttempt = isTransientLinkFailure(outcome.cause)
          ? {
              at: iso(now),
              cause: outcome.cause,
              count:
                previous !== undefined && isTransientLinkFailure(previous.cause)
                  ? (previous.count ?? 1) + 1
                  : 1,
            }
          : { at: iso(now), cause: outcome.cause };
        await state.update((latest) => ({
          ...latest,
          pending: without(latest.pending, name),
          attempts: {
            ...latest.attempts,
            [name]: nextAttempt,
          },
        }));
        results.push({
          environment: name,
          result: "failed",
          cause: outcome.cause,
        });
        continue;
      }
      await state.update((latest) => ({
        ...latest,
        links: { ...latest.links, [name]: recordOf(outcome.link) },
        pending: without(latest.pending, name),
        attempts: without(latest.attempts, name),
      }));
      results.push({
        environment: name,
        result: ours ? "renewed" : "linked",
        expiresAt: iso(outcome.link.expiresAt),
      });
    }
  }
  // The switch goes off with the last link, only where Lazurio turned it on
  // and no inbound target edge keeps it needed. Re-check fresh on-disk state
  // under `t3-links.lock` so a newly admitted inbound lease is never disrupted.
  if (!keepSwitchOn && listed !== undefined && desired.size === 0) {
    await runUnderStateLock(seams, async () => {
      const fresh = await readT3LinksState(seams.home, seams.uid);
      if (fresh.kind !== "recorded") return;
      state.setCached(fresh.state);
      if (
        fresh.state.enabledByLazurio &&
        Object.keys(fresh.state.links).length === 0 &&
        Object.keys(fresh.state.pending).length === 0 &&
        Object.keys(fresh.state.inbound).length === 0
      ) {
        const currentOn = await linkedEnvironmentsOn(seams.home);
        if (currentOn === false || (await setSwitch(rpc, false))) {
          const next = { ...fresh.state, enabledByLazurio: false };
          await writeT3LinksState(seams.home, next);
          state.setCached(next);
          switched = "off";
        } else switched = "failed";
      }
    });
  }
  return {
    report: {
      role: "source",
      result: "synced",
      switch: switched,
      links: results,
      unlinked,
    },
    state: state.get(),
  };
}

// ---- The target -------------------------------------------------------------

/** Settles pairings from an already-fetched `(sessions, active)` snapshot. */
async function settlePairingsFromSnapshot(
  seams: T3LinkSeams,
  state: ReturnType<typeof stateUpdater>,
  sessions: readonly LinkSession[],
  active: readonly string[],
  only?: string | ReadonlySet<string>,
  timeoutMs = localTimeoutMs,
): Promise<boolean> {
  const matchesOnly = (name: string) =>
    only === undefined
      ? true
      : typeof only === "string"
        ? name === only
        : only.has(name);
  const open = Object.entries(state.get().inbound).filter(
    ([name, entry]) => entry.pairing !== null && matchesOnly(name),
  );
  if (open.length === 0) return true;
  const now = seams.now();
  for (const [name, entry] of open) {
    const pairing = entry.pairing as IssuedPairing;
    const owned = new Set(
      Object.values(state.get().inbound).flatMap((other) => other.sessions),
    );
    const before = new Set(pairing.before);
    const fresh = sessions
      .filter(
        (session) =>
          isLinkSession(session) &&
          !before.has(session.sessionId) &&
          !owned.has(session.sessionId),
      )
      .map((session) => session.sessionId);
    const expired = now - Date.parse(pairing.issuedAt) >= pairingSettledAfterMs;
    const spent =
      pairing.pairingId !== null && !active.includes(pairing.pairingId);
    if (fresh.length > 0 && (spent || expired)) {
      // Renewal: the earlier sessions go once the new one is there.
      if (!(await revokeSessions(seams, entry.sessions, timeoutMs)))
        return false;
      const latest = state.get().inbound[name] ?? entry;
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [name]: { ...latest, sessions: fresh, pairing: null },
        },
      });
    } else if (expired) {
      const latest = state.get().inbound[name] ?? entry;
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [name]: { ...latest, sessions: latest.sessions, pairing: null },
        },
      });
    }
  }
  return true;
}

/** Settles the codes the target issued: once a code is spent or gone, the
 * sessions of linked T3 Code that appeared after it and that nobody owns are
 * its source's, by id, and that source's earlier sessions are revoked; a
 * code with no such session is over once it has certainly expired. T3 Code
 * does not record which code a session came from, so a session someone else
 * linked while the code was out is counted too: an accepted limit in the
 * safe direction, since it can only be revoked too early, never left open
 * (docs/t3-links.md, Known limits). False when T3 Code could not be asked
 * or refused a revocation; the code then stays. */
async function settlePairings(
  seams: T3LinkSeams,
  state: ReturnType<typeof stateUpdater>,
  only?: string | ReadonlySet<string>,
  timeoutMs = localTimeoutMs,
): Promise<boolean> {
  const matchesOnly = (name: string) =>
    only === undefined
      ? true
      : typeof only === "string"
        ? name === only
        : only.has(name);
  const open = Object.entries(state.get().inbound).filter(
    ([name, entry]) => entry.pairing !== null && matchesOnly(name),
  );
  if (open.length === 0) return true;
  const [sessions, pairings] = await Promise.all([
    localSessions(seams, timeoutMs),
    localPairings(seams, timeoutMs),
  ]);
  const active = pairings?.map((code) => code.id);
  if (sessions === undefined || active === undefined) return false;
  return settlePairingsFromSnapshot(
    seams,
    state,
    sessions,
    active,
    only,
    timeoutMs,
  );
}

async function reconcileTarget(
  seams: T3LinkSeams,
  rpc: T3Rpc,
  sources: readonly string[],
  initial: T3LinksState,
  persist: Persist,
  keepSwitchOn = false,
): Promise<{
  report: Extract<T3LinksReport, { role: "target"; result: "synced" }>;
  state: T3LinksState;
}> {
  const state = stateUpdater(initial, persist);
  // Every current source is recorded before anything is opened for it.
  const unseen = sources.filter((name) => !(name in state.get().inbound));
  if (unseen.length > 0)
    await state.set({
      ...state.get(),
      inbound: {
        ...state.get().inbound,
        ...Object.fromEntries(
          unseen.map((name) => [name, { sessions: [], pairing: null }]),
        ),
      },
    });
  const on = await linkedEnvironmentsOn(seams.home);
  let switched: SwitchResult = on === null ? "unknown" : "kept";
  if (sources.length > 0 && on === false) {
    await state.set({ ...state.get(), enabledByLazurio: true });
    switched = (await setSwitch(rpc, true)) ? "on" : "failed";
  }
  // With the last edge, off first: T3 Code then refuses every linked client
  // at once; only where Lazurio turned it on and no outbound target edge keeps
  // it needed.
  if (
    !keepSwitchOn &&
    sources.length === 0 &&
    Object.keys(state.get().links).length === 0 &&
    Object.keys(state.get().pending).length === 0 &&
    state.get().enabledByLazurio &&
    on !== false
  )
    switched = (await setSwitch(rpc, false)) ? "off" : "failed";
  let revoked: number | "failed" = 0;
  const gone = Object.keys(state.get().inbound).filter(
    (name) => !sources.includes(name),
  );
  // A code still out for a source whose edge went is revoked concurrently, and
  // what it may have opened is settled before that source is let go.
  const gonePairingIds = gone
    .map((name) => state.get().inbound[name]?.pairing?.pairingId)
    .filter((id): id is string => typeof id === "string");
  if (gonePairingIds.length > 0) {
    await Promise.all(
      gonePairingIds.map((pairingId) =>
        local(
          seams,
          ["auth", "pairing", "revoke", "--base-dir", base(seams), pairingId],
          t3LinkRevokeCliTimeoutMs,
        ),
      ),
    );
  }
  if (
    !(await settlePairings(seams, state, undefined, t3LinkRevokeCliTimeoutMs))
  )
    revoked = "failed";
  const readyToRevoke = gone
    .map((name) => {
      const entry = state.get().inbound[name];
      return entry !== undefined && entry.pairing === null
        ? { name, sessions: entry.sessions }
        : null;
    })
    .filter(
      (item): item is { name: string; sessions: readonly string[] } =>
        item !== null,
    );
  if (readyToRevoke.length > 0) {
    const revokeOutcomes = await Promise.all(
      readyToRevoke.map(async (item) => ({
        ...item,
        ok: await revokeSessions(
          seams,
          item.sessions,
          t3LinkRevokeCliTimeoutMs,
        ),
      })),
    );
    let nextInbound = state.get().inbound;
    let inboundChanged = false;
    for (const outcome of revokeOutcomes) {
      if (!outcome.ok) {
        revoked = "failed";
        continue;
      }
      if (revoked !== "failed") revoked += outcome.sessions.length;
      nextInbound = without(nextInbound, outcome.name);
      inboundChanged = true;
    }
    if (inboundChanged) {
      await state.set({ ...state.get(), inbound: nextInbound });
    }
  }
  // A code of a removed edge that is still settling keeps its source until
  // the next look settles it.
  const settling = gone.filter((name) => state.get().inbound[name]?.pairing);
  if (
    !keepSwitchOn &&
    sources.length === 0 &&
    state.get().enabledByLazurio &&
    switched !== "failed" &&
    Object.keys(state.get().inbound).length === 0 &&
    Object.keys(state.get().links).length === 0 &&
    Object.keys(state.get().pending).length === 0
  )
    await state.set({ ...state.get(), enabledByLazurio: false });
  return {
    report: {
      role: "target",
      result: "synced",
      switch: switched,
      sources: [...sources],
      revoked,
      settling,
    },
    state: state.get(),
  };
}

// ---- Live PeerLink Lease Enforcement (root decision 0252) ------------------

export type T3LinkLeaseEnforceReport =
  | Readonly<{
      result: "idle";
      active: 0;
      revoked: 0;
      settling: readonly string[];
      pendingRetries: 0;
    }>
  | Readonly<{
      result: "enforced" | "enforced-lock-busy";
      active: number;
      revoked: number;
      settling: readonly string[];
      pendingRetries: number;
      switch: SwitchResult;
    }>
  | Readonly<{
      result: "closed-damaged" | "close-failed";
      state: "damaged";
    }>;

function inboundIdentityMatches(
  entry: Inbound,
  liveSource: T3LinkSource,
  target: T3LinkSourceTarget,
): boolean {
  return (
    entry.leaseManaged === true &&
    entry.sourceNodeId === liveSource.sourceNodeId &&
    entry.sourceEnvironment === liveSource.sourceEnvironment &&
    entry.assignmentGeneration === liveSource.assignmentGeneration &&
    entry.targetAssignmentGeneration === target.assignmentGeneration
  );
}

function isRecordedLeaseLocallyValid(entry: Inbound, now: number): boolean {
  if (entry.revoking === true || entry.leaseManaged !== true) return false;
  if (entry.validUntil === undefined) return false;
  const until = utcInstant(entry.validUntil);
  return until !== null && until > now && until <= now + t3LinkLeaseMaxTtlMs;
}

function inboundEntryWithLease(
  baseEntry: Readonly<{
    sessions: readonly string[];
    pairing: IssuedPairing | null;
  }>,
  liveSource: T3LinkSource,
  target: T3LinkSourceTarget,
  validUntil: string,
): Inbound {
  return {
    sessions: baseEntry.sessions,
    pairing: baseEntry.pairing,
    validUntil,
    sourceNodeId: liveSource.sourceNodeId,
    sourceEnvironment: liveSource.sourceEnvironment,
    assignmentGeneration: liveSource.assignmentGeneration,
    targetAssignmentGeneration: target.assignmentGeneration,
    leaseManaged: true,
  };
}

type RevokeInboundOutcome = Readonly<{
  revokedSessions: number;
  removed: boolean;
  settling: boolean;
  failed: boolean;
}>;

type RevokeInboundBatchOutcome = Readonly<{
  revokedSessions: number;
  settling: readonly string[];
  pendingRetries: number;
  failedRevocations: boolean;
  outcomes: ReadonlyMap<string, RevokeInboundOutcome>;
}>;

/** Durable, isolated, concurrent revocation for one or more inbound sources.
 * Persists `revoking: true` BEFORE any `t3` call, shares bounded `localPairings`
 * and `localSessions` snapshots, revokes pairings and owned sessions across all
 * target sources concurrently with `t3LinkRevokeCliTimeoutMs` (`5 s`) so
 * multi-source / multi-session revocations finish strictly within the `<= 30 s`
 * combined tick + revoke budget without ever touching other sources or manual
 * sessions. */
async function revokeInboundEntries(
  seams: T3LinkSeams,
  state: ReturnType<typeof stateUpdater>,
  names: readonly string[],
): Promise<RevokeInboundBatchOutcome> {
  const uniqueNames = [...new Set(names)].filter(
    (name) => state.get().inbound[name] !== undefined,
  );
  if (uniqueNames.length === 0) {
    return {
      revokedSessions: 0,
      settling: [],
      pendingRetries: 0,
      failedRevocations: false,
      outcomes: new Map(),
    };
  }

  // Phase 0: persist `revoking: true` for every targeted source BEFORE any `t3` call.
  let preMutated = false;
  const preInbound: Record<string, Inbound> = { ...state.get().inbound };
  for (const name of uniqueNames) {
    const entry = preInbound[name];
    if (entry !== undefined && entry.revoking !== true) {
      preInbound[name] = { ...entry, revoking: true };
      preMutated = true;
    }
  }
  if (preMutated) {
    await state.set({ ...state.get(), inbound: preInbound });
  }

  type PerSourceMeta = {
    revokedSessions: number;
    failed: boolean;
    failedSessions: Set<string>;
    revokedActivePairing: boolean;
  };
  const metaByName = new Map<string, PerSourceMeta>();
  for (const name of uniqueNames) {
    metaByName.set(name, {
      revokedSessions: 0,
      failed: false,
      failedSessions: new Set(),
      revokedActivePairing: false,
    });
  }

  const prePhase1Owned = new Set(
    Object.values(state.get().inbound).flatMap((entry) => entry.sessions),
  );
  const pairingNames = uniqueNames.filter(
    (name) => state.get().inbound[name]?.pairing !== null,
  );
  const initialSessionTargets = uniqueNames
    .map((name) => ({
      name,
      sessions: state.get().inbound[name]?.sessions ?? [],
    }))
    .filter((item) => item.sessions.length > 0);

  // Phase 1 (one concurrent wave, `<= 5 s`): fetch shared `localPairings` and
  // `localSessions` snapshots (only if any revoking source holds a pairing)
  // concurrently with revoking ALL already-known owned sessions across ALL
  // targeted sources.
  const [activePairings, initialSessions, initialRevokeResults] =
    await Promise.all([
      pairingNames.length > 0
        ? localPairings(seams, t3LinkRevokeCliTimeoutMs)
        : Promise.resolve(undefined),
      pairingNames.length > 0
        ? localSessions(seams, t3LinkRevokeCliTimeoutMs)
        : Promise.resolve(undefined),
      Promise.all(
        initialSessionTargets.map(async (item) => ({
          name: item.name,
          total: item.sessions.length,
          remaining: await revokeSessionsProgress(
            seams,
            item.sessions,
            t3LinkRevokeCliTimeoutMs,
          ),
        })),
      ),
    ]);

  let phase1Mutated = false;
  const phase1Inbound: Record<string, Inbound> = { ...state.get().inbound };
  for (const res of initialRevokeResults) {
    const meta = metaByName.get(res.name) as PerSourceMeta;
    const revokedNow = res.total - res.remaining.length;
    meta.revokedSessions += revokedNow;
    for (const id of res.remaining) meta.failedSessions.add(id);
    if (res.remaining.length > 0) meta.failed = true;
    const entry = phase1Inbound[res.name];
    if (revokedNow > 0 && entry !== undefined) {
      phase1Inbound[res.name] = {
        ...entry,
        sessions: res.remaining,
        revoking: true,
      };
      phase1Mutated = true;
    }
  }
  if (phase1Mutated) {
    await state.set({ ...state.get(), inbound: phase1Inbound });
  }

  // Phase 2 (one concurrent wave, `<= 5 s`): revoke all still-active pairing
  // codes belonging to `pairingNames` concurrently.
  if (pairingNames.length > 0) {
    if (activePairings === undefined) {
      for (const name of pairingNames) {
        (metaByName.get(name) as PerSourceMeta).failed = true;
      }
    } else {
      const namesSet = new Set(uniqueNames);
      const otherSourceHoldsPairing = Object.entries(state.get().inbound).some(
        ([other, otherEntry]) =>
          !namesSet.has(other) && otherEntry.pairing !== null,
      );
      const pairingRevokeOwners = new Map<string, Set<string>>();
      const enqueuePairingRevoke = (pairingId: string, owner: string) => {
        let owners = pairingRevokeOwners.get(pairingId);
        if (owners === undefined) {
          owners = new Set();
          pairingRevokeOwners.set(pairingId, owners);
        }
        owners.add(owner);
      };
      for (const name of pairingNames) {
        const pairing = state.get().inbound[name]?.pairing;
        if (pairing === null || pairing === undefined) continue;
        if (pairing.pairingId !== null) {
          if (activePairings.some((code) => code.id === pairing.pairingId)) {
            enqueuePairingRevoke(pairing.pairingId, name);
          }
        } else if (!otherSourceHoldsPairing) {
          // Crashed before recording pairingId: safe to revoke unindexed
          // `lazurio-link` codes only when no non-revoking source holds a pairing.
          for (const code of activePairings.filter(
            (c) => c.label === lazurioCodeLabel,
          )) {
            enqueuePairingRevoke(code.id, name);
          }
        }
      }
      if (pairingRevokeOwners.size > 0) {
        const pairingResults = await Promise.all(
          [...pairingRevokeOwners.entries()].map(
            async ([pairingId, owners]) => {
              const res = await local(
                seams,
                [
                  "auth",
                  "pairing",
                  "revoke",
                  "--base-dir",
                  base(seams),
                  pairingId,
                ],
                t3LinkRevokeCliTimeoutMs,
              );
              return { owners, ok: res !== undefined };
            },
          ),
        );
        for (const result of pairingResults) {
          for (const owner of result.owners) {
            const meta = metaByName.get(owner) as PerSourceMeta;
            if (!result.ok) meta.failed = true;
            else meta.revokedActivePairing = true;
          }
        }
      }
    }
  }

  // Phase 3: shared settlement for revoking sources whose pairing did not fail
  // to revoke. Sources whose pairing was already absent in Phase 1 reuse the
  // Phase 1 snapshot with zero extra CLI round-trips; sources whose active
  // pairing was just revoked share one bounded `settlePairings` snapshot.
  const snapshotSettleNames = pairingNames.filter((name) => {
    const meta = metaByName.get(name) as PerSourceMeta;
    return (
      !meta.failed &&
      !meta.revokedActivePairing &&
      state.get().inbound[name]?.pairing !== null
    );
  });
  if (snapshotSettleNames.length > 0) {
    if (initialSessions === undefined || activePairings === undefined) {
      for (const name of snapshotSettleNames) {
        (metaByName.get(name) as PerSourceMeta).failed = true;
      }
    } else {
      // Exclude sessions already owned (and revoked or queued for retry) in
      // Phase 1 so the concurrent `initialSessions` snapshot never steals or
      // double-revokes another source's just-revoked sessions.
      const unownedInitialSessions = initialSessions.filter(
        (session) => !prePhase1Owned.has(session.sessionId),
      );
      const ok = await settlePairingsFromSnapshot(
        seams,
        state,
        unownedInitialSessions,
        activePairings.map((code) => code.id),
        new Set(snapshotSettleNames),
        t3LinkRevokeCliTimeoutMs,
      );
      if (!ok) {
        for (const name of snapshotSettleNames) {
          if (state.get().inbound[name]?.pairing !== null) {
            (metaByName.get(name) as PerSourceMeta).failed = true;
          }
        }
      }
    }
  }

  const freshSettleNames = pairingNames.filter((name) => {
    const meta = metaByName.get(name) as PerSourceMeta;
    return (
      !meta.failed &&
      meta.revokedActivePairing &&
      state.get().inbound[name]?.pairing !== null
    );
  });
  if (freshSettleNames.length > 0) {
    const ok = await settlePairings(
      seams,
      state,
      new Set(freshSettleNames),
      t3LinkRevokeCliTimeoutMs,
    );
    if (!ok) {
      for (const name of freshSettleNames) {
        if (state.get().inbound[name]?.pairing !== null) {
          (metaByName.get(name) as PerSourceMeta).failed = true;
        }
      }
    }
  }

  // Phase 4 (one concurrent wave, `<= 5 s`): revoke any raced sessions newly
  // captured by settlement across all targeted sources concurrently.
  const racedTargets = uniqueNames
    .map((name) => {
      const latest = state.get().inbound[name];
      const meta = metaByName.get(name) as PerSourceMeta;
      if (latest === undefined || latest.pairing !== null) return null;
      const toRevoke = latest.sessions.filter(
        (id) => !meta.failedSessions.has(id),
      );
      return toRevoke.length > 0 ? { name, toRevoke } : null;
    })
    .filter(
      (item): item is { name: string; toRevoke: string[] } => item !== null,
    );

  const racedResults =
    racedTargets.length > 0
      ? await Promise.all(
          racedTargets.map(async (item) => ({
            name: item.name,
            total: item.toRevoke.length,
            remaining: await revokeSessionsProgress(
              seams,
              item.toRevoke,
              t3LinkRevokeCliTimeoutMs,
            ),
          })),
        )
      : [];

  let finalMutated = false;
  let finalInbound: Record<string, Inbound> = { ...state.get().inbound };
  for (const res of racedResults) {
    const meta = metaByName.get(res.name) as PerSourceMeta;
    const revokedNow = res.total - res.remaining.length;
    meta.revokedSessions += revokedNow;
    for (const id of res.remaining) meta.failedSessions.add(id);
    if (res.remaining.length > 0) meta.failed = true;
    const latest = finalInbound[res.name];
    if (revokedNow > 0 && latest !== undefined) {
      const stillLeft = [
        ...latest.sessions.filter((id) => meta.failedSessions.has(id)),
      ];
      finalInbound[res.name] = {
        ...latest,
        sessions: stillLeft,
        revoking: true,
      };
      finalMutated = true;
    }
  }

  const outcomes = new Map<string, RevokeInboundOutcome>();
  let totalRevokedSessions = 0;
  const settling: string[] = [];
  let pendingRetries = 0;
  let failedRevocations = false;

  for (const name of uniqueNames) {
    const meta = metaByName.get(name) as PerSourceMeta;
    totalRevokedSessions += meta.revokedSessions;
    const entry = finalInbound[name];
    if (entry === undefined) {
      outcomes.set(name, {
        revokedSessions: meta.revokedSessions,
        removed: true,
        settling: false,
        failed: meta.failed,
      });
      if (meta.failed) {
        pendingRetries += 1;
        failedRevocations = true;
      }
      continue;
    }
    if (entry.pairing !== null) {
      settling.push(name);
      if (meta.failed) {
        pendingRetries += 1;
        failedRevocations = true;
      }
      outcomes.set(name, {
        revokedSessions: meta.revokedSessions,
        removed: false,
        settling: true,
        failed: meta.failed,
      });
      continue;
    }
    if (entry.sessions.length === 0 && !meta.failed) {
      finalInbound = without(finalInbound, name);
      finalMutated = true;
      outcomes.set(name, {
        revokedSessions: meta.revokedSessions,
        removed: true,
        settling: false,
        failed: false,
      });
      continue;
    }
    if (meta.failed) {
      pendingRetries += 1;
      failedRevocations = true;
    }
    outcomes.set(name, {
      revokedSessions: meta.revokedSessions,
      removed: false,
      settling: false,
      failed: meta.failed,
    });
  }

  if (finalMutated) {
    await state.set({ ...state.get(), inbound: finalInbound });
  }

  return {
    revokedSessions: totalRevokedSessions,
    settling,
    pendingRetries,
    failedRevocations,
    outcomes,
  };
}

/** Durable, isolated revocation for a single inbound source `name`. */
async function revokeInboundEntry(
  seams: T3LinkSeams,
  state: ReturnType<typeof stateUpdater>,
  name: string,
): Promise<RevokeInboundOutcome> {
  if (state.get().inbound[name] === undefined) {
    return {
      revokedSessions: 0,
      removed: true,
      settling: false,
      failed: false,
    };
  }
  const batch = await revokeInboundEntries(seams, state, [name]);
  return (
    batch.outcomes.get(name) ?? {
      revokedSessions: 0,
      removed: true,
      settling: false,
      failed: false,
    }
  );
}

type LiveLeaseEnforcementResult = Readonly<{
  answer: T3LinkSourcesAnswer | null;
  liveSources: readonly string[];
  active: number;
  revoked: number;
  settling: readonly string[];
  pendingRetries: number;
  failedRevocations: boolean;
}>;

async function applyLiveLeaseEnforcement(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
  state: ReturnType<typeof stateUpdater>,
  preFetchedAnswer?: T3LinkSourcesAnswer,
): Promise<LiveLeaseEnforcementResult> {
  const service = accessServiceOf(machine);
  const targetKind = expectedTargetKind(machine);
  const explicitNonTarget =
    machine !== null && machine !== undefined && targetKind === null;

  // Step A (BEFORE any authority HTTP call): enforce committed local deadlines
  // and durable `revoking` flags first. An already-expired, unmanaged, skewed,
  // or `revoking: true` session MUST close immediately and can NEVER be
  // refreshed or revived by a fresh `200 OK` authority answer (decision 0252).
  const nowBeforeHttp = seams.now();
  const preNextInbound: Record<string, Inbound> = { ...state.get().inbound };
  const preHttpRevoke: string[] = [];
  const survivingNames: string[] = [];
  let preStateMutated = false;

  for (const [name, entry] of Object.entries(state.get().inbound)) {
    const governed =
      service !== null ||
      entry.leaseManaged === true ||
      entry.revoking === true;
    if (!governed) continue;

    if (entry.revoking === true) {
      preHttpRevoke.push(name);
      continue;
    }
    if (
      explicitNonTarget ||
      !isRecordedLeaseLocallyValid(entry, nowBeforeHttp)
    ) {
      preNextInbound[name] = { ...entry, revoking: true };
      preHttpRevoke.push(name);
      preStateMutated = true;
      continue;
    }
    survivingNames.push(name);
  }

  if (preStateMutated) {
    await state.set({ ...state.get(), inbound: preNextInbound });
  }

  let revoked = 0;
  const settling: string[] = [];
  let pendingRetries = 0;
  let failedRevocations = false;

  if (preHttpRevoke.length > 0) {
    const preBatch = await revokeInboundEntries(seams, state, preHttpRevoke);
    revoked += preBatch.revokedSessions;
    settling.push(...preBatch.settling);
    pendingRetries += preBatch.pendingRetries;
    if (preBatch.failedRevocations) failedRevocations = true;
  }

  // Step B: query `GET /v1/t3-link-sources` (bounded `2 s` timeout) ONLY if
  // at least one governed inbound entry survived Step A locally valid and
  // non-revoking.
  let answer: T3LinkSourcesAnswer | null = null;
  if (survivingNames.length > 0 && service !== null && targetKind !== null) {
    answer =
      preFetchedAnswer !== undefined
        ? preFetchedAnswer
        : await askT3LinkSources(
            service,
            seams.now,
            seams.accessServiceFetch,
            t3LinkAuthorityTimeoutMs,
          );
  } else if (preFetchedAnswer !== undefined) {
    answer = preFetchedAnswer;
  }

  const validAnswer =
    answer !== null &&
    answer.kind === "answered" &&
    targetKind !== null &&
    answer.target.kind === targetKind
      ? answer
      : null;
  const liveSources =
    validAnswer !== null
      ? validAnswer.sources.map((src) => src.sourceNodeName).sort()
      : [];

  // Step C (AFTER HTTP returns): re-check committed local deadlines FIRST so a
  // lease that crossed `validUntil` during the HTTP round-trip is revoked
  // rather than revived by a fresh `200 OK` answer.
  if (survivingNames.length > 0) {
    const nowAfterHttp = seams.now();
    const postNextInbound: Record<string, Inbound> = { ...state.get().inbound };
    const postHttpRevoke: string[] = [];
    let postStateMutated = false;

    for (const name of survivingNames) {
      const entry = state.get().inbound[name];
      if (entry === undefined) continue;
      if (!isRecordedLeaseLocallyValid(entry, nowAfterHttp)) {
        postNextInbound[name] = { ...entry, revoking: true };
        postHttpRevoke.push(name);
        postStateMutated = true;
        continue;
      }
      if (service !== null && answer !== null) {
        if (answer.kind === "answered") {
          if (answer.target.kind !== targetKind) {
            postNextInbound[name] = { ...entry, revoking: true };
            postHttpRevoke.push(name);
            postStateMutated = true;
            continue;
          }
          const liveSource = answer.sources.find(
            (src) => src.sourceNodeName === name,
          );
          const liveUntil =
            liveSource === undefined ? null : utcInstant(liveSource.validUntil);
          if (
            liveSource === undefined ||
            liveUntil === null ||
            liveUntil <= nowAfterHttp ||
            !inboundIdentityMatches(entry, liveSource, answer.target)
          ) {
            postNextInbound[name] = { ...entry, revoking: true };
            postHttpRevoke.push(name);
            postStateMutated = true;
            continue;
          }
          const clamped = clampT3LinkValidUntil(
            liveSource.validUntil,
            nowAfterHttp,
          );
          const clampedMs = clamped === null ? null : utcInstant(clamped);
          if (
            clamped === null ||
            clampedMs === null ||
            clampedMs <= nowAfterHttp
          ) {
            postNextInbound[name] = { ...entry, revoking: true };
            postHttpRevoke.push(name);
            postStateMutated = true;
            continue;
          }
          if (clamped !== entry.validUntil) {
            postNextInbound[name] = { ...entry, validUntil: clamped };
            postStateMutated = true;
          }
          continue;
        }
        if (answer.kind === "not-recognized") {
          postNextInbound[name] = { ...entry, revoking: true };
          postHttpRevoke.push(name);
          postStateMutated = true;
        }
        // `unavailable` (503), `unreachable`, or `malformed`: never extend
        // `validUntil`; local validity at `nowAfterHttp` was verified above.
      }
    }

    // Persist refreshes and all newly set `revoking: true` flags BEFORE any `t3` call.
    if (postStateMutated) {
      await state.set({ ...state.get(), inbound: postNextInbound });
    }
    if (postHttpRevoke.length > 0) {
      const postBatch = await revokeInboundEntries(
        seams,
        state,
        postHttpRevoke,
      );
      revoked += postBatch.revokedSessions;
      settling.push(...postBatch.settling);
      pendingRetries += postBatch.pendingRetries;
      if (postBatch.failedRevocations) failedRevocations = true;
    }
  }

  // Settle any non-revoking inbound entry whose pairing code has already finished.
  const hasActivePairing = Object.values(state.get().inbound).some(
    (entry) => entry.revoking !== true && entry.pairing !== null,
  );
  if (hasActivePairing) {
    if (
      !(await settlePairings(seams, state, undefined, t3LinkRevokeCliTimeoutMs))
    )
      failedRevocations = true;
  }

  const active = Object.values(state.get().inbound).filter(
    (entry) => entry.revoking !== true,
  ).length;

  return {
    answer,
    liveSources,
    active,
    revoked,
    settling,
    pendingRetries,
    failedRevocations,
  };
}

/** Independent bounded lease enforcement tick (root decision 0252):
 * returns immediately with zero `t3` or access-service calls when `inbound` is
 * empty and state is undamaged; otherwise checks committed local deadlines
 * first, refreshes surviving live leases (clamped `<= 210 s`), revokes expired,
 * withdrawn, generation-changed, or pending `revoking` entries concurrently
 * fail-closed, and turns off Lazurio's switch when the last inbound lease
 * closes with no remaining edges. */
export async function enforceT3LinkLeases(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
): Promise<T3LinkLeaseEnforceReport> {
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind === "missing")
    return {
      result: "idle",
      active: 0,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
    };
  const rpcs = lazyRpc(seams);
  const persist: Persist = (next) => writeT3LinksState(seams.home, next);
  try {
    if (recorded.kind === "damaged") {
      const role = t3LinkRole(machine);
      const closeRole = role.kind === "none" ? "both" : role.kind;
      const rpc = await rpcs.get();
      const closed =
        typeof rpc !== "string" &&
        (await close(seams, rpc, closeRole, t3LinkRevokeCliTimeoutMs));
      if (closed) await persist(emptyT3LinksState);
      return {
        result: closed ? "closed-damaged" : "close-failed",
        state: "damaged",
      };
    }
    const inboundEntries = Object.values(recorded.state.inbound);
    if (inboundEntries.length === 0)
      return {
        result: "idle",
        active: 0,
        revoked: 0,
        settling: [],
        pendingRetries: 0,
      };
    const service = accessServiceOf(machine);
    const hasGoverned =
      service !== null ||
      inboundEntries.some(
        (entry) => entry.leaseManaged === true || entry.revoking === true,
      );
    if (!hasGoverned)
      return {
        result: "idle",
        active: 0,
        revoked: 0,
        settling: [],
        pendingRetries: 0,
      };

    const state = stateUpdater(recorded.state, persist);
    const enforced = await applyLiveLeaseEnforcement(seams, machine, state);
    let switched: SwitchResult = "kept";
    const current = state.get();
    if (
      Object.keys(current.inbound).length === 0 &&
      enforced.liveSources.length === 0 &&
      current.enabledByLazurio &&
      Object.keys(current.links).length === 0 &&
      Object.keys(current.pending).length === 0
    ) {
      const on = await linkedEnvironmentsOn(seams.home);
      if (on === false) {
        await state.set({ ...current, enabledByLazurio: false });
      } else {
        const rpc = await rpcs.get();
        if (typeof rpc !== "string" && (await setSwitch(rpc, false))) {
          await state.set({ ...state.get(), enabledByLazurio: false });
          switched = "off";
        } else {
          switched = "failed";
        }
      }
    }
    return {
      result: "enforced",
      active: enforced.active,
      revoked: enforced.revoked,
      settling: enforced.settling,
      pendingRetries: enforced.pendingRetries,
      switch: switched,
    };
  } finally {
    await rpcs.close();
  }
}

/** Lock-free out-of-band lease enforcement fallback when `t3-links.lock` is
 * still held past `t3LinkEnforceLockTimeoutMs` by an in-flight target pairing
 * or settlement call. Reads the atomic on-disk `t3-links.json` snapshot, never
 * writes `t3-links.json` without the lock, and immediately revokes explicitly
 * recorded `pairingId` and `sessions` of every expired, `revoking`, withdrawn,
 * or generation-changed entry concurrently within bounded timeouts (`2 s` HTTP,
 * `5 s` CLI) without touching unrelated sources. */
export async function enforceT3LinkLeasesOutOfBand(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
): Promise<T3LinkLeaseEnforceReport> {
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind === "missing")
    return {
      result: "idle",
      active: 0,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
    };

  if (recorded.kind === "damaged") {
    const [pairings, sessions] = await Promise.all([
      localPairings(seams, t3LinkRevokeCliTimeoutMs),
      localSessions(seams, t3LinkRevokeCliTimeoutMs),
    ]);
    const pairingIds = (pairings ?? [])
      .filter((code) => code.label === lazurioCodeLabel)
      .map((code) => code.id);
    const linkSessionIds = (sessions ?? [])
      .filter(isLinkSession)
      .map((session) => session.sessionId);
    const [, remainingSessions] = await Promise.all([
      Promise.all(
        pairingIds.map((id) =>
          local(
            seams,
            ["auth", "pairing", "revoke", "--base-dir", base(seams), id],
            t3LinkRevokeCliTimeoutMs,
          ),
        ),
      ),
      revokeSessionsProgress(seams, linkSessionIds, t3LinkRevokeCliTimeoutMs),
    ]);
    return {
      result: "enforced-lock-busy",
      active: 0,
      revoked: linkSessionIds.length - remainingSessions.length,
      settling: [],
      pendingRetries: 1,
      switch: "kept",
    };
  }

  const inboundEntries = Object.entries(recorded.state.inbound);
  if (inboundEntries.length === 0)
    return {
      result: "idle",
      active: 0,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
    };

  const service = accessServiceOf(machine);
  const targetKind = expectedTargetKind(machine);
  const explicitNonTarget =
    machine !== null && machine !== undefined && targetKind === null;
  const hasGoverned =
    service !== null ||
    inboundEntries.some(
      ([, entry]) => entry.leaseManaged === true || entry.revoking === true,
    );
  if (!hasGoverned)
    return {
      result: "idle",
      active: 0,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
    };

  const revokeOutOfBandEntries = async (
    entries: readonly (readonly [string, Inbound])[],
  ): Promise<Readonly<{ revoked: number; failed: number }>> => {
    const pairingEntries = entries.filter(
      ([, entry]) => entry.pairing !== null,
    );
    const pairingIds = [
      ...new Set(
        pairingEntries
          .map(([, entry]) => entry.pairing?.pairingId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const hasUnindexedPairing = pairingEntries.some(
      ([, entry]) => entry.pairing?.pairingId === null,
    );
    const sessionIds = [
      ...new Set(entries.flatMap(([, entry]) => entry.sessions)),
    ];
    if (
      pairingIds.length === 0 &&
      !hasUnindexedPairing &&
      sessionIds.length === 0
    )
      return { revoked: 0, failed: 0 };

    // Step 1: revoke all explicitly recorded pairingIds (plus unindexed
    // `lazurio-link` codes only when the entry is the sole pairing holder) and
    // all explicitly recorded `entry.sessions` concurrently.
    let failedPairings = 0;
    const unindexedRevokeWork = async (): Promise<void> => {
      if (!hasUnindexedPairing) return;
      const active = await localPairings(seams, t3LinkRevokeCliTimeoutMs);
      if (active === undefined) {
        failedPairings += 1;
        return;
      }
      const recheck = await readT3LinksState(seams.home, seams.uid);
      if (recheck.kind !== "recorded") {
        failedPairings += 1;
        return;
      }
      const toRevoke = new Set<string>();
      const recheckEntries = Object.entries(recheck.state.inbound);
      for (const [name, originalEntry] of pairingEntries) {
        if (originalEntry.pairing?.pairingId !== null) continue;
        const latest = recheck.state.inbound[name];
        if (latest === undefined || latest.pairing === null) continue;
        if (latest.pairing.pairingId !== null) {
          if (active.some((code) => code.id === latest.pairing?.pairingId)) {
            toRevoke.add(latest.pairing.pairingId);
          }
          continue;
        }
        const soleUnindexedHolder = recheckEntries.every(
          ([otherName, otherEntry]) =>
            otherName === name || otherEntry.pairing === null,
        );
        if (!soleUnindexedHolder) continue;
        for (const code of active) {
          if (code.label === lazurioCodeLabel) toRevoke.add(code.id);
        }
      }
      if (toRevoke.size === 0) return;
      const results = await Promise.all(
        [...toRevoke].map((id) =>
          local(
            seams,
            ["auth", "pairing", "revoke", "--base-dir", base(seams), id],
            t3LinkRevokeCliTimeoutMs,
          ),
        ),
      );
      failedPairings += results.filter((res) => res === undefined).length;
    };

    const [pairingResults, , remainingSessions] = await Promise.all([
      Promise.all(
        pairingIds.map((id) =>
          local(
            seams,
            ["auth", "pairing", "revoke", "--base-dir", base(seams), id],
            t3LinkRevokeCliTimeoutMs,
          ),
        ),
      ),
      unindexedRevokeWork(),
      revokeSessionsProgress(seams, sessionIds, t3LinkRevokeCliTimeoutMs),
    ]);
    failedPairings += pairingResults.filter((res) => res === undefined).length;
    const remainingSet = new Set(remainingSessions);
    const alreadyRevoked = new Set(
      sessionIds.filter((id) => !remainingSet.has(id)),
    );
    let revokedCount = alreadyRevoked.size;
    let failedCount = failedPairings + remainingSessions.length;

    // Step 2: for any revoked entry that had an unsettled pairing (`pairing !==
    // null`), safely discover and revoke sessions created by that spent/in-flight
    // pairing without touching unrelated sources. Re-reading atomic on-disk
    // `t3-links.json` AFTER listing sessions guarantees that if another source
    // simultaneously settled this entry and started its own pairing, we revoke
    // only this entry's newly settled `recheckEntry.sessions` rather than
    // sweeping unowned sessions.
    if (pairingEntries.length > 0) {
      const [sessions, activePairings] = await Promise.all([
        localSessions(seams, t3LinkRevokeCliTimeoutMs),
        localPairings(seams, t3LinkRevokeCliTimeoutMs),
      ]);
      const recheck = await readT3LinksState(seams.home, seams.uid);
      const unsettledToRevoke = new Set<string>();

      if (recheck.kind !== "recorded") {
        failedCount += 1;
      } else {
        const activeIds =
          activePairings === undefined
            ? null
            : new Set(activePairings.map((code) => code.id));
        const allOwned = new Set<string>([
          ...Object.values(recorded.state.inbound).flatMap((e) => e.sessions),
          ...Object.values(recheck.state.inbound).flatMap((e) => e.sessions),
        ]);
        const recheckEntries = Object.entries(recheck.state.inbound);

        for (const [name, entry] of pairingEntries) {
          const recheckEntry = recheck.state.inbound[name];
          if (recheckEntry === undefined) continue;
          if (recheckEntry.pairing === null) {
            // Lock holder already settled this pairing on disk: revoke any
            // newly recorded sessions for this exact source immediately.
            for (const id of recheckEntry.sessions) {
              if (!alreadyRevoked.has(id)) unsettledToRevoke.add(id);
            }
            continue;
          }
          if (recheckEntry.pairing.issuedAt !== entry.pairing?.issuedAt) {
            for (const id of recheckEntry.sessions) {
              if (!alreadyRevoked.has(id)) unsettledToRevoke.add(id);
            }
            continue;
          }
          const solePairingHolder = recheckEntries.every(
            ([otherName, otherEntry]) =>
              otherName === name || otherEntry.pairing === null,
          );
          if (
            !solePairingHolder ||
            sessions === undefined ||
            activeIds === null
          ) {
            failedCount += 1;
            continue;
          }
          const spent =
            recheckEntry.pairing.pairingId !== null &&
            !activeIds.has(recheckEntry.pairing.pairingId);
          const expired =
            seams.now() - Date.parse(recheckEntry.pairing.issuedAt) >=
            pairingSettledAfterMs;
          if (spent || recheckEntry.pairing.pairingId === null || expired) {
            const before = new Set(recheckEntry.pairing.before);
            for (const session of sessions) {
              if (
                isLinkSession(session) &&
                !before.has(session.sessionId) &&
                !allOwned.has(session.sessionId) &&
                !alreadyRevoked.has(session.sessionId)
              ) {
                unsettledToRevoke.add(session.sessionId);
              }
            }
          }
        }
      }

      const freshIds = [...unsettledToRevoke];
      if (freshIds.length > 0) {
        const remainingFresh = await revokeSessionsProgress(
          seams,
          freshIds,
          t3LinkRevokeCliTimeoutMs,
        );
        revokedCount += freshIds.length - remainingFresh.length;
        failedCount += remainingFresh.length;
      }
    }

    return {
      revoked: revokedCount,
      failed: failedCount,
    };
  };

  // Phase A (BEFORE HTTP): immediately revoke already-expired, unmanaged,
  // skewed, `explicitNonTarget`, or `revoking: true` entries.
  const nowBeforeHttp = seams.now();
  const preRevokeEntries: (readonly [string, Inbound])[] = [];
  const surviving: [string, Inbound][] = [];
  for (const [name, entry] of inboundEntries) {
    const governed =
      service !== null ||
      entry.leaseManaged === true ||
      entry.revoking === true;
    if (!governed) continue;
    if (
      entry.revoking === true ||
      explicitNonTarget ||
      !isRecordedLeaseLocallyValid(entry, nowBeforeHttp)
    ) {
      preRevokeEntries.push([name, entry]);
      continue;
    }
    surviving.push([name, entry]);
  }

  let totalRevoked = 0;
  let totalTargetCount = preRevokeEntries.length;
  let totalFailures = 0;

  if (preRevokeEntries.length > 0) {
    const preOutcome = await revokeOutOfBandEntries(preRevokeEntries);
    totalRevoked += preOutcome.revoked;
    totalFailures += preOutcome.failed;
  }

  // Phase B & C: check `GET /v1/t3-link-sources` (`2 s` timeout) for any
  // surviving entries and immediately revoke withdrawn / 403 / kind-mismatched
  // / generation-changed / mid-HTTP-expired entries out-of-band as well.
  let remainingActive = surviving.length;
  if (surviving.length > 0) {
    const answer =
      service !== null && targetKind !== null
        ? await askT3LinkSources(
            service,
            seams.now,
            seams.accessServiceFetch,
            t3LinkAuthorityTimeoutMs,
          )
        : null;
    const nowAfterHttp = seams.now();
    const postRevokeEntries: (readonly [string, Inbound])[] = [];
    for (const [name, entry] of surviving) {
      if (!isRecordedLeaseLocallyValid(entry, nowAfterHttp)) {
        postRevokeEntries.push([name, entry]);
        continue;
      }
      if (service !== null && answer !== null) {
        if (answer.kind === "not-recognized") {
          postRevokeEntries.push([name, entry]);
          continue;
        }
        if (answer.kind === "answered") {
          if (answer.target.kind !== targetKind) {
            postRevokeEntries.push([name, entry]);
            continue;
          }
          const liveSource = answer.sources.find(
            (src) => src.sourceNodeName === name,
          );
          const liveUntil =
            liveSource === undefined ? null : utcInstant(liveSource.validUntil);
          if (
            liveSource === undefined ||
            liveUntil === null ||
            liveUntil <= nowAfterHttp ||
            !inboundIdentityMatches(entry, liveSource, answer.target)
          ) {
            postRevokeEntries.push([name, entry]);
          }
        }
      }
    }
    remainingActive = surviving.length - postRevokeEntries.length;
    totalTargetCount += postRevokeEntries.length;
    if (postRevokeEntries.length > 0) {
      const postOutcome = await revokeOutOfBandEntries(postRevokeEntries);
      totalRevoked += postOutcome.revoked;
      totalFailures += postOutcome.failed;
    }
  }

  return {
    result: "enforced-lock-busy",
    active: remainingActive,
    revoked: totalRevoked,
    settling: [],
    pendingRetries: totalTargetCount + totalFailures,
    switch: "kept",
  };
}

/** Bounded priority lease enforcement used by the 15-second live tick:
 * 1. Holds `t3-links-enforce.lock` so repeated/overlapping target pairing and
 *    settlement requests immediately yield (`busy`) instead of starving expiry
 *    enforcement.
 * 2. Waits at most `t3LinkEnforceLockTimeoutMs` (`2 s`) for `t3-links.lock` so
 *    the 15-second timer never stalls or skips ticks.
 * 3. If an already-in-flight slow target pairing/settlement still holds
 *    `t3-links.lock` past `2 s`, immediately revokes expired, `revoking`,
 *    withdrawn, or generation-changed sessions out-of-band (`<= 2 s` HTTP +
 *    `<= 5 s` concurrent CLI) without waiting on the lock, then attempts one
 *    brief follow-up lock check to persist state cleanup if the lock cleared. */
export async function enforceT3LinkLeasesBounded(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
  options?: Readonly<{
    lockTimeoutMs?: number;
    followUpLockTimeoutMs?: number;
  }>,
): Promise<T3LinkLeaseEnforceReport | Readonly<{ result: "busy" }>> {
  const lockTimeoutMs = options?.lockTimeoutMs ?? t3LinkEnforceLockTimeoutMs;
  const followUpLockTimeoutMs = options?.followUpLockTimeoutMs ?? 250;
  return withT3LinksEnforcePriorityLock(
    seams.home,
    async () => {
      const locked = await withT3LinksLock(
        seams.home,
        () => enforceT3LinkLeases(seams, machine),
        { timeoutMs: lockTimeoutMs },
      );
      if (locked.result !== "busy") return locked;

      const outOfBand = await enforceT3LinkLeasesOutOfBand(seams, machine);
      if (outOfBand.result === "idle") return outOfBand;

      // If the slow target operation released `t3-links.lock` while out-of-band
      // revocation ran, persist state cleanup immediately (while still holding
      // `t3-links-enforce.lock` so no queued pairing call can cut ahead).
      const followUp = await withT3LinksLock(
        seams.home,
        () => enforceT3LinkLeases(seams, machine),
        { timeoutMs: followUpLockTimeoutMs },
      );
      if (followUp.result !== "busy") return followUp;
      return outOfBand;
    },
    { timeoutMs: lockTimeoutMs },
  );
}

// ---- Closing ------------------------------------------------------------------

/** Whether something of Lazurio's may be open, or may still open, without a
 * state that says so: the switch on, or on the target a session of a linked
 * T3 Code or a code of Lazurio's still out, which could open one later. */
async function mayBeOpen(
  seams: T3LinkSeams,
  role: "source" | "target" | "both",
) {
  if ((await linkedEnvironmentsOn(seams.home)) !== false) return true;
  if (role === "source") return false;
  const [sessions, codes] = await Promise.all([
    localSessions(seams, t3LinkRevokeCliTimeoutMs),
    localPairings(seams, t3LinkRevokeCliTimeoutMs),
  ]);
  return (
    sessions === undefined ||
    codes === undefined ||
    sessions.some(isLinkSession) ||
    codes.some((code) => code.label === lazurioCodeLabel)
  );
}

/** Fails closed before a state of ownership is replaced: everything the old
 * state may have opened, or may still open, is closed. On the target first
 * every code of Lazurio's still out is revoked, so none can open a session
 * nobody owns once the switch is on again; then the switch goes off and
 * every session of a linked T3 Code is revoked. On the source the switch
 * goes off. True only when all of it is done. */
async function close(
  seams: T3LinkSeams,
  rpc: T3Rpc,
  role: "source" | "target" | "both",
  timeoutMs = t3LinkRevokeCliTimeoutMs,
) {
  if (role === "target" || role === "both") {
    const codes = await localPairings(seams, timeoutMs);
    if (codes === undefined) return false;
    const lazurioCodes = codes.filter((c) => c.label === lazurioCodeLabel);
    if (lazurioCodes.length > 0) {
      const revokedCodes = await Promise.all(
        lazurioCodes.map((code) =>
          local(
            seams,
            ["auth", "pairing", "revoke", "--base-dir", base(seams), code.id],
            timeoutMs,
          ),
        ),
      );
      if (revokedCodes.some((res) => res === undefined)) return false;
    }
  }
  if (
    (await linkedEnvironmentsOn(seams.home)) !== false &&
    !(await setSwitch(rpc, false))
  )
    return false;
  if (role === "source") return true;
  const sessions = await localSessions(seams, timeoutMs);
  return (
    sessions !== undefined &&
    (await revokeSessions(
      seams,
      sessions.filter(isLinkSession).map((session) => session.sessionId),
      timeoutMs,
    ))
  );
}

// ---- One look -----------------------------------------------------------------

/** One look at the links of this Machine, from its own handover. */
export async function syncT3Links(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
): Promise<T3LinksReport> {
  const role = t3LinkRole(machine);
  if (role.kind === "none") {
    const rpcs = lazyRpc(seams);
    const persist: Persist = (state) => writeT3LinksState(seams.home, state);
    try {
      const pre = await runUnderStateLock(
        seams,
        async (): Promise<
          | Readonly<{ kind: "done"; report: T3LinksReport }>
          | Readonly<{ kind: "reconcile"; state: T3LinksState }>
        > => {
          const recorded = await readT3LinksState(seams.home, seams.uid);
          // Nothing recorded (or recorded empty with switch not Lazurio's):
          // return immediately without spawning `t3` or opening RPC.
          if (recorded.kind === "missing")
            return { kind: "done", report: { role: "none" } };
          if (
            recorded.kind === "recorded" &&
            !recorded.state.enabledByLazurio &&
            Object.keys(recorded.state.links).length === 0 &&
            Object.keys(recorded.state.inbound).length === 0
          ) {
            const now = seams.now();
            const unexpiredPending = Object.fromEntries(
              Object.entries(recorded.state.pending).filter(
                ([, since]) => now - Date.parse(since) < pendingSettledAfterMs,
              ),
            );
            const pendingChanged =
              Object.keys(unexpiredPending).length !==
              Object.keys(recorded.state.pending).length;
            if (
              pendingChanged ||
              Object.keys(recorded.state.attempts).length > 0 ||
              recorded.state.targetsRetry !== undefined
            ) {
              await persist(
                Object.keys(unexpiredPending).length === 0
                  ? emptyT3LinksState
                  : {
                      ...emptyT3LinksState,
                      pending: unexpiredPending,
                    },
              );
            }
            return { kind: "done", report: { role: "none" } };
          }
          if (recorded.kind === "damaged") {
            const rpc = await rpcs.get();
            const closed =
              typeof rpc !== "string" &&
              (await close(seams, rpc, "both", t3LinkRevokeCliTimeoutMs));
            if (closed) await persist(emptyT3LinksState);
            return {
              kind: "done",
              report: {
                role: "none",
                result: closed ? "closed" : "close-failed",
                state: "damaged",
              },
            };
          }
          return { kind: "reconcile", state: recorded.state };
        },
      );
      if (pre.kind === "done") return pre.report;

      // Transition from Work or Team into a non-participating role (e.g.
      // `services`) with recorded links, pending pairings, inbound sessions, or
      // Lazurio-owned switch: reconcile fail-closed so nothing remains live.
      const rpc = await rpcs.get();
      if (typeof rpc === "string")
        return { role: "none", result: "server-down" };
      let unlinked: readonly string[] = [];
      if (
        Object.keys(pre.state.links).length > 0 ||
        Object.keys(pre.state.pending).length > 0 ||
        Object.keys(pre.state.attempts).length > 0
      ) {
        const sourceRes = await reconcileSource(
          seams,
          rpc,
          [],
          pre.state,
          true,
        );
        unlinked = sourceRes.report.unlinked;
      }
      return await runUnderStateLock(seams, async () => {
        const fresh = await readT3LinksState(seams.home, seams.uid);
        const targetInitial =
          fresh.kind === "recorded" ? fresh.state : pre.state;
        const targetRes = await reconcileTarget(
          seams,
          rpc,
          [],
          targetInitial,
          persist,
          false,
        );
        let switched: SwitchResult = targetRes.report.switch;
        const finalState = targetRes.state;
        if (finalState.enabledByLazurio) {
          const on = await linkedEnvironmentsOn(seams.home);
          if (on !== false) {
            switched = (await setSwitch(rpc, false)) ? "off" : "failed";
          } else if (switched === "unknown") {
            switched = "kept";
          }
        }
        if (
          Object.keys(finalState.links).length === 0 &&
          Object.keys(finalState.inbound).length === 0 &&
          switched !== "failed"
        ) {
          // Keep any unexpired uncertain outbound `pending` pairings until they
          // settle so a `Work -> services -> Work` transition before expiry
          // preserves the duplicate-pairing guard.
          const now = seams.now();
          const unexpiredPending = Object.fromEntries(
            Object.entries(finalState.pending).filter(
              ([, since]) => now - Date.parse(since) < pendingSettledAfterMs,
            ),
          );
          await persist(
            Object.keys(unexpiredPending).length === 0
              ? emptyT3LinksState
              : {
                  ...emptyT3LinksState,
                  pending: unexpiredPending,
                },
          );
        }
        return {
          role: "none" as const,
          result: "synced" as const,
          switch: switched,
          revoked: targetRes.report.revoked,
          settling: targetRes.report.settling,
          unlinked,
        };
      });
    } finally {
      await rpcs.close();
    }
  }
  const service = accessServiceOf(machine);
  if (service !== null && machine !== null && machine !== undefined) {
    return syncT3LinksWithAccessService(seams, machine, service);
  }
  const edges =
    role.kind === "source"
      ? role.targets.length
      : role.kind === "target"
        ? role.sources.length
        : role.sources.length + role.targets.length;
  const rpcs = lazyRpc(seams);
  const persist: Persist = (state) => writeT3LinksState(seams.home, state);
  try {
    const initialized = await runUnderStateLock(
      seams,
      async (): Promise<
        | Readonly<{ kind: "done"; report: T3LinksReport }>
        | Readonly<{ kind: "ready"; state: T3LinksState }>
      > => {
        const recorded = await readT3LinksState(seams.home, seams.uid);
        // Nothing to do and, by a recorded state, nothing of Lazurio's to
        // undo: T3 Code is not asked. Only a recorded state says so; a missing
        // one is looked at first, below.
        if (
          edges === 0 &&
          recorded.kind === "recorded" &&
          !recorded.state.enabledByLazurio &&
          Object.keys(recorded.state.links).length === 0 &&
          Object.keys(recorded.state.pending).length === 0 &&
          Object.keys(recorded.state.inbound).length === 0
        )
          return { kind: "done", report: { role: role.kind, result: "idle" } };
        if (recorded.kind === "recorded")
          return { kind: "ready", state: recorded.state };
        if (
          recorded.kind === "missing" &&
          !(await mayBeOpen(seams, role.kind))
        ) {
          // Shown to be closed: an empty state from here on, so the next looks
          // without an edge are idle without asking T3 Code again.
          await persist(emptyT3LinksState);
          if (edges === 0)
            return {
              kind: "done",
              report: { role: role.kind, result: "idle" },
            };
          return { kind: "ready", state: emptyT3LinksState };
        }
        // Missing while something may be open, or damaged: fail closed. The
        // new state is written only once everything is closed.
        const rpc = await rpcs.get();
        const closed =
          typeof rpc !== "string" &&
          (await close(seams, rpc, role.kind, t3LinkRevokeCliTimeoutMs));
        if (closed) await persist(emptyT3LinksState);
        return {
          kind: "done",
          report: {
            role: role.kind,
            result: closed ? "closed" : "close-failed",
            state: recorded.kind,
          },
        };
      },
    );
    if (initialized.kind === "done") return initialized.report;
    const rpc = await rpcs.get();
    if (typeof rpc === "string")
      return { role: role.kind, result: "server-down" };
    if (role.kind === "source") {
      return (
        await reconcileSource(seams, rpc, role.targets, initialized.state)
      ).report;
    }
    if (role.kind === "target") {
      // If a Work Environment previously had outbound Work -> Team links that
      // were later removed (dropping it back to target-only), unlink any
      // stale outbound links first while preserving inbound state.
      if (
        Object.keys(initialized.state.links).length > 0 ||
        Object.keys(initialized.state.pending).length > 0
      ) {
        await reconcileSource(
          seams,
          rpc,
          [],
          initialized.state,
          role.sources.length > 0,
        );
      }
      return await runUnderStateLock(seams, async () => {
        const fresh = await readT3LinksState(seams.home, seams.uid);
        const targetStateInput =
          fresh.kind === "recorded" ? fresh.state : initialized.state;
        return (
          await reconcileTarget(
            seams,
            rpc,
            role.sources,
            targetStateInput,
            persist,
          )
        ).report;
      });
    }
    const targetRes = await runUnderStateLock(seams, async () => {
      const fresh = await readT3LinksState(seams.home, seams.uid);
      const targetStateInput =
        fresh.kind === "recorded" ? fresh.state : initialized.state;
      return reconcileTarget(
        seams,
        rpc,
        role.sources,
        targetStateInput,
        persist,
        role.targets.length > 0,
      );
    });
    const sourceRes = await reconcileSource(
      seams,
      rpc,
      role.targets,
      targetRes.state,
      role.sources.length > 0,
    );
    const mergedSwitch: SwitchResult =
      targetRes.report.switch === "failed" ||
      sourceRes.report.switch === "failed"
        ? "failed"
        : targetRes.report.switch === "on" || sourceRes.report.switch === "on"
          ? "on"
          : sourceRes.report.switch;
    return {
      role: "both",
      result: "synced",
      switch: mergedSwitch,
      sources: targetRes.report.sources,
      revoked: targetRes.report.revoked,
      settling: targetRes.report.settling,
      links: sourceRes.report.links,
      unlinked: sourceRes.report.unlinked,
    };
  } finally {
    await rpcs.close();
  }
}

/** `syncT3Links` when `access_service` is declared: `GET /v1/t3-link-sources`
 * is the sole inbound authorization authority on Work and Team targets (never
 * falling back to static handover peers), and `GET /v1/targets` drives live
 * outbound discovery on Personal and Work sources with transient-outage
 * preservation and fast recovery backoff.
 *
 * Outbound `askTargets`, RPC, and slow SSH `pairAndLink` work always runs
 * OUTSIDE `t3-links.lock` (serialized by `t3-links-source.lock`), while
 * target-side lease enforcement and brief state commits acquire `t3-links.lock`
 * only momentarily so concurrent 15-second lease enforcement is never starved. */
async function syncT3LinksWithAccessService(
  seams: T3LinkSeams,
  machine: MachineBinding,
  service: NonNullable<ReturnType<typeof accessServiceOf>>,
): Promise<T3LinksReport> {
  const persist: Persist = (next) => writeT3LinksState(seams.home, next);
  const rpcs = lazyRpc(seams);
  const targetKind = expectedTargetKind(machine);
  const isPersonalSource = machine.kind === "personal-vm";
  const canHaveOutbound = isPersonalSource || targetKind === "work";

  try {
    // Step 1 (OUTSIDE `t3-links.lock`): fetch live outbound targets.
    const targetsAnswer = canHaveOutbound
      ? await askTargets(service, seams.now, seams.accessServiceFetch)
      : null;

    const targetsTransientFailure =
      targetsAnswer !== null &&
      targetsAnswer.kind !== "answered" &&
      targetsAnswer.kind !== "not-recognized";
    const resolvedOutboundFromAnswer: readonly T3LinkTarget[] | null =
      targetsAnswer === null
        ? []
        : targetsAnswer.kind === "answered"
          ? liveTargetsForSource(machine, targetsAnswer.targets)
          : targetsAnswer.kind === "not-recognized"
            ? []
            : null;

    // Step 2 (briefly INSIDE `t3-links.lock`): initialize/close state, record
    // `targetsRetry`, and enforce any existing target inbound leases strictly
    // serialized with `enforceT3LinkLeases` / `issueLinkPairing` / `settleLinkPairing`.
    const targetPhase = await runUnderStateLock(
      seams,
      async (): Promise<
        | Readonly<{ kind: "done"; report: T3LinksReport }>
        | Readonly<{
            kind: "ready";
            state: T3LinksState;
            enforced: LiveLeaseEnforcementResult | null;
          }>
      > => {
        const recorded = await readT3LinksState(seams.home, seams.uid);
        const initialRoleKind: "source" | "target" | "both" = isPersonalSource
          ? "source"
          : targetKind === "work" &&
              ((resolvedOutboundFromAnswer !== null &&
                resolvedOutboundFromAnswer.length > 0) ||
                (recorded.kind === "recorded" &&
                  (Object.keys(recorded.state.links).length > 0 ||
                    Object.keys(recorded.state.pending).length > 0)))
            ? "both"
            : "target";

        let state: T3LinksState;
        if (recorded.kind === "recorded") {
          state = recorded.state;
        } else if (
          recorded.kind === "missing" &&
          !(await mayBeOpen(seams, initialRoleKind))
        ) {
          state = emptyT3LinksState;
          await persist(state);
        } else {
          const rpc = await rpcs.get();
          const closed =
            typeof rpc !== "string" &&
            (await close(
              seams,
              rpc,
              initialRoleKind,
              t3LinkRevokeCliTimeoutMs,
            ));
          if (closed) await persist(emptyT3LinksState);
          return {
            kind: "done",
            report: {
              role: initialRoleKind,
              result: closed ? "closed" : "close-failed",
              state: recorded.kind,
            },
          };
        }

        if (targetsTransientFailure) {
          const nextRetry: TargetsRetry = {
            at: iso(seams.now()),
            count: (state.targetsRetry?.count ?? 0) + 1,
          };
          state = { ...state, targetsRetry: nextRetry };
          await persist(state);
        } else if (state.targetsRetry !== undefined) {
          state = withoutTargetsRetry(state);
          await persist(state);
        }

        let enforced: LiveLeaseEnforcementResult | null = null;
        if (targetKind !== null && Object.keys(state.inbound).length > 0) {
          const updater = stateUpdater(state, persist);
          enforced = await applyLiveLeaseEnforcement(seams, machine, updater);
          state = updater.get();
        }
        return { kind: "ready", state, enforced };
      },
    );
    if (targetPhase.kind === "done") return targetPhase.report;

    let state = targetPhase.state;
    const enforced = targetPhase.enforced;

    // Step 3 (OUTSIDE `t3-links.lock`): if we are a target and `applyLiveLeaseEnforcement`
    // did not need an HTTP call (empty `inbound` or all entries already expired
    // in Step A), query `GET /v1/t3-link-sources` once with `2 s` timeout to
    // reconcile target switch state for authorized sources.
    const sourcesAnswer: T3LinkSourcesAnswer | null =
      enforced !== null && enforced.answer !== null
        ? enforced.answer
        : targetKind !== null
          ? await askT3LinkSources(
              service,
              seams.now,
              seams.accessServiceFetch,
              t3LinkAuthorityTimeoutMs,
            )
          : null;

    const liveInboundSources =
      sourcesAnswer !== null &&
      sourcesAnswer.kind === "answered" &&
      targetKind !== null &&
      sourcesAnswer.target.kind === targetKind
        ? sourcesAnswer.sources.map((src) => src.sourceNodeName).sort()
        : [];

    const outboundTargets: readonly T3LinkTarget[] =
      resolvedOutboundFromAnswer !== null
        ? resolvedOutboundFromAnswer
        : preservedSourceTargets(machine, state);

    const roleKind: "source" | "target" | "both" = isPersonalSource
      ? "source"
      : targetKind === "work" && outboundTargets.length > 0
        ? "both"
        : "target";

    const hasOutboundWork =
      outboundTargets.length > 0 ||
      Object.keys(state.links).length > 0 ||
      Object.keys(state.pending).length > 0;
    const hasInboundWork =
      liveInboundSources.length > 0 ||
      Object.keys(state.inbound).length > 0 ||
      (enforced !== null &&
        (enforced.revoked > 0 ||
          enforced.settling.length > 0 ||
          enforced.failedRevocations));

    if (!hasOutboundWork && !hasInboundWork && !state.enabledByLazurio) {
      return { role: roleKind, result: "idle" };
    }

    const rpc = await rpcs.get();
    if (typeof rpc === "string")
      return { role: roleKind, result: "server-down" };

    if (roleKind === "source") {
      return (await reconcileSource(seams, rpc, outboundTargets, state)).report;
    }

    // Target (`Work` or `Team`) switch reconciliation + optional Work -> Team source.
    const activeInboundCount = Object.values(state.inbound).filter(
      (entry) => entry.revoking !== true,
    ).length;
    const targetNeedsSwitch =
      liveInboundSources.length > 0 || activeInboundCount > 0;
    const sourceNeedsSwitch =
      outboundTargets.length > 0 ||
      Object.keys(state.links).length > 0 ||
      Object.keys(state.pending).length > 0;

    const on = await linkedEnvironmentsOn(seams.home);
    let targetSwitch: SwitchResult = on === null ? "unknown" : "kept";
    if (targetNeedsSwitch && on === false) {
      const committed = await runUnderStateLock(seams, async () => {
        const fresh = await readT3LinksState(seams.home, seams.uid);
        if (fresh.kind !== "recorded") return null;
        const next = { ...fresh.state, enabledByLazurio: true };
        await persist(next);
        return next;
      });
      if (committed !== null) state = committed;
      targetSwitch = (await setSwitch(rpc, true)) ? "on" : "failed";
    }

    const effectiveSources =
      sourcesAnswer !== null &&
      sourcesAnswer.kind === "answered" &&
      sourcesAnswer.target.kind === targetKind
        ? liveInboundSources
        : Object.entries(state.inbound)
            .filter(([, entry]) => entry.revoking !== true)
            .map(([name]) => name)
            .sort();
    const targetRevoked: number | "failed" =
      enforced === null
        ? 0
        : enforced.failedRevocations
          ? "failed"
          : enforced.revoked;
    const targetSettling: readonly string[] =
      enforced === null ? [] : enforced.settling;

    if (roleKind === "target") {
      // Unlink stale outbound links OUTSIDE `t3-links.lock` if a Work
      // Environment dropped back to target-only.
      if (
        Object.keys(state.links).length > 0 ||
        Object.keys(state.pending).length > 0 ||
        Object.keys(state.attempts).length > 0
      ) {
        const cleaned = await reconcileSource(seams, rpc, [], state, true);
        state = cleaned.state;
      }
      if (!targetNeedsSwitch) {
        await runUnderStateLock(seams, async () => {
          const fresh = await readT3LinksState(seams.home, seams.uid);
          if (
            fresh.kind === "recorded" &&
            fresh.state.enabledByLazurio &&
            Object.keys(fresh.state.inbound).length === 0 &&
            Object.keys(fresh.state.links).length === 0 &&
            Object.keys(fresh.state.pending).length === 0
          ) {
            const currentOn = await linkedEnvironmentsOn(seams.home);
            if (currentOn === false) {
              await persist({ ...fresh.state, enabledByLazurio: false });
            } else if (await setSwitch(rpc, false)) {
              await persist({ ...fresh.state, enabledByLazurio: false });
              targetSwitch = "off";
            } else {
              targetSwitch = "failed";
            }
          }
        });
      }
      return {
        role: "target",
        result: "synced",
        switch: targetSwitch,
        sources: effectiveSources,
        revoked: targetRevoked,
        settling: targetSettling,
      };
    }

    // Dual-role Work Environment (`both`): slow outbound `Work -> Team`
    // reconciliation runs OUTSIDE `t3-links.lock` with atomic outbound-only
    // state commits so concurrent 15-second `enforceLiveT3LinkLeases` ticks
    // never wait on slow SSH targets and never have their `inbound` updates
    // clobbered.
    const sourceRes = await reconcileSource(
      seams,
      rpc,
      outboundTargets,
      state,
      targetNeedsSwitch,
    );
    const mergedSwitch: SwitchResult =
      targetSwitch === "failed" || sourceRes.report.switch === "failed"
        ? "failed"
        : targetSwitch === "on" || sourceRes.report.switch === "on"
          ? "on"
          : sourceRes.report.switch;
    if (!targetNeedsSwitch && !sourceNeedsSwitch && mergedSwitch !== "failed") {
      await runUnderStateLock(seams, async () => {
        const fresh = await readT3LinksState(seams.home, seams.uid);
        if (
          fresh.kind === "recorded" &&
          fresh.state.enabledByLazurio &&
          Object.keys(fresh.state.inbound).length === 0 &&
          Object.keys(fresh.state.links).length === 0 &&
          Object.keys(fresh.state.pending).length === 0
        ) {
          await persist({ ...fresh.state, enabledByLazurio: false });
        }
      });
    }
    return {
      role: "both",
      result: "synced",
      switch: mergedSwitch,
      sources: effectiveSources,
      revoked: targetRevoked,
      settling: targetSettling,
      links: sourceRes.report.links,
      unlinked: sourceRes.report.unlinked,
    };
  } finally {
    await rpcs.close();
  }
}

// ---- The target's half of a pairing ----------------------------------------

export type PairingAnswer =
  | Readonly<{ kind: "issued"; id: string; credential: string }>
  | Readonly<{
      kind: "refused";
      reason:
        | "not-a-target"
        | "not-a-source"
        | "source-not-authorized"
        | "authority-unavailable"
        | "state-unusable"
        | "server-down"
        | "switch-failed"
        | "close-failed"
        | "busy"
        | "pairing-failed";
    }>;

/** The target's state for one of its commands, or why there is none: a
 * damaged one is refused, a missing one closes what may be open first. */
async function targetState(
  seams: T3LinkSeams,
  rpc: T3Rpc,
): Promise<T3LinksState | "state-unusable" | "close-failed"> {
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind === "damaged") return "state-unusable";
  if (recorded.kind === "recorded") return recorded.state;
  if (
    (await mayBeOpen(seams, "target")) &&
    !(await close(seams, rpc, "target", t3LinkRevokeCliTimeoutMs))
  )
    return "close-failed";
  await writeT3LinksState(seams.home, emptyT3LinksState);
  return emptyT3LinksState;
}

/** Fail-closed concurrent cleanup when a pre-pair check refuses a source that
 * still has recorded sessions or pairings in `state.inbound`. */
async function revokeOnPrePairRefusal(
  seams: T3LinkSeams,
  source: string,
  revokeAll: boolean,
): Promise<void> {
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind !== "recorded") return;
  const names = revokeAll
    ? Object.keys(recorded.state.inbound)
    : source in recorded.state.inbound
      ? [source]
      : [];
  if (names.length === 0) return;
  const state = stateUpdater(recorded.state, (next) =>
    writeT3LinksState(seams.home, next),
  );
  await revokeInboundEntries(seams, state, names);
}

/** On the target: a one-time code for the inbound source `source`, issued
 * only while authorized (by live `GET /v1/t3-link-sources` when `access_service`
 * is declared, never falling back to static handover peers; or by the handover
 * on legacy Environments without `access_service`) and while no other source's
 * code is out. The source, its lease identity/deadline, the time and existing
 * sessions are recorded, and the switch is on, before the code exists. */
export async function issueLinkPairing(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
  source: string,
): Promise<PairingAnswer> {
  const role = t3LinkRole(machine);
  if (role.kind !== "target" && role.kind !== "both")
    return { kind: "refused", reason: "not-a-target" };
  const service = accessServiceOf(machine);
  let liveLease: Readonly<{
    source: T3LinkSource;
    target: T3LinkSourceTarget;
    validUntil: string;
  }> | null = null;

  if (service !== null) {
    const targetKind = expectedTargetKind(machine);
    if (targetKind === null) return { kind: "refused", reason: "not-a-target" };
    const answer = await askT3LinkSources(
      service,
      seams.now,
      seams.accessServiceFetch,
      t3LinkAuthorityTimeoutMs,
    );
    if (answer.kind === "unavailable" || answer.kind === "unreachable")
      return { kind: "refused", reason: "authority-unavailable" };
    if (answer.kind === "not-recognized") {
      await revokeOnPrePairRefusal(seams, source, true);
      return { kind: "refused", reason: "source-not-authorized" };
    }
    if (answer.kind === "malformed") {
      await revokeOnPrePairRefusal(seams, source, false);
      return { kind: "refused", reason: "source-not-authorized" };
    }
    if (answer.target.kind !== targetKind) {
      await revokeOnPrePairRefusal(seams, source, true);
      return { kind: "refused", reason: "source-not-authorized" };
    }
    const now = seams.now();
    const matched = answer.sources.find((src) => src.sourceNodeName === source);
    const matchedUntil =
      matched === undefined ? null : utcInstant(matched.validUntil);
    const matchedClamped =
      matched === undefined
        ? null
        : clampT3LinkValidUntil(matched.validUntil, now);
    const matchedClampedMs =
      matchedClamped === null ? null : utcInstant(matchedClamped);
    if (
      matched === undefined ||
      matchedUntil === null ||
      matchedUntil <= now ||
      matchedClamped === null ||
      matchedClampedMs === null ||
      matchedClampedMs <= now
    ) {
      await revokeOnPrePairRefusal(seams, source, false);
      return { kind: "refused", reason: "source-not-authorized" };
    }
    liveLease = {
      source: matched,
      target: answer.target,
      validUntil: matchedClamped,
    };
  } else if (!role.sources.includes(source)) {
    return { kind: "refused", reason: "not-a-source" };
  }

  const rpcs = lazyRpc(seams);
  let state: ReturnType<typeof stateUpdater>;
  try {
    const rpc = await rpcs.get();
    if (typeof rpc === "string")
      return { kind: "refused", reason: "server-down" };
    const found = await targetState(seams, rpc);
    if (typeof found === "string") return { kind: "refused", reason: found };
    state = stateUpdater(found, (next) => writeT3LinksState(seams.home, next));

    const ensurePriorEntryValidOrRevoked = async (
      checkNow: number,
    ): Promise<PairingAnswer | null> => {
      if (liveLease === null) return null;
      const prior = state.get().inbound[source];
      const priorNeedsRevocation =
        prior !== undefined &&
        (prior.revoking === true ||
          ((prior.sessions.length > 0 || prior.pairing !== null) &&
            (!isRecordedLeaseLocallyValid(prior, checkNow) ||
              !inboundIdentityMatches(
                prior,
                liveLease.source,
                liveLease.target,
              ))));
      if (!priorNeedsRevocation) return null;
      const outcome = await revokeInboundEntry(seams, state, source);
      if (!outcome.removed) {
        return {
          kind: "refused",
          reason: outcome.failed ? "pairing-failed" : "busy",
        };
      }
      return null;
    };

    const initialRefusal = await ensurePriorEntryValidOrRevoked(seams.now());
    if (initialRefusal !== null) return initialRefusal;

    // This source's own code still out is revoked: a new one replaces it.
    const own = state.get().inbound[source]?.pairing;
    if (own?.pairingId)
      await local(
        seams,
        ["auth", "pairing", "revoke", "--base-dir", base(seams), own.pairingId],
        t3LinkRevokeCliTimeoutMs,
      );
    if (
      !(await settlePairings(seams, state, undefined, t3LinkRevokeCliTimeoutMs))
    )
      return { kind: "refused", reason: "busy" };
    // No code while another is out, Lazurio's or one the person issued, to
    // keep the window in which another session could be counted narrow.
    const active = await localPairings(seams, t3LinkRevokeCliTimeoutMs);
    if (
      active === undefined ||
      active.length > 0 ||
      Object.values(state.get().inbound).some((entry) => entry.pairing !== null)
    )
      return { kind: "refused", reason: "busy" };
    const sessions = await localSessions(seams, t3LinkRevokeCliTimeoutMs);
    const on = await linkedEnvironmentsOn(seams.home);
    if (sessions === undefined || on === null)
      return { kind: "refused", reason: "switch-failed" };

    // Re-check the existing entry's committed local deadline immediately
    // before carrying its sessions into a new lease so a session that expired
    // during `pairing revoke`, `settlePairings`, `localPairings`,
    // `localSessions`, or `linkedEnvironmentsOn` is revoked first and never
    // revived under a fresh `validUntil`.
    let now = seams.now();
    const hadPrior = state.get().inbound[source] !== undefined;
    const preCarryRefusal = await ensurePriorEntryValidOrRevoked(now);
    if (preCarryRefusal !== null) return preCarryRefusal;
    if (hadPrior && state.get().inbound[source] === undefined) {
      now = seams.now();
    }
    const existing = state.get().inbound[source];
    const baseEntry = {
      sessions:
        existing !== undefined && existing.revoking !== true
          ? existing.sessions
          : [],
      pairing: {
        pairingId: null,
        issuedAt: iso(now),
        before: sessions
          .filter(isLinkSession)
          .map((session) => session.sessionId),
      },
    };
    let nextEntry: Inbound = baseEntry;
    if (liveLease !== null) {
      const clampedMs = utcInstant(liveLease.validUntil);
      if (
        clampedMs === null ||
        clampedMs <= now ||
        clampedMs > now + t3LinkLeaseMaxTtlMs
      ) {
        if (state.get().inbound[source] !== undefined) {
          await revokeInboundEntry(seams, state, source);
        }
        return { kind: "refused", reason: "source-not-authorized" };
      }
      nextEntry = inboundEntryWithLease(
        baseEntry,
        liveLease.source,
        liveLease.target,
        liveLease.validUntil,
      );
    }
    await state.set({
      ...state.get(),
      enabledByLazurio: state.get().enabledByLazurio || !on,
      inbound: {
        ...state.get().inbound,
        [source]: nextEntry,
      },
    });
    if (!on && !(await setSwitch(rpc, true)))
      return { kind: "refused", reason: "switch-failed" };
  } finally {
    await rpcs.close();
  }
  if (liveLease !== null) {
    const preCreateEntry = state.get().inbound[source];
    if (
      preCreateEntry !== undefined &&
      !isRecordedLeaseLocallyValid(preCreateEntry, seams.now())
    ) {
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [source]: { ...preCreateEntry, pairing: null, revoking: true },
        },
      });
      await revokeInboundEntry(seams, state, source);
      return { kind: "refused", reason: "source-not-authorized" };
    }
  }
  const issued = await local(
    seams,
    [
      "auth",
      "pairing",
      "create",
      "--base-dir",
      base(seams),
      "--ttl",
      pairingTtl,
      "--label",
      lazurioCodeLabel,
      "--json",
    ],
    t3LinkRevokeCliTimeoutMs,
  );
  const pairing =
    issued === undefined ? undefined : parsePairing(issued.stdout);
  if (pairing === undefined) {
    if (liveLease !== null) {
      const failedEntry = state.get().inbound[source];
      if (
        failedEntry !== undefined &&
        !isRecordedLeaseLocallyValid(failedEntry, seams.now())
      ) {
        await revokeInboundEntry(seams, state, source);
      }
    }
    return { kind: "refused", reason: "pairing-failed" };
  }
  const entry = state.get().inbound[source] as Inbound;
  const persistedEntry: Inbound = {
    ...entry,
    pairing: { ...(entry.pairing as IssuedPairing), pairingId: pairing.id },
  };
  await state.set({
    ...state.get(),
    inbound: {
      ...state.get().inbound,
      [source]: persistedEntry,
    },
  });

  if (service !== null && liveLease !== null) {
    const targetKind = expectedTargetKind(machine);

    const abortIssuedPairing = async (
      reason: "source-not-authorized" | "authority-unavailable",
      revokeAll: boolean,
    ): Promise<PairingAnswer> => {
      const revokedCode =
        (await local(
          seams,
          ["auth", "pairing", "revoke", "--base-dir", base(seams), pairing.id],
          t3LinkRevokeCliTimeoutMs,
        )) !== undefined;
      const latest = state.get().inbound[source];
      if (reason === "authority-unavailable") {
        if (latest !== undefined) {
          if (revokedCode) {
            await state.set({
              ...state.get(),
              inbound:
                latest.sessions.length === 0
                  ? without(state.get().inbound, source)
                  : {
                      ...state.get().inbound,
                      [source]: { ...latest, pairing: null },
                    },
            });
          } else if (latest.sessions.length === 0) {
            await state.set({
              ...state.get(),
              inbound: {
                ...state.get().inbound,
                [source]: { ...latest, revoking: true },
              },
            });
          }
        }
        return { kind: "refused", reason: "authority-unavailable" };
      }

      if (latest !== undefined) {
        await state.set({
          ...state.get(),
          inbound: {
            ...state.get().inbound,
            [source]: {
              ...latest,
              ...(revokedCode ? { pairing: null } : {}),
              revoking: true,
            },
          },
        });
      }
      if (revokeAll) {
        await revokeOnPrePairRefusal(seams, source, true);
      } else {
        await revokeInboundEntry(seams, state, source);
      }
      return { kind: "refused", reason: "source-not-authorized" };
    };

    // Re-check the committed local deadline BEFORE calling the authority so an
    // in-flight pairing whose lease expired while `auth pairing create` ran is
    // revoked immediately and NEVER revived by a fresh `200 OK` answer.
    if (
      targetKind === null ||
      !isRecordedLeaseLocallyValid(persistedEntry, seams.now())
    ) {
      return abortIssuedPairing("source-not-authorized", false);
    }

    // Re-verify live authority (`2 s` timeout) BEFORE returning the credential
    // so a lease withdrawn, `403`, kind-mismatched, or generation-changed while
    // `auth pairing create` was in flight cannot escape an out-of-band pass.
    const recheckAnswer = await askT3LinkSources(
      service,
      seams.now,
      seams.accessServiceFetch,
      t3LinkAuthorityTimeoutMs,
    );
    const nowAfterRecheck = seams.now();

    if (!isRecordedLeaseLocallyValid(persistedEntry, nowAfterRecheck)) {
      return abortIssuedPairing("source-not-authorized", false);
    }
    if (
      recheckAnswer.kind === "unavailable" ||
      recheckAnswer.kind === "unreachable"
    ) {
      return abortIssuedPairing("authority-unavailable", false);
    }
    if (recheckAnswer.kind === "not-recognized") {
      return abortIssuedPairing("source-not-authorized", true);
    }
    if (recheckAnswer.kind === "malformed") {
      return abortIssuedPairing("source-not-authorized", false);
    }
    if (recheckAnswer.target.kind !== targetKind) {
      return abortIssuedPairing("source-not-authorized", true);
    }
    const recheckSource = recheckAnswer.sources.find(
      (src) => src.sourceNodeName === source,
    );
    const recheckUntil =
      recheckSource === undefined ? null : utcInstant(recheckSource.validUntil);
    const recheckClamped =
      recheckSource === undefined
        ? null
        : clampT3LinkValidUntil(recheckSource.validUntil, nowAfterRecheck);
    const recheckClampedMs =
      recheckClamped === null ? null : utcInstant(recheckClamped);
    if (
      recheckSource === undefined ||
      recheckUntil === null ||
      recheckUntil <= nowAfterRecheck ||
      recheckClamped === null ||
      recheckClampedMs === null ||
      recheckClampedMs <= nowAfterRecheck ||
      !inboundIdentityMatches(
        persistedEntry,
        recheckSource,
        recheckAnswer.target,
      )
    ) {
      return abortIssuedPairing("source-not-authorized", false);
    }
    const committedUntilMs = utcInstant(persistedEntry.validUntil);
    if (committedUntilMs !== null && recheckClampedMs < committedUntilMs) {
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [source]: { ...persistedEntry, validUntil: recheckClamped },
        },
      });
    }
  }
  return { kind: "issued", ...pairing };
}

/** On the target, right after a source's link attempt: its code settled at
 * once rather than at the next look. When `access_service` is declared,
 * checks committed local deadlines before and after querying the live lease
 * and revokes fail-closed if the lease expired, was withdrawn, or
 * generation-changed during the pairing window. */
export async function settleLinkPairing(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
  source: string,
): Promise<"settled" | "pending" | "refused"> {
  const role = t3LinkRole(machine);
  if (role.kind !== "target" && role.kind !== "both") return "refused";
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind !== "recorded") return "refused";
  const state = stateUpdater(recorded.state, (next) =>
    writeT3LinksState(seams.home, next),
  );

  const service = accessServiceOf(machine);
  if (service === null) {
    if (!(await settlePairings(seams, state, source, t3LinkRevokeCliTimeoutMs)))
      return "refused";
    return state.get().inbound[source]?.pairing ? "pending" : "settled";
  }

  const targetKind = expectedTargetKind(machine);
  const preEntry = state.get().inbound[source];
  if (targetKind === null || preEntry === undefined) return "refused";

  // Persist `revoking: true` BEFORE `settlePairings` if the committed local
  // deadline has already expired (or entry is unmanaged/skewed) so even a
  // failing `settlePairings` leaves durable pending revocation for the next
  // 15-second tick.
  if (
    preEntry.revoking !== true &&
    !isRecordedLeaseLocallyValid(preEntry, seams.now())
  ) {
    await state.set({
      ...state.get(),
      inbound: {
        ...state.get().inbound,
        [source]: { ...preEntry, revoking: true },
      },
    });
  }

  if (!(await settlePairings(seams, state, source, t3LinkRevokeCliTimeoutMs))) {
    const latest = state.get().inbound[source];
    if (
      latest !== undefined &&
      latest.revoking !== true &&
      !isRecordedLeaseLocallyValid(latest, seams.now())
    ) {
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [source]: { ...latest, revoking: true },
        },
      });
    }
    return "refused";
  }

  const entry = state.get().inbound[source];
  if (entry === undefined) return "refused";

  const failClosedRevoke = async (): Promise<"refused"> => {
    await revokeInboundEntry(seams, state, source);
    return "refused";
  };

  // Check committed local deadline BEFORE calling `askT3LinkSources` so an
  // expired lease is never revived by a fresh `200 OK` authority answer.
  if (
    entry.revoking === true ||
    !isRecordedLeaseLocallyValid(entry, seams.now())
  )
    return failClosedRevoke();

  const answer = await askT3LinkSources(
    service,
    seams.now,
    seams.accessServiceFetch,
    t3LinkAuthorityTimeoutMs,
  );
  const nowAfterHttp = seams.now();

  // Re-check committed local deadline AFTER `askT3LinkSources` returns in case
  // the deadline expired during the HTTP round-trip.
  if (!isRecordedLeaseLocallyValid(entry, nowAfterHttp))
    return failClosedRevoke();

  if (answer.kind === "not-recognized") return failClosedRevoke();
  if (answer.kind === "answered") {
    if (answer.target.kind !== targetKind) return failClosedRevoke();
    const liveSource = answer.sources.find(
      (src) => src.sourceNodeName === source,
    );
    const liveUntil =
      liveSource === undefined ? null : utcInstant(liveSource.validUntil);
    if (
      liveSource === undefined ||
      liveUntil === null ||
      liveUntil <= nowAfterHttp ||
      !inboundIdentityMatches(entry, liveSource, answer.target)
    )
      return failClosedRevoke();
    const clamped = clampT3LinkValidUntil(liveSource.validUntil, nowAfterHttp);
    const clampedMs = clamped === null ? null : utcInstant(clamped);
    if (clamped === null || clampedMs === null || clampedMs <= nowAfterHttp)
      return failClosedRevoke();
    if (clamped !== entry.validUntil) {
      await state.set({
        ...state.get(),
        inbound: {
          ...state.get().inbound,
          [source]: { ...entry, validUntil: clamped },
        },
      });
    }
    return state.get().inbound[source]?.pairing ? "pending" : "settled";
  }

  // `unavailable` (503), `unreachable`, or `malformed`: never extend
  // `validUntil`; local validity at `nowAfterHttp` was already verified above.
  return state.get().inbound[source]?.pairing ? "pending" : "settled";
}

// ---- Fast-path source link health check & 15s tick -------------------------

/** Per-loop in-memory state for the 60-second loopback source link health probe
 * driven by the 15-second lease tick. */
export type T3LinkLeaseTickerState = {
  lastSourceHealthCheckAt: number | null;
};

export function createT3LinkLeaseTickerState(): T3LinkLeaseTickerState {
  return { lastSourceHealthCheckAt: null };
}

/** True when at least one recorded Lazurio outbound link is eligible for a
 * loopback health probe (neither currently `pending` nor waiting inside an
 * unelapsed `attempts` backoff). */
export function hasEligibleRecordedT3LinkForHealthCheck(
  state: T3LinksState,
  now: number,
): boolean {
  for (const name of Object.keys(state.links)) {
    if (state.pending[name] !== undefined) continue;
    const attempt = state.attempts[name];
    if (
      attempt !== undefined &&
      now - Date.parse(attempt.at) < retryDelayMs(attempt)
    )
      continue;
    return true;
  }
  return false;
}

/** Pure check of `peerLinks.list` against recorded source `state.links`:
 * true when any recorded Lazurio link (ignoring targets in `pending` or inside
 * an unelapsed `attempts` backoff) is missing from T3 Code, expired, or
 * reporting a non-null `lastError`. A link replaced by the person is ignored. */
export function hasUnhealthyRecordedT3Link(
  state: T3LinksState,
  listed: readonly LinkSummary[],
  now: number,
): boolean {
  for (const [name, recordedLink] of Object.entries(state.links)) {
    if (state.pending[name] !== undefined) continue;
    const attempt = state.attempts[name];
    if (
      attempt !== undefined &&
      now - Date.parse(attempt.at) < retryDelayMs(attempt)
    )
      continue;
    const origin = t3LinkOrigin(name);
    if (origin === null) continue;
    const found = listed.find((link) => link.urls.includes(origin));
    if (found === undefined) return true;
    if (
      isRecorded(found, recordedLink) &&
      (found.status === "expired" || found.lastError !== null)
    )
      return true;
  }
  return false;
}

export type SourceT3LinkRecoveryProbe = Readonly<{
  healthProbed: boolean;
  syncReason: "transient-recovery" | "unhealthy-link" | null;
}>;

/** Evaluates whether the 15-second fast path should trigger a source sync:
 * immediately when a transient retry backoff has elapsed, or via a lightweight
 * 60-second loopback `peerLinks.list` check when recorded links exist (zero
 * SSH, zero `t3-links.lock`, zero RPC when `links` is empty or ineligible). */
export async function probeSourceT3LinkRecovery(
  state: T3LinksState,
  now: number,
  tickerState: T3LinkLeaseTickerState,
  openRpc: () => Promise<OpenT3Rpc | undefined>,
): Promise<SourceT3LinkRecoveryProbe> {
  if (hasDueTransientT3LinkRecovery(state, now)) {
    return { healthProbed: false, syncReason: "transient-recovery" };
  }
  if (
    !hasEligibleRecordedT3LinkForHealthCheck(state, now) ||
    (tickerState.lastSourceHealthCheckAt !== null &&
      now - tickerState.lastSourceHealthCheckAt < t3LinkSourceHealthEveryMs)
  ) {
    return { healthProbed: false, syncReason: null };
  }
  const opener = await openRpc();
  if (opener === undefined) {
    return { healthProbed: false, syncReason: null };
  }
  tickerState.lastSourceHealthCheckAt = now;
  const rpc = await opener();
  if (typeof rpc === "string") {
    return { healthProbed: true, syncReason: null };
  }
  try {
    const listing = await rpc.request("peerLinks.list", {});
    const listed = listing.ok ? parseLinkList(listing.value) : undefined;
    if (
      listed !== undefined &&
      hasUnhealthyRecordedT3Link(state, listed, now)
    ) {
      return { healthProbed: true, syncReason: "unhealthy-link" };
    }
    return { healthProbed: true, syncReason: null };
  } finally {
    await rpc.close();
  }
}

export type T3LinkLeaseTickReport = Readonly<{
  enforced: T3LinkLeaseEnforceReport | Readonly<{ result: "busy" }> | null;
  healthProbed: boolean;
  syncReason: "transient-recovery" | "unhealthy-link" | null;
  synced: T3LinksReport | Readonly<{ result: "busy" }> | null;
}>;

/** One deterministic 15-second tick: enforces inbound target leases (and
 * damaged state), then prompts source reconciliation whenever either a
 * transient backoff has elapsed or the 60-second loopback health probe detects
 * a missing, expired, or failing recorded link. */
export async function tickT3LinkLeases(
  seams: T3LinkSeams,
  machine: MachineBinding | null | undefined,
  options?: Readonly<{
    tickerState?: T3LinkLeaseTickerState;
    enforce?: () => Promise<
      T3LinkLeaseEnforceReport | Readonly<{ result: "busy" }>
    >;
    sync?: () => Promise<T3LinksReport | Readonly<{ result: "busy" }>>;
  }>,
): Promise<T3LinkLeaseTickReport> {
  const tickerState = options?.tickerState ?? createT3LinkLeaseTickerState();
  const recorded = await readT3LinksState(seams.home, seams.uid);
  if (recorded.kind === "missing") {
    return {
      enforced: null,
      healthProbed: false,
      syncReason: null,
      synced: null,
    };
  }

  let enforced: T3LinkLeaseEnforceReport | Readonly<{ result: "busy" }> | null =
    null;
  if (
    recorded.kind === "damaged" ||
    Object.keys(recorded.state.inbound).length > 0
  ) {
    enforced = await (
      options?.enforce ?? (() => enforceT3LinkLeases(seams, machine))
    )();
  }

  if (recorded.kind !== "recorded") {
    return { enforced, healthProbed: false, syncReason: null, synced: null };
  }

  const probe = await probeSourceT3LinkRecovery(
    recorded.state,
    seams.now(),
    tickerState,
    async () => seams.rpc,
  );

  let synced: T3LinksReport | Readonly<{ result: "busy" }> | null = null;
  if (probe.syncReason !== null) {
    tickerState.lastSourceHealthCheckAt = seams.now();
    synced = await (options?.sync ?? (() => syncT3Links(seams, machine)))();
  }

  return {
    enforced,
    healthProbed: probe.healthProbed,
    syncReason: probe.syncReason,
    synced,
  };
}

// ---- Lock and loop ------------------------------------------------------------

async function withNamedLock<T>(
  path: string,
  work: () => Promise<T>,
  timeoutMs = 15_000,
): Promise<T | Readonly<{ result: "busy" }>> {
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

/** `work` under the fast state-file and target-side lock (`t3-links.lock`):
 * held only by `enforceT3LinkLeases`, `issueLinkPairing`, `settleLinkPairing`,
 * and brief atomic state commits inside `syncT3Links`, never across slow
 * outbound source sync (`askTargets`, RPC, or SSH). */
export async function withT3LinksLock<T>(
  home: string,
  work: () => Promise<T>,
  options?: Readonly<{ timeoutMs?: number }>,
): Promise<T | Readonly<{ result: "busy" }>> {
  return withNamedLock(t3LinksLockPath(home), work, options?.timeoutMs);
}

/** `work` under the outbound source sync lock (`t3-links-source.lock`):
 * serializes full `syncLiveT3Links` runs so concurrent syncs never race on
 * outbound pairing, without ever blocking `t3-links.lock` target enforcement. */
export async function withT3LinksSourceLock<T>(
  home: string,
  work: () => Promise<T>,
  options?: Readonly<{ timeoutMs?: number }>,
): Promise<T | Readonly<{ result: "busy" }>> {
  return withNamedLock(t3LinksSourceLockPath(home), work, options?.timeoutMs);
}

/** Non-blocking probe of `t3-links-enforce.lock`: true while bounded 15-second
 * lease enforcement is actively running or waiting for `t3-links.lock`. */
async function isT3LinksEnforcePriorityActive(home: string): Promise<boolean> {
  const path = t3LinksEnforceLockPath(home);
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const lock = await acquireFileLock(path, { timeoutMs: 0 });
    await lock.release();
    return false;
  } catch (error) {
    return error instanceof FileLockError && error.reason === "busy";
  }
}

/** Priority lock held only by bounded lease enforcement (`t3-links-enforce.lock`),
 * causing overlapping target pairing/settlement calls to yield immediately as
 * `busy` instead of starving expiry revocation. */
export async function withT3LinksEnforcePriorityLock<T>(
  home: string,
  work: () => Promise<T>,
  options?: Readonly<{ timeoutMs?: number }>,
): Promise<T | Readonly<{ result: "busy" }>> {
  return withNamedLock(
    t3LinksEnforceLockPath(home),
    work,
    options?.timeoutMs ?? t3LinkEnforceLockTimeoutMs,
  );
}

const enforcePriorityYielded = Symbol("enforcePriorityYielded");

/** `work` under `t3-links.lock` for target pairing/settlement (`t3-link-pair`
 * and `t3-link-settle`): checks `t3-links-enforce.lock` non-blockingly both
 * before and immediately after acquiring `t3-links.lock`, releasing and
 * returning `busy` if lease enforcement is waiting so repeated/overlapping
 * target requests can never starve expiry revocation (zero deadlock: never
 * waits on `t3-links-enforce.lock`). */
export async function withT3LinksTargetOperationLock<T>(
  home: string,
  work: () => Promise<T>,
  options?: Readonly<{ timeoutMs?: number }>,
): Promise<T | Readonly<{ result: "busy" }>> {
  if (await isT3LinksEnforcePriorityActive(home)) return { result: "busy" };
  const result = await withT3LinksLock(
    home,
    async () => {
      if (await isT3LinksEnforcePriorityActive(home))
        return enforcePriorityYielded;
      return work();
    },
    options,
  );
  if (result === enforcePriorityYielded) return { result: "busy" };
  return result;
}

/** The live loop of the links: every tick reads the handover again, so an
 * edge added or removed takes effect at the next tick; one tick at a time,
 * never awaited and never a reason for its caller to fail. Returns its
 * stop. */
export function runT3Links(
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
  once();
  const handle = timer.setInterval(once, timer.everyMs);
  return () => {
    stopped = true;
    timer.clearInterval(handle);
  };
}
