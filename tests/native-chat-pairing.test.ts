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
  computeNativeChatSessionTtlSeconds,
  enforceNativeChatLeases,
  inventoryLegacyChatSessions,
  isNativeLeaseSessionSubject,
  isValidNativeChatLeaseCheckUrl,
  maxNativeChatLeaseMs,
  maxNativeChatSessionMs,
  mintNativeChatPairing,
  type NativeChatGrant,
  type NativeChatIssuanceEvent,
  type NativeChatLeaseRecord,
  type NativeChatPairingSeams,
  nativeChatLeasesStatePath,
  nativeChatPairingLabel,
  nativeChatPairingPath,
  nativeChatRevokePath,
  nativeLeaseSessionSubject,
  parseNativeChatLeasesState,
  parseNativeChatPairingBody,
  readLeaseCheckAnswer,
  readNativeChatLeasesState,
  resolveNativeChatLeaseCheckUrl,
  revokeNativeChatLeases,
  runNativeChatLeaseEnforcer,
  writeNativeChatLeasesState,
} from "../src/launchpad/native-chat-pairing";
import { startLaunchpad } from "../src/launchpad/server";
import { MachineUsageError, parseMachineArguments } from "../src/machine/cli";
import type { ToolsEnvironment } from "../src/tools/overview";
import type { ToolRunner } from "../src/tools/status";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";

// Dedicated native chat pairing and target-enforced five-minute revocation
// over explicit `leaseId` + `--session-ttl` binding (decisions 0157, 0214 and
// 0252). Every fixture is synthetic.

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
  sessionTtlSeconds: number | null;
  expiresAt: string;
};

async function createFakeWorld(options?: {
  nativeLeaseBinding?: boolean;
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
    revokedSessionIds: [] as string[],
    revokedPairingIds: [] as string[],
    pairingRevokeFails: false,
    sessionRevokeFails: false,
    sessionListFails: false,
    onBeforeMint: null as
      | null
      | ((command: readonly string[]) => Promise<void>),
    onPairingRevoke: null as null | ((pairingId: string) => void),
  };

  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: "" });
  const fail = (stderr = "error") => ({ exitCode: 1, stdout: "", stderr });

  const run: ToolRunner = async (command) => {
    state.commands.push(command);
    if (command[1] === "--version") {
      return ok("t3 v0.1.14-lazurio.1\n");
    }
    if (command[1] === "lazurio" && command[2] === "capabilities") {
      return ok(
        json({
          version: 1,
          managedFolder: true,
          ...(state.operatorPairing ? { operatorPairing: true } : {}),
          ...(state.nativeLeaseBinding ? { nativeLeaseBinding: true } : {}),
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
      return ok(
        json(
          [...state.pairings.values()].map((p) => ({
            id: p.id,
            label: p.label,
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
      const ttlIdx = command.indexOf("--session-ttl");
      const ttlRaw = ttlIdx >= 0 ? (command[ttlIdx + 1] ?? null) : null;
      const sessionTtlSeconds = ttlRaw?.endsWith("s")
        ? Number.parseInt(ttlRaw.slice(0, -1), 10)
        : null;
      const expiresAt = iso(state.now + 60_000);
      state.pairings.set(id, {
        id,
        credential,
        label,
        leaseId,
        sessionTtlSeconds,
        expiresAt,
      });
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
    state.pairings.delete(pairingId);
    const subject =
      pairing.leaseId !== null
        ? nativeLeaseSessionSubject(pairing.leaseId)
        : "one-time-token";
    const ttlMs = (pairing.sessionTtlSeconds ?? 28_800) * 1_000;
    for (const sessionId of sessionIds) {
      state.sessions.push({
        sessionId,
        subject,
        client: { label: pairing.label },
        issuedAt: iso(state.now),
        expiresAt: iso(state.now + ttlMs),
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
  expect(computeNativeChatSessionTtlSeconds(startMs + 200, startMs)).toBe(1);
  expect(
    computeNativeChatSessionTtlSeconds(startMs + 30_000 * second, startMs),
  ).toBe(28_800);
  expect(nativeChatPairingLabel("alice")).toBe("Lazurio App · alice");
  expect(nativeChatPairingLabel(null)).toBe("Lazurio App");
  expect(isNativeLeaseSessionSubject(nativeLeaseSessionSubject(leaseA))).toBe(
    true,
  );
  expect(isNativeLeaseSessionSubject("one-time-token")).toBe(false);
  expect(isNativeLeaseSessionSubject("mcp-client")).toBe(false);
});

test("minting requires nativeLeaseBinding capability, passes explicit --lease-id and --session-ttl, writes 0600 state BEFORE t3, and allows concurrent pairings without 409 lock", async () => {
  // 1. Older `t3` binary lacking `nativeLeaseBinding` fails closed without guessing!
  const legacyWorld = await createFakeWorld({ nativeLeaseBinding: false });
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

  // 2. Modern `t3` with `nativeLeaseBinding: true`: persists 0600 lease state BEFORE `t3`,
  //    passes exact `--lease-id` and `--session-ttl`, emits zero-secret metadata, and allows
  //    concurrent overlapping pairings with ZERO `409 pairing-busy`.
  const { state, tools } = await createFakeWorld({ nativeLeaseBinding: true });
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
  expect(firstOutcome.sessionExpiresAt).toBe(iso(startMs + 4 * hour));
  expect(Date.parse(firstOutcome.leaseExpiresAt) - startMs).toBeLessThanOrEqual(
    maxNativeChatLeaseMs,
  );
  expect(
    Date.parse(secondOutcome.sessionExpiresAt) - startMs,
  ).toBeLessThanOrEqual(maxNativeChatSessionMs);

  // Verify exact CLI invocations passed `--ttl 60s --lease-id ... --session-ttl ...s --label "Lazurio App"`.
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
    "--session-ttl",
    "14400s",
    "--label",
    "Lazurio App",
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
    "--session-ttl",
    "28800s",
    "--label",
    "Lazurio App",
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
    status: 409,
    reason: "lease-revoked",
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
    sessionTtlSeconds: 3600,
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
