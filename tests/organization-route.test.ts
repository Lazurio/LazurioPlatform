import { expect, test } from "bun:test";
import {
  probeEnvironment,
  runOrganizationRoute,
} from "../src/organizations/route";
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
  const host = {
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
      name === selected.environment
        ? { peerEnvironmentId: "peer-1", expiresAt: validUntil }
        : null,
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
  for (const changed of [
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
