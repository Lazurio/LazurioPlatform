import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applicationOffers,
  createApplicationIntegrations,
  createApplicationWrites,
  verifiedContext,
} from "../src/integrations/applications";
import {
  directTransport,
  type ExecutorEndpoint,
} from "../src/integrations/executor-client";
import type { ExecutorConnection } from "../src/integrations/model";
import { createIntegrationsRoutes } from "../src/launchpad/integrations-routes";
import { pageRoute } from "../src/launchpad/routes";
import { toolsEnvironmentOf } from "../src/tools/overview";
import { accountDocument } from "./fixtures/account-document";
import { integrationsWorld } from "./fixtures/integrations-world";

// Dashboard omits `mcp` when Auth returns null. Keep this entry in the
// exact emitted shape; adding `mcp: true` would hide the activation bug.
const orders = {
  organization: "example",
  module: "orders",
  name: "Orders",
  url: "https://orders.example.lazurio.app",
  role: "user",
};
const other = {
  ...orders,
  module: "returns",
  url: "https://returns.example.lazurio.app",
};
const account = (applications: unknown[]) => accountDocument({ applications });
test("offers use current roles in the owning Organization, independent of Module access or display name", () => {
  const offers = applicationOffers("Example", account([orders, other]));
  expect(offers?.map((x) => x.module)).toEqual(["orders", "returns"]);
  expect(offers?.[0]?.id).not.toEqual(offers?.[1]?.id);
  expect(applicationOffers("different", account([orders]))).toEqual([]);
  expect(applicationOffers("example", account([]))).toEqual([]);
  expect(
    applicationOffers("example", account([{ ...orders, role: "none" }])),
  ).toBeNull();
  expect(applicationOffers("example", account([orders, orders]))).toBeNull();
  expect(applicationOffers("example", null)).toBeNull();
  const changed = {
    ...account([orders]),
    operator: { initials: "B", login: "bob", avatar: null },
  };
  expect(applicationOffers("example", changed)?.[0]?.id).not.toBe(
    offers?.[0]?.id,
  );
});

const context = {
  module: "orders",
  deployment: "production",
  channel: "mcp",
  app_role: "user",
  person: {
    subject: "c65b8c2f-87fd-46a2-a476-211d4d395abc",
    username: "alena",
  },
};
test("a connection requires a live answer for this Application, role and connected person", () => {
  const answer = (data: unknown) => ({
    status: "completed",
    isError: false,
    structured: {
      status: "completed",
      result: { ok: true, data: { structuredContent: data } },
    },
  });
  expect(verifiedContext("orders", answer(context))?.username).toBe("alena");
  for (const patch of [
    { module: "returns" },
    { deployment: "environment" },
    { app_role: "none" },
    { person: null },
    { channel: "webmcp" },
  ])
    expect(
      verifiedContext("orders", answer({ ...context, ...patch })),
    ).toBeNull();
  expect(
    verifiedContext("orders", { ...answer(context), isError: true }),
  ).toBeNull();
  expect(verifiedContext("orders", answer({ reason: "forbidden" }))).toBeNull();

  // The username only labels the account (module-kit's AppPerson allows
  // null). Without a usable one the same subject is still verified.
  const { subject } = context.person;
  const nameless = { ...context, app_role: "admin", person: { subject } };
  for (const username of [null, undefined, "", "Not a username", 7])
    expect(
      verifiedContext(
        "orders",
        answer({ ...nameless, person: { subject, username } }),
      ),
    ).toEqual({ subject, username: null });
  // A missing name relaxes nothing else, and a name never replaces a subject.
  for (const patch of [
    { module: "returns" },
    { deployment: "environment" },
    { channel: "webmcp" },
    { app_role: "none" },
    { app_role: undefined },
    { person: { username: null } },
    { person: { subject: null, username: "alena" } },
    { person: { subject: "alena", username: "alena" } },
    { person: { subject: subject.toUpperCase(), username: null } },
  ])
    expect(
      verifiedContext("orders", answer({ ...nameless, ...patch })),
    ).toBeNull();
  const completed = answer(nameless);
  for (const failed of [
    { ...completed, status: "paused" },
    { ...completed, isError: true },
    { ...completed, structured: { ...completed.structured, status: "failed" } },
    {
      ...completed,
      structured: {
        status: "completed",
        result: { ...completed.structured.result, ok: false },
      },
    },
    {
      ...completed,
      structured: {
        status: "completed",
        result: {
          ok: true,
          data: { isError: true, structuredContent: nameless },
        },
      },
    },
  ])
    expect(verifiedContext("orders", failed)).toBeNull();
});

