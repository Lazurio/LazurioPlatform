import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    return ok(
      state.issues
        .filter((issue) => issue.open)
        .map(({ number, body }) => ({ ...at(number), number, body })),
    );
  };
  return { state, gh };
}

function watched() {
  const file = join(folder(), "state", "watch.json");
  const { state, gh } = github();
  const bots = { up: true, waiting: undefined as number | undefined };
  const clock = { now: Date.parse("2027-01-01T08:00:00Z") };
  const make = () =>
    new BotsWatch({
      file,
      ask: async () => {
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
  expect(await said({ fault: { ...fault, untold: "HTTP 502" } })).toContain(
    "Nobody could be told: HTTP 502.",
  );
});
