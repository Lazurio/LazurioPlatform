import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processContentGit } from "../src/content/git";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { moduleProcessEnvironment } from "../src/modules/application-environment";
import type { ApplicationRunner } from "../src/modules/application-runner";
import { runModuleCommand } from "../src/modules/module-cli";
import {
  createModuleOperations,
  type ModuleHost,
} from "../src/modules/module-operations";
import { readModuleApplication } from "../src/modules/read-application";
import { createSessionRunner } from "../src/modules/session-runner";
import { stagingGit } from "../src/modules/staging-data";
import { runModuleStagingDataCommand } from "../src/modules/staging-data-cli";
import { runTool } from "../src/tools/status";
import type { CliContext } from "../src/update/cli";
import { writeOrganization } from "./fixtures/catalog-folder";
import {
  createWorld,
  remoteRepository,
  stubGitHub,
} from "./fixtures/content-world";
import { createFakeServiceManager } from "./fixtures/fake-service-manager";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import {
  compilePlatform,
  linuxHost,
  runnableModule,
} from "./fixtures/module-host";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// The environment of a started application (decision F26): the names and
// values the replaced Launchpad gave a declared runtime, so that a module
// written for it runs unchanged. The consumer is a fixture application shaped
// like a real one: it binds the entrypoint aliases, allows exactly the
// hostname of `LAZURIO_RUNTIME_EXTERNAL_ORIGIN` as its Host and exactly that
// origin as its `Origin`, and without an origin only loopback hosts. It is
// started through the module operations on a hosted fixture Folder (a Machine
// handover with its `entry`) and on a workstation fixture Folder. Synthetic
// names only; loopback only; HOME and every state directory are temporary.
const supported = ["darwin", "linux"].includes(process.platform);
const posixTest = test.skipIf(!supported);
let root = "";
let binary = "";
beforeAll(async () => {
  if (!supported) return;
  root = await realpath(await mkdtemp(join(tmpdir(), "app-environment-")));
  binary = join(root, "platform");
  await compilePlatform(binary);
});
afterAll(async () => {
  // The Organization files' copies are read-only (H20); make them removable.
  if (root) Bun.spawnSync(["chmod", "-R", "u+w", root]);
  if (root) await rm(root, { recursive: true, force: true });
});

const machineHost = "vm-1.org.example.test";
const origin = `https://notes.${machineHost}`;

function cliContext(home: string): CliContext {
  return {
    identity: { version: "1.0.0", commit: "0".repeat(40), target: "fixture" },
    platform: process.platform,
    env: { HOME: home },
    executable: join(home, "lazurio"),
    hostedFolder: async () => undefined,
  };
}

async function freePort() {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = server.port as number;
  server.stop(true);
  return port;
}

// The fixture application, read by what a real application reads: the
// entrypoint aliases, the auxiliary listener's keyed names and the external
// origin, checked exactly as `new URL(x).origin` prints it.
const strictServer = `
const external = process.env.LAZURIO_RUNTIME_EXTERNAL_ORIGIN;
const hosted = external ? new URL(external) : null;
if (hosted && (hosted.protocol !== "https:" || hosted.origin !== external))
  throw new Error("LAZURIO_RUNTIME_EXTERNAL_ORIGIN is not an exact https origin");
const allowed = hosted ? [hosted.hostname] : ["127.0.0.1", "localhost"];
const fetch = (request) => {
  const hostname = new URL("http://" + request.headers.get("host")).hostname;
  if (!allowed.includes(hostname))
    return new Response('Blocked request. This host ("' + hostname + '") is not allowed.', { status: 403 });
  const from = request.headers.get("origin");
  if (from !== null && from !== (hosted ? hosted.origin : null))
    return new Response("Blocked origin", { status: 403 });
  if (new URL(request.url).pathname === "/env") return Response.json(process.env);
  return new Response("fixture module");
};
Bun.serve({ hostname: process.env.LAZURIO_RUNTIME_HOST, port: Number(process.env.LAZURIO_RUNTIME_PORT), fetch });
if (process.env.LAZURIO_RUNTIME_LISTENER_API_PORT)
  Bun.serve({ hostname: process.env.LAZURIO_RUNTIME_LISTENER_API_HOST, port: Number(process.env.LAZURIO_RUNTIME_LISTENER_API_PORT), fetch });
`;

// The Organization `gamma` with the module `notes` in <Folder>, made
// runnable with the strict fixture application: one entrypoint `web`, and
// with `two` an auxiliary listener `api`. With `admin`, a second declared app
// `admin/package.json` (not the default) serving the same entrypoint.
async function notesModule(
  folder: string,
  home: string,
  options: {
    two?: boolean;
    admin?: boolean;
    organizationFiles?: readonly string[];
  } = {},
) {
  const organization = await writeOrganization(folder, "gamma", {
    slug: "gamma",
    state: "current",
    modules: [{ id: "notes" }],
  });
  const module = join(organization, "workspace", "notes");
  await runnableModule(module, home);
  const web = await freePort();
  const api = await freePort();
  const manifest = JSON.parse(
    await readFile(join(module, "lazurio.module.json"), "utf8"),
  );
  manifest.port_leases = [
    { id: "main", host: "127.0.0.1", port: web },
    ...(options.two ? [{ id: "api", host: "127.0.0.1", port: api }] : []),
  ];
  if (options.two)
    manifest.tcp_port_policy = {
      mode: "exception",
      reason: "fixture: an entrypoint and an auxiliary listener",
    };
  const listeners = [
    {
      id: "web",
      role: "entrypoint",
      lease: "main",
      protocol: "http",
      health: { kind: "tcp" },
    },
    ...(options.two
      ? [
          {
            id: "api",
            role: "auxiliary",
            lease: "api",
            protocol: "http",
            health: { kind: "tcp" },
          },
        ]
      : []),
  ];
  const app = join(module, "app");
  const pkg = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
  pkg.lazurio.runtime.listeners = listeners;
  if (options.organizationFiles !== undefined)
    pkg.lazurio.runtime.organization_files = options.organizationFiles;
  await writeFile(join(app, "package.json"), JSON.stringify(pkg));
  await writeFile(join(app, "server.ts"), strictServer);
  if (options.admin) {
    // The default preparation (F25): its own package, lockfile and dev script.
    const admin = join(module, "admin");
    await mkdir(join(admin, "dependency"), { recursive: true });
    await writeFile(
      join(admin, "dependency/package.json"),
      JSON.stringify({ name: "fixture-dependency", version: "1.0.0" }),
    );
    await writeFile(
      join(admin, "package.json"),
      JSON.stringify({
        name: "fixture-notes-admin",
        private: true,
        dependencies: { "fixture-dependency": "file:./dependency" },
        scripts: { dev: `"${process.execPath}" --no-env-file server.ts` },
        lazurio: {
          runtime: {
            ...pkg.lazurio.runtime,
            id: "notes-admin",
            title: "notes admin",
            listeners: [listeners[0]],
          },
        },
      }),
    );
    await writeFile(join(admin, "server.ts"), strictServer);
    const install = Bun.spawn(
      [process.execPath, "install", "--lockfile-only"],
      {
        cwd: admin,
        env: { HOME: home, PATH: "/usr/bin:/bin" },
        stdout: "ignore",
        stderr: "ignore",
      },
    );
    expect(await install.exited).toBe(0);
    manifest.apps = ["app/package.json", "admin/package.json"];
  }
  await writeFile(
    join(module, "lazurio.module.json"),
    JSON.stringify(manifest),
  );
  return { organization, module, app, web, api };
}