function fixture(options: { probe?: boolean | null; context?: boolean } = {}) {
  let connections: ExecutorConnection[] = [];
  let readable = true;
  let starts = 0;
  let deletes = 0;
  let pending = false;
  let person: { subject: string; username: string | null } = context.person;
  let fail = false;
  const manual = {
    slug: "manual",
    name: "Manual",
    kind: "remote" as const,
    target: orders.url + "/mcp",
    tools: 3,
  };
  const writing = createApplicationWrites();
  const service = createApplicationIntegrations({
    read: async () =>
      readable
        ? { state: "ok", integrations: [manual], connections }
        : { state: "unavailable" },
    probe: async () => (options.probe === undefined ? true : options.probe),
    context: async () => (options.context === false ? null : person),
    writing,
    matches: async () => true,
    pending: () => (pending ? {} : null),
    start: async (_app, slug) => {
      expect(slug).toBe("manual");
      starts++;
      pending = true;
      return {
        kind: "authorize",
        session: "one",
        url: "https://example.invalid/",
      };
    },
    remove: async (_app, connection) => {
      deletes++;
      if (fail) throw Error();
      connections = connections.filter((c) => c.id !== connection.id);
      throw Error("lost reply");
    },
  });
  return {
    service,
    writing,
    get writes() {
      return [starts, deletes];
    },
    stop: () => {
      pending = false;
    },
    change: (next: Partial<typeof person> = { username: "bob" }) => {
      person = { ...person, ...next };
    },
    fail: () => {
      fail = true;
    },
    unavailable: () => {
      readable = false;
    },
    add: (name: string) => {
      connections.push({
        integration: "manual",
        id: "org/manual/" + name,
        label: name,
        state: "connected",
        lasting: true,
      });
    },
  };
}
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing test fixture");
  return value;
}
const offer = required(applicationOffers("example", account([orders]))?.[0]);
test("the account document without mcp uses the gateway probe, then requires Application context", async () => {
  expect(Object.hasOwn(orders, "mcp")).toBe(false);
  expect(Object.hasOwn(offer, "mcp")).toBe(false);
  for (const [probe, state] of [
    [false, "unsupported"],
    [null, "unknown"],
    [true, "off"],
  ] as const) {
    const f = fixture({ probe, context: false });
    expect((await f.service.list([offer]))[0]?.state).toBe(state);
    expect((await f.service.start(offer)).kind).toBe(
      probe === true ? "authorize" : "blocked",
    );
    f.stop();
    // The gateway admits sign-in even for an Application without MCP.
    // An Executor connection alone must never make that card active.
    f.add("no-mcp");
    const [card] = await f.service.list([offer]);
    expect(card?.state).toBe("unknown");
    expect(card?.accounts[0]?.state).toBe("unknown");
  }
});

test("explicit mcp false stays unsupported and true still permits activation", async () => {
  for (const mcp of [false, true]) {
    const f = fixture();
    const stated = { ...offer, mcp };
    expect((await f.service.list([stated]))[0]?.state).toBe(
      mcp ? "off" : "unsupported",
    );
    expect((await f.service.start(stated)).kind).toBe(
      mcp ? "authorize" : "blocked",
    );
    f.stop();
    f.add("one");
    expect((await f.service.list([stated]))[0]?.state).toBe(
      mcp ? "active" : "unsupported",
    );
  }
});

test("guidance selects by Organization and Module and rechecks the viewer after reading", async () => {
  const f = fixture();
  const document = account([other, orders]);
  const entries = required(applicationOffers("example", document));
  const read = async () => entries;
  const check = (load = read) => f.service.guidance(load, "example", "orders");
  expect(await check()).toEqual({ state: "off", id: offer.id });
  expect(await f.service.guidance(read, "elsewhere", "orders")).toEqual({
    state: "unavailable",
  });
  const changed = required(
    applicationOffers("example", {
      ...document,
      operator: { login: "bob", initials: "B", avatar: null },
    }),
  );
  for (const next of [
    changed,
    [],
    entries.map((item) => ({ ...item, mcp: false })),
  ]) {
    let count = 0;
    expect(await check(async () => (count++ ? next : entries))).toEqual({
      state: "unknown",
    });
  }
  expect(
    await f.service.guidance(async () => null, "example", "orders"),
  ).toEqual({ state: "unknown" });
  f.add("one");
  f.add("two");
  expect(await check()).toEqual({ state: "active" });
  f.unavailable();
  expect(await check()).toEqual({ state: "unknown" });
  expect(f.writes).toEqual([0, 0]);
});

