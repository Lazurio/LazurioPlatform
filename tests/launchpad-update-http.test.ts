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
import * as json from "../src/launchpad/json-body";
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
  const preset =
    mode === "public"
      ? "hosted-organization-team"
      : "hosted-organization-personal";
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
      return { ...idle };
    },
    async apply(version) {
      calls.apply.push(version);
      if (control.fail === "apply") throw new Error("apply failed");
      return { ...control.apply };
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
  // Fail before sending a POST if the controlled job was not installed.
  let attached = false;
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    mode === "uninstalled" ? undefined : { base, version: "1.0.0", pill },
    {
      async liveContext() {
        throw new Error("No live context");
      },
      async fetcher(url, init) {
        calls.auth++;
        if (url !== entry?.authCheckUrl || init.redirect !== "manual")
          throw new Error("Unexpected Auth request");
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
  ).finally(() => {
    attached = factory.mock.calls.length === 1;
    factory.mockRestore();
  });
  const origin = new URL(app.url);
  // Use a fresh session per request to keep a prior admission out of the Auth count.
  const baseUrl = `http://127.0.0.1:${app.server.port}`;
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
            cookie: `${entry.authCookieName}=session${++session}`,
          }
        : { authorization: `Bearer ${origin.hash.slice(1)}` }),
      ...(post
        ? {
            origin: origin.origin,
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          }
        : {}),
      ...options.headers,
    });
    for (const [key, value] of Object.entries(options.headers ?? {}))
      if (value === "") headers.delete(key);
    calls = noCalls();
    const response = await fetch(`${baseUrl}/api/update/${name}`, {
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
    const result: unknown = await response.json();
    expect({
      route,
      status: response.status,
      body: result,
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
    return result;
  }
  async function finish() {
    gate.resolve();
    await jobs.settled();
  }
  return {
    app,
    check,
    control,
    jobs,
    finish,
    attached,
    cookieName: entry?.authCookieName,
    startup: () => calls,
  };
}

async function exercise(
  mode: Mode,
  run: (server: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "update-http-")));
  try {
    const server = await fixture(root, mode);
    try {
      expect(server.attached).toBe(mode === "local" || mode === "hosted");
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
    const first = await check(
      "POST everything",
      202,
      { kind, job: expect.stringMatching(/^[0-9a-f]{32}$/), joined: false },
      { start: 1, runs: 1 },
    );
    const id = (first as { job: string }).job;
    expect(jobs.latest()?.id).toBe(id);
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
    for (const route of posts) {
      await check(
        route,
        403,
        { error: "denied" },
        {},
        { headers: { origin: "" } },
      );
    }
    await check(
      "PUT everything",
      403,
      { error: "denied" },
      {},
      { headers: { authorization: "" } },
    );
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
    await check("POST everything", 400, failed, {}, { body: "[]" });
    await check("POST everything", 400, failed, {}, { body: '{"extra":1}' });
    await check("POST apply", 503, unavailable, {}, { body: "{}" });
    await check("POST apply", 503, unavailable, {}, { body: '{"version":1}' });
    await check("POST apply", 400, failed, {}, { body: "{" });
  }));

test("hosted admission checks the gateway, origin and cookie before Auth and the body", () =>
  exercise("hosted", async ({ check, control, cookieName }) => {
    if (!cookieName) throw new Error("Missing session cookie name");
    for (const route of paths) {
      const reject = (
        reason: string,
        auth: number,
        headers: Record<string, string> = {},
      ) =>
        check(
          route,
          401,
          { error: "denied", reason },
          { auth },
          { headers: { "content-type": "text/plain", ...headers } },
        );
      await reject("host-mismatch", 0, { host: "elsewhere.invalid" });
      await reject("cookie-missing", 0, { cookie: "" });
      await reject("cookie-invalid", 0, {
        cookie: `${cookieName}=one; ${cookieName}=two`,
      });
      if (route.startsWith("POST")) {
        await reject("origin-mismatch", 0, {
          origin: "https://elsewhere.invalid",
        });
        await reject("origin-mismatch", 0, { "sec-fetch-site": "cross-site" });
      }
      control.auth = 403;
      await reject("auth-denied", 1);
      control.auth = 302;
      await reject("auth-redirect", 1);
      control.auth = "offline";
      await reject("auth-unavailable", 1);
      control.auth = 204;
    }
    await check(
      "GET everything",
      200,
      { kind: "update-everything", job: null },
      { latest: 1 },
    );
    await check(
      "POST everything",
      202,
      { kind: "update-everything", job: expect.any(String), joined: false },
      { start: 1, runs: 1 },
    );
    await check("GET status", 200, idle, { status: 1 });
    await check("POST apply", 200, started, { apply: ["1.2.3"] });
  }));

test("the public Environment hides only everything, after field validation", () =>
  exercise("public", async ({ check }) => {
    await check("GET everything", 404, { error: "not-found" });
    await check("POST everything", 404, { error: "not-found" });
    await check("POST everything", 400, failed, {}, { body: '{"extra":1}' });
    await check("GET status", 200, idle, { status: 1 });
    await check("POST apply", 200, started, { apply: ["1.2.3"] });
  }));

