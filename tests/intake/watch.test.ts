import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { botsDoor } from "../../src/intake/bots";
import { runIntakeCommand } from "../../src/intake/cli";
import type { GhResult } from "../../src/intake/github/gh";
import { intakePaths, readSettings } from "../../src/intake/settings";
import {
  BotsWatch,
  issueTeller,
  readWatch,
  WATCH_LATE_MS,
} from "../../src/intake/watch";
import type { CliContext } from "../../src/update/cli";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "lazurio-bots-watch-"));
  folders.push(path);
  return path;
};
const MINUTE = 60_000;

/** GitHub with one repository of an Organization and its issues. */
function github() {
  const state = {
    login: "henry-bot",
    hidden: true,
    down: false,
    issues: [] as Array<{
      number: number;
      title: string;
      body: string;
      assignee: string | undefined;
      open: boolean;
      comments: string[];
    }>,
  };
  const gh = async (args: string[]): Promise<GhResult> => {
    if (state.down)
      return { ok: false, code: 1, stderr: "gh: Server Error (HTTP 502)" };
    const path = args.at(-1) ?? "";
    const field = (name: string) =>
      args
        .find((arg, at) => args[at - 1] === "-f" && arg.startsWith(`${name}=`))
        ?.slice(name.length + 1);
    const ok = (value: unknown): GhResult => ({
      ok: true,
      stdout: JSON.stringify(value),
    });
    const at = (number: number) => ({
      html_url: `https://github.com/acme/root/issues/${number}`,
    });
    if (path === "user") return ok({ login: state.login });
    if (path === "repos/acme/root") return ok({ private: state.hidden });
    const comment = /^repos\/acme\/root\/issues\/(\d+)\/comments$/.exec(path);
    if (comment) {
      state.issues[Number(comment[1]) - 1]?.comments.push(field("body") ?? "");
      return ok(at(Number(comment[1])));
    }
    if (args.includes("POST")) {
      const number = state.issues.length + 1;
      state.issues.push({
        number,
        title: field("title") ?? "",
        body: field("body") ?? "",
        assignee: field("assignees[]"),
        open: true,
        comments: [],
      });
      return ok(at(number));
    }
    // Newest first and a hundred a page, as GitHub lists them.
    const page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? 1);
    return ok(
      state.issues
        .filter((issue) => issue.open)
        .map(({ number, body }) => ({ ...at(number), number, body }))
        .reverse()
        .slice((page - 1) * 100, page * 100),
    );
  };
  return { state, gh };
}

function watched() {
  const file = join(folder(), "state", "watch.json");
  const { state, gh } = github();
  const bots = {
    up: true,
    mausbot: false,
    waiting: undefined as number | undefined,
  };
  const clock = { now: Date.parse("2027-01-01T08:00:00Z") };
  const make = () =>
    new BotsWatch({
      file,
      ask: async () => {
        if (bots.mausbot) return null;
        if (!bots.up) throw new Error("no answer");
        return bots.waiting;
      },
      tell: issueTeller(
        gh,
        { repository: "acme/root", person: "mary" },
        "bots-1",
      ),
      log: () => {},
      now: () => clock.now,
    });
  let watch = make();
  return {
    github: state,
    bots,
    clock,
    restart: () => {
      watch = make();
    },
    /** Looks every half a minute, for that long. */
    pass: async (minutes: number) => {
      for (let at = 0; at < minutes * 2; at++) {
        clock.now += MINUTE / 2;
        await watch.look();
      }
    },
    report: async () => {
      const report = await readWatch(file);
      if (!report) throw new Error("nothing was written");
      return report;
    },
  };
}

