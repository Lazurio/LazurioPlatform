import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { chatPairingPath } from "../src/launchpad/chat";
import {
  checkLeaseAtHelper,
  computeNativeChatPairingTtlSeconds,
  enforceNativeChatLeases,
  enforceNativeChatStartup,
  inventoryLegacyChatSessions,
  isNativeLeaseSessionSubject,
  isValidNativeChatLeaseCheckUrl,
  maxEffectiveNativeChatLeaseMs,
  maxEffectiveNativeChatLeaseSeconds,
  maxNativeChatLeaseMs,
  maxNativeChatSessionMs,
  mintNativeChatPairing,
  type NativeChatGrant,
  type NativeChatIssuanceEvent,
  type NativeChatLeaseRecord,
  type NativeChatPairingSeams,
  NativeChatStartupEnforceError,
  nativeChatCliRevokeTimeoutMs,
  nativeChatEnforcementBudgetSeconds,
  nativeChatHelperTimeoutMs,
  nativeChatLeaseEnforceEveryMs,
  nativeChatLeasesStatePath,
  nativeChatPairingLabel,
  nativeChatPairingPath,
  nativeChatRevokedTombstoneTtlMs,
  nativeChatRevokePath,
  nativeLeaseSessionSubject,
  pairingSubjectMatchesLease,
  parseNativeChatLeasesState,
  parseNativeChatPairingBody,
  parseT3PairingList,
  parseT3PairingOutput,
  pruneRevokedLeases,
  readLeaseCheckAnswer,
  readNativeChatLeasesState,
  resolveNativeChatLeaseCheckUrl,
  revokeNativeChatLeases,
  runNativeChatLeaseEnforcer,
  writeNativeChatLeasesState,
} from "../src/launchpad/native-chat-pairing";
import { startLaunchpad } from "../src/launchpad/server";
import { MachineUsageError, parseMachineArguments } from "../src/machine/cli";
import { acquireFileLock } from "../src/platform/flock";
import type { ToolsEnvironment } from "../src/tools/overview";
import type { ToolRunner } from "../src/tools/status";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";

// Dedicated native chat pairing and target-enforced five-minute revocation
// over explicit `leaseId`, `--session-expires-at`, and `lease-extend`
// (decisions 0157, 0214 and 0252). Every fixture is synthetic.

const uid = process.getuid?.();
const directories: string[] = [];
const stops: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

const leaseA = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const leaseB = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const leaseShort = "lease_0123456789"; // exact 16-char minimum
const subjectAlice = "11111111-1111-4111-8111-111111111111";
const subjectBob = "22222222-2222-4222-8222-222222222222";
const subjectCarol = "55555555-5555-4555-8555-555555555555";
const orgExample = "33333333-3333-4333-8333-333333333333";
const orgGithubId = "987654321";
const helperUrl = "http://127.0.0.1:4182/native-chat/lease";
const startMs = Date.parse("2026-12-07T12:00:00.000Z");
const second = 1_000;
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const iso = (ms: number) => new Date(ms).toISOString();

type FakeSession = {
  sessionId: string;
  subject: string;
  client: { label: string };
  issuedAt: string;
  expiresAt: string;
};

type FakePairing = {
  id: string;
  credential: string;
  label: string;
  leaseId: string | null;
  pairingTtlSeconds: number;
  sessionExpiresAt: string | null;
  expiresAt: string;
};

async function createFakeWorld(options?: {
  nativeLeaseBinding?: boolean;
  nativeLeaseExtend?: boolean;
  nativeLeaseAuthorization?: boolean;
  operatorPairing?: boolean;
}) {
  const home = await mkdtemp(join(tmpdir(), "lazurio-native-chat-"));
  directories.push(home);
  const binDir = join(home, "bin");
  await mkdir(binDir, { recursive: true });
  const fakeBin = join(binDir, "t3");
  await writeFile(fakeBin, "#!/bin/sh\nexit 0\n");
  await chmod(fakeBin, 0o755);

  const state = {
    home,
    now: startMs,
    nativeLeaseBinding: options?.nativeLeaseBinding ?? true,
    nativeLeaseExtend: options?.nativeLeaseExtend ?? true,
    nativeLeaseAuthorization: options?.nativeLeaseAuthorization ?? false,
    capabilitiesVersion: 1 as unknown,
    operatorPairing: options?.operatorPairing ?? true,
    sessions: [
      {
        sessionId: "browser-sess-1",
        subject: "one-time-token",
        client: { label: "Lazurio · alice" },
        issuedAt: iso(startMs - 10 * minute),
        expiresAt: iso(startMs + 2 * day),
      },
      {
        sessionId: "peerlink-sess-1",
        subject: "mcp-client",
        client: { label: "PeerLink · personal" },
        issuedAt: iso(startMs - 5 * minute),
        expiresAt: iso(startMs + 10 * day),
      },
    ] as FakeSession[],
    pairings: new Map<string, FakePairing>(),
    commands: [] as (readonly string[])[],
    commandTimeouts: [] as Readonly<{
      command: readonly string[];
      timeoutMs: number;
    }>[],
    revokedSessionIds: [] as string[],
    revokedPairingIds: [] as string[],
    leaseExtendCalls: [] as Readonly<{
      leaseId: string;
      expiresAt: string;
      extended: number;
    }>[],
    pairingListFails: false,
    pairingListIncludesSubject: false,
    pairingRevokeFails: false,
    sessionRevokeFails: false,
    sessionListFails: false,
    leaseExtendFails: false,
    overrideLeaseExtendStdout: null as
      | null
      | ((info: { leaseId: string; expiresAt: string }) => string),
    overrideMintStdout: null as
      | null
      | ((info: {
          id: string;
          credential: string;
          label: string;
          expiresAt: string;
          leaseId: string | null;
        }) => string),
    onBeforeMint: null as
      | null
      | ((command: readonly string[]) => Promise<void>),
    onAfterMint: null as
      | null
      | ((info: {
          id: string;
          leaseId: string | null;
          command: readonly string[];
        }) => Promise<void>),
    onPairingRevoke: null as null | ((pairingId: string) => void),
  };

  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: "" });
  const fail = (stderr = "error") => ({ exitCode: 1, stdout: "", stderr });

  const run: ToolRunner = async (command, timeoutMs) => {
    state.commands.push(command);
    state.commandTimeouts.push({ command, timeoutMs });
    if (command[1] === "--version") {
      return ok("t3 v0.1.14-lazurio.1\n");
    }
    if (command[1] === "lazurio" && command[2] === "capabilities") {
      return ok(
        json({
          ...(state.capabilitiesVersion !== undefined
            ? { version: state.capabilitiesVersion }
            : {}),
          managedFolder: true,
          ...(state.operatorPairing ? { operatorPairing: true } : {}),
          ...(state.nativeLeaseBinding ? { nativeLeaseBinding: true } : {}),
          ...(state.nativeLeaseExtend ? { nativeLeaseExtend: true } : {}),
          ...(state.nativeLeaseAuthorization
            ? { nativeLeaseAuthorization: true }
            : {}),
        }),
      );
    }
    if (command[1] === "lazurio" && command[2] === "lease-extend") {
      if (state.leaseExtendFails) return fail("lease-extend transient failure");
      const leaseIdx = command.indexOf("--lease-id");
      const leaseId = leaseIdx >= 0 ? (command[leaseIdx + 1] ?? "") : "";
      const expIdx = command.indexOf("--expires-at");
      const expiresAt = expIdx >= 0 ? (command[expIdx + 1] ?? "") : "";
      if (state.overrideLeaseExtendStdout !== null) {
        return ok(state.overrideLeaseExtendStdout({ leaseId, expiresAt }));
      }
      const expiresAtMs = Date.parse(expiresAt);
      if (
        !leaseId ||
        !Number.isFinite(expiresAtMs) ||
        expiresAtMs <= state.now ||
        expiresAtMs > state.now + maxNativeChatLeaseMs
      ) {
        return fail("invalid lease-extend arguments");
      }
      const subject = nativeLeaseSessionSubject(leaseId);
      let matched = 0;
      let extended = 0;
      for (const session of state.sessions) {
        if (session.subject !== subject) continue;
        const currentExpMs = Date.parse(session.expiresAt);
        // Never revive expired sessions (`expires_at > now`).
        if (currentExpMs <= state.now) continue;
        matched += 1;
        if (expiresAtMs > currentExpMs) {
          session.expiresAt = iso(expiresAtMs);
          extended += 1;
        }
      }
      state.leaseExtendCalls.push({
        leaseId,
        expiresAt: iso(expiresAtMs),
        extended,
      });
      return ok(
        json({
          leaseId,
          expiresAt: iso(expiresAtMs),
          extended,
          matched,
        }),
      );
    }
    const verb = command.slice(1, 4).join(" ");
    if (verb === "auth session list") {
      if (state.sessionListFails) return fail("session list unavailable");
      return ok(json(state.sessions));
    }
    if (verb === "auth session revoke") {
      const id = command.at(-1) as string;
      if (state.sessionRevokeFails) return fail("transient failure");
      state.revokedSessionIds.push(id);
      state.sessions = state.sessions.filter((s) => s.sessionId !== id);
      return ok("Revoked.\n");
    }
    if (verb === "auth pairing list") {
      if (state.pairingListFails) return fail("pairing list unavailable");
      return ok(
        json(
          [...state.pairings.values()].map((p) => ({
            id: p.id,
            label: p.label,
            ...(state.pairingListIncludesSubject
              ? {
                  subject:
                    p.leaseId !== null
                      ? p.sessionExpiresAt !== null
                        ? `${nativeLeaseSessionSubject(p.leaseId)};exp=${Date.parse(p.sessionExpiresAt)}`
                        : nativeLeaseSessionSubject(p.leaseId)
                      : "one-time-token",
                }
              : {}),
          })),
        ),
      );
    }
    if (verb === "auth pairing revoke") {
      const id = command.at(-1) as string;
      state.onPairingRevoke?.(id);
      if (state.pairingRevokeFails) return fail("transient failure");
      state.revokedPairingIds.push(id);
      state.pairings.delete(id);
      return ok("Revoked.\n");
    }
    if (
      (command[1] === "lazurio" && command[2] === "pairing") ||
      verb === "auth pairing create"
    ) {
      if (state.onBeforeMint) await state.onBeforeMint(command);
      const id = `pair-${state.pairings.size + 1}-${randomUUID().slice(0, 8)}`;
      const credential = `NativePairToken_${randomUUID().replaceAll("-", "")}`;
      const labelIdx = command.indexOf("--label");
      const label = labelIdx >= 0 ? (command[labelIdx + 1] ?? "") : "";
      const leaseIdx = command.indexOf("--lease-id");
      const leaseId = leaseIdx >= 0 ? (command[leaseIdx + 1] ?? null) : null;
      const pairingTtlIdx = command.indexOf("--ttl");
      const pairingTtlRaw =
        pairingTtlIdx >= 0 ? (command[pairingTtlIdx + 1] ?? null) : null;
      const pairingTtlSeconds = pairingTtlRaw?.endsWith("s")
        ? Number.parseInt(pairingTtlRaw.slice(0, -1), 10)
        : 60;
      const sessionExpIdx = command.indexOf("--session-expires-at");
      const sessionExpiresAt =
        sessionExpIdx >= 0 ? (command[sessionExpIdx + 1] ?? null) : null;
      const expiresAt = iso(state.now + pairingTtlSeconds * 1_000);
      state.pairings.set(id, {
        id,
        credential,
        label,
        leaseId,
        pairingTtlSeconds,
        sessionExpiresAt,
        expiresAt,
      });
      if (state.onAfterMint) await state.onAfterMint({ id, leaseId, command });
      if (state.overrideMintStdout) {
        return ok(
          state.overrideMintStdout({
            id,
            credential,
            label,
            expiresAt,
            leaseId,
          }),
        );
      }
      return ok(json({ id, credential, label, expiresAt }));
    }
    return fail(`unexpected command: ${command.join(" ")}`);
  };

  const tools: ToolsEnvironment = {
    platform: process.platform,
    home,
    path: binDir,
    run,
  };

  const redeemPairing = (pairingId: string, sessionIds: readonly string[]) => {
    const pairing = state.pairings.get(pairingId);
    if (!pairing) throw new Error(`pairing ${pairingId} is not active`);
    if (state.now > Date.parse(pairing.expiresAt))
      throw new Error(`pairing ${pairingId} has expired`);
    if (
      pairing.sessionExpiresAt !== null &&
      state.now >= Date.parse(pairing.sessionExpiresAt)
    ) {
      throw new Error(
        `pairing ${pairingId} refused: session deadline ${pairing.sessionExpiresAt} already passed`,
      );
    }
    state.pairings.delete(pairingId);
    const subject =
      pairing.leaseId !== null
        ? nativeLeaseSessionSubject(pairing.leaseId)
        : "one-time-token";
    const sessionExpiresAt =
      pairing.sessionExpiresAt ?? iso(state.now + 28_800 * 1_000);
    for (const sessionId of sessionIds) {
      state.sessions.push({
        sessionId,
        subject,
        client: { label: pairing.label },
        issuedAt: iso(state.now),
        expiresAt: sessionExpiresAt,
      });
    }
  };

  return { state, tools, redeemPairing };
}

test("lease check URL resolution, body validation, and helper answer validation enforce strict bounds and all three grant kinds", () => {
  expect(isValidNativeChatLeaseCheckUrl(helperUrl)).toBe(true);
  expect(
    isValidNativeChatLeaseCheckUrl("https://evil.example.invalid/lease"),
  ).toBe(false);
  expect(
    isValidNativeChatLeaseCheckUrl("http://127.0.0.1:4182/lease?foo=1"),
  ).toBe(false);

  expect(
    resolveNativeChatLeaseCheckUrl({
      explicit: "http://127.0.0.1:4199/custom/lease",
      envUrl: "http://127.0.0.1:4188/env/lease",
      computersCheckUrl: "http://127.0.0.1:4182/session",
      hostedNonPublic: true,
    }),
  ).toBe("http://127.0.0.1:4199/custom/lease");
  expect(
    resolveNativeChatLeaseCheckUrl({
      computersCheckUrl: "http://127.0.0.1:4222/session",
      hostedNonPublic: false,
    }),
  ).toBe("http://127.0.0.1:4222/native-chat/lease");
  expect(resolveNativeChatLeaseCheckUrl({ hostedNonPublic: true })).toBe(
    helperUrl,
  );
  expect(resolveNativeChatLeaseCheckUrl({ hostedNonPublic: false })).toBeNull();

  // Body validation accepts all 3 grants (`assignee`, `service`, `team-member`),
  // 16..128-char leaseId, and optional organization (UUID, GitHub org id, or null).
  for (const [grant, org] of [
    ["assignee", orgExample],
    ["assignee", null],
    ["service", orgExample],
    ["team-member", orgGithubId],
  ] as readonly [NativeChatGrant, string | null][]) {
    const parsed = parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseShort,
        subject: subjectAlice,
        grant,
        expiresAt: iso(startMs + 300 * second),
        sessionExpiresAt: iso(startMs + 8 * hour),
        ...(org !== null ? { organization: org } : {}),
      }),
      startMs,
    );
    expect(parsed).toEqual({
      leaseId: leaseShort,
      subject: subjectAlice,
      organization: org,
      grant,
      username: null,
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
    });
  }

  // Invalid bounds, leaseId lengths, unknown grants, extra keys, calendar rollovers fail closed.
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: "short_15_chars_",
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 60 * second),
        sessionExpiresAt: iso(startMs + hour),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: "a".repeat(129),
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 60 * second),
        sessionExpiresAt: iso(startMs + hour),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseA,
        subject: subjectAlice,
        grant: "admin",
        expiresAt: iso(startMs + 60 * second),
        sessionExpiresAt: iso(startMs + hour),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseA,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 301 * second),
        sessionExpiresAt: iso(startMs + hour),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseA,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 60 * second),
        sessionExpiresAt: iso(startMs + 28_801 * second),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseA,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: "2026-02-30T12:00:00Z",
        sessionExpiresAt: iso(startMs + hour),
      }),
      startMs,
    ),
  ).toBeNull();
  expect(
    parseNativeChatPairingBody(
      JSON.stringify({
        leaseId: leaseA,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 60 * second),
        sessionExpiresAt: iso(startMs + hour),
        unexpected: true,
      }),
      startMs,
    ),
  ).toBeNull();

  // Helper answer parsing: requires active === true, bounded expiresAt/sessionExpiresAt,
  // enforces assignedSubject only for `assignee`, allows `service`/`team-member` on non-personal,
  // refuses `service` on `personal-vm` (0091).
  expect(
    readLeaseCheckAnswer(
      200,
      {
        active: true,
        subject: subjectBob,
        grant: "service",
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 6 * hour),
      },
      leaseA,
      startMs,
      { assignedSubject: subjectAlice, machineKind: "workspace-vm" },
    ),
  ).toEqual({
    kind: "confirmed",
    lease: {
      leaseId: leaseA,
      subject: subjectBob,
      organization: null,
      grant: "service",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 6 * hour),
    },
  });
  expect(
    readLeaseCheckAnswer(
      200,
      {
        active: true,
        subject: subjectBob,
        grant: "service",
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 6 * hour),
      },
      leaseA,
      startMs,
      { assignedSubject: subjectAlice, machineKind: "personal-vm" },
    ),
  ).toEqual({ kind: "unconfirmed" });
  expect(
    readLeaseCheckAnswer(
      200,
      {
        active: true,
        subject: subjectBob,
        grant: "assignee",
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 6 * hour),
      },
      leaseA,
      startMs,
      { assignedSubject: subjectAlice, machineKind: "workspace-vm" },
    ),
  ).toEqual({ kind: "unconfirmed" });
  expect(
    readLeaseCheckAnswer(
      200,
      {
        active: false,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 6 * hour),
      },
      leaseA,
      startMs,
    ),
  ).toEqual({ kind: "unconfirmed" });
  expect(readLeaseCheckAnswer(503, null, leaseA, startMs)).toEqual({
    kind: "unavailable",
  });
  expect(readLeaseCheckAnswer(404, null, leaseA, startMs)).toEqual({
    kind: "unconfirmed",
  });
  expect(computeNativeChatPairingTtlSeconds(startMs + 999, startMs)).toBeNull();
  expect(
    computeNativeChatPairingTtlSeconds(startMs + 1 * second, startMs),
  ).toBe(1);
  expect(computeNativeChatPairingTtlSeconds(startMs + 10_999, startMs)).toBe(
    10,
  );
  expect(computeNativeChatPairingTtlSeconds(startMs + 59_999, startMs)).toBe(
    59,
  );
  expect(
    computeNativeChatPairingTtlSeconds(startMs + 60 * second, startMs),
  ).toBe(60);
  expect(
    computeNativeChatPairingTtlSeconds(startMs + 240 * second, startMs),
  ).toBe(60);
  expect(nativeChatPairingLabel("alice")).toBe("Lazurio App · alice");
  expect(nativeChatPairingLabel(null)).toBe("Lazurio App");
  expect(isNativeLeaseSessionSubject(nativeLeaseSessionSubject(leaseA))).toBe(
    true,
  );
  expect(isNativeLeaseSessionSubject("one-time-token")).toBe(false);
  expect(isNativeLeaseSessionSubject("mcp-client")).toBe(false);
});

