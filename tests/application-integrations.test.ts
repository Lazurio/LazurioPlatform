import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applicationOffers,
  createApplicationIntegrations,
  verifiedContext,
} from "../src/integrations/applications";
import {
  directTransport,
  type ExecutorEndpoint,
} from "../src/integrations/executor-client";
import type { ExecutorConnection } from "../src/integrations/model";
import { createIntegrationsRoutes } from "../src/launchpad/integrations-routes";
import { toolsEnvironmentOf } from "../src/tools/overview";
import { accountDocument } from "./fixtures/account-document";
import { integrationsWorld } from "./fixtures/integrations-world";

const orders = {
  organization: "example",
  module: "orders",
  name: "Orders",
  url: "https://orders.example.lazurio.app",
  role: "user",
  mcp: true,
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
});

function fixture() {
  let connections: ExecutorConnection[] = [];
  let readable = true;
  let starts = 0;
  let deletes = 0;
  let pending = false;
  let who = "alena";
  let fail = false;
  const manual = {
    slug: "manual",
    name: "Manual",
    kind: "remote" as const,
    target: orders.url + "/mcp",
    tools: 3,
  };
  const service = createApplicationIntegrations({
    read: async () =>
      readable
        ? { state: "ok", integrations: [manual], connections }
        : { state: "unavailable" },
    probe: async () => true,
    context: async () => ({ subject: context.person.subject, username: who }),
    pending: () => pending,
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
    get writes() {
      return [starts, deletes];
    },
    stop: () => {
      pending = false;
    },
    change: () => {
      who = "bob";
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
    let viewer = "alena";
    let allowed = true;
    let expired = false;
    let calls = 0;
    const executor: ExecutorEndpoint = {
      ...world.executorHost(),
      transport: async (input) => {
        if (input.path !== "/api/executions") return directTransport(input);
        calls++;
        expect(JSON.parse(input.body ?? "{}")).toEqual({
          code:
            'return await tools["' +
            world.executor.integrations[0]?.slug +
            '"]["org"]["default"]["get_app_context"]({});',
        });
        const result = expired
          ? { ok: false, error: { code: "oauth_reauth_required" } }
          : { ok: true, data: { structuredContent: context } };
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
        admits: async () => true,
        applications: async () =>
          applicationOffers("example", {
            ...account(allowed ? [orders] : []),
            operator: { login: viewer, initials: "A", avatar: null },
          }),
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
    const [initial] = await list();
    expect(initial.state).toBe("off");
    const begin = { action: "start", id: initial.id };
    expect((await post({ ...begin, url: other.url })).status).toBe(400);
    const first = await (await post(begin)).json();
    expect(first.kind).toBe("authorize");
    expect((await list())[0].state).toBe("pending");
    expect((await post(begin)).status).toBe(409);
    await send("cancel", { session: first.session });
    await send("oauth/callback?state=state1&code=late");
    expect(world.executor.connections).toHaveLength(0);
    expect((await post(begin)).status).toBe(200);
    await send("oauth/callback?state=state2&error=access_denied");
    expect((await list())[0].state).toBe("off");
    expect((await post(begin)).status).toBe(200);
    viewer = "bob";
    expect(
      (await send("oauth/callback?state=state3&code=changed")).status,
    ).toBe(400);
    expect(world.executor.connections).toHaveLength(0);
    viewer = "alena";
    expect((await post(begin)).status).toBe(200);
    const returned = await send("oauth/callback?state=state4&code=example");
    expect(await returned.text()).toContain("Sign-in finished");
    expect(world.executor.integrations).toHaveLength(1);
    const [active] = await list();
    expect(active.state).toBe("active");
    expect(active.accounts[0].name).toBe("alena");
    expect(calls).toBeGreaterThan(0);
    viewer = "bob";
    allowed = false;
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
    expired = true;
    const [stale] = await list();
    expect(stale.state).toBe("expired");
    const retry = {
      action: "start",
      id: stale.id,
      account: stale.accounts[0].id,
    };
    expect((await post(retry)).status).toBe(200);
    await send("oauth/callback?state=state5&code=renewed");
    expect(world.executor.connections).toHaveLength(1);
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
  } finally {
    await world.executor.stop();
    await rm(folder, { recursive: true, force: true });
  }
});
