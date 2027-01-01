import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botsDoor, type WorkView } from "../../src/intake/bots";
import type { GhResult } from "../../src/intake/github/gh";
import { GithubIntake } from "../../src/intake/github/intake";

// One piece of work on a pull request at a time, with the intake's rules, its
// real connection and a server that keeps the contract of Lazurio Bots: work
// that was asked to stop goes on until the server says it has ended.

const folders: string[] = [];
const servers: Array<{ stop(force?: boolean): unknown }> = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

const MINUTE = 60_000;
const user = (login: string, id: number) => ({ login, id, type: "User" });
const ME = user("henry-bot", 1);
const ALICE = user("alice", 2);

function start(options: { comments?: number } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "lazurio-intake-one-"));
  folders.push(folder);
  const world = {
    now: Date.parse("2027-01-01T10:00:00Z"),
    head: "a".repeat(40),
    requested: true,
    assigned: options.comments !== undefined,
    requests: 1,
    /** What the server does with a stop: nothing yet, a fault, or the end. */
    stop: "slow" as "slow" | "fault" | "ends",
  };
  const work: Array<WorkView & { event: string; payload: { kind?: string } }> =
    [];
  const stops: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const body = request.method === "GET" ? {} : await request.json();
      if (pathname === "/api/lazurio/work")
        return Response.json({ contract: 1 });
      if (request.method === "PUT")
        return Response.json({ bot: { id: "b1", name: "Reviewer" } });
      if (request.method === "GET") return Response.json({ work });
      if (pathname.endsWith("/stop")) {
        stops.push(body.reason);
        const known = work.find((one) => one.id === body.id);
        if (world.stop === "fault" || !known)
          return Response.json(
            { error: "the disk is full", code: "failed" },
            { status: 500 },
          );
        if (world.stop === "ends")
          Object.assign(known, { state: "ended", outcome: "cancelled" });
        return Response.json({ work: known });
      }
      const known = work.find((one) => one.id === body.id);
      if (known) return Response.json({ duplicate: true, work: known });
      const taken = {
        ...body,
        run: `r${work.length + 1}`,
        state: "running" as const,
        createdAt: world.now,
        startedAt: world.now,
      };
      work.push(taken);
      return Response.json({ duplicate: false, work: taken }, { status: 201 });
    },
  });
  servers.push(server);
  const at = (minutes: number) =>
    new Date(Date.parse("2027-01-01T09:00:00Z") + minutes * MINUTE)
      .toISOString()
      .replace(".000Z", "Z");
  const gh = async (args: string[]): Promise<GhResult> => {
    const path = args.at(-1) ?? "";
    const ok = (value: unknown) => ({
      ok: true as const,
      stdout: JSON.stringify(value),
    });
    if (path === "user") return ok(ME);
    if (path === "graphql") {
      const query = args.find((arg) => arg.startsWith("q=")) ?? "";
      const found =
        (world.requested && query.includes("review-requested:")) ||
        (world.assigned && query.includes("assignee:"));
      return ok({
        data: {
          search: {
            issueCount: found ? 1 : 0,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: found
              ? [
                  {
                    number: 7,
                    updatedAt: new Date(world.now).toISOString(),
                    repository: { nameWithOwner: "acme/app" },
                  },
                ]
              : [],
          },
        },
      });
    }
    if (path.endsWith("/pulls/7"))
      return ok({
        number: 7,
        html_url: "https://github.test/acme/app/pull/7",
        state: "open",
        user: ALICE,
        head: { sha: world.head },
        assignees: world.assigned ? [ME] : [],
        requested_reviewers: world.requested ? [ME] : [],
      });
    if (path.includes("/issues/7/events"))
      return ok([
        ...(world.assigned
          ? [
              {
                id: 1,
                event: "assigned",
                actor: ME,
                assigner: ALICE,
                assignee: ME,
                created_at: at(0),
              },
            ]
          : []),
        ...(world.requested
          ? Array.from({ length: world.requests }, (_, n) => ({
              id: 10 + n,
              event: "review_requested",
              actor: ALICE,
              requested_reviewer: ME,
              created_at: at(1 + n),
            }))
          : []),
      ]);
    if (path.includes("/issues/7/comments"))
      return ok(
        Array.from({ length: options.comments ?? 0 }, (_, n) => ({
          id: 100 + n,
          user: ALICE,
          body: "/lazurio publish",
          created_at: at(10 + n),
        })),
      );
    if (path.includes("/collaborators/"))
      return ok({ permission: "write", role_name: "write", user: ALICE });
    if (path.includes("/commits/"))
      return ok({ commit: { committer: { date: at(0) } } });
    return ok([]);
  };
  const { work: door, ...runs } = botsDoor({
    source: "github",
    address: async () => server.url.origin,
  });
  const intake = new GithubIntake({
    config: {
      bot: "Reviewer",
      scope: "requested",
      owners: [],
      exclude: [],
      intervalMs: 90_000,
      runMaxMinutes: 60,
    },
    gh,
    file: join(folder, "github-intake.json"),
    work: door,
    ...runs,
    now: () => world.now,
    sleep: async () => {},
    log: () => {},
  });
  return {
    world,
    work,
    stops,
    intake,
    end: (at: number) =>
      Object.assign(work[at] ?? {}, {
        state: "ended",
        outcome: "completed",
        finishedAt: world.now,
      }),
  };
}