test("minting requires BOTH nativeLeaseBinding and nativeLeaseExtend capabilities, passes explicit --lease-id and --session-expires-at, writes 0600 state BEFORE t3, and allows concurrent pairings without 409 lock", async () => {
  // 1a. Older `t3` binary lacking `nativeLeaseBinding` fails closed without guessing!
  const legacyWorld = await createFakeWorld({
    nativeLeaseBinding: false,
    nativeLeaseExtend: true,
  });
  const legacySeams: NativeChatPairingSeams = {
    tools: legacyWorld.tools,
    now: () => legacyWorld.state.now,
    uid,
    leaseCheckUrl: helperUrl,
  };
  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseA,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      legacySeams,
    ),
  ).toEqual({
    kind: "refused",
    status: 501,
    reason: "t3-native-lease-unsupported",
  });
  expect(
    legacyWorld.state.commands.some(
      (cmd) => cmd[2] === "pairing" || cmd[2] === "session",
    ),
  ).toBe(false);

  // 1b. `t3` binary exposing `nativeLeaseBinding: true` but lacking `nativeLeaseExtend`
  //     also fails closed with 501 `t3-native-lease-unsupported`!
  const noExtendWorld = await createFakeWorld({
    nativeLeaseBinding: true,
    nativeLeaseExtend: false,
  });
  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseA,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      {
        tools: noExtendWorld.tools,
        now: () => noExtendWorld.state.now,
        uid,
        leaseCheckUrl: helperUrl,
      },
    ),
  ).toEqual({
    kind: "refused",
    status: 501,
    reason: "t3-native-lease-unsupported",
  });
  expect(
    noExtendWorld.state.commands.some(
      (cmd) => cmd[2] === "pairing" || cmd[2] === "session",
    ),
  ).toBe(false);

  // 2. Modern `t3` with BOTH `nativeLeaseBinding: true` and `nativeLeaseExtend: true`:
  //    persists 0600 lease state BEFORE `t3`, passes exact `--lease-id` and
  //    `--session-expires-at` (`<= 240s`, never 8h), emits zero-secret metadata, and allows
  //    concurrent overlapping pairings with ZERO `409 pairing-busy`.
  const { state, tools } = await createFakeWorld({
    nativeLeaseBinding: true,
    nativeLeaseExtend: true,
  });
  let stateBeforeMint: unknown = null;
  let releaseFirstMint: () => void = () => undefined;
  let firstMintEntered: () => void = () => undefined;
  const firstEnteredPromise = new Promise<void>((resolve) => {
    firstMintEntered = resolve;
  });
  const firstGate = new Promise<void>((resolve) => {
    releaseFirstMint = resolve;
  });

  state.onBeforeMint = async (cmd) => {
    const raw = await readFile(nativeChatLeasesStatePath(state.home), "utf8");
    stateBeforeMint = parseNativeChatLeasesState(JSON.parse(raw));
    if (cmd.includes(leaseA)) {
      firstMintEntered();
      await firstGate;
    }
  };

  const emitted: NativeChatIssuanceEvent[] = [];
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    assignedSubject: subjectAlice,
    machineKind: "workspace-vm",
    onIssued: (ev) => emitted.push(ev),
  };

  const firstPromise = mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  await firstEnteredPromise;

  // Launch a second concurrent pairing for `leaseB` (`service` grant) WHILE `leaseA` is mid-mint!
  const secondOutcome = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      username: null,
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
    },
    seams,
  );
  releaseFirstMint();
  const firstOutcome = await firstPromise;

  expect(firstOutcome.kind).toBe("issued");
  expect(secondOutcome.kind).toBe("issued");
  if (firstOutcome.kind !== "issued" || secondOutcome.kind !== "issued")
    throw new Error("expected both concurrent pairings to succeed");

  expect(firstOutcome.leaseExpiresAt).toBe(iso(startMs + 240 * second));
  expect(secondOutcome.leaseExpiresAt).toBe(iso(startMs + 240 * second));
  expect(firstOutcome.sessionExpiresAt).toBe(iso(startMs + 4 * hour));
  expect(Date.parse(firstOutcome.leaseExpiresAt) - startMs).toBeLessThanOrEqual(
    maxEffectiveNativeChatLeaseMs,
  );
  expect(
    Date.parse(secondOutcome.leaseExpiresAt) - startMs,
  ).toBeLessThanOrEqual(maxEffectiveNativeChatLeaseMs);
  expect(Date.parse(firstOutcome.leaseExpiresAt) - startMs).toBeLessThanOrEqual(
    maxNativeChatLeaseMs,
  );
  expect(
    Date.parse(secondOutcome.sessionExpiresAt) - startMs,
  ).toBeLessThanOrEqual(maxNativeChatSessionMs);

  // Verify exact CLI invocations passed `--ttl 60s --lease-id ... --session-expires-at <<=240s> --label "Lazurio App" --json`
  const pairingCmds = state.commands.filter(
    (cmd) => cmd[1] === "lazurio" && cmd[2] === "pairing",
  );
  expect(pairingCmds).toHaveLength(2);
  const cmdA = pairingCmds.find((c) => c.includes(leaseA));
  const cmdB = pairingCmds.find((c) => c.includes(leaseB));
  expect(cmdA).toEqual([
    expect.stringMatching(/t3$/),
    "lazurio",
    "pairing",
    "--base-dir",
    join(state.home, ".t3"),
    "--ttl",
    "60s",
    "--lease-id",
    leaseA,
    "--session-expires-at",
    iso(startMs + 240 * second),
    "--label",
    "Lazurio App",
    "--json",
  ]);
  expect(cmdB).toEqual([
    expect.stringMatching(/t3$/),
    "lazurio",
    "pairing",
    "--base-dir",
    join(state.home, ".t3"),
    "--ttl",
    "60s",
    "--lease-id",
    leaseB,
    "--session-expires-at",
    iso(startMs + 240 * second),
    "--label",
    "Lazurio App",
    "--json",
  ]);

  // State existed on disk BEFORE `t3` ran, with 0600 mode.
  expect(stateBeforeMint).not.toBeNull();
  const mode = (await stat(nativeChatLeasesStatePath(state.home))).mode & 0o777;
  expect(mode).toBe(0o600);

  // Issuance events contain zero secrets (no pairing credentials).
  expect(emitted).toHaveLength(2);
  expect(JSON.stringify(emitted)).not.toContain(firstOutcome.credential);
  expect(JSON.stringify(emitted)).not.toContain(secondOutcome.credential);
});

test("concurrent revoke during an in-flight mint immediately revokes the newly issued pairing and refuses to return the credential", async () => {
  const { state, tools } = await createFakeWorld({ nativeLeaseBinding: true });
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };
  let mintStarted: () => void = () => undefined;
  let resumeMint: () => void = () => undefined;
  const startedPromise = new Promise<void>((resolve) => {
    mintStarted = resolve;
  });
  const resumeGate = new Promise<void>((resolve) => {
    resumeMint = resolve;
  });
  state.onBeforeMint = async () => {
    mintStarted();
    await resumeGate;
  };

  const mintPromise = mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  await startedPromise;

  // Revoke arrives while `t3 lazurio pairing` is still running!
  const revokeOutcome = await revokeNativeChatLeases(seams, {
    leaseId: leaseA,
  });
  expect(revokeOutcome).toEqual({
    result: "revoked",
    revokedLeases: 1,
    revokedSessions: 0,
  });

  resumeMint();
  const mintOutcome = await mintPromise;
  expect(mintOutcome).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  // Newly minted pairing was revoked immediately; nothing remains active.
  expect(state.pairings.size).toBe(0);
  expect(state.revokedPairingIds).toHaveLength(1);
});

test("enforceNativeChatLeases performs ZERO t3 spawns when state file is absent, empty, or all leases are active", async () => {
  const { state, tools } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    fetcher: async () =>
      Response.json({
        active: true,
        subject: subjectAlice,
        grant: "assignee",
        expiresAt: iso(state.now + 300 * second),
        sessionExpiresAt: iso(state.now + 8 * hour),
      }),
  };

  // 1. Missing state file -> 0 t3 spawns!
  const missingReport = await enforceNativeChatLeases(seams);
  expect(missingReport).toEqual({
    result: "enforced",
    activeLeases: 0,
    expiredLeases: 0,
    revokedLeases: 0,
    revokedSessions: 0,
    pendingRetries: 0,
    legacySessions: [],
    revokedLegacySessions: 0,
  });
  expect(state.commands).toHaveLength(0);

  // 2. Empty leases state file -> 0 t3 spawns!
  await writeNativeChatLeasesState(state.home, { version: 1, leases: {} });
  const emptyReport = await enforceNativeChatLeases(seams);
  expect(emptyReport.result).toBe("enforced");
  expect(state.commands).toHaveLength(0);

  // 3. Active healthy lease checked against helper -> 0 t3 spawns!
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: {
      [leaseA]: {
        leaseId: leaseA,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        issuedAt: iso(startMs),
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 8 * hour),
        pairingIds: [],
        revoking: false,
      },
    },
  });
  const healthyReport = await enforceNativeChatLeases(seams);
  expect(healthyReport).toMatchObject({
    result: "enforced",
    activeLeases: 1,
    revokedLeases: 0,
    revokedSessions: 0,
  });
  expect(state.commands).toHaveLength(0);
});

test("deterministic revocation targets ONLY lazurio-native-lease:<leaseId>, preserves browser/PeerLink/other leases, and handles helper 404, outage expiry, 8h wall, and redeem race", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const helperLeases = new Map<
    string,
    {
      active: boolean;
      subject: string;
      grant: NativeChatGrant;
      expiresAt: string;
      sessionExpiresAt: string;
      organization?: string | null;
    }
  >();
  let helperThrows = false;
  const helperUrlsSeen: string[] = [];

  const fetcher = async (input: string) => {
    helperUrlsSeen.push(input);
    if (helperThrows) throw new TypeError("connect ECONNREFUSED");
    const id = input.split("/").at(-1) ?? "";
    const entry = helperLeases.get(id);
    if (!entry) return new Response("", { status: 404 });
    return Response.json(entry);
  };

  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    fetcher,
    onIssued: () => undefined,
  };

  // Mint leaseA (assignee) and leaseB (team-member) concurrently.
  await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 180 * second),
      sessionExpiresAt: iso(startMs + 600 * second),
    },
    seams,
  );
  await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectCarol,
      organization: orgGithubId,
      grant: "team-member",
      username: null,
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
    },
    seams,
  );
  const pairA = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairA || !pairB) throw new Error("expected active pairings for A and B");
  redeemPairing(pairA.id, ["native-a-1", "native-a-2"]);
  redeemPairing(pairB.id, ["native-b-1"]);

  helperLeases.set(leaseA, {
    active: true,
    subject: subjectAlice,
    grant: "assignee",
    expiresAt: iso(startMs + 300 * second),
    sessionExpiresAt: iso(startMs + 600 * second),
    organization: orgExample,
  });
  helperLeases.set(leaseB, {
    active: true,
    subject: subjectCarol,
    grant: "team-member",
    expiresAt: iso(startMs + 300 * second),
    sessionExpiresAt: iso(startMs + 8 * hour),
    organization: orgGithubId,
  });

  // Helper check uses GET /native-chat/lease/<leaseId> and slides leaseA expiresAt.
  state.now += 30 * second;
  helperLeases.set(leaseA, {
    active: true,
    subject: subjectAlice,
    grant: "assignee",
    expiresAt: iso(state.now + 300 * second),
    sessionExpiresAt: iso(startMs + 600 * second),
    organization: orgExample,
  });
  helperLeases.set(leaseB, {
    active: true,
    subject: subjectCarol,
    grant: "team-member",
    expiresAt: iso(state.now + 300 * second),
    sessionExpiresAt: iso(startMs + 8 * hour),
    organization: orgGithubId,
  });
  const slideTick = await enforceNativeChatLeases(seams);
  expect(slideTick).toMatchObject({ result: "enforced", activeLeases: 2 });
  expect(helperUrlsSeen).toContain(`${helperUrl}/${leaseA}`);
  expect(helperUrlsSeen).toContain(`${helperUrl}/${leaseB}`);

  // Helper outage: NEVER extends expiresAt; advancing past leaseA's local deadline
  // revokes ONLY leaseA's sessions (`native-a-1`, `native-a-2`), leaving browser,
  // PeerLink, and leaseB completely intact!
  helperThrows = true;
  state.now += 200 * second;
  expect((await enforceNativeChatLeases(seams)).activeLeases).toBe(2);
  // Slide leaseB ahead while leaseA crosses its local deadline.
  helperThrows = false;
  helperLeases.set(leaseB, {
    active: true,
    subject: subjectCarol,
    grant: "team-member",
    expiresAt: iso(state.now + 300 * second),
    sessionExpiresAt: iso(startMs + 8 * hour),
    organization: orgGithubId,
  });
  await enforceNativeChatLeases(seams); // leaseB slid to now + 300s
  helperThrows = true;
  state.now += 150 * second; // past leaseA's slided deadline, still before leaseB's!
  const afterOutageDeadline = await enforceNativeChatLeases(seams);
  expect(afterOutageDeadline).toMatchObject({
    result: "enforced",
    activeLeases: 1,
    expiredLeases: 1,
    revokedLeases: 1,
    revokedSessions: 2,
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
    "native-b-1",
  ]);

  // Helper returns 404 for leaseB well BEFORE its deadline -> revokes ONLY leaseB!
  helperThrows = false;
  helperLeases.delete(leaseB);
  const on404 = await enforceNativeChatLeases(seams);
  expect(on404).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    expiredLeases: 0,
    revokedLeases: 1,
    revokedSessions: 1,
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);

  // sessionExpiresAt hard wall breach (even if expiresAt is still > now).
  const wallLease = "lease_session_wall_0123456789";
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: {
      [wallLease]: {
        leaseId: wallLease,
        subject: subjectAlice,
        organization: null,
        grant: "assignee",
        username: null,
        issuedAt: iso(state.now - 8 * hour),
        expiresAt: iso(state.now + 120 * second),
        sessionExpiresAt: iso(state.now - 1 * second),
        pairingIds: [],
        revoking: false,
      },
    },
  });
  state.sessions.push({
    sessionId: "native-wall-1",
    subject: nativeLeaseSessionSubject(wallLease),
    client: { label: "Lazurio App" },
    issuedAt: iso(state.now - 8 * hour),
    expiresAt: iso(state.now),
  });
  const wallReport = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(wallReport).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    expiredLeases: 1,
    revokedLeases: 1,
    revokedSessions: 1,
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);

  // Redeem-vs-revoke race: pairing is redeemed milliseconds BEFORE `t3 auth pairing revoke`
  // executes — revoking pairingId FIRST and THEN listing & revoking sessions closes the race!
  const raceLease = "lease_redeem_race_0123456789";
  const raceMint = await mintNativeChatPairing(
    {
      leaseId: raceLease,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(state.now + 240 * second),
      sessionExpiresAt: iso(state.now + 4 * hour),
    },
    seams,
  );
  expect(raceMint.kind).toBe("issued");
  const racePair = [...state.pairings.values()].find(
    (p) => p.leaseId === raceLease,
  );
  if (!racePair) throw new Error("expected active pairing for raceLease");
  const order: string[] = [];
  state.onPairingRevoke = (id) => {
    order.push(`pairing-revoke:${id}`);
    // Client redeemed the token milliseconds before pairing revoke hit the store!
    if (state.pairings.has(id)) redeemPairing(id, ["native-race-sess-1"]);
  };
  const cmdStart = state.commands.length;
  const raceRevoke = await revokeNativeChatLeases(seams, {
    leaseId: raceLease,
  });
  state.onPairingRevoke = null;
  expect(raceRevoke).toEqual({
    result: "revoked",
    revokedLeases: 1,
    revokedSessions: 1,
  });
  expect(order).toEqual([`pairing-revoke:${racePair.id}`]);
  const revokeCmds = state.commands.slice(cmdStart);
  const pairRevokeIdx = revokeCmds.findIndex(
    (c) => c[2] === "pairing" && c[3] === "revoke",
  );
  const sessListIdx = revokeCmds.findIndex(
    (c) => c[2] === "session" && c[3] === "list",
  );
  const sessRevokeIdx = revokeCmds.findIndex(
    (c) => c[2] === "session" && c[3] === "revoke",
  );
  expect(pairRevokeIdx).toBeGreaterThanOrEqual(0);
  expect(sessListIdx).toBeGreaterThan(pairRevokeIdx);
  expect(sessRevokeIdx).toBeGreaterThan(sessListIdx);
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
});

test("transient revocation failures remain durable (`revoking: true`) until confirmed; damaged state closes only `lazurio-native-lease:*` sessions", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };

  await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(state.now + 60 * second),
      sessionExpiresAt: iso(state.now + 2 * hour),
    },
    seams,
  );
  const pairA = [...state.pairings.values()][0];
  if (!pairA) throw new Error("expected active pairing");
  redeemPairing(pairA.id, ["native-retry-1"]);
  state.now += 120 * second;
  state.sessionRevokeFails = true;

  const failedTick = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(failedTick).toMatchObject({
    result: "failed",
    activeLeases: 1,
    expiredLeases: 1,
    pendingRetries: 1,
  });
  // Lease stays durably marked `revoking: true` on disk.
  const midState = await readNativeChatLeasesState(state.home, uid);
  expect(midState.kind).toBe("recorded");
  if (midState.kind !== "recorded") throw new Error("expected recorded");
  expect(midState.state.leases[leaseA]?.revoking).toBe(true);

  state.sessionRevokeFails = false;
  const recoveredTick = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(recoveredTick).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    revokedLeases: 1,
    revokedSessions: 1,
    pendingRetries: 0,
  });
  const afterState = await readNativeChatLeasesState(state.home, uid);
  expect(afterState.kind).toBe("recorded");
  if (afterState.kind !== "recorded") throw new Error("expected recorded");
  expect(afterState.state.leases).toEqual({});

  // Damaged state: revokes ONLY `lazurio-native-lease:*` sessions (never browser `one-time-token`,
  // even if labeled "Lazurio App", and never PeerLink `mcp-client`).
  state.sessions.push(
    {
      sessionId: "orphan-native-1",
      subject: nativeLeaseSessionSubject(leaseB),
      client: { label: "Renamed Client" },
      issuedAt: iso(state.now),
      expiresAt: iso(state.now + hour),
    },
    {
      sessionId: "browser-labeled-app",
      subject: "one-time-token",
      client: { label: "Lazurio App" },
      issuedAt: iso(state.now),
      expiresAt: iso(state.now + day),
    },
  );
  state.pairings.set("orphan-pair-1", {
    id: "orphan-pair-1",
    credential: "pc-orphan",
    label: "Lazurio App",
    leaseId: leaseB,
    pairingTtlSeconds: 60,
    sessionExpiresAt: iso(state.now + 240 * second),
    expiresAt: iso(state.now + 60 * second),
  });
  await writeFile(nativeChatLeasesStatePath(state.home), "{broken-json");

  const damagedMint = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(state.now + 120 * second),
      sessionExpiresAt: iso(state.now + 2 * hour),
    },
    seams,
  );
  expect(damagedMint).toEqual({
    kind: "refused",
    status: 503,
    reason: "lease-state-damaged",
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
    "browser-labeled-app",
  ]);
  expect(state.pairings.size).toBe(0);
});

