import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConnectSessions } from "../src/integrations/connect";
import {
  createHostedTrust,
  parseHostedEntry,
} from "../src/launchpad/hosted-trust";
import { accountDocumentPath } from "../src/shell/account";
import { integrationsWorld } from "./fixtures/integrations-world";

const entry = parseHostedEntry({
  externalOrigin: "https://launchpad.sample.example.lazurio.io",
  authCheckUrl: "https://sample.example.lazurio.io/oauth2/auth",
  authCookieName: "gateway",
  listenPort: 20000,
});
const subject =
  "https://identity.example.test/realm/00000000-0000-0000-0000-000000000001";
const environment = {
  id: "sample.example",
  label: null,
  kind: "work",
  organizations: [],
  assignee: null,
  apps: { apps: `${entry.externalOrigin}/`, chat: null, automate: null },
};

function post(headers: Record<string, string> = {}, method = "POST") {
  return new Request("http://127.0.0.1:20000/api/integrations/example", {
    method,
    headers: {
      host: new URL(entry.externalOrigin).host,
      origin: entry.externalOrigin,
      "sec-fetch-site": "same-origin",
      cookie: "gateway=syntheticSession; unrelated=unrelated",
      ...headers,
    },
  });
}

function setup() {
  const account = {
    schema: "lazurio.account.v1",
    locale: "en",
    operator: { initials: null, login: null, avatar: null },
    identity: { subject },
    environments: [environment],
    organizations: [],
  };
  const state = { admission: 202, relay: 200, account: account as unknown };
  const calls: { url: string; init: RequestInit }[] = [];
  const trust = createHostedTrust(entry, {
    fetcher: async (url, init) => {
      calls.push({ url, init });
      if (url === entry.authCheckUrl)
        return new Response(null, { status: state.admission });
      if (url !== entry.externalOrigin + accountDocumentPath)
        throw new Error("unexpected destination");
      return Response.json(state.account, { status: state.relay });
    },
  });
  return { trust, calls, state, account };
}

test("desktop continuity rechecks the gateway and the account through the same selected session", async () => {
  const { trust, calls, state } = setup();
  expect((await trust.admit(post())).ok).toBe(true);
  const verify = await trust.bindIntegration(post(), subject);
  if (!verify) throw new Error("Missing binding");
  expect(
    await verify(
      post({ cookie: "gateway_1=Session; extra=other; gateway_0=synthetic" }),
    ),
  ).toBe(true);
  expect(calls.map((c) => c.url)).toEqual([
    entry.authCheckUrl,
    entry.authCheckUrl,
    entry.externalOrigin + accountDocumentPath,
    entry.authCheckUrl,
    entry.externalOrigin + accountDocumentPath,
  ]);
  for (const { url, init } of calls.slice(1)) {
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe(url === entry.authCheckUrl ? "manual" : "error");
    expect(new Headers(init.headers).get("cookie")).not.toContain("extra");
    expect(new Headers(init.headers).get("cookie")).not.toContain("unrelated");
  }
  state.admission = 401;
  expect(await verify(post())).toBe(false);
  expect((await trust.admit(post())).ok).toBe(false);
  expect(await trust.bindIntegration(post(), subject)).toBeNull();
});

