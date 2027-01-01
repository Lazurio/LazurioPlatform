import { afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { installedEntry, runIntakeCommand } from "../../src/intake/cli";
import type { GhResult } from "../../src/intake/github/gh";
import { IntakeBusyError, runIntake } from "../../src/intake/service";
import {
  intakePaths,
  parseSettings,
  readSettings,
} from "../../src/intake/settings";
import { intakeUnit, renderIntakeUnit } from "../../src/intake/units";
import type { CliContext } from "../../src/update/cli";

const folders: string[] = [];
const servers: Array<{ stop(force?: boolean): unknown }> = [];
const ending: AbortController[] = [];
afterEach(async () => {
  for (const end of ending.splice(0)) end.abort();
  await Bun.sleep(20);
  for (const server of servers.splice(0)) server.stop(true);
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});
const until = async (what: () => unknown) => {
  for (const end = Date.now() + 5_000; !what(); await Bun.sleep(10))
    if (Date.now() > end) throw new Error(`never: ${what}`);
};

const HEAD = "a".repeat(40);
const ME = { login: "henry-bot", id: 1, type: "User" };
/** One open pull request that requests the account, and nothing else. */
const gh = async (args: string[]): Promise<GhResult> => {
  const path = args.at(-1) ?? "";
  const ok = (value: unknown) => ({
    ok: true as const,
    stdout: JSON.stringify(value),
  });
  if (path === "user") return ok(ME);
  if (path === "graphql") {
    const found = args.some((arg) => arg.includes("review-requested:"));
    return ok({
      data: {
        search: {
          issueCount: found ? 1 : 0,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: found
            ? [
                {
                  number: 7,
                  updatedAt: "2027-01-01T10:00:00Z",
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
      user: { login: "alice", id: 2 },
      head: { sha: HEAD },
      requested_reviewers: [ME],
    });
  return ok([]);
};

function environment(settings?: string) {
  const home = mkdtempSync(join(tmpdir(), "lazurio-intake-service-"));
  folders.push(home);
  const env = { HOME: home };
  const paths = intakePaths(env);
  const botsData = join(home, ".openmausbot");
  mkdirSync(botsData);
  mkdirSync(dirname(paths.settings), { recursive: true });
  if (settings !== undefined) writeFileSync(paths.settings, settings);
  /** Lazurio Bots, or the MausBot before it, which knows no such address. */
  const bots = { takes: true, work: [] as Array<{ id: string }> };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/api/health") return Response.json({ pid: 42 });
      if (!bots.takes)
        return Response.json({ error: "not found" }, { status: 404 });
      if (pathname === "/api/lazurio/work")
        return Response.json({ contract: 1 });
      if (request.method === "PUT")
        return Response.json({ bot: { id: "b1", name: "Reviewer" } });
      if (request.method === "GET") return Response.json({ work: bots.work });
      const { id } = await request.json();
      const work = {
        id,
        run: `r${bots.work.length + 1}`,
        state: "running",
        createdAt: Date.now(),
        startedAt: Date.now(),
      };
      bots.work.push(work);
      return Response.json({ duplicate: false, work }, { status: 201 });
    },
  });
  servers.push(server);
  writeFileSync(
    join(botsData, "listen-url.json"),
    JSON.stringify({ url: server.url.origin, pid: 42 }),
  );
  const logs: string[] = [];
  const start = (more: { entry?: string } = {}) => {
    const end = new AbortController();
    ending.push(end);
    const ended = runIntake({
      paths,
      settings: {
        botsData,
        github: {
          bot: "Reviewer",
          scope: "requested",
          owners: [],
          exclude: [],
          intervalMs: 20,
        },
      },
      signal: end.signal,
      gh,
      sleep: async () => {},
      firstPollMs: 0,
      waitMs: 20,
      log: (line) => logs.push(line),
      ...more,
    });
    return { end, ended };
  };
  const status = () =>
    existsSync(paths.status)
      ? JSON.parse(readFileSync(paths.status, "utf8"))
      : null;
  return { home, env, paths, botsData, bots, start, status, logs };
}
const review = `review:acme/app#7@${HEAD}`;
/** Handed to a bot of the old server a moment ago and not finished there: owed
 * as a second attempt, ten minutes after the first, and never as a first one. */
const handled = (key: string) => ({
  key,
  at: Date.now(),
  kind: "review",
  outcome: "delivered",
  obligation: "head",
  runId: "run-of-the-old-server",
  repository: "acme/app",
  number: 7,
  headSha: HEAD,
});
const old = (...records: unknown[]) =>
  JSON.stringify({
    version: 1,
    webhookId: "h1",
    records,
    settled: { "acme/app#7": "1|x" },
  });

describe("settings", () => {
  test("are NAME=value lines, and a name nobody knows is refused", () => {
    expect(
      parseSettings(
        `# a remark\n\nLAZURIO_GITHUB_INTAKE=1\r\nLAZURIO_GITHUB_INTAKE_BOT="Henry of Acme"\nLAZURIO_GITHUB_INTAKE_OWNERS = acme`.replace(
          " = ",
          "=",
        ),
      ),
    ).toEqual({
      LAZURIO_GITHUB_INTAKE: "1",
      LAZURIO_GITHUB_INTAKE_BOT: "Henry of Acme",
      LAZURIO_GITHUB_INTAKE_OWNERS: "acme",
    });
    for (const wrong of [
      "LAZURIO_GITHUB_INTAKE_OWNER=acme",
      "OMB_GITHUB_INTAKE=1",
      "export LAZURIO_GITHUB_INTAKE=1",
      "nonsense",
      "LAZURIO_GITHUB_INTAKE=1\nLAZURIO_GITHUB_INTAKE=0",
    ])
      expect(() => parseSettings(wrong)).toThrow();
  });

  test("are absent, off, whole or refused with the reason", async () => {
    expect(await readSettings(environment().env)).toBeNull();
    expect(
      (await readSettings(environment("LAZURIO_GITHUB_INTAKE=0").env))?.github,
    ).toBeNull();
    const own = environment();
    const words = join(own.home, "words.md");
    const write = (text: string) => writeFileSync(own.paths.settings, text);
    write(
      `LAZURIO_GITHUB_INTAKE=1\nLAZURIO_GITHUB_INTAKE_BOT=Henry\nLAZURIO_GITHUB_INTAKE_INSTRUCTIONS=${words}`,
    );
    await expect(readSettings(own.env)).rejects.toThrow("cannot be read");
    writeFileSync(words, "Our own rules.\n");
    expect(await readSettings(own.env)).toMatchObject({
      botsData: own.botsData,
      github: { bot: "Henry", instructions: "Our own rules." },
    });
    write("LAZURIO_GITHUB_INTAKE=1");
    await expect(readSettings(own.env)).rejects.toThrow(
      "LAZURIO_GITHUB_INTAKE_BOT",
    );
  });
});

describe("the run", () => {
  test("polls, says how it stands, is the only one and ends when asked", async () => {
    const { start, status, bots } = environment();
    const { end, ended } = start();
    await until(() => status()?.github?.state === "ok");
    expect(bots.work.map((work) => work.id)).toEqual([`gh:${review}`]);
    await expect(start().ended).rejects.toBeInstanceOf(IntakeBusyError);
    end.abort();
    expect(await ended).toBe("ended");
    const again = start();
    await Bun.sleep(80);
    again.end.abort();
    expect(await again.ended).toBe("ended");
    expect(bots.work).toHaveLength(1);
  });

  test("ends once another release is installed, and not for a release that is gone", async () => {
    const { home, start, status } = environment();
    for (const version of ["1", "2"]) writeFileSync(join(home, version), "");
    const entry = join(home, "entry");
    const lead = (to: string) => {
      rmSync(entry, { force: true });
      symlinkSync(join(home, to), entry);
    };
    lead("1");
    const { ended } = start({ entry });
    await until(() => status()?.github);
    lead("nowhere");
    await Bun.sleep(80);
    lead("2");
    expect(await ended).toBe("newer");
  });

  test("keeps going when a poll cannot write its record", async () => {
    const { start, status, paths, logs } = environment();
    mkdirSync(`${paths.github}.next`, { recursive: true });
    const { end, ended } = start();
    await until(() => status()?.github?.state === "error");
    rmSync(`${paths.github}.next`, { recursive: true });
    await until(() => status()?.github?.state === "ok");
    expect(logs.join("\n")).toContain("error:");
    end.abort();
    await ended;
  });
});

describe("the switch from the intake inside Lazurio MausBot", () => {
  test("waits until Lazurio Bots runs, and then takes over all that was handled until that moment", async () => {
    const { start, status, bots, botsData, paths } = environment();
    bots.takes = false;
    writeFileSync(join(botsData, "github-intake.json"), old());
    const { end, ended } = start();
    await until(() => status()?.waits);
    await Bun.sleep(60);
    expect(existsSync(paths.github)).toBe(false);
    // The old intake still works and handles the review meanwhile.
    writeFileSync(join(botsData, "github-intake.json"), old(handled(review)));
    bots.takes = true;
    await until(() => status()?.github?.state === "ok");
    expect(bots.work).toEqual([]);
    const { records } = JSON.parse(readFileSync(paths.github, "utf8"));
    expect(records.map((record: { key: string }) => record.key)).toEqual([
      review,
    ]);
    end.abort();
    await ended;
  });

  test("happens once: cut off before the write it is made again, after it the old record counts for nothing", async () => {
    const { start, status, bots, botsData, paths } = environment();
    writeFileSync(join(botsData, "github-intake.json"), old(handled(review)));
    // What a run cut off in the middle of the write leaves behind.
    mkdirSync(paths.state, { recursive: true });
    writeFileSync(
      join(paths.state, `.github.json.tmp-${"0".repeat(16)}`),
      '{"version":1,"rec',
    );
    const first = start();
    await until(() => status()?.github?.state === "ok");
    first.end.abort();
    await first.ended;
    expect(bots.work).toEqual([]);
    // Cut off right after it: the next run begins with the new record.
    writeFileSync(join(botsData, "github-intake.json"), old());
    const second = start();
    await Bun.sleep(80);
    second.end.abort();
    await second.ended;
    expect(bots.work).toEqual([]);
  });

  test("does not happen over a record nobody can read", async () => {
    const { start, bots, botsData, paths } = environment();
    writeFileSync(join(botsData, "github-intake.json"), '{"version":1');
    await expect(start().ended).rejects.toThrow("cannot be read");
    await Bun.sleep(50);
    expect([bots.work.length, existsSync(paths.github)]).toEqual([0, false]);
  });
});

describe("the command", () => {
  const SETTINGS =
    "LAZURIO_GITHUB_INTAKE=1\nLAZURIO_GITHUB_INTAKE_BOT=Reviewer\n";
  function installed(settings?: string) {
    const at = environment(settings);
    const base = join(at.home, ".local/share/lazurio");
    const calls: string[] = [];
    const manager = { active: false, refuses: "" };
    const context = {
      platform: "linux",
      env: at.env,
      executable: join(base, "versions/0.1.50/lazurio"),
      run: async (command: readonly string[]) => {
        const call = command.slice(2).join(" ");
        calls.push(call);
        if (call.startsWith("restart")) manager.active = true;
        if (call.startsWith("disable")) manager.active = false;
        const ok = call.startsWith("is-active")
          ? manager.active
          : manager.refuses === "" || !call.startsWith(manager.refuses);
        return { exitCode: ok ? 0 : 1, stdout: "", stderr: "" };
      },
    } as unknown as CliContext;
    const unit = join(at.home, ".config/systemd/user", intakeUnit);
    const ask = async (...args: string[]) => {
      const { code, stdout } = await runIntakeCommand(
        [...args, "--json"],
        context,
      );
      return { code, ...JSON.parse(stdout ?? "{}") };
    };
    return {
      ...at,
      ask,
      calls,
      manager,
      unit,
      context,
      selector: join(base, "bin/lazurio"),
    };
  }

  test("sets the service up by the settings, starts it again after a change and takes it away", async () => {
    const { ask, calls, unit, selector, paths } = installed(SETTINGS);
    expect(await ask("status")).toMatchObject({
      code: 1,
      state: "not-running",
    });
    expect(await ask("setup")).toMatchObject({ code: 0, done: true });
    expect(readFileSync(unit, "utf8")).toBe(renderIntakeUnit(selector));
    expect(readFileSync(unit, "utf8")).toContain(
      `ExecStart=${selector} intake run\n`,
    );
    expect(calls.slice(-3)).toEqual([
      "daemon-reload",
      `enable ${intakeUnit}`,
      `restart ${intakeUnit}`,
    ]);
    expect(await ask("status")).toMatchObject({ code: 0, state: "running" });
    expect(await ask("off")).toMatchObject({ code: 0, done: true });
    expect([existsSync(unit), existsSync(paths.settings)]).toEqual([
      false,
      true,
    ]);
    expect(await ask("off")).toMatchObject({ code: 0, done: true });
  });

  test("changes nothing without usable settings, over a foreign unit or outside an installation", async () => {
    for (const settings of [undefined, "LAZURIO_GITHUB_INTAKE=0", "nonsense"]) {
      const { ask, calls, unit } = installed(settings);
      expect(await ask("setup")).toMatchObject({ code: 2, done: false });
      expect([existsSync(unit), calls.length]).toEqual([false, 0]);
    }
    const foreign = installed(SETTINGS);
    mkdirSync(dirname(foreign.unit), { recursive: true });
    writeFileSync(foreign.unit, "[Service]\nExecStart=/usr/bin/true\n");
    for (const what of ["setup", "off"])
      expect(await foreign.ask(what)).toMatchObject({ code: 1, done: false });
    expect(readFileSync(foreign.unit, "utf8")).toContain("/usr/bin/true");
    expect(foreign.calls).toEqual([]);
    expect(installedEntry("/usr/bin/bun")).toBeNull();
    const source = installed(SETTINGS);
    expect(
      (
        await runIntakeCommand(["setup"], {
          ...source.context,
          executable: "/usr/bin/bun",
        })
      ).code,
    ).toBe(2);
  });

  test("says so when the service manager refuses", async () => {
    const { ask, manager } = installed(SETTINGS);
    manager.refuses = "restart";
    expect(await ask("setup")).toMatchObject({ code: 1, done: false });
  });

  test("tells a person in words how it stands, and refuses what it does not know", async () => {
    const { context, manager, paths } = installed(SETTINGS);
    manager.active = true;
    mkdirSync(paths.state, { recursive: true });
    writeFileSync(
      paths.status,
      JSON.stringify({
        version: 1,
        at: 0,
        github: {
          state: "rate_limited",
          lastError: "later",
          oldestOwed: 25,
          needsRecovery: 2,
        },
      }),
    );
    expect((await runIntakeCommand(["status"], context)).stdout).toBe(
      "The intake runs.\nGitHub, last asked 1970-01-01T00:00:00.000Z: rate_limited: later\nThe oldest review still owed waits 25 min.\n2 pull requests need a person.\n",
    );
    for (const args of [[], ["start"], ["status", "now"], ["run", "--json"]])
      expect((await runIntakeCommand(args, context)).code).toBe(2);
  });
});