describe("Lazurio Bots watched from outside", () => {
  test("keeps an outage after two minutes, tells it after ten in one issue, and says there when it is over", async () => {
    const { github, bots, pass, report, restart } = watched();
    await pass(1);
    expect(await report()).toMatchObject({ answered: { ms: 0 }, past: [] });
    bots.up = false;
    await pass(2);
    expect((await report()).fault).toBeUndefined();
    await pass(1);
    expect((await report()).fault).toMatchObject({ kind: "no-answer" });
    restart();
    await pass(6);
    expect(github.issues).toEqual([]);
    await pass(2);
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]).toMatchObject({
      title: "Lazurio Bots on bots-1 need a look",
      assignee: "mary",
    });
    expect(github.issues[0]?.body).toContain(
      "@mary Lazurio Bots does not answer on bots-1 since 2027-01-01T08:01:30.000Z.",
    );
    restart();
    await pass(120);
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]?.comments).toEqual([]);

    bots.up = true;
    await pass(4);
    expect(await report()).toMatchObject({
      past: [{ kind: "no-answer", issue: expect.stringContaining("/1") }],
    });
    expect((await report()).fault).toBeUndefined();
    expect(github.issues[0]?.comments).toEqual([
      expect.stringContaining("work again since"),
    ]);
  });

  test("adds a later fault to the issue while it is open, and opens another once a person closed it", async () => {
    const { github, bots, pass } = watched();
    for (const [closed, issues, comments] of [
      [false, 1, 1],
      [true, 1, 3],
      [false, 2, 3],
    ] as const) {
      bots.up = false;
      await pass(12);
      bots.up = true;
      await pass(4);
      expect([github.issues.length, github.issues[0]?.comments.length]).toEqual(
        [issues, comments],
      );
      if (closed && github.issues[0]) github.issues[0].open = false;
    }
  });

  test("keeps a short outage to itself", async () => {
    const { github, bots, pass, report } = watched();
    for (let time = 0; time < 5; time++) {
      bots.up = false;
      await pass(1);
      bots.up = true;
      await pass(5);
    }
    expect(github.issues).toEqual([]);
    expect(await report()).toMatchObject({ past: [] });
  });

  test("takes an answer now and then for no recovery", async () => {
    const { github, bots, pass, report } = watched();
    bots.up = false;
    await pass(3);
    for (let time = 0; time < 5; time++) {
      bots.up = true;
      await pass(0.5);
      bots.up = false;
      await pass(1.5);
    }
    expect(github.issues).toHaveLength(1);
    expect((await report()).past).toEqual([]);
  });

  test("tells of work Bots took and does not begin", async () => {
    const { github, bots, pass, report, clock } = watched();
    bots.waiting = clock.now;
    await pass(WATCH_LATE_MS / MINUTE - 1);
    expect(await report()).toMatchObject({ oldestWaiting: bots.waiting });
    expect((await report()).fault).toBeUndefined();
    await pass(12);
    expect(github.issues[0]?.body).toContain("takes work and does not begin");
    bots.waiting = undefined;
    await pass(4);
    expect((await report()).oldestWaiting).toBeUndefined();
    expect(github.issues[0]?.comments).toHaveLength(1);
  });

  test("keeps why it could not tell and tries again, also the end", async () => {
    const { github, bots, pass, report, restart } = watched();
    bots.up = false;
    for (const [set, why] of [
      [() => (github.down = true), "502"],
      [
        () => {
          github.down = false;
          github.hidden = false;
        },
        "is public",
      ],
      [
        () => {
          github.hidden = true;
          github.login = "Mary";
        },
        "own account",
      ],
    ] as const) {
      set();
      await pass(16);
      expect((await report()).fault?.untold).toContain(why);
      expect(github.issues).toEqual([]);
    }
    github.login = "henry-bot";
    await pass(6);
    expect(github.issues).toHaveLength(1);
    expect((await report()).fault?.untold).toBeUndefined();
    github.down = true;
    bots.up = true;
    await pass(4);
    restart();
    github.down = false;
    await pass(6);
    expect(github.issues[0]?.comments).toHaveLength(1);
  });
});

