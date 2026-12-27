import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { githubFact, githubUnsettled } from "../src/launchpad/first-run";
import { startLaunchpad } from "../src/launchpad/server";
import {
  createGithubRecheck,
  githubRecheckDelay,
  githubRechecks,
  parseToolsOverview,
} from "../src/launchpad/tools-view";
import type { ToolOverview, ToolsOverview } from "../src/tools/overview";
import { runTool, type ToolSignIn } from "../src/tools/status";
import { fakeLoginTools } from "./fixtures/fake-login-tools";

// Lazurio/LazurioPlatform#1520: after the person finished GitHub's sign-in
// on its device page, Začínáme's GitHub step said "Ověřuji…" until the page
// was loaded again. A reading right after the sign-in could not tell
// (gh's check of its token did not reach GitHub, or the SSH proof did not
// answer: GitHub unknown), the Launchpad kept that reading for a minute,
// and nothing on the page read the tools again. Now the page reads GitHub
// again by itself, fresh, while a reading leaves it unknown.

const posixTest = test.skipIf(process.platform === "win32");

const gh = (signIn: ToolSignIn | undefined): ToolOverview =>
  ({ name: "gh", installed: true, signIn }) as unknown as ToolOverview;
const reading = (
  tool: ToolOverview | null,
  fields: Partial<ToolsOverview> = {},
): ToolsOverview =>
  ({
    revision: 4,
    sharedEnvironment: false,
    tools: tool === null ? [] : [tool],
    ...fields,
  }) as unknown as ToolsOverview;

test("GitHub left unknown by a reading is unsettled; one that is known, or unknown by design, is not", () => {
  const unsettled = (overview: ToolsOverview | null, running = false) =>
    githubUnsettled(overview, 4, null, running);
  // gh's check of its token did not reach GitHub.
  expect(unsettled(reading(gh({ state: "unknown" })))).toBe(true);
  // Signed in, the SSH proof could not tell.
  const proofUnknown = reading(
    gh({
      state: "signed-in",
      account: "octocat",
      ssh: { state: "unknown", reason: "unreadable" },
    }),
  );
  expect(githubFact(proofUnknown, 4)).toBe("unknown");
  expect(unsettled(proofUnknown)).toBe(true);
  // The reading itself failed.
  expect(unsettled(null)).toBe(true);
  // Known: connected, missing, connected badly.
  for (const signIn of [
    { state: "signed-in", account: "octocat", ssh: { state: "linked" } },
    { state: "signed-out" },
    {
      state: "signed-in",
      account: "octocat",
      ssh: { state: "not-linked", reason: "no-key" },
    },
  ] as ToolSignIn[])
    expect(unsettled(reading(gh(signIn)))).toBe(false);
  // A sign-in of this page runs: its end reads the tools itself.
  expect(unsettled(reading(gh({ state: "unknown" })), true)).toBe(false);
  // Unknown by design: the key GitHub refuses, a shared Environment's gh, a
  // gh not installed or not there, another Folder revision, no profile.
  expect(
    unsettled(
      reading(
        gh({
          state: "signed-in",
          account: "octocat",
          ssh: { state: "unknown", reason: "refused" },
        }),
      ),
    ),
  ).toBe(false);
  expect(
    unsettled(
      reading(gh({ state: "unknown" }), { sharedEnvironment: true } as never),
    ),
  ).toBe(false);
  expect(
    unsettled(
      reading({
        name: "gh",
        installed: false,
      } as unknown as ToolOverview),
    ),
  ).toBe(false);
  expect(unsettled(reading(null))).toBe(false);
  expect(
    unsettled(reading(gh({ state: "unknown" }), { revision: 5 } as never)),
  ).toBe(false);
  expect(githubUnsettled(null, null, null, false)).toBe(false);
});

