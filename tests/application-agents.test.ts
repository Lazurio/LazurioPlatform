import { afterEach, expect, test } from "bun:test";
import { applicationObservation } from "../src/integrations/application-access";
import { agentControl, agentState } from "../src/launchpad/application-agents";
import { createIntegrationsRoutes } from "../src/launchpad/integrations-routes";
import { messages } from "../src/launchpad/messages";
import { toolsEnvironmentOf } from "../src/tools/overview";
import { FakeNode } from "./fixtures/fake-dialog-dom";

const origin = "https://deals.example.lazurio.app";
const other = "https://deals.other-example.lazurio.app";
const verified = {
  origin,
  state: "on",
  isolated: true,
  accountVerified: true,
  role: "user",
  contextVerified: true,
};
test("an isolated Application needs its own verified account, role and live context", () => {
  expect(agentState(verified, origin)).toBe("on");
  for (const field of Object.keys(verified))
    expect(agentState({ ...verified, [field]: null }, origin)).toBe("unknown");
  for (const answer of [
    null,
    { admits: true },
    { kind: "connected" },
    { ...verified, origin: other },
    { ...verified, role: "owner" },
    { state: "off", origin },
  ])
    expect(agentState(answer, origin)).toBe("unknown");
  for (const state of ["pending", "expired", "off"] as const)
    expect(agentState({ origin, state, isolated: true }, origin)).toBe(state);
});

test("current Executor readings cannot prove independent access or revocation", () => {
  const server = {
    slug: "one",
    name: "Deals",
    target: `${origin}/mcp`,
    kind: "remote" as const,
    tools: 4,
  };
  const connection = {
    id: "org/one/default",
    integration: "one",
    label: null,
    state: "connected" as const,
    lasting: true,
  };
  const reading = {
    state: "ok" as const,
    integrations: [server],
    connections: [connection],
  };
  expect(applicationObservation(origin, reading).state).toBe("unknown");
  expect(applicationObservation(other, reading).state).toBe("blocked");
  expect(
    applicationObservation(origin, { ...reading, connections: [] }).state,
  ).toBe("blocked");
  expect(applicationObservation(origin, { state: "unavailable" }).state).toBe(
    "unknown",
  );
});

test("the installed Integration path refuses mutations before any sign-in or removal", async () => {
  const routes = createIntegrationsRoutes({
    folder: ".",
    tools: toolsEnvironmentOf({}, "linux"),
    headers: {},
    seams: () => ({ executor: null, environmentBrowser: null }),
  });
  const url = new URL("https://example.invalid/api/integrations/application");
  const post = (body: unknown) =>
    routes.handle(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      url,
      () => {},
    );
  for (const action of ["begin", "cancel", "disconnect"])
    expect(
      (await post({ action, origin, attempt: crypto.randomUUID() })).status,
    ).toBe(409);
  for (const body of [
    { action: "other", origin },
    { action: "read", origin, attempt: "extra" },
    { action: "cancel", origin, attempt: "wrong" },
  ])
    expect((await post(body)).status).toBe(400);
  expect(
    (await post({ action: "read", origin: "https://example.invalid" })).status,
  ).toBe(400);
  expect(await (await post({ action: "read", origin })).json()).toEqual({
    origin,
    state: "unknown",
  });
});

const original = globalThis.document;
afterEach(() => {
  if (original) globalThis.document = original;
  else Reflect.deleteProperty(globalThis, "document");
});
const tick = () => new Promise((r) => setTimeout(r, 0));
test("lost disconnect reply reads back once, another window and a restart see removal", async () => {
  globalThis.document = {
    createElement: (name: string) =>
      Object.assign(new FakeNode(name), { isConnected: true }),
  } as unknown as Document;
  let value: unknown = verified;
  const actions: string[] = [];
  const mount = () =>
    agentControl({
      origin,
      name: "Deals",
      supported: true,
      team: false,
      copy: messages("en"),
      post: async (_, data) => {
        const { action } = data as { action: string };
        actions.push(action);
        if (action === "disconnect") {
          value = { state: "off", origin, isolated: true };
          throw new Error("lost");
        }
        return { ok: true, value };
      },
    }) as unknown as FakeNode;
  const first = mount(),
    second = mount();
  await tick();
  expect(first.dataset.state).toBe("on");
  first.children[0]?.click();
  first.children[0]?.click();
  await tick();
  expect(first.dataset.state).toBe("off");
  expect(actions).toEqual(["read", "read", "disconnect", "read"]);
  second.dispatch("refresh-agents");
  const restarted = mount();
  await tick();
  expect(second.dataset.state).toBe("off");
  expect(restarted.dataset.state).toBe("off");
  value = { ...verified, state: "expired" };
  second.dispatch("refresh-agents");
  await tick();
  expect(second.children[0]?.attributes.get("aria-checked")).toBe("false");
  expect(second.children[2]).toMatchObject({ hidden: false });
});

test("failed probes allow one retry and a late response cannot restore access", async () => {
  globalThis.document = {
    createElement: (name: string) =>
      Object.assign(new FakeNode(name), { isConnected: true }),
  } as unknown as Document;
  let probes = 0;
  let reads = 0;
  const late = Promise.withResolvers<{ ok: boolean; value: unknown }>();
  const row = agentControl({
    origin,
    name: "Deals",
    supported: true,
    team: false,
    copy: messages("en"),
    probe: async () => ++probes !== 1,
    post: async () => {
      reads++;
      if (reads === 2) return late.promise;
      return {
        ok: true,
        value:
          reads === 1 ? verified : { state: "off", origin, isolated: true },
      };
    },
  }) as unknown as FakeNode;
  await tick();
  expect(row.dataset.state).toBe("unknown");
  expect(reads).toBe(0);
  row.children[2]?.click();
  row.children[2]?.click();
  expect(row.attributes.get("aria-busy")).toBe("true");
  await tick();
  expect(probes).toBe(2);
  expect(row.dataset.state).toBe("on");
  row.dispatch("refresh-agents");
  await tick();
  row.dispatch("refresh-agents");
  await tick();
  expect(row.dataset.state).toBe("off");
  late.resolve({ ok: true, value: verified });
  await tick();
  expect(row.dataset.state).toBe("off");
  expect(reads).toBe(3);
});
