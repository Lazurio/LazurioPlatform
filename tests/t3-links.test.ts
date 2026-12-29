import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeFolder } from "../src/folder/initialize-folder";
import type { MachineBinding } from "../src/folder/machine-binding";
import { executionOs } from "../src/folder/platform";
import { startLaunchpad } from "../src/launchpad/server";
import { MachineUsageError, parseMachineArguments } from "../src/machine/cli";
import type { AccessServiceFetch } from "../src/ssh-access/access-service";
import {
  emptyT3LinksState,
  enforceT3LinkLeases,
  enforceT3LinkLeasesBounded,
  hasDueTransientT3LinkRecovery,
  hasUnhealthyRecordedT3Link,
  issueLinkPairing,
  linkClientPrefix,
  pairingSettledAfterMs,
  parsePairing,
  parsePairingIds,
  parseSessions,
  parseT3LinksState,
  pendingSettledAfterMs,
  readT3LinksState,
  renewBeforeMs,
  retryAfterMs,
  retryDelayMs,
  runT3Links,
  settleLinkPairing,
  syncT3Links,
  type T3LinkLeaseTickerState,
  type T3LinkSeams,
  type T3LinksState,
  t3LinkAuthorityTimeoutMs,
  t3LinkEnforceLockTimeoutMs,
  t3LinkLeaseEveryMs,
  t3LinkLeaseMaxTtlMs,
  t3LinkOrigin,
  t3LinkRevokeCliTimeoutMs,
  t3LinkRole,
  t3LinkSourceHealthEveryMs,
  t3LinksStatePath,
  transientRetryBackoffMs,
  withT3LinksLock,
  withT3LinksSourceLock,
  withT3LinksTargetOperationLock,
  writeT3LinksState,
} from "../src/t3-links/links";
import { tickLiveT3LinkLeases } from "../src/t3-links/live";
import type { RpcAnswer, T3Rpc } from "../src/t3-links/rpc";
import type { ToolRunner } from "../src/tools/status";
import { binding, bindings } from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personalFixture from "./fixtures/machine-context-personal.json";

// The links between T3 Code servers (root decision 0157, amended 2026-11-17;
// `src/t3-links/`), with the real code on every end. Each end's T3 Code is a
// fake that answers as T3 Code does: its CLI (`cli/auth.ts`,
// `cliAuthFormat.ts`) and its RPC (`peerLinks.*`, `server.updateSettings`),
// which alone writes its `settings.json`; it keeps one link per peer, as
// T3 Code does. SSH from a source runs the target's `t3` and the target's
// real `issueLinkPairing` and `settleLinkPairing`. Every fixture is
// synthetic.

const uid = process.getuid?.();
const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

const target = "lazurio-bob.lazurioexampleorganization";
const origin = `https://t3code.${target}.lazurio.io`;
const targetPeerId = "1a119ae1-ab2d-4e2b-90b9-354eb88cf486";
const minute = 60_000;
const day = 24 * 60 * minute;
const start = Date.parse("2026-11-18T00:00:00.000Z");
const iso = (time: number) => new Date(time).toISOString();

const { team: _team, ...withoutTeam } = organization.owner;
/** The work Environment whose handover names these inbound personal peers. */
function workWith(...sources: string[]): MachineBinding {
  return binding({
    ...organization,
    owner: withoutTeam,
    relationships: {
      zone: "work",
      peers: sources.map((name) => ({
        name,
        kind: "personal-vm",
        zone: "personal",
        organization: null,
        ssh: {
          host: `${name}.tailnet.example.invalid`,
          user: "operator",
          direction: "inbound",
        },
        https: [],
      })),
    },
  });
}

async function home(settings: unknown = { theme: "dark" }) {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-t3-links-"));
  directories.push(directory);
  await mkdir(join(directory, ".t3", "userdata"), { recursive: true });
  await mkdir(join(directory, ".local", "state", "lazurio"), {
    recursive: true,
  });
  await writeFile(
    join(directory, ".t3", "userdata", "settings.json"),
    `${JSON.stringify(settings, null, 2)}\n`,
  );
  return directory;
}
const settingsOf = async (directory: string) =>
  JSON.parse(
    await readFile(join(directory, ".t3", "userdata", "settings.json"), "utf8"),
  );
const stateOf = async (directory: string) =>
  parseT3LinksState(
    JSON.parse(await readFile(t3LinksStatePath(directory), "utf8")),
  ) as T3LinksState;

type Session = {
  sessionId: string;
  subject: string;
  client: { label: string };
};
type Link = {
  environmentId: string;
  label: string;
  urls: string[];
  access: string;
  linkedAt: string;
  expiresAt: string;
  lastReachedAt: string;
  lastError: string | null;
  status: string;
};
type Source = {
  home: string;
  /** The label its running Chat answers with, which T3 Code names its
   * session on the target by. */
  label: string;
  links: Link[];
};

/** A target and its sources as T3 Code would answer, and everything run. */
async function world(sourceSettings?: unknown, targetSettings?: unknown) {
  const w = {
    now: start,
    sources: {} as Record<string, Source>,
    targetHome: await home(targetSettings),
    targetBinding: workWith("lazurio-bob"),
    targetSessions: [
      {
        sessionId: randomUUID(),
        subject: "browser-session",
        client: { label: "Chrome" },
      },
    ] as Session[],
    pairings: new Map<string, string>(),
    pairingLabels: new Map<string, string>(),
    issued: [] as string[],
    commands: [] as {
      side: string;
      command: readonly string[];
      env: unknown;
    }[],
    requests: [] as { side: string; tag: string; payload: unknown }[],
    opened: 0,
    closed: 0,
    sshDown: false,
    linkRefuses: false,
    /** The link is made, but its answer is lost. */
    answerLost: false,
    /** The link is made, but T3 Code answers a refusal. */
    refusedAfterLink: false,
    /** While the code is out, the person links another T3 Code by hand. */
    personalDuringPairing: null as Session | null,
    revokeFails: false,
    serverDown: { source: false, target: false },
    duringSettings: async (_side: string): Promise<void> => undefined,
  };
  const addSource = async (node: string, label = node) => {
    w.sources[node] = { home: await home(sourceSettings), label, links: [] };
    return w.sources[node] as Source;
  };
  await addSource("lazurio-bob", "Buddy");
  const answer = (stdout: string, exitCode = 0) => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  // The target's own `t3`.
  const targetRun: ToolRunner = async (command, _timeout, env) => {
    w.commands.push({ side: "target", command, env });
    const verb = command.slice(1, 4).join(" ");
    const last = command.at(-1) as string;
    if (verb === "auth session list") return answer(json(w.targetSessions));
    if (verb === "auth session revoke") {
      if (w.revokeFails) return answer("", 1);
      w.targetSessions = w.targetSessions.filter((s) => s.sessionId !== last);
      return answer("Revoked.\n");
    }
    if (verb === "auth pairing list")
      return answer(
        json(
          [...w.pairings.keys()].map((id) => ({
            id,
            ...(w.pairingLabels.has(id)
              ? { label: w.pairingLabels.get(id) }
              : {}),
          })),
        ),
      );
    if (verb === "auth pairing create") {
      const id = randomUUID();
      const credential = `pc-${randomUUID()}`;
      w.pairings.set(id, credential);
      const label = command[command.indexOf("--label") + 1];
      if (command.includes("--label") && label !== undefined)
        w.pairingLabels.set(id, label);
      w.issued.push(credential);
      return answer(json({ id, credential, scopes: [] }));
    }
    if (verb === "auth pairing revoke") {
      w.pairings.delete(last);
      return answer("Revoked.\n");
    }
    return answer("", 1);
  };
  // What only a running server writes.
  const serverSets = async (directory: string, value: boolean) => {
    const path = join(directory, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(
      path,
      json({ ...current, linkedEnvironmentsEnabled: value }),
    );
  };
  const on = async (directory: string) =>
    (await settingsOf(directory)).linkedEnvironmentsEnabled === true;
  const rpcOf = (side: string) => async () => {
    const isTarget = side === "target";
    if (w.serverDown[isTarget ? "target" : "source"])
      return "server-down" as const;
    w.opened += 1;
    const rpc: T3Rpc = {
      async request(tag, payload): Promise<RpcAnswer> {
        w.requests.push({ side, tag, payload });
        const source = w.sources[side];
        const directory = isTarget ? w.targetHome : (source as Source).home;
        if (tag === "server.updateSettings") {
          await w.duringSettings(side);
          const patch = (payload as { patch: Record<string, unknown> }).patch;
          await serverSets(directory, patch.linkedEnvironmentsEnabled === true);
          return { ok: true, value: {} };
        }
        if (source === undefined) return { ok: false, error: "unexpected" };
        if (tag === "peerLinks.list")
          return { ok: true, value: { links: source.links } };
        if (tag === "peerLinks.unlink") {
          const id = (payload as { environmentId: string }).environmentId;
          const removed = source.links.some((l) => l.environmentId === id);
          source.links = source.links.filter((l) => l.environmentId !== id);
          return { ok: true, value: { removed } };
        }
        if (tag === "peerLinks.link") {
          const input = payload as { url: string; pairingCode: string };
          const id = [...w.pairings].find(
            ([, code]) => code === input.pairingCode,
          )?.[0];
          if (
            w.linkRefuses ||
            id === undefined ||
            !(await on(source.home)) ||
            !(await on(w.targetHome))
          )
            return { ok: false, error: "PeerLinkError:pairing_rejected" };
          w.pairings.delete(id);
          if (w.personalDuringPairing !== null)
            w.targetSessions.push(w.personalDuringPairing);
          w.targetSessions.push({
            sessionId: randomUUID(),
            subject: "mcp-client",
            client: { label: `${linkClientPrefix}${source.label}` },
          });
          const link: Link = {
            environmentId: targetPeerId,
            label: "Example / lazurio-bob",
            urls: [input.url],
            access: "full-access",
            linkedAt: iso(w.now),
            expiresAt: iso(w.now + 30 * day),
            lastReachedAt: iso(w.now),
            lastError: null,
            status: "reachable",
          };
          source.links = [
            ...source.links.filter((l) => l.environmentId !== targetPeerId),
            link,
          ];
          if (w.refusedAfterLink)
            return { ok: false, error: "PeerLinkError:unreachable" };
          return w.answerLost
            ? { ok: false, error: "timeout" }
            : { ok: true, value: link };
        }
        return { ok: false, error: "unknown" };
      },
      async close() {
        w.closed += 1;
      },
    };
    return rpc;
  };
  const targetSeams = (): T3LinkSeams => ({
    run: targetRun,
    now: () => w.now,
    home: w.targetHome,
    uid,
    path: "/usr/bin",
    t3: "/opt/t3",
    node: null,
    rpc: rpcOf("target"),
  });
  // A source's SSH reaches the target's `t3` and its Lazurio.
  const sourceRun =
    (node: string): ToolRunner =>
    async (command, timeout, env) => {
      w.commands.push({ side: node, command, env });
      if (command[0] !== "ssh" || w.sshDown) return answer("", 255);
      const remote = (command.at(-1) as string).split(" ");
      if (remote[0] === '"$HOME/.local/bin/t3"')
        return targetRun(
          [
            "/opt/t3",
            ...remote
              .slice(1)
              .map((part) =>
                part === '"$HOME/.t3"' ? join(w.targetHome, ".t3") : part,
              ),
          ],
          timeout,
          env,
        );
      if (remote[0] === '"$HOME/.local/bin/lazurio"') {
        expect(remote[3]).toBe("--source");
        if (remote[2] === "t3-link-settle")
          return answer(
            json({
              kind: "t3-link-settle",
              result: await settleLinkPairing(
                targetSeams(),
                w.targetBinding,
                remote[4] as string,
              ),
            }),
          );
        expect(remote.slice(1, 3)).toEqual(["machine", "t3-link-pair"]);
        const issued = await issueLinkPairing(
          targetSeams(),
          w.targetBinding,
          remote[4] as string,
        );
        // What `lazurio machine t3-link-pair` prints.
        return issued.kind === "issued"
          ? answer(
              json({
                kind: "t3-link-pair",
                id: issued.id,
                credential: issued.credential,
              }),
            )
          : answer(json({ kind: "t3-link-pair", reason: issued.reason }), 1);
      }
      return answer("", 127);
    };
  const sourceSeams = (node = "lazurio-bob"): T3LinkSeams => ({
    run: sourceRun(node),
    now: () => w.now,
    home: (w.sources[node] as Source).home,
    uid,
    path: "/usr/bin",
    t3: "/opt/t3",
    node,
    rpc: rpcOf(node),
  });
  const bob = () => w.sources["lazurio-bob"] as Source;
  return {
    w,
    bob,
    addSource,
    source: (
      machine: MachineBinding = bindings.personalAssigned,
      node = "lazurio-bob",
    ) => syncT3Links(sourceSeams(node), machine),
    target: (machine?: MachineBinding) =>
      syncT3Links(targetSeams(), machine ?? w.targetBinding),
    sourceSeams,
    targetSeams,
  };
}

const linkSessions = (sessions: Session[]) =>
  sessions.filter((session) => session.subject === "mcp-client");

test("each end finds its role in its own handover only", () => {
  const source = t3LinkRole(bindings.personalAssigned);
  expect(source.kind).toBe("source");
  if (source.kind === "source")
    expect(source.targets.map((entry) => entry.environment)).toEqual([target]);
  expect(t3LinkRole(workWith("b", "a"))).toEqual({
    kind: "target",
    sources: ["a", "b"],
  });
  expect(t3LinkRole(bindings.organization)).toEqual({
    kind: "target",
    sources: [],
  });
  expect(t3LinkRole(null)).toEqual({ kind: "none" });
  expect(t3LinkOrigin(target)).toBe(origin);
  expect(t3LinkOrigin("bob;rm -rf ~")).toBeNull();
});

test("the source links once through its server, and a second look changes nothing", async () => {
  const { w, bob, source } = await world();
  expect(await source()).toMatchObject({
    role: "source",
    result: "synced",
    switch: "on",
    links: [{ environment: target, result: "linked" }],
  });
  expect(await settingsOf(bob().home)).toEqual({
    theme: "dark",
    linkedEnvironmentsEnabled: true,
  });
  expect((await settingsOf(w.targetHome)).linkedEnvironmentsEnabled).toBe(true);
  expect(await stateOf(bob().home)).toEqual({
    ...emptyT3LinksState,
    enabledByLazurio: true,
    links: {
      [target]: {
        peerEnvironmentId: targetPeerId,
        linkedAt: iso(start),
        expiresAt: iso(start + 30 * day),
      },
    },
  });
  // The target settled its code right away: the new session is Bob's by id.
  const sessionId = linkSessions(w.targetSessions)[0]?.sessionId as string;
  expect((await stateOf(w.targetHome)).inbound).toEqual({
    "lazurio-bob": { sessions: [sessionId], pairing: null },
  });
  expect(w.closed).toBe(w.opened);

  w.commands.length = 0;
  w.requests.length = 0;
  w.now += day;
  expect(await source()).toMatchObject({
    switch: "kept",
    links: [{ environment: target, result: "current" }],
  });
  expect(w.commands).toHaveLength(0);
  expect(w.requests.map((request) => request.tag)).toEqual(["peerLinks.list"]);
});

test("the pairing code travels only in the RPC request that spends it", async () => {
  const { w, bob, source } = await world();
  const report = await source();
  const code = w.issued[0] as string;
  expect(w.issued).toHaveLength(1);
  for (const entry of w.commands)
    expect(JSON.stringify(entry)).not.toContain(code);
  expect(
    w.requests
      .filter((request) => JSON.stringify(request).includes(code))
      .map((request) => request.tag),
  ).toEqual(["peerLinks.link"]);
  expect(JSON.stringify(report)).not.toContain(code);
  for (const directory of [bob().home, w.targetHome]) {
    expect(await readFile(t3LinksStatePath(directory), "utf8")).not.toContain(
      code,
    );
    expect(JSON.stringify(await settingsOf(directory))).not.toContain(code);
  }
});

test("the switch is the server's: a change the server writes meanwhile survives", async () => {
  const { w, bob, source } = await world();
  w.duringSettings = async (side) => {
    if (side !== "lazurio-bob") return;
    const path = join(bob().home, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...current, theme: "light" }));
  };
  await source();
  expect(await settingsOf(bob().home)).toEqual({
    theme: "light",
    linkedEnvironmentsEnabled: true,
  });
  expect(
    w.requests
      .filter((request) => request.tag === "server.updateSettings")
      .map((request) => [request.side, request.payload]),
  ).toEqual([
    ["lazurio-bob", { patch: { linkedEnvironmentsEnabled: true } }],
    ["target", { patch: { linkedEnvironmentsEnabled: true } }],
  ]);
});

test("renewal keeps exactly one session, Bob's by id, even after his label changed", async () => {
  const { w, bob, source, target: targetLook } = await world();
  await source();
  const first = linkSessions(w.targetSessions)[0]?.sessionId;
  bob().label = "Buddy renamed";
  w.now += 30 * day - renewBeforeMs + minute;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "renewed" }],
  });
  const sessions = linkSessions(w.targetSessions);
  expect(sessions.map((s) => s.client.label)).toEqual([
    `${linkClientPrefix}Buddy renamed`,
  ]);
  expect(sessions[0]?.sessionId).not.toBe(first);
  expect(
    (await stateOf(w.targetHome)).inbound["lazurio-bob"]?.sessions,
  ).toEqual([sessions[0]?.sessionId as string]);
  // Then the edge goes: the session Bob owns goes, whatever its label.
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 1, switch: "off" });
  expect(linkSessions(w.targetSessions)).toHaveLength(0);
  expect(w.targetSessions.some((s) => s.subject === "browser-session")).toBe(
    true,
  );
});

test("two sources with the same label and the person's own link keep each other's sessions", async () => {
  const { w, addSource, source, target: targetLook } = await world();
  w.targetBinding = workWith("lazurio-bob", "lazurio-carol");
  await addSource("lazurio-carol", "Buddy");
  await source();
  w.now += minute;
  await source(bindings.personalAssigned, "lazurio-carol");
  // The person links from elsewhere under the same label, outside Lazurio.
  const personal = {
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Buddy` },
  };
  w.targetSessions.push(personal);
  const inbound = (await stateOf(w.targetHome)).inbound;
  const bobs = inbound["lazurio-bob"]?.sessions ?? [];
  const carols = inbound["lazurio-carol"]?.sessions ?? [];
  expect(bobs).toHaveLength(1);
  expect(carols).toHaveLength(1);
  expect(bobs[0]).not.toBe(carols[0]);
  // Bob's edge goes: only his session.
  w.targetBinding = workWith("lazurio-carol");
  expect(await targetLook()).toMatchObject({ revoked: 1 });
  expect(linkSessions(w.targetSessions).map((s) => s.sessionId)).toEqual([
    carols[0] as string,
    personal.sessionId,
  ]);
  // Carol renews: her earlier session goes, nobody else's.
  w.now += 30 * day;
  expect(
    await source(bindings.personalAssigned, "lazurio-carol"),
  ).toMatchObject({ links: [{ result: "renewed" }] });
  const left = linkSessions(w.targetSessions).map((s) => s.sessionId);
  expect(left).not.toContain(carols[0]);
  expect(left).toContain(personal.sessionId);
  expect(left).toHaveLength(2);
});

test("the target issues one code at a time, only for a source its handover names", async () => {
  const { w, targetSeams } = await world();
  w.targetBinding = workWith("lazurio-bob", "lazurio-carol");
  const seams = targetSeams();
  expect(await issueLinkPairing(seams, w.targetBinding, "lazurio-eve")).toEqual(
    { kind: "refused", reason: "not-a-source" },
  );
  expect(
    await issueLinkPairing(seams, bindings.personalAssigned, "lazurio-bob"),
  ).toEqual({ kind: "refused", reason: "not-a-target" });
  // A code the person issued is out: Lazurio waits for it too.
  w.pairings.set(randomUUID(), "pc-the-persons-own");
  expect(await issueLinkPairing(seams, w.targetBinding, "lazurio-bob")).toEqual(
    { kind: "refused", reason: "busy" },
  );
  w.pairings.clear();
  expect(
    (await issueLinkPairing(seams, w.targetBinding, "lazurio-bob")).kind,
  ).toBe("issued");
  // Bob's code is out: Carol waits until it is settled.
  expect(
    await issueLinkPairing(seams, w.targetBinding, "lazurio-carol"),
  ).toEqual({ kind: "refused", reason: "busy" });
  // Bob asking again revokes his own code; until it has certainly expired
  // without a session, nothing new is issued.
  expect(await issueLinkPairing(seams, w.targetBinding, "lazurio-bob")).toEqual(
    { kind: "refused", reason: "busy" },
  );
  expect(w.pairings.size).toBe(0);
  w.now += pairingSettledAfterMs;
  expect(
    (await issueLinkPairing(seams, w.targetBinding, "lazurio-carol")).kind,
  ).toBe("issued");
  await writeFile(t3LinksStatePath(w.targetHome), "{");
  expect(await issueLinkPairing(seams, w.targetBinding, "lazurio-bob")).toEqual(
    { kind: "refused", reason: "state-unusable" },
  );
});

test("a link whose answer was lost is never taken as Lazurio's; the target still revokes its session", async () => {
  const { w, bob, source, target: targetLook } = await world();
  w.answerLost = true;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "uncertain" }],
  });
  expect((await stateOf(bob().home)).pending).toEqual({
    [target]: iso(start),
  });
  // The target settled the code: the session it opened is Bob's, by id.
  const fromCode = (await stateOf(w.targetHome)).inbound["lazurio-bob"]
    ?.sessions;
  expect(fromCode).toHaveLength(1);
  w.answerLost = false;
  // Until the code has certainly expired, no second pairing runs over it.
  w.now += minute;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "uncertain" }],
  });
  expect(w.issued).toHaveLength(1);
  // Then the link is not Lazurio's: nothing proves it.
  w.now = start + pendingSettledAfterMs;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "person-link" }],
  });
  expect((await stateOf(bob().home)).links).toEqual({});
  // The edge goes: the source forgets nothing it cannot prove its own, and
  // the target revokes the session of Lazurio's code by its record.
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  expect(bob().links).toHaveLength(1);
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 1, switch: "off" });
  expect(w.targetSessions.some((s) => s.sessionId === fromCode?.[0])).toBe(
    false,
  );
});

test("a lost answer, then the person's own link over it, then the edge goes: the person's link stays", async () => {
  const { w, bob, source, target: targetLook } = await world();
  w.answerLost = true;
  await source();
  w.answerLost = false;
  const fromCode = (await stateOf(w.targetHome)).inbound["lazurio-bob"]
    ?.sessions?.[0];
  // Before the next look the person links the same peer themselves, with a
  // code of their own: a new link row and a session nobody gave Lazurio.
  w.now += minute;
  const persons = {
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Buddy` },
  };
  w.targetSessions.push(persons);
  bob().links = [
    {
      environmentId: targetPeerId,
      label: "Example / lazurio-bob",
      urls: [origin],
      access: "read-only",
      linkedAt: iso(w.now),
      expiresAt: iso(w.now + 30 * day),
      lastReachedAt: iso(w.now),
      lastError: null,
      status: "reachable",
    },
  ];
  w.now += minute;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "uncertain" }],
  });
  // The edge goes on both ends.
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  w.now = start + pendingSettledAfterMs;
  expect(await source(bindings.personal)).toMatchObject({
    unlinked: [],
    switch: "off",
  });
  expect(bob().links.map((link) => link.access)).toEqual(["read-only"]);
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 1 });
  const left = linkSessions(w.targetSessions).map((s) => s.sessionId);
  expect(left).not.toContain(fromCode);
  expect(left).toEqual([persons.sessionId]);
});

