import { afterEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConnectSessions } from "../src/integrations/connect";
import { integrationsWorld } from "./fixtures/integrations-world";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const catalog = "https://mcp.linear.app/mcp";
const custom = {
  type: "http",
  name: "Sample",
  url: "https://sample.example.test/mcp",
  headers: [],
  bearer: null,
} as const;
const callback = "http://localhost:52913/api/oauth/callback";

async function setup() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "desktop-mcp-")));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const world = await integrationsWorld(parent, { composio: false });
  const executor = world.executor;
  cleanups.push(() => executor.stop());
  executor.authorizationServer.loopbackOnly = true;
  executor.authorizationServer.persistDynamic = true;
  for (const endpoint of [catalog, custom.url])
    executor.probes.set(endpoint, { requiresOAuth: true });
  const events: unknown[] = [];
  const controller = new AbortController();
  const attempt = {
    port: 52913,
    signal: controller.signal,
    verifyAdmission: async () => true,
  };
  const sessions = createConnectSessions(() => ({
    executor: world.executorHost(),
    composio: async () => null,
    environmentBrowser: async () => {
      events.push("shared browser");
      return null;
    },
    oauthCallback: "https://entry.example.test/api/integrations/oauth/callback",
    journal: (entry) => events.push(entry),
  }));
  const registrations = () =>
    executor.calls.filter(
      (c) => c.path === "/api/oauth/clients/register-dynamic",
    );
  const delivered = () =>
    executor.calls.filter((c) => c.path.startsWith("/api/oauth/callback?"))
      .length;
  return {
    executor,
    sessions,
    events,
    controller,
    attempt,
    registrations,
    delivered,
  };
}

for (const kind of ["catalog", "custom"]) {
  test(`desktop ${kind} registers and redeems with the same reserved callback`, async () => {
    const { executor, sessions, attempt, events, registrations, delivered } =
      await setup();
    const started =
      kind === "catalog"
        ? await sessions.startDesktopCatalog(attempt, "linear", null)
        : await sessions.addCustom(custom, attempt);
    if (started.kind !== "authorize" || !("url" in started))
      throw new Error("Missing desktop authorization");
    const query = new URL(started.url).searchParams;
    expect(query.get("redirect_uri")).toBe(callback);
    expect(query.get("resource")).toBe(
      kind === "catalog" ? catalog : custom.url,
    );
    expect(registrations()).toHaveLength(1);
    expect(registrations()[0]?.body).toMatchObject({ redirectUri: callback });
    expect(
      executor.calls.find((c) => c.path === "/api/oauth/start")?.body,
    ).toMatchObject({ redirectUri: callback });
    const binding = {
      attempt,
      session: started.session,
      request: new Request("https://entry.example.test/"),
    };
    const answer = {
      state: query.get("state") ?? "",
      code: "syntheticDesktopAnswer",
    };
    expect(await sessions.returned(answer)).toBeNull();
    expect(
      (await sessions.returned(answer, undefined, binding))?.progress.kind,
    ).toBe("connected");
    expect(await sessions.returned(answer, undefined, binding)).toBeNull();
    expect(delivered()).toBe(1);
    expect(events).not.toContain("shared browser");
    expect(JSON.stringify(events)).not.toContain(answer.code);
    expect((await sessions.startDesktopMicrosoft365(attempt)).kind).toBe(
      "blocked",
    );
    if (kind === "custom") {
      const reconnect = await sessions.reconnectCustom("sample", {
        ...attempt,
      });
      expect(reconnect.kind).toBe("authorize");
      if (reconnect.kind === "authorize")
        await sessions.cancel(reconnect.session);
      expect(executor.connections).toHaveLength(1);
    }
  });
}

test("no hosted or shared browser fallback on refusal or metadata-only registration", async () => {
  for (const registration of [true, false]) {
    const { executor, sessions, attempt, events, registrations } =
      await setup();
    Object.assign(executor.authorizationServer, {
      registration,
      refusesRegistration: true,
      metadataDocument: true,
    });
    const result = await sessions.addCustom(custom, attempt);
    expect(result).toMatchObject({
      kind: "blocked",
      reason: registration ? "registration-refused" : "path-unavailable",
    });
    expect(registrations()).toHaveLength(registration ? 1 : 0);
    expect(executor.integrations).toHaveLength(0);
    expect(executor.calls.some((c) => c.path === "/api/oauth/start")).toBe(
      false,
    );
    expect(executor.clients).toHaveLength(0);
    expect(events).not.toContain("shared browser");
  }
});