// A Folder in <parent>: a hosted one records the Machine handover with its
// entry (module origins `https://{module}.<machineHost>`), a workstation one
// has no Machine binding.
async function fixtureFolder(parent: string, place: "hosted" | "local") {
  const folder = join(parent, "Lazurio");
  if (place === "hosted") {
    await mkdir(folder);
    await mkdir(join(folder, "organizations"), { mode: 0o755 });
    const preset = "hosted-organization-personal";
    await initializeHandoverFolder(folder, {
      preset,
      machine: organizationWithEntry(20000, machineHost),
      profile: presetProfile(preset, executionOs(process.platform)),
    });
  } else
    await initializeFolder(folder, {
      os: executionOs(process.platform),
      access: "local",
      purpose: "human",
      locale: "en",
      detail: "concise",
      coordination: "direct",
    });
  const home = join(parent, "home");
  await mkdir(home);
  return { folder, home };
}

// The ambient variables a user manager or a parent process may carry; none of
// them may reach a started application.
const ambient = [
  "HOST=ambient.example.test",
  "PORT=1",
  "NODE_PATH=/ambient/node_modules",
  "LAZURIO_RUNTIME_PORT=2",
  "LAZURIO_RUNTIME_EXTERNAL_ORIGIN=https://stale.example.test",
  "LAZURIO_RUNTIME_LISTENER_STALE_PORT=3",
  "COMPANYASCODE_ORGANIZATION_ROOT=/ambient/organization",
  "SSH_AUTH_SOCK=/run/user/1000/ssh-agent.socket",
];

// The launch the user manager was asked for: its environment, the names it
// unsets, its working directory and its command.
function unitRequest(manager: ReturnType<typeof createFakeServiceManager>) {
  const runs = manager.commands("systemd-run");
  const args = runs.at(-1)?.args ?? [];
  const value = (name: string) =>
    args
      .filter((entry) => entry.startsWith(`${name}=`))
      .map((entry) => entry.slice(name.length + 1));
  const environment: Record<string, string> = {};
  for (const entry of value("--setenv")) {
    const split = entry.indexOf("=");
    expect(Object.hasOwn(environment, entry.slice(0, split))).toBe(false);
    environment[entry.slice(0, split)] = entry.slice(split + 1);
  }
  const unset =
    value("--property")
      .find((entry) => entry.startsWith("UnsetEnvironment="))
      ?.slice("UnsetEnvironment=".length)
      .split(" ") ?? [];
  return {
    count: runs.length,
    environment,
    unset,
    cwd: value("--working-directory")[0] as string,
    command: args.slice(args.indexOf("--") + 1),
  };
}

// Run a unit's definition as the manager would: exactly its command, working
// directory and environment, nothing inherited. Returns a stop function.
async function runUnit(request: ReturnType<typeof unitRequest>, port: number) {
  const child = Bun.spawn(request.command, {
    cwd: request.cwd,
    env: request.environment,
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(`http://127.0.0.1:${port}/`);
      break;
    } catch {
      await Bun.sleep(50);
    }
  }
  return async () => {
    child.kill();
    await child.exited;
  };
}

async function ask(port: number, headers: Record<string, string>) {
  const response = await fetch(`http://127.0.0.1:${port}/`, { headers });
  return { status: response.status, body: await response.text() };
}

// The whole environment a declared runtime of `gamma/notes` gets.
function expectedEnvironment(input: {
  home: string;
  path: string;
  organization: string;
  app: string;
  web: number;
  api?: number;
  hosted: boolean;
  id?: string;
}) {
  const id = input.id ?? "notes";
  const listener = (
    name: "web" | "api",
    port: number,
    role: string,
    external: boolean,
  ) => ({
    id: name,
    role,
    allocation: "static",
    host: "127.0.0.1",
    port,
    protocol: "http",
    health: { kind: "tcp" },
    claim: { mode: "exclusive" },
    ...(external ? { external_origin: origin } : {}),
  });
  return {
    HOME: input.home,
    PATH: input.path,
    // Bun's runtime auto-install off for every module process (issue #254).
    BUN_OPTIONS: "--no-install",
    NODE_ENV: "development",
    ASTRO_DEV_BACKGROUND: "1",
    ASTRO_PREVIEW_BACKGROUND: "1",
    NODE_PATH: join(input.app, "node_modules"),
    COMPANYASCODE_ORGANIZATION_ROOT: input.organization,
    COMPANYASCODE_APP_ID: id,
    COMPANYASCODE_RUNTIME_KEY: id,
    COMPANYASCODE_RUNTIME_SOURCE: "main",
    LAZURIO_RUNTIME_SCHEMA_VERSION: "lazurio.runtime.v1",
    LAZURIO_RUNTIME_APP_ID: id,
    LAZURIO_RUNTIME_ENTRYPOINT_ID: "web",
    LAZURIO_RUNTIME_HOST: "127.0.0.1",
    LAZURIO_RUNTIME_PORT: String(input.web),
    LAZURIO_RUNTIME_LISTENER_WEB_HOST: "127.0.0.1",
    LAZURIO_RUNTIME_LISTENER_WEB_PORT: String(input.web),
    ...(input.api === undefined
      ? {}
      : {
          LAZURIO_RUNTIME_LISTENER_API_HOST: "127.0.0.1",
          LAZURIO_RUNTIME_LISTENER_API_PORT: String(input.api),
        }),
    ...(input.hosted
      ? {
          LAZURIO_RUNTIME_LISTENER_WEB_EXTERNAL_ORIGIN: origin,
          LAZURIO_RUNTIME_EXTERNAL_ORIGIN: origin,
        }
      : {}),
    LAZURIO_RUNTIME_LISTENERS_JSON: [
      listener("web", input.web, "entrypoint", input.hosted),
      ...(input.api === undefined
        ? []
        : [listener("api", input.api, "auxiliary", false)]),
    ],
  };
}

