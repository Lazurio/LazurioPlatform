import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { initializeFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { messages } from "../src/launchpad/messages";
import { startLaunchpad } from "../src/launchpad/server";
import { startView } from "../src/launchpad/start-view";
import {
  type AiProviderReading,
  aiState,
  antigravityReading,
  claudeReading,
  codexReading,
  enabledAntigravityInstances,
  parseAiAnswer,
} from "../src/tools/ai";
import {
  type Converse,
  converse,
  createAiProbe,
  readAi,
  readAntigravity,
} from "../src/tools/ai-probe";
import { runTool, type ToolRunner } from "../src/tools/status";

// The Environment's AI (root decision 0201 points 1, 3 and 6): Codex says it
// through its app-server's `account/read`, Claude Code through `claude auth
// status --json`, and Antigravity through Lazurio Chat's settings and caches.
// The pure rules, the probe over fake processes and over fake CLIs, and
// `GET /api/ai`.

const posixTest = test.skipIf(process.platform === "win32");

test("Codex's account/read: only a direct account counts as signed in", () => {
  expect(
    codexReading({
      account: { type: "chatgpt", email: "a@example.com", planType: "plus" },
      requiresOpenaiAuth: true,
    }),
  ).toEqual({
    provider: "codex",
    state: "signed-in",
    method: "chatgpt",
    account: "a@example.com",
  });
  expect(
    codexReading({ account: { type: "apiKey" }, requiresOpenaiAuth: true }),
  ).toEqual({ provider: "codex", state: "signed-in", method: "api-key" });
  expect(codexReading({ account: null, requiresOpenaiAuth: true })).toEqual({
    provider: "codex",
    state: "signed-out",
  });
  // requiresOpenaiAuth: false no longer creates a special "provided" state;
  // only a direct account counts as signed in.
  expect(codexReading({ account: null, requiresOpenaiAuth: false })).toEqual({
    provider: "codex",
    state: "signed-out",
  });
  expect(
    codexReading({
      account: { type: "chatgpt", email: "a@example.com" },
      requiresOpenaiAuth: false,
    }),
  ).toEqual({
    provider: "codex",
    state: "signed-in",
    method: "chatgpt",
    account: "a@example.com",
  });
  // An e-mail is a label only when it is one line and looks like one.
  expect(
    codexReading({
      account: { type: "chatgpt", email: "not an email\n" },
      requiresOpenaiAuth: true,
    }),
  ).toEqual({ provider: "codex", state: "signed-in", method: "chatgpt" });
  for (const result of [
    undefined,
    null,
    "account",
    { requiresOpenaiAuth: true },
    { account: { type: "other" }, requiresOpenaiAuth: true },
  ])
    expect(codexReading(result)).toEqual({
      provider: "codex",
      state: "unknown",
    });
});

// The errors Codex 0.167.1's `account/read` answers for an OpenAI sign-in
// that no longer works (ai.ts, `codexLapsedSignIn`).
const lapsedErrors = [
  {
    code: -32603,
    message:
      "Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.",
  },
  {
    code: -32603,
    message:
      "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
  },
  {
    code: -32603,
    message:
      "Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.",
  },
  {
    code: -32603,
    message:
      "Your access token could not be refreshed. Please log out and sign in again.",
  },
  {
    code: -32603,
    message:
      "Your access token could not be refreshed because you have since logged out or signed in to another account. Please sign in again.",
  },
  { code: -32603, message: "workspace routing discovery unauthorized (401)" },
  {
    code: -32600,
    message: "plan type is required for chatgpt authentication",
  },
];

test("Codex's account/read error: a sign-in that no longer works reads signed out, any other error is not known", () => {
  for (const error of lapsedErrors)
    expect(codexReading(undefined, error)).toEqual({
      provider: "codex",
      state: "signed-out",
      lapsed: true,
    });
  // Errors that say nothing about the sign-in, or cannot be read: whether
  // the Organization provides the AI is then not known (fail closed).
  for (const error of [
    { code: -32603, message: "workspace routing discovery failed" },
    { code: -32603, message: "workspace routing discovery timed out" },
    {
      code: -32603,
      message:
        "failed to load workspace requirements: cloud config: request timed out",
    },
    {
      code: -32600,
      message: "Server is draining; retry after reconnecting",
    },
    {
      code: -32600,
      message:
        "Bedrock API key auth is only supported by the Amazon Bedrock model provider",
    },
    { code: -32603, message: "" },
    { code: -32603 },
    "revoked",
    null,
  ])
    expect(codexReading(undefined, error)).toEqual({
      provider: "codex",
      state: "unknown",
    });
  // Signed out after a sign-in that no longer works is missing like any
  // other signed-out Codex; never the Organization's.
  expect(
    aiState([
      codexReading(undefined, lapsedErrors[0]),
      { provider: "claude", state: "signed-out" },
    ]),
  ).toBe("missing");
});

test("Claude Code's auth status: loggedIn, whatever the exit code", () => {
  expect(
    claudeReading(
      JSON.stringify({
        loggedIn: true,
        authMethod: "claude.ai",
        email: "a@example.com",
      }),
    ),
  ).toEqual({
    provider: "claude",
    state: "signed-in",
    account: "a@example.com",
  });
  expect(
    claudeReading(JSON.stringify({ loggedIn: false, authMethod: "none" })),
  ).toEqual({ provider: "claude", state: "signed-out" });
  for (const stdout of ["", "Logged in", "{}", '{"loggedIn":"yes"}'])
    expect(claudeReading(stdout)).toEqual({
      provider: "claude",
      state: "unknown",
    });
});

test("the Environment's AI: the Organization's first, then any sign-in; missing only when every CLI answered", () => {
  const codex = (state: AiProviderReading["state"]): AiProviderReading => ({
    provider: "codex",
    state,
  });
  const claude = (state: AiProviderReading["state"]): AiProviderReading => ({
    provider: "claude",
    state,
  });
  expect(aiState([codex("signed-in"), claude("signed-out")])).toBe("connected");
  expect(aiState([codex("signed-out"), claude("signed-in")])).toBe("connected");
  expect(aiState([codex("unknown"), claude("signed-in")])).toBe("connected");
  expect(aiState([codex("signed-out"), claude("not-installed")])).toBe(
    "missing",
  );
  expect(aiState([codex("not-installed"), claude("not-installed")])).toBe(
    "missing",
  );
  // One CLI did not answer: never claimed missing.
  expect(aiState([codex("signed-out"), claude("unknown")])).toBe("unknown");
  expect(aiState([])).toBe("unknown");
});

test("the route's answer, as the page reads it", () => {
  const answer = {
    kind: "ai",
    state: "connected",
    providers: [
      {
        provider: "codex",
        state: "signed-in",
        method: "chatgpt",
        account: "a@example.com",
      },
      { provider: "claude", state: "signed-out" },
      { provider: "future-cli", state: "whatever" },
    ],
  };
  expect(parseAiAnswer(answer)).toEqual({
    state: "connected",
    providers: [
      {
        provider: "codex",
        state: "signed-in",
        method: "chatgpt",
        account: "a@example.com",
      },
      { provider: "claude", state: "signed-out" },
    ],
  });
  // A sign-in that no longer works is carried to the page, only where the
  // CLI is signed out.
  expect(
    parseAiAnswer({
      kind: "ai",
      state: "missing",
      providers: [
        { provider: "codex", state: "signed-out", lapsed: true },
        { provider: "claude", state: "signed-in", lapsed: true },
      ],
    })?.providers,
  ).toEqual([
    { provider: "codex", state: "signed-out", lapsed: true },
    { provider: "claude", state: "signed-in" },
  ]);
  for (const wrong of [
    null,
    { ...answer, kind: "other" },
    { ...answer, state: "maybe" },
    { ...answer, providers: "none" },
    { ...answer, providers: [{ provider: "codex", state: "half" }] },
  ])
    expect(parseAiAnswer(wrong)).toBeNull();
});

async function scratch() {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "ai-status-")));
  const home = join(parent, "home");
  const bin = join(parent, "bin");
  await mkdir(home, { recursive: true });
  await mkdir(bin, { recursive: true });
  return { parent, home, bin };
}