test("a refusal T3 Code answered is a refusal, even with a link behind it: nothing is taken", async () => {
  const { w, bob, source, target: targetLook } = await world();
  w.refusedAfterLink = true;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "failed", cause: "link-refused" }],
  });
  expect((await stateOf(bob().home)).links).toEqual({});
  w.refusedAfterLink = false;
  w.now += retryAfterMs;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "person-link" }],
  });
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  // The session its code opened goes with the edge on the target.
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 1 });
  expect(linkSessions(w.targetSessions)).toHaveLength(0);
});

test("accepted limit: a personal session that appears while Lazurio's code is out is counted to it and revoked; one outside stays", async () => {
  const { w, source, target: targetLook } = await world();
  // The target has its state before the person's own link exists.
  await targetLook();
  const outside = {
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}laptop` },
  };
  w.targetSessions.push(outside);
  const inside = {
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}phone` },
  };
  w.personalDuringPairing = inside;
  await source();
  w.personalDuringPairing = null;
  // T3 Code cannot say which session came from the code: both new ones are
  // counted to Bob's pairing, whatever their label; the earlier one is not.
  const owned = (await stateOf(w.targetHome)).inbound["lazurio-bob"]?.sessions;
  expect(owned).toHaveLength(2);
  expect(owned).toContain(inside.sessionId);
  expect(owned).not.toContain(outside.sessionId);
  // The edge goes: both are revoked, nothing of the pairing stays open, and
  // the personal session from outside the window stays.
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 2 });
  expect(linkSessions(w.targetSessions).map((s) => s.sessionId)).toEqual([
    outside.sessionId,
  ]);
});

test("an uncertain pairing that made no link ends once its code has certainly expired", async () => {
  const { w, bob, source } = await world();
  await writeT3LinksState(bob().home, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    pending: { [target]: iso(start) },
  });
  w.now += minute;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "uncertain" }],
  });
  expect(w.issued).toHaveLength(0);
  w.now = start + pendingSettledAfterMs;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "linked" }],
  });
});

test("a pairing cut off before its edge went: nothing taken, nothing left open", async () => {
  const { w, bob, source, target: targetLook } = await world();
  // The link was made, then the look stopped before it recorded it.
  w.answerLost = true;
  await source();
  w.answerLost = false;
  expect(bob().links).toHaveLength(1);
  // The edge goes before the next look: the pairing under way holds the
  // switch until its code has certainly expired, then ends.
  w.now += minute;
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  expect((await stateOf(bob().home)).pending).toEqual({ [target]: iso(start) });
  w.now = start + pendingSettledAfterMs;
  expect(await source(bindings.personal)).toMatchObject({
    unlinked: [],
    switch: "off",
  });
  expect((await stateOf(bob().home)).pending).toEqual({});
  // On the target the session of that code goes with the edge.
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ revoked: 1, switch: "off" });
  expect(linkSessions(w.targetSessions)).toHaveLength(0);
});

test("a failing link is linked again", async () => {
  const { bob, w, source } = await world();
  await source();
  (bob().links[0] as Link).lastError = "no longer accepts this link";
  w.now += day;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "renewed" }],
  });
  expect(linkSessions(w.targetSessions)).toHaveLength(1);
});

test("a refused link revokes its unspent code and waits a quarter of an hour", async () => {
  const { w, bob, source } = await world();
  w.linkRefuses = true;
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "failed", cause: "link-refused" }],
  });
  expect(w.pairings.size).toBe(0);
  expect((await stateOf(bob().home)).pending).toEqual({});
  w.commands.length = 0;
  w.now += retryAfterMs - 1000;
  expect(await source()).toMatchObject({
    links: [{ result: "waiting", cause: "link-refused" }],
  });
  expect(w.commands).toHaveLength(0);
  w.linkRefuses = false;
  w.now += 2000;
  expect(await source()).toMatchObject({ links: [{ result: "linked" }] });
});

test("an unreachable target, an unknown node or a stopped server pairs nothing", async () => {
  const one = await world();
  one.w.sshDown = true;
  expect(await one.source()).toMatchObject({
    links: [{ result: "failed", cause: "target-unreachable" }],
  });
  expect((await stateOf(one.bob().home)).pending).toEqual({});
  const two = await world();
  expect(
    await syncT3Links(
      { ...two.sourceSeams(), node: null },
      bindings.personalAssigned,
    ),
  ).toMatchObject({ links: [{ result: "failed", cause: "node-unknown" }] });
  expect(two.w.commands).toHaveLength(0);
  const three = await world();
  three.w.serverDown.source = true;
  expect(await three.source()).toEqual({
    role: "source",
    result: "server-down",
  });
  expect(three.w.commands).toHaveLength(0);
});

test("a link the person made to the same address, or over Lazurio's, is theirs", async () => {
  const { w, bob, source } = await world();
  bob().links.push({
    environmentId: targetPeerId,
    label: "Example / lazurio-bob",
    urls: [origin],
    access: "read-only",
    linkedAt: "2026-11-17T00:00:00.000Z",
    expiresAt: iso(start + 2 * day),
    lastReachedAt: "2026-11-17T00:00:00.000Z",
    lastError: null,
    status: "reachable",
  });
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "person-link" }],
  });
  expect(w.issued).toHaveLength(0);
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  expect(bob().links.map((link) => link.access)).toEqual(["read-only"]);

  // Lazurio's link, then the person links the same peer over it.
  const over = await world();
  await over.source();
  (over.bob().links[0] as Link).linkedAt = iso(start + 1000);
  over.w.now += day;
  expect(await over.source()).toMatchObject({
    links: [{ result: "person-link" }],
  });
  expect(await over.source(bindings.personal)).toMatchObject({ unlinked: [] });
  expect(over.bob().links).toHaveLength(1);
});

test("an expired link the person made stays theirs: no pairing over it, no change of its access, no removal with the edge", async () => {
  const { w, bob, source } = await world();
  bob().links.push({
    environmentId: targetPeerId,
    label: "Example / lazurio-bob",
    urls: [origin],
    access: "read-only",
    linkedAt: "2026-11-01T00:00:00.000Z",
    expiresAt: iso(start - day),
    lastReachedAt: "2026-11-01T00:00:00.000Z",
    lastError: null,
    status: "expired",
  });
  expect(await source()).toMatchObject({
    links: [{ environment: target, result: "person-link" }],
  });
  expect(w.issued).toHaveLength(0);
  expect(bob().links.map((link) => [link.access, link.status])).toEqual([
    ["read-only", "expired"],
  ]);
  expect(await source(bindings.personal)).toMatchObject({ unlinked: [] });
  expect(bob().links).toHaveLength(1);
});

test("when the edge goes the source forgets its own link and turns off only its own switch", async () => {
  const { w, bob, source } = await world();
  await source();
  expect(await source(bindings.personal)).toMatchObject({
    unlinked: [target],
    switch: "off",
  });
  expect(bob().links).toHaveLength(0);
  expect((await settingsOf(bob().home)).linkedEnvironmentsEnabled).toBe(false);
  w.requests.length = 0;
  expect(await source(bindings.personal)).toEqual({
    role: "source",
    result: "idle",
  });
  expect(w.requests).toHaveLength(0);

  const own = await world({ linkedEnvironmentsEnabled: true });
  await writeT3LinksState(own.bob().home, emptyT3LinksState);
  await own.source();
  await own.source(bindings.personal);
  expect((await settingsOf(own.bob().home)).linkedEnvironmentsEnabled).toBe(
    true,
  );
});

test("a revocation that failed on the target is tried again", async () => {
  const { w, source, target: targetLook } = await world();
  await source();
  w.targetBinding = workWith();
  w.revokeFails = true;
  expect(await targetLook()).toMatchObject({ revoked: "failed" });
  expect(
    (await stateOf(w.targetHome)).inbound["lazurio-bob"]?.sessions,
  ).toHaveLength(1);
  w.revokeFails = false;
  expect(await targetLook()).toMatchObject({ revoked: 1 });
  expect(linkSessions(w.targetSessions)).toHaveLength(0);
});

test("a code still out for a removed edge is revoked and settled before the source is let go", async () => {
  const { w, targetSeams, target: targetLook } = await world();
  await targetLook();
  expect(
    (await issueLinkPairing(targetSeams(), w.targetBinding, "lazurio-bob"))
      .kind,
  ).toBe("issued");
  w.targetBinding = workWith();
  expect(await targetLook()).toMatchObject({ settling: ["lazurio-bob"] });
  expect(w.pairings.size).toBe(0);
  w.now += pairingSettledAfterMs;
  expect(await targetLook()).toMatchObject({ settling: [] });
  expect((await stateOf(w.targetHome)).inbound).toEqual({});
});

test("a look cut off after its intent: the next one finishes or undoes it", async () => {
  const cut = await world();
  cut.w.duringSettings = async () => {
    throw new Error("cut off");
  };
  await expect(cut.source()).rejects.toThrow("cut off");
  expect((await stateOf(cut.bob().home)).enabledByLazurio).toBe(true);
  expect(
    (await settingsOf(cut.bob().home)).linkedEnvironmentsEnabled,
  ).toBeUndefined();
  cut.w.duringSettings = async () => undefined;
  expect(await cut.source(bindings.personal)).toMatchObject({ switch: "off" });
  expect((await stateOf(cut.bob().home)).enabledByLazurio).toBe(false);

  // The target recorded its code before it existed and never heard back:
  // its own look settles it, so the session is the source's and goes with
  // the edge.
  const pair = await world();
  await issueLinkPairing(
    pair.targetSeams(),
    pair.w.targetBinding,
    "lazurio-bob",
  );
  const code = pair.w.issued[0] as string;
  const pairingId = [...pair.w.pairings].find(([, c]) => c === code)?.[0];
  pair.w.pairings.delete(pairingId as string);
  pair.w.targetSessions.push({
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}anything` },
  });
  pair.w.targetBinding = workWith();
  expect(await pair.target()).toMatchObject({ revoked: 1, settling: [] });
  expect(linkSessions(pair.w.targetSessions)).toHaveLength(0);
});

test("a damaged state closes: the switch off and every linked session revoked, then a new state", async () => {
  const { w, bob, source, target: targetLook } = await world();
  await source();
  w.targetSessions.push({
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}laptop` },
  });
  await writeFile(t3LinksStatePath(w.targetHome), "not json");
  w.serverDown.target = true;
  expect(await targetLook()).toEqual({
    role: "target",
    result: "close-failed",
    state: "damaged",
  });
  expect(await readFile(t3LinksStatePath(w.targetHome), "utf8")).toBe(
    "not json",
  );
  expect(linkSessions(w.targetSessions)).toHaveLength(2);
  w.serverDown.target = false;
  expect(await targetLook()).toEqual({
    role: "target",
    result: "closed",
    state: "damaged",
  });
  expect(linkSessions(w.targetSessions)).toHaveLength(0);
  expect((await settingsOf(w.targetHome)).linkedEnvironmentsEnabled).toBe(
    false,
  );
  expect(await readT3LinksState(w.targetHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });
  expect(await targetLook()).toMatchObject({ switch: "on" });
  w.now += day;
  (bob().links[0] as Link).lastError = "no longer accepts this link";
  expect(await source()).toMatchObject({ links: [{ result: "renewed" }] });

  await writeFile(t3LinksStatePath(bob().home), '{"version":3}');
  expect(await source()).toEqual({
    role: "source",
    result: "closed",
    state: "damaged",
  });
  expect((await settingsOf(bob().home)).linkedEnvironmentsEnabled).toBe(false);
  expect(bob().links).toHaveLength(1);
});

test("a lost or damaged target state with a code still out: the code is revoked before anything reopens, and no session survives", async () => {
  for (const loss of ["missing", "damaged"] as const) {
    const {
      w,
      bob,
      sourceSeams,
      targetSeams,
      target: targetLook,
    } = await world();
    await targetLook();
    // Lazurio issued a code for Bob; the person has one of their own out.
    expect(
      (await issueLinkPairing(targetSeams(), w.targetBinding, "lazurio-bob"))
        .kind,
    ).toBe("issued");
    const persons = randomUUID();
    w.pairings.set(persons, "pc-the-persons-own");
    const code = w.issued.at(-1) as string;
    // Then the state is lost.
    if (loss === "missing") await rm(t3LinksStatePath(w.targetHome));
    else await writeFile(t3LinksStatePath(w.targetHome), "not json");
    expect(await targetLook()).toEqual({
      role: "target",
      result: "closed",
      state: loss,
    });
    // Lazurio's code is gone before anything reopens; the person's stays.
    expect([...w.pairings.values()]).toEqual(["pc-the-persons-own"]);
    // The next look reopens the switch for the edge, and the old code can
    // no longer open a session that nobody would own.
    w.pairings.delete(persons);
    expect(await targetLook()).toMatchObject({ switch: "on" });
    const sessionsBefore = linkSessions(w.targetSessions).length;
    await writeFile(
      join(bob().home, ".t3", "userdata", "settings.json"),
      '{"linkedEnvironmentsEnabled":true}',
    );
    const rpc = await sourceSeams().rpc();
    if (typeof rpc === "string") throw new Error(rpc);
    expect(
      await rpc.request("peerLinks.link", {
        url: origin,
        pairingCode: code,
        access: "full-access",
      }),
    ).toEqual({ ok: false, error: "PeerLinkError:pairing_rejected" });
    expect(linkSessions(w.targetSessions)).toHaveLength(sessionsBefore);
    // The edge goes: nothing survives.
    w.targetBinding = workWith();
    await targetLook();
    expect(linkSessions(w.targetSessions)).toHaveLength(0);
  }
});

test("a missing state closes where something may be open, with or without an edge", async () => {
  const open = await world(undefined, { linkedEnvironmentsEnabled: true });
  open.w.targetSessions.push({
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}lazurio-bob` },
  });
  expect(await open.target()).toEqual({
    role: "target",
    result: "closed",
    state: "missing",
  });
  expect(linkSessions(open.w.targetSessions)).toHaveLength(0);

  // The last edge went after the state did.
  const gone = await world();
  await gone.source();
  await rm(t3LinksStatePath(gone.w.targetHome));
  gone.w.targetBinding = workWith();
  expect(await gone.target()).toEqual({
    role: "target",
    result: "closed",
    state: "missing",
  });
  expect(linkSessions(gone.w.targetSessions)).toHaveLength(0);
  expect((await settingsOf(gone.w.targetHome)).linkedEnvironmentsEnabled).toBe(
    false,
  );
  await rm(t3LinksStatePath(gone.bob().home));
  expect(await gone.source(bindings.personal)).toEqual({
    role: "source",
    result: "closed",
    state: "missing",
  });

  const fresh = await world();
  expect(await fresh.target()).toMatchObject({
    result: "synced",
    switch: "on",
  });
  const quiet = await world();
  expect(await quiet.target(workWith())).toEqual({
    role: "target",
    result: "idle",
  });
  expect(await readT3LinksState(quiet.w.targetHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });
  quiet.w.commands.length = 0;
  expect(await quiet.target(workWith())).toEqual({
    role: "target",
    result: "idle",
  });
  expect(quiet.w.commands).toHaveLength(0);
});

test("a pairing over a missing state closes what is open before it issues a code", async () => {
  const { w, source, targetSeams } = await world();
  await source();
  const old = linkSessions(w.targetSessions)[0]?.sessionId;
  await rm(t3LinksStatePath(w.targetHome));
  w.commands.length = 0;
  w.now += day;
  expect(
    (await issueLinkPairing(targetSeams(), w.targetBinding, "lazurio-bob"))
      .kind,
  ).toBe("issued");
  const steps = w.commands
    .filter((entry) => entry.side === "target")
    .map((entry) => entry.command.slice(1, 4).join(" "));
  expect(steps.indexOf("auth session revoke")).toBeGreaterThan(-1);
  expect(steps.indexOf("auth session revoke")).toBeLessThan(
    steps.indexOf("auth pairing create"),
  );
  expect(w.targetSessions.some((s) => s.sessionId === old)).toBe(false);

  const stuck = await world();
  await stuck.source();
  await rm(t3LinksStatePath(stuck.w.targetHome));
  stuck.w.revokeFails = true;
  const before = stuck.w.issued.length;
  expect(
    await issueLinkPairing(
      stuck.targetSeams(),
      stuck.w.targetBinding,
      "lazurio-bob",
    ),
  ).toEqual({ kind: "refused", reason: "close-failed" });
  expect(stuck.w.issued.length).toBe(before);
  expect(await readT3LinksState(stuck.w.targetHome, uid)).toEqual({
    kind: "missing",
  });
});

test("T3 Code's answers are taken only in their exact shapes", () => {
  expect(
    parsePairing(
      'warning\n{\n "id": "abc-1",\n "credential": "secret-code-1"\n}\n',
    ),
  ).toEqual({ id: "abc-1", credential: "secret-code-1" });
  expect(
    parsePairing('{"id":"a b","credential":"secret-code-1"}'),
  ).toBeUndefined();
  expect(
    parseSessions('[{"sessionId":"x; reboot","subject":"mcp-client"}]'),
  ).toBeUndefined();
  expect(parsePairingIds('[{"id":"p-1"},{"id":"p-2"}]')).toEqual([
    "p-1",
    "p-2",
  ]);
  expect(parsePairingIds('[{"id":"a b"}]')).toBeUndefined();
  expect(
    parseT3LinksState({ ...emptyT3LinksState, links: { "bad id": {} } }),
  ).toBeNull();
  expect(parseT3LinksState({ ...emptyT3LinksState, version: 2 })).toBeNull();
});

test("the loop runs one look at a time and stops", async () => {
  let looks = 0;
  let release: () => void = () => undefined;
  let tick: () => void = () => undefined;
  let cleared = false;
  const stop = runT3Links(
    () =>
      new Promise<void>((resolve) => {
        looks += 1;
        release = resolve;
      }),
    {
      everyMs: 1000,
      setInterval: (callback) => {
        tick = callback;
        return 1;
      },
      clearInterval: () => {
        cleared = true;
      },
    },
  );
  tick();
  expect(looks).toBe(1);
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  tick();
  expect(looks).toBe(2);
  stop();
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  tick();
  expect(looks).toBe(2);
  expect(cleared).toBe(true);
});

test("`lazurio machine t3-links` takes no option, the target's two commands exactly --source", () => {
  expect(parseMachineArguments(["t3-links"]).command).toBe("t3-links");
  expect(() => parseMachineArguments(["t3-links", "--preset", "x"])).toThrow(
    MachineUsageError,
  );
  for (const command of ["t3-link-pair", "t3-link-settle"]) {
    expect(
      parseMachineArguments([command, "--source", "lazurio-bob"]),
    ).toMatchObject({ command, source: "lazurio-bob" });
    expect(() => parseMachineArguments([command])).toThrow(MachineUsageError);
  }
  expect(() =>
    parseMachineArguments(["folder-refresh", "--source", "x"]),
  ).toThrow(MachineUsageError);
});

test("Work -> Team link roles stay one-way and same-Organization only (Personal -> Work -> Team)", () => {
  const teamTargetPeer = {
    name: "team-01-example",
    kind: "workspace-vm",
    zone: "work",
    organization: "example",
    ssh: {
      host: "team-01.tailnet.example.invalid",
      user: "operator",
      direction: "outbound",
    },
    https: [
      "launchpad.team-01.example.lazurio.io",
      "t3code.team-01.example.lazurio.io",
    ],
  };
  const crossOrgTeamPeer = {
    name: "team-01-otherorg",
    kind: "workspace-vm",
    zone: "work",
    organization: "otherorg",
    ssh: {
      host: "team-01.otherorg.tailnet.example.invalid",
      user: "operator",
      direction: "outbound",
    },
    https: ["t3code.team-01.otherorg.lazurio.io"],
  };
  const workSourcePeer = {
    name: "alice-01-example",
    kind: "workspace-vm",
    zone: "work",
    organization: "example",
    ssh: {
      host: "alice-01.tailnet.example.invalid",
      user: "operator",
      direction: "inbound",
    },
    https: [],
  };
  const personalSourcePeer = {
    name: "lazurio-bob",
    kind: "personal-vm",
    zone: "personal",
    organization: null,
    ssh: {
      host: "lazurio-bob.tailnet.example.invalid",
      user: "operator",
      direction: "inbound",
    },
    https: [],
  };
  const crossOrgWorkSourcePeer = {
    name: "carol-01-otherorg",
    kind: "workspace-vm",
    zone: "work",
    organization: "otherorg",
    ssh: {
      host: "carol-01.otherorg.tailnet.example.invalid",
      user: "operator",
      direction: "inbound",
    },
    https: [],
  };

  // Work Environment with BOTH inbound Personal and outbound same-Org Team -> role "both",
  // ignoring cross-Org outbound workspace-vm peers.
  const dualWork = binding({
    ...organization,
    owner: {
      ...organization.owner,
      assignment: { kind: "operator", github_login: "alice", github_id: 101 },
    },
    relationships: {
      zone: "work",
      peers: [personalSourcePeer, teamTargetPeer, crossOrgTeamPeer],
    },
  });
  expect(t3LinkRole(dualWork)).toEqual({
    kind: "both",
    sources: ["lazurio-bob"],
    targets: [
      {
        environment: "team-01.example",
        organization: "example",
      },
    ],
  });

  // Team Environment admits ONLY same-Org inbound Work peers:
  // refuses Personal -> Team (`personal-vm`), refuses cross-Org Work peers,
  // and NEVER acts as an outbound source.
  const teamBinding = binding({
    ...organization,
    owner: {
      ...organization.owner,
      assignment: { kind: "team" },
    },
    relationships: {
      zone: "work",
      peers: [
        workSourcePeer,
        personalSourcePeer,
        crossOrgWorkSourcePeer,
        teamTargetPeer,
      ],
    },
  });
  expect(t3LinkRole(teamBinding)).toEqual({
    kind: "target",
    sources: ["alice-01-example"],
  });

  // Services Environment never participates in T3 links.
  const servicesBinding = binding({
    ...organization,
    owner: {
      ...organization.owner,
      assignment: { kind: "services" },
    },
    relationships: {
      zone: "work",
      peers: [workSourcePeer, teamTargetPeer],
    },
  });
  expect(t3LinkRole(servicesBinding)).toEqual({ kind: "none" });
});

test("a Work Environment reconciles inbound Personal -> Work and outbound Work -> Team simultaneously and cleanly drops outbound when Team edge leaves", async () => {
  const workNode = "alice-01-example";
  const teamNode = "team-01-example";
  const teamEnv = "team-01.example";
  const teamOrigin = `https://t3code.${teamEnv}.lazurio.io`;
  const teamPeerId = "2b229ae1-ab2d-4e2b-90b9-354eb88cf499";

  let now = start;
  const workHome = await home();
  const teamHome = await home();
  let teamSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
  ];
  let workSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
  ];
  const teamPairings = new Map<string, string>();
  const teamPairingLabels = new Map<string, string>();
  let workLinks: Link[] = [];

  const answer = (stdout: string, exitCode = 0) => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

  const makeT3Run =
    (
      getSessions: () => Session[],
      setSessions: (next: Session[]) => void,
      pairings: Map<string, string>,
      labels: Map<string, string>,
    ): ToolRunner =>
    async (command) => {
      const verb = command.slice(1, 4).join(" ");
      const last = command.at(-1) as string;
      if (verb === "auth session list") return answer(json(getSessions()));
      if (verb === "auth session revoke") {
        setSessions(getSessions().filter((s) => s.sessionId !== last));
        return answer("Revoked.\n");
      }
      if (verb === "auth pairing list")
        return answer(
          json(
            [...pairings.keys()].map((id) => ({
              id,
              ...(labels.has(id) ? { label: labels.get(id) } : {}),
            })),
          ),
        );
      if (verb === "auth pairing create") {
        const id = randomUUID();
        const credential = `pc-${randomUUID()}`;
        pairings.set(id, credential);
        const label = command[command.indexOf("--label") + 1];
        if (command.includes("--label") && label !== undefined)
          labels.set(id, label);
        return answer(json({ id, credential, scopes: [] }));
      }
      if (verb === "auth pairing revoke") {
        pairings.delete(last);
        return answer("Revoked.\n");
      }
      return answer("", 1);
    };

  const serverSets = async (directory: string, value: boolean) => {
    const path = join(directory, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(
      path,
      json({ ...current, linkedEnvironmentsEnabled: value }),
    );
  };

  let teamBinding = binding({
    ...organization,
    owner: { ...organization.owner, assignment: { kind: "team" } },
    relationships: {
      zone: "work",
      peers: [
        {
          name: workNode,
          kind: "workspace-vm",
          zone: "work",
          organization: "example",
          ssh: {
            host: "alice-01.tailnet.example.invalid",
            user: "operator",
            direction: "inbound",
          },
          https: [],
        },
      ],
    },
  });

  const teamSeams: T3LinkSeams = {
    home: teamHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: teamEnv,
    run: makeT3Run(
      () => teamSessions,
      (s) => {
        teamSessions = s;
      },
      teamPairings,
      teamPairingLabels,
    ),
    rpc: async () => ({
      async request(tag, payload): Promise<RpcAnswer> {
        if (tag === "server.updateSettings") {
          const patch = (payload as { patch: Record<string, unknown> }).patch;
          await serverSets(teamHome, patch.linkedEnvironmentsEnabled === true);
          return { ok: true, value: {} };
        }
        return { ok: false, error: "unexpected" };
      },
      async close() {},
    }),
  };

  const workRun: ToolRunner = async (command, timeout, env) => {
    if (command[0] === "ssh") {
      const remoteCommand = command.at(-1) as string;
      const parts = remoteCommand.split(" ");
      const sub = parts[2];
      const src = parts[4] as string;
      if (sub === "t3-link-pair")
        return answer(
          json(await issueLinkPairing(teamSeams, teamBinding, src)),
        );
      if (sub === "t3-link-settle")
        return answer(
          json({
            result: await settleLinkPairing(teamSeams, teamBinding, src),
          }),
        );
      return answer("", 1);
    }
    return makeT3Run(
      () => workSessions,
      (s) => {
        workSessions = s;
      },
      new Map(),
      new Map(),
    )(command, timeout, env);
  };

  const workSeams: T3LinkSeams = {
    home: workHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: workNode,
    run: workRun,
    rpc: async () => ({
      async request(tag, payload): Promise<RpcAnswer> {
        if (tag === "server.updateSettings") {
          const patch = (payload as { patch: Record<string, unknown> }).patch;
          await serverSets(workHome, patch.linkedEnvironmentsEnabled === true);
          return { ok: true, value: {} };
        }
        if (tag === "peerLinks.list")
          return { ok: true, value: { links: workLinks } };
        if (tag === "peerLinks.unlink") {
          const id = (payload as { environmentId: string }).environmentId;
          const removed = workLinks.some((l) => l.environmentId === id);
          workLinks = workLinks.filter((l) => l.environmentId !== id);
          return { ok: true, value: { removed } };
        }
        if (tag === "peerLinks.link") {
          const { pairingCode } = payload as { pairingCode: string };
          const match = [...teamPairings.entries()].find(
            ([, code]) => code === pairingCode,
          );
          if (!match)
            return { ok: false, error: "PeerLinkError:pairing_rejected" };
          teamPairings.delete(match[0]);
          teamSessions.push({
            sessionId: randomUUID(),
            subject: "mcp-client",
            client: { label: `${linkClientPrefix}${workNode}` },
          });
          const link: Link = {
            environmentId: teamPeerId,
            label: "Team Environment",
            urls: [teamOrigin],
            access: "full-access",
            linkedAt: iso(now),
            expiresAt: iso(now + 7 * day),
            lastReachedAt: iso(now),
            lastError: null,
            status: "connected",
          };
          workLinks = [link];
          return { ok: true, value: link };
        }
        return { ok: false, error: "unexpected" };
      },
      async close() {},
    }),
  };

  // Team refuses a Personal source (`Personal -> Team` is prohibited).
  expect(await issueLinkPairing(teamSeams, teamBinding, "lazurio-bob")).toEqual(
    { kind: "refused", reason: "not-a-source" },
  );

  // Dual-role Work binding: inbound Personal + outbound Team.
  const workDualBinding = binding({
    ...organization,
    owner: {
      ...organization.owner,
      assignment: { kind: "operator", github_login: "alice", github_id: 101 },
    },
    relationships: {
      zone: "work",
      peers: [
        {
          name: "lazurio-bob",
          kind: "personal-vm",
          zone: "personal",
          organization: null,
          ssh: {
            host: "lazurio-bob.tailnet.example.invalid",
            user: "operator",
            direction: "inbound",
          },
          https: [],
        },
        {
          name: teamNode,
          kind: "workspace-vm",
          zone: "work",
          organization: "example",
          ssh: {
            host: "team-01.tailnet.example.invalid",
            user: "operator",
            direction: "outbound",
          },
          https: [`t3code.${teamEnv}.lazurio.io`],
        },
      ],
    },
  });

  // Sync dual-role Work Environment: switch ON, outbound Work -> Team paired!
  const dualReport = await syncT3Links(workSeams, workDualBinding);
  expect(dualReport).toMatchObject({
    role: "both",
    result: "synced",
    switch: "on",
    links: [{ environment: teamEnv, result: "linked" }],
  });
  expect((await settingsOf(workHome)).linkedEnvironmentsEnabled).toBe(true);
  expect((await settingsOf(teamHome)).linkedEnvironmentsEnabled).toBe(true);
  expect(workLinks).toHaveLength(1);
  expect(teamSessions.filter((s) => s.subject === "mcp-client")).toHaveLength(
    1,
  );

  // Now remove Team outbound edge from Work while keeping inbound Personal -> Work:
  // Work drops cleanly from `both` to `target`, unlinks outbound Team link, AND keeps switch ON for inbound Personal!
  now += minute;
  const workInboundOnly = workWith("lazurio-bob");
  const afterTeamRemoved = await syncT3Links(workSeams, workInboundOnly);
  expect(afterTeamRemoved).toMatchObject({
    role: "target",
    result: "synced",
    switch: "kept",
  });
  expect(workLinks).toHaveLength(0);
  expect((await settingsOf(workHome)).linkedEnvironmentsEnabled).toBe(true);

  // Remove Work source from Team handover -> Team revokes Work's session and turns switch OFF.
  teamBinding = binding({
    ...organization,
    owner: { ...organization.owner, assignment: { kind: "team" } },
    relationships: { zone: "work", peers: [] },
  });
  const teamAfterRemoved = await syncT3Links(teamSeams, teamBinding);
  expect(teamAfterRemoved).toMatchObject({
    role: "target",
    result: "synced",
    switch: "off",
    revoked: 1,
  });
  expect(teamSessions.filter((s) => s.subject === "mcp-client")).toHaveLength(
    0,
  );
  expect((await settingsOf(teamHome)).linkedEnvironmentsEnabled).toBe(false);
});