describe("a person hears of every lasting fault, and only where it may be said", () => {
  test("also of one that was over before GitHub took it, once", async () => {
    const { github, bots, pass, report, restart } = watched();
    github.down = true;
    bots.up = false;
    await pass(14);
    bots.up = true;
    await pass(6);
    restart();
    await pass(6);
    expect(github.issues).toEqual([]);
    expect(await report()).toMatchObject({
      answered: expect.anything(),
      past: [{ endUntold: true, untold: expect.stringContaining("502") }],
    });
    github.down = false;
    await pass(12);
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]?.body).toContain(
      "@mary Lazurio Bots did not answer on bots-1 from 2027-01-01T08:00:30.000Z to 2027-01-01T08:14:30.000Z, 14 minutes, and nobody could be told then. They work again.",
    );
    expect(github.issues[0]?.comments).toEqual([]);
    expect((await report()).past[0]).toMatchObject({
      issue: expect.stringContaining("/1"),
    });
    expect((await report()).past[0]?.untold).toBeUndefined();
  });

  test("also of one that Lazurio MausBot ended, without an answer of Bots that never came", async () => {
    for (const told of [false, true]) {
      const { github, bots, pass, report, restart } = watched();
      github.down = !told;
      bots.up = false;
      await pass(14);
      bots.mausbot = true;
      await pass(6);
      restart();
      await pass(6);
      const { answered, mausbot, fault, past } = await report();
      expect([answered, mausbot, fault]).toEqual([undefined, true, undefined]);
      expect(past[0]?.endUntold).toBe(told ? undefined : true);
      github.down = false;
      await pass(6);
      expect(github.issues).toHaveLength(1);
      const words = [
        github.issues[0]?.body,
        ...(github.issues[0]?.comments ?? []),
      ];
      expect(words).toHaveLength(told ? 2 : 1);
      expect(words.at(-1)).toMatch(
        told
          ? /^Lazurio MausBot answers in the place of Lazurio Bots since /
          : /did not answer on bots-1 from .* Lazurio MausBot answers in their place now\./,
      );
      expect(words.join()).not.toMatch(/They work again|Bots work again since/);
      expect((await report()).past[0]?.endUntold).toBeUndefined();

      // The switch: Bots answer themselves.
      bots.mausbot = false;
      bots.up = true;
      await pass(1);
      expect((await report()).mausbot).toBeUndefined();
      expect((await report()).answered).toBeDefined();
    }
  });

  test("not of one too short to tell", async () => {
    const { github, bots, pass } = watched();
    bots.up = false;
    await pass(6);
    bots.up = true;
    await pass(20);
    expect(github.issues).toEqual([]);
  });

  test("nothing in a repository that became public after its issue, neither an end nor another fault", async () => {
    const { github, bots, pass, report } = watched();
    bots.up = false;
    await pass(12);
    github.hidden = false;
    bots.up = true;
    await pass(10);
    expect((await report()).past[0]?.untold).toContain("is public");
    bots.up = false;
    await pass(14);
    expect(github.issues).toHaveLength(1);
    expect(github.issues[0]?.comments).toEqual([]);
    github.hidden = true;
    await pass(6);
    expect(github.issues[0]?.comments).toEqual([
      expect.stringContaining("work again since"),
      expect.stringContaining("does not answer again"),
    ]);
  });

  test("in its one issue, however many newer ones are open", async () => {
    const { github, bots, pass } = watched();
    bots.up = false;
    await pass(12);
    bots.up = true;
    await pass(4);
    for (let number = 2; number <= 251; number++)
      github.issues.push({
        number,
        title: "Another",
        body: "Nothing of this",
        assignee: undefined,
        open: true,
        comments: [],
      });
    bots.up = false;
    await pass(12);
    expect(github.issues).toHaveLength(251);
    expect(github.issues[0]?.comments).toHaveLength(2);
  });
});

