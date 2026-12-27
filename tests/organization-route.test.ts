import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  probeEnvironment,
  runOrganizationRoute,
} from "../src/organizations/route";
import { activeT3Link } from "../src/t3-links/active";
import { bindings } from "./fixtures/machine-bindings";
import { runChild } from "./fixtures/run-child";

test("the product refuses multiple directory selectors without echoing arguments or listing alternatives", async () => {
  const answer = await runChild([
    process.execPath,
    "src/cli.ts",
    "organization",
    "directory",
    "first",
    "unrelated",
    "--json",
  ]);
  expect(answer.exitCode).toBe(2);
  expect(answer.stdout).toBe("");
  expect(answer.stderr).toBe("invalid-target\n");
});

test("the product never emits local instructions without explicit JSON", async () => {
  const answer = await runChild([
    process.execPath,
    "src/cli.ts",
    "organization",
    "instructions",
    "acorn",
  ]);
  expect(answer.exitCode).toBe(2);
  expect(answer.stdout).toBe("");
  expect(answer.stderr).toBe("invalid-target\n");
});

test("the Personal side resolves only a unique live assignment and matching reachable managed link", async () => {
  const machine = {
    ...bindings.personal,
    accessService: { origin: "http://host.tailnet.example.invalid:8444" },
  };
  const validUntil = "2099-01-01T00:00:00Z";
  const selected = {
    environment: "studio.acorn",
    user: "example",
    host: "studio.tailnet.example.invalid",
    hostKeys: [],
    validUntil,
  };
  const other = { ...selected, environment: "second.unrelated" };
  const probes: string[] = [];
  const record = {
    peerEnvironmentId: "peer-1",
    linkedAt: "2026-01-01T00:00:00Z",
    expiresAt: validUntil,
  };
  const host = {
    active: async () => Date.parse("2099-01-01T00:00:00Z"),
    context: async () => ({
      machine,
      generation: null,
      folder: "unused",
      lockDirectory: "unused",
    }),
    targets: async () => ({
      kind: "answered" as const,
      targets: [other, selected],
    }),
    linked: async (name: string) =>
      name === selected.environment ? record : null,
    probe: async (origin: string) => {
      probes.push(origin);
      return "peer-1";
    },
  };
  const args = ["organization", "target", "acorn", "--json"];
  expect(await runOrganizationRoute(args, host)).toEqual({
    code: 0,
    stdout: '{"environmentId":"peer-1"}',
    stderr: "",
  });
  expect(probes).toEqual(["https://t3code.studio.acorn.lazurio.io"]);
  for (const targets of [
    [],
    [other],
    [selected, { ...selected, environment: "second.acorn" }],
    [selected, { ...selected, environment: "7.acorn" }],
    [{ ...selected, validUntil: "2000-01-01T00:00:00Z" }],
  ]) {
    const answer = await runOrganizationRoute(args, {
      ...host,
      targets: async () => ({ kind: "answered", targets }),
    });
    expect(answer).toEqual({
      code: 1,
      stdout: "",
      stderr: "unverified-assignment",
    });
  }
  expect(probes).toHaveLength(1);
  const exact = [
    "organization",
    "target",
    "Acorn",
    "--environment",
    "studio.acorn",
    "--json",
  ];
  const second = { ...selected, environment: "second.acorn" };
  const two = {
    ...host,
    targets: async () => ({
      kind: "answered" as const,
      targets: [other, second, selected],
    }),
  };
  expect(await runOrganizationRoute(exact, two)).toEqual({
    code: 0,
    stdout: '{"environmentId":"peer-1"}',
    stderr: "",
  });
  const checked = probes.length;
  for (const request of [
    [...args.slice(0, 3), "studio.acorn"],
    [...exact.slice(0, 4), "second.unrelated"],
    [...exact.slice(0, 4), "absent.acorn"],
    [...exact, "--environment", "second.acorn"],
    ["organization", "target", "studio.acorn", "--environment", "studio.acorn"],
    ["organization", "target", "studio.acorn", "--environment", "second.acorn"],
    ["organization", "target", "7.acorn"],
    ["organization", "target", "studio.a.corn"],
    ["organization", "directory", ...exact.slice(2)],
    ["organization", "instructions", ...exact.slice(2)],
  ]) {
    const rejected = await runOrganizationRoute(request, two);
    expect(rejected.code).not.toBe(0);
    expect(rejected.stdout).toBe("");
  }
  expect(probes.length).toBe(checked);
  let live = true;
  const revoked = await runOrganizationRoute(args, {
    ...host,
    targets: async () => ({
      kind: "answered",
      targets: live ? [selected] : [],
    }),
    probe: async () => {
      live = false;
      return "peer-1";
    },
  });
  expect(revoked).toEqual({
    code: 1,
    stdout: "",
    stderr: "unverified-assignment",
  });
  let assigned = true;
  const lost = await runOrganizationRoute(exact, {
    ...two,
    targets: async () => ({
      kind: "answered",
      targets: assigned ? [second, selected] : [second],
    }),
    probe: async () => {
      assigned = false;
      return "peer-1";
    },
  });
  expect(lost.code).toBe(1);
  expect(lost.stdout).toBe("");
  for (const field of ["linkedAt", "expiresAt"]) {
    let calls = 0;
    const replaced = await runOrganizationRoute(args, {
      ...host,
      linked: async () =>
        ++calls === 1 ? record : { ...record, [field]: "2027-01-01T00:00:00Z" },
    });
    expect(replaced.code).toBe(1);
    expect(replaced.stdout).toBe("");
  }
  for (const changed of [
    { active: async () => null },
    { probe: async () => "peer-2" },
    {
      probe: async () => {
        throw new Error("unrelated");
      },
    },
    { linked: async () => null },
    { targets: async () => ({ kind: "unreachable" as const }) },
  ]) {
    expect(await runOrganizationRoute(args, { ...host, ...changed })).toEqual({
      code: 1,
      stdout: "",
      stderr: "unavailable",
    });
  }
});