test("desktop refuses non-OAuth paths, private URL fields and Application endpoints before writing", async () => {
  const { executor, sessions, attempt } = await setup();
  for (const url of [
    catalog,
    "https://module.org.lazurio.app/mcp",
    `${custom.url}?key=private`,
    "https://user@example.test/mcp",
  ]) {
    expect(
      (await sessions.addCustom({ ...custom, url }, { ...attempt })).kind,
    ).toBe("blocked");
  }
  expect(
    (
      await sessions.addCustom(
        { ...custom, bearer: { value: "sample" } },
        { ...attempt },
      )
    ).kind,
  ).toBe("blocked");
  expect(
    (
      await sessions.startDesktopCatalog(
        { ...attempt, port: 0 },
        "linear",
        null,
      )
    ).kind,
  ).toBe("blocked");
  expect(
    (
      await sessions.startDesktopCatalog(
        { ...attempt },
        "linear",
        null,
        "org/other/default",
      )
    ).kind,
  ).toBe("blocked");
  expect(executor.calls.some((c) => c.method === "POST")).toBe(false);
  executor.probes.set(custom.url, { requiresOAuth: false });
  expect((await sessions.addCustom(custom, attempt)).kind).toBe("blocked");
  expect(executor.integrations).toHaveLength(0);
  expect(executor.connections).toHaveLength(0);
});

test("a revoked start or a replaced client cannot expose an authorization URL", async () => {
  for (const revoke of [true, false]) {
    const { executor, controller, sessions, attempt, events } = await setup();
    executor.failures.after = (_, path) => {
      if (path !== "/oauth/start") return;
      if (revoke) controller.abort();
      else
        Object.assign(executor.clients[0] ?? {}, { clientId: "replacement" });
    };
    expect(
      (await sessions.startDesktopCatalog(attempt, "linear", null)).kind,
    ).toBe("blocked");
    expect(executor.calls.some((c) => c.path === "/api/oauth/cancel")).toBe(
      true,
    );
    expect(executor.flows.size).toBe(0);
    expect(events).not.toContain("shared browser");
  }
});

test("delivery checks the original MCP address, discovery, resource and registered client again", async () => {
  for (const field of [
    "endpoint",
    "discovery",
    "clientId",
    "dynamicResource",
    "authorizationUrl",
    "tokenUrl",
    "grant",
    "owner",
  ]) {
    const { executor, sessions, attempt, delivered } = await setup();
    const started = await sessions.addCustom(custom, attempt);
    if (started.kind !== "authorize" || !("url" in started))
      throw new Error("Missing authorization");
    const replacement = "https://other.example.test/mcp";
    const server = executor.integrations[0];
    const client = executor.clients[0];
    if (!server?.config || !client) throw new Error("Missing registration");
    if (field === "endpoint") server.config.endpoint = replacement;
    else if (field === "discovery") server.endpoint = replacement;
    else Object.assign(client, { [field]: replacement });
    const state = new URL(started.url).searchParams.get("state") ?? "";
    expect(
      await sessions.returned({ state, code: "synthetic" }, undefined, {
        session: started.session,
        request: new Request("https://entry.example.test/"),
        attempt,
      }),
    ).toBeNull();
    expect(delivered()).toBe(0);
    expect(executor.flows.size).toBe(0);
  }
});

test("one attempt cannot start two registrations and abort stops a pending return", async () => {
  const { sessions, attempt, controller, executor, delivered, registrations } =
    await setup();
  const first = sessions.startDesktopCatalog(attempt, "linear", null);
  expect((await sessions.addCustom(custom, attempt)).kind).toBe("blocked");
  const started = await first;
  if (started.kind !== "authorize" || !("url" in started))
    throw new Error("Missing authorization");
  expect(registrations()).toHaveLength(1);
  controller.abort();
  const state = new URL(started.url).searchParams.get("state") ?? "";
  expect(
    await sessions.returned({ state, code: "synthetic" }, undefined, {
      session: started.session,
      request: new Request("https://entry.example.test/"),
      attempt,
    }),
  ).toBeNull();
  expect(await sessions.poll(started.session)).toEqual({
    kind: "ended",
    reason: "cancelled",
  });
  expect(delivered()).toBe(0);
  expect(executor.connections).toHaveLength(0);
});

test("an interrupted add leaves a replaced custom server alone", async () => {
  const { executor, sessions, attempt } = await setup();
  executor.authorizationServer.refusesRegistration = true;
  executor.failures.after = (_, path) => {
    if (path === "/oauth/clients/register-dynamic") {
      const config = executor.integrations[0]?.config;
      if (config) config.endpoint = "https://replacement.example.test/mcp";
    }
  };
  expect(await sessions.addCustom(custom, attempt)).toEqual({
    kind: "blocked",
    reason: "added-uncertain",
  });
  expect(executor.calls.some((c) => c.method === "DELETE")).toBe(false);
  expect(executor.integrations).toHaveLength(1);
});