const posts = ["POST everything", "POST apply"] as const;
test("both POSTs require the exact media type, well-formed UTF-8 and a single JSON object", () =>
  exercise("local", async ({ check }) => {
    for (const path of posts) {
      for (const type of ["text/plain", "application/json; charset=utf-8"]) {
        await check(
          path,
          415,
          { error: "invalid-content-type" },
          {},
          { headers: { "content-type": type }, body: "{" },
        );
      }
      // A replacement decoder would silently turn the value into a valid string.
      const malformed = Buffer.concat([
        Buffer.from('{"version":"'),
        Buffer.from([0xff]),
        Buffer.from('"}'),
      ]);
      for (const body of [
        "",
        "{",
        "{}{}",
        "null",
        "[]",
        '{"extra":true}',
        malformed,
      ]) {
        await check(path, 400, failed, {}, { body });
      }
    }
    await check("POST apply", 400, failed, {}, { body: "{}" });
    await check(
      "POST apply",
      400,
      failed,
      {},
      { body: '{"version":"1","extra":true}' },
    );
    for (const version of [null, 1, false, [], {}]) {
      await check(
        "POST apply",
        400,
        { error: "invalid-version" },
        {},
        { body: JSON.stringify({ version }) },
      );
    }
  }));

test("service outcomes, conflict bodies and exceptions stay distinct", () =>
  exercise("local", async ({ check, control }) => {
    await check("GET status", 200, idle, { status: 1 });
    await check("POST apply", 200, started, { apply: ["1.2.3"] });
    control.apply = { kind: "stale", version: "", latest: "2.0.0" };
    await check(
      "POST apply",
      409,
      { kind: "stale", version: "", latest: "2.0.0" },
      { apply: [""] },
      { body: '{"version":""}' },
    );
    control.apply = { kind: "error", code: "busy", context: {} };
    await check(
      "POST apply",
      409,
      { kind: "error", code: "busy", context: {} },
      { apply: ["1.2.3"] },
    );
    control.fail = "status";
    await check(
      "GET status",
      500,
      { error: "operation-failed" },
      { status: 1 },
    );
    control.fail = "apply";
    await check("POST apply", 400, failed, { apply: ["1.2.3"] });
    control.fail = "start";
    await check("POST everything", 400, failed, { start: 1 });
  }));

test("shutdown refuses admitted requests after decoding but before field checks", () =>
  exercise("local", async ({ app, check }) => {
    // Leave the loopback socket open just for the in-flight shutdown window.
    const resume = Promise.withResolvers<void>();
    const stop = spyOn(app.server, "stop").mockImplementation(
      () => resume.promise,
    );
    const closing = app.close();
    try {
      for (const path of paths) await check(path, 503, { error: "closing" });
      for (const path of posts) {
        await check(path, 400, failed, {}, { body: "{" });
        await check(path, 503, { error: "closing" }, {}, { body: "[]" });
      }
    } finally {
      stop.mockRestore();
      resume.resolve();
      await Promise.all([app.server.stop(true), closing]);
    }
  }));

// Observe the actual incoming reader. Client-side cancellation alone says
// nothing about whether the server stopped reading a chunked request.
const readBody = json.readJsonBody;
for (const route of posts) {
  for (const framing of ["declared", "chunked"] as const) {
    test(`${route} enforces the ${framing} byte limit at 16384`, () =>
      exercise("local", async ({ check }) => {
        const seen: {
          length: string | null;
          encoding: string | null;
          used: boolean;
          cancels: number;
          locked: boolean;
        }[] = [];
        const observe = spyOn(json, "readJsonBody").mockImplementation(
          async (request, limit) => {
            const stream = request.body;
            if (!stream) throw new Error("Missing HTTP body");
            const trace = {
              length: request.headers.get("content-length"),
              encoding: request.headers.get("transfer-encoding"),
              used: false,
              cancels: 0,
              locked: false,
            };
            seen.push(trace);
            const acquire = stream.getReader.bind(stream);
            Object.defineProperty(stream, "getReader", {
              value() {
                const reader = acquire();
                const cancel = reader.cancel.bind(reader);
                reader.cancel = (reason) => {
                  trace.cancels++;
                  return cancel(reason);
                };
                return reader;
              },
            });
            try {
              return await readBody(request, limit);
            } finally {
              trace.used = request.bodyUsed;
              trace.locked = stream.locked;
            }
          },
        );
        try {
          const data = Buffer.from(
            route === "POST apply" ? '{"version":"č"}' : "{}",
          );
          const chunked = framing === "chunked";
          for (const size of [16384, 16385]) {
            const bytes = Buffer.concat([
              data,
              Buffer.alloc(size - data.length, 32),
            ]);
            const body = chunked
              ? new ReadableStream({
                  start(controller) {
                    controller.enqueue(bytes.subarray(0, 16383));
                    controller.enqueue(bytes.subarray(16383));
                    controller.close();
                  },
                })
              : bytes;
            if (size === 16385)
              await check(
                route,
                413,
                { error: "body-too-large" },
                {},
                { body },
              );
            else if (route === "POST apply")
              await check(route, 200, started, { apply: ["č"] }, { body });
            else
              await check(
                route,
                202,
                {
                  kind: "update-everything",
                  job: expect.any(String),
                  joined: false,
                },
                { start: 1, runs: 1 },
                { body },
              );
            expect(seen.shift()).toEqual({
              length: chunked ? null : String(size),
              encoding: chunked ? "chunked" : null,
              used: chunked || size === 16384,
              cancels: chunked && size === 16385 ? 1 : 0,
              locked: false,
            });
          }
          expect(seen).toHaveLength(0);
        } finally {
          observe.mockRestore();
        }
      }));
  }
}