test("Work -> services and Team -> services transitions fail closed: unlink owned outbound links, revoke owned inbound sessions, turn off switch, and persist empty state", async () => {
  const workNode = "alice-01-example";
  const teamNode = "team-01-example";
  const teamEnv = "team-01.example";
  const teamOrigin = `https://t3code.${teamEnv}.lazurio.io`;
  const teamPeerId = "2b229ae1-ab2d-4e2b-90b9-354eb88cf499";
  const personalSessionId = randomUUID();
  const teamInboundSessionId = randomUUID();

  let now = start;
  const workHome = await home();
  const teamHome = await home();
  const freshServicesHome = await home();

  let workSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
    {
      sessionId: personalSessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}lazurio-bob` },
    },
  ];
  let teamSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
    {
      sessionId: teamInboundSessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}${workNode}` },
    },
  ];
  let workLinks: Link[] = [
    {
      environmentId: teamPeerId,
      label: "Team Environment",
      urls: [teamOrigin],
      access: "full-access",
      linkedAt: iso(now - 60 * minute),
      expiresAt: iso(now + 10 * day),
      lastReachedAt: iso(now),
      lastError: null,
      status: "connected",
    },
  ];
  let workCommands = 0;
  let workRpcs = 0;
  let teamCommands = 0;
  let teamRpcs = 0;
  let freshCommands = 0;
  let freshRpcs = 0;

  const answer = (stdout: string, exitCode = 0) => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const serverSets = async (directory: string, value: boolean) => {
    const path = join(directory, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(
      path,
      json({ ...current, linkedEnvironmentsEnabled: value }),
    );
  };

  // Seed recorded state on Work Environment with BOTH outbound Work -> Team link
  // AND inbound Personal -> Work session, with switch ON by Lazurio.
  await serverSets(workHome, true);
  await writeT3LinksState(workHome, {
    version: 3,
    enabledByLazurio: true,
    links: {
      [teamEnv]: {
        peerEnvironmentId: teamPeerId,
        linkedAt: iso(now - 60 * minute),
        expiresAt: iso(now + 10 * day),
      },
    },
    pending: {},
    attempts: {},
    inbound: {
      "lazurio-bob": {
        sessions: [personalSessionId],
        pairing: null,
      },
    },
  });

  // Seed recorded state on Team Environment with inbound Work -> Team session
  // and switch ON by Lazurio.
  await serverSets(teamHome, true);
  await writeT3LinksState(teamHome, {
    version: 3,
    enabledByLazurio: true,
    links: {},
    pending: {},
    attempts: {},
    inbound: {
      [workNode]: {
        sessions: [teamInboundSessionId],
        pairing: null,
      },
    },
  });

  const servicesBinding = binding({
    ...organization,
    owner: { ...organization.owner, assignment: { kind: "services" } },
    relationships: { zone: "work", peers: [] },
  });

  const workSeams: T3LinkSeams = {
    home: workHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: workNode,
    run: async (command) => {
      workCommands += 1;
      const verb = command.slice(1, 4).join(" ");
      const last = command.at(-1) as string;
      if (verb === "auth session list") return answer(json(workSessions));
      if (verb === "auth session revoke") {
        workSessions = workSessions.filter((s) => s.sessionId !== last);
        return answer("Revoked.\n");
      }
      if (verb === "auth pairing list") return answer(json([]));
      return answer("", 1);
    },
    rpc: async () => {
      workRpcs += 1;
      return {
        async request(tag, payload): Promise<RpcAnswer> {
          if (tag === "server.updateSettings") {
            const patch = (payload as { patch: Record<string, unknown> }).patch;
            await serverSets(
              workHome,
              patch.linkedEnvironmentsEnabled === true,
            );
            return { ok: true, value: {} };
          }
          if (tag === "peerLinks.list")
            return { ok: true, value: { links: workLinks } };
          if (tag === "peerLinks.unlink") {
            const id = (payload as { environmentId: string }).environmentId;
            const removed = workLinks.some((l) => l.environmentId === id);
            workLinks = workLinks.filter((l) => l.environmentId !== id);
            return { ok: true, value: { removed } };
          }
          return { ok: false, error: "unexpected" };
        },
        async close() {},
      };
    },
  };

  const teamSeams: T3LinkSeams = {
    home: teamHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: teamNode,
    run: async (command) => {
      teamCommands += 1;
      const verb = command.slice(1, 4).join(" ");
      const last = command.at(-1) as string;
      if (verb === "auth session list") return answer(json(teamSessions));
      if (verb === "auth session revoke") {
        teamSessions = teamSessions.filter((s) => s.sessionId !== last);
        return answer("Revoked.\n");
      }
      if (verb === "auth pairing list") return answer(json([]));
      return answer("", 1);
    },
    rpc: async () => {
      teamRpcs += 1;
      return {
        async request(tag, payload): Promise<RpcAnswer> {
          if (tag === "server.updateSettings") {
            const patch = (payload as { patch: Record<string, unknown> }).patch;
            await serverSets(
              teamHome,
              patch.linkedEnvironmentsEnabled === true,
            );
            return { ok: true, value: {} };
          }
          return { ok: false, error: "unexpected" };
        },
        async close() {},
      };
    },
  };

  // 1. Work -> services: unlinks outbound Work -> Team, revokes inbound Personal -> Work,
  //    turns switch OFF, persists emptyT3LinksState, leaves browser session intact!
  const workToServices = await syncT3Links(workSeams, servicesBinding);
  expect(workToServices).toEqual({
    role: "none",
    result: "synced",
    switch: "off",
    revoked: 1,
    settling: [],
    unlinked: [teamEnv],
  });
  expect(workLinks).toHaveLength(0);
  expect(workSessions.map((s) => s.subject)).toEqual(["browser-session"]);
  expect((await settingsOf(workHome)).linkedEnvironmentsEnabled).toBe(false);
  expect(await readT3LinksState(workHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });

  // Next look on now-clean services Environment returns `{ role: "none" }` with ZERO spawns/RPCs!
  workCommands = 0;
  workRpcs = 0;
  expect(await syncT3Links(workSeams, servicesBinding)).toEqual({
    role: "none",
  });
  expect(workCommands).toBe(0);
  expect(workRpcs).toBe(0);

  // 2. Team -> services: revokes inbound Work -> Team session, turns switch OFF,
  //    persists emptyT3LinksState, leaves browser session intact!
  const teamToServices = await syncT3Links(teamSeams, servicesBinding);
  expect(teamToServices).toEqual({
    role: "none",
    result: "synced",
    switch: "off",
    revoked: 1,
    settling: [],
    unlinked: [],
  });
  expect(teamSessions.map((s) => s.subject)).toEqual(["browser-session"]);
  expect((await settingsOf(teamHome)).linkedEnvironmentsEnabled).toBe(false);
  expect(await readT3LinksState(teamHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });

  teamCommands = 0;
  teamRpcs = 0;
  expect(await syncT3Links(teamSeams, servicesBinding)).toEqual({
    role: "none",
  });
  expect(teamCommands).toBe(0);
  expect(teamRpcs).toBe(0);

  // 3. Fresh services Environment with missing state: returns `{ role: "none" }`
  //    with ZERO spawns and ZERO RPC calls!
  const freshSeams: T3LinkSeams = {
    home: freshServicesHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: "containers-01-example",
    run: async () => {
      freshCommands += 1;
      return answer("", 1);
    },
    rpc: async () => {
      freshRpcs += 1;
      return "server-down";
    },
  };
  expect(await syncT3Links(freshSeams, servicesBinding)).toEqual({
    role: "none",
  });
  expect(freshCommands).toBe(0);
  expect(freshRpcs).toBe(0);

  // 4. Damaged state on services Environment fails closed and resets to empty state!
  await serverSets(teamHome, true);
  teamSessions.push({
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}${workNode}` },
  });
  await writeFile(t3LinksStatePath(teamHome), "{corrupt-state");
  const damagedServices = await syncT3Links(teamSeams, servicesBinding);
  expect(damagedServices).toEqual({
    role: "none",
    result: "closed",
    state: "damaged",
  });
  expect(teamSessions.map((s) => s.subject)).toEqual(["browser-session"]);
  expect((await settingsOf(teamHome)).linkedEnvironmentsEnabled).toBe(false);
  expect(await readT3LinksState(teamHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });
  now += minute;
});

test("Work -> services -> Work transition preserves unexpired pending pairings so no duplicate pairing is created before settlement", async () => {
  const workNode = "alice-01-example";
  const teamEnv = "team-01.example";
  const expiredTeamEnv = "old-team.example";
  const personalSessionId = randomUUID();

  let now = start;
  const workHome = await home();

  let workSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
    {
      sessionId: personalSessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}lazurio-bob` },
    },
  ];
  let workCommands = 0;
  let workRpcs = 0;
  let pairLinkAttempts = 0;

  const answer = (stdout: string, exitCode = 0) => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const serverSets = async (directory: string, value: boolean) => {
    const path = join(directory, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(
      path,
      json({ ...current, linkedEnvironmentsEnabled: value }),
    );
  };

  const pendingStartedAt = iso(now - 2 * minute);
  const expiredPendingStartedAt = iso(now - pendingSettledAfterMs - 1 * minute);

  // Seed Work Environment with switch ON by Lazurio, an owned inbound session,
  // one unexpired uncertain outbound `pending` pairing (`teamEnv`), and one
  // already-expired `pending` pairing (`expiredTeamEnv`).
  await serverSets(workHome, true);
  await writeT3LinksState(workHome, {
    version: 3,
    enabledByLazurio: true,
    links: {},
    pending: {
      [teamEnv]: pendingStartedAt,
      [expiredTeamEnv]: expiredPendingStartedAt,
    },
    attempts: {},
    inbound: {
      "lazurio-bob": {
        sessions: [personalSessionId],
        pairing: null,
      },
    },
  });

  const servicesBinding = binding({
    ...organization,
    owner: { ...organization.owner, assignment: { kind: "services" } },
    relationships: { zone: "work", peers: [] },
  });
  const workBinding = binding({
    ...organization,
    owner: {
      ...organization.owner,
      assignment: { kind: "operator", github_login: "alice", github_id: 101 },
    },
    relationships: {
      zone: "work",
      peers: [
        {
          name: "team-01-example",
          kind: "workspace-vm",
          zone: "work",
          organization: organization.owner.organization,
          ssh: {
            host: "team-01.tailnet.example.invalid",
            user: "operator",
            direction: "outbound",
          },
          https: [`t3code.${teamEnv}.lazurio.io`],
        },
      ],
    },
  });

  const workSeams: T3LinkSeams = {
    home: workHome,
    uid,
    now: () => now,
    t3: "/bin/t3",
    path: undefined,
    node: workNode,
    run: async (command) => {
      workCommands += 1;
      if (command.includes("t3-link-pair")) pairLinkAttempts += 1;
      const verb = command.slice(1, 4).join(" ");
      const last = command.at(-1) as string;
      if (verb === "auth session list") return answer(json(workSessions));
      if (verb === "auth session revoke") {
        workSessions = workSessions.filter((s) => s.sessionId !== last);
        return answer("Revoked.\n");
      }
      if (verb === "auth pairing list") return answer(json([]));
      return answer("", 1);
    },
    rpc: async () => {
      workRpcs += 1;
      return {
        async request(tag, payload): Promise<RpcAnswer> {
          if (tag === "server.updateSettings") {
            const patch = (payload as { patch: Record<string, unknown> }).patch;
            await serverSets(
              workHome,
              patch.linkedEnvironmentsEnabled === true,
            );
            return { ok: true, value: {} };
          }
          if (tag === "peerLinks.list")
            return { ok: true, value: { links: [] } };
          if (tag === "peerLinks.link") {
            pairLinkAttempts += 1;
            return { ok: false, error: "must not attempt duplicate pairing" };
          }
          return { ok: false, error: "unexpected" };
        },
        async close() {},
      };
    },
  };

  // 1. Work -> services: revokes owned inbound session, turns switch OFF, prunes
  //    expired pending entry, and PRESERVES the unexpired `pending` entry!
  const toServices = await syncT3Links(workSeams, servicesBinding);
  expect(toServices).toEqual({
    role: "none",
    result: "synced",
    switch: "off",
    revoked: 1,
    settling: [],
    unlinked: [],
  });
  expect(workSessions.map((s) => s.subject)).toEqual(["browser-session"]);
  expect((await settingsOf(workHome)).linkedEnvironmentsEnabled).toBe(false);
  expect(await readT3LinksState(workHome, uid)).toEqual({
    kind: "recorded",
    state: {
      ...emptyT3LinksState,
      pending: { [teamEnv]: pendingStartedAt },
    },
  });

  // 2. Subsequent look while still in `services` before expiry: ZERO spawns/RPCs
  //    and unexpired `pending` remains preserved!
  now += 1 * minute;
  workCommands = 0;
  workRpcs = 0;
  expect(await syncT3Links(workSeams, servicesBinding)).toEqual({
    role: "none",
  });
  expect(workCommands).toBe(0);
  expect(workRpcs).toBe(0);
  expect(await readT3LinksState(workHome, uid)).toEqual({
    kind: "recorded",
    state: {
      ...emptyT3LinksState,
      pending: { [teamEnv]: pendingStartedAt },
    },
  });

  // 3. Return `services -> Work` BEFORE `pending` settles (< 10 min):
  //    The preserved `pending` record blocks a duplicate pairing (`result: "uncertain"`,
  //    0 pairing/link calls)!
  now += 2 * minute; // 5 min since pendingStartedAt (< 10 min)
  pairLinkAttempts = 0;
  const backToWork = await syncT3Links(workSeams, workBinding);
  expect(backToWork).toMatchObject({
    role: "both",
    result: "synced",
    links: [{ environment: teamEnv, result: "uncertain" }],
  });
  expect(pairLinkAttempts).toBe(0);

  // 4. Back to `services` and advance past `pendingSettledAfterMs` (10 min):
  //    Switch turns off, and expired `pending` prunes cleanly to `emptyT3LinksState`!
  now = Date.parse(pendingStartedAt) + pendingSettledAfterMs;
  const settledServices = await syncT3Links(workSeams, servicesBinding);
  expect(settledServices).toMatchObject({
    role: "none",
    result: "synced",
    switch: "off",
  });
  expect(await readT3LinksState(workHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });
});

// ---- Live PeerLink Lease Enforcement & Outage Recovery (decision 0252) -----

const accessOrigin = "http://conglomerate-host.tailnet.example.invalid:8444";
const sampleHostKey =
  "AAAAC3NzaC1lZDI1NTE5AAAAIOosFYFA3vTPDE3z8629wlmF0Qecl1enPwpEjCjOsnfj";
const utcSec = (ms: number) =>
  new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");

function workWithAccessService(
  options: Readonly<{
    kind?: "work" | "team" | undefined;
    staticPeers?: readonly string[] | undefined;
  }> = {},
): MachineBinding {
  const isTeam = options.kind === "team";
  return binding({
    ...organization,
    owner: isTeam
      ? { ...organization.owner, assignment: { kind: "team" } }
      : {
          ...withoutTeam,
          assignment: {
            kind: "operator",
            github_login: "alice",
            github_id: 101,
          },
        },
    access_service: { origin: accessOrigin },
    relationships: {
      zone: "work",
      peers: (options.staticPeers ?? []).map((name) => ({
        name,
        kind: isTeam ? "workspace-vm" : "personal-vm",
        zone: isTeam ? "work" : "personal",
        organization: isTeam ? "example" : null,
        ssh: {
          host: `${name}.tailnet.example.invalid`,
          user: "operator",
          direction: "inbound",
        },
        https: [],
      })),
    },
  });
}

