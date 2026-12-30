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
  enforceT3LinkLeasesBounded,
  issueLinkPairing,
  type PairingAnswer,
  readT3LinksState,
  settleLinkPairing,
  shouldSyncT3LinkSource,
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
import { openChatT3Rpc } from "./rpc";

// What the links of `links.ts` take from this Environment outside tests: its
// live handover, the user's `t3` and its running Chat's RPC.

/** The user's `t3`: on PATH, else `~/.local/bin/t3`, where T3 Code's
 * installer links it. */
export async function userT3(
  home: string,
  path: string | undefined,
): Promise<string | undefined> {
  const found = await resolveOnPath("t3", path);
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
    now: Date.now,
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
  };
}

const liveMachine = async (source: MachineContextSource) => {
  const observed = await readMachineContext(source);
  return machineBinding(observed.context, observed.digest);
};

const live = {
  machine: liveMachine,
  seams: liveSeams,
  tickers: new Map<string, T3LinkLeaseTickerState>(),
};

/** One look at this Environment's links serialized by `t3-links-source.lock`,
 * from the live handover; `t3-missing` without the user's `t3`. Slow outbound
 * discovery, RPC, and SSH run OUTSIDE `t3-links.lock` while target lease
 * enforcement and brief state commits acquire `t3-links.lock` only momentarily. */
export async function syncLiveT3Links(
  home: string,
  uid: number | undefined,
  source: MachineContextSource = productionMachineContextSource,
  runtime = live,
): Promise<T3LinksReport | Readonly<{ result: "busy" | "t3-missing" }>> {
  const machine = await runtime.machine(source);
  const seams = await runtime.seams(home, uid, machine);
  if (seams === undefined) return { result: "t3-missing" };
  return withT3LinksSourceLock(home, async () => {
    try {
      return await syncT3Links(
        {
          ...seams,
          withStateLock: (work) => withT3LinksLock(home, work),
        },
        machine,
      );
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
  runtime = live,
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
  const machine = await runtime.machine(source).catch(() => null);
  const seams = await runtime.seams(home, uid, machine, { boundedRpc: true });
  if (seams === undefined) return { result: "t3-missing" };
  return enforceT3LinkLeasesBounded(seams, machine);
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
    runtime?: typeof live;
  }>,
): Promise<void> {
  const runtime = options?.runtime ?? live;
  const recorded = await readT3LinksState(home, uid);
  if (recorded.kind === "missing") return;
  if (
    recorded.kind === "damaged" ||
    Object.keys(recorded.state.inbound).length > 0
  ) {
    await enforceLiveT3LinkLeases(home, uid, source, runtime);
  }
  if (recorded.kind !== "recorded") return;

  // One clock and one outstanding source recovery per home. Never suppress
  // inbound enforcement above while a slow outbound recovery is still running.
  let tickerState = runtime.tickers.get(home);
  if (!tickerState) {
    tickerState = { lastSourceHealthCheckAt: null };
    runtime.tickers.set(home, tickerState);
  }
  const runSourceRecovery = async () => {
    const fresh = await readT3LinksState(home, uid);
    if (fresh.kind !== "recorded") return;
    const due = await shouldSyncT3LinkSource(
      fresh.state,
      now(),
      tickerState,
      async () =>
        (await runtime.seams(home, uid, null, { boundedRpc: true }))?.rpc,
    );
    if (due) {
      tickerState.lastSourceHealthCheckAt = now();
      await syncLiveT3Links(home, uid, source, runtime);
    }
  };

  if (options?.backgroundSourceRecovery === true) {
    if (tickerState.backgroundSourceRecovery) return;
    tickerState.backgroundSourceRecovery = runSourceRecovery()
      .catch(() => undefined)
      .finally(() => {
        delete tickerState.backgroundSourceRecovery;
      });
    return;
  }
  await runSourceRecovery();
}