test("reachability uses only the public descriptor and refuses redirects, credentials and oversized bodies", async () => {
  const origin = "https://t3code.studio.acorn.lazurio.io";
  const descriptor = {
    environmentId: "peer-1",
    serverVersion: "1.0",
    label: "Studio",
    platform: { os: "linux", arch: "x64" },
    capabilities: { linkFence: true, mcpModeLimitHeader: true },
  };
  for (const invalid of [
    { capabilities: {} },
    { capabilities: { linkFence: true } },
    { capabilities: { linkFence: false, mcpModeLimitHeader: true } },
    { lazurioEnvironmentTier: "team" },
    { lazurioEnvironmentTier: "personal" },
    { lazurioEnvironmentTier: "unknown" },
  ]) {
    expect(
      await probeEnvironment(origin, async () =>
        Response.json({ ...descriptor, ...invalid }),
      ),
    ).toBeNull();
  }
  expect(
    await probeEnvironment(origin, async () =>
      Response.json({ ...descriptor, lazurioEnvironmentTier: "work" }),
    ),
  ).toBe("peer-1");
  expect(
    await probeEnvironment(origin, async (url, options) => {
      expect(url).toBe(`${origin}/.well-known/t3/environment`);
      expect(options).toMatchObject({
        method: "GET",
        redirect: "error",
        credentials: "omit",
      });
      expect(options.headers).toBeUndefined();
      return Response.json(descriptor);
    }),
  ).toBe("peer-1");
  expect(
    await probeEnvironment(origin, async () =>
      Response.json({ environmentId: "peer-1", extra: "a".repeat(65536) }),
    ),
  ).toBeNull();
  expect(
    await probeEnvironment(
      origin,
      async () => new Response("", { status: 403 }),
    ),
  ).toBeNull();
});