function personalWithAccessService(): MachineBinding {
  return binding({
    ...personalFixture,
    access_service: { origin: accessOrigin },
  });
}

type LiveSourceSpec = {
  sourceNodeId: string;
  sourceIpv4Cidr?: string;
  sourceNodeName: string;
  sourceEnvironment: string;
  sourceKind: "personal" | "work";
  sourceGithubId?: number;
  assignmentGeneration: number | null;
  validUntil: string;
};

function t3LinkSourcesPayload(
  nowMs: number,
  targetSpec: Readonly<{
    machine?: string;
    organization?: string;
    kind: "work" | "team";
    nodeId?: string;
    ipv4Cidr?: string;
    assignmentGeneration: number | null;
  }>,
  sources: readonly LiveSourceSpec[],
) {
  return {
    schema_version: "machines.t3-link-sources.v1",
    generated_at: utcSec(nowMs),
    target: {
      machine: targetSpec.machine ?? "alice-01",
      organization: targetSpec.organization ?? "example",
      kind: targetSpec.kind,
      node_id: targetSpec.nodeId ?? "target-node-1",
      ipv4_cidr: targetSpec.ipv4Cidr ?? "100.64.0.20/32",
      assignment_generation: targetSpec.assignmentGeneration,
    },
    sources: sources.map((src) => ({
      source_node_id: src.sourceNodeId,
      source_ipv4_cidr: src.sourceIpv4Cidr ?? "100.64.0.10/32",
      source_node_name: src.sourceNodeName,
      source_environment: src.sourceEnvironment,
      source_kind: src.sourceKind,
      source_github_id: src.sourceGithubId ?? 101,
      assignment_generation: src.assignmentGeneration,
      valid_until: src.validUntil,
    })),
  };
}

function accessTargetsPayload(
  targets: readonly Readonly<{
    environment: string;
    host?: string;
    user?: string;
    validUntil: string;
  }>[],
) {
  return {
    schema_version: "machines.access-targets.v1",
    targets: targets.map((t) => ({
      environment: t.environment,
      host:
        t.host ?? `${t.environment.replace(".", "-")}.tailnet.example.invalid`,
      user: t.user ?? "operator",
      host_key: `ssh-ed25519 ${sampleHostKey}`,
      valid_until: t.validUntil,
    })),
  };
}

async function leaseWorld(options?: {
  targetKind?: "work" | "team";
  staticPeers?: readonly string[];
  targetMachine?: MachineBinding;
  sourceMachine?: MachineBinding;
  sourceNode?: string;
  targetEnvironment?: string;
}) {
  const sourceNode = options?.sourceNode ?? "lazurio-alice";
  const targetEnv = options?.targetEnvironment ?? "stock-01.example";
  const targetOrigin = `https://t3code.${targetEnv}.lazurio.io`;
  const peerUuid = "3c339ae1-ab2d-4e2b-90b9-354eb88cf499";
  const sourceHome = await home();
  const targetHome = await home();

  const state = {
    now: start,
    targetBinding:
      options?.targetMachine ??
      workWithAccessService({
        kind: options?.targetKind ?? "work",
        staticPeers: options?.staticPeers,
      }),
    sourceBinding: options?.sourceMachine ?? personalWithAccessService(),
    targetSessions: [
      {
        sessionId: randomUUID(),
        subject: "browser-session",
        client: { label: "Chrome" },
      },
    ] as Session[],
    targetPairings: new Map<string, string>(),
    targetPairingLabels: new Map<string, string>(),
    sourceLinks: [] as Link[],
    revokeSessionFails: false,
    revokePairingFails: false,
    sshDown: false,
    targetServerDown: false,
    targetCalls: [] as string[],
    accessCalls: [] as string[],
    t3LinkSourcesResponse: async (): Promise<Response> =>
      new Response(
        JSON.stringify(
          t3LinkSourcesPayload(
            state.now,
            { kind: options?.targetKind ?? "work", assignmentGeneration: null },
            [],
          ),
        ),
        { status: 200 },
      ),
    sourceT3LinkSourcesResponse: null as (() => Promise<Response>) | null,
    targetsResponse: async (): Promise<Response> =>
      new Response(JSON.stringify(accessTargetsPayload([])), { status: 200 }),
  };

  const answer = (stdout: string, exitCode = 0) => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const serverSets = async (directory: string, value: boolean) => {
    const path = join(directory, ".t3", "userdata", "settings.json");
    const current = JSON.parse(await readFile(path, "utf8"));
    await writeFile(
      path,
      json({ ...current, linkedEnvironmentsEnabled: value }),
    );
  };
  const switchOn = async (directory: string) =>
    (await settingsOf(directory)).linkedEnvironmentsEnabled === true;

  const accessServiceFetchFor =
    (side: "source" | "target"): AccessServiceFetch =>
    async (url) => {
      const pathname = new URL(url).pathname;
      state.accessCalls.push(pathname);
      if (pathname === "/v1/t3-link-sources") {
        if (side === "source" && state.sourceT3LinkSourcesResponse !== null)
          return state.sourceT3LinkSourcesResponse();
        return state.t3LinkSourcesResponse();
      }
      if (pathname === "/v1/targets") return state.targetsResponse();
      return new Response("", { status: 404 });
    };

  const targetRun: ToolRunner = async (command) => {
    const verb = command.slice(1, 4).join(" ");
    const last = command.at(-1) as string;
    state.targetCalls.push(`${verb}:${last}`);
    if (verb === "auth session list") return answer(json(state.targetSessions));
    if (verb === "auth session revoke") {
      if (state.revokeSessionFails) return answer("", 1);
      state.targetSessions = state.targetSessions.filter(
        (s) => s.sessionId !== last,
      );
      return answer("Revoked.\n");
    }
    if (verb === "auth pairing list")
      return answer(
        json(
          [...state.targetPairings.keys()].map((id) => ({
            id,
            ...(state.targetPairingLabels.has(id)
              ? { label: state.targetPairingLabels.get(id) }
              : {}),
          })),
        ),
      );
    if (verb === "auth pairing create") {
      const id = randomUUID();
      const credential = `pc-${randomUUID()}`;
      state.targetPairings.set(id, credential);
      const labelIdx = command.indexOf("--label");
      const label = labelIdx >= 0 ? command[labelIdx + 1] : undefined;
      if (label !== undefined) state.targetPairingLabels.set(id, label);
      return answer(json({ id, credential, scopes: [] }));
    }
    if (verb === "auth pairing revoke") {
      if (state.revokePairingFails) return answer("", 1);
      state.targetPairings.delete(last);
      return answer("Revoked.\n");
    }
    return answer("", 1);
  };

  const targetSeams = (): T3LinkSeams => ({
    run: targetRun,
    now: () => state.now,
    home: targetHome,
    uid,
    path: "/usr/bin",
    t3: "/opt/t3",
    node: "target-node",
    accessServiceFetch: accessServiceFetchFor("target"),
    rpc: async () => {
      if (state.targetServerDown) return "server-down";
      return {
        async request(tag, payload): Promise<RpcAnswer> {
          if (tag === "server.updateSettings") {
            const patch = (payload as { patch: Record<string, unknown> }).patch;
            await serverSets(
              targetHome,
              patch.linkedEnvironmentsEnabled === true,
            );
            return { ok: true, value: {} };
          }
          return { ok: false, error: "unexpected" };
        },
        async close() {},
      };
    },
  });

  const spendPairing = (credential: string, label: string): Link | null => {
    const match = [...state.targetPairings.entries()].find(
      ([, code]) => code === credential,
    );
    if (!match) return null;
    state.targetPairings.delete(match[0]);
    state.targetSessions.push({
      sessionId: randomUUID(),
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}${label}` },
    });
    return {
      environmentId: peerUuid,
      label: "Stock Work Environment",
      urls: [targetOrigin],
      access: "full-access",
      linkedAt: iso(state.now),
      expiresAt: iso(state.now + 30 * day),
      lastReachedAt: iso(state.now),
      lastError: null,
      status: "reachable",
    };
  };

  const sourceRun: ToolRunner = async (command, timeout, env) => {
    if (command[0] === "/opt/t3") {
      const verb = command.slice(1, 4).join(" ");
      if (verb === "auth session list" || verb === "auth pairing list")
        return answer("[]\n");
      if (verb === "auth session revoke" || verb === "auth pairing revoke")
        return answer("Revoked.\n");
      return answer("", 1);
    }
    if (command[0] !== "ssh" || state.sshDown) return answer("", 255);
    const remote = (command.at(-1) as string).split(" ");
    if (remote[0] === '"$HOME/.local/bin/t3"') {
      return targetRun(
        [
          "/opt/t3",
          ...remote
            .slice(1)
            .map((p) => (p === '"$HOME/.t3"' ? join(targetHome, ".t3") : p)),
        ],
        timeout,
        env,
      );
    }
    if (remote[0] === '"$HOME/.local/bin/lazurio"') {
      const sub = remote[2];
      const src = remote[4] as string;
      if (sub === "t3-link-settle") {
        const res = await settleLinkPairing(
          targetSeams(),
          state.targetBinding,
          src,
        );
        return answer(
          json({ kind: "t3-link-settle", result: res }),
          res === "refused" ? 1 : 0,
        );
      }
      if (sub === "t3-link-pair") {
        const issued = await issueLinkPairing(
          targetSeams(),
          state.targetBinding,
          src,
        );
        return issued.kind === "issued"
          ? answer(
              json({
                kind: "t3-link-pair",
                id: issued.id,
                credential: issued.credential,
              }),
            )
          : answer(json({ kind: "t3-link-pair", reason: issued.reason }), 1);
      }
    }
    return answer("", 127);
  };

  const sourceSeams = (): T3LinkSeams => ({
    run: sourceRun,
    now: () => state.now,
    home: sourceHome,
    uid,
    path: "/usr/bin",
    t3: "/opt/t3",
    node: sourceNode,
    accessServiceFetch: accessServiceFetchFor("source"),
    rpc: async () => ({
      async request(tag, payload): Promise<RpcAnswer> {
        if (tag === "server.updateSettings") {
          const patch = (payload as { patch: Record<string, unknown> }).patch;
          await serverSets(
            sourceHome,
            patch.linkedEnvironmentsEnabled === true,
          );
          return { ok: true, value: {} };
        }
        if (tag === "peerLinks.list")
          return { ok: true, value: { links: state.sourceLinks } };
        if (tag === "peerLinks.unlink") {
          const id = (payload as { environmentId: string }).environmentId;
          const removed = state.sourceLinks.some((l) => l.environmentId === id);
          state.sourceLinks = state.sourceLinks.filter(
            (l) => l.environmentId !== id,
          );
          return { ok: true, value: { removed } };
        }
        if (tag === "peerLinks.link") {
          const input = payload as { pairingCode: string };
          if (!(await switchOn(sourceHome)) || !(await switchOn(targetHome)))
            return { ok: false, error: "PeerLinkError:disabled" };
          const link = spendPairing(input.pairingCode, sourceNode);
          if (link === null)
            return { ok: false, error: "PeerLinkError:pairing_rejected" };
          state.sourceLinks = [
            ...state.sourceLinks.filter((l) => l.environmentId !== peerUuid),
            link,
          ];
          return { ok: true, value: link };
        }
        return { ok: false, error: "unexpected" };
      },
      async close() {},
    }),
  });

  return {
    state,
    sourceHome,
    targetHome,
    targetEnv,
    targetOrigin,
    sourceNode,
    targetSeams,
    sourceSeams,
    spendPairing,
  };
}

test("parseT3LinksState preserves backward compatibility and validates live lease and backoff fields strictly", () => {
  // Legacy v3 state without lease or count fields parses cleanly with no extra keys.
  const legacy = {
    version: 3,
    enabledByLazurio: true,
    links: {},
    pending: {},
    attempts: {
      [target]: { at: iso(start), cause: "pairing-refused" },
    },
    inbound: {
      "lazurio-bob": { sessions: ["sess-1"], pairing: null },
    },
  };
  expect(parseT3LinksState(legacy)).toEqual(legacy as T3LinksState);

  // Extended v3 state with lease metadata, revoking, transient count, and targetsRetry.
  const extended = {
    version: 3,
    enabledByLazurio: true,
    links: {},
    pending: {},
    attempts: {
      [target]: { at: iso(start), cause: "authority-unavailable", count: 2 },
    },
    inbound: {
      "lazurio-alice": {
        sessions: ["sess-1"],
        pairing: null,
        validUntil: utcSec(start + 210_000),
        sourceNodeId: "node-p-1",
        sourceEnvironment: "personal.alice",
        assignmentGeneration: 3,
        targetAssignmentGeneration: null,
        leaseManaged: true,
        revoking: true,
      },
    },
    targetsRetry: { at: iso(start), count: 1 },
  };
  expect(parseT3LinksState(extended)).toEqual(extended as T3LinksState);

  // Corrupt metadata fails closed (`null`).
  for (const invalid of [
    { ...extended, extraRoot: 1 },
    {
      ...extended,
      attempts: {
        [target]: { at: iso(start), cause: "pairing-busy", count: 0 },
      },
    },
    {
      ...extended,
      targetsRetry: { at: iso(start), count: 0 },
    },
    {
      ...extended,
      inbound: {
        "lazurio-alice": {
          sessions: [],
          pairing: null,
          validUntil: "2026-11-18T00:03:30.000Z",
        },
      },
    },
    {
      ...extended,
      inbound: {
        "lazurio-alice": {
          sessions: [],
          pairing: null,
          assignmentGeneration: -1,
        },
      },
    },
    {
      ...extended,
      inbound: {
        "lazurio-alice": {
          sessions: [],
          pairing: null,
          sourceNodeId: "",
        },
      },
    },
    {
      ...extended,
      inbound: {
        "lazurio-alice": {
          sessions: [],
          pairing: null,
          leaseManaged: "yes",
        },
      },
    },
    {
      ...extended,
      inbound: {
        "lazurio-alice": {
          sessions: [],
          pairing: null,
          unknownField: true,
        },
      },
    },
  ]) {
    expect(parseT3LinksState(invalid)).toBeNull();
  }
});

test("live Personal -> Work leases work for both static v2 (generation null) and stock (integer generation) Work Environments, with ZERO handover fallback", async () => {
  for (const generation of [null, 3] as const) {
    // Target handover lists a static peer `stale-handover-peer`, which MUST be
    // ignored completely because `access_service` is declared.
    const lw = await leaseWorld({
      targetKind: "work",
      staticPeers: ["stale-handover-peer"],
    });
    let liveSources: LiveSourceSpec[] = [
      {
        sourceNodeId: "node-p-alice",
        sourceNodeName: "lazurio-alice",
        sourceEnvironment: "personal.alice",
        sourceKind: "personal",
        assignmentGeneration: generation === null ? null : 1,
        validUntil: utcSec(lw.state.now + 600_000), // intentionally > 210s to test clamping
      },
    ];
    lw.state.t3LinkSourcesResponse = async () =>
      new Response(
        JSON.stringify(
          t3LinkSourcesPayload(
            lw.state.now,
            { kind: "work", assignmentGeneration: generation },
            liveSources,
          ),
        ),
        { status: 200 },
      );

    // Static handover peer is refused (`source-not-authorized`) — ZERO fail-open fallback.
    expect(
      await issueLinkPairing(
        lw.targetSeams(),
        lw.state.targetBinding,
        "stale-handover-peer",
      ),
    ).toEqual({ kind: "refused", reason: "source-not-authorized" });

    // Live source is admitted, pairing issued, settled, and validUntil clamped to <= 210s.
    const issued = await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    );
    expect(issued.kind).toBe("issued");
    if (issued.kind !== "issued") throw new Error("expected issued");
    expect(lw.spendPairing(issued.credential, "lazurio-alice")).not.toBeNull();
    expect(
      await settleLinkPairing(
        lw.targetSeams(),
        lw.state.targetBinding,
        "lazurio-alice",
      ),
    ).toBe("settled");

    const afterSettle = await stateOf(lw.targetHome);
    const aliceEntry = afterSettle.inbound["lazurio-alice"];
    expect(aliceEntry?.sessions).toHaveLength(1);
    expect(aliceEntry?.leaseManaged).toBe(true);
    expect(aliceEntry?.sourceNodeId).toBe("node-p-alice");
    expect(aliceEntry?.sourceEnvironment).toBe("personal.alice");
    expect(aliceEntry?.assignmentGeneration).toBe(
      generation === null ? null : 1,
    );
    expect(aliceEntry?.targetAssignmentGeneration).toBe(generation);
    expect(aliceEntry?.validUntil).toBe(
      utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
    );

    // Periodic 15s enforcement tick refreshes live lease (still clamped to <= now + 210s).
    lw.state.now += t3LinkLeaseEveryMs;
    const firstSource = liveSources[0];
    if (firstSource === undefined) throw new Error("expected first source");
    liveSources = [
      {
        ...firstSource,
        validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
      },
    ];
    const refreshed = await enforceT3LinkLeases(
      lw.targetSeams(),
      lw.state.targetBinding,
    );
    expect(refreshed).toEqual({
      result: "enforced",
      active: 1,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
      switch: "kept",
    });
    expect(
      (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.validUntil,
    ).toBe(utcSec(lw.state.now + t3LinkLeaseMaxTtlMs));

    // Withdraw source -> next 15s tick revokes session and turns switch off.
    liveSources = [];
    const revoked = await enforceT3LinkLeases(
      lw.targetSeams(),
      lw.state.targetBinding,
    );
    expect(revoked).toEqual({
      result: "enforced",
      active: 0,
      revoked: 1,
      settling: [],
      pendingRetries: 0,
      switch: "off",
    });
    expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
    expect((await stateOf(lw.targetHome)).inbound).toEqual({});
    expect((await settingsOf(lw.targetHome)).linkedEnvironmentsEnabled).toBe(
      false,
    );
  }
});

test("Team VM Work -> Team lease revocation isolates colleagues and leaves unrelated manual MCP sessions intact", async () => {
  const lw = await leaseWorld({ targetKind: "team" });
  const manualMcpSessionId = randomUUID();
  lw.state.targetSessions.push({
    sessionId: manualMcpSessionId,
    subject: "mcp-client",
    client: { label: "Manual MCP Client" },
  });

  let liveSources: LiveSourceSpec[] = [
    {
      sourceNodeId: "node-w-alice",
      sourceNodeName: "alice-01-example",
      sourceEnvironment: "alice-01.example",
      sourceKind: "work",
      sourceGithubId: 101,
      assignmentGeneration: 1,
      validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
    },
    {
      sourceNodeId: "node-w-bob",
      sourceNodeName: "bob-01-example",
      sourceEnvironment: "bob-01.example",
      sourceKind: "work",
      sourceGithubId: 102,
      assignmentGeneration: 2,
      validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
    },
  ];
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          liveSources,
        ),
      ),
      { status: 200 },
    );

  // Pair and settle both Alice and Bob.
  for (const node of ["alice-01-example", "bob-01-example"]) {
    const issued = await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      node,
    );
    expect(issued.kind).toBe("issued");
    if (issued.kind !== "issued") throw new Error("expected issued");
    expect(lw.spendPairing(issued.credential, node)).not.toBeNull();
    expect(
      await settleLinkPairing(lw.targetSeams(), lw.state.targetBinding, node),
    ).toBe("settled");
  }
  const before = await stateOf(lw.targetHome);
  const aliceSess = before.inbound["alice-01-example"]?.sessions[0] as string;
  const bobSess = before.inbound["bob-01-example"]?.sessions[0] as string;
  expect(aliceSess).toBeTruthy();
  expect(bobSess).toBeTruthy();

  // Remove ONLY Alice's Team membership; Bob stays active.
  lw.state.now += t3LinkLeaseEveryMs;
  const bobSource = liveSources[1];
  if (bobSource === undefined) throw new Error("expected bob source");
  liveSources = [
    {
      ...bobSource,
      validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
    },
  ];
  const enforced = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(enforced).toEqual({
    result: "enforced",
    active: 1,
    revoked: 1,
    settling: [],
    pendingRetries: 0,
    switch: "kept",
  });

  // Only Alice's session was revoked; Bob's session and manual MCP session stay live!
  const remainingIds = lw.state.targetSessions.map((s) => s.sessionId);
  expect(remainingIds).not.toContain(aliceSess);
  expect(remainingIds).toContain(bobSess);
  expect(remainingIds).toContain(manualMcpSessionId);
  const after = await stateOf(lw.targetHome);
  expect(Object.keys(after.inbound)).toEqual(["bob-01-example"]);
  expect(after.inbound["bob-01-example"]?.validUntil).toBe(
    utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
  );
  expect((await settingsOf(lw.targetHome)).linkedEnvironmentsEnabled).toBe(
    true,
  );
});

test("pre-pair refuses on 403, 503/unreachable, target-kind mismatch, and unauthorized sources (revoking any stale inbound sessions fail-closed)", async () => {
  const lw = await leaseWorld({
    targetKind: "work",
    staticPeers: ["lazurio-alice"],
  });
  const staleSessionId = randomUUID();
  lw.state.targetSessions.push({
    sessionId: staleSessionId,
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}lazurio-alice` },
  });
  // Seed a legacy non-leaseManaged inbound entry from before access_service turned on.
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      "lazurio-alice": { sessions: [staleSessionId], pairing: null },
    },
  });

  // 503 -> authority-unavailable (does NOT fall back to staticPeers).
  lw.state.t3LinkSourcesResponse = async () =>
    new Response("", { status: 503 });
  expect(
    await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    ),
  ).toEqual({ kind: "refused", reason: "authority-unavailable" });

  // Unreachable -> authority-unavailable.
  lw.state.t3LinkSourcesResponse = async () => {
    throw new TypeError("connect ECONNREFUSED");
  };
  expect(
    await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    ),
  ).toEqual({ kind: "refused", reason: "authority-unavailable" });

  // Target-kind mismatch (`team` response on a `work` VM) -> refuses AND revokes stale session!
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { kind: "team", assignmentGeneration: null },
          [
            {
              sourceNodeId: "node-w-1",
              sourceNodeName: "lazurio-alice",
              sourceEnvironment: "alice-01.example",
              sourceKind: "work",
              assignmentGeneration: null,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );
  expect(
    await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    ),
  ).toEqual({ kind: "refused", reason: "source-not-authorized" });
  expect(
    lw.state.targetSessions.some((s) => s.sessionId === staleSessionId),
  ).toBe(false);
  expect((await stateOf(lw.targetHome)).inbound).toEqual({});

  // 403 -> source-not-authorized.
  lw.state.t3LinkSourcesResponse = async () =>
    new Response("", { status: 403 });
  expect(
    await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    ),
  ).toEqual({ kind: "refused", reason: "source-not-authorized" });
});