test("legacy >30-day sessions are inventoried ONLY on explicit auditLegacy/revokeLegacy, never in background ticks", async () => {
  const { state, tools } = await createFakeWorld();
  state.sessions.push({
    sessionId: "legacy-365d-1",
    subject: "old-app",
    client: { label: "Legacy Native Client" },
    issuedAt: iso(startMs - 5 * day),
    expiresAt: iso(startMs + 360 * day),
  });
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
  };

  // Background tick (no auditLegacy) spawns ZERO t3 commands.
  const background = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(background.legacySessions).toEqual([]);
  expect(state.commands).toHaveLength(0);

  // Explicit CLI audit inventories the 365-day session without revoking it.
  const auditOnly = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
    auditLegacy: true,
  });
  expect(auditOnly.legacySessions).toHaveLength(1);
  expect(auditOnly.legacySessions[0]).toMatchObject({
    sessionId: "legacy-365d-1",
    lifetimeDays: 365,
  });
  expect(auditOnly.revokedLegacySessions).toBe(0);
  expect(
    inventoryLegacyChatSessions(
      state.sessions.map((s) => ({
        sessionId: s.sessionId,
        subject: s.subject,
        label: s.client.label,
        issuedAt: s.issuedAt,
        expiresAt: s.expiresAt,
      })),
      { version: 1, leases: {} },
    ),
  ).toHaveLength(1);

  // Explicit `--revoke-legacy` revokes it without touching browser or PeerLink sessions.
  const revoked = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
    auditLegacy: true,
    revokeLegacy: true,
  });
  expect(revoked.revokedLegacySessions).toBe(1);
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
});

test("startLaunchpad enforces offline-expired leases before listening, serves loopback-only /api/internal/native-chat/* routes, and leaves browser pairing untouched", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-native-folder-")),
  );
  directories.push(parent);
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const machine = organizationWithEntry(port);
  const preset = "hosted-organization-personal";
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform)),
  });

  // Seed an ALREADY-EXPIRED native session from before an offline VM sleep!
  state.sessions.push({
    sessionId: "stale-offline-sess-1",
    subject: nativeLeaseSessionSubject(leaseB),
    client: { label: "Lazurio App" },
    issuedAt: iso(startMs - 40 * minute),
    expiresAt: iso(startMs + 7 * hour),
  });
  const staleRecord: NativeChatLeaseRecord = {
    leaseId: leaseB,
    subject: subjectAlice,
    organization: orgExample,
    grant: "assignee",
    username: null,
    issuedAt: iso(startMs - 40 * minute),
    expiresAt: iso(startMs - 35 * minute),
    sessionExpiresAt: iso(startMs + 7 * hour),
    pairingIds: [],
    revoking: false,
  };
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: { [leaseB]: staleRecord },
  });

  const helperLeases = new Map<
    string,
    {
      active: boolean;
      subject: string;
      grant: NativeChatGrant;
      expiresAt: string;
      sessionExpiresAt: string;
    }
  >();
  helperLeases.set(leaseA, {
    active: true,
    subject: subjectAlice,
    grant: "assignee",
    expiresAt: iso(startMs + 240 * second),
    sessionExpiresAt: iso(startMs + 6 * hour),
  });
  helperLeases.set(leaseShort, {
    active: true,
    subject: subjectBob,
    grant: "service",
    expiresAt: iso(startMs + 300 * second),
    sessionExpiresAt: iso(startMs + 8 * hour),
  });
  const emitted: NativeChatIssuanceEvent[] = [];

  const handle = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    {
      now: () => state.now,
      fetcher: async () =>
        new Response("", {
          status: 202,
          headers: { "x-auth-request-preferred-username": "alice" },
        }),
      nativeChatPairing: {
        leaseCheckUrl: helperUrl,
        assignedSubject: subjectAlice,
        machineKind: "workspace-vm",
        enforceEveryMs: 60_000,
        onIssued: (ev) => emitted.push(ev),
        fetcher: async (input) => {
          const id = input.split("/").at(-1) ?? "";
          const found = helperLeases.get(id);
          if (!found) return new Response("", { status: 404 });
          return Response.json(found);
        },
      },
    },
    tools,
  );
  stops.push(() => handle.close());
  const base = `http://127.0.0.1:${port}`;

  // Offline-expired session was ALREADY revoked on startup BEFORE serving any HTTP request!
  expect(state.revokedSessionIds).toContain("stale-offline-sess-1");
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);

  const pairingUrl = `${base}${nativeChatPairingPath}`;
  const validPayload = JSON.stringify({
    leaseId: leaseA,
    subject: subjectAlice,
    grant: "assignee",
    expiresAt: iso(startMs + 240 * second),
    sessionExpiresAt: iso(startMs + 6 * hour),
  });

  // Guard checks on POST /api/internal/native-chat/pairing
  expect((await fetch(pairingUrl, { method: "GET" })).status).toBe(405);
  expect(
    (
      await fetch(`${pairingUrl}?x=1`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: validPayload,
      })
    ).status,
  ).toBe(400);
  // Reverse-proxied external Host or X-Forwarded-* headers are refused fail-closed.
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: {
          host: new URL(machine.entry?.externalOrigin as string).host,
          "content-type": "application/json",
        },
        body: validPayload,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: {
          "x-forwarded-for": "100.64.0.1",
          "content-type": "application/json",
        },
        body: validPayload,
      })
    ).status,
  ).toBe(403);
  // Browser headers (`Cookie`, `Origin`, `Sec-Fetch-*`) are refused.
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: {
          cookie: "__Secure-lazurio-workspace=abc",
          "content-type": "application/json",
        },
        body: validPayload,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: {
          origin: "https://t3code.workspace.example.lazurio.io",
          "content-type": "application/json",
        },
        body: validPayload,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: validPayload,
      })
    ).status,
  ).toBe(403);
  // Unconfirmed lease (helper returns 404) is refused with 403.
  expect(
    (
      await fetch(pairingUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leaseId: leaseB,
          subject: subjectAlice,
          grant: "assignee",
          expiresAt: iso(startMs + 240 * second),
          sessionExpiresAt: iso(startMs + 6 * hour),
        }),
      })
    ).status,
  ).toBe(403);

  // Valid assignee and service native pairing requests both succeed!
  const okRes = await fetch(pairingUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: validPayload,
  });
  expect(okRes.status).toBe(200);
  expect(okRes.headers.get("cache-control")).toBe("no-store");
  const body = (await okRes.json()) as {
    kind: string;
    credential: string;
    expiresAt: string;
    leaseExpiresAt: string;
    sessionExpiresAt: string;
  };
  expect(body.kind).toBe("native-chat-pairing");
  expect(body.leaseExpiresAt).toBe(iso(startMs + 240 * second));
  expect(body.sessionExpiresAt).toBe(iso(startMs + 6 * hour));

  const serviceRes = await fetch(pairingUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      leaseId: leaseShort,
      subject: subjectBob,
      grant: "service",
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
    }),
  });
  expect(serviceRes.status).toBe(200);
  expect(emitted).toHaveLength(2);

  // Browser self-pairing GET /.lazurio/chat/pairing remains completely untouched and functional!
  const browserRes = await fetch(`${base}${chatPairingPath}`, {
    method: "GET",
    headers: {
      host: new URL(machine.entry?.externalOrigin as string).host,
      cookie: "__Secure-lazurio-workspace=browser-cookie",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
    },
  });
  expect(browserRes.status).toBe(200);
  expect(((await browserRes.json()) as { kind: string }).kind).toBe(
    "chat-pairing",
  );

  // Redeem both native pairings and revoke ONLY leaseA via POST /api/internal/native-chat/revoke.
  const pairA = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  const pairService = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseShort,
  );
  if (!pairA || !pairService)
    throw new Error("expected active pairings for assignee and service");
  redeemPairing(pairA.id, ["native-live-a"]);
  redeemPairing(pairService.id, ["native-live-service"]);

  const revokeUrl = `${base}${nativeChatRevokePath}`;
  expect(
    (
      await fetch(revokeUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.invalid",
        },
        body: JSON.stringify({ leaseId: leaseA }),
      })
    ).status,
  ).toBe(403);
  const revRes = await fetch(revokeUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ leaseId: leaseA }),
  });
  expect(revRes.status).toBe(200);
  expect(await revRes.json()).toEqual({
    kind: "native-chat-revoked",
    revokedLeases: 1,
    revokedSessions: 1,
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
    "native-live-service",
  ]);
});

test("public Environments refuse both native chat pairing and revoke routes with 404", async () => {
  const { state, tools } = await createFakeWorld();
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-native-public-")),
  );
  directories.push(parent);
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const machine = organizationWithEntry(port, undefined, false, false, true);
  const preset = "hosted-organization-personal";
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform)),
  });

  const handle = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    { now: () => state.now },
    tools,
  );
  stops.push(() => handle.close());
  const base = `http://127.0.0.1:${port}`;

  expect(
    (
      await fetch(`${base}${nativeChatPairingPath}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leaseId: leaseA,
          subject: subjectAlice,
          grant: "assignee",
          expiresAt: iso(startMs + 240 * second),
          sessionExpiresAt: iso(startMs + 6 * hour),
        }),
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await fetch(`${base}${nativeChatRevokePath}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
      })
    ).status,
  ).toBe(404);
});

test("revokeNativeChatLeases filters accurately by leaseId, subject, organization, and all without touching browser or PeerLink sessions", async () => {
  const { state, tools } = await createFakeWorld();
  state.sessions.push(
    {
      sessionId: "sess-a",
      subject: nativeLeaseSessionSubject(leaseA),
      client: { label: "Lazurio App" },
      issuedAt: iso(startMs),
      expiresAt: iso(startMs + 8 * hour),
    },
    {
      sessionId: "sess-b",
      subject: nativeLeaseSessionSubject(leaseB),
      client: { label: "Lazurio App" },
      issuedAt: iso(startMs),
      expiresAt: iso(startMs + 8 * hour),
    },
  );
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: {
      [leaseA]: {
        leaseId: leaseA,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        issuedAt: iso(startMs),
        expiresAt: iso(startMs + 300 * second),
        sessionExpiresAt: iso(startMs + 8 * hour),
        pairingIds: [],
        revoking: false,
      },
      [leaseB]: {
        leaseId: leaseB,
        subject: subjectBob,
        organization: orgGithubId,
        grant: "team-member",
        username: null,
        issuedAt: iso(startMs),
        expiresAt: iso(startMs + 300 * second),
        sessionExpiresAt: iso(startMs + 8 * hour),
        pairingIds: [],
        revoking: false,
      },
    },
  });
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
  };

  expect(
    await revokeNativeChatLeases(seams, { organization: orgExample }),
  ).toEqual({ result: "revoked", revokedLeases: 1, revokedSessions: 1 });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
    "sess-b",
  ]);
  expect(await revokeNativeChatLeases(seams, { all: true })).toEqual({
    result: "revoked",
    revokedLeases: 1,
    revokedSessions: 1,
  });
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
});

test("enforcer loop runs one pass at a time, stops cleanly, and checkLeaseAtHelper validates malformed lease ids locally", async () => {
  expect(
    await checkLeaseAtHelper("not-valid", {
      leaseCheckUrl: helperUrl,
      now: () => startMs,
      fetcher: async () => {
        throw new Error("should not fetch");
      },
    }),
  ).toEqual({ kind: "unconfirmed" });

  let runs = 0;
  let release: () => void = () => undefined;
  let tick: () => void = () => undefined;
  let cleared = false;
  const stop = runNativeChatLeaseEnforcer(
    () =>
      new Promise<void>((resolve) => {
        runs += 1;
        release = resolve;
      }),
    {
      everyMs: 15_000,
      setInterval: (cb) => {
        tick = cb;
        return 1;
      },
      clearInterval: () => {
        cleared = true;
      },
    },
  );
  tick();
  tick();
  expect(runs).toBe(1);
  release();
  await new Promise((r) => setTimeout(r, 0));
  tick();
  expect(runs).toBe(2);
  stop();
  expect(cleared).toBe(true);
});

test("`lazurio machine enforce-chat-leases` and `revoke-chat-sessions` parse strict flags only", () => {
  const enforceDefault = parseMachineArguments(["enforce-chat-leases"]);
  expect(enforceDefault).toMatchObject({ command: "enforce-chat-leases" });
  expect(enforceDefault.revokeLegacy).toBeUndefined();
  expect(
    parseMachineArguments(["enforce-chat-leases", "--revoke-legacy"]),
  ).toMatchObject({
    command: "enforce-chat-leases",
    revokeLegacy: true,
  });
  expect(() => parseMachineArguments(["enforce-chat-leases", "--all"])).toThrow(
    MachineUsageError,
  );

  expect(
    parseMachineArguments(["revoke-chat-sessions", "--lease", leaseA]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    lease: leaseA,
  });
  expect(
    parseMachineArguments(["revoke-chat-sessions", "--lease", leaseShort]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    lease: leaseShort,
  });
  expect(
    parseMachineArguments(["revoke-chat-sessions", "--subject", subjectAlice]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    subject: subjectAlice,
  });
  expect(
    parseMachineArguments([
      "revoke-chat-sessions",
      "--organization",
      orgExample,
    ]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    organization: orgExample,
  });
  expect(
    parseMachineArguments([
      "revoke-chat-sessions",
      "--organization",
      orgGithubId,
    ]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    organization: orgGithubId,
  });
  expect(
    parseMachineArguments(["revoke-chat-sessions", "--all"]),
  ).toMatchObject({
    command: "revoke-chat-sessions",
    all: true,
  });
  // Missing selector or multiple selectors are refused.
  expect(() => parseMachineArguments(["revoke-chat-sessions"])).toThrow(
    MachineUsageError,
  );
  expect(() =>
    parseMachineArguments(["revoke-chat-sessions", "--all", "--lease", leaseA]),
  ).toThrow(MachineUsageError);
  expect(() =>
    parseMachineArguments(["revoke-chat-sessions", "--subject", "not-a-uuid"]),
  ).toThrow(MachineUsageError);
  expect(() =>
    parseMachineArguments(["revoke-chat-sessions", "--lease", "bad"]),
  ).toThrow(MachineUsageError);
});

test("revocation tombstones block stale post-confirm mints, unknown-lease pre-revokes, and concurrent same-lease mints", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const leaseUnknown = "lease_unknown_pre_revoke_01234567";
  const leaseConcurrent = "lease_same_concurrent_0123456789";
  const leaseSubjectRace = "lease_subject_race_0123456789abc";

  // (b) Revoke arrives for an UNKNOWN leaseId before first mint -> tombstone
  //     recorded in `revokedLeases` -> subsequent mint fails closed with 403.
  const preRevokeSeams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };
  expect(
    await revokeNativeChatLeases(preRevokeSeams, { leaseId: leaseUnknown }),
  ).toEqual({ result: "revoked", revokedLeases: 0, revokedSessions: 0 });
  const afterPreRevoke = await readNativeChatLeasesState(state.home, uid);
  expect(afterPreRevoke.kind).toBe("recorded");
  if (afterPreRevoke.kind !== "recorded") throw new Error("expected recorded");
  expect(afterPreRevoke.state.revokedLeases?.[leaseUnknown]).toBe(iso(startMs));

  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseUnknown,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      preRevokeSeams,
    ),
  ).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });

  // Tombstones prune cleanly once older than 24h (`nativeChatRevokedTombstoneTtlMs`).
  expect(
    pruneRevokedLeases(
      { [leaseUnknown]: iso(startMs) },
      startMs + nativeChatRevokedTombstoneTtlMs - 1,
    ),
  ).toEqual({ [leaseUnknown]: iso(startMs) });
  expect(
    pruneRevokedLeases(
      { [leaseUnknown]: iso(startMs) },
      startMs + nativeChatRevokedTombstoneTtlMs,
    ),
  ).toEqual({});

  // (a) Full HTTP interleaving: helper confirms `leaseA` -> BEFORE pre-mint lock
  //     is acquired, `POST /api/internal/native-chat/revoke` completes -> stale
  //     pairing request fails closed with HTTP 403 `lease-unconfirmed` and NEVER
  //     recreates the lease or mints a credential!
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-native-tombstone-")),
  );
  directories.push(parent);
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const machine = organizationWithEntry(port);
  const preset = "hosted-organization-personal";
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform)),
  });

  let helperConfirmedLeaseA = false;
  let subjectRevokedAtHelper = false;
  const base = `http://127.0.0.1:${port}`;
  const handle = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    {
      now: () => state.now,
      nativeChatPairing: {
        leaseCheckUrl: helperUrl,
        assignedSubject: subjectAlice,
        machineKind: "workspace-vm",
        enforceEveryMs: 60_000,
        onIssued: () => undefined,
        fetcher: async (input) => {
          const id = input.split("/").at(-1) ?? "";
          if (id === leaseA) {
            helperConfirmedLeaseA = true;
            // Interleave: revoke completes AFTER helper answered 200 and BEFORE
            // Launchpad acquires the pre-mint lock!
            const revRes = await fetch(`${base}${nativeChatRevokePath}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ leaseId: leaseA }),
            });
            expect(revRes.status).toBe(200);
            return Response.json({
              active: true,
              leaseId: leaseA,
              subject: subjectAlice,
              organization: orgExample,
              grant: "assignee",
              expiresAt: iso(startMs + 240 * second),
              sessionExpiresAt: iso(startMs + 4 * hour),
            });
          }
          if (id === leaseSubjectRace) {
            if (subjectRevokedAtHelper)
              return new Response("", { status: 404 });
            // First check confirms; revoke by `subject` fires BEFORE pre-mint lock!
            subjectRevokedAtHelper = true;
            const revRes = await fetch(`${base}${nativeChatRevokePath}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ subject: subjectBob }),
            });
            expect(revRes.status).toBe(200);
            return Response.json({
              active: true,
              leaseId: leaseSubjectRace,
              subject: subjectBob,
              organization: orgExample,
              grant: "service",
              expiresAt: iso(startMs + 240 * second),
              sessionExpiresAt: iso(startMs + 4 * hour),
            });
          }
          return new Response("", { status: 404 });
        },
      },
    },
    tools,
  );
  stops.push(() => handle.close());

  const cmdCountBeforeRace = state.commands.length;
  const raceRes = await fetch(`${base}${nativeChatPairingPath}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    }),
  });
  expect(helperConfirmedLeaseA).toBe(true);
  expect(raceRes.status).toBe(403);
  expect(await raceRes.json()).toEqual({ error: "lease-unconfirmed" });
  // Zero pairing tokens were minted and leaseA was NOT recreated!
  expect(
    state.commands
      .slice(cmdCountBeforeRace)
      .some((cmd) => cmd[1] === "lazurio" && cmd[2] === "pairing"),
  ).toBe(false);
  const stateAfterLeaseARace = await readNativeChatLeasesState(state.home, uid);
  expect(stateAfterLeaseARace.kind).toBe("recorded");
  if (stateAfterLeaseARace.kind !== "recorded")
    throw new Error("expected recorded");
  expect(stateAfterLeaseARace.state.leases[leaseA]).toBeUndefined();
  expect(stateAfterLeaseARace.state.revokedLeases?.[leaseA]).toBe(iso(startMs));

  // Subject-selector revoke racing after helper confirmation also fails closed via
  // `revocationSeq` re-verification against the helper!
  const subjectRaceRes = await fetch(`${base}${nativeChatPairingPath}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      leaseId: leaseSubjectRace,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    }),
  });
  expect(subjectRaceRes.status).toBe(403);
  expect(await subjectRaceRes.json()).toEqual({ error: "lease-unconfirmed" });

  // (c) Concurrent mints for the SAME leaseId serialize cleanly on pre/post-mint
  //     locks, preserve every pairingId, and honor concurrent revocation.
  let enteredCount = 0;
  let releaseBoth: () => void = () => undefined;
  let bothEntered: () => void = () => undefined;
  const bothEnteredPromise = new Promise<void>((resolve) => {
    bothEntered = resolve;
  });
  const releaseGate = new Promise<void>((resolve) => {
    releaseBoth = resolve;
  });
  state.onBeforeMint = async (cmd) => {
    if (cmd.includes(leaseConcurrent)) {
      enteredCount += 1;
      if (enteredCount === 2) bothEntered();
      await releaseGate;
    }
  };
  const sameLeasePayload = {
    leaseId: leaseConcurrent,
    subject: subjectAlice,
    organization: orgExample,
    grant: "assignee" as const,
    username: "alice",
    expiresAt: iso(startMs + 240 * second),
    sessionExpiresAt: iso(startMs + 4 * hour),
  };
  const m1 = mintNativeChatPairing(sameLeasePayload, preRevokeSeams);
  const m2 = mintNativeChatPairing(sameLeasePayload, preRevokeSeams);
  await bothEnteredPromise;
  releaseBoth();
  const [r1, r2] = await Promise.all([m1, m2]);
  state.onBeforeMint = null;
  expect(r1.kind).toBe("issued");
  expect(r2.kind).toBe("issued");

  const afterConcurrent = await readNativeChatLeasesState(state.home, uid);
  expect(afterConcurrent.kind).toBe("recorded");
  if (afterConcurrent.kind !== "recorded") throw new Error("expected recorded");
  const recordedIds = afterConcurrent.state.leases[leaseConcurrent]?.pairingIds;
  expect(recordedIds).toHaveLength(2);
  // Redeem one of the two concurrent pairings, then launch a 3rd mint that races
  // with revocation: all pairings + redeemed session must be revoked and 3rd mint refused!
  redeemPairing(recordedIds?.[0] as string, ["concurrent-sess-1"]);
  let thirdEntered: () => void = () => undefined;
  let releaseThird: () => void = () => undefined;
  const thirdEnteredPromise = new Promise<void>((resolve) => {
    thirdEntered = resolve;
  });
  const thirdGate = new Promise<void>((resolve) => {
    releaseThird = resolve;
  });
  state.onBeforeMint = async () => {
    thirdEntered();
    await thirdGate;
  };
  const m3 = mintNativeChatPairing(sameLeasePayload, preRevokeSeams);
  await thirdEnteredPromise;
  const revConcurrent = await revokeNativeChatLeases(preRevokeSeams, {
    leaseId: leaseConcurrent,
  });
  expect(revConcurrent).toEqual({
    result: "revoked",
    revokedLeases: 1,
    revokedSessions: 1,
  });
  releaseThird();
  const r3 = await m3;
  state.onBeforeMint = null;
  expect(r3).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  // Every pairing (including the 2nd unspent + 3rd racing) and live session is gone!
  expect(state.pairings.size).toBe(0);
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
});