test("a write completed during the final account check invalidates the activation hint", async () => {
  const f = fixture();
  let reads = 0;
  const result = await f.service.guidance(
    async () => {
      if (++reads === 2) await f.service.start(offer);
      return [offer];
    },
    "example",
    "orders",
  );
  expect(f.writes).toEqual([1, 0]);
  expect(result).toEqual({ state: "unknown" });
  expect(
    await f.service.guidance(async () => [offer], "example", "orders"),
  ).toEqual({ state: "pending" });
});

test("a sign-in expiring during the final check cannot leave Chat waiting", async () => {
  const f = fixture();
  await f.service.start(offer);
  let reads = 0;
  const result = await f.service.guidance(
    async () => {
      if (++reads === 2) f.stop();
      return [offer];
    },
    "example",
    "orders",
  );
  expect(result).toEqual({ state: "unknown" });
});

test("overlapping edits keep guidance unknown through a lost write response", async () => {
  const f = fixture();
  const first = Promise.withResolvers<void>();
  const last = Promise.withResolvers<void>();
  const write = f.writing.track(async (done: Promise<void>) => await done);
  const a = write(first.promise);
  const b = write(last.promise);
  const read = () =>
    f.service.guidance(async () => [offer], "example", "orders");
  expect(await read()).toEqual({ state: "unknown" });
  first.reject(new Error("lost reply"));
  await expect(a).rejects.toThrow("lost reply");
  expect(await read()).toEqual({ state: "unknown" });
  last.resolve();
  await b;
  expect(await read()).toEqual({ state: "off", id: offer.id });
});

test("a completed sign-in invalidates guidance even when its pending session is gone", async () => {
  const f = fixture();
  let reads = 0;
  const result = await f.service.guidance(
    async () => {
      if (++reads === 2) {
        f.add("active");
        f.writing.changed();
      }
      return [offer];
    },
    "example",
    "orders",
  );
  expect(result).toEqual({ state: "unknown" });
  expect(
    await f.service.guidance(async () => [offer], "example", "orders"),
  ).toEqual({ state: "active" });
});

test("card links are scoped to the current account and Environment", () => {
  const document = accountDocument({
    identity: { subject: "https://identity.example.test/alena" },
    applications: [orders],
  });
  const select = (origin: string) =>
    applicationOffers("example", document, origin, true)?.[0]?.id;
  const team = select("https://launchpad.vm-01.example.lazurio.io");
  const work = select("https://launchpad.vm-03.example.lazurio.io");
  expect(team).toHaveLength(64);
  expect(work).toHaveLength(64);
  expect(team).not.toBe(work);
  expect(select("https://launchpad.vm-02.example.lazurio.io")).toBeUndefined();
});

test("two windows reuse a manual server and start only one sign-in", async () => {
  const f = fixture();
  await Promise.all([f.service.start(offer), f.service.start(offer)]);
  expect(f.writes).toEqual([1, 0]);
  expect((await f.service.list([offer]))[0]?.state).toBe("pending");
  f.stop();
  expect((await f.service.list([offer]))[0]?.state).toBe("off");
});
test("removal reads back a lost reply and preserves other connections", async () => {
  const f = fixture();
  f.add("first");
  f.add("second");
  const card = required((await f.service.list([offer]))[0]);
  expect(card.state).toBe("active");
  expect(await f.service.remove(offer, required(card.accounts[0]).id)).toBe(
    true,
  );
  expect((await f.service.list([offer]))[0]?.accounts.map((a) => a.id)).toEqual(
    [required(card.accounts[1]).id],
  );
  expect(await f.service.remove(offer, required(card.accounts[0]).id)).toBe(
    false,
  );
  expect(f.writes).toEqual([0, 1]);
});
test("an account without a username is active under its connection's label and stays bound to its subject", async () => {
  const f = fixture();
  f.change({ username: null });
  f.add("one");
  const [card] = await f.service.list([offer]);
  expect(card?.state).toBe("active");
  expect(card?.accounts).toMatchObject([{ state: "active", name: "one" }]);
  const selected = required(card?.accounts[0]?.id);
  // Another account behind the same connection, also without a name.
  f.change({ subject: "0d3f9c52-6a1e-4c0b-9f57-2b8e1d7a4c63" });
  expect(await f.service.remove(offer, selected)).toBe(false);
  expect(f.writes).toEqual([0, 0]);
  const [now] = await f.service.list([offer]);
  expect(await f.service.remove(offer, required(now?.accounts[0]?.id))).toBe(
    true,
  );
  expect(f.writes).toEqual([0, 1]);
});

