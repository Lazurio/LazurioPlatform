import { expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { startLaunchpad } from "../src/launchpad/server";
import type {
  ApplyResult,
  PillStatus,
  UpdatePill,
} from "../src/launchpad/update-pill";
import * as updates from "../src/update/everything";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";
import { tryBinding } from "./fixtures/try-environments";

const idle: PillStatus = {
  kind: "update-pill",
  state: "idle",
  running: "1.0.0",
  active: "1.0.0",
  latest: null,
  target: null,
  notesUrl: null,
  checkedAt: null,
  stale: false,
  supervised: false,
  restartRequired: false,
  action: null,
  error: null,
  errorSource: null,
  stateInvalid: null,
};
const failed = { error: "operation-failed", recoveryMayBeRequired: true };
const unavailable = { error: "update-unavailable" };
const started = { kind: "started", version: "1.2.3" } as const;
const paths = [
  "GET everything",
  "GET status",
  "POST everything",
  "POST apply",
] as const;
type Route =
  | (typeof paths)[number]
  | "GET apply"
  | "POST status"
  | "PUT everything";
type Mode = "local" | "hosted" | "public" | "uninstalled";

async function makeFolder(folder: string, mode: Mode) {
  const os = executionOs(process.platform);
  if (mode === "local" || mode === "uninstalled") {
    await initializeFolder(folder, {
      os,
      access: "local",
      purpose: "human",
      locale: "en",
      detail: "concise",
    });
    return;
  }
  const machine =
    mode === "public"
      ? tryBinding({ listenPort: freePort() })
      : organizationWithEntry(freePort());
  const preset = "hosted-organization-personal";
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, os),
  });
  if (!machine.entry) throw new Error("Missing test entry");
  return machine.entry;
}

const noCalls = () => ({
  auth: 0,
  latest: 0,
  start: 0,
  runs: 0,
  status: 0,
  apply: [] as string[],
});
type Calls = ReturnType<typeof noCalls>;
const createJobs = updates.createUpdateJobs;
async function fixture(root: string, mode: Mode) {
  const folder = join(root, "Lazurio");
  const entry = await makeFolder(folder, mode);
  const base = join(root, "base");
  await mkdir(join(base, "update"), { recursive: true, mode: 0o700 });
  let calls = noCalls();
  const control: {
    auth: number | "offline";
    apply: ApplyResult;
    fail?: "start" | "status" | "apply";
  } = { auth: 204, apply: started };
  const pill: UpdatePill = {
    start() {},
    stop() {},
    async offered() {
      return null;
    },
    async updateNow() {
      throw new Error("Unexpected update");
    },
    async status() {
      calls.status++;
      if (control.fail === "status") throw new Error("status failed");
      return idle;
    },
    async apply(version) {
      calls.apply.push(version);
      if (control.fail === "apply") throw new Error("apply failed");
      return control.apply;
    },
  };
  // Keep the real single-flight job. Replace its work before the server
  // can receive a request, and restore the factory as soon as it starts.
  const gate = Promise.withResolvers<void>();
  const jobs = createJobs({
    async run() {
      calls.runs++;
      await gate.promise;
    },
  });
  const factory = spyOn(updates, "createUpdateJobs").mockImplementation(() => ({
    ...jobs,
    latest() {
      calls.latest++;
      return jobs.latest();
    },
    start() {
      calls.start++;
      if (control.fail === "start") throw new Error("start failed");
      return jobs.start();
    },
  }));
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    mode === "uninstalled" ? undefined : { base, version: "1.0.0", pill },
    {
      async liveContext() {
        throw new Error("No live context");
      },
      async fetcher() {
        calls.auth++;
        if (control.auth === "offline") throw new Error("Auth unavailable");
        return new Response(null, { status: control.auth });
      },
    },
    {
      home: root,
      path: root,
      platform: process.platform,
      run: async () => "timeout",
    },
    {},
    undefined,
    {
      home: root,
      path: root,
      platform: process.platform,
      runtimeDirectory: undefined,
      platformExecutable: process.execPath,
      runnerKind: async () => "session",
      createRunner() {
        throw new Error("Unexpected runner");
      },
      readJournal: async () => ({ kind: "unavailable" }),
    },
    { home: root, folder },
  ).finally(() => factory.mockRestore());
  const origin = new URL(app.url);
  const baseUrl = "http://127.0.0.1:" + app.server.port;
  let session = 0;
  async function check(
    route: Route,
    status: number,
    body: unknown,
    expected: Partial<Calls> = {},
    options: { body?: BodyInit; headers?: Record<string, string> } = {},
  ) {
    const [method = "GET", name] = route.split(" ");
    const post = method !== "GET";
    const headers = new Headers({
      ...(entry
        ? {
            host: origin.host,
            cookie: entry.authCookieName + "=session" + ++session,
          }
        : { authorization: "Bearer " + origin.hash.slice(1) }),
      ...(post
        ? {
            origin: origin.origin,
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          }
        : {}),
      ...options.headers,
    });
    calls = noCalls();
    const response = await fetch(baseUrl + "/api/update/" + name, {
      method,
      headers,
      redirect: "manual",
      ...(post
        ? {
            body:
              options.body ?? (name === "apply" ? '{"version":"1.2.3"}' : "{}"),
          }
        : {}),
    });
    expect({
      route,
      status: response.status,
      body: await response.json(),
      calls,
    }).toEqual({
      route,
      status,
      body,
      calls: { ...noCalls(), auth: entry ? 1 : 0, ...expected },
    });
    expect(response.headers.get("content-type")?.split(";")[0]).toBe(
      "application/json",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'self'",
    );
  }
  async function finish() {
    gate.resolve();
    await jobs.settled();
  }
  return { app, check, control, jobs, finish, startup: () => calls };
}