// The environment with its listener JSON parsed, for exact comparison.
function readable(environment: Record<string, string>) {
  const { LAZURIO_RUNTIME_LISTENERS_JSON: listeners, ...rest } = environment;
  return {
    ...rest,
    LAZURIO_RUNTIME_LISTENERS_JSON:
      listeners === undefined ? undefined : JSON.parse(listeners),
  };
}

posixTest(
  "hosted (user manager): the unit carries the replaced Launchpad's runtime environment exactly, the entrypoint alone gets the external origin, and the application accepts its own hostname and refuses any other",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "hosted-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const { organization, app, web, api } = await notesModule(folder, home, {
      two: true,
    });
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
      managerEnvironment: ["HOME=/home/admin", "PATH=/usr/bin", ...ambient],
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, [web, api], binary);
    const run = async (...args: string[]) =>
      (
        await runModuleCommand(
          ["module", ...args, "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result;
    expect(await run("start", "gamma/notes")).toMatchObject({
      outcome: "started",
      healthy: true,
      runtime: { url: `${origin}/` },
    });
    const request = unitRequest(manager);
    expect(readable(request.environment)).toEqual(
      expectedEnvironment({
        home,
        path: "/usr/bin:/bin",
        organization,
        app,
        web,
        api,
        hosted: true,
      }),
    );
    // The origin is exactly `runtime.url` without its slash.
    expect(request.environment.LAZURIO_RUNTIME_EXTERNAL_ORIGIN).toBe(
      new URL(`${origin}/`).origin,
    );
    // Every ambient name the manager holds is unset unless declared.
    for (const name of [
      "HOST",
      "PORT",
      "LAZURIO_RUNTIME_LISTENER_STALE_PORT",
      "SSH_AUTH_SOCK",
    ])
      expect(request.unset).toContain(name);
    // The application, run exactly as the manager runs the unit.
    const stop = await runUnit(request, web);
    try {
      expect(await ask(web, { Host: `notes.${machineHost}` })).toEqual({
        status: 200,
        body: "fixture module",
      });
      expect(
        await ask(web, { Host: `notes.${machineHost}`, Origin: origin }),
      ).toEqual({ status: 200, body: "fixture module" });
      const wrong = await ask(web, { Host: "other.example.test" });
      expect(wrong.status).toBe(403);
      expect(wrong.body).toContain("Blocked request");
      expect((await ask(web, { Host: `127.0.0.1:${web}` })).status).toBe(403);
      expect(
        (
          await ask(web, {
            Host: `notes.${machineHost}`,
            Origin: "https://other.example.test",
          })
        ).status,
      ).toBe(403);
    } finally {
      await stop();
    }
    await run("stop", "gamma/notes");
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

posixTest(
  "the module's preparation reaches the network through the Environment's proxy and certificates, the started application keeps exactly its closed environment, and without them the preparation gets nothing of it (#479)",
  async () => {
    const network = {
      https_proxy: "http://proxy.example.test:3128",
      HTTPS_PROXY: "http://proxy.example.test:3128",
      no_proxy: "localhost,127.0.0.1",
      SSL_CERT_FILE: "/etc/ssl/certs/fixture-proxy.pem",
      NODE_EXTRA_CA_CERTS: "/etc/ssl/certs/fixture-proxy.pem",
    };
    for (const given of [network, undefined]) {
      const parent = await realpath(await mkdtemp(join(root, "network-")));
      const { folder, home } = await fixtureFolder(parent, "hosted");
      const { organization, app, web, api } = await notesModule(folder, home, {
        two: true,
      });
      // The declared check is part of the preparation: it records the
      // environment it ran with.
      const seen = join(parent, "check-environment.json");
      await writeFile(
        join(app, "check.ts"),
        `await Bun.write(${JSON.stringify(seen)}, JSON.stringify(process.env));\n`,
      );
      const manager = createFakeServiceManager({
        runtimeDirectory: join(parent, "runtime"),
        managerEnvironment: ["HOME=/home/admin", "PATH=/usr/bin"],
      });
      await mkdir(manager.runtimeDirectory);
      const host: ModuleHost = {
        ...linuxHost(manager, home, [web, api], binary),
        ...(given === undefined ? {} : { network: given }),
      };
      const { result } = await runModuleCommand(
        ["module", "start", "gamma/notes", "--folder", folder, "--json"],
        cliContext(home),
        host,
      );
      expect(result).toMatchObject({ outcome: "started", healthy: true });
      const check = JSON.parse(await readFile(seen, "utf8")) as Record<
        string,
        string
      >;
      for (const [name, value] of Object.entries(network))
        expect(check[name]).toBe(given === undefined ? undefined : value);
      // The started application: exactly F26's environment, with or without.
      expect(readable(unitRequest(manager).environment)).toEqual(
        expectedEnvironment({
          home,
          path: "/usr/bin:/bin",
          organization,
          app,
          web,
          api,
          hosted: true,
        }),
      );
      await runModuleCommand(
        ["module", "stop", "gamma/notes", "--folder", folder, "--json"],
        cliContext(home),
        host,
      );
      await rm(parent, { recursive: true, force: true });
    }
  },
  60_000,
);

posixTest(
  "session runner: the application process itself receives the environment on a hosted Folder, and answers its own hostname only",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "session-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const { organization, app, web } = await notesModule(folder, home);
    const launches: Record<string, string>[] = [];
    const host: ModuleHost = {
      platform: "darwin",
      home,
      path: "/usr/bin:/bin",
      runtimeDirectory: undefined,
      platformExecutable: binary,
      bunExecutable: process.execPath,
      runnerKind: async () => "session",
      createRunner: () => {
        const runner = createSessionRunner(binary);
        const recording: ApplicationRunner = {
          ...runner,
          start: (request) => {
            launches.push({ ...request.launch.env });
            return runner.start(request);
          },
        };
        return recording;
      },
      readJournal: async () => {
        throw new Error("A session app has no journal");
      },
    };
    const operations = createModuleOperations({
      folder,
      owner: "launchpad",
      host,
    });
    try {
      expect(await operations.start("gamma/notes")).toMatchObject({
        outcome: "started",
        runner: "session",
      });
      let status = await operations.status("gamma/notes");
      for (
        let attempt = 0;
        attempt < 50 && !(status.kind === "module" && status.healthy);
        attempt++
      ) {
        await Bun.sleep(100);
        status = await operations.status("gamma/notes");
      }
      expect(status).toMatchObject({
        healthy: true,
        runtime: { url: `${origin}/` },
      });
      const expected = expectedEnvironment({
        home,
        path: "/usr/bin:/bin",
        organization,
        app,
        web,
        hosted: true,
      });
      expect(launches.map(readable)).toEqual([expected]);
      // What the process holds: every variable of the launch with its value
      // (Bun's `run` prepends the package's .bin directories to PATH and adds
      // its own npm_* names), and none of the ambient names.
      const response = await fetch(`http://127.0.0.1:${web}/env`, {
        headers: { Host: `notes.${machineHost}` },
      });
      expect(response.status).toBe(200);
      const received = (await response.json()) as Record<string, string>;
      const launch = launches[0] as Record<string, string>;
      for (const [name, value] of Object.entries(launch))
        if (name !== "PATH") expect(received[name], name).toBe(value);
      expect(received.PATH?.endsWith(launch.PATH as string)).toBe(true);
      for (const name of ["HOST", "PORT", "SSH_AUTH_SOCK"])
        expect(Object.hasOwn(received, name), name).toBe(false);
      const runtimeNames = (environment: Record<string, string>) =>
        Object.keys(environment)
          .filter((name) => name.startsWith("LAZURIO_RUNTIME_"))
          .sort();
      expect(runtimeNames(received)).toEqual(runtimeNames(launch));
      expect((await ask(web, { Host: `notes.${machineHost}` })).status).toBe(
        200,
      );
      expect((await ask(web, { Host: "other.example.test" })).status).toBe(403);
    } finally {
      expect(await operations.close()).toEqual({ kind: "closed" });
    }
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

posixTest(
  "workstation: no external origin anywhere; the application answers loopback and refuses the hosted name",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "local-")));
    const { folder, home } = await fixtureFolder(parent, "local");
    const { organization, app, web, api } = await notesModule(folder, home, {
      two: true,
    });
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
      managerEnvironment: ["HOME=/home/admin", "PATH=/usr/bin", ...ambient],
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, [web, api], binary);
    expect(
      (
        await runModuleCommand(
          ["module", "start", "gamma/notes", "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result,
    ).toMatchObject({
      outcome: "started",
      runtime: { url: `http://127.0.0.1:${web}/` },
    });
    const request = unitRequest(manager);
    expect(readable(request.environment)).toEqual(
      expectedEnvironment({
        home,
        path: "/usr/bin:/bin",
        organization,
        app,
        web,
        api,
        hosted: false,
      }),
    );
    const stop = await runUnit(request, web);
    try {
      expect((await ask(web, { Host: `127.0.0.1:${web}` })).status).toBe(200);
      expect((await ask(web, { Host: `notes.${machineHost}` })).status).toBe(
        403,
      );
    } finally {
      await stop();
    }
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

posixTest(
  "hosted: a non-default app and a Folder without a recorded entry get no origin; a Folder whose state cannot be read refuses the start",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "hosted-none-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const { organization, module, web } = await notesModule(folder, home, {
      admin: true,
    });
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, web, binary);
    const run = async (...args: string[]) =>
      (
        await runModuleCommand(
          ["module", ...args, "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result;
    // The gateway serves the module's hostname for its default app only.
    expect(
      await run("start", "gamma/notes", "--app", "admin/package.json"),
    ).toMatchObject({
      outcome: "started",
      runtime: null,
      runtimeReason: "hosted-app-not-default",
    });
    expect(readable(unitRequest(manager).environment)).toEqual(
      expectedEnvironment({
        home,
        path: "/usr/bin:/bin",
        organization,
        app: join(module, "admin"),
        web,
        hosted: false,
        id: "notes-admin",
      }),
    );
    await run("stop", "gamma/notes", "--app", "admin/package.json");
    // A Folder whose state cannot be read is not taken for a workstation:
    // nothing starts.
    const preferences = join(folder, ".lazurio", "preferences.json");
    const recorded = await readFile(preferences, "utf8");
    await writeFile(preferences, "{ not json");
    const before = manager.commands("systemd-run").length;
    expect(await run("start", "gamma/notes")).toMatchObject({
      kind: "blocked",
      operation: "start",
      reason: "folder-state-unreadable",
    });
    expect(manager.commands("systemd-run")).toHaveLength(before);
    await writeFile(preferences, recorded);
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

posixTest(
  "hosted: an application an older release started keeps its environment until it is stopped; the next start carries the origin",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "hosted-older-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const { organization, module, app, web } = await notesModule(folder, home);
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, web, binary);
    const run = async (...args: string[]) =>
      (
        await runModuleCommand(
          ["module", ...args, "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result;
    // The unit exactly as the previous release defined it: HOME, PATH and the
    // keyed entrypoint host and port, from the same declaration.
    const plan = await readModuleApplication(module, "app/package.json");
    if (plan.kind !== "declared-runtime-plan") throw new Error("Fixture plan");
    const older = {
      HOME: home,
      PATH: "/usr/bin:/bin",
      LAZURIO_RUNTIME_LISTENER_WEB_HOST: "127.0.0.1",
      LAZURIO_RUNTIME_LISTENER_WEB_PORT: String(web),
    };
    const runner = host.createRunner("systemd-user", organization);
    expect(
      await runner.start({
        application: {
          company: "gamma",
          module: "notes",
          package: "app/package.json",
        },
        launch: {
          executable: process.execPath,
          cwd: app,
          args: ["--no-env-file", "run", "dev"],
          env: older,
        },
        declarationDigest: plan.declarationDigest,
        ports: [web],
      }),
    ).toEqual({ kind: "started" });
    // Recognized as this application's unit, not foreign: its status is read
    // and a start finds it running and starts nothing.
    expect(await run("status", "gamma/notes")).toMatchObject({
      state: "running",
      healthy: true,
    });
    expect(await run("start", "gamma/notes")).toMatchObject({
      outcome: "already-managed",
    });
    expect(unitRequest(manager)).toMatchObject({
      count: 1,
      environment: older,
    });
    // Stop, then start: the new unit carries the whole environment.
    expect(await run("stop", "gamma/notes")).toMatchObject({
      outcome: "group-stopped",
    });
    expect(await run("start", "gamma/notes")).toMatchObject({
      outcome: "started",
    });
    const renewed = unitRequest(manager);
    expect(renewed.count).toBe(2);
    expect(readable(renewed.environment)).toEqual(
      expectedEnvironment({
        home,
        path: "/usr/bin:/bin",
        organization,
        app,
        web,
        hosted: true,
      }),
    );
    await run("stop", "gamma/notes");
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

// A budgeting module `budgets` that prices through the price-list module
// `prices` beside it (root decision 0176, addendum of 2026-10-10; F26
// addendum of 2026-10-10), both runnable on fresh loopback ports, and the
// module `notes` that declares nothing. The price list serves reads and admits
// a write only from its own origin, as a module's write guard does; the
// budgeting module calls it from its own process at
// `LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN` and answers 503 when that address is
// missing or does not answer.
const priceListServer = `
const fetch = async (request) => {
  if (request.method === "POST") {
    if (request.headers.get("origin") !== "http://" + request.headers.get("host"))
      return new Response("same_origin_required", { status: 403 });
    return Response.json({ written: await request.json() });
  }
  return Response.json({ price: 42 });
};
Bun.serve({ hostname: process.env.LAZURIO_RUNTIME_LISTENER_WEB_HOST, port: Number(process.env.LAZURIO_RUNTIME_LISTENER_WEB_PORT), fetch });
`;
const budgetsServer = `
const sibling = process.env.LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN;
const fetch = async (request) => {
  if (new URL(request.url).pathname === "/env") return Response.json(process.env);
  if (!sibling) return new Response("sibling-address-missing", { status: 503 });
  try {
    const read = await globalThis.fetch(sibling + "/price");
    const write = await globalThis.fetch(sibling + "/learned", {
      method: "POST",
      headers: { origin: sibling, "content-type": "application/json" },
      body: JSON.stringify({ item: "wall" }),
    });
    return Response.json({ read: await read.json(), write: await write.json() });
  } catch {
    return new Response("sibling-not-running", { status: 503 });
  }
};
Bun.serve({ hostname: process.env.LAZURIO_RUNTIME_LISTENER_WEB_HOST, port: Number(process.env.LAZURIO_RUNTIME_LISTENER_WEB_PORT), fetch });
`;

async function siblingModules(folder: string, home: string) {
  const organization = await writeOrganization(folder, "gamma", {
    slug: "gamma",
    state: "current",
    modules: [
      {
        id: "budgets",
        runtime: { required_module_slots: ["workspace/prices"] },
      },
      { id: "prices" },
      { id: "notes" },
    ],
  });
  const ports: Record<string, number> = {};
  for (const [id, server] of [
    ["budgets", budgetsServer],
    ["prices", priceListServer],
    ["notes", budgetsServer],
  ] as const) {
    const module = join(organization, "workspace", id);
    await runnableModule(module, home);
    ports[id] = await moveLease(module, await freePort());
    await writeFile(join(module, "app", "server.ts"), server);
  }
  return {
    organization,
    budgets: ports.budgets as number,
    prices: ports.prices as number,
    notes: ports.notes as number,
  };
}

/** Rewrites the module's one lease to `port`, as a reviewed lease move does;
 * returns the port. */
async function moveLease(module: string, port: number) {
  const path = join(module, "lazurio.module.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  manifest.port_leases = [{ id: "main", host: "127.0.0.1", port }];
  await writeFile(path, JSON.stringify(manifest));
  return port;
}

/** The sibling names among an environment's variables. */
const siblingNames = (environment: Record<string, string>) =>
  Object.keys(environment)
    .filter((name) => name.startsWith("LAZURIO_RUNTIME_SIBLING_"))
    .sort();

async function answering(port: number) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(`http://127.0.0.1:${port}/env`);
      return;
    } catch {
      await Bun.sleep(50);
    }
  }
  throw new Error(`Nothing answers on ${port}`);
}

async function call(port: number) {
  const response = await fetch(`http://127.0.0.1:${port}/call`);
  return {
    status: response.status,
    body:
      response.status === 200 ? await response.json() : await response.text(),
  };
}

posixTest(
  "a declared sibling: the started application calls it at the loopback origin it is given, writes included, while the sibling runs; stopped, the call is refused; a moved lease reaches the caller at its next start",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "sibling-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const { organization, budgets, prices, notes } = await siblingModules(
      folder,
      home,
    );
    const launches: { module: string; env: Record<string, string> }[] = [];
    const host: ModuleHost = {
      platform: "darwin",
      home,
      path: "/usr/bin:/bin",
      runtimeDirectory: undefined,
      platformExecutable: binary,
      bunExecutable: process.execPath,
      runnerKind: async () => "session",
      createRunner: () => {
        const runner = createSessionRunner(binary);
        return {
          ...runner,
          start: (request) => {
            launches.push({
              module: request.application.module,
              env: { ...request.launch.env },
            });
            return runner.start(request);
          },
        };
      },
      readJournal: async () => {
        throw new Error("A session app has no journal");
      },
    };
    const operations = createModuleOperations({
      folder,
      owner: "launchpad",
      host,
    });
    const launched = (module: string) =>
      launches.filter((item) => item.module === module).at(-1)?.env as Record<
        string,
        string
      >;
    try {
      expect(await operations.start("gamma/prices")).toMatchObject({
        outcome: "started",
      });
      expect(await operations.start("gamma/budgets")).toMatchObject({
        outcome: "started",
      });
      expect(await operations.start("gamma/notes")).toMatchObject({
        outcome: "started",
      });
      // The caller gets the price list's loopback origin beside its own
      // external origin; nothing else is a sibling. The undeclaring module
      // and the price list itself get none.
      const caller = launched("budgets");
      expect(caller.LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN).toBe(
        `http://127.0.0.1:${prices}`,
      );
      expect(siblingNames(caller)).toEqual([
        "LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN",
      ]);
      expect(caller.LAZURIO_RUNTIME_EXTERNAL_ORIGIN).toBe(
        `https://budgets.${machineHost}`,
      );
      expect(caller.COMPANYASCODE_ORGANIZATION_ROOT).toBe(organization);
      expect(siblingNames(launched("notes"))).toEqual([]);
      expect(siblingNames(launched("prices"))).toEqual([]);
      for (const port of [prices, budgets, notes]) await answering(port);
      // The process holds it as given.
      const received = (await (
        await fetch(`http://127.0.0.1:${budgets}/env`)
      ).json()) as Record<string, string>;
      expect(received.LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN).toBe(
        `http://127.0.0.1:${prices}`,
      );
      // Read and write over loopback, the write admitted by the price
      // list's own same-origin rule; a write with a browser's foreign origin
      // stays refused there.
      expect(await call(budgets)).toEqual({
        status: 200,
        body: { read: { price: 42 }, write: { written: { item: "wall" } } },
      });
      expect(
        (
          await fetch(`http://127.0.0.1:${prices}/learned`, {
            method: "POST",
            headers: {
              origin: `https://budgets.${machineHost}`,
              "content-type": "application/json",
            },
            body: "{}",
          })
        ).status,
      ).toBe(403);
      // Without the declaration there is no address to call.
      expect(await call(notes)).toEqual({
        status: 503,
        body: "sibling-address-missing",
      });
      // The price list stopped: the caller keeps running and its call is
      // refused at the same address; nothing starts the price list for it.
      expect(await operations.stop("gamma/prices")).toMatchObject({
        outcome: "group-stopped",
      });
      expect(await call(budgets)).toEqual({
        status: 503,
        body: "sibling-not-running",
      });
      expect(launches.filter((item) => item.module === "prices")).toHaveLength(
        1,
      );
      // The price list's lease moves and it starts on the new port. The
      // running caller keeps the address it was started with (F26 point 5),
      // and a Start of a running app changes nothing.
      const moved = await moveLease(
        join(organization, "workspace", "prices"),
        await freePort(),
      );
      expect(await operations.start("gamma/prices")).toMatchObject({
        outcome: "started",
      });
      await answering(moved);
      expect(await call(budgets)).toEqual({
        status: 503,
        body: "sibling-not-running",
      });
      expect(await operations.start("gamma/budgets")).toMatchObject({
        outcome: "already-managed",
      });
      expect(launches.filter((item) => item.module === "budgets")).toHaveLength(
        1,
      );
      // Stopped and started once, the caller gets the new address.
      expect(await operations.stop("gamma/budgets")).toMatchObject({
        outcome: "group-stopped",
      });
      expect(await operations.start("gamma/budgets")).toMatchObject({
        outcome: "started",
      });
      expect(launched("budgets").LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN).toBe(
        `http://127.0.0.1:${moved}`,
      );
      await answering(budgets);
      expect(await call(budgets)).toEqual({
        status: 200,
        body: { read: { price: 42 }, write: { written: { item: "wall" } } },
      });
    } finally {
      expect(await operations.close()).toEqual({ kind: "closed" });
    }
    await rm(parent, { recursive: true, force: true });
  },
  90_000,
);

posixTest(
  "workstation (user manager): a declared sibling's address is given whether or not the sibling runs; a declared sibling that is not checked out refuses the start before any install (root decision 0176 point 4)",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "sibling-local-")));
    const { folder, home } = await fixtureFolder(parent, "local");
    const { organization, budgets, prices } = await siblingModules(
      folder,
      home,
    );
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, budgets, binary);
    const run = async (...args: string[]) =>
      (
        await runModuleCommand(
          ["module", ...args, "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result;
    // The price list has never been started: its address is its lease.
    expect(await run("start", "gamma/budgets")).toMatchObject({
      outcome: "started",
      runtime: { url: `http://127.0.0.1:${budgets}/` },
    });
    const first = unitRequest(manager).environment;
    expect(first.LAZURIO_RUNTIME_SIBLING_PRICES_ORIGIN).toBe(
      `http://127.0.0.1:${prices}`,
    );
    expect(first.LAZURIO_RUNTIME_EXTERNAL_ORIGIN).toBeUndefined();
    expect(await run("stop", "gamma/budgets")).toMatchObject({
      outcome: "group-stopped",
    });
    // The price list is not on this Environment any more: the caller is not
    // startable. The start is refused by its slot, before the install (its
    // dependencies, removed here, stay absent) and without a unit.
    await rm(join(organization, "workspace", "prices"), {
      recursive: true,
      force: true,
    });
    const dependencies = join(
      organization,
      "workspace/budgets/app/node_modules",
    );
    const installed = join(dependencies, "fixture-dependency/package.json");
    expect(await Bun.file(installed).exists()).toBe(true);
    await rm(dependencies, { recursive: true, force: true });
    const units = manager.commands("systemd-run").length;
    expect(await run("start", "gamma/budgets")).toEqual({
      kind: "blocked",
      operation: "start",
      reason: "required-slot-missing",
      organization: "gamma",
      module: "budgets",
      app: "app/package.json",
      file: "workspace/prices",
    });
    expect(manager.commands("systemd-run")).toHaveLength(units);
    expect(await Bun.file(installed).exists()).toBe(false);
    expect(
      (
        await runModuleCommand(
          ["module", "start", "gamma/budgets", "--folder", folder],
          cliContext(home),
          host,
        )
      ).text,
    ).toContain("required-slot-missing (workspace/prices)");
    await rm(parent, { recursive: true, force: true });
  },
  60_000,
);

posixTest(
  "a module provides its own data mount before its start: refused with the slot while GitHub denies it, prepared and started on its declared branch once readable (launchpad-parity B7)",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "data-mount-")));
    const { folder, home } = await fixtureFolder(parent, "local");
    const world = await createWorld();
    try {
      const organization = await writeOrganization(folder, "example-org", {
        slug: "example-org",
        state: "current",
        modules: [{ id: "orders" }],
        slots: [
          {
            path: "workspace/orders/db",
            slug: "orders-data",
            materialization: "repository_db_mount",
            git: {
              url: "git@github.com:example-org/orders-data.git",
              branch: "v3",
            },
          },
        ],
      });
      const module = join(organization, "workspace", "orders");
      await runnableModule(module, home);
      const port = await moveLease(module, await freePort());
      await remoteRepository(
        world,
        "example-org/orders-data",
        (directory) => writeFile(join(directory, "README.md"), "orders data"),
        "v3",
      );
      const manager = createFakeServiceManager({
        runtimeDirectory: join(parent, "runtime"),
      });
      await mkdir(manager.runtimeDirectory);
      const hostWith = (
        repositories: Parameters<typeof stubGitHub>[1],
      ): ModuleHost => ({
        ...linuxHost(manager, home, port, binary),
        dataMounts: {
          github: stubGitHub(world, repositories).github,
          git: processContentGit({
            path: Bun.env.PATH,
            home: world.home,
            platform: process.platform,
            run: runTool,
            env: world.gitEnv,
          }),
          lockDirectory: world.lockDirectory,
        },
      });
      const run = async (host: ModuleHost, ...args: string[]) =>
        (
          await runModuleCommand(
            ["module", ...args, "--folder", folder, "--json"],
            cliContext(home),
            host,
          )
        ).result;
      const denied = hostWith({});
      const refused = {
        kind: "blocked",
        reason: "data-mount-denied",
        organization: "example-org",
        module: "orders",
        app: "app/package.json",
        file: "workspace/orders/db",
      } as const;
      const units = manager.commands("systemd-run").length;
      expect(await run(denied, "start", "example-org/orders")).toEqual({
        ...refused,
        operation: "start",
      });
      expect(await run(denied, "prepare", "example-org/orders")).toEqual({
        ...refused,
        operation: "prepare",
      });
      expect(manager.commands("systemd-run")).toHaveLength(units);
      expect(
        (
          await runModuleCommand(
            ["module", "start", "example-org/orders", "--folder", folder],
            cliContext(home),
            denied,
          )
        ).text,
      ).toContain("data-mount-denied (workspace/orders/db)");
      const db = join(module, "db");
      expect(await Bun.file(join(db, "README.md")).exists()).toBe(false);
      // Readable now: the start clones it on `v3` and starts the app.
      const readable = hostWith({
        repositories: { "example-org/orders-data": {} },
      });
      expect(await run(readable, "start", "example-org/orders")).toMatchObject({
        outcome: "started",
      });
      expect(await readFile(join(db, "README.md"), "utf8")).toBe("orders data");
      expect(await readFile(join(db, ".git", "HEAD"), "utf8")).toBe(
        "ref: refs/heads/v3\n",
      );
      expect(await run(readable, "stop", "example-org/orders")).toMatchObject({
        outcome: "group-stopped",
      });
    } finally {
      await world.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  60_000,
);