test("decision 0252 <= 300s end-to-end budget: local ceiling clamps to <= 240s, expired leases revoke BEFORE helper checks, helper checks run concurrently with 2s timeout, and T3 revokes use 5s timeout", async () => {
  expect(maxEffectiveNativeChatLeaseSeconds).toBe(240);
  expect(nativeChatEnforcementBudgetSeconds).toBe(60);
  expect(
    maxEffectiveNativeChatLeaseSeconds + nativeChatEnforcementBudgetSeconds,
  ).toBe(300);
  expect(nativeChatHelperTimeoutMs).toBe(2_000);
  expect(nativeChatCliRevokeTimeoutMs).toBe(5_000);

  const { state, tools, redeemPairing } = await createFakeWorld();
  const expiredLease = "lease_expired_first_01234567890";
  const activeLeases = [
    "lease_active_multi_01_0123456789",
    "lease_active_multi_02_0123456789",
    "lease_active_multi_03_0123456789",
    "lease_active_multi_04_0123456789",
    "lease_active_multi_05_0123456789",
  ];

  // Seed 1 already-expired lease AND 5 active leases (all originally granted
  // 300s by helper, clamped by Launchpad to 240s).
  const eventTimeline: string[] = [];
  let inFlightHelper = 0;
  let peakInFlightHelper = 0;
  let releaseAllHelperChecks: () => void = () => undefined;
  let allFiveHelperStarted: () => void = () => undefined;
  const allFiveStartedPromise = new Promise<void>((resolve) => {
    allFiveHelperStarted = resolve;
  });
  const helperGate = new Promise<void>((resolve) => {
    releaseAllHelperChecks = resolve;
  });

  // Record when T3 session revoke runs relative to helper fetches.
  const wrappedTools: ToolsEnvironment = {
    ...tools,
    run: async (command, timeoutMs, env) => {
      if (command[2] === "session" && command[3] === "revoke") {
        eventTimeline.push(`t3-session-revoke:${command.at(-1)}`);
      }
      return tools.run(command, timeoutMs, env);
    },
  };

  let helperOutage = false;
  const seams: NativeChatPairingSeams = {
    tools: wrappedTools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
    fetcher: async (input, init) => {
      const id = input.split("/").at(-1) ?? "";
      eventTimeline.push(`helper-start:${id}`);
      // Verify every helper check carries an AbortSignal (2s timeout).
      expect(init.signal).toBeDefined();
      if (helperOutage) throw new TypeError("connect ECONNREFUSED");
      inFlightHelper += 1;
      peakInFlightHelper = Math.max(peakInFlightHelper, inFlightHelper);
      if (inFlightHelper === activeLeases.length) allFiveHelperStarted();
      await helperGate;
      inFlightHelper -= 1;
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        // Helper returns full 300s; Launchpad MUST clamp stored expiresAt to <= 240s!
        expiresAt: iso(state.now + 300 * second),
        sessionExpiresAt: iso(startMs + 8 * hour),
      });
    },
  };

  // Mint expiredLease with incoming 300s -> returned & stored leaseExpiresAt MUST be 240s!
  const minted = await mintNativeChatPairing(
    {
      leaseId: expiredLease,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
    },
    seams,
  );
  expect(minted.kind).toBe("issued");
  if (minted.kind !== "issued") throw new Error("expected issued");
  expect(minted.leaseExpiresAt).toBe(iso(startMs + 240 * second));
  const pairExp = [...state.pairings.values()][0];
  if (!pairExp) throw new Error("expected pairing");
  redeemPairing(pairExp.id, ["expired-sess-1"]);

  // Write the 5 active leases alongside expiredLease, then advance clock past 240s
  // (simulating lost push-revoke right after renewal + 15s polling tick!).
  const current = await readNativeChatLeasesState(state.home, uid);
  if (current.kind !== "recorded") throw new Error("expected recorded");
  const extraRecords: Record<string, NativeChatLeaseRecord> = {};
  for (const id of activeLeases) {
    extraRecords[id] = {
      leaseId: id,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      issuedAt: iso(startMs + 100 * second),
      expiresAt: iso(startMs + 340 * second),
      sessionExpiresAt: iso(startMs + 8 * hour),
      pairingIds: [],
      revoking: false,
    };
  }
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: { ...current.state.leases, ...extraRecords },
    revokedLeases: current.state.revokedLeases,
    revocationSeq: current.state.revocationSeq,
  });

  // Worst-case lost push-revoke: renewal at t=0 -> clamped local deadline at t=240s;
  // next 15s polling tick runs at t=255s.
  state.now = startMs + 255 * second;
  state.commandTimeouts.length = 0;

  const enforcePromise = enforceNativeChatLeases(seams);
  // Wait for all 5 active leases to hit the helper SIMULTANEOUSLY (proving Promise.all concurrency!).
  await allFiveStartedPromise;
  expect(peakInFlightHelper).toBe(activeLeases.length);
  // Crucially: expiredLease's T3 revocation MUST have already happened BEFORE any
  // helper HTTP call started!
  const revokeIdx = eventTimeline.indexOf("t3-session-revoke:expired-sess-1");
  const firstHelperIdx = eventTimeline.findIndex((e) =>
    e.startsWith("helper-start:"),
  );
  expect(revokeIdx).toBeGreaterThanOrEqual(0);
  expect(firstHelperIdx).toBeGreaterThan(revokeIdx);

  releaseAllHelperChecks();
  const report = await enforcePromise;
  expect(report).toMatchObject({
    result: "enforced",
    activeLeases: 5,
    expiredLeases: 1,
    revokedLeases: 1,
    revokedSessions: 1,
  });

  // Verify T3 revocation CLI calls used the tight 5s timeout (`nativeChatCliRevokeTimeoutMs`).
  const revokeTimeouts = state.commandTimeouts.filter(
    (entry) =>
      entry.command[1] === "auth" &&
      (entry.command[3] === "revoke" || entry.command[3] === "list"),
  );
  expect(revokeTimeouts.length).toBeGreaterThanOrEqual(2);
  for (const entry of revokeTimeouts) {
    expect(entry.timeoutMs).toBe(nativeChatCliRevokeTimeoutMs);
  }

  // Verify renewed active leases were clamped to `state.now + 240s` (NOT + 300s).
  const afterRenew = await readNativeChatLeasesState(state.home, uid);
  if (afterRenew.kind !== "recorded") throw new Error("expected recorded");
  for (const id of activeLeases) {
    expect(afterRenew.state.leases[id]?.expiresAt).toBe(
      iso(state.now + maxEffectiveNativeChatLeaseMs),
    );
  }

  // Now simulate helper outage immediately after renewal (lost push-revoke):
  // advancing 240s + 15s tick -> ALL 5 active leases revoke locally within <= 255s
  // (+ <= 15s CLI revoke + <= 30s T3 SSE re-check = <= 300s total!).
  helperOutage = true;
  for (const id of activeLeases) {
    state.sessions.push({
      sessionId: `sess-${id}`,
      subject: nativeLeaseSessionSubject(id),
      client: { label: "Lazurio App" },
      issuedAt: iso(startMs),
      expiresAt: iso(startMs + 8 * hour),
    });
  }
  const renewedAtMs = state.now;
  state.now =
    renewedAtMs + maxEffectiveNativeChatLeaseMs + nativeChatLeaseEnforceEveryMs;
  const outageReport = await enforceNativeChatLeases(seams);
  expect(outageReport).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    expiredLeases: 5,
    revokedLeases: 5,
    revokedSessions: 5,
  });
  const worstCaseTotalSec =
    (state.now - renewedAtMs) / 1_000 +
    15 + // concurrent CLI revoke budget
    30; // T3 SSE re-check window
  expect(worstCaseTotalSec).toBeLessThanOrEqual(300);
});

test("startup enforcement fails closed on t3-missing, busy lock, and revocation failures, allows empty Environment with 0 spawns, and recovers cleanly once T3 succeeds", async () => {
  const { state, tools } = await createFakeWorld();
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-native-startup-")),
  );
  directories.push(parent);
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const machine = organizationWithEntry(port);
  const preset = "hosted-organization-personal";
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform)),
  });

  // 1. Missing state file (empty Environment): succeeds with ZERO t3 spawns,
  //    even when `t3` is absent from PATH!
  const missingT3Tools: ToolsEnvironment = {
    ...tools,
    path: join(state.home, "empty-bin"),
  };
  const missingReport = await enforceNativeChatStartup({
    tools: missingT3Tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
  });
  expect(missingReport.result).toBe("enforced");
  expect(state.commands).toHaveLength(0);

  // Seed an offline-expired lease and matching session.
  const expiredLeaseId = "lease_startup_offline_012345678";
  state.sessions.push({
    sessionId: "startup-expired-sess-1",
    subject: nativeLeaseSessionSubject(expiredLeaseId),
    client: { label: "Lazurio App" },
    issuedAt: iso(startMs - 30 * minute),
    expiresAt: iso(startMs + 7 * hour),
  });
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: {
      [expiredLeaseId]: {
        leaseId: expiredLeaseId,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        issuedAt: iso(startMs - 30 * minute),
        expiresAt: iso(startMs - 10 * minute),
        sessionExpiresAt: iso(startMs + 7 * hour),
        pairingIds: [],
        revoking: false,
      },
    },
  });

  const startWith = (customTools: ToolsEnvironment, lockTimeoutMs?: number) =>
    startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {
        now: () => state.now,
        nativeChatPairing: {
          leaseCheckUrl: helperUrl,
          assignedSubject: subjectAlice,
          machineKind: "workspace-vm",
          enforceEveryMs: 60_000,
          ...(lockTimeoutMs !== undefined ? { lockTimeoutMs } : {}),
        },
      },
      customTools,
    );

  // 2. `t3-missing` with persisted expired lease -> refuses startup BEFORE binding!
  await expect(startWith(missingT3Tools)).rejects.toMatchObject({
    name: "NativeChatStartupEnforceError",
    reason: "t3-missing",
  });
  await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();

  // 3. `busy` lock with persisted expired lease -> refuses startup BEFORE binding!
  const lockPath = join(
    state.home,
    ".local",
    "state",
    "lazurio",
    "native-chat-leases.lock",
  );
  const heldLock = await acquireFileLock(lockPath, { timeoutMs: 1_000 });
  try {
    await expect(startWith(tools, 50)).rejects.toMatchObject({
      name: "NativeChatStartupEnforceError",
      reason: "busy",
    });
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
  } finally {
    await heldLock.release();
  }

  // 4. Session revocation failure (`pendingRetries > 0`) -> refuses startup!
  state.sessionRevokeFails = true;
  let caughtErr: unknown = null;
  try {
    await startWith(tools);
  } catch (err) {
    caughtErr = err;
  }
  expect(caughtErr).toBeInstanceOf(NativeChatStartupEnforceError);
  expect((caughtErr as NativeChatStartupEnforceError).reason).toBe("failed");
  expect(
    (caughtErr as NativeChatStartupEnforceError).report?.pendingRetries,
  ).toBe(1);
  await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();

  // 5. Recovery on next start once T3 succeeds -> revokes pending expired session
  //    and binds/serves cleanly!
  state.sessionRevokeFails = false;
  const recovered = await startWith(tools);
  stops.push(() => recovered.close());
  expect(state.revokedSessionIds).toContain("startup-expired-sess-1");
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
  await recovered.close();
  stops.pop();

  // 6. Damaged state: fails closed when T3 fails, recovers cleanly when T3 succeeds.
  state.sessions.push({
    sessionId: "damaged-startup-sess-1",
    subject: nativeLeaseSessionSubject(leaseB),
    client: { label: "Lazurio App" },
    issuedAt: iso(startMs),
    expiresAt: iso(startMs + hour),
  });
  await writeFile(nativeChatLeasesStatePath(state.home), "{corrupt-json");
  state.sessionRevokeFails = true;
  await expect(startWith(tools)).rejects.toMatchObject({
    name: "NativeChatStartupEnforceError",
    reason: "failed",
  });
  state.sessionRevokeFails = false;
  const afterDamaged = await startWith(tools);
  stops.push(() => afterDamaged.close());
  expect(state.revokedSessionIds).toContain("damaged-startup-sess-1");
  expect(state.sessions.map((s) => s.sessionId)).toEqual([
    "browser-sess-1",
    "peerlink-sess-1",
  ]);
}, 15_000);

test("delayed creation and delayed redemption never exceed --session-expires-at or the 8-hour ceiling, and post-mint delay past deadline revokes and refuses 403", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };

  // Case 1: Full 8-hour wall with +5s subprocess creation delay inside onBeforeMint
  // AND delayed redemption at t + 59s right before pairing expiry!
  // Because T3 binds the EXACT absolute `--session-expires-at` (`startMs + 240s <= wall8h`),
  // neither the +5s creation delay nor the +59s redemption delay can push session
  // expiry 1 ms past the clamped absolute lease deadline or the 8-hour ceiling!
  const lease8h = "lease_delay_8h_0123456789abcdef";
  const wall8h = startMs + 8 * hour;
  const clamped240 = startMs + 240 * second;
  state.onBeforeMint = async () => {
    state.now += 5 * second; // +5s delay BEFORE T3 creates the pairing!
  };
  const res8h = await mintNativeChatPairing(
    {
      leaseId: lease8h,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(wall8h),
    },
    seams,
  );
  state.onBeforeMint = null;
  expect(res8h.kind).toBe("issued");
  if (res8h.kind !== "issued") throw new Error("expected issued");
  expect(res8h.leaseExpiresAt).toBe(iso(clamped240));
  const pair8h = [...state.pairings.values()].find(
    (p) => p.leaseId === lease8h,
  );
  if (!pair8h) throw new Error("expected pairing for 8h lease");
  expect(pair8h.pairingTtlSeconds).toBe(60);
  expect(pair8h.sessionExpiresAt).toBe(iso(clamped240));
  // Redeem at t + 59s right before pairing expiry:
  state.now = startMs + 59 * second;
  redeemPairing(pair8h.id, ["sess-delay-8h"]);
  const sess8h = state.sessions.find((s) => s.sessionId === "sess-delay-8h");
  expect(sess8h?.expiresAt).toBe(iso(clamped240));
  expect(Date.parse(sess8h?.expiresAt as string)).toBeLessThanOrEqual(wall8h);
  expect(Date.parse(sess8h?.expiresAt as string) - startMs).toBe(
    maxEffectiveNativeChatLeaseMs,
  );

  // Case 2: Near the 8-hour wall (90.8s remaining) with +5s mint creation delay
  // AND redemption at t + 59s -> session expiresAt equals EXACT wall90 (never 1ms past)!
  const lease90s = "lease_delay_90s_0123456789abcde";
  const now90 = state.now;
  const wall90 = now90 + 90 * second + 800;
  state.onBeforeMint = async () => {
    state.now += 5 * second;
  };
  const res90 = await mintNativeChatPairing(
    {
      leaseId: lease90s,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(now90 + 300 * second),
      sessionExpiresAt: iso(wall90),
    },
    seams,
  );
  state.onBeforeMint = null;
  expect(res90.kind).toBe("issued");
  const pair90 = [...state.pairings.values()].find(
    (p) => p.leaseId === lease90s,
  );
  if (!pair90) throw new Error("expected pairing for 90s lease");
  expect(pair90.pairingTtlSeconds).toBe(60);
  expect(pair90.sessionExpiresAt).toBe(iso(wall90));
  state.now = now90 + 59 * second;
  redeemPairing(pair90.id, ["sess-delay-90s"]);
  const sess90 = state.sessions.find((s) => s.sessionId === "sess-delay-90s");
  expect(sess90?.expiresAt).toBe(iso(wall90));
  expect(Date.parse(sess90?.expiresAt as string)).toBeLessThanOrEqual(wall90);

  // Case 3: Short 10.5s remaining window -> --ttl 10s, --session-expires-at = wall10.
  // Delayed creation (+3s) and redemption at +9s -> expiresAt === EXACT wall10;
  // redeeming at or after wall10 is refused by T3!
  const lease10s = "lease_delay_10s_0123456789abcde";
  const now10 = state.now;
  const wall10 = now10 + 10 * second + 500;
  state.onBeforeMint = async () => {
    state.now += 3 * second;
  };
  const res10 = await mintNativeChatPairing(
    {
      leaseId: lease10s,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(wall10),
      sessionExpiresAt: iso(wall10),
    },
    seams,
  );
  state.onBeforeMint = null;
  expect(res10.kind).toBe("issued");
  if (res10.kind !== "issued") throw new Error("expected issued");
  // Returned pairing `expiresAt` is clamped to `<= leaseExpiresAt` even though
  // T3 created the pairing 3s late!
  expect(Date.parse(res10.expiresAt)).toBeLessThanOrEqual(wall10);
  const pair10 = [...state.pairings.values()].find(
    (p) => p.leaseId === lease10s,
  );
  if (!pair10) throw new Error("expected pairing for 10s lease");
  expect(pair10.pairingTtlSeconds).toBe(10);
  expect(pair10.sessionExpiresAt).toBe(iso(wall10));
  state.now = now10 + 9 * second;
  redeemPairing(pair10.id, ["sess-delay-10s"]);
  const sess10 = state.sessions.find((s) => s.sessionId === "sess-delay-10s");
  expect(sess10?.expiresAt).toBe(iso(wall10));

  // Case 4: Mint subprocess delayed PAST `clampedLeaseExpiresAtMs`!
  // Launchpad detects `now() >= clampedLeaseExpiresAtMs` AFTER `t3 lazurio pairing`
  // returns, immediately revokes the minted pairing ID, and refuses with 403 `lease-expired`!
  const leasePast = "lease_delay_past_0123456789abcd";
  const nowPast = state.now;
  const wallPast = nowPast + 10 * second;
  const revokedBeforePast = state.revokedPairingIds.length;
  state.onBeforeMint = async () => {
    state.now += 11 * second; // subprocess execution delayed past wallPast!
  };
  const resPast = await mintNativeChatPairing(
    {
      leaseId: leasePast,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(wallPast),
      sessionExpiresAt: iso(wallPast),
    },
    seams,
  );
  state.onBeforeMint = null;
  expect(resPast).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-expired",
  });
  expect(state.pairings.size).toBe(0);
  expect(state.revokedPairingIds.length).toBe(revokedBeforePast + 1);

  // Case 5: < 1s remaining window (900ms) -> refused with 403 `lease-expired` and
  // zero `t3 lazurio pairing` spawns!
  const leaseTooShort = "lease_delay_1s_0123456789abcdef";
  const nowShort = state.now;
  const cmdsBeforeShort = state.commands.length;
  const resShort = await mintNativeChatPairing(
    {
      leaseId: leaseTooShort,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(nowShort + 900),
      sessionExpiresAt: iso(nowShort + 900),
    },
    seams,
  );
  expect(resShort).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-expired",
  });
  expect(state.commands.length).toBe(cmdsBeforeShort);
});

