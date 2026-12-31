import { afterEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AppSignIn,
  appReturnClaimMs,
  createAppReturns,
} from "../src/launchpad/app-return";
import { browserSignInText } from "../src/launchpad/integrations-view";
import {
  appCarriesSignIns,
  lazurioAppTokens,
} from "../src/launchpad/lazurio-app";
import { messages } from "../src/launchpad/messages";
import {
  captureConsole,
  filesContaining,
  integrationsWorld,
  worldLaunchpad,
} from "./fixtures/integrations-world";

// A direct sign-in Lazurio App carries (#1633): the page gets a handle and an
// address the app takes over, never the authorization URL or the answer; the
// service returns to the app's port and the app delivers the answer once, from
// the session the sign-in began in.

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const subject = "https://auth.example.test/realms/one/person";
const port = 52913;
const callback = `http://localhost:${port}/api/oauth/callback`;
const linear = "https://mcp.linear.app/mcp";
const custom = {
  type: "http",
  name: "Sample",
  url: "https://sample.example.test/mcp",
  headers: [],
};

async function setup(bound = true) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "app-return-")));
  cleanups.push(() => rm(parent, { recursive: true, force: true }));
  const world = await integrationsWorld(parent, { composio: false });
  const { executor } = world;
  cleanups.push(() => executor.stop());
  executor.authorizationServer.persistDynamic = true;
  for (const endpoint of [linear, custom.url])
    executor.probes.set(endpoint, { requiresOAuth: true });
  const state = { admitted: true, opened: [] as string[] };
  const app = await worldLaunchpad(parent, world, {
    seams: {
      oauthCallback:
        "https://entry.example.test/api/integrations/oauth/callback",
      environmentBrowser: async (url) => {
        state.opened.push(url);
        return null;
      },
      bindAppReturn: bound
        ? async (_request, who) =>
            who === subject ? async () => state.admitted : null
        : null,
    },
  });
  cleanups.push(() => app.close());
  const post = async (path: string, body: unknown) => {
    const answer = await app.post(`/api/integrations${path}`, body);
    return {
      status: answer.status,
      value: (await answer.json()) as Record<string, unknown>,
    };
  };
  const settled = async (session: unknown) => {
    for (let tries = 0; tries < 60; tries += 1) {
      const { value } = await post("/poll", { session });
      if (value.kind !== "pending") return value;
      await Bun.sleep(50);
    }
    throw new Error("still pending");
  };
  const delivered = () =>
    executor.calls.filter((call) =>
      call.path.startsWith("/api/oauth/callback?"),
    ).length;
  return { parent, executor, app, state, post, settled, delivered };
}

for (const kind of ["catalog", "custom", "reconnect"] as const)
  test(`the app carries a ${kind} sign-in and the page learns only how it went`, async () => {
    const { parent, executor, state, post, settled, delivered } = await setup();
    const console = captureConsole();
    try {
      if (kind === "reconnect")
        await post("/cancel", {
          session: (await post("/custom/add", custom)).value.session,
        });
      const before = executor.calls.length;
      const { value: page } =
        kind === "catalog"
          ? await post("/connect", { app: "linear", browser: "app" })
          : kind === "custom"
            ? await post("/custom/add", { ...custom, browser: "app" })
            : await post("/custom/reconnect", { id: "sample", browser: "app" });
      expect(page).toEqual({
        kind: "authorize",
        session: expect.stringMatching(/^[0-9a-f]{32}$/),
        app: kind === "catalog" ? "linear" : "sample",
        handOver: `/api/integrations/app-return?session=${page.session}`,
      });
      // Nothing begins before the app takes it over.
      expect(
        executor.calls
          .slice(before)
          .filter((call) => call.path === "/api/oauth/start"),
      ).toEqual([]);
      expect((await post("/poll", { session: page.session })).value).toEqual({
        kind: "pending",
      });

      const { value: opened } = await post("/app-return/start", {
        session: page.session,
        port,
        subject,
      });
      const query = new URL(opened.url as string).searchParams;
      expect(query.get("redirect_uri")).toBe(callback);
      expect(query.get("state")).toBe(opened.state as string);
      // Once: a second start is another app's or a repeated one.
      expect(
        (
          await post("/app-return/start", {
            session: page.session,
            port,
            subject,
          })
        ).status,
      ).toBe(409);

      // An answer of another sign-in leaves this one waiting.
      expect(
        (
          await post("/app-return/finish", {
            session: page.session,
            answer: { state: "other", code: "codeCanary0002" },
          })
        ).status,
      ).toBe(409);
      expect(delivered()).toBe(0);
      const answer = { state: opened.state, code: "codeCanary0002" };
      expect(
        (await post("/app-return/finish", { session: page.session, answer }))
          .value,
      ).toMatchObject({ kind: "connected" });
      expect(await settled(page.session)).toMatchObject({ kind: "connected" });
      expect(
        (await post("/app-return/finish", { session: page.session, answer }))
          .status,
      ).toBe(409);
      expect(delivered()).toBe(1);
      expect(state.opened).toEqual([]);
      expect(console.text()).not.toContain("codeCanary0002");
      expect(await filesContaining(parent, "codeCanary0002")).toEqual([]);
    } finally {
      console.restore();
    }
  });

