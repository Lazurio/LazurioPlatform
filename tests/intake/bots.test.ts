import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botsAddress, botsDoor, type WorkView } from "../../src/intake/bots";

// The intake's side of handing work to Lazurio Bots (lazurio/work.md in
// Lazurio/lazurio-bots), against a server that answers as the contract says,
// and as it must not.

type Answer = { status?: number; body: unknown };
const servers: Array<{ stop(force?: boolean): unknown }> = [];
const folders: string[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

const view = (more: Partial<WorkView> = {}): WorkView => ({
  id: "gh:review:acme/app#7@abc",
  run: "r1",
  state: "running",
  createdAt: 1_000,
  startedAt: 2_000,
  ...more,
});

function start(answers: Record<string, Answer | (() => Answer)> = {}) {
  const asked: Array<{ call: string; body: unknown }> = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const call = `${request.method} ${pathname.replace("/api/lazurio/work", "") || "/"}`;
      asked.push({
        call,
        body: request.method === "GET" ? null : await request.json(),
      });
      const wanted =
        answers[call] ??
        {
          "GET /": { body: { contract: 1, startedAt: 1 } },
          "PUT /github": {
            body: { bot: { id: "b1", name: "Reviewer" }, paused: false },
          },
          "GET /github": { body: { work: [] } },
        }[call];
      const { status = 200, body } = (typeof wanted === "function"
        ? wanted()
        : wanted) ?? { status: 404, body: {} };
      return typeof body === "string"
        ? new Response(body, { status })
        : Response.json(body, { status });
    },
  });
  servers.push(server);
  const bots = botsDoor({
    source: "github",
    address: async () => server.url.origin,
  });
  return { asked, bots, server };
}
const source = { bot: "Reviewer", instructions: "Review.", maxPending: 6 };
const work = {
  id: "gh:review:acme/app#7@abc",
  event: "github.review",
  payload: { number: 7 },
};

test("a poll opens the source, reads its work and hands new work over", async () => {
  const { bots, asked } = start({
    "GET /github": { body: { work: [view({ run: "r0", id: "older" })] } },
    "POST /github": {
      status: 201,
      body: { duplicate: false, work: view({ state: "queued" }) },
    },
  });
  expect(await bots.work.open(source)).toEqual({
    bot: { id: "b1", name: "Reviewer" },
  });
  expect(await bots.work.take(work)).toEqual({ run: "r1", duplicate: false });
  expect(asked).toEqual([
    { call: "GET /", body: null },
    { call: "PUT /github", body: source },
    { call: "GET /github", body: null },
    { call: "POST /github", body: work },
  ]);
  // Known at once, before the next reading.
  expect(
    bots.runs().map((run) => [run.id, run.deliveryId, run.status]),
  ).toEqual([
    ["r0", "older", "running"],
    ["r1", work.id, "queued"],
  ]);
});

describe("how work stands", () => {
  test.each([
    [view({ state: "queued" }), "queued", false],
    [view({ state: "running", waitsFor: "team" }), "running", "live"],
    [view({ state: "waiting", waitsFor: "person" }), "waiting", "asked"],
    [view({ state: "held", waitsFor: "team" }), "completed", "live"],
    [view({ state: "held", waitsFor: "person" }), "completed", "asked"],
    [view({ state: "ended", outcome: "completed" }), "completed", false],
    [view({ state: "ended", outcome: "failed" }), "failed", false],
    [view({ state: "ended", outcome: "cancelled" }), "cancelled", false],
  ] as const)(
    "is read as the intake's rules know it: %#",
    async (given, status, live) => {
      const { bots } = start({ "GET /github": { body: { work: [given] } } });
      await bots.work.open(source);
      expect(bots.runState("r1")?.status).toBe(status);
      expect(bots.workLive("r1")).toBe(live);
      expect(bots.runState("unknown")).toBeNull();
    },
  );

  test("is stopped by its own id, and is no earlier over than the next reading says", async () => {
    let state: Partial<WorkView> = { progressAt: 5_000 };
    const { bots, asked } = start({
      "GET /github": () => ({ body: { work: [view(state)] } }),
      "POST /github/stop": {
        body: { work: view({ state: "ended", outcome: "cancelled" }) },
      },
    });
    await bots.work.open(source);
    expect(bots.progressAt("r1")).toBe(5_000);
    await bots.cancelRun("r1", "no sign of progress");
    await bots.cancelRun("unknown", "nothing");
    expect(asked.filter(({ call }) => call.startsWith("POST"))).toEqual([
      {
        call: "POST /github/stop",
        body: { id: work.id, reason: "no sign of progress" },
      },
    ]);
    expect(bots.runState("r1")?.status).toBe("running");
    state = { state: "ended", outcome: "cancelled" };
    await bots.work.open(source);
    expect(bots.runState("r1")?.status).toBe("cancelled");
  });
});