posixTest(
  "STAGING over the Environment's own data branch: only after its explicit step, every start checks db/ and only a verified one gives the app LAZURIO_RUNTIME_DATA_REPOSITORY",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "staging-data-")));
    const { folder, home } = await fixtureFolder(parent, "hosted");
    const world = await createWorld();
    try {
      const organization = await writeOrganization(folder, "example-org", {
        slug: "example-org",
        state: "current",
        modules: [{ id: "orders" }],
        slots: [
          {
            path: "workspace/orders/db",
            slug: "orders-data",
            materialization: "repository_db_mount",
            git: {
              url: "git@github.com:example-org/orders-data.git",
              branch: "v3",
            },
          },
        ],
      });
      const module = join(organization, "workspace", "orders");
      await runnableModule(module, home);
      const port = await moveLease(module, await freePort());
      await remoteRepository(
        world,
        "example-org/orders-data",
        (directory) =>
          writeFile(
            join(directory, "repository-db.yaml"),
            "schema_version: repository-db.config.v1\napp: orders\ndata_repo:\n  remote: git@github.com:example-org/orders-data.git\n  branch: v3\n",
          ),
        "v3",
      );
      const manager = createFakeServiceManager({
        runtimeDirectory: join(parent, "runtime"),
      });
      await mkdir(manager.runtimeDirectory);
      const staging = join(home, ".local", "state", "lazurio", "staging-data");
      const host: ModuleHost = {
        ...linuxHost(manager, home, port, binary),
        dataMounts: {
          github: stubGitHub(world, {
            repositories: { "example-org/orders-data": {} },
          }).github,
          git: processContentGit({
            path: Bun.env.PATH,
            home: world.home,
            platform: process.platform,
            run: runTool,
            env: world.gitEnv,
          }),
          lockDirectory: world.lockDirectory,
          staging: {
            directory: staging,
            git: stagingGit(async () => "/usr/bin/git"),
          },
        },
      };
      const run = async (...args: string[]) =>
        (
          await runModuleCommand(
            ["module", ...args, "--folder", folder, "--json"],
            cliContext(home),
            host,
          )
        ).result;
      const stagingData = async (...args: string[]) =>
        await runModuleStagingDataCommand(
          ["module", "staging-data", ...args, "--folder", folder],
          cliContext(home),
          host,
        );
      // Nobody took the step: the module starts exactly as before.
      expect(await run("start", "example-org/orders")).toMatchObject({
        outcome: "started",
      });
      expect(
        unitRequest(manager).environment.LAZURIO_RUNTIME_DATA_REPOSITORY,
      ).toBeUndefined();
      expect(
        (await stagingData("status", "example-org/orders", "--json")).result,
      ).toMatchObject({ kind: "staging-data", enabled: false });
      // The step is refused while the app runs, and taken once it stopped.
      expect(
        (await stagingData("prepare", "example-org/orders", "--json")).result,
      ).toMatchObject({ kind: "blocked", reason: "staging-data-running" });
      await run("stop", "example-org/orders");
      const branch = `env/${organizationWithEntry(20000, machineHost).name}`;
      const copy = join(staging, "example-org", "orders.git");
      const prepared = await stagingData(
        "prepare",
        "example-org/orders",
        "--json",
      );
      expect(prepared.code).toBe(0);
      expect(prepared.result).toMatchObject({
        kind: "staging-data",
        operation: "staging-data",
        organization: "example-org",
        module: "orders",
        outcome: "prepared",
        enabled: true,
        branch,
        copy,
        verification: { verified: true },
      });
      // A verified start: the app is told its Environment's branch.
      expect(await run("start", "example-org/orders")).toMatchObject({
        outcome: "started",
      });
      expect(
        JSON.parse(
          unitRequest(manager).environment
            .LAZURIO_RUNTIME_DATA_REPOSITORY as string,
        ),
      ).toEqual({ remote: copy, branch });
      await run("stop", "example-org/orders");
      // db/ pointed back at production by hand: refused, nothing changed.
      const db = join(module, "db");
      await runChild([
        "git",
        "-C",
        db,
        "remote",
        "set-url",
        "origin",
        "git@github.com:example-org/orders-data.git",
      ]);
      const units = manager.commands("systemd-run").length;
      expect(await run("start", "example-org/orders")).toEqual({
        kind: "blocked",
        operation: "start",
        reason: "staging-data-unverified",
        organization: "example-org",
        module: "orders",
        app: "app/package.json",
        file: "workspace/orders/db",
        detail: "origin",
      });
      expect(manager.commands("systemd-run")).toHaveLength(units);
      expect(
        (
          await runModuleCommand(
            ["module", "start", "example-org/orders", "--folder", folder],
            cliContext(home),
            host,
          )
        ).text,
      ).toContain("staging-data-unverified (workspace/orders/db: origin)");
      const status = await stagingData("status", "example-org/orders");
      expect(status.text).toContain("check       failed (origin)");
    } finally {
      await world.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
  60_000,
);