test("no change of session, issuer, account or Environment survives a return", async () => {
  const { trust, account, state, calls } = setup();
  const verify = await trust.bindIntegration(post(), subject);
  if (!verify) throw new Error("Missing binding");
  expect(
    await trust.bindIntegration(post(), subject.replace("identity.", "other.")),
  ).toBeNull();
  expect(await trust.bindIntegration(post(), "")).toBeNull();
  for (const other of [
    post({ cookie: "gateway=replacement" }),
    post({ cookie: "gateway_0=synthetic; gateway_2=Session" }),
    post({ cookie: "gateway=a; gateway=b" }),
    post({ host: "other.example.test" }),
    post({ origin: "https://other.example.test" }),
    post({ "sec-fetch-site": "cross-site" }),
    post({}, "GET"),
  ])
    expect(await verify(other)).toBe(false);
  for (const other of [
    null,
    {},
    { ...account, identity: { githubId: 42 } },
    {
      ...account,
      identity: { subject: subject.replace("identity.", "other.") },
    },
    { ...account, identity: { subject: subject.replace(/1$/, "2") } },
    { ...account, environments: [] },
    {
      ...account,
      environments: [
        {
          ...environment,
          apps: {
            ...environment.apps,
            apps: "https://other.sample.example.lazurio.io/",
          },
        },
      ],
    },
  ]) {
    state.account = other;
    const forged = post({ "x-auth-request-user": subject });
    expect(await verify(forged)).toBe(false);
    expect(await trust.bindIntegration(forged, subject)).toBeNull();
  }
  expect(
    calls.every((c) => !new Headers(c.init.headers).has("x-auth-request-user")),
  ).toBe(true);
});

test("desktop refuses unavailable or redirected checks even after admission", async () => {
  for (const status of [302, 401, 503]) {
    const { trust, state } = setup();
    const verify = await trust.bindIntegration(post(), subject);
    if (!verify) throw new Error("Missing binding");
    state.relay = status;
    expect(await verify(post())).toBe(false);
    state.relay = 200;
    state.admission = status;
    expect(await verify(post())).toBe(false);
  }
  const offline = createHostedTrust(entry, {
    fetcher: async () => {
      throw new Error("offline");
    },
  });
  expect(await offline.bindIntegration(post(), subject)).toBeNull();
});

test("the connection core withholds delivery on lost admission and rechecks after invalid input", async () => {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "desktop-admission-")),
  );
  const world = await integrationsWorld(parent, { composio: false });
  try {
    const { executor } = world;
    executor.authorizationServer.persistDynamic = true;
    executor.probes.set("https://mcp.linear.app/mcp", { requiresOAuth: true });
    const sessions = createConnectSessions(() => ({
      executor: world.executorHost(),
      composio: async () => null,
      environmentBrowser: null,
    }));
    for (const mode of ["revoked", "rotated", "different-account", "valid"]) {
      const { trust, state, account, calls } = setup();
      const verifyAdmission = await trust.bindIntegration(post(), subject);
      if (!verifyAdmission) throw new Error("Missing binding");
      const attempt = {
        port: 52913,
        signal: new AbortController().signal,
        verifyAdmission,
      };
      const started = await sessions.startDesktopCatalog(
        attempt,
        "linear",
        null,
      );
      if (started.kind !== "authorize" || !("url" in started))
        throw new Error("Missing authorization");
      const binding = {
        session: started.session,
        attempt,
        request:
          mode === "rotated" ? post({ cookie: "gateway=changed" }) : post(),
      };
      const answer = {
        state: new URL(started.url).searchParams.get("state") ?? "",
        code: "synthetic",
      };
      expect(
        await sessions.returned(
          { ...answer, state: "other" },
          undefined,
          binding,
        ),
      ).toBeNull();
      expect(calls).toHaveLength(2);
      if (mode === "revoked") state.admission = 401;
      if (mode === "different-account")
        state.account = {
          ...account,
          identity: { subject: subject.replace(/1$/, "2") },
        };
      const result = await sessions.returned(answer, undefined, binding);
      if (mode === "valid") expect(result?.progress.kind).toBe("connected");
      else {
        expect(result).toBeNull();
        expect(await sessions.poll(started.session)).toEqual({
          kind: "ended",
          reason: "cancelled",
        });
      }
      expect(executor.flows.size).toBe(0);
      expect(
        executor.calls.filter((c) => c.path.startsWith("/api/oauth/callback?"))
          .length,
      ).toBe(mode === "valid" ? 1 : 0);
    }
  } finally {
    world.executor.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