test("target-side fail-closed <= 300s deadline under repeated T3 revoke failures AND normal lease-extend renewal up to the 8h wall", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const helperLeases = new Map<
    string,
    {
      active: boolean;
      subject: string;
      grant: NativeChatGrant;
      expiresAt: string;
      sessionExpiresAt: string;
      organization: string;
    }
  >();

  // Simulated target-side T3 enforcement model:
  // - Live WS/RPC transfers bytes iff session exists AND `tMs < Date.parse(session.expiresAt)`
  //   (`SessionStore.awaitInvalidation` re-reads `auth_sessions.expires_at` in SQLite).
  // - Linked-thread SSE streams re-check at most every 30s (`expiresAt + 30s`).
  const canTransferWsByteAt = (sessionId: string, tMs: number): boolean => {
    const sess = state.sessions.find((s) => s.sessionId === sessionId);
    return sess !== undefined && tMs < Date.parse(sess.expiresAt);
  };
  const lastSseTransferredByteAt = (sessionId: string): number | null => {
    const sess = state.sessions.find((s) => s.sessionId === sessionId);
    return sess === undefined ? null : Date.parse(sess.expiresAt) + 30 * second;
  };

  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const found = helperLeases.get(id);
      if (!found) return new Response("", { status: 404 });
      return Response.json(found);
    },
  };

  // --- Part 1: Normal multi-interval renewal up to the 8-hour wall (never past it!) ---
  const wall8h = startMs + 8 * hour;
  const mintedA = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(wall8h),
    },
    seams,
  );
  expect(mintedA.kind).toBe("issued");
  const pairA = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  if (!pairA) throw new Error("expected pairing for leaseA");
  redeemPairing(pairA.id, ["live-renew-sess"]);
  // Initial server-side expiresAt is strictly clamped to 240s — NEVER 8 hours!
  expect(
    state.sessions.find((s) => s.sessionId === "live-renew-sess")?.expiresAt,
  ).toBe(iso(startMs + 240 * second));

  // Renew continuously across the full 8-hour session lifetime (every 180s <= 240s)
  // up to the 8-hour wall: `lease-extend` advances `session.expiresAt` in place
  // across every interval and caps strictly at `wall8h` (never 1ms past!).
  for (
    let offsetMs = 180 * second;
    offsetMs < 8 * hour;
    offsetMs += 180 * second
  ) {
    state.now = startMs + offsetMs;
    helperLeases.set(leaseA, {
      active: true,
      subject: subjectAlice,
      grant: "assignee",
      organization: orgExample,
      expiresAt: iso(state.now + 300 * second),
      sessionExpiresAt: iso(wall8h),
    });
    const tick = await enforceNativeChatLeases(seams);
    expect(tick.result).toBe("enforced");
    const expectedExp = Math.min(state.now + 240 * second, wall8h);
    const live = state.sessions.find((s) => s.sessionId === "live-renew-sess");
    expect(live?.expiresAt).toBe(iso(expectedExp));
    expect(Date.parse(live?.expiresAt as string)).toBeLessThanOrEqual(wall8h);
    expect(canTransferWsByteAt("live-renew-sess", state.now)).toBe(true);
  }
  // Final renewal 10s before the 8h wall still caps strictly at `wall8h`!
  state.now = wall8h - 10 * second;
  helperLeases.set(leaseA, {
    active: true,
    subject: subjectAlice,
    grant: "assignee",
    organization: orgExample,
    expiresAt: iso(state.now + 300 * second),
    sessionExpiresAt: iso(wall8h),
  });
  expect((await enforceNativeChatLeases(seams)).result).toBe("enforced");
  expect(
    state.sessions.find((s) => s.sessionId === "live-renew-sess")?.expiresAt,
  ).toBe(iso(wall8h));
  // At exact 8h wall, session stops transferring even before revoke runs!
  expect(canTransferWsByteAt("live-renew-sess", wall8h)).toBe(false);

  // Failed `lease-extend` keeps the shorter local `lease.expiresAt` bound!
  state.now = startMs + 8 * hour + 10 * second;
  helperLeases.delete(leaseA);
  await enforceNativeChatLeases(seams); // clean up leaseA

  const tBase = state.now;
  const leaseExtFail = "lease_extend_fail_0123456789abc";
  await mintNativeChatPairing(
    {
      leaseId: leaseExtFail,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(tBase + 300 * second),
      sessionExpiresAt: iso(tBase + 4 * hour),
    },
    seams,
  );
  const pairExt = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseExtFail,
  );
  if (!pairExt) throw new Error("expected pairing");
  redeemPairing(pairExt.id, ["sess-ext-fail"]);
  state.now = tBase + 60 * second;
  helperLeases.set(leaseExtFail, {
    active: true,
    subject: subjectAlice,
    grant: "assignee",
    organization: orgExample,
    expiresAt: iso(state.now + 300 * second),
    sessionExpiresAt: iso(tBase + 4 * hour),
  });
  state.leaseExtendFails = true;
  await enforceNativeChatLeases(seams);
  const stateAfterExtFail = await readNativeChatLeasesState(state.home, uid);
  if (stateAfterExtFail.kind !== "recorded")
    throw new Error("expected recorded");
  // Neither stored lease nor T3 session advanced past the original `tBase + 240s`!
  expect(stateAfterExtFail.state.leases[leaseExtFail]?.expiresAt).toBe(
    iso(tBase + 240 * second),
  );
  expect(
    state.sessions.find((s) => s.sessionId === "sess-ext-fail")?.expiresAt,
  ).toBe(iso(tBase + 240 * second));
  state.leaseExtendFails = false;
  helperLeases.delete(leaseExtFail);
  await enforceNativeChatLeases(seams);

  // --- Part 2: Repeated T3 `session revoke` failures — fail-closed last transferred byte <= 270s <= 300s! ---
  const t0 = state.now;
  const mintB = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      username: null,
      expiresAt: iso(t0 + 300 * second),
      sessionExpiresAt: iso(t0 + 8 * hour),
    },
    seams,
  );
  expect(mintB.kind).toBe("issued");
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB) throw new Error("expected pairing for leaseB");
  redeemPairing(pairB.id, ["fail-closed-sess-1"]);

  // Confirm one renewal at `lastRenewalMs = t0 + 60s` -> session expiresAt = lastRenewalMs + 240s.
  const lastRenewalMs = t0 + 60 * second;
  state.now = lastRenewalMs;
  helperLeases.set(leaseB, {
    active: true,
    subject: subjectBob,
    grant: "service",
    organization: orgExample,
    expiresAt: iso(lastRenewalMs + 300 * second),
    sessionExpiresAt: iso(t0 + 8 * hour),
  });
  expect((await enforceNativeChatLeases(seams)).result).toBe("enforced");
  const expectedHardDeadlineMs = lastRenewalMs + maxEffectiveNativeChatLeaseMs;
  expect(
    state.sessions.find((s) => s.sessionId === "fail-closed-sess-1")?.expiresAt,
  ).toBe(iso(expectedHardDeadlineMs));

  // Now EVERY `t3 auth session revoke` call fails continuously, AND leaseB is revoked
  // (explicit revoke + helper 404 + repeated 15s enforcement retries)!
  state.sessionRevokeFails = true;
  helperLeases.delete(leaseB);
  const extendCountAtRevoke = state.leaseExtendCalls.length;

  state.now = lastRenewalMs + 5 * second;
  const revFailed = await revokeNativeChatLeases(seams, { leaseId: leaseB });
  expect(revFailed.result).toBe("failed");

  // Run repeated 15s enforcement ticks across the entire 300s window while revoke keeps failing:
  for (let elapsedSec = 15; elapsedSec <= 300; elapsedSec += 15) {
    state.now = lastRenewalMs + elapsedSec * second;
    const retryTick = await enforceNativeChatLeases(seams);
    expect(retryTick).toMatchObject({ result: "failed", pendingRetries: 1 });
  }

  // Zero `lease-extend` calls ever ran after revocation!
  expect(state.leaseExtendCalls.length).toBe(extendCountAtRevoke);
  // Even though `t3 auth session revoke` failed every single time (so the row is still present
  // in T3's table), its target-side `auth_sessions.expires_at` NEVER exceeded `lastRenewalMs + 240s`!
  const frozenSession = state.sessions.find(
    (s) => s.sessionId === "fail-closed-sess-1",
  );
  expect(frozenSession?.expiresAt).toBe(iso(expectedHardDeadlineMs));
  // Last transferred byte on WS/RPC is strictly `<= lastRenewalMs + 240s`:
  expect(
    canTransferWsByteAt("fail-closed-sess-1", expectedHardDeadlineMs - 1),
  ).toBe(true);
  expect(
    canTransferWsByteAt("fail-closed-sess-1", expectedHardDeadlineMs),
  ).toBe(false);
  // Last transferred byte on simulated 30s SSE stream is strictly `<= 270s <= 300s` after last renewal!
  const lastSseMs = lastSseTransferredByteAt("fail-closed-sess-1") as number;
  expect(lastSseMs - lastRenewalMs).toBe(270 * second);
  expect(lastSseMs - lastRenewalMs).toBeLessThanOrEqual(maxNativeChatLeaseMs);
});