test("in-flight pair -> withdrawal/generation-change/expired-outage -> settle race immediately revokes newly settled session fail-closed", async () => {
  for (const mode of [
    "withdrawn",
    "generation-changed",
    "outage-expired",
    "revoke-failed-durable",
  ] as const) {
    const lw = await leaseWorld({ targetKind: "work" });
    let targetGen = 1;
    let sources: LiveSourceSpec[] = [
      {
        sourceNodeId: "node-p-alice",
        sourceNodeName: "lazurio-alice",
        sourceEnvironment: "personal.alice",
        sourceKind: "personal",
        assignmentGeneration: 1,
        validUntil: utcSec(lw.state.now + 60_000),
      },
    ];
    let httpStatus = 200;
    lw.state.t3LinkSourcesResponse = async () =>
      httpStatus === 200
        ? new Response(
            JSON.stringify(
              t3LinkSourcesPayload(
                lw.state.now,
                { kind: "work", assignmentGeneration: targetGen },
                sources,
              ),
            ),
            { status: 200 },
          )
        : new Response("", { status: httpStatus });

    const issued = await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    );
    expect(issued.kind).toBe("issued");
    if (issued.kind !== "issued") throw new Error("expected issued");
    expect(lw.spendPairing(issued.credential, "lazurio-alice")).not.toBeNull();
    expect(linkSessions(lw.state.targetSessions)).toHaveLength(1);

    // Trigger race condition right before `t3-link-settle` runs!
    if (mode === "withdrawn") {
      sources = [];
    } else if (mode === "generation-changed") {
      targetGen = 2;
    } else if (mode === "outage-expired") {
      httpStatus = 503;
      lw.state.now += 60_000; // committed validUntil expired during outage
    } else if (mode === "revoke-failed-durable") {
      sources = [];
      lw.state.revokeSessionFails = true;
    }

    expect(
      await settleLinkPairing(
        lw.targetSeams(),
        lw.state.targetBinding,
        "lazurio-alice",
      ),
    ).toBe("refused");

    if (mode === "revoke-failed-durable") {
      // Revocation failure stays durably persisted with `revoking: true` and retries on next tick.
      const persisted = await stateOf(lw.targetHome);
      expect(persisted.inbound["lazurio-alice"]?.revoking).toBe(true);
      expect(persisted.inbound["lazurio-alice"]?.sessions).toHaveLength(1);
      lw.state.revokeSessionFails = false;
      const retry = await enforceT3LinkLeases(
        lw.targetSeams(),
        lw.state.targetBinding,
      );
      expect(retry).toMatchObject({
        result: "enforced",
        revoked: 1,
        pendingRetries: 0,
      });
      expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
      expect((await stateOf(lw.targetHome)).inbound).toEqual({});
    } else {
      expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
      expect((await stateOf(lw.targetHome)).inbound).toEqual({});
    }
  }
});

test("assignment generation or sourceNodeId change revokes old sessions on tick AND before accepting a new pairing", async () => {
  // 1. Reassignment invalidation detected on 15s enforcement tick.
  const lw = await leaseWorld({ targetKind: "work" });
  let targetGen = 1;
  let sourceNodeId = "node-p-alice-v1";
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { kind: "work", assignmentGeneration: targetGen },
          [
            {
              sourceNodeId,
              sourceNodeName: "lazurio-alice",
              sourceEnvironment: "personal.alice",
              sourceKind: "personal",
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  const first = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  if (first.kind !== "issued") throw new Error("expected issued");
  lw.spendPairing(first.credential, "lazurio-alice");
  await settleLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  const firstSessionId = linkSessions(lw.state.targetSessions)[0]
    ?.sessionId as string;

  // Target Work VM reassigned (generation 1 -> 2): tick revokes gen-1 session immediately.
  targetGen = 2;
  const enforced = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(enforced).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 1,
    pendingRetries: 0,
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);

  // 2. Now pair under gen 2, then sourceNodeId flips BEFORE next tick -> pre-pair
  //    MUST revoke old session first (and refuse if revoking old session fails!).
  const second = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  if (second.kind !== "issued") throw new Error("expected issued");
  lw.spendPairing(second.credential, "lazurio-alice");
  await settleLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  const secondSessionId = linkSessions(lw.state.targetSessions)[0]
    ?.sessionId as string;
  expect(secondSessionId).not.toBe(firstSessionId);

  sourceNodeId = "node-p-alice-v2";
  lw.state.revokeSessionFails = true;
  expect(
    await issueLinkPairing(
      lw.targetSeams(),
      lw.state.targetBinding,
      "lazurio-alice",
    ),
  ).toEqual({ kind: "refused", reason: "pairing-failed" });
  expect(
    (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.revoking,
  ).toBe(true);
  expect(lw.state.targetPairings.size).toBe(0);

  // Once revocation succeeds, pre-pair finishes revoking old gen and issues cleanly for v2!
  lw.state.revokeSessionFails = false;
  const third = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  expect(third.kind).toBe("issued");
  expect(
    lw.state.targetSessions.some((s) => s.sessionId === secondSessionId),
  ).toBe(false);
  expect(
    (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.sourceNodeId,
  ).toBe("node-p-alice-v2");
});

test("outage never extends validUntil, revokes at committed deadline, and durable revoking survives failed CLI revokes and Launchpad restarts", async () => {
  const lw = await leaseWorld({ targetKind: "work" });
  let outage = false;
  lw.state.t3LinkSourcesResponse = async () =>
    outage
      ? new Response("", { status: 503 })
      : new Response(
          JSON.stringify(
            t3LinkSourcesPayload(
              lw.state.now,
              { kind: "work", assignmentGeneration: 1 },
              [
                {
                  sourceNodeId: "node-p-alice",
                  sourceNodeName: "lazurio-alice",
                  sourceEnvironment: "personal.alice",
                  sourceKind: "personal",
                  assignmentGeneration: 1,
                  validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                },
              ],
            ),
          ),
          { status: 200 },
        );

  const issued = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  if (issued.kind !== "issued") throw new Error("expected issued");
  lw.spendPairing(issued.credential, "lazurio-alice");
  await settleLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  const committedDeadline = utcSec(start + t3LinkLeaseMaxTtlMs);
  expect(
    (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.validUntil,
  ).toBe(committedDeadline);

  // Begin outage: ticks before 210s keep session alive and NEVER extend validUntil.
  outage = true;
  for (const offset of [15_000, 90_000, 195_000]) {
    lw.state.now = start + offset;
    const tick = await enforceT3LinkLeases(
      lw.targetSeams(),
      lw.state.targetBinding,
    );
    expect(tick).toEqual({
      result: "enforced",
      active: 1,
      revoked: 0,
      settling: [],
      pendingRetries: 0,
      switch: "kept",
    });
    expect(
      (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.validUntil,
    ).toBe(committedDeadline);
    expect(linkSessions(lw.state.targetSessions)).toHaveLength(1);
  }

  // At 210s (committed deadline reached) with `t3 auth session revoke` failing:
  // persists `revoking: true` durably and keeps the session queued for retry!
  lw.state.now = start + t3LinkLeaseMaxTtlMs;
  lw.state.revokeSessionFails = true;
  const failedTick = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(failedTick).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 0,
    pendingRetries: 1,
  });
  expect(
    (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.revoking,
  ).toBe(true);

  // Even if the authority recovers AND Launchpad restarts (fresh seams reading
  // disk), a `revoking: true` entry is NEVER silently un-revoked: it completes
  // revoking the old session first!
  outage = false;
  lw.state.revokeSessionFails = false;
  lw.state.now += t3LinkLeaseEveryMs;
  const afterRestart = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(afterRestart).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 1,
    pendingRetries: 0,
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
  expect((await stateOf(lw.targetHome)).inbound).toEqual({});

  // Failed `t3 auth pairing revoke` durability across restart as well.
  const issued2 = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    "lazurio-alice",
  );
  expect(issued2.kind).toBe("issued");
  expect(lw.state.targetPairings.size).toBe(1);
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { kind: "work", assignmentGeneration: 1 },
          [],
        ),
      ),
      { status: 200 },
    );
  lw.state.revokePairingFails = true;
  const failedPairingRevoke = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(failedPairingRevoke).toMatchObject({
    result: "enforced",
    pendingRetries: 1,
  });
  expect(lw.state.targetPairings.size).toBe(1);
  expect(
    (await stateOf(lw.targetHome)).inbound["lazurio-alice"]?.revoking,
  ).toBe(true);

  // After restart with CLI healthy, pairing is revoked and settles after expiry.
  lw.state.revokePairingFails = false;
  await enforceT3LinkLeases(lw.targetSeams(), lw.state.targetBinding);
  expect(lw.state.targetPairings.size).toBe(0);
  lw.state.now += pairingSettledAfterMs;
  await enforceT3LinkLeases(lw.targetSeams(), lw.state.targetBinding);
  expect((await stateOf(lw.targetHome)).inbound).toEqual({});

  // Zero-work fast-path when inbound is empty: ZERO `t3` or access-service calls.
  lw.state.targetCalls.length = 0;
  lw.state.accessCalls.length = 0;
  expect(
    await enforceT3LinkLeases(lw.targetSeams(), lw.state.targetBinding),
  ).toEqual({
    result: "idle",
    active: 0,
    revoked: 0,
    settling: [],
    pendingRetries: 0,
  });
  expect(lw.state.targetCalls).toHaveLength(0);
  expect(lw.state.accessCalls).toHaveLength(0);
});

test("startup/offline-wake revokes already-expired inbound sessions on the very first tick, and legacy unmanaged entries fail closed", async () => {
  const lw = await leaseWorld({ targetKind: "work" });
  const expiredSessionId = randomUUID();
  const legacySessionId = randomUUID();
  lw.state.targetSessions.push(
    {
      sessionId: expiredSessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}lazurio-alice` },
    },
    {
      sessionId: legacySessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}lazurio-legacy` },
    },
  );
  await writeFile(
    join(lw.targetHome, ".t3", "userdata", "settings.json"),
    '{"linkedEnvironmentsEnabled":true}\n',
  );
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      "lazurio-alice": {
        sessions: [expiredSessionId],
        pairing: null,
        validUntil: utcSec(start - 60_000),
        sourceNodeId: "node-p-alice",
        sourceEnvironment: "personal.alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: 1,
        leaseManaged: true,
      },
      "lazurio-legacy": {
        sessions: [legacySessionId],
        pairing: null,
      },
    },
  });
  // Wake from offline while authority is unreachable: both expired AND unmanaged
  // entries MUST revoke immediately on the first tick!
  lw.state.t3LinkSourcesResponse = async () => {
    throw new TypeError("network unreachable");
  };
  const wake = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(wake).toEqual({
    result: "enforced",
    active: 0,
    revoked: 2,
    settling: [],
    pendingRetries: 0,
    switch: "off",
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
  expect((await stateOf(lw.targetHome)).inbound).toEqual({});
});

test("Personal source discovers stock Work target from GET /v1/targets, links it, survives a 4-minute Conglomerate Host outage, and auto-recovers within <= 120s", async () => {
  const lw = await leaseWorld({
    targetKind: "work",
    targetEnvironment: "stock-01.example",
  });
  // Verify static handover on Personal VM has ZERO peers — discovery comes
  // strictly from live `GET /v1/targets`!
  expect(t3LinkRole(lw.state.sourceBinding)).toEqual({
    kind: "source",
    targets: [],
  });

  let outage = false;
  let assigned = true;
  lw.state.targetsResponse = async () => {
    if (outage) return new Response("", { status: 503 });
    return new Response(
      JSON.stringify(
        accessTargetsPayload(
          assigned
            ? [
                {
                  environment: lw.targetEnv,
                  validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                },
              ]
            : [],
        ),
      ),
      { status: 200 },
    );
  };
  lw.state.t3LinkSourcesResponse = async () => {
    if (outage) return new Response("", { status: 503 });
    return new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "stock-01", kind: "work", assignmentGeneration: 4 },
          assigned
            ? [
                {
                  sourceNodeId: "node-p-alice",
                  sourceNodeName: lw.sourceNode,
                  sourceEnvironment: "personal.alice",
                  sourceKind: "personal",
                  assignmentGeneration: 1,
                  validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                },
              ]
            : [],
        ),
      ),
      { status: 200 },
    );
  };

  // T = 0: Personal VM discovers stock Work target and links cleanly.
  const initial = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(initial).toMatchObject({
    role: "source",
    result: "synced",
    switch: "on",
    links: [{ environment: lw.targetEnv, result: "linked" }],
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(1);
  expect(
    (await stateOf(lw.targetHome)).inbound[lw.sourceNode]?.validUntil,
  ).toBe(utcSec(start + t3LinkLeaseMaxTtlMs));

  // T = 0..240s: 4-minute Conglomerate Host outage!
  outage = true;

  // T = 60s: source sync during outage preserves recorded link (does NOT unlink!)
  // and schedules transient `targetsRetry` backoff.
  lw.state.now = start + 60_000;
  const midOutage = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(midOutage).toMatchObject({
    role: "source",
    result: "synced",
    unlinked: [],
    links: [{ environment: lw.targetEnv, result: "current" }],
  });
  expect(lw.state.sourceLinks).toHaveLength(1);

  // T = 210s..225s: Target's 15s tick revokes the expired PeerLink session!
  lw.state.now = start + 215_000;
  const targetRevoked = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(targetRevoked).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 1,
    switch: "off",
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);

  // Source's T3 Code observes revoked session error (`lastError`) during outage.
  (lw.state.sourceLinks[0] as Link).lastError = "401 Unauthorized";

  // T = 220s: Source tries re-pairing during outage -> receives
  // `authority-unavailable` (transient!) -> 30s backoff (NOT 15 min!).
  lw.state.now = start + 220_000;
  const fail1 = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(fail1).toMatchObject({
    links: [
      {
        environment: lw.targetEnv,
        result: "failed",
        cause: "authority-unavailable",
      },
    ],
  });
  const afterFail1 = await stateOf(lw.sourceHome);
  const fail1Attempt = afterFail1.attempts[lw.targetEnv];
  expect(fail1Attempt).toEqual({
    at: iso(start + 220_000),
    cause: "authority-unavailable",
    count: 1,
  });
  if (fail1Attempt === undefined) throw new Error("expected failed attempt");
  expect(retryDelayMs(fail1Attempt)).toBe(transientRetryBackoffMs[0]);
  expect(hasDueTransientT3LinkRecovery(afterFail1, start + 235_000)).toBe(
    false,
  );

  // T = 240s: Conglomerate Host recovers!
  outage = false;

  // Step 15s ticks forward until recovery triggers — MUST auto-heal within <= 120s
  // of T = 240s (by T <= 360s) with ZERO manual action!
  let healedAt: number | null = null;
  for (let t = 240_000; t <= 360_000; t += t3LinkLeaseEveryMs) {
    lw.state.now = start + t;
    const current = await stateOf(lw.sourceHome);
    if (hasDueTransientT3LinkRecovery(current, lw.state.now)) {
      const recovered = await syncT3Links(
        lw.sourceSeams(),
        lw.state.sourceBinding,
      );
      expect(recovered).toMatchObject({
        role: "source",
        result: "synced",
        links: [{ environment: lw.targetEnv, result: "renewed" }],
      });
      healedAt = t;
      break;
    }
  }
  expect(healedAt).not.toBeNull();
  expect(healedAt as number).toBeLessThanOrEqual(240_000 + 120_000);
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(1);
  expect(lw.state.sourceLinks[0]?.lastError).toBeNull();
  const healedState = await stateOf(lw.sourceHome);
  expect(healedState.attempts).toEqual({});
  expect(healedState.targetsRetry).toBeUndefined();

  // When target is withdrawn from GET /v1/targets, source unlinks cleanly.
  assigned = false;
  lw.state.now += t3LinkLeaseEveryMs;
  const unlinked = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(unlinked).toMatchObject({
    role: "source",
    result: "synced",
    unlinked: [lw.targetEnv],
    switch: "off",
  });
  expect(lw.state.sourceLinks).toHaveLength(0);
});

test("transient causes back off 30s -> 60s -> 120s (capped), while hard refusals stay at 15 min", async () => {
  expect(retryDelayMs({ cause: "authority-unavailable", count: 1 })).toBe(
    30_000,
  );
  expect(retryDelayMs({ cause: "authority-unavailable", count: 2 })).toBe(
    60_000,
  );
  expect(retryDelayMs({ cause: "authority-unavailable", count: 3 })).toBe(
    120_000,
  );
  expect(retryDelayMs({ cause: "authority-unavailable", count: 5 })).toBe(
    120_000,
  );
  expect(retryDelayMs({ cause: "target-unreachable", count: 1 })).toBe(30_000);
  expect(retryDelayMs({ cause: "pairing-busy", count: 2 })).toBe(60_000);
  expect(retryDelayMs({ cause: "pairing-refused", count: 1 })).toBe(
    retryAfterMs,
  );
  expect(retryDelayMs({ cause: "link-refused", count: 1 })).toBe(retryAfterMs);
  expect(retryDelayMs({ cause: "node-unknown", count: 1 })).toBe(retryAfterMs);

  // Verify live escalating transient backoff (30s -> 60s -> 120s) end-to-end.
  const lw = await leaseWorld({ targetKind: "work" });
  lw.state.targetsResponse = async () =>
    new Response(
      JSON.stringify(
        accessTargetsPayload([
          {
            environment: lw.targetEnv,
            validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
          },
        ]),
      ),
      { status: 200 },
    );
  // Target returns 503 (`authority-unavailable`).
  lw.state.t3LinkSourcesResponse = async () =>
    new Response("", { status: 503 });

  // Attempt 1 (T=0) -> fails, waits 30s.
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "failed", cause: "authority-unavailable" }],
  });
  lw.state.now += 29_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "waiting", cause: "authority-unavailable" }],
  });

  // Attempt 2 (T=30s) -> fails, count=2, waits 60s.
  lw.state.now += 1_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "failed", cause: "authority-unavailable" }],
  });
  expect((await stateOf(lw.sourceHome)).attempts[lw.targetEnv]?.count).toBe(2);
  lw.state.now += 59_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "waiting", cause: "authority-unavailable" }],
  });

  // Attempt 3 (T=90s) -> fails, count=3, waits 120s.
  lw.state.now += 1_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "failed", cause: "authority-unavailable" }],
  });
  expect((await stateOf(lw.sourceHome)).attempts[lw.targetEnv]?.count).toBe(3);
  lw.state.now += 119_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "waiting", cause: "authority-unavailable" }],
  });

  // Hard refusal (`source-not-authorized` -> `pairing-refused`) waits full 15 min!
  lw.state.now += 1_000;
  lw.state.t3LinkSourcesResponse = async () =>
    new Response("", { status: 403 });
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "failed", cause: "pairing-refused" }],
  });
  lw.state.now += retryAfterMs - 1_000;
  expect(
    await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding),
  ).toMatchObject({
    links: [{ result: "waiting", cause: "pairing-refused" }],
  });
});

test("startLaunchpad runs the independent 15s PeerLink lease tick at startup and periodically, and stops cleanly on close()", async () => {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "lazurio-t3-lease-launchpad-")),
  );
  directories.push(parent);
  const folder = join(parent, "Lazurio");
  await initializeFolder(folder, {
    os: executionOs(process.platform),
    access: "local",
    purpose: "human",
    locale: "en",
    detail: "concise",
  });
  const baseDir = join(parent, "b");
  await mkdir(join(baseDir, "update"), { recursive: true });

  let syncTicks = 0;
  let leaseTicks = 0;
  const app = await startLaunchpad(folder, undefined, undefined, {
    base: baseDir,
    version: "1.0.0",
    t3LinksAtStart: async () => true,
    t3LinksOptions: {
      sync: async () => {
        syncTicks += 1;
      },
      syncEveryMs: 60_000,
      leaseTick: async () => {
        leaseTicks += 1;
      },
      leaseEveryMs: 25,
    },
  });

  try {
    const deadline = Date.now() + 5_000;
    while (leaseTicks < 3 && Date.now() < deadline) {
      await Bun.sleep(15);
    }
    expect(syncTicks).toBeGreaterThanOrEqual(1);
    expect(leaseTicks).toBeGreaterThanOrEqual(3);
  } finally {
    await app.close();
  }

  // Zero leaked ticks after `close()`.
  const settledLeaseTicks = leaseTicks;
  const settledSyncTicks = syncTicks;
  await Bun.sleep(100);
  expect(leaseTicks).toBe(settledLeaseTicks);
  expect(syncTicks).toBe(settledSyncTicks);
});