async function exercise(
  mode: Mode,
  run: (server: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "update-http-")));
  try {
    const server = await fixture(root, mode);
    try {
      await server.app.settled();
      expect(server.startup()).toEqual(noCalls());
      await run(server);
    } finally {
      await server.finish();
      await server.app.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("two POSTs while the update is running enter start twice and run once", () =>
  exercise("local", async ({ check, jobs, finish }) => {
    const kind = "update-everything";
    await check("GET everything", 200, { kind, job: null }, { latest: 1 });
    await check(
      "POST everything",
      202,
      { kind, job: expect.stringMatching(/^[0-9a-f]{32}$/), joined: false },
      { start: 1, runs: 1 },
    );
    const id = jobs.latest()?.id;
    expect(id).toBeDefined();
    await check(
      "POST everything",
      202,
      { kind, job: id, joined: true },
      { start: 1 },
    );
    await check(
      "GET everything",
      200,
      { kind, job: { id, state: "running", lines: [] } },
      { latest: 1 },
    );
    await finish();
    await check(
      "GET everything",
      200,
      { kind, job: { id, state: "succeeded", lines: [] } },
      { latest: 1 },
    );
  }));

test("local admission precedes method and body validation", () =>
  exercise("local", async ({ check }) => {
    for (const path of paths) {
      for (const headers of [
        { authorization: "" },
        { host: "elsewhere.invalid" },
        { origin: "https://elsewhere.invalid" },
      ]) {
        await check(
          path,
          403,
          { error: "denied" },
          {},
          { headers: { ...headers, "content-type": "text/plain" } },
        );
      }
    }
    await check("GET apply", 405, { error: "method-not-allowed" });
    await check(
      "PUT everything",
      405,
      { error: "method-not-allowed" },
      {},
      { headers: { "content-type": "text/plain" } },
    );
    await check("POST status", 404, { error: "not-found" });
  }));

test("uninstalled: everything validates fields first, apply needs the pill first", () =>
  exercise("uninstalled", async ({ check }) => {
    for (const path of paths) await check(path, 503, unavailable);
    await check("POST everything", 400, failed, {}, { body: '{"extra":1}' });
    await check("POST apply", 503, unavailable, {}, { body: "{}" });
    await check("POST apply", 400, failed, {}, { body: "{" });
  }));