posixTest(
  "the probe asks Codex's app-server once, without refreshing a token, as the operator with PATH and home",
  async () => {
    const { parent, home, bin } = await scratch();
    try {
      await writeFile(join(bin, "codex"), "#!/bin/sh\nexit 0\n", {
        mode: 0o755,
      });
      const asked: {
        command: readonly string[];
        env: Readonly<Record<string, string>>;
        input: string;
      }[] = [];
      const talk: Converse = async (command, env, input, until) => {
        asked.push({ command, env, input });
        const answer = JSON.stringify({
          id: 1,
          result: {
            account: { type: "chatgpt", email: "a@example.com" },
            requiresOpenaiAuth: true,
          },
        });
        expect(until('{"id":0,"result":{}}')).toBe(false);
        expect(until(answer)).toBe(true);
        return ['{"id":0,"result":{}}', answer];
      };
      const run: ToolRunner = async () => ({
        exitCode: 1,
        stdout: "",
        stderr: "",
      });
      const reading = await readAi(
        {
          path: bin,
          home,
          systemConfigDir: parent,
          platform: process.platform,
          run,
        },
        { converse: talk },
      );
      expect(reading).toEqual({
        state: "connected",
        providers: [
          {
            provider: "codex",
            state: "signed-in",
            method: "chatgpt",
            account: "a@example.com",
          },
          { provider: "claude", state: "not-installed" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });
      expect(asked).toHaveLength(1);
      expect(asked[0]?.command).toEqual([join(bin, "codex"), "app-server"]);
      expect(asked[0]?.env).toEqual({
        HOME: home,
        PATH: bin,
        USER: userInfo().username,
        LOGNAME: userInfo().username,
      });
      expect(
        asked[0]?.input
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line).method),
      ).toEqual(["initialize", "initialized", "account/read"]);
      expect(JSON.parse(asked[0]?.input.trim().split("\n")[2] ?? "")).toEqual({
        method: "account/read",
        id: 1,
        params: { refreshToken: false },
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

// A fake Codex whose app-server answers `account/read` with `result`, and a
// fake Claude Code that prints `claude`.
async function fakeClis(
  bin: string,
  result: unknown,
  claude: unknown,
): Promise<void> {
  await writeFile(
    join(bin, "codex"),
    `#!/bin/sh
[ "$1" = "app-server" ] || exit 2
while IFS= read -r line; do
  case "$line" in
    *'"account/read"'*) printf '%s\\n' '${JSON.stringify({ id: 1, result })}' ;;
    *'"initialize"'*) printf '%s\\n' '{"id":0,"result":{}}' ;;
  esac
done
`,
    { mode: 0o755 },
  );
  await writeFile(
    join(bin, "claude"),
    `#!/bin/sh
[ "$1 $2 $3" = "auth status --json" ] || exit 2
printf '%s\\n' '${JSON.stringify(claude)}'
${(claude as { loggedIn?: unknown }).loggedIn === true ? "exit 0" : "exit 1"}
`,
    { mode: 0o755 },
  );
}

posixTest(
  "over real processes: the app-server's answer, an early exit and silence",
  async () => {
    const { parent, home, bin } = await scratch();
    const environment = {
      path: `${bin}:/usr/bin:/bin`,
      home,
      systemConfigDir: parent,
      platform: process.platform,
      run: runTool,
    };
    try {
      await fakeClis(
        bin,
        {
          account: { type: "chatgpt", email: "a@example.com" },
          requiresOpenaiAuth: true,
        },
        { loggedIn: false, authMethod: "none" },
      );
      expect(await readAi(environment)).toEqual({
        state: "connected",
        providers: [
          {
            provider: "codex",
            state: "signed-in",
            method: "chatgpt",
            account: "a@example.com",
          },
          { provider: "claude", state: "signed-out" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });
      // Both signed out: missing.
      await fakeClis(
        bin,
        { account: null, requiresOpenaiAuth: true },
        { loggedIn: false },
      );
      expect((await readAi(environment)).state).toBe("missing");
      // A stored sign-in whose refresh token OpenAI revoked: account/read
      // answers an error (while `codex login status` still says signed
      // in). Signed out, so the sign-in is offered again.
      await writeFile(
        join(bin, "codex"),
        `#!/bin/sh
[ "$1" = "app-server" ] || exit 2
while IFS= read -r line; do
  case "$line" in
    *'"account/read"'*) printf '%s\\n' '${JSON.stringify({ id: 1, error: lapsedErrors[0] })}' ;;
    *'"initialize"'*) printf '%s\\n' '{"id":0,"result":{}}' ;;
  esac
done
`,
        { mode: 0o755 },
      );
      expect(await readAi(environment)).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "signed-out", lapsed: true },
          { provider: "claude", state: "signed-out" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });
      // A Codex that ends before it answers, or never answers: not known.
      await writeFile(join(bin, "codex"), "#!/bin/sh\nexit 0\n", {
        mode: 0o755,
      });
      expect((await readAi(environment)).providers[0]).toEqual({
        provider: "codex",
        state: "unknown",
      });
      await writeFile(join(bin, "codex"), "#!/bin/sh\nexec sleep 30\n", {
        mode: 0o755,
      });
      const started = Date.now();
      const silent = await converse(
        [join(bin, "codex"), "app-server"],
        { PATH: environment.path, HOME: home },
        "{}\n",
        () => true,
        300,
      );
      expect(silent).toBe("timeout");
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(
        (await readAi(environment, { timeoutMs: 300 })).providers[0]?.state,
      ).toBe("unknown");
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
  30_000,
);

test("the probe keeps an answer a minute, asks once at a time and forgets on request", async () => {
  let now = 0;
  let asked = 0;
  let answer: unknown = { account: null, requiresOpenaiAuth: true };
  const talk: Converse = async () => {
    asked += 1;
    await Bun.sleep(5);
    return [JSON.stringify({ id: 1, result: answer })];
  };
  const probe = createAiProbe(
    {
      // No codex or claude on this PATH: only the conversation decides.
      path: "/nonexistent",
      home: "/nonexistent",
      platform: process.platform,
      run: async () => "timeout",
    },
    { now: () => now, converse: talk },
  );
  // Neither is installed: missing, without a conversation.
  const [first, second] = await Promise.all([probe.state(), probe.state()]);
  expect(first.state).toBe("missing");
  expect(second).toBe(first);
  expect(asked).toBe(0);
  now = 59_000;
  expect(await probe.state()).toBe(first);
  now = 61_000;
  answer = { account: null, requiresOpenaiAuth: false };
  const later = await probe.state();
  expect(later).not.toBe(first);
  probe.forget();
  expect(await probe.state()).not.toBe(later);
  // A reading asked after forget() never joins one asked before it (review
  // of #827): the older one may predate a sign-in that just ended.
  now = 200_000;
  const before = probe.state();
  probe.forget();
  const after = probe.state();
  const [old, fresh] = await Promise.all([before, after]);
  expect(fresh).not.toBe(old);
  // The newer one is kept, never the older one that ended beside it.
  now = 201_000;
  expect(await probe.state()).toBe(fresh);
});

posixTest(
  "GET /api/ai: behind the admission, kept a minute, asked again with fresh=1",
  async () => {
    const { parent, home, bin } = await scratch();
    const folder = join(parent, "Lazurio");
    await initializeFolder(
      folder,
      presetProfile("local", executionOs(process.platform)),
    );
    await fakeClis(
      bin,
      {
        account: { type: "chatgpt", email: "a@example.com" },
        requiresOpenaiAuth: true,
      },
      { loggedIn: false },
    );
    const app = await startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {},
      {
        path: `${bin}:/usr/bin:/bin`,
        home,
        systemConfigDir: parent,
        platform: process.platform,
        run: runTool,
      },
    );
    try {
      const url = new URL(app.url);
      const headers = {
        Origin: url.origin,
        Authorization: `Bearer ${url.hash.slice(1)}`,
      };
      const get = (path: string, extra = headers) =>
        fetch(new URL(path, url), { headers: extra });
      expect(
        (await get("/api/ai", { Origin: url.origin, Authorization: "" }))
          .status,
      ).toBe(403);
      const answer = await get("/api/ai");
      expect(answer.status).toBe(200);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(await answer.json()).toEqual({
        kind: "ai",
        state: "connected",
        providers: [
          {
            provider: "codex",
            state: "signed-in",
            method: "chatgpt",
            account: "a@example.com",
          },
          { provider: "claude", state: "signed-out" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });
      // After sign-out, within the minute the cached answer stays;
      // "Zkontrolovat znovu" asks afresh.
      await fakeClis(
        bin,
        { account: null, requiresOpenaiAuth: true },
        { loggedIn: false },
      );
      expect(
        ((await (await get("/api/ai")).json()) as { state: string }).state,
      ).toBe("connected");
      expect(
        ((await (await get("/api/ai?fresh=1")).json()) as { state: string })
          .state,
      ).toBe("missing");
      for (const path of [
        "/api/ai?fresh=0",
        "/api/ai?other=1",
        "/api/ai?fresh=1&fresh=1",
      ])
        expect([path, (await get(path)).status]).toEqual([path, 400]);
      expect(
        (
          await fetch(new URL("/api/ai", url), {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: "{}",
          })
        ).status,
      ).toBe(405);
    } finally {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  30_000,
);

test("Antigravity settings and cache parsing recognize enabled authenticated instances", () => {
  expect(enabledAntigravityInstances({})).toEqual([]);
  expect(
    enabledAntigravityInstances({
      providerInstances: {
        antigravity: { driver: "antigravity", enabled: true },
        "antigravity-work": {
          driver: "antigravity",
          config: { enabled: true },
        },
        "antigravity-off": { driver: "antigravity", enabled: false },
        "antigravity-config-off": {
          driver: "antigravity",
          enabled: true,
          config: { enabled: false },
        },
        "antigravity-default": { driver: "antigravity" },
        codex: { driver: "codex", enabled: true },
        "../escape": { driver: "antigravity", enabled: true },
      },
    }),
  ).toEqual(["antigravity", "antigravity-work"]);

  expect(antigravityReading([])).toEqual({
    provider: "antigravity",
    state: "signed-out",
  });
  expect(
    antigravityReading([
      {
        instanceId: "antigravity",
        cache: {
          driver: "antigravity",
          instanceId: "antigravity",
          enabled: true,
          installed: true,
          status: "ready",
          auth: {
            status: "authenticated",
            type: "oauth-personal",
            label: "Google account",
          },
        },
      },
    ]),
  ).toEqual({ provider: "antigravity", state: "signed-in" });

  expect(
    antigravityReading([
      {
        instanceId: "antigravity-work",
        cache: {
          driver: "antigravity",
          instanceId: "antigravity-work",
          enabled: true,
          installed: true,
          status: "ready",
          auth: {
            status: "authenticated",
            email: "dev@example.com",
          },
        },
      },
    ]),
  ).toEqual({
    provider: "antigravity",
    state: "signed-in",
    account: "dev@example.com",
  });

  // Mismatched instanceId, not ready, disabled, not installed or unauthenticated: signed-out.
  for (const cache of [
    undefined,
    {
      driver: "antigravity",
      instanceId: "other",
      enabled: true,
      installed: true,
      status: "ready",
      auth: { status: "authenticated" },
    },
    {
      driver: "antigravity",
      instanceId: "antigravity",
      enabled: true,
      installed: false,
      status: "ready",
      auth: { status: "authenticated" },
    },
    {
      driver: "antigravity",
      instanceId: "antigravity",
      enabled: true,
      installed: true,
      status: "warning",
      auth: { status: "authenticated" },
    },
    {
      driver: "antigravity",
      instanceId: "antigravity",
      enabled: true,
      installed: true,
      status: "ready",
      auth: { status: "unauthenticated" },
    },
  ])
    expect(antigravityReading([{ instanceId: "antigravity", cache }])).toEqual({
      provider: "antigravity",
      state: "signed-out",
    });

  // parseAiAnswer preserves antigravity readings and aiState treats signed-in Antigravity as connected.
  const parsed = parseAiAnswer({
    kind: "ai",
    state: "connected",
    providers: [
      { provider: "codex", state: "not-installed" },
      { provider: "claude", state: "signed-out" },
      { provider: "antigravity", state: "signed-in" },
    ],
  });
  expect(parsed).toEqual({
    state: "connected",
    providers: [
      { provider: "codex", state: "not-installed" },
      { provider: "claude", state: "signed-out" },
      { provider: "antigravity", state: "signed-in" },
    ],
  });
  expect(aiState(parsed?.providers ?? [])).toBe("connected");

  // Začínáme marks the AI step done with Antigravity without blocking on Codex/Claude.
  const view = startView(
    {
      preset: "hosted-personal",
      ai: "connected",
      aiReading: parsed,
      github: "connected",
      githubLogin: "alice",
      content: { state: "ready" },
      list: null,
    },
    messages("cs"),
  );
  const aiStep = view?.steps.find((step) => step.basic === "ai");
  expect(aiStep?.mark).toBe("done");
  expect(view?.ai).toMatchObject({
    kind: "choose",
    rows: [
      { provider: "codex" },
      { provider: "claude" },
      { provider: "antigravity", status: expect.stringContaining("Připojeno") },
    ],
  });

  // Absent Antigravity never suppresses Codex/Claude sign-in buttons when missing.
  const missingView = startView(
    {
      preset: "hosted-personal",
      ai: "missing",
      aiReading: {
        state: "missing",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "signed-out" },
          { provider: "antigravity", state: "not-installed" },
        ],
      },
      github: "connected",
      githubLogin: "alice",
      content: { state: "ready" },
      list: null,
    },
    messages("cs"),
  );
  expect(missingView?.ai).toMatchObject({
    kind: "choose",
    rows: [
      { provider: "codex", label: null },
      { provider: "claude", label: "Přihlásit Claude" },
      { provider: "antigravity" },
    ],
  });
});

posixTest(
  "Antigravity sign-in in ~/.t3 makes GET /api/ai connected without Codex or Claude and ignores disabled or symlinked caches",
  async () => {
    const { parent, home } = await scratch();
    const environment = {
      path: "/nonexistent",
      home,
      systemConfigDir: parent,
      platform: process.platform,
      run: runTool,
    };
    const userdata = join(home, ".t3", "userdata");
    const caches = join(home, ".t3", "caches");
    try {
      // Without ~/.t3: Antigravity is available for setup and state stays missing.
      expect(await readAntigravity(environment)).toEqual({
        provider: "antigravity",
        state: "signed-out",
      });
      expect(await readAi(environment)).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "not-installed" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });

      await mkdir(userdata, { recursive: true });
      await mkdir(caches, { recursive: true });
      await writeFile(
        join(userdata, "settings.json"),
        JSON.stringify({
          providerInstances: {
            antigravity: { driver: "antigravity", enabled: true },
          },
        }),
      );
      await writeFile(
        join(caches, "antigravity.json"),
        JSON.stringify({
          driver: "antigravity",
          instanceId: "antigravity",
          enabled: true,
          installed: true,
          status: "ready",
          auth: {
            status: "authenticated",
            type: "oauth-personal",
            label: "Google account",
          },
        }),
      );

      expect(await readAi(environment)).toEqual({
        state: "connected",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "not-installed" },
          { provider: "antigravity", state: "signed-in" },
        ],
      });

      // Live HTTP GET /api/ai reflects Antigravity sign-in without Codex or Claude.
      const folder = join(parent, "Lazurio");
      await initializeFolder(
        folder,
        presetProfile("local", executionOs(process.platform)),
      );
      const app = await startLaunchpad(
        folder,
        undefined,
        undefined,
        undefined,
        {},
        environment,
      );
      try {
        const url = new URL(app.url);
        const answer = await fetch(new URL("/api/ai", url), {
          headers: {
            Origin: url.origin,
            Authorization: `Bearer ${url.hash.slice(1)}`,
          },
        });
        expect(answer.status).toBe(200);
        expect(await answer.json()).toEqual({
          kind: "ai",
          state: "connected",
          providers: [
            { provider: "codex", state: "not-installed" },
            { provider: "claude", state: "not-installed" },
            { provider: "antigravity", state: "signed-in" },
          ],
        });
      } finally {
        await app.close();
      }

      // Disabling Antigravity in settings.json immediately drops the stale ready cache.
      await writeFile(
        join(userdata, "settings.json"),
        JSON.stringify({
          providerInstances: {
            antigravity: { driver: "antigravity", enabled: false },
          },
        }),
      );
      expect(await readAi(environment)).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "not-installed" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });

      // Re-enable with a symlinked cache file: refused, never trusted.
      await writeFile(
        join(userdata, "settings.json"),
        JSON.stringify({
          providerInstances: {
            antigravity: { driver: "antigravity", enabled: true },
          },
        }),
      );
      const outside = join(parent, "outside.json");
      await writeFile(
        outside,
        JSON.stringify({
          driver: "antigravity",
          instanceId: "antigravity",
          enabled: true,
          installed: true,
          status: "ready",
          auth: { status: "authenticated" },
        }),
      );
      await rm(join(caches, "antigravity.json"));
      await symlink(outside, join(caches, "antigravity.json"));
      expect(await readAi(environment)).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "not-installed" },
          { provider: "claude", state: "not-installed" },
          { provider: "antigravity", state: "signed-out" },
        ],
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const [scenario, codex, claude, antigravity] of [
  ["own accounts signed out", "signed-out", "signed-out", "signed-out"],
  ["Codex signed in", "signed-in", "signed-out", "signed-out"],
  ["restricted signed out", "signed-out", "restricted", "restricted"],
  ["restricted Codex signed in", "signed-in", "restricted", "restricted"],
] as const) {
  posixTest(
    `Getting started and the AI reading agree: ${scenario}`,
    async () => {
      const { parent, home, bin } = await scratch();
      const environment = {
        path: bin,
        home,
        platform: "linux",
        run: runTool,
        systemConfigDir: parent,
      };
      try {
        await fakeClis(
          bin,
          {
            account:
              codex === "signed-in"
                ? { type: "chatgpt", email: "a@example.com" }
                : null,
            requiresOpenaiAuth: true,
          },
          { loggedIn: false },
        );
        if (claude === "restricted") {
          await mkdir(join(parent, "t3code"));
          await writeFile(
            join(parent, "t3code/policy.json"),
            JSON.stringify({
              limits: { providers: { allowedDrivers: ["codex"] } },
            }),
          );
        }
        const reading = await readAi(environment);
        expect(reading.providers.map((p) => p.state)).toEqual([
          codex,
          claude,
          antigravity,
        ]);
        const connected = codex === "signed-in";
        expect(reading.state).toBe(connected ? "connected" : "missing");
        expect(parseAiAnswer({ kind: "ai", ...reading })).toEqual(reading);
        for (const locale of ["cs", "en"] as const) {
          const copy = messages(locale);
          const view = startView(
            {
              preset: "hosted-organization-personal",
              ai: reading.state,
              aiReading: reading,
              github: "missing",
              githubLogin: null,
              content: { state: "ready" },
              list: null,
            },
            copy,
          );
          expect(view?.steps[0]?.mark).toBe(connected ? "done" : "now");
          expect(view?.github?.enabled).toBe(connected);
          expect(view?.ai).toMatchObject({
            kind: "choose",
            rows: [
              {
                provider: "codex",
                label: connected
                  ? copy.startAiSignOut
                  : copy.startAiSignInChatgpt,
              },
              {
                provider: "claude",
                label:
                  !connected && claude === "signed-out"
                    ? copy.startAiSignInClaude
                    : null,
              },
              {
                provider: "antigravity",
                status:
                  antigravity === "restricted"
                    ? copy.startAiRestricted
                    : connected
                      ? copy.startAiSignOutFirst
                      : copy.startAiChatPath,
              },
            ],
          });
        }
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    },
  );
}

posixTest(
  "a Chat policy can exclude a working CLI and fails closed when unreadable or empty",
  async () => {
    const { parent, home, bin } = await scratch();
    const environment = {
      path: bin,
      home,
      platform: "linux",
      run: runTool,
      systemConfigDir: parent,
    };
    try {
      await fakeClis(
        bin,
        {
          account: { type: "chatgpt", email: "a@example.com" },
          requiresOpenaiAuth: true,
        },
        { loggedIn: true, authMethod: "claude.ai" },
      );
      await mkdir(join(parent, "t3code"));
      const policy = join(parent, "t3code/policy.json");
      await writeFile(
        policy,
        JSON.stringify({
          limits: { providers: { allowedDrivers: ["claudeAgent"] } },
        }),
      );
      expect(await readAi(environment)).toEqual({
        state: "connected",
        providers: [
          {
            provider: "codex",
            state: "signed-in",
            method: "chatgpt",
            account: "a@example.com",
            restricted: true,
          },
          { provider: "claude", state: "signed-in" },
          { provider: "antigravity", state: "restricted" },
        ],
      });
      for (const data of [
        "{",
        '{"limits":{"providers":{"allowedDrivers":[]}}}',
      ]) {
        await writeFile(policy, data);
        expect((await readAi(environment)).state).toBe("missing");
      }
      // Restricted provider that is signed in keeps state: "signed-in" with
      // restricted: true while aggregate state stays "missing" if allowed
      // providers are signed out, and parseAiAnswer preserves restricted: true.
      await writeFile(
        policy,
        JSON.stringify({
          limits: { providers: { allowedDrivers: ["codex"] } },
        }),
      );
      await fakeClis(
        bin,
        { account: null, requiresOpenaiAuth: true },
        { loggedIn: true, authMethod: "claude.ai", email: "c@example.com" },
      );
      const restrictedSignedIn = await readAi(environment);
      expect(restrictedSignedIn).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "signed-out" },
          {
            provider: "claude",
            state: "signed-in",
            account: "c@example.com",
            restricted: true,
          },
          { provider: "antigravity", state: "restricted" },
        ],
      });
      expect(parseAiAnswer({ kind: "ai", ...restrictedSignedIn })).toEqual(
        restrictedSignedIn,
      );
      // Restricted provider whose live probe fails still reports unknown with
      // restricted: true so sign-in fails closed.
      await writeFile(join(bin, "claude"), "#!/bin/sh\nexit 1\n", {
        mode: 0o755,
      });
      const restrictedUnknown = await readAi(environment);
      expect(restrictedUnknown).toEqual({
        state: "missing",
        providers: [
          { provider: "codex", state: "signed-out" },
          { provider: "claude", state: "unknown", restricted: true },
          { provider: "antigravity", state: "restricted" },
        ],
      });
      expect(parseAiAnswer({ kind: "ai", ...restrictedUnknown })).toEqual(
        restrictedUnknown,
      );
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