test("the first failed look is neither a fault nor health", async () => {
  const { bots, pass, report } = watched();
  bots.up = false;
  await pass(1);
  expect(await report()).toMatchObject({ unsure: true });
  expect((await report()).answered).toBeUndefined();
  await pass(3);
  expect((await report()).unsure).toBeUndefined();
  bots.up = true;
  await pass(4);
  expect((await report()).unsure).toBeUndefined();
  expect((await report()).answered).toBeDefined();
});

test("all of a look has to be answered in its time, not each request of it", async () => {
  let ms = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      await Bun.sleep(ms);
      return Response.json(
        new URL(request.url).pathname === "/api/lazurio/work"
          ? { contract: 1 }
          : { work: [] },
      );
    },
  });
  const door = (find = 0) =>
    botsDoor({
      source: "github",
      address: async () => {
        await Bun.sleep(find);
        return server.url.origin;
      },
    });
  try {
    expect(await door().oldestWaiting(400)).toBeUndefined();
    ms = 250;
    await expect(door().oldestWaiting(400)).rejects.toThrow("within 400 ms");
    ms = 0;
    await expect(door(600).oldestWaiting(400)).rejects.toThrow("within 400 ms");
  } finally {
    server.stop(true);
  }
});

test("the settings name where and whom a fault is told, and the status says how Bots stand", async () => {
  const home = folder();
  const env = { HOME: home };
  const paths = intakePaths(env);
  mkdirSync(join(paths.settings, ".."), { recursive: true });
  const write = (alert: string) =>
    writeFileSync(
      paths.settings,
      `LAZURIO_GITHUB_INTAKE=1\nLAZURIO_GITHUB_INTAKE_BOT=Henry\n${alert}`,
    );
  write("LAZURIO_INTAKE_ALERT=acme/root@mary");
  expect((await readSettings(env))?.alert).toEqual({
    repository: "acme/root",
    person: "mary",
  });
  for (const wrong of ["mary", "acme@mary", "acme/root", "acme/root@"]) {
    write(`LAZURIO_INTAKE_ALERT=${wrong}`);
    await expect(readSettings(env)).rejects.toThrow("LAZURIO_INTAKE_ALERT");
  }
  write("");
  expect((await readSettings(env))?.alert).toBeNull();

  const context = {
    env,
    platform: "linux",
    executable: "/usr/bin/lazurio",
    run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
  } as unknown as CliContext;
  mkdirSync(paths.state, { recursive: true });
  const said = async (report: object) => {
    writeFileSync(
      paths.watch,
      JSON.stringify({ version: 1, at: 0, past: [], ...report }),
    );
    return (await runIntakeCommand(["status"], context)).stdout ?? "";
  };
  const fault = { kind: "no-answer", since: 0 };
  expect(await said({ answered: { at: 0, ms: 7 } })).toContain(
    "Lazurio Bots answered at 1970-01-01T00:00:00.000Z in 7 ms.\nNobody is named",
  );
  expect(
    await said({ fault: { ...fault, issue: "https://a.test/1" } }),
  ).toContain(
    "does not answer since 1970-01-01T00:00:00.000Z. Told in https://a.test/1.",
  );
  expect(await said({ mausbot: true })).toContain(
    "Lazurio MausBot still answers in the place of Lazurio Bots.",
  );
  const past = { ...fault, until: 60_000, endUntold: true, untold: "HTTP 502" };
  const well = { answered: { at: 0, ms: 7 } };
  expect(await said({ ...well, past: [past] })).toContain(
    "They did not answer from 1970-01-01T00:00:00.000Z to 1970-01-01T00:01:00.000Z, and nobody was told yet: HTTP 502.",
  );
  expect(
    await said({ ...well, past: [{ ...past, issue: "https://a.test/1" }] }),
  ).toContain("its end is not told in https://a.test/1 yet: HTTP 502.");
  expect(
    await said({ ...well, past: [{ ...past, endUntold: undefined }] }),
  ).not.toContain("They did not answer");
  expect(await said({ fault: { ...fault, untold: "HTTP 502" } })).toContain(
    "Nobody could be told: HTTP 502.",
  );
});
