import { expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiServices } from "../src/tools/ai";
import {
  createLoginSessions,
  type LoginEnvironment,
  type LoginJournalEntry,
  type LoginState,
  type SignInPage,
} from "../src/tools/login";
import {
  createPageCapture,
  openedView,
  returnsToCli,
  signInCode,
  signInPageOf,
} from "../src/tools/sign-in-page";
import { runTool } from "../src/tools/status";
import {
  codeOfPage,
  fakeAi,
  fakeAiClis,
  returnFromPage,
} from "./fixtures/fake-ai-clis";

// `lazurio tools login codex|claude` (root decision 0201 points 3-6, F19's
// addendum of 2026-10-15) over fake CLIs that sign in as the real ones do on
// a headless Linux: the page they open through `BROWSER`, its return to the
// CLI on 127.0.0.1, Claude's code page and its code on the CLI's input, and
// the CLIs' own status as the confirmation.

const posix = process.platform !== "win32";
const posixTest = test.skipIf(!posix);
const view =
  "https://browser.workspace.example.lazurio.io/t/0123456789ABCDEF0123456789ABCDEF";

async function scratch(
  clis: readonly ("codex" | "claude")[] = ["codex", "claude"],
) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "lazurio-ai-")));
  const bin = await fakeAiClis(home, clis);
  return {
    home,
    path: `${bin}:/usr/bin:/bin`,
    close: () => rm(home, { recursive: true, force: true }),
  };
}

/** The Environment browser of a Remote Environment: what it was asked to
 * open, and whether it opens it. */
function environmentBrowser(opens = true) {
  const opened: string[] = [];
  const page: SignInPage = {
    kind: "environment",
    open: async (url) => {
      opened.push(url);
      return opens ? { view } : null;
    },
  };
  return { page, opened };
}

function sessionsFor(
  scratchHome: Awaited<ReturnType<typeof scratch>>,
  extra: Partial<LoginEnvironment> = {},
) {
  const journal: LoginJournalEntry[] = [];
  const reloads: unknown[] = [];
  const services: AiServices = { t3: { state: "not-installed" } };
  const environment: LoginEnvironment = {
    path: scratchHome.path,
    home: scratchHome.home,
    xdg: {},
    platform: process.platform,
    run: runTool,
    firstChallengeMs: 5_000,
    pageGraceMs: 300,
    journal: (entry) => journal.push(entry),
    reload: async (tool, signedIn) => {
      reloads.push([tool, signedIn]);
      return services;
    },
    ...extra,
  };
  return { sessions: createLoginSessions(environment), journal, reloads };
}

async function settle(
  sessions: ReturnType<typeof createLoginSessions>,
  tool: string,
  handle: string,
  limitMs = 10_000,
): Promise<LoginState> {
  const deadline = Date.now() + limitMs;
  for (;;) {
    await sessions.changed(tool, handle, 100);
    const state = sessions.poll(tool, handle);
    if (state.kind !== "pending") return state;
    if (Date.now() > deadline) throw new Error("Session did not settle");
  }
}

async function calls(home: string, cli: string) {
  try {
    return (await readFile(join(home, `${cli}.calls`), "utf8"))
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as { args: string[]; browser: string | null },
      );
  } catch {
    return [];
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => Promise<boolean> | boolean, ms = 5_000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("Condition not reached");
    await Bun.sleep(25);
  }
}

async function gone(path: string): Promise<boolean> {
  return stat(path).then(
    () => false,
    () => true,
  );
}

test("the official sign-in pages, their return and Claude's code", () => {
  expect(
    signInPageOf("codex", "https://auth.openai.com/oauth/authorize?state=x"),
  ).toBe("https://auth.openai.com/oauth/authorize?state=x");
  expect(signInPageOf("claude", "https://claude.com/cai/oauth/authorize")).toBe(
    "https://claude.com/cai/oauth/authorize",
  );
  for (const [tool, page] of [
    ["codex", "https://auth.openai.com.evil.example/oauth/authorize"],
    ["codex", "http://auth.openai.com/oauth/authorize"],
    ["codex", "https://claude.com/cai/oauth/authorize"],
    ["claude", "https://auth.openai.com/oauth/authorize"],
    ["claude", "https://user@claude.com/cai/oauth/authorize"],
    ["claude", "https://claude.com:8443/cai/oauth/authorize"],
    ["claude", "javascript:alert(1)"],
  ] as const)
    expect([tool, page, signInPageOf(tool, page)]).toEqual([
      tool,
      page,
      undefined,
    ]);
  const page = (redirect: string) =>
    `https://claude.com/cai/oauth/authorize?redirect_uri=${encodeURIComponent(redirect)}`;
  expect(returnsToCli(page("http://localhost:43123/callback"))).toBe(true);
  expect(returnsToCli(page("http://127.0.0.1:1455/auth/callback"))).toBe(true);
  expect(
    returnsToCli(page("https://platform.claude.com/oauth/code/callback")),
  ).toBe(false);
  expect(returnsToCli(page("http://evil.example/callback"))).toBe(false);
  expect(returnsToCli("https://claude.com/cai/oauth/authorize")).toBe(false);
  expect(signInCode("  abc-DEF_1#st.ate~2 ")).toBe("abc-DEF_1#st.ate~2");
  for (const bad of [
    "abc",
    "#state",
    "code#",
    "a#b#c",
    "a b#c",
    "a#b\nextra#line",
    "x".repeat(4097),
    42,
  ])
    expect(signInCode(bad)).toBeUndefined();
});

test("the browser CLI's answer of `browser open` gives the link, nothing else", () => {
  const answer = {
    schema: "lazurio.browser-cli.v1",
    kind: "browser-open",
    session: null,
    targetId: "0123456789ABCDEF0123456789ABCDEF",
    link: view,
  };
  expect(openedView({ code: 0, stdout: JSON.stringify(answer) })).toEqual({
    view,
  });
  expect(openedView({ code: 10, stdout: JSON.stringify(answer) })).toBeNull();
  expect(
    openedView({
      code: 0,
      stdout: JSON.stringify({ ...answer, kind: "browser-link" }),
    }),
  ).toBeNull();
  expect(
    openedView({
      code: 0,
      stdout: JSON.stringify({ ...answer, link: "javascript:x" }),
    }),
  ).toBeNull();
  expect(openedView({ code: 0, stdout: "not json" })).toBeNull();
  expect(openedView({ code: 0 })).toBeNull();
});