test("minting requires a valid revocable pairingId, cleans up fail-closed on missing/invalid id or malformed JSON, and blocks revoke-before-redemption", async () => {
  // Unit assertions on `parseT3PairingOutput`:
  const validExp = iso(startMs + 60 * second);
  expect(
    parseT3PairingOutput(
      JSON.stringify({
        id: "pair_valid_1",
        credential: "NativePairToken_0123456789",
        expiresAt: validExp,
      }),
    ),
  ).toEqual({
    id: "pair_valid_1",
    credential: "NativePairToken_0123456789",
    expiresAt: validExp,
  });
  expect(
    parseT3PairingOutput(
      JSON.stringify({
        credential: "NativePairToken_0123456789",
        expiresAt: validExp,
      }),
    ),
  ).toBeNull();
  expect(
    parseT3PairingOutput(
      JSON.stringify({
        id: null,
        credential: "NativePairToken_0123456789",
        expiresAt: validExp,
      }),
    ),
  ).toBeNull();
  expect(
    parseT3PairingOutput(
      JSON.stringify({
        id: "invalid id/with/slashes",
        credential: "NativePairToken_0123456789",
        expiresAt: validExp,
      }),
    ),
  ).toBeNull();
  expect(parseT3PairingOutput("not-json-at-all")).toBeNull();

  const { state, tools, redeemPairing } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };

  // Seed a healthy active lease (`leaseB`) with an indexed pairing so we also prove
  // malformed cleanup on `leaseA` NEVER revokes another active lease's indexed pairing!
  const okB = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(okB.kind).toBe("issued");
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB) throw new Error("expected indexed pairing for leaseB");

  // 1. `t3 lazurio pairing` exits 0 with MISSING `id`: refuses 503 `t3-pairing-failed`,
  //    NEVER returns the credential, immediately revokes the unindexed pairing, and leaves
  //    leaseB's indexed pairing untouched!
  const leaseMissingId = "lease_missing_id_0123456789abcd";
  state.overrideMintStdout = ({ credential, expiresAt }) =>
    JSON.stringify({ credential, expiresAt });
  const missingRes = await mintNativeChatPairing(
    {
      leaseId: leaseMissingId,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(missingRes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  expect([...state.pairings.keys()]).toEqual([pairB.id]);

  // 2. `t3 lazurio pairing` exits 0 with INVALID `id` (malformed token): same fail-closed cleanup!
  const leaseInvalidId = "lease_invalid_id_0123456789abcd";
  state.overrideMintStdout = ({ credential, expiresAt }) =>
    JSON.stringify({ id: "bad/id with spaces", credential, expiresAt });
  const invalidRes = await mintNativeChatPairing(
    {
      leaseId: leaseInvalidId,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(invalidRes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  expect([...state.pairings.keys()]).toEqual([pairB.id]);

  // 3. `t3 lazurio pairing` exits 0 with malformed JSON AND `pairingRevokeFails = true`:
  //    refuses 503, durably marks lease `revoking: true` with the discovered unindexed
  //    pairingId so background enforcement revokes it once T3 recovers!
  const leaseMalformedRetry = "lease_malformed_retry_012345678";
  state.overrideMintStdout = () => "{corrupt-output";
  state.pairingRevokeFails = true;
  const malformedRes = await mintNativeChatPairing(
    {
      leaseId: leaseMalformedRetry,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  state.overrideMintStdout = null;
  expect(malformedRes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  const pendingCleanupState = await readNativeChatLeasesState(state.home, uid);
  if (pendingCleanupState.kind !== "recorded")
    throw new Error("expected recorded");
  expect(pendingCleanupState.state.leases[leaseMalformedRetry]?.revoking).toBe(
    true,
  );
  expect(
    pendingCleanupState.state.leases[leaseMalformedRetry]?.pairingIds.length,
  ).toBe(1);

  state.pairingRevokeFails = false;
  const recovery = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(recovery).toMatchObject({
    result: "enforced",
    revokedLeases: 1,
    pendingRetries: 0,
  });
  expect([...state.pairings.keys()]).toEqual([pairB.id]);

  // 4. Revoke-before-redemption: valid mint ALWAYS indexes `pairingId`; revoking the lease
  //    BEFORE redemption revokes that `pairingId` so the credential CANNOT be redeemed!
  const revBeforeRedeem = await revokeNativeChatLeases(seams, {
    leaseId: leaseB,
  });
  expect(revBeforeRedeem).toEqual({
    result: "revoked",
    revokedLeases: 1,
    revokedSessions: 0,
  });
  expect(state.pairings.size).toBe(0);
  expect(() => redeemPairing(pairB.id, ["should-never-exist"])).toThrow();
  expect(
    state.sessions.find((s) => s.sessionId === "should-never-exist"),
  ).toBeUndefined();
});

test("cross-lease malformed-output cleanup never sweeps another lease's in-flight mint (both without and with pairing subject)", async () => {
  // Unit checks for strict lease-scoped pairing subject matching and parsing.
  expect(
    pairingSubjectMatchesLease(`lazurio-native-lease:${leaseA}`, leaseA),
  ).toBe(true);
  expect(
    pairingSubjectMatchesLease(
      `lazurio-native-lease:${leaseA};exp=1796645040000`,
      leaseA,
    ),
  ).toBe(true);
  expect(
    pairingSubjectMatchesLease(
      `lazurio-native-lease:${leaseA}_extra;exp=1796645040000`,
      leaseA,
    ),
  ).toBe(false);
  expect(
    pairingSubjectMatchesLease(
      `lazurio-native-lease:${leaseB};exp=1796645040000`,
      leaseA,
    ),
  ).toBe(false);
  expect(
    parseT3PairingList(
      JSON.stringify([
        {
          id: "pair_1",
          label: "Lazurio App",
          subject: `lazurio-native-lease:${leaseA};exp=1796645040000`,
        },
        { id: "pair_2", label: "Lazurio App" },
      ]),
    ),
  ).toEqual([
    {
      id: "pair_1",
      label: "Lazurio App",
      subject: `lazurio-native-lease:${leaseA};exp=1796645040000`,
    },
    { id: "pair_2", label: "Lazurio App", subject: null },
  ]);

  // Part 1: Current T3 `auth pairing list --json` (omits `subject`).
  // Lease B creates a valid pairing outside the lock and pauses BEFORE Step 3;
  // Lease A suffers malformed output and runs cleanup while Lease B is still
  // in-flight. Lease A MUST NOT revoke Lease B's pairing; once Lease B records
  // its pairing ID, enforcement sweeps ONLY Lease A's unindexed pairing and
  // Lease B's credential remains redeemable!
  const worldNoSubj = await createFakeWorld();
  const seamsNoSubj: NativeChatPairingSeams = {
    tools: worldNoSubj.tools,
    now: () => worldNoSubj.state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };
  let leaseBMinted: () => void = () => undefined;
  let releaseLeaseB: () => void = () => undefined;
  let pairBId = "";
  let pairAId = "";
  const leaseBMintedPromise = new Promise<void>((resolve) => {
    leaseBMinted = resolve;
  });
  const leaseBGate = new Promise<void>((resolve) => {
    releaseLeaseB = resolve;
  });

  worldNoSubj.state.onAfterMint = async ({ id, leaseId }) => {
    if (leaseId === leaseB) {
      pairBId = id;
      leaseBMinted();
      await leaseBGate;
    } else if (leaseId === leaseA) {
      pairAId = id;
    }
  };
  worldNoSubj.state.overrideMintStdout = ({
    id,
    credential,
    label,
    expiresAt,
    leaseId,
  }) => {
    if (leaseId === leaseA) return "{malformed-leaseA-output";
    return JSON.stringify({ id, credential, label, expiresAt });
  };

  const mintBPromise = mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seamsNoSubj,
  );
  await leaseBMintedPromise;

  // Lease A fails with malformed output BEFORE Lease B acquires Step 3 lock!
  const mintARes = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seamsNoSubj,
  );
  expect(mintARes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  // Lease B's in-flight pairing was NOT revoked!
  expect(worldNoSubj.state.pairings.has(pairBId)).toBe(true);
  expect(worldNoSubj.state.revokedPairingIds).not.toContain(pairBId);
  // Lease A durably recorded `revoking: true, pairingSweepPending: true`.
  const midState = await readNativeChatLeasesState(worldNoSubj.state.home, uid);
  if (midState.kind !== "recorded") throw new Error("expected recorded");
  expect(midState.state.leases[leaseA]?.revoking).toBe(true);
  expect(midState.state.leases[leaseA]?.pairingSweepPending).toBe(true);
  expect(
    Object.keys(midState.state.leases[leaseB]?.inFlightMints ?? {}),
  ).toHaveLength(1);

  // Lease B resumes, acquires Step 3 lock, records pairBId, clears inFlightMints.
  releaseLeaseB();
  const mintBRes = await mintBPromise;
  worldNoSubj.state.onAfterMint = null;
  worldNoSubj.state.overrideMintStdout = null;
  expect(mintBRes.kind).toBe("issued");
  const afterBState = await readNativeChatLeasesState(
    worldNoSubj.state.home,
    uid,
  );
  if (afterBState.kind !== "recorded") throw new Error("expected recorded");
  expect(afterBState.state.leases[leaseB]?.pairingIds).toEqual([pairBId]);
  expect(afterBState.state.leases[leaseB]?.inFlightMints).toBeUndefined();

  // Enforcement now sweeps ONLY Lease A's unindexed pairing (`pairAId`), leaving
  // Lease B's unspent indexed pairing (`pairBId`) intact and redeemable!
  const sweepReport = await enforceNativeChatLeases(seamsNoSubj, {
    skipHelperRefresh: true,
  });
  expect(sweepReport).toMatchObject({
    result: "enforced",
    revokedLeases: 1,
    pendingRetries: 0,
    activeLeases: 1,
  });
  expect(worldNoSubj.state.revokedPairingIds).toContain(pairAId);
  expect(worldNoSubj.state.revokedPairingIds).not.toContain(pairBId);
  expect([...worldNoSubj.state.pairings.keys()]).toEqual([pairBId]);
  worldNoSubj.redeemPairing(pairBId, ["sess-leaseB-redeemed"]);
  expect(
    worldNoSubj.state.sessions.find(
      (s) => s.sessionId === "sess-leaseB-redeemed",
    )?.subject,
  ).toBe(nativeLeaseSessionSubject(leaseB));

  // Part 2: When T3 `auth pairing list --json` includes `subject`, Lease A
  // revokes ONLY Lease A's pairing immediately even while Lease B is still
  // paused mid-mint, and Lease B still returns a redeemable credential!
  const worldWithSubj = await createFakeWorld();
  worldWithSubj.state.pairingListIncludesSubject = true;
  const seamsWithSubj: NativeChatPairingSeams = {
    tools: worldWithSubj.tools,
    now: () => worldWithSubj.state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };
  let leaseBSubjMinted: () => void = () => undefined;
  let releaseLeaseBSubj: () => void = () => undefined;
  let pairBSubjId = "";
  let pairASubjId = "";
  const leaseBSubjMintedPromise = new Promise<void>((resolve) => {
    leaseBSubjMinted = resolve;
  });
  const leaseBSubjGate = new Promise<void>((resolve) => {
    releaseLeaseBSubj = resolve;
  });
  worldWithSubj.state.onAfterMint = async ({ id, leaseId }) => {
    if (leaseId === leaseB) {
      pairBSubjId = id;
      leaseBSubjMinted();
      await leaseBSubjGate;
    } else if (leaseId === leaseA) {
      pairASubjId = id;
    }
  };
  worldWithSubj.state.overrideMintStdout = ({
    id,
    credential,
    label,
    expiresAt,
    leaseId,
  }) => {
    if (leaseId === leaseA) return "{malformed-leaseA-subj";
    return JSON.stringify({ id, credential, label, expiresAt });
  };

  const mintBSubjPromise = mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectBob,
      organization: orgExample,
      grant: "service",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seamsWithSubj,
  );
  await leaseBSubjMintedPromise;

  const mintASubjRes = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seamsWithSubj,
  );
  expect(mintASubjRes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  // Lease A revoked ONLY `pairASubjId` immediately and left `pairBSubjId` live!
  expect(worldWithSubj.state.revokedPairingIds).toEqual([pairASubjId]);
  expect([...worldWithSubj.state.pairings.keys()]).toEqual([pairBSubjId]);
  const midSubjState = await readNativeChatLeasesState(
    worldWithSubj.state.home,
    uid,
  );
  if (midSubjState.kind !== "recorded") throw new Error("expected recorded");
  expect(midSubjState.state.leases[leaseA]).toBeUndefined();

  releaseLeaseBSubj();
  const mintBSubjRes = await mintBSubjPromise;
  expect(mintBSubjRes.kind).toBe("issued");
  worldWithSubj.redeemPairing(pairBSubjId, ["sess-leaseB-subj-redeemed"]);
  expect(
    worldWithSubj.state.sessions.find(
      (s) => s.sessionId === "sess-leaseB-subj-redeemed",
    )?.subject,
  ).toBe(nativeLeaseSessionSubject(leaseB));
});

test("pairingSweepPending persists across listPairings failures, lock-busy malformed cleanup, and crash recovery until discovery + revocation succeed", async () => {
  const { state, tools } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };

  // (a) `listPairings` fails during malformed-output cleanup -> lease MUST
  //     persist `revoking: true, pairingSweepPending: true`, NEVER delete while
  //     listing continues to fail, and then discover + revoke the unindexed
  //     pairing once `listPairings` recovers!
  const leaseListFail = "lease_list_fail_sweep_012345678";
  state.pairingListFails = true;
  state.overrideMintStdout = () => "{corrupt-list-fail";
  const listFailRes = await mintNativeChatPairing(
    {
      leaseId: leaseListFail,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: null,
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  state.overrideMintStdout = null;
  expect(listFailRes).toEqual({
    kind: "refused",
    status: 503,
    reason: "t3-pairing-failed",
  });
  expect(state.pairings.size).toBe(1);
  const unindexedId = [...state.pairings.keys()][0] as string;

  const afterListFail = await readNativeChatLeasesState(state.home, uid);
  if (afterListFail.kind !== "recorded") throw new Error("expected recorded");
  expect(afterListFail.state.leases[leaseListFail]).toMatchObject({
    revoking: true,
    pairingSweepPending: true,
    pairingIds: [],
  });

  // First retry while `listPairings` is STILL failing MUST NOT delete the lease!
  const retryStillFailing = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(retryStillFailing).toMatchObject({
    result: "failed",
    activeLeases: 1,
    revokedLeases: 0,
    pendingRetries: 1,
  });
  expect(state.pairings.has(unindexedId)).toBe(true);
  const stillPending = await readNativeChatLeasesState(state.home, uid);
  if (stillPending.kind !== "recorded") throw new Error("expected recorded");
  expect(stillPending.state.leases[leaseListFail]?.pairingSweepPending).toBe(
    true,
  );

  // Now `listPairings` recovers -> retry discovers & revokes `unindexedId` and
  // removes the lease cleanly!
  state.pairingListFails = false;
  const recovered = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(recovered).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    revokedLeases: 1,
    pendingRetries: 0,
  });
  expect(state.pairings.size).toBe(0);
  expect(state.revokedPairingIds).toContain(unindexedId);
  const afterRecovery = await readNativeChatLeasesState(state.home, uid);
  if (afterRecovery.kind !== "recorded") throw new Error("expected recorded");
  expect(afterRecovery.state.leases[leaseListFail]).toBeUndefined();

  // (b) Lock-busy path during malformed-output cleanup -> deferred recovery
  //     persists `pairingSweepPending: true` and sweeps the unindexed pairing
  //     immediately once the lock is released!
  const leaseBusyCleanup = "lease_busy_cleanup_0123456789ab";
  const lockPath = join(
    state.home,
    ".local",
    "state",
    "lazurio",
    "native-chat-leases.lock",
  );
  const heldLocks: Awaited<ReturnType<typeof acquireFileLock>>[] = [];
  let busyPairingId = "";
  state.onAfterMint = async ({ id, leaseId }) => {
    if (leaseId === leaseBusyCleanup) {
      busyPairingId = id;
      // Hold lock BEFORE `cleanupUnindexedMint` attempts to acquire it.
      heldLocks.push(await acquireFileLock(lockPath, { timeoutMs: 1_000 }));
    }
  };
  state.overrideMintStdout = () => "{corrupt-lock-busy";
  try {
    const busyRes = await mintNativeChatPairing(
      {
        leaseId: leaseBusyCleanup,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      { ...seams, lockTimeoutMs: 50 },
    );
    expect(busyRes).toEqual({
      kind: "refused",
      status: 503,
      reason: "t3-pairing-failed",
    });
    expect(state.pairings.has(busyPairingId)).toBe(true);
  } finally {
    state.onAfterMint = null;
    state.overrideMintStdout = null;
    for (const lock of heldLocks.splice(0)) await lock.release();
  }

  // Immediately after lock release (t + 0ms), enforcement drains deferred
  // lock-busy cleanup, sweeps `busyPairingId`, and clears `leaseBusyCleanup`!
  const afterBusyEnforce = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(afterBusyEnforce).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    revokedLeases: 1,
    pendingRetries: 0,
  });
  expect(state.pairings.size).toBe(0);
  expect(state.revokedPairingIds).toContain(busyPairingId);

  // (c) Simulated process crash leaving an abandoned `inFlightMints` marker on
  //     disk (no in-memory deferred queue): startup enforcement sweeps the
  //     orphaned unindexed pairing fail-closed!
  const leaseCrashed = "lease_crashed_mint_0123456789ab";
  state.pairings.set("pair-orphaned-crash", {
    id: "pair-orphaned-crash",
    credential: "OrphanedCrashToken_0123456789",
    label: "Lazurio App",
    leaseId: leaseCrashed,
    pairingTtlSeconds: 60,
    sessionExpiresAt: iso(startMs + 240 * second),
    expiresAt: iso(startMs + 60 * second),
  });
  await writeNativeChatLeasesState(state.home, {
    version: 1,
    leases: {
      [leaseCrashed]: {
        leaseId: leaseCrashed,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: null,
        issuedAt: iso(startMs),
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
        pairingIds: [],
        revoking: false,
        inFlightMints: { mint_abandoned_crash: iso(startMs + 60 * second) },
      },
    },
  });
  const startupCrashSweep = await enforceNativeChatStartup(seams);
  expect(startupCrashSweep).toMatchObject({
    result: "enforced",
    activeLeases: 0,
    revokedLeases: 1,
    pendingRetries: 0,
  });
  expect(state.pairings.size).toBe(0);
  expect(state.revokedPairingIds).toContain("pair-orphaned-crash");
});

test("same-lease remint extends live T3 sessions before advancing stored expiresAt, and keeps previous bound on extend failure so enforcement retries at the same helper deadline", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const helperDeadlines = new Map<string, string>();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const exp = helperDeadlines.get(id);
      if (!exp) return new Response("", { status: 404 });
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        expiresAt: exp,
        sessionExpiresAt: iso(startMs + 4 * hour),
      });
    },
  };

  // --- Case A: Live session at T+240s, remint arrives at T+60s with helper
  //     deadline T+360s (clamped T+300s) -> stored expiresAt stays T+240s until
  //     `lease-extend` succeeds, then both live session and stored lease move
  //     to T+300s!
  const firstMintA = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(firstMintA.kind).toBe("issued");
  const pairA1 = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  if (!pairA1) throw new Error("expected first pairing for leaseA");
  redeemPairing(pairA1.id, ["live-remint-sess-A"]);
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-A")?.expiresAt,
  ).toBe(iso(startMs + 240 * second));

  state.now = startMs + 60 * second;
  const helperDeadline = iso(startMs + 360 * second);
  const clampedNewDeadline = iso(startMs + 300 * second);
  helperDeadlines.set(leaseA, helperDeadline);

  let storedExpiresMidMint: string | undefined;
  state.onBeforeMint = async () => {
    const mid = await readNativeChatLeasesState(state.home, uid);
    if (mid.kind === "recorded") {
      storedExpiresMidMint = mid.state.leases[leaseA]?.expiresAt;
    }
  };
  const remintA = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: helperDeadline,
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  state.onBeforeMint = null;

  // Step 1 did NOT prematurely advance stored `expiresAt` before `lease-extend`!
  expect(storedExpiresMidMint).toBe(iso(startMs + 240 * second));
  expect(remintA.kind).toBe("issued");
  if (remintA.kind !== "issued") throw new Error("expected issued");
  expect(remintA.leaseExpiresAt).toBe(clampedNewDeadline);
  // Existing live session WAS extended via `t3 lazurio lease-extend`!
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-A")?.expiresAt,
  ).toBe(clampedNewDeadline);
  expect(
    state.leaseExtendCalls.some(
      (c) =>
        c.leaseId === leaseA &&
        c.expiresAt === clampedNewDeadline &&
        c.extended === 1,
    ),
  ).toBe(true);
  // Enforcement at the exact same helper deadline keeps the live session valid!
  const enforceA = await enforceNativeChatLeases(seams);
  expect(enforceA.result).toBe("enforced");
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-A")?.expiresAt,
  ).toBe(clampedNewDeadline);

  // --- Case B: Same-lease remint when `lease-extend` FAILS during remint ->
  //     stored `expiresAt` stays at T+240s, so enforcement at the EXACT SAME
  //     helper deadline T+360s sees `targetExpiresMs (T+300s) > storedExpiresMs (T+240s)`
  //     and extends the live session once `lease-extend` recovers!
  state.now = startMs;
  const firstMintB = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 300 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(firstMintB.kind).toBe("issued");
  const pairB1 = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB1) throw new Error("expected first pairing for leaseB");
  redeemPairing(pairB1.id, ["live-remint-sess-B"]);
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-B")?.expiresAt,
  ).toBe(iso(startMs + 240 * second));

  state.now = startMs + 60 * second;
  helperDeadlines.set(leaseB, helperDeadline);
  state.leaseExtendFails = true;
  const remintB = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: helperDeadline,
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(remintB.kind).toBe("issued");
  if (remintB.kind !== "issued") throw new Error("expected issued");
  // Stored `expiresAt` did NOT advance past `T+240s` while `lease-extend` failed!
  expect(remintB.leaseExpiresAt).toBe(iso(startMs + 240 * second));
  const stateAfterFailRemint = await readNativeChatLeasesState(state.home, uid);
  if (stateAfterFailRemint.kind !== "recorded")
    throw new Error("expected recorded");
  expect(stateAfterFailRemint.state.leases[leaseB]?.expiresAt).toBe(
    iso(startMs + 240 * second),
  );
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-B")?.expiresAt,
  ).toBe(iso(startMs + 240 * second));

  // Now `lease-extend` recovers and enforcement runs at the EXACT SAME helper
  // deadline (`T+360s`, clamped `T+300s`): enforcer MUST extend `live-remint-sess-B`!
  state.leaseExtendFails = false;
  const enforceB = await enforceNativeChatLeases(seams);
  expect(enforceB.result).toBe("enforced");
  expect(
    state.sessions.find((s) => s.sessionId === "live-remint-sess-B")?.expiresAt,
  ).toBe(clampedNewDeadline);
  const stateAfterEnforceB = await readNativeChatLeasesState(state.home, uid);
  if (stateAfterEnforceB.kind !== "recorded")
    throw new Error("expected recorded");
  expect(stateAfterEnforceB.state.leases[leaseB]?.expiresAt).toBe(
    clampedNewDeadline,
  );
});

test("concurrent same-lease mint violating the no-shortening invariant tombstones the lease and revokes an in-flight over-wall pairing", async () => {
  const { state, tools } = await createFakeWorld();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
  };

  // --- Case A: Mint A mints with 240s deadline and pauses; Mint B attempts to
  //     shorten the same lease's wall to 120s (violating the no-shortening
  //     wire contract). Mint B MUST refuse with 403 `lease-unconfirmed` and
  //     tombstone the lease (never promising 120s); when Mint A resumes into
  //     Step 3, it sees the tombstone, immediately revokes its 240s pairing,
  //     and refuses with 403 `lease-unconfirmed`!
  let releaseMintA: () => void = () => undefined;
  let mintAPausedResolve: () => void = () => undefined;
  const mintAPaused = new Promise<void>((resolve) => {
    mintAPausedResolve = resolve;
  });
  let mintCallCount = 0;
  state.onBeforeMint = async () => {
    mintCallCount += 1;
    if (mintCallCount === 1) {
      await new Promise<void>((resolve) => {
        releaseMintA = resolve;
        mintAPausedResolve();
      });
    }
  };

  const mintAPromise = mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  await mintAPaused;

  // Mint B arrives while Mint A is paused and tries to shorten the wall to 120s.
  const mintB = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 120 * second),
      sessionExpiresAt: iso(startMs + 120 * second),
    },
    seams,
  );
  expect(mintB).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });

  // Resume Mint A: it creates its 240s T3 pairing, enters Step 3, sees the
  // tombstone, immediately revokes its 240s pairing, and refuses!
  releaseMintA();
  const mintA = await mintAPromise;
  state.onBeforeMint = null;

  expect(mintA).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  // Zero pairings remain in T3 for leaseA!
  expect([...state.pairings.values()]).toHaveLength(0);
  expect(state.leaseExtendCalls).toHaveLength(0);
  const recordedA = await readNativeChatLeasesState(state.home, uid);
  if (recordedA.kind !== "recorded") throw new Error("expected recorded");
  expect(recordedA.state.leases[leaseA]).toBeUndefined();
  expect(recordedA.state.revokedLeases?.[leaseA]).toBeDefined();

  // --- Case B: Same concurrent violation when `t3 auth pairing revoke` fails:
  //     both Mint B and Mint A refuse (never issuing or promising any
  //     credential) and the unrevoked pairing stays durably tracked on a
  //     `revoking: true` record for subsequent cleanup!
  let releaseMintA2: () => void = () => undefined;
  let mintA2PausedResolve: () => void = () => undefined;
  const mintA2Paused = new Promise<void>((resolve) => {
    mintA2PausedResolve = resolve;
  });
  let mint2Calls = 0;
  state.onBeforeMint = async () => {
    mint2Calls += 1;
    if (mint2Calls === 1) {
      await new Promise<void>((resolve) => {
        releaseMintA2 = resolve;
        mintA2PausedResolve();
      });
    }
  };
  const mintA2Promise = mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  await mintA2Paused;

  const mintB2 = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 120 * second),
      sessionExpiresAt: iso(startMs + 120 * second),
    },
    seams,
  );
  expect(mintB2).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  state.pairingRevokeFails = true;
  releaseMintA2();
  const mintA2 = await mintA2Promise;
  state.onBeforeMint = null;
  state.pairingRevokeFails = false;

  expect(mintA2).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  const recordedB = await readNativeChatLeasesState(state.home, uid);
  if (recordedB.kind !== "recorded") throw new Error("expected recorded");
  expect(recordedB.state.leases[leaseB]?.revoking).toBe(true);
  expect(recordedB.state.leases[leaseB]?.pairingIds).toHaveLength(1);
  expect(recordedB.state.leases[leaseB]?.sessionExpiresAt).toBe(
    iso(startMs + 240 * second),
  );
  const cleanupB = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(cleanupB.result).toBe("enforced");
  expect([...state.pairings.values()]).toHaveLength(0);
});