test("another account, a lost admission and a cancel never reach Executor's callback", async () => {
  const { state, post, settled, delivered } = await setup();
  const begin = async () =>
    (await post("/connect", { app: "linear", browser: "app" })).value.session;

  const stranger = await begin();
  expect(
    (
      await post("/app-return/start", {
        session: stranger,
        port,
        subject: `${subject}-other`,
      })
    ).status,
  ).toBe(409);
  expect(await settled(stranger)).toEqual({ kind: "ended", reason: "failed" });

  const lost = await begin();
  const first = (
    await post("/app-return/start", { session: lost, port, subject })
  ).value;
  state.admitted = false;
  expect(
    (
      await post("/app-return/finish", {
        session: lost,
        answer: { state: first.state, code: "code" },
      })
    ).status,
  ).toBe(409);
  expect(await settled(lost)).toEqual({ kind: "ended", reason: "cancelled" });
  state.admitted = true;

  const given = await begin();
  const second = (
    await post("/app-return/start", { session: given, port, subject })
  ).value;
  expect((await post("/cancel", { session: given })).value).toEqual({
    kind: "cancelled",
  });
  expect(
    (
      await post("/app-return/finish", {
        session: given,
        answer: { state: second.state, code: "code" },
      })
    ).status,
  ).toBe(409);
  expect(delivered()).toBe(0);
});

test("a new server whose sign-in cannot start is not left half-saved", async () => {
  const { executor, post, settled } = await setup();
  const { value } = await post("/custom/add", { ...custom, browser: "app" });
  executor.authorizationServer.refusesRegistration = true;
  expect(
    (await post("/app-return/start", { session: value.session, port, subject }))
      .status,
  ).toBe(409);
  expect(await settled(value.session)).toEqual({
    kind: "ended",
    reason: "failed",
  });
  expect(executor.integrations.map((item) => item.slug)).toEqual([]);
});

test("where no app takes the address over, the sign-in goes on as in any browser", async () => {
  const { executor, app, post, settled } = await setup();
  const { value } = await post("/connect", { app: "linear", browser: "app" });
  const at = (path: unknown) => app.get(path as string, { redirect: "manual" });
  const answer = await at(value.handOver);
  expect(answer.status).toBe(303);
  const target = new URL(answer.headers.get("location") as string);
  expect(target.searchParams.get("redirect_uri")).toBe(
    "https://entry.example.test/api/integrations/oauth/callback",
  );
  // Once: a reload starts no second sign-in, and no app takes this one over.
  expect((await at(value.handOver)).headers.get("location")).toBe(
    "/integrations",
  );
  expect(
    (await post("/app-return/start", { session: value.session, port, subject }))
      .status,
  ).toBe(409);
  expect(
    executor.calls.filter((call) => call.path === "/api/oauth/start"),
  ).toHaveLength(1);
  // The page follows it under the handle it has.
  await app.get(
    `/api/integrations/oauth/callback?state=${target.searchParams.get("state")}&code=code`,
  );
  expect(await settled(value.session)).toMatchObject({ kind: "connected" });

  const unknown = await at(
    `/api/integrations/app-return?session=${"0".repeat(32)}`,
  );
  expect(unknown.headers.get("location")).toBe("/integrations");
});