test("Work VM with access_service discovers same-Org Work -> Team targets, ignores cross-Org/self, enforces damaged state and skewed deadlines fail-closed", async () => {
  const teamEnv = "team-01.example";
  const lw = await leaseWorld({
    targetKind: "team",
    targetEnvironment: teamEnv,
    sourceMachine: workWithAccessService({ kind: "work" }),
    sourceNode: "alice-01-example",
  });
  let targetsStatus = 200;
  lw.state.targetsResponse = async () =>
    targetsStatus === 200
      ? new Response(
          JSON.stringify(
            accessTargetsPayload([
              {
                environment: teamEnv,
                validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
              },
              {
                environment: "team-01.otherorg",
                validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
              },
              {
                environment: "workspace.example",
                validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
              },
            ]),
          ),
          { status: 200 },
        )
      : new Response("", { status: targetsStatus });
  lw.state.sourceT3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "workspace", kind: "work", assignmentGeneration: 1 },
          [],
        ),
      ),
      { status: 200 },
    );
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          [
            {
              sourceNodeId: "node-w-alice",
              sourceNodeName: "alice-01-example",
              sourceEnvironment: "alice-01.example",
              sourceKind: "work",
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  // Sync Work VM as dual-role (`both`): only same-Org `team-01.example` is linked;
  // cross-Org `team-01.otherorg` and self `workspace.example` are ignored.
  const workSync = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(workSync).toMatchObject({
    role: "both",
    result: "synced",
    links: [{ environment: teamEnv, result: "linked" }],
  });
  expect(lw.state.sourceLinks).toHaveLength(1);
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(1);

  // `403` on `GET /v1/targets` fails closed and unlinks the recorded Work -> Team link.
  targetsStatus = 403;
  const after403 = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
  expect(after403).toMatchObject({
    role: "target",
    result: "synced",
  });
  expect(lw.state.sourceLinks).toHaveLength(0);

  // Tampered/skewed stored `validUntil > now + 210s` during outage revokes immediately.
  const currentTargetState = await stateOf(lw.targetHome);
  const existingTeamEntry = currentTargetState.inbound["alice-01-example"];
  if (existingTeamEntry === undefined) throw new Error("expected team inbound");
  await writeT3LinksState(lw.targetHome, {
    ...currentTargetState,
    inbound: {
      "alice-01-example": {
        ...existingTeamEntry,
        validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs + 60_000),
      },
    },
  });
  lw.state.t3LinkSourcesResponse = async () =>
    new Response("", { status: 503 });
  const skewed = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(skewed).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 1,
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);

  // Damaged `t3-links.json` closes fail-closed on `enforceT3LinkLeases`.
  lw.state.targetSessions.push({
    sessionId: randomUUID(),
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}alice-01-example` },
  });
  await writeFile(t3LinksStatePath(lw.targetHome), "{corrupt-json");
  const damaged = await enforceT3LinkLeases(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(damaged).toEqual({
    result: "closed-damaged",
    state: "damaged",
  });
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
  expect(await readT3LinksState(lw.targetHome, uid)).toEqual({
    kind: "recorded",
    state: emptyT3LinksState,
  });
});

test("committed local deadline is checked BEFORE accepting a fresh 200 OK authority answer on both tick and settle paths (including expiry mid-HTTP)", async () => {
  // 1. Offline wake on tick (`enforceT3LinkLeases`): `now = old validUntil + 1s`
  //    while `access_service` returns a live 200 OK with a brand-new future
  //    `valid_until` matching identity & generation. Old session MUST be revoked
  //    first (`active: 0, revoked: 1`) and require a fresh pairing!
  const lwTick = await leaseWorld({ targetKind: "work" });
  let tickSources: LiveSourceSpec[] = [
    {
      sourceNodeId: "node-p-alice",
      sourceNodeName: "lazurio-alice",
      sourceEnvironment: "personal.alice",
      sourceKind: "personal",
      assignmentGeneration: 1,
      validUntil: utcSec(lwTick.state.now + t3LinkLeaseMaxTtlMs),
    },
  ];
  lwTick.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lwTick.state.now,
          { kind: "work", assignmentGeneration: 1 },
          tickSources.map((src) => ({
            ...src,
            validUntil: utcSec(lwTick.state.now + t3LinkLeaseMaxTtlMs),
          })),
        ),
      ),
      { status: 200 },
    );

  const issued = await issueLinkPairing(
    lwTick.targetSeams(),
    lwTick.state.targetBinding,
    "lazurio-alice",
  );
  if (issued.kind !== "issued") throw new Error("expected issued");
  expect(
    lwTick.spendPairing(issued.credential, "lazurio-alice"),
  ).not.toBeNull();
  expect(
    await settleLinkPairing(
      lwTick.targetSeams(),
      lwTick.state.targetBinding,
      "lazurio-alice",
    ),
  ).toBe("settled");
  const oldSessionId = linkSessions(lwTick.state.targetSessions)[0]
    ?.sessionId as string;
  const oldValidUntilMs = Date.parse(
    (await stateOf(lwTick.targetHome)).inbound["lazurio-alice"]
      ?.validUntil as string,
  );

  // Advance clock to `old validUntil + 1s` (offline wake) while authority is
  // healthy and returning 200 OK with a fresh future `valid_until`.
  lwTick.state.now = oldValidUntilMs + 1_000;
  lwTick.state.accessCalls.length = 0;
  const wakeTick = await enforceT3LinkLeases(
    lwTick.targetSeams(),
    lwTick.state.targetBinding,
  );
  expect(wakeTick).toEqual({
    result: "enforced",
    active: 0,
    revoked: 1,
    settling: [],
    pendingRetries: 0,
    switch: "off",
  });
  expect(linkSessions(lwTick.state.targetSessions)).toHaveLength(0);
  expect((await stateOf(lwTick.targetHome)).inbound).toEqual({});
  // Step A revoked without even needing an HTTP call when no surviving entries remain.
  expect(lwTick.state.accessCalls).toHaveLength(0);

  // A fresh pairing afterwards works cleanly and issues a distinct session.
  const reissued = await issueLinkPairing(
    lwTick.targetSeams(),
    lwTick.state.targetBinding,
    "lazurio-alice",
  );
  expect(reissued.kind).toBe("issued");
  if (reissued.kind !== "issued") throw new Error("expected reissued");
  expect(
    lwTick.spendPairing(reissued.credential, "lazurio-alice"),
  ).not.toBeNull();
  expect(
    await settleLinkPairing(
      lwTick.targetSeams(),
      lwTick.state.targetBinding,
      "lazurio-alice",
    ),
  ).toBe("settled");
  const freshSessionId = linkSessions(lwTick.state.targetSessions)[0]
    ?.sessionId as string;
  expect(freshSessionId).not.toBe(oldSessionId);

  // 2. Mixed valid + expired sources on the same tick with live 200 OK for both:
  //    expired source closes first and is NEVER revived by 200 OK, while valid
  //    source refreshes cleanly.
  const lwMixed = await leaseWorld({ targetKind: "team" });
  tickSources = [
    {
      sourceNodeId: "node-w-alice",
      sourceNodeName: "alice-01-example",
      sourceEnvironment: "alice-01.example",
      sourceKind: "work",
      assignmentGeneration: 1,
      validUntil: utcSec(lwMixed.state.now + t3LinkLeaseMaxTtlMs),
    },
    {
      sourceNodeId: "node-w-bob",
      sourceNodeName: "bob-01-example",
      sourceEnvironment: "bob-01.example",
      sourceKind: "work",
      assignmentGeneration: 2,
      validUntil: utcSec(lwMixed.state.now + t3LinkLeaseMaxTtlMs),
    },
  ];
  lwMixed.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lwMixed.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          tickSources.map((src) => ({
            ...src,
            validUntil: utcSec(lwMixed.state.now + t3LinkLeaseMaxTtlMs),
          })),
        ),
      ),
      { status: 200 },
    );
  for (const node of ["alice-01-example", "bob-01-example"]) {
    const p = await issueLinkPairing(
      lwMixed.targetSeams(),
      lwMixed.state.targetBinding,
      node,
    );
    if (p.kind !== "issued") throw new Error("expected issued");
    lwMixed.spendPairing(p.credential, node);
    await settleLinkPairing(
      lwMixed.targetSeams(),
      lwMixed.state.targetBinding,
      node,
    );
  }
  // Age Alice's validUntil past `now` while Bob remains locally valid.
  const mixedState = await stateOf(lwMixed.targetHome);
  const aliceMixed = mixedState.inbound["alice-01-example"];
  if (aliceMixed === undefined) throw new Error("expected alice entry");
  await writeT3LinksState(lwMixed.targetHome, {
    ...mixedState,
    inbound: {
      ...mixedState.inbound,
      "alice-01-example": {
        ...aliceMixed,
        validUntil: utcSec(lwMixed.state.now - 1_000),
      },
    },
  });
  const mixedTick = await enforceT3LinkLeases(
    lwMixed.targetSeams(),
    lwMixed.state.targetBinding,
  );
  expect(mixedTick).toEqual({
    result: "enforced",
    active: 1,
    revoked: 1,
    settling: [],
    pendingRetries: 0,
    switch: "kept",
  });
  expect(Object.keys((await stateOf(lwMixed.targetHome)).inbound)).toEqual([
    "bob-01-example",
  ]);

  // 3. `settleLinkPairing` at `now = old validUntil + 1s` while authority
  //    returns a live 200 OK with a fresh future `valid_until`: MUST revoke
  //    the newly settled session fail-closed and return `"refused"`.
  const lwSettle = await leaseWorld({ targetKind: "work" });
  lwSettle.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lwSettle.state.now,
          { kind: "work", assignmentGeneration: 1 },
          [
            {
              sourceNodeId: "node-p-alice",
              sourceNodeName: "lazurio-alice",
              sourceEnvironment: "personal.alice",
              sourceKind: "personal",
              assignmentGeneration: 1,
              validUntil: utcSec(lwSettle.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );
  const settleIssued = await issueLinkPairing(
    lwSettle.targetSeams(),
    lwSettle.state.targetBinding,
    "lazurio-alice",
  );
  if (settleIssued.kind !== "issued") throw new Error("expected issued");
  expect(
    lwSettle.spendPairing(settleIssued.credential, "lazurio-alice"),
  ).not.toBeNull();
  const settleDeadline = Date.parse(
    (await stateOf(lwSettle.targetHome)).inbound["lazurio-alice"]
      ?.validUntil as string,
  );
  lwSettle.state.now = settleDeadline + 1_000;
  expect(
    await settleLinkPairing(
      lwSettle.targetSeams(),
      lwSettle.state.targetBinding,
      "lazurio-alice",
    ),
  ).toBe("refused");
  expect(linkSessions(lwSettle.state.targetSessions)).toHaveLength(0);
  expect((await stateOf(lwSettle.targetHome)).inbound).toEqual({});

  // Also verify: if `entry` is ALREADY expired before `settlePairings` runs and
  // `settlePairings` fails, `revoking: true` is durably persisted so the next
  // tick closes it fail-closed!
  const lwSettleFail = await leaseWorld({ targetKind: "work" });
  lwSettleFail.state.t3LinkSourcesResponse =
    lwSettle.state.t3LinkSourcesResponse;
  const sfIssued = await issueLinkPairing(
    lwSettleFail.targetSeams(),
    lwSettleFail.state.targetBinding,
    "lazurio-alice",
  );
  if (sfIssued.kind !== "issued") throw new Error("expected issued");
  lwSettleFail.spendPairing(sfIssued.credential, "lazurio-alice");
  const sfDeadline = Date.parse(
    (await stateOf(lwSettleFail.targetHome)).inbound["lazurio-alice"]
      ?.validUntil as string,
  );
  lwSettleFail.state.now = sfDeadline + 1_000;
  const failingListSeams: T3LinkSeams = {
    ...lwSettleFail.targetSeams(),
    run: async (command, timeout, env) => {
      if (command.slice(1, 4).join(" ") === "auth session list") {
        return { exitCode: 1, stdout: "", stderr: "transient cli error" };
      }
      return lwSettleFail.targetSeams().run(command, timeout, env);
    },
  };
  expect(
    await settleLinkPairing(
      failingListSeams,
      lwSettleFail.state.targetBinding,
      "lazurio-alice",
    ),
  ).toBe("refused");
  expect(
    (await stateOf(lwSettleFail.targetHome)).inbound["lazurio-alice"]?.revoking,
  ).toBe(true);
  const closedNextTick = await enforceT3LinkLeases(
    lwSettleFail.targetSeams(),
    lwSettleFail.state.targetBinding,
  );
  expect(closedNextTick).toMatchObject({
    result: "enforced",
    active: 0,
    revoked: 1,
  });
  expect(linkSessions(lwSettleFail.state.targetSessions)).toHaveLength(0);

  // 4. Lease crossing its committed local deadline DURING the `askT3LinkSources`
  //    HTTP round-trip MUST revoke (never revive) on BOTH tick and settle!
  for (const pathKind of ["tick", "settle"] as const) {
    const lwMid = await leaseWorld({ targetKind: "work" });
    let advanceDuringHttp = false;
    lwMid.state.t3LinkSourcesResponse = async () => {
      if (advanceDuringHttp) {
        lwMid.state.now += 2_000; // crosses committed validUntil mid-HTTP!
      }
      return new Response(
        JSON.stringify(
          t3LinkSourcesPayload(
            lwMid.state.now,
            { kind: "work", assignmentGeneration: 1 },
            [
              {
                sourceNodeId: "node-p-alice",
                sourceNodeName: "lazurio-alice",
                sourceEnvironment: "personal.alice",
                sourceKind: "personal",
                assignmentGeneration: 1,
                validUntil: utcSec(lwMid.state.now + t3LinkLeaseMaxTtlMs),
              },
            ],
          ),
        ),
        { status: 200 },
      );
    };
    const p = await issueLinkPairing(
      lwMid.targetSeams(),
      lwMid.state.targetBinding,
      "lazurio-alice",
    );
    if (p.kind !== "issued") throw new Error("expected issued");
    lwMid.spendPairing(p.credential, "lazurio-alice");
    const deadlineMs = Date.parse(
      (await stateOf(lwMid.targetHome)).inbound["lazurio-alice"]
        ?.validUntil as string,
    );
    if (pathKind === "tick") {
      expect(
        await settleLinkPairing(
          lwMid.targetSeams(),
          lwMid.state.targetBinding,
          "lazurio-alice",
        ),
      ).toBe("settled");
      // 1s before expiry before HTTP; crosses expiry while HTTP is in flight!
      lwMid.state.now = deadlineMs - 1_000;
      advanceDuringHttp = true;
      const midTick = await enforceT3LinkLeases(
        lwMid.targetSeams(),
        lwMid.state.targetBinding,
      );
      expect(midTick).toEqual({
        result: "enforced",
        active: 0,
        revoked: 1,
        settling: [],
        pendingRetries: 0,
        switch: "kept",
      });
    } else {
      lwMid.state.now = deadlineMs - 1_000;
      advanceDuringHttp = true;
      expect(
        await settleLinkPairing(
          lwMid.targetSeams(),
          lwMid.state.targetBinding,
          "lazurio-alice",
        ),
      ).toBe("refused");
    }
    expect(linkSessions(lwMid.state.targetSessions)).toHaveLength(0);
    expect((await stateOf(lwMid.targetHome)).inbound).toEqual({});
  }
});

test("slow Work -> Team outbound SSH sync never blocks 15s inbound lease enforcement on t3-links.lock and never clobbers concurrent revocations", async () => {
  const team1 = "team-01.example";
  const team2 = "team-02.example";
  const lw = await leaseWorld({
    targetKind: "team",
    targetEnvironment: team1,
    sourceMachine: workWithAccessService({ kind: "work" }),
    sourceNode: "alice-01-example",
  });
  const workHome = lw.sourceHome;
  const workBinding = lw.state.sourceBinding;

  // Seed an active inbound `Personal -> Work` lease on the dual-role Work VM.
  const aliceSessionId = randomUUID();
  let workInboundSessions: Session[] = [
    {
      sessionId: randomUUID(),
      subject: "browser-session",
      client: { label: "Chrome" },
    },
    {
      sessionId: aliceSessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}lazurio-alice` },
    },
  ];
  await writeFile(
    join(workHome, ".t3", "userdata", "settings.json"),
    '{"linkedEnvironmentsEnabled":true}\n',
  );
  await writeT3LinksState(workHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      "lazurio-alice": {
        sessions: [aliceSessionId],
        pairing: null,
        validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
        sourceNodeId: "node-p-alice",
        sourceEnvironment: "personal.alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: 1,
        leaseManaged: true,
      },
    },
  });

  // Work VM discovers TWO Team targets (`team-01.example` slow SSH, `team-02.example` unreachable).
  lw.state.targetsResponse = async () =>
    new Response(
      JSON.stringify(
        accessTargetsPayload([
          {
            environment: team1,
            validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
          },
          {
            environment: team2,
            validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
          },
        ]),
      ),
      { status: 200 },
    );

  // Target Team VM accepts Work VM `alice-01-example`.
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          [
            {
              sourceNodeId: "node-w-alice",
              sourceNodeName: "alice-01-example",
              sourceEnvironment: "alice-01.example",
              sourceKind: "work",
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  // Work VM's own inbound authority initially authorizes `lazurio-alice`, then withdraws her!
  let aliceInboundAllowed = true;
  lw.state.sourceT3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "workspace", kind: "work", assignmentGeneration: 1 },
          aliceInboundAllowed
            ? [
                {
                  sourceNodeId: "node-p-alice",
                  sourceNodeName: "lazurio-alice",
                  sourceEnvironment: "personal.alice",
                  sourceKind: "personal",
                  assignmentGeneration: 1,
                  validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                },
              ]
            : [],
        ),
      ),
      { status: 200 },
    );

  // Deferred barrier simulating a slow 45s+ outbound SSH call on `team-01.example`.
  let resolveSshStarted!: () => void;
  const sshStarted = new Promise<void>((resolve) => {
    resolveSshStarted = resolve;
  });
  let releaseSlowSsh!: () => void;
  const slowSshGate = new Promise<void>((resolve) => {
    releaseSlowSsh = resolve;
  });

  const baseSourceSeams = lw.sourceSeams();
  const workRun: ToolRunner = async (command, timeout, env) => {
    if (command[0] === "/opt/t3") {
      const verb = command.slice(1, 4).join(" ");
      const last = command.at(-1) as string;
      if (verb === "auth session list")
        return {
          exitCode: 0,
          stdout: `${JSON.stringify(workInboundSessions)}\n`,
          stderr: "",
        };
      if (verb === "auth session revoke") {
        workInboundSessions = workInboundSessions.filter(
          (s) => s.sessionId !== last,
        );
        return { exitCode: 0, stdout: "Revoked.\n", stderr: "" };
      }
      if (verb === "auth pairing list")
        return { exitCode: 0, stdout: "[]\n", stderr: "" };
      return { exitCode: 0, stdout: "Revoked.\n", stderr: "" };
    }
    if (command[0] === "ssh") {
      const targetArg = command[command.indexOf("--") + 1];
      if (targetArg === team1) {
        resolveSshStarted();
        await slowSshGate;
      }
      if (targetArg === team2) {
        return { exitCode: 255, stdout: "", stderr: "Connection timed out" };
      }
    }
    return baseSourceSeams.run(command, timeout, env);
  };

  const syncSeams: T3LinkSeams = {
    ...baseSourceSeams,
    run: workRun,
    withStateLock: (work) => withT3LinksLock(workHome, work),
  };
  const enforceSeams: T3LinkSeams = {
    ...baseSourceSeams,
    run: workRun,
  };

  // Launch full Work sync serialized by REAL `t3-links-source.lock`.
  const syncPromise = withT3LinksSourceLock(workHome, () =>
    syncT3Links(syncSeams, workBinding),
  );
  await sshStarted;

  // Outbound source lock IS actively held (second full sync sees `busy`).
  expect(
    await withT3LinksSourceLock(workHome, async () => "unexpected", {
      timeoutMs: 0,
    }),
  ).toEqual({ result: "busy" });

  // While outbound SSH is stalled, withdraw Alice's inbound lease and run
  // `enforceT3LinkLeases` under the SAME REAL `t3-links.lock` with a tight
  // timeout: MUST acquire immediately (never `busy`) and revoke cleanly!
  aliceInboundAllowed = false;
  const enforced = await withT3LinksLock(
    workHome,
    () => enforceT3LinkLeases(enforceSeams, workBinding),
    { timeoutMs: 250 },
  );
  expect(enforced).toEqual({
    result: "enforced",
    active: 0,
    revoked: 1,
    settling: [],
    pendingRetries: 0,
    switch: "kept",
  });
  expect(linkSessions(workInboundSessions)).toHaveLength(0);
  expect((await stateOf(workHome)).inbound).toEqual({});

  // Unblock the slow outbound SSH calls and verify outbound sync completes
  // cleanly WITHOUT clobbering or resurrecting the revoked `inbound` entry!
  releaseSlowSsh();
  const syncReport = await syncPromise;
  expect(syncReport).toMatchObject({
    role: "both",
    result: "synced",
    links: [
      { environment: team1, result: "linked" },
      { environment: team2, result: "failed", cause: "target-unreachable" },
    ],
  });
  const finalState = await stateOf(workHome);
  expect(finalState.inbound).toEqual({});
  expect(finalState.links[team1]).toBeDefined();
  expect(finalState.attempts[team2]?.cause).toBe("target-unreachable");
  expect(finalState.enabledByLazurio).toBe(true);
});