posixTest(
  "the stand-in for a browser keeps each page it is given, privately, until it is removed",
  async () => {
    const capture = await createPageCapture();
    try {
      expect((await stat(capture.directory)).mode & 0o777).toBe(0o700);
      expect(await capture.pages()).toEqual([]);
      const handed = Bun.spawnSync([
        capture.browser,
        "https://auth.openai.com/oauth/authorize?state=x",
      ]);
      expect(handed.exitCode).toBe(0);
      // Nothing to open without an address.
      expect(Bun.spawnSync([capture.browser]).exitCode).toBe(1);
      expect(await capture.pages()).toEqual([
        "https://auth.openai.com/oauth/authorize?state=x",
      ]);
      expect((await stat(join(capture.directory, "pages"))).mode & 0o777).toBe(
        0o600,
      );
    } finally {
      await capture.close();
    }
    expect(await gone(capture.directory)).toBe(true);
  },
);

posixTest(
  "codex on a Remote Environment: BROWSER hands its page over, it opens in the Environment browser, and the return to the CLI signs it in",
  async () => {
    const opened = await scratch(["codex"]);
    const browser = environmentBrowser();
    const { sessions, journal, reloads } = sessionsFor(opened, {
      signInPage: browser.page,
    });
    try {
      const started = await sessions.start("codex");
      if (started.kind !== "pending") throw new Error("Expected pending");
      // The Environment browser's view: never the page itself.
      expect(started.challenge).toEqual({ kind: "page", view, code: false });
      expect(browser.opened).toHaveLength(1);
      const page = browser.opened[0] as string;
      expect(new URL(page).hostname).toBe("auth.openai.com");
      expect(returnsToCli(page)).toBe(true);
      // `codex login` by default (its sign-in by code only when asked), with
      // BROWSER the stand-in. After Codex's own `account/read`, the sign-in.
      const call = (await calls(opened.home, "codex")).find(
        (entry) => entry.args[0] === "login",
      );
      expect(call?.args).toEqual(["login"]);
      expect(call?.browser).toMatch(/lazurio-sign-in-[^/]+\/browser$/);
      // The person signs in; the page returns to the CLI here.
      expect(await returnFromPage(page)).toBe(200);
      const done = await settle(sessions, "codex", started.session);
      expect(done).toEqual({
        kind: "signed-in",
        tool: "codex",
        services: { t3: { state: "not-installed" } },
      });
      // T3 Code is asked about the AI CLIs signed in now: Claude is not here.
      expect(reloads).toEqual([["codex", ["codex"]]]);
      // The stand-in is gone with the session.
      await waitFor(() =>
        gone(String(call?.browser).replace(/\/browser$/, "")),
      );
      expect(journal).toEqual([
        { tool: "codex", event: "start" },
        { tool: "codex", event: "end", outcome: "signed-in" },
      ]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "claude on a Remote Environment: its automatic page, which returns to the CLI, opens, never the printed code page",
  async () => {
    const opened = await scratch();
    const browser = environmentBrowser();
    const { sessions, reloads } = sessionsFor(opened, {
      signInPage: browser.page,
      // Long enough that only the page handed over can be the one opened.
      pageGraceMs: 5_000,
    });
    try {
      const started = await sessions.start("claude");
      if (started.kind !== "pending") throw new Error("Expected pending");
      expect(started.challenge).toEqual({ kind: "page", view, code: false });
      const page = browser.opened[0] as string;
      expect(new URL(page).hostname).toBe("claude.com");
      expect(new URL(page).searchParams.get("redirect_uri")).toMatch(
        /^http:\/\/localhost:\d+\/callback$/,
      );
      // No code goes to a page that returns by itself.
      expect(sessions.code("claude", started.session, codeOfPage(page))).toBe(
        "not-waiting",
      );
      expect(await returnFromPage(page)).toBe(200);
      const done = await settle(sessions, "claude", started.session);
      expect(done).toEqual({
        kind: "signed-in",
        tool: "claude",
        account: fakeAi.email,
        organization: fakeAi.organization,
        services: { t3: { state: "not-installed" } },
      });
      expect(reloads).toEqual([["claude", ["claude"]]]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "a CLI that hands over no page: after the grace its printed code page opens, and the code goes to the waiting CLI",
  async () => {
    const opened = await scratch(["claude"]);
    await writeFile(join(opened.home, "claude.no-browser"), "");
    const browser = environmentBrowser();
    const { sessions } = sessionsFor(opened, { signInPage: browser.page });
    try {
      const started = await sessions.start("claude");
      if (started.kind !== "pending") throw new Error("Expected pending");
      expect(started.challenge).toEqual({ kind: "page", view, code: true });
      const page = browser.opened[0] as string;
      expect(new URL(page).searchParams.get("redirect_uri")).toBe(
        "https://platform.claude.com/oauth/code/callback",
      );
      // Only a whole code, only while the session waits for one.
      expect(sessions.code("claude", started.session, "abc")).toBe(
        "invalid-code",
      );
      expect(sessions.code("claude", "0".repeat(32), codeOfPage(page))).toBe(
        "not-waiting",
      );
      expect(sessions.code("claude", started.session, codeOfPage(page))).toBe(
        "accepted",
      );
      const done = await settle(sessions, "claude", started.session);
      expect(done.kind).toBe("signed-in");
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "a wrong code ends the sign-in as the CLI ends it",
  async () => {
    const opened = await scratch(["claude"]);
    await writeFile(join(opened.home, "claude.no-browser"), "");
    const { sessions } = sessionsFor(opened, {
      signInPage: environmentBrowser().page,
    });
    try {
      const started = await sessions.start("claude");
      if (started.kind !== "pending") throw new Error("Expected pending");
      expect(sessions.code("claude", started.session, "wrong-code#state")).toBe(
        "accepted",
      );
      expect(await settle(sessions, "claude", started.session)).toEqual({
        kind: "failed",
        tool: "claude",
        reason: "tool-exit",
      });
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "on a computer of one's own nothing is set: the CLI opens its browser, and the printed page is offered beside it",
  async () => {
    const opened = await scratch();
    const { sessions } = sessionsFor(opened);
    try {
      const codex = await sessions.start("codex");
      if (codex.kind !== "pending" || codex.challenge?.kind !== "page")
        throw new Error("Expected a page");
      const page = codex.challenge.url as string;
      expect(codex.challenge).toEqual({ kind: "page", url: page, code: false });
      expect(new URL(page).hostname).toBe("auth.openai.com");
      // After Codex's own `account/read`, the sign-in.
      const call = (await calls(opened.home, "codex")).find(
        (entry) => entry.args[0] === "login",
      );
      expect(call).toEqual({ args: ["login"], browser: null });
      expect(await returnFromPage(page)).toBe(200);
      expect((await settle(sessions, "codex", codex.session)).kind).toBe(
        "signed-in",
      );
      // Switching to Claude requires explicit manual sign-out of Codex first.
      expect(await sessions.logout("codex")).toEqual({
        kind: "logged-out",
        tool: "codex",
        revocation: "local-only",
      });
      // Claude prints its code page: offered with the code's field.
      const claude = await sessions.start("claude");
      if (claude.kind !== "pending" || claude.challenge?.kind !== "page")
        throw new Error("Expected a page");
      expect(claude.challenge.code).toBe(true);
      expect(claude.challenge.view).toBeUndefined();
      expect(
        new URL(claude.challenge.url as string).searchParams.get(
          "redirect_uri",
        ),
      ).toBe("https://platform.claude.com/oauth/code/callback");
      sessions.cancel("claude", claude.session);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "the T3 refresh names every AI CLI signed in now",
  async () => {
    const opened = await scratch();
    const browser = environmentBrowser();
    const { sessions, reloads } = sessionsFor(opened, {
      signInPage: browser.page,
    });
    try {
      const started = await sessions.start("codex");
      if (started.kind !== "pending") throw new Error("Expected pending");
      // If Claude signed in out-of-band before the callback finishes, T3 refresh
      // still reports both without modifying existing credentials.
      await mkdir(join(opened.home, ".claude"), { recursive: true });
      await writeFile(join(opened.home, ".claude", ".credentials.json"), "{}");
      await returnFromPage(browser.opened[0] as string);
      expect((await settle(sessions, "codex", started.session)).kind).toBe(
        "signed-in",
      );
      expect(reloads).toEqual([["codex", ["codex", "claude"]]]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "nothing starts on a Remote Environment without its Environment browser",
  async () => {
    const opened = await scratch();
    const { sessions, journal } = sessionsFor(opened, {
      signInPage: { kind: "none" },
    });
    try {
      for (const tool of ["codex", "claude"])
        expect(await sessions.start(tool)).toEqual({
          kind: "blocked",
          tool,
          reason: "no-environment-browser",
        });
      // Neither CLI ran.
      expect(await calls(opened.home, "codex")).toEqual([]);
      expect(await calls(opened.home, "claude")).toEqual([]);
      expect(journal).toEqual([
        { tool: "codex", event: "start" },
        {
          tool: "codex",
          event: "end",
          outcome: "blocked",
          reason: "no-environment-browser",
        },
        { tool: "claude", event: "start" },
        {
          tool: "claude",
          event: "end",
          outcome: "blocked",
          reason: "no-environment-browser",
        },
      ]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "Codex is asked afresh right before its CLI: an active account blocks another login until manual logout, and an answer that cannot be read starts nothing",
  async () => {
    const opened = await scratch(["codex"]);
    const { sessions, journal } = sessionsFor(opened, {
      signInPage: environmentBrowser().page,
    });
    const logins = async () =>
      (await calls(opened.home, "codex")).filter(
        (call) => call.args[0] === "login",
      ).length;
    try {
      // Signed out: the sign-in starts.
      const first = await sessions.start("codex");
      expect(first.kind).toBe("pending");
      if (first.kind === "pending") sessions.cancel("codex", first.session);
      expect(await logins()).toBe(1);
      // Once Codex is signed in, starting another login is blocked until manual
      // sign-out; `codex login` does not run and credentials are untouched.
      await mkdir(join(opened.home, ".codex"), { recursive: true });
      await writeFile(join(opened.home, ".codex", "auth.json"), "{}");
      expect(await sessions.start("codex")).toEqual({
        kind: "blocked",
        tool: "codex",
        reason: "already-signed-in",
      });
      // Explicit manual sign-out removes credentials and verifies with app-server.
      expect(await sessions.logout("codex")).toEqual({
        kind: "logged-out",
        tool: "codex",
        revocation: "local-only",
      });
      // An app-server that does not answer: not known, so nothing starts.
      await writeFile(join(opened.home, "codex.no-answer"), "");
      expect(await sessions.start("codex")).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "provider-unknown",
      });
      expect(await logins()).toBe(1);
      expect(
        (await calls(opened.home, "codex")).map((call) => call.args[0]),
      ).toEqual([
        "app-server",
        "login",
        "app-server",
        "logout",
        "app-server",
        "app-server",
      ]);
      expect(journal.filter((entry) => entry.event === "end")).toEqual([
        { tool: "codex", event: "end", outcome: "cancelled" },
        {
          tool: "codex",
          event: "end",
          outcome: "blocked",
          reason: "already-signed-in",
        },
        {
          tool: "codex",
          event: "end",
          outcome: "failed",
          reason: "provider-unknown",
        },
      ]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "a stored ChatGPT sign-in that OpenAI revoked starts a new sign-in, by page and by code, and the new one replaces it",
  async () => {
    const opened = await scratch(["codex"]);
    const { sessions, journal } = sessionsFor(opened, {
      signInPage: environmentBrowser().page,
    });
    try {
      // Codex holds a sign-in whose refresh token was revoked: its status
      // says signed in, its account/read answers the error.
      await mkdir(join(opened.home, ".codex"), { recursive: true });
      await writeFile(
        join(opened.home, ".codex", "auth.json"),
        JSON.stringify({ tokens: { id_token: "old" } }),
      );
      await writeFile(join(opened.home, "codex.revoked"), "");
      const first = await sessions.start("codex");
      expect(first.kind).toBe("pending");
      if (first.kind === "pending") sessions.cancel("codex", first.session);
      // By code, where the page cannot be finished.
      const byCode = await sessions.start("codex", { deviceCode: true });
      expect(byCode).toMatchObject({
        kind: "pending",
        tool: "codex",
        challenge: { kind: "device-code", code: fakeAi.deviceCode },
      });
      // The person enters the code: signed in, the revoked one replaced.
      if (byCode.kind !== "pending") throw new Error("not pending");
      await writeFile(join(opened.home, "codex.approve"), "");
      expect(await settle(sessions, "codex", byCode.session)).toMatchObject({
        kind: "signed-in",
        tool: "codex",
      });
      expect(await gone(join(opened.home, "codex.revoked"))).toBe(true);
      expect(
        (await calls(opened.home, "codex")).map((call) => call.args.join(" ")),
      ).toEqual([
        "app-server",
        "login",
        "app-server",
        "login --device-auth",
        "login status",
      ]);
      expect(
        journal.some(
          (entry) =>
            entry.event === "end" &&
            "reason" in entry &&
            entry.reason === "provider-unknown",
        ),
      ).toBe(false);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "a page on another host is never opened, and an Environment browser that does not open it stops the CLI",
  async () => {
    const opened = await scratch(["codex"]);
    try {
      await writeFile(join(opened.home, "codex.page"), "");
      const foreign = environmentBrowser();
      const first = sessionsFor(opened, { signInPage: foreign.page });
      expect(await first.sessions.start("codex")).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "unexpected-url",
      });
      expect(foreign.opened).toEqual([]);
      const pid = Number(
        await readFile(join(opened.home, "codex.pid"), "utf8"),
      );
      await waitFor(() => !alive(pid));
      await first.sessions.close();
      await rm(join(opened.home, "codex.page"));
      const refusing = environmentBrowser(false);
      const second = sessionsFor(opened, { signInPage: refusing.page });
      expect(await second.sessions.start("codex")).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "browser-unavailable",
      });
      expect(refusing.opened).toHaveLength(1);
      const next = Number(
        await readFile(join(opened.home, "codex.pid"), "utf8"),
      );
      await waitFor(() => !alive(next));
      await second.sessions.close();
    } finally {
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "a CLI that ends without its sign-in fails, and so does one whose status does not confirm it",
  async () => {
    const opened = await scratch(["codex"]);
    try {
      await writeFile(join(opened.home, "codex.fail"), "");
      const first = sessionsFor(opened, {
        signInPage: environmentBrowser().page,
      });
      expect(await first.sessions.start("codex")).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "tool-exit",
      });
      await first.sessions.close();
      await rm(join(opened.home, "codex.fail"));
      await writeFile(join(opened.home, "codex.unconfirmed"), "");
      const browser = environmentBrowser();
      const second = sessionsFor(opened, { signInPage: browser.page });
      const started = await second.sessions.start("codex");
      if (started.kind !== "pending") throw new Error("Expected pending");
      await returnFromPage(browser.opened[0] as string);
      expect(await settle(second.sessions, "codex", started.session)).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "not-confirmed",
      });
      expect(second.reloads).toEqual([]);
      await second.sessions.close();
    } finally {
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "cancel ends the CLI and removes the stand-in; nothing of the page or the code stays in a file",
  async () => {
    const opened = await scratch();
    await writeFile(join(opened.home, "claude.no-browser"), "");
    const browser = environmentBrowser();
    const { sessions, journal } = sessionsFor(opened, {
      signInPage: browser.page,
    });
    try {
      const started = await sessions.start("claude");
      if (started.kind !== "pending") throw new Error("Expected pending");
      const page = browser.opened[0] as string;
      const pid = Number(
        await readFile(join(opened.home, "claude.pid"), "utf8"),
      );
      const [call] = await calls(opened.home, "claude");
      const directory = String(call?.browser).replace(/\/browser$/, "");
      expect(sessions.cancel("claude", started.session)).toEqual({
        kind: "cancelled",
        tool: "claude",
      });
      await waitFor(() => !alive(pid));
      await waitFor(() => gone(directory));
      // Neither the page's state nor a code is in any file here but the
      // fake CLI's own record of its call.
      const state = new URL(page).searchParams.get("state") as string;
      const walk = async (current: string): Promise<string[]> =>
        (
          await Promise.all(
            (
              await readdir(current, { withFileTypes: true })
            ).map((entry) =>
              entry.isDirectory()
                ? walk(join(current, entry.name))
                : [join(current, entry.name)],
            ),
          )
        ).flat();
      for (const file of await walk(opened.home))
        expect([file, (await readFile(file, "utf8")).includes(state)]).toEqual([
          file,
          false,
        ]);
      expect(JSON.stringify(journal).includes(state)).toBe(false);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

// ChatGPT's sign-in by code (root decision 0201 point 10, F19's addendum of
// 2026-10-21): `codex login --device-auth`, a quieter fallback beside the
// browser sign-in, for a person who finishes it on any device.

const devicePage = "https://auth.openai.com/codex/device";

posixTest(
  "ChatGPT by code: `codex login --device-auth` without the stand-in BROWSER; the exact page and the code, free of colour codes, for 15 minutes and never journaled; entered, the CLI's status and the services sign it in",
  async () => {
    const opened = await scratch(["codex"]);
    const browser = environmentBrowser();
    const at = Date.parse("2026-10-21T08:00:00.000Z");
    const { sessions, journal, reloads } = sessionsFor(opened, {
      signInPage: browser.page,
      now: () => at,
    });
    try {
      const started = await sessions.start("codex", { deviceCode: true });
      if (started.kind !== "pending") throw new Error("Expected pending");
      expect(started.challenge).toEqual({
        kind: "device-code",
        url: devicePage,
        code: fakeAi.deviceCode,
      });
      // The code is valid for 15 minutes, and the session as long.
      expect(started.expiresAt).toBe("2026-10-21T08:15:00.000Z");
      // The person opens the page on any device: nothing opens here.
      expect(browser.opened).toEqual([]);
      const call = (await calls(opened.home, "codex")).find(
        (entry) => entry.args[0] === "login",
      );
      expect(call).toEqual({ args: ["login", "--device-auth"], browser: null });
      // The person enters the code on OpenAI's page.
      await writeFile(join(opened.home, "codex.approve"), "");
      const done = await settle(sessions, "codex", started.session);
      expect(done).toEqual({
        kind: "signed-in",
        tool: "codex",
        services: { t3: { state: "not-installed" } },
      });
      expect(reloads).toEqual([["codex", ["codex"]]]);
      // Its sign-in lands where `codex login status` reads it.
      expect(
        await stat(join(opened.home, ".codex", "auth.json")).then(() => true),
      ).toBe(true);
      expect(journal).toEqual([
        { tool: "codex", event: "start" },
        { tool: "codex", event: "end", outcome: "signed-in" },
      ]);
      expect(JSON.stringify(journal).includes(fakeAi.deviceCode)).toBe(false);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "by code needs no Environment browser; Claude and the catalog tools have no sign-in by code",
  async () => {
    const opened = await scratch();
    const { sessions } = sessionsFor(opened, {
      signInPage: { kind: "none" },
    });
    try {
      // The browser sign-in cannot start here; the one by code can.
      expect(await sessions.start("codex")).toEqual({
        kind: "blocked",
        tool: "codex",
        reason: "no-environment-browser",
      });
      const started = await sessions.start("codex", { deviceCode: true });
      expect(started).toMatchObject({
        kind: "pending",
        tool: "codex",
        challenge: { kind: "device-code", url: devicePage },
      });
      if (started.kind === "pending") sessions.cancel("codex", started.session);
      for (const tool of ["claude", "gh", "composio", "wacli"])
        await expect(
          sessions.start(tool, { deviceCode: true }),
        ).rejects.toThrow();
      // Claude's login CLI never ran (only status probe during codex's pre-check).
      expect(
        (await calls(opened.home, "claude")).filter(
          (entry) => entry.args[1] === "login",
        ),
      ).toEqual([]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "by code too, an already active AI account refuses it and an answer that cannot be read starts nothing",
  async () => {
    const opened = await scratch(["codex"]);
    const { sessions } = sessionsFor(opened);
    try {
      await mkdir(join(opened.home, ".codex"), { recursive: true });
      await writeFile(join(opened.home, ".codex", "auth.json"), "{}");
      expect(await sessions.start("codex", { deviceCode: true })).toEqual({
        kind: "blocked",
        tool: "codex",
        reason: "already-signed-in",
      });
      await rm(join(opened.home, ".codex", "auth.json"));
      await writeFile(join(opened.home, "codex.no-answer"), "");
      expect(await sessions.start("codex", { deviceCode: true })).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "provider-unknown",
      });
      expect(
        (await calls(opened.home, "codex")).map((call) => call.args[0]),
      ).toEqual(["app-server", "app-server"]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "by code: a page on another host stops the CLI, never entered it expires, cancel stops it, and a CLI that ends without the sign-in fails",
  async () => {
    const opened = await scratch(["codex"]);
    const pid = async () =>
      Number(await readFile(join(opened.home, "codex.pid"), "utf8"));
    try {
      // Another page than OpenAI's page for the code.
      await writeFile(join(opened.home, "codex.page"), "");
      const foreign = sessionsFor(opened);
      expect(
        await foreign.sessions.start("codex", { deviceCode: true }),
      ).toEqual({ kind: "failed", tool: "codex", reason: "unexpected-url" });
      const first = await pid();
      await waitFor(() => !alive(first));
      await foreign.sessions.close();
      await rm(join(opened.home, "codex.page"));
      // Never entered: the session ends when the code does.
      const expiring = sessionsFor(opened, {
        lifetimes: { "codex-device": 500 },
      });
      const waiting = await expiring.sessions.start("codex", {
        deviceCode: true,
      });
      if (waiting.kind !== "pending") throw new Error("Expected pending");
      expect(await settle(expiring.sessions, "codex", waiting.session)).toEqual(
        { kind: "expired", tool: "codex" },
      );
      const second = await pid();
      await waitFor(() => !alive(second));
      expect(expiring.journal.at(-1)).toEqual({
        tool: "codex",
        event: "end",
        outcome: "expired",
      });
      await expiring.sessions.close();
      // Zrušit: the CLI is stopped.
      const cancelled = sessionsFor(opened);
      const running = await cancelled.sessions.start("codex", {
        deviceCode: true,
      });
      if (running.kind !== "pending") throw new Error("Expected pending");
      const third = await pid();
      expect(cancelled.sessions.cancel("codex", running.session)).toEqual({
        kind: "cancelled",
        tool: "codex",
      });
      await waitFor(() => !alive(third));
      await cancelled.sessions.close();
      // A CLI that cannot ask for a code, and one whose status does not
      // confirm the sign-in.
      await writeFile(join(opened.home, "codex.fail"), "");
      const failing = sessionsFor(opened);
      expect(
        await failing.sessions.start("codex", { deviceCode: true }),
      ).toEqual({ kind: "failed", tool: "codex", reason: "tool-exit" });
      await failing.sessions.close();
      await rm(join(opened.home, "codex.fail"));
      await writeFile(join(opened.home, "codex.unconfirmed"), "");
      const unconfirmed = sessionsFor(opened);
      const entered = await unconfirmed.sessions.start("codex", {
        deviceCode: true,
      });
      if (entered.kind !== "pending") throw new Error("Expected pending");
      await writeFile(join(opened.home, "codex.approve"), "");
      expect(
        await settle(unconfirmed.sessions, "codex", entered.session),
      ).toEqual({ kind: "failed", tool: "codex", reason: "not-confirmed" });
      expect(unconfirmed.reloads).toEqual([]);
      await unconfirmed.sessions.close();
    } finally {
      await opened.close();
    }
  },
  30_000,
);

posixTest(
  "a frozen ChatGPT page expires with only the attempt and outcome in the journal",
  async () => {
    const opened = await scratch(["codex"]);
    const { sessions, journal, reloads } = sessionsFor(opened, {
      signInPage: environmentBrowser().page,
      lifetimes: { codex: 2_000 },
    });
    try {
      const started = await sessions.start("codex");
      if (started.kind !== "pending") throw new Error("Expected pending");
      expect(started.challenge?.kind).toBe("page");
      expect(await settle(sessions, "codex", started.session)).toEqual({
        kind: "expired",
        tool: "codex",
      });
      expect(reloads).toEqual([]);
      expect(journal).toEqual([
        { tool: "codex", event: "start" },
        { tool: "codex", event: "end", outcome: "expired" },
      ]);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "each provider allows one active account independently (Codex, Claude and Antigravity can coexist), a second account for the same provider requires manual sign-out, and policy blocks restricted CLIs",
  async () => {
    const opened = await scratch();
    const { sessions } = sessionsFor(opened, {
      systemConfigDir: opened.home,
      platform: "linux",
      signInPage: environmentBrowser().page,
    });
    try {
      // Signed-in Codex blocks a second Codex login without touching Codex
      // credentials, while allowing Claude to sign in alongside Codex.
      await mkdir(join(opened.home, ".codex"), { recursive: true });
      await writeFile(join(opened.home, ".codex", "auth.json"), "{}");
      expect(await sessions.start("codex")).toEqual({
        kind: "blocked",
        tool: "codex",
        reason: "already-signed-in",
      });
      expect(
        await readFile(join(opened.home, ".codex", "auth.json"), "utf8"),
      ).toBe("{}");
      const claudeBesideCodex = await sessions.start("claude");
      expect(claudeBesideCodex.kind).toBe("pending");
      if (claudeBesideCodex.kind === "pending")
        sessions.cancel("claude", claudeBesideCodex.session);
      // Explicit manual sign-out of Codex unblocks Codex again.
      expect(await sessions.logout("codex")).toEqual({
        kind: "logged-out",
        tool: "codex",
        revocation: "local-only",
      });
      const codexAgain = await sessions.start("codex");
      expect(codexAgain.kind).toBe("pending");
      if (codexAgain.kind === "pending")
        sessions.cancel("codex", codexAgain.session);
      // Signed-in Claude blocks a second Claude login, while allowing Codex.
      await mkdir(join(opened.home, ".claude"), { recursive: true });
      await writeFile(join(opened.home, ".claude", ".credentials.json"), "{}");
      expect(await sessions.start("claude")).toEqual({
        kind: "blocked",
        tool: "claude",
        reason: "already-signed-in",
      });
      const codexBesideClaude = await sessions.start("codex");
      expect(codexBesideClaude.kind).toBe("pending");
      if (codexBesideClaude.kind === "pending")
        sessions.cancel("codex", codexBesideClaude.session);
      expect(await sessions.logout("claude")).toEqual({
        kind: "logged-out",
        tool: "claude",
        revocation: "local-only",
      });
      // Signed-in Antigravity does not block Codex or Claude.
      await mkdir(join(opened.home, ".t3", "userdata"), { recursive: true });
      await mkdir(join(opened.home, ".t3", "caches"), { recursive: true });
      await writeFile(
        join(opened.home, ".t3", "userdata", "settings.json"),
        JSON.stringify({
          providerInstances: {
            "ag-1": { driver: "antigravity", enabled: true },
          },
        }),
      );
      await writeFile(
        join(opened.home, ".t3", "caches", "ag-1.json"),
        JSON.stringify({
          driver: "antigravity",
          instanceId: "ag-1",
          enabled: true,
          installed: true,
          status: "ready",
          auth: { status: "authenticated", email: "ag@example.com" },
        }),
      );
      const codexBesideAg = await sessions.start("codex");
      expect(codexBesideAg.kind).toBe("pending");
      if (codexBesideAg.kind === "pending")
        sessions.cancel("codex", codexBesideAg.session);
      const claudeBesideAg = await sessions.start("claude");
      expect(claudeBesideAg.kind).toBe("pending");
      if (claudeBesideAg.kind === "pending")
        sessions.cancel("claude", claudeBesideAg.session);
      // ManagedPolicy blocks restricted providers while leaving allowed ones usable.
      await mkdir(join(opened.home, "t3code"), { recursive: true });
      await writeFile(
        join(opened.home, "t3code", "policy.json"),
        JSON.stringify({
          limits: { providers: { allowedDrivers: ["codex"] } },
        }),
      );
      expect(await sessions.start("claude")).toEqual({
        kind: "blocked",
        tool: "claude",
        reason: "policy-restricted",
      });
      // Policy forbids Claude, and even if Claude is signed in or unreadable,
      // allowed Codex can still sign in while Claude stays blocked/sign-outable.
      await writeFile(join(opened.home, ".claude", ".credentials.json"), "{}");
      const codexAllowed = await sessions.start("codex");
      expect(codexAllowed.kind).toBe("pending");
      if (codexAllowed.kind === "pending")
        sessions.cancel("codex", codexAllowed.session);
      expect(await sessions.logout("claude")).toEqual({
        kind: "logged-out",
        tool: "claude",
        revocation: "local-only",
      });
      await writeFile(join(opened.home, "claude.no-answer"), "");
      const codexWithClaudeUnknown = await sessions.start("codex");
      expect(codexWithClaudeUnknown.kind).toBe("pending");
      if (codexWithClaudeUnknown.kind === "pending")
        sessions.cancel("codex", codexWithClaudeUnknown.session);
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);

posixTest(
  "per-provider AI sign-in lock serializes the same provider across different XDG_STATE_HOME values, 0500 lock dirs, and parent SIGKILL without blocking other providers",
  async () => {
    const opened = await scratch();
    const { sessions } = sessionsFor(opened, {
      xdg: { XDG_STATE_HOME: join(opened.home, "xdg-caller") },
      systemConfigDir: opened.home,
      platform: "linux",
      signInPage: environmentBrowser().page,
    });
    const spawnHolder = async (xdgStateHome: string) => {
      const holder = Bun.spawn(
        [
          process.execPath,
          "-e",
          `
import { createLoginSessions } from "./src/tools/login.ts";
import { runTool } from "./src/tools/status.ts";
const sessions = createLoginSessions({
  path: process.env.TEST_PATH,
  home: process.env.HOME,
  xdg: { XDG_STATE_HOME: process.env.XDG_STATE_HOME },
  systemConfigDir: process.env.HOME,
  platform: process.platform,
  run: runTool,
  signInPage: { kind: "own" },
  firstChallengeMs: 5_000,
});
const started = await sessions.start("codex");
if (started.kind !== "pending" || started.challenge?.kind !== "page" || !started.challenge.url) {
  console.error(JSON.stringify(started));
  process.exit(2);
}
console.log("LOCKED " + started.challenge.url);
await new Promise((resolve) => setTimeout(resolve, 20_000));
await sessions.close();
          `,
        ],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            HOME: opened.home,
            XDG_STATE_HOME: xdgStateHome,
            TEST_PATH: opened.path,
          },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const reader = holder.stdout.getReader();
      let out = "";
      const deadline = Date.now() + 10_000;
      while (!out.includes("\n")) {
        if (Date.now() > deadline)
          throw new Error(`Holder did not lock: ${out}`);
        const chunk = await reader.read();
        if (chunk.done)
          throw new Error(
            `Holder exited early: ${await new Response(holder.stderr).text()}`,
          );
        out += new TextDecoder().decode(chunk.value);
      }
      reader.releaseLock();
      const line = out.trim();
      if (!line.startsWith("LOCKED "))
        throw new Error(`Unexpected holder output: ${line}`);
      const codexPid = Number(
        (await readFile(join(opened.home, "codex.pid"), "utf8")).trim(),
      );
      return { holder, url: line.slice("LOCKED ".length), codexPid };
    };
    const killOrphan = (pid: number) => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
      }
    };
    try {
      // Same-process mutual exclusion for the SAME provider; another provider
      // (Claude) can sign in concurrently without colliding with Codex.
      const codex = await sessions.start("codex");
      if (codex.kind !== "pending") throw new Error("Expected pending codex");
      expect(await sessions.start("codex")).toEqual({
        kind: "blocked",
        tool: "codex",
        reason: "sign-in-in-progress",
      });
      const concurrentClaude = await sessions.start("claude");
      expect(concurrentClaude.kind).toBe("pending");
      if (concurrentClaude.kind === "pending")
        sessions.cancel("claude", concurrentClaude.session);
      // Cancel releases Codex's lock once the cancelled CLI exits.
      expect(sessions.cancel("codex", codex.session)).toEqual({
        kind: "cancelled",
        tool: "codex",
      });
      // Failing CLI releases its provider lock immediately.
      await writeFile(join(opened.home, "codex.fail"), "");
      expect(await sessions.start("codex")).toEqual({
        kind: "failed",
        tool: "codex",
        reason: "tool-exit",
      });
      await rm(join(opened.home, "codex.fail"));
      const again = await sessions.start("codex");
      if (again.kind !== "pending") throw new Error("Expected pending codex");
      sessions.cancel("codex", again.session);

      // Cross-process mutual exclusion for Codex across DIFFERENT
      // XDG_STATE_HOME values on the same HOME, with a READ-ONLY (0500) lock
      // directory, AND surviving parent SIGKILL while the detached login CLI
      // continues running and can still complete sign-in.
      const lockDir = join(
        await realpath(opened.home),
        ".local",
        "state",
        "lazurio",
        "ai-login-codex.lock",
      );
      await chmod(lockDir, 0o500);
      try {
        const first = await spawnHolder(join(opened.home, "xdg-holder-1"));
        try {
          expect(await sessions.start("codex")).toEqual({
            kind: "blocked",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          // Direction 1 (login running in Process A -> logout in Process B):
          // logout for Codex must NOT return logged-out while Process A's
          // Codex sign-in is still active.
          expect(await sessions.logout("codex")).toEqual({
            kind: "logout-failed",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          // Claude has its own provider lock and is not blocked by Codex.
          const claudeDuringHolder = await sessions.start("claude");
          expect(claudeDuringHolder.kind).toBe("pending");
          if (claudeDuringHolder.kind === "pending")
            sessions.cancel("claude", claudeDuringHolder.session);

          // Force-kill the parent process (SIGKILL): its detached login CLI
          // keeps running and must keep blocking BOTH Codex login and Codex
          // logout even when the lock directory is 0500 (not writable).
          first.holder.kill("SIGKILL");
          await first.holder.exited;
          expect(alive(first.codexPid)).toBe(true);
          expect(await sessions.start("codex")).toEqual({
            kind: "blocked",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          expect(await sessions.logout("codex")).toEqual({
            kind: "logout-failed",
            tool: "codex",
            reason: "sign-in-in-progress",
          });

          // The orphaned login CLI completes its OAuth callback and exits:
          // once it exits, the wrapper closes fd 3, the kernel releases flock,
          // and the next Codex login sees Codex already signed in (never two
          // Codex accounts).
          expect(await returnFromPage(first.url)).toBe(200);
          await waitFor(() => !alive(first.codexPid));
          await Bun.sleep(50);
          expect(await sessions.start("codex")).toEqual({
            kind: "blocked",
            tool: "codex",
            reason: "already-signed-in",
          });
        } finally {
          first.holder.kill("SIGKILL");
          await first.holder.exited;
          killOrphan(first.codexPid);
        }

        // Direction 2 (logout running in Process A -> login/logout in Process B):
        // start a cross-process Codex logout held open via codex.logout-wait;
        // while it runs, Codex login and Codex logout in this process are both
        // blocked with sign-in-in-progress, while Claude remains unblocked.
        await writeFile(join(opened.home, "codex.logout-wait"), "");
        const logoutHolder = Bun.spawn(
          [
            process.execPath,
            "-e",
            `
import { createLoginSessions } from "./src/tools/login.ts";
import { runTool } from "./src/tools/status.ts";
const sessions = createLoginSessions({
  path: process.env.TEST_PATH,
  home: process.env.HOME,
  xdg: { XDG_STATE_HOME: process.env.XDG_STATE_HOME },
  systemConfigDir: process.env.HOME,
  platform: process.platform,
  run: runTool,
  signInPage: { kind: "own" },
  firstChallengeMs: 5_000,
});
const res = await sessions.logout("codex");
console.log(JSON.stringify(res));
await sessions.close();
            `,
          ],
          {
            cwd: process.cwd(),
            env: {
              ...process.env,
              HOME: opened.home,
              XDG_STATE_HOME: join(opened.home, "xdg-logout"),
              TEST_PATH: opened.path,
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        try {
          await waitFor(() =>
            stat(join(opened.home, "codex.logout-started"))
              .then(() => true)
              .catch(() => false),
          );
          expect(await sessions.start("codex")).toEqual({
            kind: "blocked",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          expect(await sessions.logout("codex")).toEqual({
            kind: "logout-failed",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          const claudeDuringLogout = await sessions.start("claude");
          expect(claudeDuringLogout.kind).toBe("pending");
          if (claudeDuringLogout.kind === "pending")
            sessions.cancel("claude", claudeDuringLogout.session);
          await rm(join(opened.home, "codex.logout-wait"), { force: true });
          const logoutOut = (
            await new Response(logoutHolder.stdout).text()
          ).trim();
          expect(await logoutHolder.exited).toBe(0);
          expect(JSON.parse(logoutOut)).toEqual({
            kind: "logged-out",
            tool: "codex",
            revocation: "local-only",
          });
        } finally {
          await rm(join(opened.home, "codex.logout-wait"), { force: true });
          await rm(join(opened.home, "codex.logout-started"), { force: true });
          logoutHolder.kill("SIGKILL");
          await logoutHolder.exited;
        }

        // Now that Process A's logout finished, verify parent SIGKILL
        // immediately after CLI spawn (before sessions.start() returns a
        // challenge): there is no post-spawn recording window, and once the
        // orphaned CLI dies without signing in, Codex's lock releases.
        const loginsBefore = (await calls(opened.home, "codex")).filter(
          (c) => c.args[0] === "login",
        ).length;
        await rm(join(opened.home, "codex.pid"), { force: true });
        const earlyHolder = Bun.spawn(
          [
            process.execPath,
            "-e",
            `
import { createLoginSessions } from "./src/tools/login.ts";
import { runTool } from "./src/tools/status.ts";
const sessions = createLoginSessions({
  path: process.env.TEST_PATH,
  home: process.env.HOME,
  xdg: { XDG_STATE_HOME: process.env.XDG_STATE_HOME },
  systemConfigDir: process.env.HOME,
  platform: process.platform,
  run: runTool,
  signInPage: { kind: "own" },
  firstChallengeMs: 5_000,
});
await sessions.start("codex");
await new Promise((resolve) => setTimeout(resolve, 20_000));
            `,
          ],
          {
            cwd: process.cwd(),
            env: {
              ...process.env,
              HOME: opened.home,
              XDG_STATE_HOME: join(opened.home, "xdg-holder-2"),
              TEST_PATH: opened.path,
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        let earlyCodexPid = 0;
        try {
          await waitFor(async () => {
            const loginCount = (await calls(opened.home, "codex")).filter(
              (c) => c.args[0] === "login",
            ).length;
            if (loginCount <= loginsBefore) return false;
            try {
              const raw = (
                await readFile(join(opened.home, "codex.pid"), "utf8")
              ).trim();
              earlyCodexPid = Number(raw);
              return Number.isInteger(earlyCodexPid) && earlyCodexPid > 0;
            } catch {
              return false;
            }
          });
          earlyHolder.kill("SIGKILL");
          await earlyHolder.exited;
          expect(alive(earlyCodexPid)).toBe(true);
          expect(await sessions.start("codex")).toEqual({
            kind: "blocked",
            tool: "codex",
            reason: "sign-in-in-progress",
          });
          killOrphan(earlyCodexPid);
          await waitFor(() => !alive(earlyCodexPid));
          await Bun.sleep(50);
        } finally {
          earlyHolder.kill("SIGKILL");
          await earlyHolder.exited;
          if (earlyCodexPid > 0) killOrphan(earlyCodexPid);
        }

        const afterExit = await sessions.start("codex");
        expect(afterExit.kind).toBe("pending");
        if (afterExit.kind === "pending")
          sessions.cancel("codex", afterExit.session);
      } finally {
        await chmod(lockDir, 0o700).catch(() => undefined);
      }

      // A symlinked provider lock directory is refused fail-closed without spawning.
      await sessions.close();
      await rm(lockDir, { recursive: true, force: true });
      const outside = join(opened.home, "outside-lock");
      await mkdir(outside, { recursive: true });
      await symlink(outside, lockDir);
      const symlinked = sessionsFor(opened, {
        systemConfigDir: opened.home,
        platform: "linux",
        signInPage: environmentBrowser().page,
      });
      try {
        expect(await symlinked.sessions.start("codex")).toEqual({
          kind: "failed",
          tool: "codex",
          reason: "provider-unknown",
        });
      } finally {
        await symlinked.sessions.close();
      }
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  30_000,
);

posixTest(
  "AI manual logout fails closed when credentials remain or the post-logout probe cannot verify signed-out",
  async () => {
    const opened = await scratch();
    const { sessions } = sessionsFor(opened, {
      systemConfigDir: opened.home,
      platform: "linux",
      signInPage: environmentBrowser().page,
    });
    try {
      // Codex logout exits 0 but credentials remain -> still-signed-in.
      await mkdir(join(opened.home, ".codex"), { recursive: true });
      await writeFile(join(opened.home, ".codex", "auth.json"), "{}");
      await writeFile(join(opened.home, "codex.logout-stuck"), "");
      expect(await sessions.logout("codex")).toEqual({
        kind: "logout-failed",
        tool: "codex",
        reason: "still-signed-in",
      });
      await rm(join(opened.home, "codex.logout-stuck"));

      // Codex logout exits 0 but post-logout probe returns unknown -> unconfirmed.
      await writeFile(join(opened.home, "codex.no-answer"), "");
      expect(await sessions.logout("codex")).toEqual({
        kind: "logout-failed",
        tool: "codex",
        reason: "unconfirmed",
      });
      await rm(join(opened.home, "codex.no-answer"));

      // Claude logout exits 0 but post-logout probe returns unknown -> unconfirmed.
      await mkdir(join(opened.home, ".claude"), { recursive: true });
      await writeFile(join(opened.home, ".claude", ".credentials.json"), "{}");
      await writeFile(join(opened.home, "claude.no-answer"), "");
      expect(await sessions.logout("claude")).toEqual({
        kind: "logout-failed",
        tool: "claude",
        reason: "unconfirmed",
      });
      await rm(join(opened.home, "claude.no-answer"));
    } finally {
      await sessions.close();
      await opened.close();
    }
  },
  20_000,
);
