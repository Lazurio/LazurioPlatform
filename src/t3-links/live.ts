import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { join } from "node:path";
import type { MachineBinding } from "../folder/machine-binding";
import { machineBinding } from "../machine/binding";
import {
  type MachineContextSource,
  productionMachineContextSource,
  readMachineContext,
} from "../machine/context";
import { resolveOnPath, runTool } from "../tools/status";
import {
  createT3LinkLeaseTickerState,
  enforceT3LinkLeasesBounded,
  issueLinkPairing,
  type PairingAnswer,
  probeSourceT3LinkRecovery,
  readT3LinksState,
  settleLinkPairing,
  syncT3Links,
  type T3LinkLeaseEnforceReport,
  type T3LinkLeaseTickerState,
  type T3LinkSeams,
  T3LinksLockBusyError,
  type T3LinksReport,
  t3LinkRevokeCliTimeoutMs,
  withT3LinksLock,
  withT3LinksSourceLock,
  withT3LinksTargetOperationLock,
} from "./links";
import { type OpenT3Rpc, openChatT3Rpc } from "./rpc";

// What the links of `links.ts` take from this Environment outside tests: its
// live handover, the user's `t3` and its running Chat's RPC.

/** The user's `t3`: on PATH, else `~/.local/bin/t3`, where T3 Code's
 * installer links it. */
export async function userT3(
  home: string,
  path: string | undefined,
): Promise<string | undefined> {
  const found = await resolveOnPath("t3", path, process.platform);
  if (found !== undefined) return found;
  const linked = join(home, ".local", "bin", "t3");
  try {
    await access(linked, constants.X_OK);
    return linked;
  } catch {
    return undefined;
  }
}

async function liveSeams(
  home: string,
  uid: number | undefined,
  machine: MachineBinding | null,
  options?: Readonly<{
    now?: () => number;
    includeStateLock?: boolean;
    boundedRpc?: boolean;
  }>,
): Promise<T3LinkSeams | undefined> {
  const path = process.env.PATH;
  const t3 = await userT3(home, path);
  if (t3 === undefined) return undefined;
  const env = { HOME: home, ...(path ? { PATH: path } : {}) };
  const rpcTimeoutOptions =
    options?.boundedRpc === true
      ? {
          cliTimeoutMs: t3LinkRevokeCliTimeoutMs,
          openTimeoutMs: t3LinkRevokeCliTimeoutMs,
          requestTimeoutMs: t3LinkRevokeCliTimeoutMs,
        }
      : {};
  return {
    run: runTool,
    now: options?.now ?? Date.now,
    home,
    uid,
    path,
    t3,
    node: machine?.network?.headscaleHostname ?? null,
    rpc: openChatT3Rpc({
      home,
      uid,
      t3,
      run: runTool,
      env,
      ...rpcTimeoutOptions,
    }),
    ...(options?.includeStateLock === true
      ? {
          withStateLock: <T>(work: () => Promise<T>) =>
            withT3LinksLock(home, work),
        }
      : {}),
  };
}

const liveMachine = async (source: MachineContextSource) => {
  const observed = await readMachineContext(source);
  return machineBinding(observed.context, observed.digest);
};

const sourceHealthTickerByHome = new Map<string, T3LinkLeaseTickerState>();
const backgroundSourceRecoveryByHome = new Map<string, Promise<void>>();

function tickerStateForHome(home: string): T3LinkLeaseTickerState {
  let state = sourceHealthTickerByHome.get(home);
  if (state === undefined) {
    state = createT3LinkLeaseTickerState();
    sourceHealthTickerByHome.set(home, state);
  }
  return state;
}

/** One look at this Environment's links serialized by `t3-links-source.lock`,
 * from the live handover; `t3-missing` without the user's `t3`. Slow outbound
 * discovery, RPC, and SSH run OUTSIDE `t3-links.lock` while target lease
 * enforcement and brief state commits acquire `t3-links.lock` only momentarily. */
export async function syncLiveT3Links(
  home: string,
  uid: number | undefined,
  source: MachineContextSource = productionMachineContextSource,
): Promise<T3LinksReport | Readonly<{ result: "busy" | "t3-missing" }>> {
  const machine = await liveMachine(source);
  const seams = await liveSeams(home, uid, machine, { includeStateLock: true });
  if (seams === undefined) return { result: "t3-missing" };
  return withT3LinksSourceLock(home, async () => {
    try {
      return await syncT3Links(seams, machine);
    } catch (error) {
      if (error instanceof T3LinksLockBusyError) return { result: "busy" };
      throw error;
    }
  });
}

/** The target's half of a pairing, yielding immediately to active lease
 * enforcement (`t3-links-enforce.lock`) so sustained requests cannot starve
 * expiry revocation. */
export async function issueLiveLinkPairing(
  home: string,
  uid: number | undefined,
  sourceNode: string,
  source: MachineContextSource = productionMachineContextSource,
): Promise<PairingAnswer | Readonly<{ result: "busy" | "t3-missing" }>> {
  const machine = await liveMachine(source);
  const seams = await liveSeams(home, uid, machine, { boundedRpc: true });
  if (seams === undefined) return { result: "t3-missing" };
  return withT3LinksTargetOperationLock(home, () =>
    issueLinkPairing(seams, machine, sourceNode),
  );
}