test("stale confirmations, unverified removal and unavailable reads never claim success", async () => {
  const f = fixture();
  f.add("first");
  const id = required((await f.service.list([offer]))[0]?.accounts[0]).id;
  f.fail();
  expect(await f.service.remove(offer, id)).toBe(false);
  f.change();
  expect(await f.service.remove(offer, id)).toBe(false);
  f.unavailable();
  expect((await f.service.list([offer]))[0]?.state).toBe("unknown");
  expect(await f.service.remove(offer, id)).toBe(false);
  expect(f.writes).toEqual([0, 1]);
});

test("hosted OAuth, cancellation, refusal, changed viewer, restart, expiry and local removal", async () => {
  const folder = await mkdtemp(join(tmpdir(), "application-integration-"));
  const world = await integrationsWorld(folder, { composio: false });
  try {
    let onOfferRead: (() => Promise<void>) | undefined;
    let viewer = "alena";
    let allowed = true;
    let expired = false;
    let calls = 0;
    let missing = 1;
    let person: unknown = context.person;
    let unreadable = false;
    const sending = Promise.withResolvers<void>();
    const deliver = Promise.withResolvers<void>();
    const executor: ExecutorEndpoint = {
      ...world.executorHost(),
      transport: async (input) => {
        if (
          input.path.startsWith("/api/oauth/callback?") &&
          input.path.includes("state4")
        ) {
          sending.resolve();
          await deliver.promise;
        }
        if (unreadable && input.path === "/api/integrations/manual")
          return { kind: "failed", reason: "network" };
        if (input.path !== "/api/executions") return directTransport(input);
        calls++;
        expect(JSON.parse(input.body ?? "{}")).toEqual({
          code:
            'return await tools["' +
            world.executor.integrations[0]?.slug +
            '"]["' +
            world.executor.connections[0]?.owner +
            '"]["default"]["get_app_context"]({});',
        });
        const result =
          missing-- > 0
            ? { ok: false, error: { code: "tool_not_found" } }
            : expired
              ? { ok: false, error: { code: "oauth_reauth_required" } }
              : {
                  ok: true,
                  data: { structuredContent: { ...context, person } },
                };
        return {
          kind: "answer",
          status: 200,
          type: "application/json",
          text: JSON.stringify({
            status: "completed",
            isError: false,
            structured: { status: "completed", result },
          }),
        };
      },
    };
    const create = () =>
      createIntegrationsRoutes({
        folder,
        headers: {},
        tools: toolsEnvironmentOf(
          { HOME: world.home, PATH: world.path },
          process.platform,
        ),
        seams: () => ({
          executor,
          environmentBrowser: null,
          oauthCallback:
            "https://launchpad.example.lazurio.io/api/integrations/oauth/callback",
        }),
        team: true,
        admits: async () => true,
        applications: async () => {
          await onOfferRead?.();
          return applicationOffers("example", {
            ...account(allowed ? [orders] : []),
            operator: { login: viewer, initials: "A", avatar: null },
          });
        },
      });
    let routes = create();
    const send = async (path: string, body?: unknown) => {
      const url = new URL(
        "https://launchpad.example.lazurio.io/api/integrations/" + path,
      );
      return routes.handle(
        new Request(
          url,
          body
            ? {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              }
            : {},
        ),
        url,
        () => {},
      );
    };
    const post = (body: unknown) => send("applications", body);
    const list = async () =>
      (await (await post({ action: "list" })).json()).applications;
    expect((await (await post({ action: "list" })).json()).team).toBe(true);
    const guidance = () =>
      routes.guidance(
        new Request("https://example.test/"),
        "example",
        "orders",
        "https://launchpad.example.lazurio.io",
      );
    const [initial] = await list();
    const hint = await guidance();
    expect(hint).toEqual({
      state: "off",
      link: `https://launchpad.example.lazurio.io/integrations/app/${initial.id}`,
    });
    expect(pageRoute(new URL(required(hint.link)).pathname)).toEqual({
      view: "integrations",
      tab: "all",
      app: initial.id,
    });
    expect(initial.state).toBe("off");
    const begin = { action: "start", id: initial.id };
    expect((await post({ ...begin, url: other.url })).status).toBe(400);
    expect((await post({ ...begin, return: "page" })).status).toBe(400);
    const manual = {
      slug: "manual",
      name: "Manual",
      kind: "mcp" as const,
      auth: "none" as const,
      tools: 1,
      transport: "remote" as const,
      endpoint: orders.url + "/mcp",
    };
    world.executor.integrations.push(manual, {
      ...manual,
      slug: "query",
      auth: "oauth2",
      endpoint: manual.endpoint + "?profile=test",
    });
    unreadable = true;
    expect((await list())[0].state).toBe("unknown");
    expect((await post(begin)).status).toBe(409);
    unreadable = false;
    world.executor.authorizationServer.refusesRegistration = true;
    world.executor.authorizationServer.refusalMessage =
      "Dynamic Client Registration endpoint returned status 403 — Forbidden";
    expect(await (await post(begin)).json()).toEqual({
      kind: "blocked",
      reason: "registration-refused",
      provider: { status: 403 },
    });
    world.executor.authorizationServer.refusesRegistration = false;
    expect(world.executor.integrations.map((x) => x.slug)).toEqual([
      "manual",
      "query",
      expect.stringMatching(/^app_[0-9a-f]{20}$/),
    ]);
    world.executor.integrations.splice(0, 2);
    // A step page learns under which app its sign-in returns.
    const first = await (await post({ ...begin, return: "step" })).json();
    expect(first.kind).toBe("authorize");
    expect(first.app).toBe(world.executor.integrations[0]?.slug);
    expect((await list())[0]).toMatchObject({
      state: "pending",
      session: first.session,
    });
    viewer = "bob";
    const [otherViewer] = await list();
    expect(otherViewer.state).toBe("pending");
    expect(await guidance()).toEqual({ state: "pending" });
    expect(otherViewer.session).toBeUndefined();
    viewer = "alena";
    expect(
      (
        await send("custom/reconnect", {
          id: world.executor.integrations[0]?.slug,
        })
      ).status,
    ).toBe(409);
    expect((await post(begin)).status).toBe(409);
    await send("cancel", { session: first.session });
    await send("oauth/callback?state=state1&code=late");
    expect(world.executor.connections).toHaveLength(0);
    expect((await post(begin)).status).toBe(200);
    const denial = await (
      await send("oauth/callback?state=state2&error=access_denied")
    ).text();
    expect(denial).toContain(orders.name);
    expect(denial).not.toContain("app_");
    expect((await list())[0].state).toBe("off");
    expect((await post(begin)).status).toBe(200);
    viewer = "bob";
    expect(
      (await send("oauth/callback?state=state3&code=changed")).status,
    ).toBe(400);
    expect(world.executor.connections).toHaveLength(0);
    viewer = "alena";
    const { session } = await (await post(begin)).json();
    const returning = send("oauth/callback?state=state4&code=example");
    await sending.promise;
    expect(await (await send("cancel", { session })).json()).toEqual({
      kind: "pending",
    });
    deliver.resolve();
    const returned = await returning;
    expect(await returned.text()).toContain("Sign-in finished");
    expect(world.executor.integrations).toHaveLength(1);
    const [active] = await list();
    expect(active.state).toBe("active");
    expect(active.accounts[0].name).toBe("alena");
    expect(calls).toBe(2);
    expect(
      world.executor.calls
        .filter((call) => call.path.endsWith("/refresh"))
        .map((call) => call.path),
    ).toEqual([
      "/api/connections/org/" +
        world.executor.integrations[0]?.slug +
        "/default/refresh",
    ]);
    missing = 3;
    expect((await list())[0].state).toBe("unknown");
    expect(calls).toBe(4);
    expect(await guidance()).toEqual({ state: "unknown" });
    expect(
      world.executor.calls.filter((call) => call.path.endsWith("/refresh")),
    ).toHaveLength(2);
    missing = 0;
    expect(await guidance()).toEqual({ state: "active" });
    // An answer without a username still verifies the account, shown by its
    // connection's label in Executor. One without a subject does not.
    person = { ...context.person, username: null };
    expect((await list())[0]).toMatchObject({
      state: "active",
      accounts: [{ state: "active", name: "person@example.test" }],
    });
    expect(await guidance()).toEqual({ state: "active" });
    person = { subject: null, username: "alena" };
    expect((await list())[0]).toMatchObject({
      state: "unknown",
      accounts: [{ state: "unknown", name: "person@example.test" }],
    });
    expect(await guidance()).toEqual({ state: "unknown" });
    person = context.person;
    viewer = "bob";
    allowed = false;
    expect(await guidance()).toEqual({ state: "unavailable" });
    expect(await list()).toEqual([]);
    expect(world.executor.connections).toHaveLength(1);
    allowed = true;
    const remove = {
      action: "remove",
      id: active.id,
      account: active.accounts[0].id,
      confirm: true,
    };
    expect((await post(remove)).status).toBe(409);
    routes = create();
    required(world.executor.connections[0]).owner = "user";
    expired = true;
    const [stale] = await list();
    expect(stale.state).toBe("expired");
    expect(await guidance()).toEqual({
      state: "expired",
      link: `https://launchpad.example.lazurio.io/integrations/app/${stale.id}`,
    });
    const retry = {
      action: "start",
      id: stale.id,
      account: stale.accounts[0].id,
    };
    expect((await post(retry)).status).toBe(200);
    await send("oauth/callback?state=state5&code=renewed");
    expect(world.executor.connections).toHaveLength(1);
    expect(world.executor.connections[0]?.owner).toBe("user");
    expired = false;
    const [shared] = await list();
    expect(shared.accounts[0].name).toBe("alena");
    expect(
      (await post({ ...remove, id: shared.id, account: shared.accounts[0].id }))
        .status,
    ).toBe(200);
    routes = create();
    expect((await list())[0].state).toBe("off");
    expect(world.executor.connections).toHaveLength(0);
    expect(world.executor.integrations).toHaveLength(1);
    const [next] = await list();
    const another = await (await post({ action: "start", id: next.id })).json();
    expect(another.kind).toBe("authorize");
    const previous = routes;
    routes = create();
    expect((await send("oauth/callback?state=state6&code=late")).status).toBe(
      400,
    );
    expect(world.executor.connections).toHaveLength(0);
    routes = previous;
    await send("cancel", { session: another.session });
    // The Custom tab can remove the same server between inspection and
    // the final offer check, including when it has no connection yet.
    let reads = 0;
    onOfferRead = async () => {
      if (++reads !== 2) return;
      const id = required(world.executor.integrations[0]).slug;
      expect((await send("custom/remove", { id, confirm: true })).status).toBe(
        200,
      );
    };
    expect(await guidance()).toEqual({ state: "unknown" });
    expect(world.executor.integrations).toHaveLength(0);
    expect(next.id).not.toBe(initial.id);
    expect(await guidance()).toEqual({
      state: "off",
      link: `https://launchpad.example.lazurio.io/integrations/app/${next.id}`,
    });
  } finally {
    await world.executor.stop();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a viewer without a GitHub login is identified by the account, never by the display label", () => {
  const named = {
    ...account([orders]),
    operator: { initials: "A", login: null, avatar: null },
  };
  expect(applicationOffers("example", named)).toBeNull();
  const first = applicationOffers("example", {
    ...named,
    identity: { subject: "https://identity.example.test/a" },
  });
  const second = applicationOffers("example", {
    ...named,
    identity: { subject: "https://identity.example.test/b" },
  });
  expect(first?.length).toBe(1);
  expect(first?.[0]?.id).not.toEqual(second?.[0]?.id);
  const exampleOrg = { ...orders, organization: "example-org" };
  expect(
    applicationOffers("Example_Org", {
      ...named,
      identity: { githubId: 42 },
      organizations: [
        ...named.organizations,
        { ...named.organizations[0], slug: "example-org" },
      ],
      applications: [exampleOrg],
    })?.[0]?.module,
  ).toBe("orders");
});