test("target refuses a descriptor that disables inbound links, even without a tier", async () => {
  const descriptor = {
    environmentId: "peer-1",
    capabilities: {
      linkFence: true,
      mcpModeLimitHeader: true,
      peerLinks: false,
      linkClientPairing: false,
      peerLinkPairingCodes: false,
    },
  };
  const lookup = (capabilities: object) =>
    probeEnvironment("https://t3code.studio.acorn.lazurio.io", async () =>
      Response.json({ ...descriptor, capabilities }),
    );
  // T3 omits the tier if it cannot classify an Environment. It also
  // refuses existing inbound sessions in this state.
  expect(await lookup(descriptor.capabilities)).toBeNull();
  const available = {
    ...descriptor.capabilities,
    linkClientPairing: true,
    peerLinkPairingCodes: true,
  };
  for (const field of ["linkClientPairing", "peerLinkPairingCodes"]) {
    for (const value of [false, null, "true"])
      expect(await lookup({ ...available, [field]: value })).toBeNull();
  }
  // peerLinks describes the reverse direction, not inbound acceptance.
  expect(await lookup(available)).toBe("peer-1");
});

test("target checks only the matching fenced T3 row, including replacement during discovery", async () => {
  // activeT3Link reads only a canonical home (inspectOwnedDirectory); macOS's
  // tmpdir() is under the /var -> /private/var symlink, so canonicalize it as
  // the other temporary homes do (macOS CI on 7d055071 and b6f23222).
  const home = await realpath(await mkdtemp(join(tmpdir(), "link-")));
  const dir = join(home, ".t3", "userdata");
  await mkdir(dir, { recursive: true });
  const db = new Database(join(dir, "statev2.sqlite"));
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE peer_environment_links(environment_id TEXT PRIMARY KEY,urls_json TEXT, linked_at TEXT,expires_at TEXT,last_error TEXT,fenced INTEGER)",
    );
    const name = "studio.acorn",
      origin = "https://t3code.studio.acorn.lazurio.io";
    const link = {
      peerEnvironmentId: "peer-1",
      linkedAt: "2026-01-01T00:00:00Z",
      expiresAt: "2099-01-01T00:00:00Z",
    };
    const reset = () =>
      db.run(
        "INSERT OR REPLACE INTO peer_environment_links VALUES(?,?,?,?,NULL,1)",
        [
          link.peerEnvironmentId,
          JSON.stringify([origin]),
          link.linkedAt,
          link.expiresAt,
        ],
      );
    const host = {
      context: async () => ({
        machine: {
          ...bindings.personal,
          accessService: { origin: "http://host.tailnet.example.invalid:8444" },
        },
        generation: null,
        folder: "unused",
        lockDirectory: "unused",
      }),
      targets: async () => ({
        kind: "answered" as const,
        targets: [
          {
            environment: name,
            user: "example",
            host: "studio.tailnet.example.invalid",
            hostKeys: [],
            validUntil: link.expiresAt,
          },
        ],
      }),
      linked: async () => link,
      active: (url: string, record: typeof link) =>
        activeT3Link(home, url, record),
      probe: async () => link.peerEnvironmentId,
    };
    const args = ["organization", "target", "Acorn", "--json"];
    reset();
    const changes = db.query("PRAGMA data_version").get();
    expect((await runOrganizationRoute(args, host)).stdout).toBe(
      '{"environmentId":"peer-1"}',
    );
    expect(db.query("PRAGMA data_version").get()).toEqual(changes);
    const day = 86400000;
    const start = Date.now() - day * 40;
    const stamp = (n: number) => new Date(start + n * day).toISOString();
    const recorded = { ...link, linkedAt: stamp(0), expiresAt: stamp(30) };
    const renewal = { ...host, linked: async () => recorded };
    const renew = (days: number) =>
      db.run("UPDATE peer_environment_links SET linked_at=?,expires_at=?", [
        recorded.linkedAt,
        stamp(days),
      ]);
    renew(30);
    expect((await runOrganizationRoute(args, renewal)).code).toBe(1);
    renew(50);
    expect(
      (
        await runOrganizationRoute(args, {
          ...renewal,
          probe: async () => {
            renew(70);
            return "peer-1";
          },
        })
      ).stdout,
    ).toBe('{"environmentId":"peer-1"}');
    expect(
      (
        await runOrganizationRoute(args, {
          ...renewal,
          probe: async () => {
            renew(60);
            return "peer-1";
          },
        })
      ).code,
    ).toBe(1);
    for (const sql of [
      "DELETE FROM peer_environment_links",
      "UPDATE peer_environment_links SET linked_at='2026-02-01T00:00:00Z'",
      "UPDATE peer_environment_links SET expires_at='2098-01-01T00:00:00Z'",
      "UPDATE peer_environment_links SET fenced=0",
      "UPDATE peer_environment_links SET urls_json='[]'",
      "UPDATE peer_environment_links SET last_error='unrelated private sentinel'",
    ]) {
      reset();
      const answer = await runOrganizationRoute(args, {
        ...host,
        probe: async () => {
          db.exec(sql);
          return link.peerEnvironmentId;
        },
      });
      expect(answer).toEqual({ code: 1, stdout: "", stderr: "unavailable" });
    }
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
});