test("a step page's sign-in goes on in its own tab and comes back to its step", async () => {
  const { app, post } = await setup();
  const { value } = await post("/connect", {
    app: "linear",
    browser: "app",
    return: "step",
  });
  const answer = await app.get(value.handOver as string, {
    redirect: "manual",
  });
  const state = new URL(
    answer.headers.get("location") as string,
  ).searchParams.get("state");
  const back = await app.get(
    `/api/integrations/oauth/callback?state=${state}&code=code`,
    { redirect: "manual" },
  );
  expect(back.headers.get("location")).toBe(
    "/step/connections?at=done%2Flinear",
  );
});

test("without a gateway, and for a server that registers no client, the sign-in goes as before", async () => {
  const local = await setup(false);
  expect(
    (await local.post("/connect", { app: "linear", browser: "app" })).value,
  ).toMatchObject({ kind: "authorize", url: expect.any(String) });
  const { executor, post } = await setup();
  executor.authorizationServer.registration = false;
  const { value } = await post("/connect", { app: "linear", browser: "app" });
  expect(value.handOver).toBeUndefined();
});

test("a sign-in no app took over in time ends by itself, and one cancelled while it starts opens nothing", async () => {
  let clock = 0;
  const cancels: string[] = [];
  const returns = createAppReturns(
    {
      poll: async () => ({ kind: "pending" }),
      cancel: async (id) => {
        cancels.push(id);
        return "cancelled";
      },
      returned: async () => null,
    },
    () => clock,
  );
  const authorize = {
    kind: "authorize",
    session: "a".repeat(32),
    url: "https://auth.example.test/authorize?state=one",
  } as const;
  const elsewhere = async () => authorize;
  const idle: AppSignIn = {
    app: "linear",
    start: async () => authorize,
    elsewhere,
  };
  const late = returns.open(idle, false).session;
  clock = appReturnClaimMs;
  expect(await returns.poll(late)).toEqual({
    kind: "ended",
    reason: "expired",
  });
  expect(await returns.start(late, port, async () => true)).toBeNull();

  let go = () => {};
  const slow = returns.open(
    {
      app: "linear",
      elsewhere,
      start: async () => {
        await new Promise<void>((resolve) => {
          go = resolve;
        });
        return authorize;
      },
    },
    false,
  ).session;
  const starting = returns.start(slow, port, async () => true);
  expect(await returns.cancel(slow)).toBe("cancelled");
  go();
  expect(await starting).toBeNull();
  expect(cancels).toEqual([authorize.session]);
});

test("only an app that says it can is asked to carry a sign-in", () => {
  const app = "Mozilla/5.0 LazurioApp/0.1.17 Chrome/152";
  expect(lazurioAppTokens(app)).toHaveLength(1);
  expect(appCarriesSignIns(app)).toBe(false);
  expect(appCarriesSignIns(`${app} LazurioIntegrationReturn/1`)).toBe(true);
  expect(appCarriesSignIns(`${app} LazurioIntegrationReturn/12`)).toBe(false);
});

test("where the app does not carry a sign-in, the page says what works instead of leaving the person at Tailscale", () => {
  const cs = messages("cs");
  const composio = "https://dashboard.composio.dev/example/~/connect/apps";
  const says = (
    options: Partial<Parameters<typeof browserSignInText>[0]> = {},
  ) =>
    browserSignInText(
      { direct: true, carries: false, composio: null, ...options },
      cs,
    );
  expect(says()).toContain("aktualizujte Lazurio App");
  expect(says({ composio })).toContain("připojit i v Composiu");
  expect(says({ carries: true })).toContain("připojení do sítě Organizace");
  expect(says({ carries: true, setup: "microsoft-localhost" })).toContain(
    "http://localhost/api/oauth/callback",
  );
  expect(says({ direct: false })).toBe(cs.integrationsWaitingInBrowser);
  for (const options of [{}, { composio }, { carries: true }])
    expect(says(options)).not.toMatch(/Tailscale/);
});