test("no-shortening wire contract violations revoke live sessions and unspent pairings fail-closed and retry durably under repeated revocation failures", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld();
  const helperResponses = new Map<
    string,
    { expiresAt: string; sessionExpiresAt: string }
  >();
  const seams: NativeChatPairingSeams = {
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    onIssued: () => undefined,
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const entry = helperResponses.get(id);
      if (!entry) return new Response("", { status: 404 });
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        expiresAt: entry.expiresAt,
        sessionExpiresAt: entry.sessionExpiresAt,
      });
    },
  };

  // --- Case A: Existing lease has BOTH a live T3 session (T+240s) AND an
  //     unspent pairing (T+240s); same-lease remint attempts to shorten wall
  //     to T+120s (violating no-shortening contract). Launchpad refuses with
  //     403 `lease-unconfirmed`, never issues a shortened credential, tombstones
  //     the lease, and revokes BOTH the unspent pairing and the live session!
  const mintA1 = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  expect(mintA1.kind).toBe("issued");
  const pairA1 = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  if (!pairA1) throw new Error("expected first pairing for leaseA");
  redeemPairing(pairA1.id, ["live-240-sess-A"]);

  const mintA2 = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  expect(mintA2.kind).toBe("issued");
  const unspentA2 = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseA,
  );
  if (!unspentA2) throw new Error("expected unspent 240s pairing for leaseA");
  expect(
    state.sessions.find((s) => s.sessionId === "live-240-sess-A")?.expiresAt,
  ).toBe(iso(startMs + 240 * second));

  const shortenedA = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 120 * second),
      sessionExpiresAt: iso(startMs + 120 * second),
    },
    seams,
  );
  expect(shortenedA).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  // Live 240s session and unspent 240s pairing were BOTH revoked, and ZERO
  // new 120s credentials were minted!
  expect(
    state.sessions.filter(
      (s) => s.subject === `lazurio-native-lease:${leaseA}`,
    ),
  ).toHaveLength(0);
  expect(state.pairings.has(unspentA2.id)).toBe(false);
  expect(
    [...state.pairings.values()].filter((p) => p.leaseId === leaseA),
  ).toHaveLength(0);
  const stateAfterA = await readNativeChatLeasesState(state.home, uid);
  if (stateAfterA.kind !== "recorded") throw new Error("expected recorded");
  expect(stateAfterA.state.leases[leaseA]).toBeUndefined();
  expect(stateAfterA.state.revokedLeases?.[leaseA]).toBeDefined();

  // --- Case B: Repeated session-revocation failure during shortening violation ->
  //     refuses 403 `lease-unconfirmed`, preserves committed T+240s target-side
  //     deadline on `revoking: true` + tombstone, blocks further mints, makes
  //     zero `lease-extend` calls, and retries on every enforcement tick until
  //     revocation succeeds!
  const mintB1 = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  expect(mintB1.kind).toBe("issued");
  const pairB1 = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB1) throw new Error("expected pairB1");
  redeemPairing(pairB1.id, ["live-240-sess-B"]);

  state.sessionRevokeFails = true;
  const shortenedBFail = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 120 * second),
      sessionExpiresAt: iso(startMs + 120 * second),
    },
    seams,
  );
  expect(shortenedBFail).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  expect(
    [...state.pairings.values()].filter((p) => p.leaseId === leaseB),
  ).toHaveLength(0);
  const stateBFailing = await readNativeChatLeasesState(state.home, uid);
  if (stateBFailing.kind !== "recorded") throw new Error("expected recorded");
  expect(stateBFailing.state.leases[leaseB]?.revoking).toBe(true);
  expect(stateBFailing.state.leases[leaseB]?.expiresAt).toBe(
    iso(startMs + 240 * second),
  );
  // Subsequent mint attempts on leaseB are refused fail-closed.
  const retryMintB = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  expect(retryMintB).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  // Repeated enforcement ticks keep failing and retrying revocation (no extend!).
  const enforceBFail1 = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  const enforceBFail2 = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(enforceBFail1.result).toBe("failed");
  expect(enforceBFail1.pendingRetries).toBe(1);
  expect(enforceBFail2.result).toBe("failed");
  expect(enforceBFail2.pendingRetries).toBe(1);
  expect(state.leaseExtendCalls).toHaveLength(0);
  // Once revocation recovers, enforcement closes the 240s session cleanly.
  state.sessionRevokeFails = false;
  const enforceBRecover = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(enforceBRecover.result).toBe("enforced");
  expect(enforceBRecover.pendingRetries).toBe(0);
  expect(
    state.sessions.filter(
      (s) => s.subject === `lazurio-native-lease:${leaseB}`,
    ),
  ).toHaveLength(0);

  // --- Case C: Repeated pairing-revocation failure on an UNSPENT 240s pairing
  //     during shortening violation -> refuses 403 `lease-unconfirmed`, retains
  //     unrevoked pairing ID on `revoking: true`, retries across ticks, and
  //     revokes both the pairing and any late-redeemed session once recovered!
  const leaseC = "lease_shorten_unspent_0123456789";
  const mintC1 = await mintNativeChatPairing(
    {
      leaseId: leaseC,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 240 * second),
    },
    seams,
  );
  expect(mintC1.kind).toBe("issued");
  const unspentC1 = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseC,
  );
  if (!unspentC1) throw new Error("expected unspentC1");

  state.pairingRevokeFails = true;
  const shortenedCFail = await mintNativeChatPairing(
    {
      leaseId: leaseC,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 120 * second),
      sessionExpiresAt: iso(startMs + 120 * second),
    },
    seams,
  );
  expect(shortenedCFail).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  const enforceCFail1 = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  const enforceCFail2 = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(enforceCFail1.result).toBe("failed");
  expect(enforceCFail1.pendingRetries).toBe(1);
  expect(enforceCFail2.result).toBe("failed");
  expect(enforceCFail2.pendingRetries).toBe(1);
  redeemPairing(unspentC1.id, ["late-redeemed-240-sess-C"]);
  state.pairingRevokeFails = false;
  const enforceCRecover = await enforceNativeChatLeases(seams, {
    skipHelperRefresh: true,
  });
  expect(enforceCRecover.result).toBe("enforced");
  expect(enforceCRecover.pendingRetries).toBe(0);
  expect(
    state.sessions.filter(
      (s) => s.subject === `lazurio-native-lease:${leaseC}`,
    ),
  ).toHaveLength(0);

  // --- Case D: Periodic `enforceNativeChatLeases` sees helper violate the
  //     no-shortening contract (`expiresAt` OR `sessionExpiresAt` shortened)
  //     while T3 revocation fails repeatedly -> preserves committed T+240s
  //     target-side deadline on `revoking: true` + tombstone, blocks new mints,
  //     makes zero extensions, retries across ticks, and closes both unspent
  //     pairing and live session on recovery!
  const leaseD = "lease_enforce_shorten_0123456789";
  const mintD1 = await mintNativeChatPairing(
    {
      leaseId: leaseD,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(mintD1.kind).toBe("issued");
  const pairD1 = [...state.pairings.values()].find((p) => p.leaseId === leaseD);
  if (!pairD1) throw new Error("expected pairD1");
  redeemPairing(pairD1.id, ["live-240-sess-D"]);
  const mintD2 = await mintNativeChatPairing(
    {
      leaseId: leaseD,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    seams,
  );
  expect(mintD2.kind).toBe("issued");
  const unspentD2 = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseD,
  );
  if (!unspentD2) throw new Error("expected unspentD2");

  // Helper violates immutable `sessionExpiresAt` wall (4h -> 2h, even while
  // expiresAt stays T+240s) while T3 revocations fail repeatedly!
  helperResponses.set(leaseD, {
    expiresAt: iso(startMs + 240 * second),
    sessionExpiresAt: iso(startMs + 2 * hour),
  });
  state.pairingRevokeFails = true;
  state.sessionRevokeFails = true;
  const enforceDFail1 = await enforceNativeChatLeases(seams);
  expect(enforceDFail1.result).toBe("failed");
  expect(enforceDFail1.pendingRetries).toBe(1);
  const stateDFailing = await readNativeChatLeasesState(state.home, uid);
  if (stateDFailing.kind !== "recorded") throw new Error("expected recorded");
  expect(stateDFailing.state.leases[leaseD]?.revoking).toBe(true);
  expect(stateDFailing.state.leases[leaseD]?.expiresAt).toBe(
    iso(startMs + 240 * second),
  );
  expect(stateDFailing.state.leases[leaseD]?.sessionExpiresAt).toBe(
    iso(startMs + 4 * hour),
  );
  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseD,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: iso(startMs + 240 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      seams,
    ),
  ).toEqual({
    kind: "refused",
    status: 403,
    reason: "lease-unconfirmed",
  });
  const enforceDFail2 = await enforceNativeChatLeases(seams);
  expect(enforceDFail2.result).toBe("failed");
  expect(enforceDFail2.pendingRetries).toBe(1);
  expect(state.leaseExtendCalls).toHaveLength(0);
  state.pairingRevokeFails = false;
  state.sessionRevokeFails = false;
  const enforceD = await enforceNativeChatLeases(seams);
  expect(enforceD.result).toBe("enforced");
  expect(enforceD.pendingRetries).toBe(0);
  expect(enforceD.revokedLeases).toBe(1);
  expect(state.pairings.has(unspentD2.id)).toBe(false);
  expect(
    state.sessions.filter(
      (s) => s.subject === `lazurio-native-lease:${leaseD}`,
    ),
  ).toHaveLength(0);
});

test("nativeLeaseAuthorizationV1 defaults off, keeps legacy leases legacy, and persists v1 bindings across restart and renewal (decision 0252)", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld({
    nativeLeaseAuthorization: true,
  });

  const helperLeases = new Map<
    string,
    { expiresAt: string; sessionExpiresAt: string }
  >();
  const makeSeams = (
    nativeLeaseAuthorizationV1?: boolean,
  ): NativeChatPairingSeams => ({
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    assignedSubject: subjectAlice,
    machineKind: "workspace-vm",
    onIssued: () => undefined,
    ...(nativeLeaseAuthorizationV1 !== undefined
      ? { nativeLeaseAuthorizationV1 }
      : {}),
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const entry = helperLeases.get(id);
      if (!entry) return new Response("", { status: 404 });
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: entry.expiresAt,
        sessionExpiresAt: entry.sessionExpiresAt,
      });
    },
  });

  // 1. Default seams (activation omitted / false): mints legacy even when T3
  //    advertises `nativeLeaseAuthorization: true`.
  const legacyMint = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    makeSeams(),
  );
  expect(legacyMint.kind).toBe("issued");
  const legacyPairingCmd = state.commands.find(
    (cmd) =>
      cmd[1] === "lazurio" && cmd[2] === "pairing" && cmd.includes(leaseA),
  );
  expect(legacyPairingCmd).toBeDefined();
  expect(legacyPairingCmd).not.toContain("--native-lease-authorization-v1");
  const legacyPairing = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseA,
  );
  if (!legacyPairing) throw new Error("expected legacy pairing");
  redeemPairing(legacyPairing.id, ["sess-legacy-1"]);

  const afterLegacy = await readNativeChatLeasesState(state.home, uid);
  if (afterLegacy.kind !== "recorded") throw new Error("expected recorded");
  expect(afterLegacy.state.leases[leaseA]?.nativeLeaseAuthorizationV1).toBe(
    undefined,
  );

  // 2. Restart Launchpad with activation turned ON for new leases: renewing
  //    the existing legacy lease MUST NOT upgrade it or pass the v1 flag.
  state.now += 100 * second;
  helperLeases.set(leaseA, {
    expiresAt: iso(state.now + 240 * second),
    sessionExpiresAt: iso(startMs + 4 * hour),
  });
  const enforceLegacy = await enforceNativeChatLeases(makeSeams(true));
  expect(enforceLegacy.result).toBe("enforced");
  const legacyExtendCmd = state.commands.find(
    (cmd) =>
      cmd[1] === "lazurio" && cmd[2] === "lease-extend" && cmd.includes(leaseA),
  );
  expect(legacyExtendCmd).toBeDefined();
  expect(legacyExtendCmd).not.toContain("--native-lease-authorization-v1");
  const afterLegacyRenew = await readNativeChatLeasesState(state.home, uid);
  if (afterLegacyRenew.kind !== "recorded")
    throw new Error("expected recorded");
  expect(afterLegacyRenew.state.leases[leaseA]?.expiresAt).toBe(
    iso(state.now + 240 * second),
  );
  expect(
    afterLegacyRenew.state.leases[leaseA]?.nativeLeaseAuthorizationV1,
  ).toBe(undefined);

  // 3. New v1 lease with activation ON: persists `nativeLeaseAuthorizationV1: true`
  //    in `leases.json` BEFORE spawning `t3 lazurio pairing` and passes the
  //    valueless `--native-lease-authorization-v1` flag.
  let persistedBeforeSpawn: boolean | undefined;
  state.onBeforeMint = async (cmd) => {
    if (!cmd.includes(leaseB)) return;
    const mid = await readNativeChatLeasesState(state.home, uid);
    if (mid.kind === "recorded") {
      persistedBeforeSpawn =
        mid.state.leases[leaseB]?.nativeLeaseAuthorizationV1;
    }
  };
  const v1Mint = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(state.now + 240 * second),
      sessionExpiresAt: iso(state.now + 4 * hour),
    },
    makeSeams(true),
  );
  state.onBeforeMint = null;
  expect(v1Mint.kind).toBe("issued");
  expect(persistedBeforeSpawn).toBe(true);
  const v1PairingCmd = state.commands.find(
    (cmd) =>
      cmd[1] === "lazurio" && cmd[2] === "pairing" && cmd.includes(leaseB),
  );
  expect(v1PairingCmd).toBeDefined();
  expect(v1PairingCmd).toContain("--native-lease-authorization-v1");
  const v1Pairing = [...state.pairings.values()].find(
    (p) => p.leaseId === leaseB,
  );
  if (!v1Pairing) throw new Error("expected v1 pairing");
  redeemPairing(v1Pairing.id, ["sess-v1-1"]);

  // 4. Restart Launchpad with default activation OFF (`false`): persisted v1
  //    lease STILL passes `--native-lease-authorization-v1` on `lease-extend`
  //    and retains `nativeLeaseAuthorizationV1: true`.
  state.now += 100 * second;
  helperLeases.set(leaseA, {
    expiresAt: iso(state.now + 240 * second),
    sessionExpiresAt: iso(startMs + 4 * hour),
  });
  helperLeases.set(leaseB, {
    expiresAt: iso(state.now + 240 * second),
    sessionExpiresAt: iso(startMs + 100 * second + 4 * hour),
  });
  const commandsBeforeRestartExtend = state.commands.length;
  const enforceAfterRestart = await enforceNativeChatLeases(makeSeams(false));
  expect(enforceAfterRestart.result).toBe("enforced");
  const restartExtendCmds = state.commands
    .slice(commandsBeforeRestartExtend)
    .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "lease-extend");
  const restartLegacyExtend = restartExtendCmds.find((cmd) =>
    cmd.includes(leaseA),
  );
  const restartV1Extend = restartExtendCmds.find((cmd) => cmd.includes(leaseB));
  expect(restartLegacyExtend).toBeDefined();
  expect(restartLegacyExtend).not.toContain("--native-lease-authorization-v1");
  expect(restartV1Extend).toBeDefined();
  expect(restartV1Extend).toContain("--native-lease-authorization-v1");

  const afterV1Renew = await readNativeChatLeasesState(state.home, uid);
  if (afterV1Renew.kind !== "recorded") throw new Error("expected recorded");
  expect(afterV1Renew.state.leases[leaseB]?.expiresAt).toBe(
    iso(state.now + 240 * second),
  );
  expect(afterV1Renew.state.leases[leaseB]?.nativeLeaseAuthorizationV1).toBe(
    true,
  );
});

test("nativeLeaseAuthorizationV1 fails closed when T3 lacks capability on both mint and persisted v1 renewal", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld({
    nativeLeaseAuthorization: true,
  });

  const helperLeases = new Map<
    string,
    { expiresAt: string; sessionExpiresAt: string }
  >();
  const makeSeams = (
    nativeLeaseAuthorizationV1?: boolean,
  ): NativeChatPairingSeams => ({
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    assignedSubject: subjectAlice,
    machineKind: "workspace-vm",
    onIssued: () => undefined,
    ...(nativeLeaseAuthorizationV1 !== undefined
      ? { nativeLeaseAuthorizationV1 }
      : {}),
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const entry = helperLeases.get(id);
      if (!entry) return new Response("", { status: 404 });
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: entry.expiresAt,
        sessionExpiresAt: entry.sessionExpiresAt,
      });
    },
  });

  // Seed one legacy lease (leaseA) and one v1 lease (leaseB) while T3 supports v1.
  const mintLegacy = await mintNativeChatPairing(
    {
      leaseId: leaseA,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    makeSeams(false),
  );
  expect(mintLegacy.kind).toBe("issued");
  const mintV1 = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    makeSeams(true),
  );
  expect(mintV1.kind).toBe("issued");
  const pairA = [...state.pairings.values()].find((p) => p.leaseId === leaseA);
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairA || !pairB) throw new Error("expected seeded pairings");
  redeemPairing(pairA.id, ["sess-downgrade-a"]);
  redeemPairing(pairB.id, ["sess-downgrade-b"]);

  // Swap T3 to an older build without `nativeLeaseAuthorization: true`.
  state.nativeLeaseAuthorization = false;
  const commandsBeforeDowngrade = state.commands.length;

  // (a) New v1 mint fails closed with 501 without falling back to legacy.
  const refusedNewV1 = await mintNativeChatPairing(
    {
      leaseId: leaseShort,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 240 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    makeSeams(true),
  );
  expect(refusedNewV1).toEqual({
    kind: "refused",
    status: 501,
    reason: "t3-native-lease-unsupported",
  });
  expect(
    state.commands
      .slice(commandsBeforeDowngrade)
      .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "pairing"),
  ).toHaveLength(0);
  const stateAfterRefusedMint = await readNativeChatLeasesState(
    state.home,
    uid,
  );
  if (stateAfterRefusedMint.kind !== "recorded")
    throw new Error("expected recorded");
  expect(stateAfterRefusedMint.state.leases[leaseShort]).toBeUndefined();

  // (b) Renewal of persisted v1 leaseB fails closed without calling legacy
  //     `lease-extend` and without advancing `expiresAt`, while legacy leaseA
  //     still extends normally without the v1 flag.
  state.now += 100 * second;
  const renewedTarget = iso(state.now + 240 * second);
  helperLeases.set(leaseA, {
    expiresAt: renewedTarget,
    sessionExpiresAt: iso(startMs + 4 * hour),
  });
  helperLeases.set(leaseB, {
    expiresAt: renewedTarget,
    sessionExpiresAt: iso(startMs + 4 * hour),
  });
  const commandsBeforeEnforce = state.commands.length;
  const enforceDowngraded = await enforceNativeChatLeases(makeSeams(false));
  expect(enforceDowngraded.result).toBe("enforced");
  const extendCmds = state.commands
    .slice(commandsBeforeEnforce)
    .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "lease-extend");
  expect(extendCmds.some((cmd) => cmd.includes(leaseB))).toBe(false);
  expect(extendCmds.some((cmd) => cmd.includes(leaseA))).toBe(true);
  expect(extendCmds.find((cmd) => cmd.includes(leaseA))).not.toContain(
    "--native-lease-authorization-v1",
  );

  const stateAfterDowngradedEnforce = await readNativeChatLeasesState(
    state.home,
    uid,
  );
  if (stateAfterDowngradedEnforce.kind !== "recorded")
    throw new Error("expected recorded");
  expect(stateAfterDowngradedEnforce.state.leases[leaseB]?.expiresAt).toBe(
    iso(startMs + 240 * second),
  );
  expect(
    stateAfterDowngradedEnforce.state.leases[leaseB]
      ?.nativeLeaseAuthorizationV1,
  ).toBe(true);
  expect(stateAfterDowngradedEnforce.state.leases[leaseA]?.expiresAt).toBe(
    renewedTarget,
  );
  expect(
    stateAfterDowngradedEnforce.state.leases[leaseA]
      ?.nativeLeaseAuthorizationV1,
  ).toBe(undefined);
});