test("an assigned pinned handover selects only the requested peer and never replaces an access service answer", async () => {
  const personal = bindings.personalAssigned;
  const example = personal.relationships?.peers.find(
    (peer) => peer.access === "assigned",
  );
  if (!example?.ssh) throw new Error("fixture");
  const peer = {
    ...example,
    environment: "studio.acorn",
    organization: "old",
    ssh: example.ssh,
  };
  const other = {
    ...peer,
    environment: "second.acorn",
    name: "second",
    ssh: { ...peer.ssh, host: "second.example.invalid" },
  };
  const machine = {
    ...personal,
    relationships: { zone: "personal" as const, peers: [peer, other] },
  };
  const seen: string[] = [];
  const host = {
    context: async () => ({
      machine,
      generation: null,
      authSourced: false,
      folder: "unused",
      lockDirectory: "unused",
    }),
    targets: async () => ({ kind: "unreachable" as const }),
    linked: async (name: string) => {
      seen.push(name);
      return {
        peerEnvironmentId: "peer-1",
        linkedAt: "2026-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
      };
    },
    active: async () => Date.parse("2099-01-01T00:00:00Z"),
    probe: async () => "peer-1",
  };
  const args = [
    "organization",
    "target",
    "Acorn",
    "--environment",
    "studio.acorn",
    "--json",
  ];
  expect((await runOrganizationRoute(args.slice(0, 3), host)).code).toBe(1);
  expect(await runOrganizationRoute(args, host)).toEqual({
    code: 0,
    stdout: '{"environmentId":"peer-1"}',
    stderr: "",
  });
  expect(seen).toEqual(["studio.acorn", "studio.acorn"]);
  const place = await host.context();
  for (const bad of [
    { ...place, authSourced: true },
    {
      ...place,
      machine: {
        ...machine,
        accessService: { origin: "http://host.tailnet.example.invalid:8444" },
      },
    },
    ...[
      [other],
      [peer, peer],
      [{ ...peer, https: ["t3code.second.acorn.lazurio.io"] }],
      [{ ...peer, ssh: { ...peer.ssh, hostKeys: [] } }],
      [{ ...peer, ssh: { ...peer.ssh, direction: "inbound" as const } }],
    ].map((peers) => ({
      ...place,
      machine: {
        ...machine,
        relationships: { ...machine.relationships, peers },
      },
    })),
  ]) {
    expect(
      (await runOrganizationRoute(args, { ...host, context: async () => bad }))
        .code,
    ).toBe(1);
  }
  expect(seen).toHaveLength(2);
  let reads = 0;
  expect(
    (
      await runOrganizationRoute(args, {
        ...host,
        context: async () =>
          ++reads === 1
            ? place
            : { ...place, machine: { ...machine, contextDigest: "changed" } },
      })
    ).code,
  ).toBe(1);
});