describe("what Bots refuses, and what is no answer of it", () => {
  test.each([
    ["paused", 409, "paused"],
    ["full", 429, "full"],
    ["changed", 409, "changed"],
    ["busy", 503, "busy"],
    ["something-new", 400, "failed"],
  ])("%s is told apart", async (code, status, known) => {
    const { bots } = start({
      "POST /github": { status, body: { error: "the reason", code } },
    });
    await bots.work.open(source);
    await expect(bots.work.take(work)).rejects.toMatchObject({
      code: known,
      message: "the reason",
    });
  });

  test("nothing is handed over while the bot's AI is signed out, where Bots knows it", async () => {
    const asked = async (ai?: string) => {
      const { bots, asked } = start({
        "PUT /github": {
          body: { bot: { id: "b1", name: "Reviewer" }, paused: false, ai },
        },
        "POST /github": { body: { duplicate: false, work: view() } },
      });
      await bots.work.open(source);
      const taken = await bots.work.take(work).catch((error) => error.code);
      return [
        bots.aiReady(),
        taken,
        asked.some(({ call }) => call === "POST /github"),
      ];
    };
    const handed = { run: "r1", duplicate: false };
    expect(await asked("signed-out")).toEqual([false, "signed-out", false]);
    expect(await asked("ready")).toEqual([true, handed, true]);
    for (const unknown of [undefined, "something-new"])
      expect(await asked(unknown)).toEqual([undefined, handed, true]);
  });

  test("work counts as handed over only with the work in the answer", async () => {
    for (const body of [{ duplicate: false, work: null }, {}, [], null]) {
      const { bots } = start({ "POST /github": { status: 201, body } });
      await bots.work.open(source);
      await expect(bots.work.take(work)).rejects.toMatchObject({
        code: "failed",
      });
      expect(bots.runs()).toEqual([]);
    }
  });

  test("another contract, a page instead of an answer and a server that is down hand nothing over", async () => {
    const newer = start({ "GET /": { body: { contract: 2 } } });
    await expect(newer.bots.work.open(source)).rejects.toMatchObject({
      code: "failed",
      message: expect.stringContaining("contract 2"),
    });
    const page = start({ "GET /": { body: "<html>" } });
    await expect(page.bots.work.open(source)).rejects.toMatchObject({
      code: "unreachable",
    });
    const gone = start();
    await gone.server.stop(true);
    await expect(gone.bots.work.open(source)).rejects.toMatchObject({
      code: "unreachable",
    });
    const off = botsDoor({ source: "github", address: async () => null });
    await expect(off.work.open(source)).rejects.toMatchObject({
      code: "unreachable",
      message: "Lazurio Bots does not run",
    });
  });
});

test("the address is the recorded server's only while that very process answers there", async () => {
  const folder = mkdtempSync(join(tmpdir(), "lazurio-intake-bots-"));
  folders.push(folder);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json({ app: "openmausbot", pid: 42 }),
  });
  servers.push(server);
  expect(await botsAddress(folder)).toBeNull();
  const record = (content: unknown) =>
    writeFileSync(join(folder, "listen-url.json"), JSON.stringify(content));
  record({ url: server.url.origin, pid: 42 });
  expect(await botsAddress(folder)).toBe(server.url.origin);
  for (const wrong of [
    { url: server.url.origin, pid: 43 },
    { url: "http://127.0.0.1:1", pid: 42 },
    { url: "nonsense", pid: 42 },
    {},
  ]) {
    record(wrong);
    expect(await botsAddress(folder)).toBeNull();
  }
});