test("same-lease remint refuses silent upgrade or downgrade and preserves v1 on postMint lease-extend", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld({
    nativeLeaseAuthorization: true,
  });
  const makeSeams = (
    nativeLeaseAuthorizationV1: boolean,
  ): NativeChatPairingSeams => ({
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    assignedSubject: subjectAlice,
    machineKind: "workspace-vm",
    onIssued: () => undefined,
    nativeLeaseAuthorizationV1,
  });

  expect(
    (
      await mintNativeChatPairing(
        {
          leaseId: leaseA,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: iso(startMs + 180 * second),
          sessionExpiresAt: iso(startMs + 4 * hour),
        },
        makeSeams(false),
      )
    ).kind,
  ).toBe("issued");
  expect(
    (
      await mintNativeChatPairing(
        {
          leaseId: leaseB,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: iso(startMs + 180 * second),
          sessionExpiresAt: iso(startMs + 4 * hour),
        },
        makeSeams(true),
      )
    ).kind,
  ).toBe("issued");
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB) throw new Error("expected pairB");
  redeemPairing(pairB.id, ["sess-remint-v1"]);

  // Refuses silent upgrade of legacy leaseA to v1.
  const beforeUpgradeAttempt = state.commands.length;
  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseA,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: iso(startMs + 200 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      makeSeams(true),
    ),
  ).toEqual({ kind: "refused", status: 400, reason: "invalid-lease" });
  expect(
    state.commands
      .slice(beforeUpgradeAttempt)
      .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "pairing"),
  ).toHaveLength(0);

  // Refuses silent downgrade of v1 leaseB to legacy.
  const beforeDowngradeAttempt = state.commands.length;
  expect(
    await mintNativeChatPairing(
      {
        leaseId: leaseB,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: iso(startMs + 200 * second),
        sessionExpiresAt: iso(startMs + 4 * hour),
      },
      makeSeams(false),
    ),
  ).toEqual({ kind: "refused", status: 400, reason: "invalid-lease" });
  expect(
    state.commands
      .slice(beforeDowngradeAttempt)
      .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "pairing"),
  ).toHaveLength(0);

  // Valid v1 same-lease remint with later deadline passes v1 to postMint `lease-extend`.
  const beforeValidRemint = state.commands.length;
  const remintV1 = await mintNativeChatPairing(
    {
      leaseId: leaseB,
      subject: subjectAlice,
      organization: orgExample,
      grant: "assignee",
      username: "alice",
      expiresAt: iso(startMs + 220 * second),
      sessionExpiresAt: iso(startMs + 4 * hour),
    },
    makeSeams(true),
  );
  expect(remintV1.kind).toBe("issued");
  const postMintExtend = state.commands
    .slice(beforeValidRemint)
    .find(
      (cmd) =>
        cmd[1] === "lazurio" &&
        cmd[2] === "lease-extend" &&
        cmd.includes(leaseB),
    );
  expect(postMintExtend).toBeDefined();
  expect(postMintExtend).toContain("--native-lease-authorization-v1");
});

test("parseNativeChatLeasesState and readNativeChatLeasesState parse legacy/v1 strictly and fail closed on invalid nativeLeaseAuthorizationV1", async () => {
  const baseLease = {
    leaseId: leaseA,
    subject: subjectAlice,
    organization: orgExample,
    grant: "assignee",
    username: "alice",
    issuedAt: iso(startMs),
    expiresAt: iso(startMs + 240 * second),
    sessionExpiresAt: iso(startMs + 4 * hour),
    pairingIds: ["pair-1"],
    revoking: false,
  };

  const legacyParsed = parseNativeChatLeasesState({
    version: 1,
    leases: { [leaseA]: baseLease },
  });
  expect(legacyParsed?.leases[leaseA]?.nativeLeaseAuthorizationV1).toBe(
    undefined,
  );

  const v1Parsed = parseNativeChatLeasesState({
    version: 1,
    leases: { [leaseA]: { ...baseLease, nativeLeaseAuthorizationV1: true } },
  });
  expect(v1Parsed?.leases[leaseA]?.nativeLeaseAuthorizationV1).toBe(true);

  const { state } = await createFakeWorld();
  const statePath = nativeChatLeasesStatePath(state.home);
  await mkdir(join(state.home, ".local", "state", "lazurio"), {
    recursive: true,
    mode: 0o700,
  });

  for (const invalidValue of [false, null, "v1", "true", 1, {}]) {
    const raw = {
      version: 1,
      leases: {
        [leaseA]: { ...baseLease, nativeLeaseAuthorizationV1: invalidValue },
      },
    };
    expect(parseNativeChatLeasesState(raw)).toBeNull();
    await writeFile(statePath, JSON.stringify(raw), { mode: 0o600 });
    expect(await readNativeChatLeasesState(state.home, uid)).toEqual({
      kind: "damaged",
    });
  }
});

test("startLaunchpad keeps nativeLeaseAuthorizationV1 disabled by default while protecting persisted v1 leases and honoring trusted opt-in", async () => {
  for (const enabled of [false, true]) {
    const { state, tools } = await createFakeWorld({
      nativeLeaseAuthorization: true,
    });
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "lazurio-native-authz-http-")),
    );
    directories.push(parent);
    const folder = join(parent, "Lazurio");
    await mkdir(join(folder, "organizations"), {
      recursive: true,
      mode: 0o755,
    });
    await mkdir(join(folder, "personalspace"), {
      recursive: true,
      mode: 0o700,
    });
    const port = freePort();
    const machine = organizationWithEntry(port);
    const preset = "hosted-organization-personal";
    await initializeHandoverFolder(folder, {
      preset,
      machine,
      profile: presetProfile(preset, executionOs(process.platform)),
    });
    const targetLeaseId = enabled ? leaseB : leaseA;
    // When default composition (`enabled === false`) starts up with an
    // already-persisted v1 lease on disk whose deadline advances at the helper,
    // startup enforcement MUST still use `--native-lease-authorization-v1`!
    const persistedV1LeaseId = leaseShort;
    if (!enabled) {
      state.sessions.push({
        sessionId: "sess-persisted-v1-http",
        subject: nativeLeaseSessionSubject(persistedV1LeaseId),
        client: { label: "Lazurio · alice" },
        issuedAt: iso(startMs - 60 * second),
        expiresAt: iso(startMs + 120 * second),
      });
      await writeNativeChatLeasesState(state.home, {
        version: 1,
        leases: {
          [persistedV1LeaseId]: {
            leaseId: persistedV1LeaseId,
            subject: subjectAlice,
            organization: orgExample,
            grant: "assignee",
            username: "alice",
            issuedAt: iso(startMs - 60 * second),
            expiresAt: iso(startMs + 120 * second),
            sessionExpiresAt: iso(startMs + 6 * hour),
            pairingIds: [],
            revoking: false,
            nativeLeaseAuthorizationV1: true,
          },
        },
      });
    }
    const handle = await startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {
        now: () => state.now,
        fetcher: async () =>
          new Response("", {
            status: 202,
            headers: { "x-auth-request-preferred-username": "alice" },
          }),
        nativeChatPairing: {
          leaseCheckUrl: helperUrl,
          assignedSubject: subjectAlice,
          machineKind: "workspace-vm",
          enforceEveryMs: enabled ? 60_000 : 25,
          onIssued: () => undefined,
          ...(enabled ? { nativeLeaseAuthorizationV1: true } : {}),
          fetcher: async (input) => {
            const id = input.split("/").at(-1) ?? "";
            if (id !== targetLeaseId && id !== persistedV1LeaseId)
              return new Response("", { status: 404 });
            return Response.json({
              active: true,
              subject: subjectAlice,
              organization: orgExample,
              grant: "assignee",
              username: "alice",
              expiresAt: iso(startMs + 240 * second),
              sessionExpiresAt: iso(startMs + 6 * hour),
            });
          },
        },
      },
      tools,
    );
    stops.push(() => handle.close());

    if (!enabled) {
      let periodicExtend: readonly string[] | undefined;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        periodicExtend = state.commands.find(
          (cmd) =>
            cmd[1] === "lazurio" &&
            cmd[2] === "lease-extend" &&
            cmd.includes(persistedV1LeaseId),
        );
        if (periodicExtend !== undefined) break;
        await Bun.sleep(25);
      }
      expect(periodicExtend).toBeDefined();
      expect(periodicExtend).toContain("--native-lease-authorization-v1");
    }

    const response = await fetch(
      `http://127.0.0.1:${port}${nativeChatPairingPath}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaseId: targetLeaseId,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: iso(startMs + 240 * second),
          sessionExpiresAt: iso(startMs + 6 * hour),
        }),
      },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "credential",
      "expiresAt",
      "kind",
      "leaseExpiresAt",
      "sessionExpiresAt",
    ]);
    const pairingCmd = state.commands.find(
      (cmd) =>
        cmd[1] === "lazurio" &&
        cmd[2] === "pairing" &&
        cmd.includes(targetLeaseId),
    );
    expect(pairingCmd).toBeDefined();
    if (enabled) {
      expect(pairingCmd).toContain("--native-lease-authorization-v1");
    } else {
      expect(pairingCmd).not.toContain("--native-lease-authorization-v1");
    }
    const recorded = await readNativeChatLeasesState(state.home, uid);
    if (recorded.kind !== "recorded") throw new Error("expected recorded");
    expect(
      recorded.state.leases[targetLeaseId]?.nativeLeaseAuthorizationV1,
    ).toBe(enabled ? true : undefined);
  }
});

test("v1 lease-extend requires exact ms expiresAt, leaseId, matched===1, extended in {0,1} and capabilities version===1 without altering legacy", async () => {
  const { state, tools, redeemPairing } = await createFakeWorld({
    nativeLeaseAuthorization: true,
  });

  const helperLeases = new Map<
    string,
    { expiresAt: string; sessionExpiresAt: string }
  >();
  const makeSeams = (
    nativeLeaseAuthorizationV1: boolean,
  ): NativeChatPairingSeams => ({
    tools,
    now: () => state.now,
    uid,
    leaseCheckUrl: helperUrl,
    assignedSubject: subjectAlice,
    machineKind: "workspace-vm",
    onIssued: () => undefined,
    nativeLeaseAuthorizationV1,
    fetcher: async (input) => {
      const id = input.split("/").at(-1) ?? "";
      const entry = helperLeases.get(id);
      if (!entry) return new Response("", { status: 404 });
      return Response.json({
        active: true,
        leaseId: id,
        subject: subjectAlice,
        organization: orgExample,
        grant: "assignee",
        username: "alice",
        expiresAt: entry.expiresAt,
        sessionExpiresAt: entry.sessionExpiresAt,
      });
    },
  });

  const initialExpiry = iso(startMs + 180 * second);
  const sessionWall = iso(startMs + 4 * hour);
  expect(
    (
      await mintNativeChatPairing(
        {
          leaseId: leaseB,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: initialExpiry,
          sessionExpiresAt: sessionWall,
        },
        makeSeams(true),
      )
    ).kind,
  ).toBe("issued");
  expect(
    (
      await mintNativeChatPairing(
        {
          leaseId: leaseA,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: initialExpiry,
          sessionExpiresAt: sessionWall,
        },
        makeSeams(false),
      )
    ).kind,
  ).toBe("issued");
  const pairB = [...state.pairings.values()].find((p) => p.leaseId === leaseB);
  if (!pairB) throw new Error("expected pairB");
  redeemPairing(pairB.id, ["sess-v1-strict"]);

  // 1. All 9 mismatched v1 `lease-extend` confirmations fail closed and leave
  //    local `expiresAt` untouched at `initialExpiry`.
  const targetMs = startMs + 220 * second + 121;
  const targetIso = iso(targetMs);
  helperLeases.set(leaseA, {
    expiresAt: initialExpiry,
    sessionExpiresAt: sessionWall,
  });
  helperLeases.set(leaseB, {
    expiresAt: targetIso,
    sessionExpiresAt: sessionWall,
  });
  const badReplies: Record<string, Record<string, unknown>> = {
    earlierBy1Ms: {
      leaseId: leaseB,
      expiresAt: iso(targetMs - 1),
      matched: 1,
      extended: 1,
    },
    laterBy1Ms: {
      leaseId: leaseB,
      expiresAt: iso(targetMs + 1),
      matched: 1,
      extended: 1,
    },
    wrongLeaseId: {
      leaseId: `${leaseB}-2`,
      expiresAt: targetIso,
      matched: 1,
      extended: 1,
    },
    zeroMatched: {
      leaseId: leaseB,
      expiresAt: targetIso,
      matched: 0,
      extended: 0,
    },
    missingMatched: {
      leaseId: leaseB,
      expiresAt: targetIso,
      extended: 1,
    },
    extendedTwo: {
      leaseId: leaseB,
      expiresAt: targetIso,
      matched: 1,
      extended: 2,
    },
    matchedTwo: {
      leaseId: leaseB,
      expiresAt: targetIso,
      matched: 2,
      extended: 1,
    },
    fractionalExtended: {
      leaseId: leaseB,
      expiresAt: targetIso,
      matched: 1,
      extended: 0.1,
    },
    brokenDate: {
      leaseId: leaseB,
      expiresAt: "broken",
      matched: 1,
      extended: 1,
    },
  };
  for (const [, reply] of Object.entries(badReplies)) {
    state.overrideLeaseExtendStdout = () => JSON.stringify(reply);
    const res = await enforceNativeChatLeases(makeSeams(false));
    expect(res.result).toBe("enforced");
    const rec = await readNativeChatLeasesState(state.home, uid);
    if (rec.kind !== "recorded") throw new Error("expected recorded");
    expect(rec.state.leases[leaseB]?.expiresAt).toBe(initialExpiry);
  }

  // 2. Capabilities version !== 1 refuses both new v1 mint (501) and persisted
  //    v1 renewal (0 `lease-extend` calls, local `expiresAt` untouched).
  state.overrideLeaseExtendStdout = null;
  for (const badVersion of [undefined, 2, "1"]) {
    state.capabilitiesVersion = badVersion;
    const beforeBadVer = state.commands.length;
    expect(
      await mintNativeChatPairing(
        {
          leaseId: leaseShort,
          subject: subjectAlice,
          organization: orgExample,
          grant: "assignee",
          username: "alice",
          expiresAt: targetIso,
          sessionExpiresAt: sessionWall,
        },
        makeSeams(true),
      ),
    ).toEqual({
      kind: "refused",
      status: 501,
      reason: "t3-native-lease-unsupported",
    });
    await enforceNativeChatLeases(makeSeams(false));
    expect(
      state.commands
        .slice(beforeBadVer)
        .filter((cmd) => cmd[1] === "lazurio" && cmd[2] === "lease-extend"),
    ).toHaveLength(0);
    const rec = await readNativeChatLeasesState(state.home, uid);
    if (rec.kind !== "recorded") throw new Error("expected recorded");
    expect(rec.state.leases[leaseB]?.expiresAt).toBe(initialExpiry);
  }

  // 3. Valid v1 confirmation with `matched: 1, extended: 0` (zero shift on the
  //    right session) succeeds and advances stored `expiresAt`.
  state.capabilitiesVersion = 1;
  state.overrideLeaseExtendStdout = ({ leaseId, expiresAt }) =>
    JSON.stringify({ leaseId, expiresAt, matched: 1, extended: 0 });
  expect((await enforceNativeChatLeases(makeSeams(false))).result).toBe(
    "enforced",
  );
  const afterZeroShift = await readNativeChatLeasesState(state.home, uid);
  if (afterZeroShift.kind !== "recorded") throw new Error("expected recorded");
  expect(afterZeroShift.state.leases[leaseB]?.expiresAt).toBe(targetIso);

  // 4. Valid v1 confirmation with `matched: 1, extended: 1` also succeeds.
  const target2Iso = iso(targetMs + 5 * second);
  helperLeases.set(leaseB, {
    expiresAt: target2Iso,
    sessionExpiresAt: sessionWall,
  });
  state.overrideLeaseExtendStdout = ({ leaseId, expiresAt }) =>
    JSON.stringify({ leaseId, expiresAt, matched: 1, extended: 1 });
  expect((await enforceNativeChatLeases(makeSeams(false))).result).toBe(
    "enforced",
  );
  const afterShift1 = await readNativeChatLeasesState(state.home, uid);
  if (afterShift1.kind !== "recorded") throw new Error("expected recorded");
  expect(afterShift1.state.leases[leaseB]?.expiresAt).toBe(target2Iso);

  // 5. Legacy (non-v1) lease behavior remains unchanged (even with `matched: 0`
  //    and non-v1 capabilities version).
  state.capabilitiesVersion = 2;
  helperLeases.set(leaseA, {
    expiresAt: targetIso,
    sessionExpiresAt: sessionWall,
  });
  state.overrideLeaseExtendStdout = ({ leaseId, expiresAt }) =>
    JSON.stringify({ leaseId, expiresAt, matched: 0, extended: 0 });
  expect((await enforceNativeChatLeases(makeSeams(false))).result).toBe(
    "enforced",
  );
  const afterLegacy = await readNativeChatLeasesState(state.home, uid);
  if (afterLegacy.kind !== "recorded") throw new Error("expected recorded");
  expect(afterLegacy.state.leases[leaseA]?.expiresAt).toBe(targetIso);
  expect(afterLegacy.state.leases[leaseA]?.nativeLeaseAuthorizationV1).toBe(
    undefined,
  );
});
