import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MachineBinding } from "../src/folder/machine-binding";
import { MachineUsageError, parseMachineArguments } from "../src/machine/cli";
import {
  emptyT3LinksState,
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
  runT3Links,
  settleLinkPairing,
  syncT3Links,
  type T3LinkSeams,
  type T3LinksState,
  t3LinkOrigin,
  t3LinkRole,
  t3LinksStatePath,
  writeT3LinksState,
} from "../src/t3-links/links";
import type { RpcAnswer, T3Rpc } from "../src/t3-links/rpc";
import type { ToolRunner } from "../src/tools/status";
import { binding, bindings } from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";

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
    node: "services-01-example",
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