posixTest(
  "an app that declares organization_files gets the root's committed copy of exactly those files and revision.json in LAZURIO_ORGANIZATION_FILES_DIR, never the checkout, made again at every start (H20)",
  async () => {
    const parent = await realpath(await mkdtemp(join(root, "orgfiles-")));
    const { folder, home } = await fixtureFolder(parent, "local");
    const { organization, web } = await notesModule(folder, home, {
      organizationFiles: ["modules.manifest.json", "lazurio.organization.json"],
    });
    // The root as a Git checkout with its GitHub remote; `.env` is committed
    // too and never reaches the copy.
    await writeFile(join(organization, ".env"), "SECRET=1\n");
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], {
        cwd: organization,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home },
      });
      if (result.exitCode !== 0) throw new Error(result.stderr.toString());
      return result.stdout.toString().trim();
    };
    git("init", "-q", "-b", "main");
    git("config", "user.email", "fixture@example.test");
    git("config", "user.name", "fixture");
    git("remote", "add", "origin", "git@github.com:gamma/gamma-root.git");
    const commitRoot = () => {
      git("add", "lazurio.organization.json", "modules.manifest.json", ".env");
      git("commit", "-q", "-m", "root");
      return git("rev-parse", "HEAD");
    };
    const first = commitRoot();
    const manager = createFakeServiceManager({
      runtimeDirectory: join(parent, "runtime"),
      managerEnvironment: ["HOME=/home/admin", "PATH=/usr/bin"],
    });
    await mkdir(manager.runtimeDirectory);
    const host = linuxHost(manager, home, [web], binary);
    const run = async (...args: string[]) =>
      (
        await runModuleCommand(
          ["module", ...args, "--folder", folder, "--json"],
          cliContext(home),
          host,
        )
      ).result;
    expect(await run("start", "gamma/notes")).toMatchObject({
      outcome: "started",
    });
    // Its own place per checkout, Module and package, and the link to the
    // current copy in it.
    const copy = unitRequest(manager).environment
      .LAZURIO_ORGANIZATION_FILES_DIR as string;
    expect(copy).toMatch(
      new RegExp(
        `^${join(home, ".local/state/lazurio/organization-files/gamma/notes-")}[0-9a-f]{16}/current$`,
      ),
    );
    expect((await readdir(copy)).sort()).toEqual([
      "lazurio.organization.json",
      "modules.manifest.json",
      "revision.json",
    ]);
    for (const file of ["lazurio.organization.json", "modules.manifest.json"])
      expect(await readFile(join(copy, file), "utf8")).toBe(
        await readFile(join(organization, file), "utf8"),
      );
    const revision = JSON.parse(
      await readFile(join(copy, "revision.json"), "utf8"),
    );
    expect(revision).toMatchObject({
      schema_version: "lazurio.organization-files.v1",
      repository: "gamma/gamma-root",
      commit: first,
      files: ["modules.manifest.json", "lazurio.organization.json"],
    });
    expect(revision.fetched_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    // A committed change of the root reaches the copy at the next start.
    const manifest = join(organization, "modules.manifest.json");
    const changed = `${JSON.stringify(JSON.parse(await readFile(manifest, "utf8")), null, 2)}\n`;
    await writeFile(manifest, changed);
    const second = commitRoot();
    expect(await run("stop", "gamma/notes")).toMatchObject({
      outcome: "group-stopped",
    });
    expect(await run("start", "gamma/notes")).toMatchObject({
      outcome: "started",
    });
    expect(await readFile(join(copy, "modules.manifest.json"), "utf8")).toBe(
      changed,
    );
    expect(
      JSON.parse(await readFile(join(copy, "revision.json"), "utf8")).commit,
    ).toBe(second);
    await run("stop", "gamma/notes");
  },
  60_000,
);

test("every module process runs with Bun's runtime auto-install off, after whatever options its environment already passes (issue #254)", () => {
  const base = {
    HOME: "/home/operator",
    PATH: "/usr/bin:/bin",
    TMPDIR: "/tmp",
  };
  expect(moduleProcessEnvironment(base)).toEqual({
    ...base,
    BUN_OPTIONS: "--no-install",
  });
  // Options passed before stay, in their order; `--no-install` wins over an
  // option that would turn auto-install on, wherever it stands.
  for (const [passed, combined] of [
    ["", "--no-install"],
    ["--smol", "--smol --no-install"],
    ["  --smol  --install=force  ", "--smol  --install=force --no-install"],
    ["--no-install --smol", "--no-install --smol"],
  ] as const)
    expect(moduleProcessEnvironment({ ...base, BUN_OPTIONS: passed })).toEqual({
      ...base,
      BUN_OPTIONS: combined,
    });
  expect(base).toEqual({
    HOME: "/home/operator",
    PATH: "/usr/bin:/bin",
    TMPDIR: "/tmp",
  });
});