test("the page reads GitHub again while it stays unknown: soon, then calmer, at most about five minutes", () => {
  const timers: { run: () => void; ms: number; cleared: boolean }[] = [];
  let refreshed = 0;
  const recheck = createGithubRecheck({
    refresh: () => {
      refreshed += 1;
    },
    setTimer: (run, ms) => {
      const timer = { run, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      (timer as { cleared: boolean }).cleared = true;
    },
  });
  // The reading after the sign-in could not tell: read again in 3 s.
  recheck.observe(true);
  expect(timers.map((timer) => timer.ms)).toEqual([3000]);
  // Another reading meanwhile (the page's own) keeps the one timer.
  recheck.observe(true);
  expect(timers.length).toBe(1);
  timers[0]?.run();
  expect(refreshed).toBe(1);
  // Still unknown: a calmer pace.
  recheck.observe(true);
  timers[1]?.run();
  recheck.observe(true);
  expect(timers.map((timer) => timer.ms)).toEqual([3000, 6000, 12_000]);
  // GitHub answers: the timer ends and the count starts afresh.
  recheck.observe(false);
  expect(timers[2]?.cleared).toBe(true);
  recheck.observe(true);
  expect(timers[3]?.ms).toBe(3000);
  // Bounded: after `githubRechecks` readings in a row it stops asking.
  for (let i = 0; i < githubRechecks + 3; i += 1) {
    const waiting = timers.length;
    timers.at(-1)?.run();
    recheck.observe(true);
    if (timers.length === waiting) break;
  }
  expect(refreshed).toBe(2 + githubRechecks);
  expect(timers.length).toBe(3 + githubRechecks);
  expect(githubRecheckDelay(githubRechecks)).toBeNull();
  expect(
    Array.from({ length: githubRechecks }, (_, i) => githubRecheckDelay(i)),
  ).toEqual([
    3000, 6000, 12_000, 24_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000,
    30_000, 30_000,
  ]);
});

posixTest(
  "#1520 on the Launchpad: a sign-in read while GitHub could not be reached stays unknown for the minute, and a fresh reading settles it",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "github-recheck-")),
    );
    const home = join(parent, "home");
    const path = await fakeLoginTools(home, ["gh"]);
    const folder = join(parent, "Lazurio");
    await initializeFolder(folder, {
      os: executionOs(process.platform),
      access: "local",
      purpose: "human",
      locale: "cs",
      detail: "concise",
      coordination: "direct",
    });
    const app = await startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {},
      { path, home, xdg: {}, platform: process.platform, run: runTool },
      { arch: "x64" },
    );
    const url = new URL(app.url);
    const status = async (body: Record<string, unknown>) => {
      const response = await fetch(new URL("/api/tools/status", url), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: url.origin,
          Authorization: `Bearer ${url.hash.slice(1)}`,
        },
        body: JSON.stringify(body),
      });
      const overview = parseToolsOverview(await response.json());
      if (overview === null) throw new Error("No tools overview");
      return overview;
    };
    try {
      // The device flow ended (gh signed in as octocat), and the reading
      // right after it does not reach GitHub.
      await writeFile(join(home, "gh.state"), "octocat\n");
      await writeFile(join(home, "gh.unreachable"), "");
      const after = await status({ signIn: true, fresh: true });
      const revision = after.revision;
      expect(githubFact(after, revision)).toBe("unknown");
      expect(githubUnsettled(after, revision, null, false)).toBe(true);
      // GitHub answers again. A page's ordinary reading within the minute
      // (a reload) still gets the reading that could not tell: this is
      // where Začínáme stayed on "Ověřuji…".
      await rm(join(home, "gh.unreachable"));
      const kept = await status({ signIn: true, allowStale: true });
      expect(githubFact(kept, revision)).toBe("unknown");
      // The page's own reading again is a fresh one, and it settles.
      const fresh = await status({ signIn: true, fresh: true });
      expect(githubFact(fresh, revision)).not.toBe("unknown");
      expect(githubUnsettled(fresh, revision, null, false)).toBe(false);
    } finally {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  30_000,
);
