import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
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
    active: async () => true,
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
    { active: async () => false },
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
  expect(
    await probeEnvironment(origin, async (url, options) => {
      expect(url).toBe(`${origin}/.well-known/t3/environment`);
      expect(options).toMatchObject({
        method: "GET",
        redirect: "error",
        credentials: "omit",
      });
      expect(options.headers).toBeUndefined();
      return Response.json({ environmentId: "peer-1" });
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

test("target checks only the matching fenced T3 row, including replacement during discovery", async () => {
  const home = await mkdtemp(join(tmpdir(), "link-"));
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