/** The target's settling of a source's code, yielding immediately to active
 * lease enforcement (`t3-links-enforce.lock`). */
export async function settleLiveLinkPairing(
  home: string,
  uid: number | undefined,
  sourceNode: string,
  source: MachineContextSource = productionMachineContextSource,
): Promise<
  | "settled"
  | "pending"
  | "refused"
  | Readonly<{ result: "busy" | "t3-missing" }>
> {
  const machine = await liveMachine(source);
  const seams = await liveSeams(home, uid, machine, { boundedRpc: true });
  if (seams === undefined) return { result: "t3-missing" };
  return withT3LinksTargetOperationLock(home, () =>
    settleLinkPairing(seams, machine, sourceNode),
  );
}

/** Independent bounded lease enforcement (`enforceT3LinkLeasesBounded`):
 * holds `t3-links-enforce.lock` so overlapping target pairing/settlement calls
 * yield immediately, waits at most `2 s` for `t3-links.lock` (never stalling
 * the 15-second timer or blocked by slow outbound source sync holding
 * `t3-links-source.lock`), and falls back immediately to lock-free out-of-band
 * revocation if an in-flight pairing/settlement still holds `t3-links.lock`.
 * Fast-paths immediately with zero `t3` or access-service calls when state is
 * absent or `inbound` is empty. If the handover cannot be read while inbound
 * leases exist, enforces their committed local deadlines fail-closed
 * (`machine = null`). */
export async function enforceLiveT3LinkLeases(
  home: string,
  uid: number | undefined,
  source: MachineContextSource = productionMachineContextSource,
): Promise<
  T3LinkLeaseEnforceReport | Readonly<{ result: "busy" | "t3-missing" }>
> {
  const peek = await readT3LinksState(home, uid);
  if (
    peek.kind === "missing" ||
    (peek.kind === "recorded" && Object.keys(peek.state.inbound).length === 0)
  ) {
    return {
      result: "idle",
      active: 0,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
    };
  }
  const machine = await liveMachine(source).catch(() => null);
  const seams = await liveSeams(home, uid, machine, { boundedRpc: true });
  if (seams === undefined) return { result: "t3-missing" };
  return enforceT3LinkLeasesBounded(seams, machine);
}

async function boundedLoopbackRpc(
  home: string,
  uid: number | undefined,
): Promise<OpenT3Rpc | undefined> {
  const path = process.env.PATH;
  const t3 = await userT3(home, path);
  if (t3 === undefined) return undefined;
  const env = { HOME: home, ...(path ? { PATH: path } : {}) };
  return openChatT3Rpc({
    home,
    uid,
    t3,
    run: runTool,
    env,
    cliTimeoutMs: t3LinkRevokeCliTimeoutMs,
    openTimeoutMs: t3LinkRevokeCliTimeoutMs,
    requestTimeoutMs: t3LinkRevokeCliTimeoutMs,
  });
}

/** One bounded 15-second tick for Launchpad: enforces target inbound leases
 * (including damaged state and pending revocations) under `t3-links.lock`, and
 * prompts source reconciliation whenever a transient outage backoff has
 * elapsed or the 60-second loopback `peerLinks.list` health probe detects a
 * missing, expired, or failing recorded link. */
export async function tickLiveT3LinkLeases(
  home: string,
  uid: number | undefined,
  source: MachineContextSource = productionMachineContextSource,
  now: () => number = Date.now,
  options?: Readonly<{
    backgroundSourceRecovery?: boolean;
    tickerState?: T3LinkLeaseTickerState;
  }>,
): Promise<void> {
  const recorded = await readT3LinksState(home, uid);
  if (recorded.kind === "missing") return;
  if (
    recorded.kind === "damaged" ||
    Object.keys(recorded.state.inbound).length > 0
  ) {
    await enforceLiveT3LinkLeases(home, uid, source);
  }
  if (recorded.kind !== "recorded") return;

  const tickerState = options?.tickerState ?? tickerStateForHome(home);
  const runSourceRecovery = async () => {
    const fresh = await readT3LinksState(home, uid);
    if (fresh.kind !== "recorded") return;
    const probe = await probeSourceT3LinkRecovery(
      fresh.state,
      now(),
      tickerState,
      () => boundedLoopbackRpc(home, uid),
    );
    if (probe.syncReason !== null) {
      tickerState.lastSourceHealthCheckAt = now();
      await syncLiveT3Links(home, uid, source);
    }
  };

  if (options?.backgroundSourceRecovery === true) {
    if (backgroundSourceRecoveryByHome.has(home)) return;
    const task = runSourceRecovery()
      .catch(() => undefined)
      .finally(() => {
        backgroundSourceRecoveryByHome.delete(home);
      });
    backgroundSourceRecoveryByHome.set(home, task);
    return;
  }
  await runSourceRecovery();
}