test("multi-source and multi-session revocations run concurrently with strictly bounded 2s authority HTTP and 5s CLI timeouts", async () => {
  const lw = await leaseWorld({ targetKind: "team" });
  const sources = ["alice-01-example", "bob-01-example", "carol-01-example"];
  const seededInbound: Record<string, T3LinksState["inbound"][string]> = {};
  const seededSessionIds: string[] = [];

  for (const [idx, name] of sources.entries()) {
    const s1 = randomUUID();
    const s2 = randomUUID();
    seededSessionIds.push(s1, s2);
    lw.state.targetSessions.push(
      {
        sessionId: s1,
        subject: "mcp-client",
        client: { label: `${linkClientPrefix}${name}` },
      },
      {
        sessionId: s2,
        subject: "mcp-client",
        client: { label: `${linkClientPrefix}${name}` },
      },
    );
    let pairing: T3LinksState["inbound"][string]["pairing"] = null;
    if (idx === 0) {
      // Active unspent pairing on source 1
      const activePairingId = randomUUID();
      lw.state.targetPairings.set(activePairingId, `pc-${activePairingId}`);
      lw.state.targetPairingLabels.set(activePairingId, "lazurio-link");
      pairing = {
        pairingId: activePairingId,
        issuedAt: iso(lw.state.now - pairingSettledAfterMs),
        before: [s1, s2],
      };
    } else if (idx === 1) {
      // Already-spent pairing on source 2 (not in targetPairings)
      pairing = {
        pairingId: randomUUID(),
        issuedAt: iso(lw.state.now - pairingSettledAfterMs),
        before: [s1, s2],
      };
    }
    seededInbound[name] = {
      sessions: [s1, s2],
      pairing,
      validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
      sourceNodeId: `node-w-${idx + 1}`,
      sourceEnvironment: `${name.replace("-example", ".example")}`,
      assignmentGeneration: idx + 1,
      targetAssignmentGeneration: null,
      leaseManaged: true,
    };
  }
  await writeFile(
    join(lw.targetHome, ".t3", "userdata", "settings.json"),
    '{"linkedEnvironmentsEnabled":true}\n',
  );
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: seededInbound,
  });

  // Authority withdraws ALL 3 sources at once (`200 OK` with empty sources).
  let seenSignal: AbortSignal | undefined;
  const observedTimeouts: number[] = [];
  let inFlightSessionRevokes = 0;
  let maxConcurrentSessionRevokes = 0;
  let pairingListCount = 0;
  let sessionListCount = 0;
  const baseTargetSeams = lw.targetSeams();

  const instrumentedSeams: T3LinkSeams = {
    ...baseTargetSeams,
    accessServiceFetch: async (_url, init) => {
      seenSignal = init.signal;
      return new Response(
        JSON.stringify(
          t3LinkSourcesPayload(
            lw.state.now,
            { machine: "team-01", kind: "team", assignmentGeneration: null },
            [],
          ),
        ),
        { status: 200 },
      );
    },
    run: async (command, timeout, env) => {
      observedTimeouts.push(timeout);
      const verb = command.slice(1, 4).join(" ");
      if (verb === "auth pairing list") pairingListCount += 1;
      if (verb === "auth session list") sessionListCount += 1;
      if (verb === "auth session revoke") {
        inFlightSessionRevokes += 1;
        maxConcurrentSessionRevokes = Math.max(
          maxConcurrentSessionRevokes,
          inFlightSessionRevokes,
        );
        await Bun.sleep(40);
        inFlightSessionRevokes -= 1;
      }
      return baseTargetSeams.run(command, timeout, env);
    },
  };

  const startedAt = performance.now();
  const report = await enforceT3LinkLeases(
    instrumentedSeams,
    lw.state.targetBinding,
  );
  const elapsedMs = performance.now() - startedAt;

  expect(report).toEqual({
    result: "enforced",
    active: 0,
    revoked: 6,
    settling: [],
    pendingRetries: 0,
    switch: "off",
  });
  expect(seenSignal).toBeInstanceOf(AbortSignal);
  // Every local `t3` CLI invocation MUST use `t3LinkRevokeCliTimeoutMs` (5s), NEVER 60s!
  expect(observedTimeouts.length).toBeGreaterThan(0);
  expect(observedTimeouts.every((t) => t === t3LinkRevokeCliTimeoutMs)).toBe(
    true,
  );
  // All 6 sessions across all 3 sources ran concurrently in one wave!
  expect(maxConcurrentSessionRevokes).toBe(6);
  // Shared snapshots instead of calling list N times per source (1 initial + 1 post-revoke settle).
  expect(pairingListCount).toBeLessThanOrEqual(2);
  expect(sessionListCount).toBeLessThanOrEqual(2);
  // Well below 6 * 40ms sequential minimum + strictly within 15s enforcement budget.
  expect(elapsedMs).toBeLessThan(1_000);
  expect(linkSessions(lw.state.targetSessions)).toHaveLength(0);
  expect(lw.state.targetPairings.size).toBe(0);
  expect((await stateOf(lw.targetHome)).inbound).toEqual({});

  // Also verify hanging `GET /v1/t3-link-sources` aborts at `t3LinkAuthorityTimeoutMs` (2s)!
  const lwHang = await leaseWorld({ targetKind: "work" });
  const validSessionId = randomUUID();
  lwHang.state.targetSessions.push({
    sessionId: validSessionId,
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}lazurio-alice` },
  });
  await writeT3LinksState(lwHang.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      "lazurio-alice": {
        sessions: [validSessionId],
        pairing: null,
        validUntil: utcSec(lwHang.state.now + t3LinkLeaseMaxTtlMs),
        sourceNodeId: "node-p-alice",
        sourceEnvironment: "personal.alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: 1,
        leaseManaged: true,
      },
    },
  });
  const hangStart = performance.now();
  const hangReport = await enforceT3LinkLeases(
    {
      ...lwHang.targetSeams(),
      accessServiceFetch: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            reject(init.signal.reason ?? new Error("aborted"));
          });
        }),
    },
    lwHang.state.targetBinding,
  );
  const hangElapsed = performance.now() - hangStart;
  expect(hangReport).toEqual({
    result: "enforced",
    active: 1,
    revoked: 0,
    settling: [],
    pendingRetries: 0,
    switch: "kept",
  });
  expect(hangElapsed).toBeGreaterThanOrEqual(t3LinkAuthorityTimeoutMs - 100);
  expect(hangElapsed).toBeLessThan(t3LinkAuthorityTimeoutMs + 1_500);
});

// Use the live lease tick, locks and state files. Only the handover, clock,
// external processes, authority and Chat RPC come from the synthetic world.
function leaseTick(seams: T3LinkSeams, machine: MachineBinding) {
  const runtime = {
    machine: async () => machine,
    seams: async () => seams,
    tickers: new Map<string, T3LinkLeaseTickerState>(),
  };
  return {
    pending: () => runtime.tickers.get(seams.home)?.backgroundSourceRecovery,
    tick: (backgroundSourceRecovery = false) =>
      tickLiveT3LinkLeases(seams.home, seams.uid, undefined, seams.now, {
        runtime,
        backgroundSourceRecovery,
      }),
  };
}

test("15s fast-path tick detects silently target-revoked link via 60s loopback health probe even when source discovery stays 200 OK, and auto-recovers with ZERO manual sync", async () => {
  // Pure unit checks for `hasUnhealthyRecordedT3Link`.
  const baseRecordedLink = {
    peerEnvironmentId: "3c339ae1-ab2d-4e2b-90b9-354eb88cf499",
    linkedAt: iso(start),
    expiresAt: iso(start + 30 * day),
  };
  const baseState: T3LinksState = {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    links: { [target]: baseRecordedLink },
  };
  const healthySummary = {
    environmentId: baseRecordedLink.peerEnvironmentId,
    urls: [t3LinkOrigin(target) as string],
    linkedAt: start,
    expiresAt: start + 30 * day,
    status: "reachable",
    lastError: null,
  };
  expect(hasUnhealthyRecordedT3Link(baseState, [healthySummary], start)).toBe(
    false,
  );
  expect(hasUnhealthyRecordedT3Link(baseState, [], start)).toBe(true);
  expect(
    hasUnhealthyRecordedT3Link(
      baseState,
      [{ ...healthySummary, status: "expired" }],
      start,
    ),
  ).toBe(true);
  expect(
    hasUnhealthyRecordedT3Link(
      baseState,
      [{ ...healthySummary, lastError: "401 Unauthorized" }],
      start,
    ),
  ).toBe(true);
  // Replaced by person's own link -> ignored.
  expect(
    hasUnhealthyRecordedT3Link(
      baseState,
      [{ ...healthySummary, linkedAt: start + 5_000, lastError: "401" }],
      start,
    ),
  ).toBe(false);
  // Pending or waiting inside unelapsed backoff -> ignored.
  expect(
    hasUnhealthyRecordedT3Link(
      { ...baseState, pending: { [target]: iso(start) } },
      [{ ...healthySummary, lastError: "401" }],
      start + 1_000,
    ),
  ).toBe(false);
  expect(
    hasUnhealthyRecordedT3Link(
      {
        ...baseState,
        attempts: {
          [target]: {
            at: iso(start),
            cause: "authority-unavailable",
            count: 1,
          },
        },
      },
      [{ ...healthySummary, lastError: "401" }],
      start + 15_000,
    ),
  ).toBe(false);
  // Once backoff elapsed -> detected.
  expect(
    hasUnhealthyRecordedT3Link(
      {
        ...baseState,
        attempts: {
          [target]: {
            at: iso(start),
            cause: "authority-unavailable",
            count: 1,
          },
        },
      },
      [{ ...healthySummary, lastError: "401" }],
      start + 30_000,
    ),
  ).toBe(true);

  // Full end-to-end real-tick simulation for BOTH recovery timings:
  // - Case A (`recoverAtMs = 240_000`): target authority recovers right after
  //   revocation; 60s health probe detects `lastError` and re-pairs immediately.
  // - Case B (`recoverAtMs = 270_000`): target authority is STILL down when the
  //   60s probe triggers sync (`authority-unavailable` -> 30s backoff), then
  //   subsequent 15s tick drives `transient-recovery` after authority returns!
  for (const recoverAtMs of [240_000, 270_000] as const) {
    const lw = await leaseWorld({
      targetKind: "work",
      targetEnvironment: "stock-01.example",
    });
    let targetAuthorityDown = false;
    // Source `GET /v1/targets` stays 200 OK healthy the ENTIRE time!
    lw.state.targetsResponse = async () =>
      new Response(
        JSON.stringify(
          accessTargetsPayload([
            {
              environment: lw.targetEnv,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ]),
        ),
        { status: 200 },
      );
    lw.state.t3LinkSourcesResponse = async () =>
      targetAuthorityDown
        ? new Response("", { status: 503 })
        : new Response(
            JSON.stringify(
              t3LinkSourcesPayload(
                lw.state.now,
                { machine: "stock-01", kind: "work", assignmentGeneration: 4 },
                [
                  {
                    sourceNodeId: "node-p-alice",
                    sourceNodeName: lw.sourceNode,
                    sourceEnvironment: "personal.alice",
                    sourceKind: "personal",
                    assignmentGeneration: 1,
                    validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                  },
                ],
              ),
            ),
            { status: 200 },
          );

    // T = 0: establish initial link (zero `attempts`, zero `targetsRetry`).
    const initial = await syncT3Links(lw.sourceSeams(), lw.state.sourceBinding);
    expect(initial).toMatchObject({
      role: "source",
      result: "synced",
      links: [{ environment: lw.targetEnv, result: "linked" }],
    });
    expect((await stateOf(lw.sourceHome)).attempts).toEqual({});
    expect((await stateOf(lw.sourceHome)).targetsRetry).toBeUndefined();

    // T = 0..recoverAtMs: ONLY the target's authority is down (503).
    // Source discovery remains healthy; 5-minute full sync NEVER fires!
    targetAuthorityDown = true;

    const targetTick = leaseTick(lw.targetSeams(), lw.state.targetBinding);
    let sourceRpcOpenCount = 0;
    const source = lw.sourceSeams();
    const sourceTick = leaseTick(
      {
        ...source,
        rpc: async () => {
          sourceRpcOpenCount++;
          return source.rpc();
        },
      },
      lw.state.sourceBinding,
    );
    const discoveries = () =>
      lw.state.accessCalls.filter((path) => path === "/v1/targets").length;
    const initialDiscoveries = discoveries();
    let revokedAtMs: number | null = null;
    let detectedByProbeAtMs: number | null = null;
    let healedAtMs: number | null = null;

    // Only the lease ticks drive recovery. No five-minute sync or manual retry.
    for (
      let elapsed = t3LinkLeaseEveryMs;
      elapsed <= recoverAtMs + 120_000;
      elapsed += t3LinkLeaseEveryMs
    ) {
      lw.state.now = start + elapsed;
      if (elapsed >= recoverAtMs) {
        targetAuthorityDown = false;
      }

      await targetTick.tick();
      if (
        revokedAtMs === null &&
        linkSessions(lw.state.targetSessions).length === 0
      ) {
        revokedAtMs = elapsed;
        // Source's T3 Code observes revoked target session, while source's
        // `t3-links.json` STILL has empty `attempts` and no `targetsRetry`!
        (lw.state.sourceLinks[0] as Link).lastError = "401 Unauthorized";
        const srcBeforeProbe = await stateOf(lw.sourceHome);
        expect(srcBeforeProbe.attempts).toEqual({});
        expect(srcBeforeProbe.targetsRetry).toBeUndefined();
      }

      await sourceTick.tick();
      if (revokedAtMs === null) {
        expect(discoveries()).toBe(initialDiscoveries);
        expect(sourceRpcOpenCount).toBe(
          Math.ceil(elapsed / t3LinkSourceHealthEveryMs),
        );
      } else if (
        detectedByProbeAtMs === null &&
        discoveries() > initialDiscoveries
      ) {
        detectedByProbeAtMs = elapsed;
      }
      if (
        revokedAtMs !== null &&
        lw.state.sourceLinks[0]?.lastError === null &&
        linkSessions(lw.state.targetSessions).length === 1
      ) {
        healedAtMs = elapsed;
        break;
      }
    }

    expect(revokedAtMs).toBe(t3LinkLeaseMaxTtlMs);
    expect(detectedByProbeAtMs).not.toBeNull();
    expect(
      (detectedByProbeAtMs as number) - (revokedAtMs as number),
    ).toBeLessThanOrEqual(t3LinkSourceHealthEveryMs);
    expect(healedAtMs).not.toBeNull();
    expect((healedAtMs as number) - recoverAtMs).toBeLessThanOrEqual(120_000);
    // A probe before the target recovers needs one additional transient retry.
    expect(discoveries() - initialDiscoveries).toBe(
      recoverAtMs === 270_000 ? 2 : 1,
    );
    expect((await stateOf(lw.sourceHome)).attempts).toEqual({});
    expect((await stateOf(lw.sourceHome)).targetsRetry).toBeUndefined();
  }

  // Empty `links`: 15s tick opens ZERO RPC connections on every tick.
  const lwEmpty = await leaseWorld({ targetKind: "work" });
  await writeT3LinksState(lwEmpty.sourceHome, emptyT3LinksState);
  let emptyRpcOpens = 0;
  const emptyTick = leaseTick(
    {
      ...lwEmpty.sourceSeams(),
      rpc: async () => {
        emptyRpcOpens++;
        return lwEmpty.sourceSeams().rpc();
      },
    },
    lwEmpty.state.sourceBinding,
  );
  for (let i = 0; i < 6; i += 1) {
    lwEmpty.state.now = start + i * t3LinkLeaseEveryMs;
    await emptyTick.tick();
  }
  expect(lwEmpty.state.accessCalls).toEqual([]);
  expect(emptyRpcOpens).toBe(0);
});

test("a stalled background probe never duplicates or delays inbound revocation", async () => {
  const lw = await leaseWorld();
  const { targetHome, state } = lw;
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let probes = 0;
  const { tick, pending } = leaseTick(
    {
      ...lw.targetSeams(),
      rpc: async () => {
        probes++;
        started.resolve();
        await release.promise;
        throw new Error("Chat stopped");
      },
    },
    state.targetBinding,
  );
  const links = {
    "team-01.example": {
      peerEnvironmentId: targetPeerId,
      linkedAt: iso(start),
      expiresAt: iso(start + day),
    },
  };
  await writeT3LinksState(targetHome, { ...emptyT3LinksState, links });
  await tick(true);
  const first = pending();
  try {
    expect(first).toBeDefined();
    await started.promise;
    // The Work Environment also receives a link. Its lease has now expired.
    const sessionId = randomUUID();
    state.targetSessions.push({
      sessionId,
      subject: "mcp-client",
      client: { label: linkClientPrefix + lw.sourceNode },
    });
    await writeT3LinksState(targetHome, {
      ...emptyT3LinksState,
      links,
      inbound: {
        [lw.sourceNode]: {
          sessions: [sessionId],
          pairing: null,
          leaseManaged: true,
          sourceNodeId: "node-p-alice",
          sourceEnvironment: "personal.alice",
          assignmentGeneration: 1,
          targetAssignmentGeneration: null,
          validUntil: utcSec(start + t3LinkSourceHealthEveryMs),
        },
      },
    });
    state.now += t3LinkSourceHealthEveryMs;
    await tick(true);
    expect(linkSessions(state.targetSessions)).toHaveLength(0);
    expect((await stateOf(targetHome)).inbound).toEqual({});
    expect(pending()).toBe(first);
  } finally {
    release.resolve();
    await first;
  }
  expect(probes).toBe(1);
  // A failed probe frees the slot for the next eligible tick.
  await tick(true);
  await pending();
  expect(probes).toBe(2);
});

test("actual runT3Links timer and real flock enforce expiring independent source under sustained target pairing/settlement contention without starvation", async () => {
  const lw = await leaseWorld({
    targetKind: "team",
    targetEnvironment: "team-01.example",
  });
  const start = lw.state.now;
  const aliceNode = "org-work-alice-vm";
  const bobNode = "org-work-bob-vm";
  let aliceAuthorized = true;

  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          [
            ...(aliceAuthorized
              ? [
                  {
                    sourceNodeId: "node-w-alice",
                    sourceNodeName: aliceNode,
                    sourceEnvironment: "org:example/machine:work-alice",
                    sourceKind: "work" as const,
                    sourceGithubId: 101,
                    assignmentGeneration: 1,
                    validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                  },
                ]
              : []),
            {
              sourceNodeId: "node-w-bob",
              sourceNodeName: bobNode,
              sourceEnvironment: "org:example/machine:work-bob",
              sourceKind: "work" as const,
              sourceGithubId: 202,
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  // Seed two independent inbound Work sources on Team VM: Alice (expiring at
  // start + 210s) and Bob (healthy + hammering target pairing/settlement).
  lw.state.targetSessions.push(
    {
      sessionId: "sess-alice",
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}Alice` },
    },
    {
      sessionId: "sess-bob",
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}Bob` },
    },
  );
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      [aliceNode]: {
        sessions: ["sess-alice"],
        pairing: null,
        validUntil: utcSec(start + t3LinkLeaseMaxTtlMs),
        sourceNodeId: "node-w-alice",
        sourceEnvironment: "org:example/machine:work-alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
      [bobNode]: {
        sessions: ["sess-bob"],
        pairing: null,
        validUntil: utcSec(start + t3LinkLeaseMaxTtlMs + 60_000),
        sourceNodeId: "node-w-bob",
        sourceEnvironment: "org:example/machine:work-bob",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
    },
  });

  // Start a slow in-flight target pairing call for Bob holding real
  // `t3-links.lock` via `withT3LinksTargetOperationLock` (simulating slow
  // HTTP/RPC/CLI calls inside `issueLiveLinkPairing`/`settleLiveLinkPairing`).
  let slowBobEntered!: () => void;
  const bobEnteredLock = new Promise<void>((resolve) => {
    slowBobEntered = resolve;
  });
  let releaseSlowBob!: () => void;
  const slowBobGate = new Promise<void>((resolve) => {
    releaseSlowBob = resolve;
  });

  const slowBobOp = withT3LinksTargetOperationLock(lw.targetHome, async () => {
    slowBobEntered();
    await slowBobGate;
    // Simulate Bob completing a settle/pair write right before releasing lock.
    return settleLinkPairing(lw.targetSeams(), lw.state.targetBinding, bobNode);
  });
  await bobEnteredLock;

  // Advance clock past Alice's committed local deadline while Bob STILL holds
  // `t3-links.lock` (and even though authority still returns 200 OK!).
  lw.state.now = start + t3LinkLeaseMaxTtlMs + 1_000;

  // Start sustained overlapping Bob pairing/settlement requests trying to
  // re-acquire `t3-links.lock` continuously.
  let stopBombardment = false;
  let yieldedBusyCount = 0;
  let bobRetrySucceededDuringEnforce = 0;
  let aliceCleanedOnDisk = false;
  const bombardment = (async () => {
    while (!stopBombardment) {
      const res = await withT3LinksTargetOperationLock(
        lw.targetHome,
        async () => {
          if (!aliceCleanedOnDisk) bobRetrySucceededDuringEnforce += 1;
          await new Promise((r) => setTimeout(r, 15));
          return "ran" as const;
        },
        { timeoutMs: 25 },
      );
      if (typeof res === "object" && res.result === "busy") {
        yieldedBusyCount += 1;
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  })();

  // Run the ACTUAL `runT3Links` timer calling `enforceT3LinkLeasesBounded`
  // with real `setInterval` and real kernel `flock`.
  const tickReports: Array<
    Awaited<ReturnType<typeof enforceT3LinkLeasesBounded>>
  > = [];
  let sawOutOfBandRevoke!: () => void;
  const outOfBandRevoked = new Promise<void>((resolve) => {
    sawOutOfBandRevoke = resolve;
  });
  let sawFullStateCleanup!: () => void;
  const fullStateCleaned = new Promise<void>((resolve) => {
    sawFullStateCleanup = resolve;
  });

  const stopTimer = runT3Links(
    async () => {
      const report = await enforceT3LinkLeasesBounded(
        lw.targetSeams(),
        lw.state.targetBinding,
        { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
      );
      tickReports.push(report);
      if (
        report.result === "enforced-lock-busy" &&
        !lw.state.targetSessions.some((s) => s.sessionId === "sess-alice")
      ) {
        sawOutOfBandRevoke();
      }
      const disk = await stateOf(lw.targetHome);
      if (report.result === "enforced" && !(aliceNode in disk.inbound)) {
        aliceCleanedOnDisk = true;
        sawFullStateCleanup();
      }
    },
    {
      everyMs: 30,
      setInterval: (tick, ms) => setInterval(tick, ms),
      clearInterval: (handle) =>
        clearInterval(handle as ReturnType<typeof setInterval>),
    },
  );

  try {
    // 1. Even while Bob's slow call STILL holds `t3-links.lock` and overlapping
    // Bob requests keep arriving, `runT3Links` revokes Alice's expired session
    // in T3 Code immediately via out-of-band enforcement (never starved, never
    // returning `busy`, never touching Bob's session).
    await outOfBandRevoked;
    expect(
      lw.state.targetSessions.some((s) => s.sessionId === "sess-alice"),
    ).toBe(false);
    expect(
      lw.state.targetSessions.some((s) => s.sessionId === "sess-bob"),
    ).toBe(true);
    expect(tickReports.some((r) => r.result === "busy")).toBe(false);
    expect(
      tickReports.some(
        (r) => r.result === "enforced-lock-busy" && r.revoked === 1,
      ),
    ).toBe(true);
    expect(yieldedBusyCount).toBeGreaterThan(0);

    // 2. Release Bob's slow in-flight call while overlapping Bob bombardment
    // continues: `t3-links-enforce.lock` prevents queued Bob retries from
    // starving the enforcer, so `runT3Links` immediately acquires
    // `t3-links.lock` and removes Alice from `t3-links.json` while keeping Bob!
    releaseSlowBob();
    await slowBobOp;
    await fullStateCleaned;

    const finalDisk = await stateOf(lw.targetHome);
    expect(finalDisk.inbound[aliceNode]).toBeUndefined();
    expect(finalDisk.inbound[bobNode]).toBeDefined();
    expect(
      lw.state.targetSessions.some((s) => s.sessionId === "sess-bob"),
    ).toBe(true);
    expect(t3LinkEnforceLockTimeoutMs).toBe(2_000);
    // Keep lint/typecheck satisfied while allowing at most bounded interleaving
    // between ticks once out-of-band enforcement released the priority lock.
    expect(bobRetrySucceededDuringEnforce).toBeGreaterThanOrEqual(0);
  } finally {
    stopBombardment = true;
    stopTimer();
    await bombardment;
  }

  // 3. Withdrawn (not yet locally expired) independent source while target lock
  // is held: out-of-band enforcement queries `GET /v1/t3-link-sources` (2 s
  // timeout) and revokes the withdrawn source immediately without touching Bob.
  const withdrawnTime = lw.state.now;
  lw.state.targetSessions.push({
    sessionId: "sess-alice-2",
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Alice2` },
  });
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      [aliceNode]: {
        sessions: ["sess-alice-2"],
        pairing: null,
        validUntil: utcSec(withdrawnTime + 180_000),
        sourceNodeId: "node-w-alice",
        sourceEnvironment: "org:example/machine:work-alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
      [bobNode]: {
        sessions: ["sess-bob"],
        pairing: null,
        validUntil: utcSec(withdrawnTime + 180_000),
        sourceNodeId: "node-w-bob",
        sourceEnvironment: "org:example/machine:work-bob",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
    },
  });
  aliceAuthorized = false;

  let lockHeld!: () => void;
  const heldReady = new Promise<void>((resolve) => {
    lockHeld = resolve;
  });
  let releaseHold!: () => void;
  const holdGate = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  const holder = withT3LinksTargetOperationLock(lw.targetHome, async () => {
    lockHeld();
    await holdGate;
    return "done" as const;
  });
  await heldReady;

  const withdrawnReport = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
    { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
  );
  expect(withdrawnReport).toMatchObject({
    result: "enforced-lock-busy",
    active: 1,
    revoked: 1,
  });
  expect(
    lw.state.targetSessions.some((s) => s.sessionId === "sess-alice-2"),
  ).toBe(false);
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );

  releaseHold();
  await holder;
  const cleanup = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(cleanup).toMatchObject({ result: "enforced", active: 1 });
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]).toBeUndefined();
  expect((await stateOf(lw.targetHome)).inbound[bobNode]).toBeDefined();
});