describe("a run past its limit", () => {
  test.each(["a new head", "a new request"])(
    "keeps %s waiting while its stop takes long or fails, until Bots says it has ended",
    async (news) => {
      const { world, work, stops, intake } = start();
      await intake.pollOnce();
      expect(work).toHaveLength(1);
      world.now += 61 * MINUTE;
      if (news === "a new head") world.head = "b".repeat(40);
      else world.requests = 2;

      await intake.pollOnce();
      expect([work.length, stops.length]).toEqual([1, 1]);
      world.stop = "fault";
      world.now += MINUTE;
      await intake.pollOnce();
      expect([work.length, stops.length]).toEqual([1, 2]);
      expect(intake.status()).toMatchObject({
        state: "error",
        lastError: "the disk is full",
      });

      // Bots ends it in this poll; the intake reads it in the next one.
      world.stop = "ends";
      world.now += MINUTE;
      await intake.pollOnce();
      expect([work.length, stops.length]).toEqual([1, 3]);
      world.now += MINUTE;
      await intake.pollOnce();
      expect([work.length, stops.length]).toEqual([2, 3]);
      expect(work[0]?.state).toBe("ended");
    },
  );

  test("keeps the next one waiting while only what it handed on still works", async () => {
    const { world, work, intake } = start();
    await intake.pollOnce();
    Object.assign(work[0] ?? {}, { state: "held", waitsFor: "team" });
    world.head = "b".repeat(40);
    world.now += MINUTE;
    await intake.pollOnce();
    expect(work).toHaveLength(1);
    Object.assign(work[0] ?? {}, { state: "ended", outcome: "completed" });
    world.now += MINUTE;
    await intake.pollOnce();
    expect(work).toHaveLength(2);
  });
});

describe("publication instructions in comments", () => {
  test("wait for the review handed over before them, and for each other", async () => {
    const { world, work, intake, end } = start({ comments: 2 });
    const kinds = () => work.map((one) => one.payload.kind);
    const later = async () => {
      world.now += MINUTE;
      await intake.pollOnce();
    };
    await intake.pollOnce();
    expect(kinds()).toEqual(["review"]);
    await later();
    expect(kinds()).toEqual(["review"]);
    // The review is done and its request with it.
    world.requested = false;
    end(0);
    await later();
    expect(kinds()).toEqual(["review", "publish"]);
    Object.assign(work[1] ?? {}, { state: "held", waitsFor: "team" });
    await later();
    expect(kinds()).toEqual(["review", "publish"]);
    end(1);
    await later();
    expect(kinds()).toEqual(["review", "publish", "publish"]);
    end(2);
    await later();
    expect(work).toHaveLength(3);
  });
});