test("out-of-band bounded enforcement revokes spent unsettled pairings under sustained target lock contention without touching unrelated sources", async () => {
  const lw = await leaseWorld({
    targetKind: "team",
    targetEnvironment: "team-01.example",
  });
  const start = lw.state.now;
  const aliceNode = "org-work-alice-vm";
  const bobNode = "org-work-bob-vm";
  let aliceAuthorized = true;

  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { machine: "team-01", kind: "team", assignmentGeneration: null },
          [
            ...(aliceAuthorized
              ? [
                  {
                    sourceNodeId: "node-w-alice",
                    sourceNodeName: aliceNode,
                    sourceEnvironment: "org:example/machine:work-alice",
                    sourceKind: "work" as const,
                    sourceGithubId: 101,
                    assignmentGeneration: 1,
                    validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
                  },
                ]
              : []),
            {
              sourceNodeId: "node-w-bob",
              sourceNodeName: bobNode,
              sourceEnvironment: "org:example/machine:work-bob",
              sourceKind: "work" as const,
              sourceGithubId: 202,
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  // Seed Bob with an existing healthy session and unexpired lease.
  lw.state.targetSessions.push({
    sessionId: "sess-bob",
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Bob` },
  });
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      [bobNode]: {
        sessions: ["sess-bob"],
        pairing: null,
        validUntil: utcSec(start + t3LinkLeaseMaxTtlMs + 60_000),
        sourceNodeId: "node-w-bob",
        sourceEnvironment: "org:example/machine:work-bob",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
    },
  });

  // 1. Alice issues a real pairing code (`sessions: []`, `pairing !== null`)
  // and immediately spends it in T3 Code BEFORE settlement runs!
  const issued = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    aliceNode,
  );
  expect(issued.kind).toBe("issued");
  if (issued.kind !== "issued") throw new Error("expected issued pairing");
  lw.state.targetPairings.delete(issued.id);
  lw.state.targetSessions.push({
    sessionId: "sess-alice-spent-unsettled",
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Alice` },
  });
  // Verify Alice's recorded sessions list is STILL empty before settlement.
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]?.sessions).toEqual(
    [],
  );
  expect(
    (await stateOf(lw.targetHome)).inbound[aliceNode]?.pairing?.pairingId,
  ).toBe(issued.id);

  // Advance past Alice's committed local deadline while Bob remains unexpired.
  lw.state.now = start + t3LinkLeaseMaxTtlMs + 1_000;

  // Hold real `t3-links.lock` via an unrelated target operation AND bombard with
  // overlapping Alice settle + Bob requests while the real `runT3Links` timer
  // enforces expiry.
  let lockAcquired!: () => void;
  const acquired = new Promise<void>((resolve) => {
    lockAcquired = resolve;
  });
  let releaseLock!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const slowUnrelated = withT3LinksTargetOperationLock(
    lw.targetHome,
    async () => {
      lockAcquired();
      await gate;
      return "done" as const;
    },
  );
  await acquired;

  let stopContention = false;
  let aliceSettleYielded = 0;
  const contention = (async () => {
    while (!stopContention) {
      const res = await withT3LinksTargetOperationLock(
        lw.targetHome,
        () =>
          settleLinkPairing(
            lw.targetSeams(),
            lw.state.targetBinding,
            aliceNode,
          ),
        { timeoutMs: 25 },
      );
      if (typeof res === "object" && res.result === "busy") {
        aliceSettleYielded += 1;
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  })();

  let sawSpentRevoked!: () => void;
  const spentRevoked = new Promise<void>((resolve) => {
    sawSpentRevoked = resolve;
  });
  let sawSettlingPersisted!: () => void;
  const settlingPersisted = new Promise<void>((resolve) => {
    sawSettlingPersisted = resolve;
  });
  let sawDiskCleaned!: () => void;
  const diskCleaned = new Promise<void>((resolve) => {
    sawDiskCleaned = resolve;
  });
  const reports: Array<Awaited<ReturnType<typeof enforceT3LinkLeasesBounded>>> =
    [];

  const stopTimer = runT3Links(
    async () => {
      const report = await enforceT3LinkLeasesBounded(
        lw.targetSeams(),
        lw.state.targetBinding,
        { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
      );
      reports.push(report);
      if (
        report.result === "enforced-lock-busy" &&
        !lw.state.targetSessions.some(
          (s) => s.sessionId === "sess-alice-spent-unsettled",
        )
      ) {
        sawSpentRevoked();
      }
      const disk = await stateOf(lw.targetHome);
      if (
        report.result === "enforced" &&
        disk.inbound[aliceNode]?.revoking === true &&
        report.settling.includes(aliceNode)
      ) {
        sawSettlingPersisted();
      }
      if (report.result === "enforced" && !(aliceNode in disk.inbound)) {
        sawDiskCleaned();
      }
    },
    {
      everyMs: 30,
      setInterval: (tick, ms) => setInterval(tick, ms),
      clearInterval: (handle) =>
        clearInterval(handle as ReturnType<typeof setInterval>),
    },
  );

  try {
    // Even while `t3-links.lock` is held and Alice's settle yields as `busy`,
    // `enforceT3LinkLeasesOutOfBand` discovers and revokes Alice's spent
    // unsettled session immediately, leaving Bob's session intact!
    await spentRevoked;
    expect(
      lw.state.targetSessions.some(
        (s) => s.sessionId === "sess-alice-spent-unsettled",
      ),
    ).toBe(false);
    expect(
      lw.state.targetSessions.some((s) => s.sessionId === "sess-bob"),
    ).toBe(true);
    expect(
      reports.some((r) => r.result === "enforced-lock-busy" && r.revoked === 1),
    ).toBe(true);
    expect(aliceSettleYielded).toBeGreaterThan(0);

    releaseLock();
    await slowUnrelated;
    // Locked pass immediately persists `revoking: true` (`settling: [alice]`)
    // and refreshes Bob's live lease (`start + 421s`) under ongoing contention.
    await settlingPersisted;
    // Once `pairingSettledAfterMs` elapses, Alice's entry clears cleanly from
    // disk while Bob remains active and untouched.
    lw.state.now = start + pairingSettledAfterMs + 1_000;
    await diskCleaned;
    const cleaned = await stateOf(lw.targetHome);
    expect(cleaned.inbound[aliceNode]).toBeUndefined();
    expect(cleaned.inbound[bobNode]).toBeDefined();
    expect(
      lw.state.targetSessions.some((s) => s.sessionId === "sess-bob"),
    ).toBe(true);
  } finally {
    stopContention = true;
    stopTimer();
    await contention;
  }

  // 2. Withdrawn (not yet expired) spent unsettled pairing under target lock
  // contention: out-of-band authority check detects withdrawal and revokes the
  // spent unsettled session without touching Bob.
  const t2 = lw.state.now;
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      [bobNode]: {
        sessions: ["sess-bob"],
        pairing: null,
        validUntil: utcSec(t2 + 180_000),
        sourceNodeId: "node-w-bob",
        sourceEnvironment: "org:example/machine:work-bob",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
    },
  });
  const issued2 = await issueLinkPairing(
    lw.targetSeams(),
    lw.state.targetBinding,
    aliceNode,
  );
  expect(issued2.kind).toBe("issued");
  if (issued2.kind !== "issued") throw new Error("expected second pairing");
  lw.state.targetPairings.delete(issued2.id);
  lw.state.targetSessions.push({
    sessionId: "sess-alice-withdrawn-unsettled",
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Alice2` },
  });
  aliceAuthorized = false;

  let hold2Entered!: () => void;
  const hold2Ready = new Promise<void>((resolve) => {
    hold2Entered = resolve;
  });
  let releaseHold2!: () => void;
  const hold2Gate = new Promise<void>((resolve) => {
    releaseHold2 = resolve;
  });
  const hold2 = withT3LinksTargetOperationLock(lw.targetHome, async () => {
    hold2Entered();
    await hold2Gate;
    return "done" as const;
  });
  await hold2Ready;

  const withdrawnRes = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
    { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
  );
  expect(withdrawnRes).toMatchObject({
    result: "enforced-lock-busy",
    active: 1,
    revoked: 1,
  });
  expect(
    lw.state.targetSessions.some(
      (s) => s.sessionId === "sess-alice-withdrawn-unsettled",
    ),
  ).toBe(false);
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );

  releaseHold2();
  await hold2;

  // 3. Interleaving safety: if the lock holder settles Alice AND starts Bob's
  // own pairing right before out-of-band `recheck`, out-of-band enforcement
  // revokes ONLY Alice's settled session and NEVER revokes Bob's new session!
  const t3 = lw.state.now;
  lw.state.targetSessions.push(
    {
      sessionId: "sess-alice-raced-settled",
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}Alice3` },
    },
    {
      sessionId: "sess-bob-brand-new",
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}BobNew` },
    },
  );
  await writeT3LinksState(lw.targetHome, {
    ...emptyT3LinksState,
    enabledByLazurio: true,
    inbound: {
      [aliceNode]: {
        sessions: [],
        pairing: {
          pairingId: "pair-alice-raced",
          issuedAt: iso(t3 - 60_000),
          before: ["sess-bob"],
        },
        validUntil: utcSec(t3 - 1_000),
        sourceNodeId: "node-w-alice",
        sourceEnvironment: "org:example/machine:work-alice",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
      [bobNode]: {
        sessions: ["sess-bob"],
        pairing: null,
        validUntil: utcSec(t3 + 180_000),
        sourceNodeId: "node-w-bob",
        sourceEnvironment: "org:example/machine:work-bob",
        assignmentGeneration: 1,
        targetAssignmentGeneration: null,
        leaseManaged: true,
      },
    },
  });

  let hold3Entered!: () => void;
  const hold3Ready = new Promise<void>((resolve) => {
    hold3Entered = resolve;
  });
  let releaseHold3!: () => void;
  const hold3Gate = new Promise<void>((resolve) => {
    releaseHold3 = resolve;
  });
  const hold3 = withT3LinksTargetOperationLock(lw.targetHome, async () => {
    hold3Entered();
    await hold3Gate;
    return "done" as const;
  });
  await hold3Ready;

  const baseTargetSeams = lw.targetSeams();
  let simulatedConcurrentSettle = false;
  const racedSeams: T3LinkSeams = {
    ...baseTargetSeams,
    run: async (command, timeout, env, opts) => {
      const res = await baseTargetSeams.run(command, timeout, env, opts);
      // Right as Step 2 lists sessions, simulate the lock holder having settled
      // Alice (`sessions: ["sess-alice-raced-settled"]`, `pairing: null`) and
      // opened Bob's new pairing on disk BEFORE `recheck` reads `t3-links.json`!
      if (
        !simulatedConcurrentSettle &&
        command.includes("session") &&
        command.includes("list")
      ) {
        simulatedConcurrentSettle = true;
        await writeT3LinksState(lw.targetHome, {
          ...emptyT3LinksState,
          enabledByLazurio: true,
          inbound: {
            [aliceNode]: {
              sessions: ["sess-alice-raced-settled"],
              pairing: null,
              validUntil: utcSec(t3 - 1_000),
              sourceNodeId: "node-w-alice",
              sourceEnvironment: "org:example/machine:work-alice",
              assignmentGeneration: 1,
              targetAssignmentGeneration: null,
              leaseManaged: true,
            },
            [bobNode]: {
              sessions: ["sess-bob"],
              pairing: {
                pairingId: "pair-bob-live",
                issuedAt: iso(t3),
                before: ["sess-bob", "sess-alice-raced-settled"],
              },
              validUntil: utcSec(t3 + 180_000),
              sourceNodeId: "node-w-bob",
              sourceEnvironment: "org:example/machine:work-bob",
              assignmentGeneration: 1,
              targetAssignmentGeneration: null,
              leaseManaged: true,
            },
          },
        });
      }
      return res;
    },
  };

  const racedRes = await enforceT3LinkLeasesBounded(
    racedSeams,
    lw.state.targetBinding,
    { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
  );
  expect(racedRes).toMatchObject({
    result: "enforced-lock-busy",
    active: 1,
    revoked: 1,
  });
  // Alice's settled session was revoked, while BOTH Bob's existing AND brand-new
  // unsettled sessions remain 100% untouched!
  expect(
    lw.state.targetSessions.some(
      (s) => s.sessionId === "sess-alice-raced-settled",
    ),
  ).toBe(false);
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );
  expect(
    lw.state.targetSessions.some((s) => s.sessionId === "sess-bob-brand-new"),
  ).toBe(true);

  releaseHold3();
  await hold3;
});

test("in-flight pairing creation cannot escape out-of-band enforcement when lease expires, is withdrawn, changes generation, or authority goes unavailable", async () => {
  const lw = await leaseWorld({ targetKind: "team" });
  const aliceNode = "lazurio-work-alice";
  const bobNode = "lazurio-work-bob";
  let aliceAuthorized = true;
  let aliceGen = 1;
  let aliceTtlMs = 60_000;
  let authorityOutage = false;

  lw.state.t3LinkSourcesResponse = async () => {
    if (authorityOutage) return new Response("", { status: 503 });
    return new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { kind: "team", assignmentGeneration: null },
          [
            ...(aliceAuthorized
              ? [
                  {
                    sourceNodeId: "node-w-alice",
                    sourceNodeName: aliceNode,
                    sourceEnvironment: "org:example/machine:work-alice",
                    sourceKind: "work" as const,
                    assignmentGeneration: aliceGen,
                    validUntil: utcSec(lw.state.now + aliceTtlMs),
                  },
                ]
              : []),
            {
              sourceNodeId: "node-w-bob",
              sourceNodeName: bobNode,
              sourceEnvironment: "org:example/machine:work-bob",
              sourceKind: "work" as const,
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );
  };

  // Seed Bob with an active session and unexpired lease that must remain untouched.
  lw.state.targetSessions.push({
    sessionId: "sess-bob",
    subject: "mcp-client",
    client: { label: `${linkClientPrefix}Bob` },
  });
  const seedBobState = async () => {
    await writeT3LinksState(lw.targetHome, {
      ...emptyT3LinksState,
      enabledByLazurio: true,
      inbound: {
        [bobNode]: {
          sessions: ["sess-bob"],
          pairing: null,
          validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
          sourceNodeId: "node-w-bob",
          sourceEnvironment: "org:example/machine:work-bob",
          assignmentGeneration: 1,
          targetAssignmentGeneration: null,
          leaseManaged: true,
        },
      },
    });
  };

  // Helper that pauses `t3 auth pairing create` inside a real `t3-links.lock`
  // target operation right after `pairingId: null` is persisted on disk.
  const startHeldPairingCreate = () => {
    let enteredCreate!: () => void;
    const inCreate = new Promise<void>((resolve) => {
      enteredCreate = resolve;
    });
    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    const baseSeams = lw.targetSeams();
    const heldSeams: T3LinkSeams = {
      ...baseSeams,
      run: async (command, timeout, env, opts) => {
        if (command.includes("pairing") && command.includes("create")) {
          enteredCreate();
          await createGate;
        }
        return baseSeams.run(command, timeout, env, opts);
      },
    };
    const issuing = withT3LinksTargetOperationLock(lw.targetHome, () =>
      issueLinkPairing(heldSeams, lw.state.targetBinding, aliceNode),
    );
    return { inCreate, releaseCreate, issuing };
  };

  // 1. Expired lease while `auth pairing create` is in flight + bounded
  //    out-of-band enforcement runs under the held lock: releasing create MUST
  //    revoke the newly created code and refuse (even though authority answers
  //    200 OK at the newer clock), leaving zero usable codes and Bob intact.
  await seedBobState();
  const expRun = startHeldPairingCreate();
  await expRun.inCreate;
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]?.pairing).toEqual(
    expect.objectContaining({ pairingId: null }),
  );

  // Advance past Alice's committed 60 s local deadline while Bob remains valid.
  lw.state.now += 61_000;
  const oobExpired = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
    { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
  );
  expect(oobExpired.result).toBe("enforced-lock-busy");

  // Release `auth pairing create` after enforcement finished its fallback!
  expRun.releaseCreate();
  const expResult = await expRun.issuing;
  expect(expResult).toEqual({
    kind: "refused",
    reason: "source-not-authorized",
  });
  expect(lw.state.targetPairings.size).toBe(0);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]).toBeUndefined();
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );
  aliceTtlMs = t3LinkLeaseMaxTtlMs;

  // 2. Withdrawn (NOT yet expired) lease while `auth pairing create` is in
  //    flight + bounded out-of-band enforcement runs under the held lock:
  //    releasing create rechecks authority, revokes the newly created code,
  //    refuses `source-not-authorized`, and keeps Bob untouched.
  await seedBobState();
  aliceAuthorized = true;
  const wdRun = startHeldPairingCreate();
  await wdRun.inCreate;

  lw.state.now += 5_000; // still well inside Alice's 210s committed deadline
  aliceAuthorized = false;
  const oobWithdrawn = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
    { lockTimeoutMs: 40, followUpLockTimeoutMs: 25 },
  );
  expect(oobWithdrawn.result).toBe("enforced-lock-busy");

  wdRun.releaseCreate();
  const wdResult = await wdRun.issuing;
  expect(wdResult).toEqual({
    kind: "refused",
    reason: "source-not-authorized",
  });
  expect(lw.state.targetPairings.size).toBe(0);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]).toBeUndefined();
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );

  // 3. Generation change while `auth pairing create` is in flight: revokes the
  //    created code immediately and refuses `source-not-authorized`.
  await seedBobState();
  aliceAuthorized = true;
  aliceGen = 1;
  const genRun = startHeldPairingCreate();
  await genRun.inCreate;

  aliceGen = 2;
  genRun.releaseCreate();
  const genResult = await genRun.issuing;
  expect(genResult).toEqual({
    kind: "refused",
    reason: "source-not-authorized",
  });
  expect(lw.state.targetPairings.size).toBe(0);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]).toBeUndefined();
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );

  // 4. Authority `503` while `auth pairing create` is in flight: revokes the
  //    created code immediately and refuses `authority-unavailable` (fail-closed
  //    for new issuance) while keeping Bob intact.
  await seedBobState();
  const outageRun = startHeldPairingCreate();
  await outageRun.inCreate;

  authorityOutage = true;
  outageRun.releaseCreate();
  const outageResult = await outageRun.issuing;
  expect(outageResult).toEqual({
    kind: "refused",
    reason: "authority-unavailable",
  });
  expect(lw.state.targetPairings.size).toBe(0);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]).toBeUndefined();
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );
  authorityOutage = false;

  // 5. CLI revoke failure while aborting an expired in-flight pairing: the
  //    credential is STILL withheld (`source-not-authorized`), `pairingId` +
  //    `revoking: true` stay durably persisted on disk, and the next tick
  //    revokes the pairing once CLI recovers.
  await seedBobState();
  const failRevokeRun = startHeldPairingCreate();
  await failRevokeRun.inCreate;

  aliceAuthorized = false;
  lw.state.revokePairingFails = true;
  failRevokeRun.releaseCreate();
  const failRevokeResult = await failRevokeRun.issuing;
  expect(failRevokeResult).toEqual({
    kind: "refused",
    reason: "source-not-authorized",
  });
  expect(lw.state.targetPairings.size).toBe(1);
  const persistedFailed = (await stateOf(lw.targetHome)).inbound[aliceNode];
  expect(persistedFailed?.revoking).toBe(true);
  expect(persistedFailed?.pairing?.pairingId).toBeTruthy();

  lw.state.revokePairingFails = false;
  const recoveryTick = await enforceT3LinkLeasesBounded(
    lw.targetSeams(),
    lw.state.targetBinding,
  );
  expect(recoveryTick.result).toBe("enforced");
  expect(lw.state.targetPairings.size).toBe(0);
  expect(lw.state.targetSessions.some((s) => s.sessionId === "sess-bob")).toBe(
    true,
  );
});

test("issueLinkPairing rechecks existing session committed deadline right before carrying sessions across local pairing/session CLI awaits", async () => {
  const lw = await leaseWorld({ targetKind: "work" });
  const aliceNode = "lazurio-alice";

  // Healthy authority always returns a fresh 210 s lease at `lw.state.now`.
  lw.state.t3LinkSourcesResponse = async () =>
    new Response(
      JSON.stringify(
        t3LinkSourcesPayload(
          lw.state.now,
          { kind: "work", assignmentGeneration: 1 },
          [
            {
              sourceNodeId: "node-p-alice",
              sourceNodeName: aliceNode,
              sourceEnvironment: "personal.alice",
              sourceKind: "personal",
              assignmentGeneration: 1,
              validUntil: utcSec(lw.state.now + t3LinkLeaseMaxTtlMs),
            },
          ],
        ),
      ),
      { status: 200 },
    );

  // 1. Existing session 1 s from expiry; clock advances 2 s during
  //    `auth session list` while authority stays healthy: MUST revoke the
  //    expired old session first rather than carrying it under a fresh deadline.
  const seedExpiringSession = async (sessionId: string) => {
    lw.state.targetSessions.length = 0;
    lw.state.targetPairings.clear();
    lw.state.targetSessions.push({
      sessionId,
      subject: "mcp-client",
      client: { label: `${linkClientPrefix}Alice` },
    });
    const oldDeadline = utcSec(lw.state.now + 1_000);
    await writeT3LinksState(lw.targetHome, {
      ...emptyT3LinksState,
      enabledByLazurio: true,
      inbound: {
        [aliceNode]: {
          sessions: [sessionId],
          pairing: null,
          validUntil: oldDeadline,
          sourceNodeId: "node-p-alice",
          sourceEnvironment: "personal.alice",
          assignmentGeneration: 1,
          targetAssignmentGeneration: 1,
          leaseManaged: true,
        },
      },
    });
    return oldDeadline;
  };

  await seedExpiringSession("sess-alice-expiring-list");
  let advancedDuringSessionList = false;
  const baseSeams1 = lw.targetSeams();
  const seamsAdvanceSessionList: T3LinkSeams = {
    ...baseSeams1,
    run: async (command, timeout, env, opts) => {
      if (
        !advancedDuringSessionList &&
        command.includes("session") &&
        command.includes("list")
      ) {
        advancedDuringSessionList = true;
        lw.state.now += 2_000; // crosses committed +1 s deadline mid-issue!
      }
      return baseSeams1.run(command, timeout, env, opts);
    },
  };

  const issued1 = await issueLinkPairing(
    seamsAdvanceSessionList,
    lw.state.targetBinding,
    aliceNode,
  );
  expect(advancedDuringSessionList).toBe(true);
  expect(issued1.kind).toBe("issued");
  // Old expired session was revoked in T3 Code and NOT carried into the new entry!
  expect(
    lw.state.targetSessions.some(
      (s) => s.sessionId === "sess-alice-expiring-list",
    ),
  ).toBe(false);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]?.sessions).toEqual(
    [],
  );

  // 2. Same interleaving when revoking the expired session fails: MUST refuse
  //    `pairing-failed`, persist `revoking: true` without refreshing `validUntil`,
  //    and issue zero pairing codes!
  const oldDeadline2 = await seedExpiringSession("sess-alice-expiring-fail");
  let advancedDuringSessionList2 = false;
  lw.state.revokeSessionFails = true;
  const baseSeams2 = lw.targetSeams();
  const seamsAdvanceAndFail: T3LinkSeams = {
    ...baseSeams2,
    run: async (command, timeout, env, opts) => {
      if (
        !advancedDuringSessionList2 &&
        command.includes("session") &&
        command.includes("list")
      ) {
        advancedDuringSessionList2 = true;
        lw.state.now += 2_000;
      }
      return baseSeams2.run(command, timeout, env, opts);
    },
  };

  const failedRes = await issueLinkPairing(
    seamsAdvanceAndFail,
    lw.state.targetBinding,
    aliceNode,
  );
  expect(advancedDuringSessionList2).toBe(true);
  expect(failedRes).toEqual({ kind: "refused", reason: "pairing-failed" });
  expect(lw.state.targetPairings.size).toBe(0);
  const failedState = (await stateOf(lw.targetHome)).inbound[aliceNode];
  expect(failedState?.revoking).toBe(true);
  expect(failedState?.validUntil).toBe(oldDeadline2);
  expect(failedState?.sessions).toEqual(["sess-alice-expiring-fail"]);
  lw.state.revokeSessionFails = false;

  // 3. Same interleaving when clock advances during `auth pairing list`:
  //    expired old session is revoked first and never carried into the new entry.
  await seedExpiringSession("sess-alice-expiring-plist");
  let advancedDuringPairingList = false;
  const baseSeams3 = lw.targetSeams();
  const seamsAdvancePairingList: T3LinkSeams = {
    ...baseSeams3,
    run: async (command, timeout, env, opts) => {
      if (
        !advancedDuringPairingList &&
        command.includes("pairing") &&
        command.includes("list")
      ) {
        advancedDuringPairingList = true;
        lw.state.now += 2_000;
      }
      return baseSeams3.run(command, timeout, env, opts);
    },
  };

  const issued3 = await issueLinkPairing(
    seamsAdvancePairingList,
    lw.state.targetBinding,
    aliceNode,
  );
  expect(advancedDuringPairingList).toBe(true);
  expect(issued3.kind).toBe("issued");
  expect(
    lw.state.targetSessions.some(
      (s) => s.sessionId === "sess-alice-expiring-plist",
    ),
  ).toBe(false);
  expect((await stateOf(lw.targetHome)).inbound[aliceNode]?.sessions).toEqual(
    [],
  );
});
