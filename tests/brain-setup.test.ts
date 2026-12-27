import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainHttp } from "../src/brain/admin";
import { archiveOffMark } from "../src/brain/archive";
import {
  brainSetupAtStart,
  runBrainSetup,
  unitsWait,
} from "../src/brain/at-start";
import { runBrainCommand } from "../src/brain/cli";
import { readBrainState, writeBrainState } from "../src/brain/keys";
import { meaningPin } from "../src/brain/meaning-pin";
import {
  brainPaths,
  brainPin,
  brainRefreshService,
  brainRefreshTimer,
  brainUnit,
  releaseCommand,
} from "../src/brain/pin";
import { brainSetup, keysAfterVault, type SetupHost } from "../src/brain/setup";
import { brainStatus } from "../src/brain/status";
import { endStrayWriters, strayWriters } from "../src/brain/writers";
import type { ToolRunner } from "../src/tools/status";
import type { ProcessRunner } from "../src/update/self-check";
import { unitMarker } from "../src/update/service-control";
import released from "./fixtures/brain-units-released.json";
import { userManager, userRuntime } from "./fixtures/user-manager";

type ReleasedShape = Readonly<{
  releases: readonly string[];
  units: Readonly<Record<string, Readonly<Record<string, string>>>>;
}>;

// `lazurio brain setup` on a Personal Environment (plan LZD-0033 R11a),
// against stand-ins: Bun and `gbrain init` write what they would, systemctl
// is recorded, and a loopback server plays gbrain once its unit is started.
// Fictional tokens; no user manager, network or real brain is touched.

const brain = {
  up: false,
  timer: false,
  version: brainPin.version,
  admin: "",
  keys: [] as { id: string; name: string; token: string; status: string }[],
};
let server: ReturnType<typeof Bun.serve>;
let base: string;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      if (!brain.up) return new Response("", { status: 503 });
      const url = new URL(request.url);
      const body =
        request.method === "POST" ? await request.json().catch(() => ({})) : {};
      if (url.pathname === "/health")
        return Response.json({ status: "ok", version: brain.version });
      if (url.pathname === "/mcp") {
        const token = (request.headers.get("authorization") ?? "").replace(
          "Bearer ",
          "",
        );
        return new Response("{}", {
          status: brain.keys.some(
            (k) => k.token === token && k.status === "active",
          )
            ? 200
            : 401,
        });
      }
      if (url.pathname === "/admin/login")
        return body.token === brain.admin
          ? new Response("{}", { headers: { "set-cookie": "admin=1; Path=/" } })
          : new Response("{}", { status: 401 });
      if (url.pathname === "/admin/api/api-keys" && request.method === "GET")
        return Response.json(brain.keys);
      if (url.pathname === "/admin/api/api-keys") {
        const key = {
          id: `id-${brain.keys.length + 1}`,
          name: body.name,
          token: `tok-${brain.keys.length + 1}-${"x".repeat(32)}`,
          status: "active",
        };
        brain.keys.push(key);
        return Response.json({ id: key.id, token: key.token });
      }
      if (url.pathname === "/admin/api/api-keys/revoke")
        return Response.json({});
      return new Response("{}", { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});
afterAll(() => server.stop(true));

async function host(
  options: Readonly<{
    installFails?: boolean;
    existingUnit?: string;
    /** Other units of the brain's names, by name. */
    existingUnits?: Readonly<Record<string, string>>;
    /** A brain already here (its config). */
    existingBrain?: boolean;
    noHandover?: boolean;
  }> = {},
) {
  const root = await mkdtemp(join(tmpdir(), "brain-setup-"));
  const paths = brainPaths(join(root, "home"));
  const globalUnits = join(root, "etc-systemd-user");
  await mkdir(globalUnits, { recursive: true });
  // Machines' mark of C1: they hand the brain over on this host.
  const handover = join(root, "brain-handover");
  if (!options.noHandover) await writeFile(handover, "");
  if (options.existingUnit !== undefined) {
    await mkdir(paths.units, { recursive: true });
    await writeFile(join(paths.units, brainUnit), options.existingUnit);
  }
  for (const [name, text] of Object.entries(options.existingUnits ?? {})) {
    await mkdir(paths.units, { recursive: true });
    await writeFile(join(paths.units, name), text);
  }
  if (options.existingBrain) {
    await mkdir(paths.brain, { recursive: true });
    await writeFile(join(paths.brain, "config.json"), '{"brain":"theirs"}');
  }
  brain.up = false;
  brain.timer = false;
  brain.keys = [];
  const calls: string[][] = [];
  /** systemctl verbs that fail, changeable between runs. */
  const failing = new Set<string>();
  /** gbrain refuses to switch its archive off, changeable between runs. */
  const archive = { refused: false };
  const run: ToolRunner = async (command, _timeout, env) => {
    calls.push([...command]);
    if (command[1] === "transcripts") {
      // gbrain's switch is in its database: refused while the server holds
      // it (pglite_busy), else stored in the brain (here a file beside it).
      if (brain.up || archive.refused)
        return { exitCode: 1, stdout: '{"code":"pglite_busy"}', stderr: "" };
      await writeFile(join(paths.brain, "db-archive-off"), "off");
      return { exitCode: 0, stdout: '{"enabled":false}', stderr: "" };
    }
    if (command[1] === "add") {
      if (options.installFails) return { exitCode: 1, stdout: "", stderr: "" };
      const dir = env.BUN_INSTALL as string;
      const pkg = join(dir, "install", "global", "node_modules", "gbrain");
      await mkdir(pkg, { recursive: true });
      await writeFile(
        join(pkg, "package.json"),
        JSON.stringify({ version: brainPin.version }),
      );
      await mkdir(join(dir, "bin"), { recursive: true });
      await writeFile(join(dir, "bin", "gbrain"), "#!/bin/sh\n", {
        mode: 0o755,
      });
    } else if (command[1] === "init") {
      await mkdir(paths.brain, { recursive: true });
      await writeFile(join(paths.brain, "config.json"), "{}");
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  };
  const service: ProcessRunner = async (command) => {
    calls.push([...command]);
    if (failing.has(command[2] as string))
      return { exitCode: 1, stdout: "", stderr: "" };
    if (command[2] === "stop" && command[3] === brainUnit) brain.up = false;
    if (command.includes(brainRefreshTimer)) {
      if (command[2] === "stop") brain.timer = false;
      if (command[2] === "start" || command.includes("--now"))
        brain.timer = true;
    }
    if (command[2] === "is-active") {
      const on = command.at(-1) === brainUnit ? brain.up : brain.timer;
      return {
        exitCode: on ? 0 : 3,
        stdout: on ? "active\n" : "inactive\n",
        stderr: "",
      };
    }
    if (command[2] === "start" && command[3] === brainUnit) {
      // gbrain does not start without its owner credential, or on a brain
      // a run left half migrated.
      const admin = await readFile(paths.adminToken, "utf8").catch(() => null);
      const config = await readFile(
        join(paths.brain, "config.json"),
        "utf8",
      ).catch(() => null);
      if (admin === null || config === null || config.includes("half"))
        return { exitCode: 1, stdout: "", stderr: "" };
      brain.admin = admin.trim();
      brain.up = true;
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  };
  const setupHost: SetupHost = {
    async context() {
      return { kind: "supported" };
    },
    paths,
    globalUnits,
    handover,
    async health() {
      if (!brain.up) return null;
      return brain.version;
    },
    run,
    service: userManager(service),
    http: brainHttp,
    bun: "/fake/bun",
    // No Personalspace declares a vault yet: the brain stays local.
    vault: {
      folder: join(paths.home, "Lazurio"),
      gh: undefined,
    },
    idle: async () => true,
    env: { HOME: paths.home, PATH: "/usr/bin:/bin", ...userRuntime },
    base,
    tries: 3,
    waitMs: 1,
  };
  return { setupHost, paths, calls, failing, archive };
}

describe("brain setup", () => {
  test("a coordinator's vault read with the context is the one setup connects", async () => {
    const { setupHost, paths } = await host();
    // No Personalspace declares one, so the brain is local.
    expect((await brainSetup(setupHost)).vault).toBe("local");
    const declaration = {
      state: "declared",
      directory: join(paths.home, "Koordinator"),
      repo: "Example/example-coordinator-gbrain",
    } as const;
    const vault = {
      folder: join(paths.home, "Lazurio"),
      gh: undefined,
      declaration,
    };
    // Declared, and it waits for the account's sign-in to GitHub.
    expect((await brainSetup({ ...setupHost, vault })).vault).toBe("waits");
  });

  test("a Personal Environment without a brain gets the pinned release, a brain, Lazurio's units and the keys", async () => {
    const { setupHost, paths, calls } = await host();
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("installed");
    expect(result.keys).toEqual({
      launchpad: "minted",
      executor: "minted",
      probe: "minted",
    });
    expect(result.vault).toBe("local");
    expect(result.status).toMatchObject({ state: "running", owner: "lazurio" });
    // Bun installs the pinned commit into its own directory, no root.
    expect(calls.find((c) => c[1] === "add")).toEqual([
      "/fake/bun",
      "add",
      "--global",
      `github:${brainPin.repository}#${brainPin.commit}`,
    ]);
    // The brain is created by the pinned release, without embeddings.
    expect(calls.find((c) => c[1] === "init")).toEqual([
      releaseCommand(paths, brainPin.commit),
      "init",
      "--pglite",
      "--no-embedding",
      "--non-interactive",
    ]);
    // The owner credential: 0600, 64 hex characters, never in a unit.
    expect((await stat(paths.adminToken)).mode & 0o777).toBe(0o600);
    const unit = await readFile(join(paths.units, brainUnit), "utf8");
    expect(unit.startsWith(unitMarker)).toBe(true);
    expect(unit).toContain(
      `exec ${releaseCommand(paths, brainPin.commit)} serve --http --bind 127.0.0.1 --port 3131`,
    );
    expect(unit).not.toContain(brain.admin);
    expect(
      calls
        .filter((c) => c[0] === "systemctl" && !c[2]?.startsWith("is-"))
        .map((c) => c.slice(2)),
    ).toEqual([["daemon-reload"], ["enable", brainUnit], ["start", brainUnit]]);
    expect((await readBrainState(paths)).release).toEqual({
      commit: brainPin.commit,
      version: brainPin.version,
      command: releaseCommand(paths, brainPin.commit),
      source: "lazurio",
    });
  });

  test("a second run changes nothing and keeps every key", async () => {
    const { setupHost } = await host();
    await brainSetup(setupHost);
    const again = await brainSetup(setupHost);
    expect(again.server).toBe("running");
    expect(again.keys).toEqual({
      launchpad: "kept",
      executor: "kept",
      probe: "kept",
    });
  });

  test("until Machines mark the handover on this host, nothing is installed, taken over or minted", async () => {
    const { setupHost, calls, paths } = await host({ noHandover: true });
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({
      server: "waits-machines",
      status: { state: "not-installed", handover: false },
    });
    expect(calls).toEqual([]);
    expect(
      await stat(paths.units).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  test("a key the brain will not mint makes setup not finished: exit 1", async () => {
    const { setupHost, paths } = await host();
    await brainSetup(setupHost);
    // The owner credential no longer opens a session, and the handed-over
    // key stops working: nothing can be minted.
    await writeFile(paths.adminToken, `${"0".repeat(64)}\n`);
    for (const key of brain.keys) key.status = "revoked";
    const result = await runBrainCommand(["setup"], {
      identity: {} as never,
      platform: "linux",
      env: {},
      executable: "lazurio",
      host: setupHost,
    });
    expect(result.stdout).toContain("key launchpad failed");
    expect(result.code).toBe(1);
  });

  test("a brain already here without a unit is reported, never started or changed", async () => {
    const { setupHost, paths, calls } = await host({ existingBrain: true });
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({
      server: "existing-brain",
      status: { state: "not-installed", brain: true },
    });
    expect(calls).toEqual([]);
    expect(await readFile(join(paths.brain, "config.json"), "utf8")).toBe(
      '{"brain":"theirs"}',
    );
    expect((await readBrainState(paths)).install).toBeUndefined();
  });

  for (const verb of ["daemon-reload", "enable", "start"])
    test(`an install stopped at ${verb} is resumed by the next run, every step again, and only then recorded`, async () => {
      const { setupHost, paths, calls, failing } = await host();
      failing.add(verb);
      const first = await brainSetup(setupHost);
      expect(first.server).toBe("failed");
      const state = await readBrainState(paths);
      // The brain created under the journal is Lazurio's own: not reported
      // as someone else's, and no release recorded yet.
      expect(state.install?.commit).toBe(brainPin.commit);
      expect(state.release).toBeUndefined();
      failing.clear();
      brain.up = false;
      calls.length = 0;
      const again = await brainSetup(setupHost);
      expect(again.server).toBe("installed");
      expect(
        calls
          .filter((c) => c[0] === "systemctl" && !c[2]?.startsWith("is-"))
          .map((c) => c.slice(2)),
      ).toEqual([
        ["daemon-reload"],
        ["enable", brainUnit],
        ["start", brainUnit],
      ]);
      // The brain is not created twice.
      expect(calls.some((c) => c[1] === "init")).toBe(false);
      const after = await readBrainState(paths);
      expect(after.install).toBeUndefined();
      expect(after.release?.commit).toBe(brainPin.commit);
      expect((await brainSetup(setupHost)).server).toBe("running");
    });

  test("a failed install stops before anything is written or started", async () => {
    const { setupHost, paths, calls } = await host({ installFails: true });
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({ server: "failed", step: "install" });
    expect(calls.some((c) => c[0] === "systemctl")).toBe(false);
    expect(
      await stat(join(paths.units, brainUnit)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  test("the interim installer's brain waits for its owner's takeover; a foreign unit is left alone", async () => {
    const interim = `[Service]\nExecStart=/bin/bash -c 'GBRAIN_ADMIN_BOOTSTRAP_TOKEN="$$(cat %h/.gbrain/serve/admin-token)" exec %h/.bun/bin/gbrain serve --http --bind 127.0.0.1 --port 3131 --public-url http://127.0.0.1:3131'\n`;
    const a = await host({ existingUnit: interim });
    expect((await brainSetup(a.setupHost)).server).toBe("waits-takeover");
    expect(a.calls).toEqual([]);
    const b = await host({ existingUnit: "[Service]\nExecStart=/opt/other\n" });
    expect((await brainSetup(b.setupHost)).server).toBe("foreign");
    expect(b.calls).toEqual([]);
  });

  test("a refresh service or timer nobody of these wrote, or one unreadable, leaves the brain alone before anything is installed", async () => {
    for (const name of [brainRefreshService, brainRefreshTimer]) {
      const other = await host({
        existingUnits: { [name]: "[Service]\nExecStart=/opt/other\n" },
      });
      expect((await brainSetup(other.setupHost)).server).toBe("foreign");
      expect(other.calls).toEqual([]);
      expect(await readFile(join(other.paths.units, name), "utf8")).toBe(
        "[Service]\nExecStart=/opt/other\n",
      );
      // A Lazurio marker on it changes nothing.
      const marked = await host({
        existingUnits: {
          [name]: `${unitMarker}\n[Service]\nExecStart=/opt/other\n`,
        },
      });
      expect((await brainSetup(marked.setupHost)).server).toBe("foreign");
      expect(marked.calls).toEqual([]);
    }
    if (process.getuid?.() === 0) return;
    const hidden = await host({
      existingUnits: { [brainRefreshTimer]: "[Timer]\n" },
    });
    await chmod(join(hidden.paths.units, brainRefreshTimer), 0o000);
    const result = await brainSetup(hidden.setupHost);
    await chmod(join(hidden.paths.units, brainRefreshTimer), 0o644);
    expect(result.server).toBe("foreign");
    expect(result.status).toMatchObject({ owner: "unreadable" });
    expect(hidden.calls).toEqual([]);
  });
});

describe("the agents' conversations stay out of the memory; deliberate notes go on", () => {
  const switches = (calls: string[][]) =>
    calls.filter((c) => c[1] === "transcripts");
  const stops = (calls: string[][]) =>
    calls.filter((c) => c[2] === "stop" && c[3] === brainUnit).length;
  const marked = (paths: ReturnType<typeof brainPaths>) =>
    stat(join(paths.brain, archiveOffMark)).then(
      () => true,
      () => false,
    );
  const storedOff = (paths: ReturnType<typeof brainPaths>) =>
    stat(join(paths.brain, "db-archive-off")).then(
      () => true,
      () => false,
    );

  test("a new brain has gbrain's archive off before its first start, with no stop", async () => {
    const { setupHost, paths, calls } = await host();
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("installed");
    expect(result.archive).toBe("off");
    // gbrain's own switch, by the pinned release, and nothing else of its
    // configuration.
    expect(switches(calls)).toEqual([
      [
        releaseCommand(paths, brainPin.commit),
        "transcripts",
        "archive",
        "off",
        "--json",
      ],
    ]);
    const first = calls.findIndex((c) => c[1] === "transcripts");
    const start = calls.findIndex(
      (c) => c[2] === "start" && c[3] === brainUnit,
    );
    expect(first).toBeLessThan(start);
    expect(stops(calls)).toBe(0);
    expect(await storedOff(paths)).toBe(true);
    expect(await marked(paths)).toBe(true);
    // A second run neither stops the server nor switches again.
    const again = await brainSetup(setupHost);
    expect(again.archive).toBe("off");
    expect(switches(calls)).toHaveLength(1);
    expect(stops(calls)).toBe(0);
  });

  test("a brain that runs from before is switched off with a short stop, only while Buddy is idle", async () => {
    const { setupHost, paths, calls } = await host();
    await brainSetup(setupHost);
    // A brain from before this change: its archive on, no mark.
    await rm(join(paths.brain, archiveOffMark));
    await rm(join(paths.brain, "db-archive-off"));
    // Buddy works: nothing stops, nothing is switched.
    const busy = await brainSetup({ ...setupHost, idle: async () => false });
    expect(busy.archive).toBe("waits-idle");
    expect(stops(calls)).toBe(0);
    expect(switches(calls)).toHaveLength(1);
    // Buddy idle: one stop, the switch, the server running again.
    const idle = await brainSetup(setupHost);
    expect(idle.archive).toBe("off");
    expect(stops(calls)).toBe(1);
    expect(await storedOff(paths)).toBe(true);
    expect(await marked(paths)).toBe(true);
    expect(idle.status).toMatchObject({ state: "running" });
  });

  test("a new brain whose switch gbrain refuses is not started; the next run finishes the install with it off", async () => {
    const { setupHost, paths, calls, archive } = await host();
    archive.refused = true;
    const first = await brainSetup(setupHost);
    expect(first).toMatchObject({ server: "failed", step: "archive" });
    // The new brain never ran, so its upkeep never read a conversation.
    expect(calls.some((c) => c[2] === "start" && c[3] === brainUnit)).toBe(
      false,
    );
    expect(await marked(paths)).toBe(false);
    archive.refused = false;
    const again = await brainSetup(setupHost);
    expect(again.server).toBe("installed");
    expect(again.archive).toBe("off");
    expect(await storedOff(paths)).toBe(true);
    expect(await marked(paths)).toBe(true);
  });

  test("a first install refused once is finished by the Launchpad's next run: through the CLI, its parser and the loop", async () => {
    const { setupHost, paths, calls, archive } = await host();
    archive.refused = true;
    // The Launchpad runs `lazurio brain setup --json` as its child; here the
    // child is the real CLI over the stand.
    const child: ToolRunner = async (command) => {
      const out = await runBrainCommand(command.slice(2), {
        identity: {} as never,
        platform: "linux",
        env: {},
        executable: "lazurio",
        host: setupHost,
      });
      return {
        exitCode: out.code,
        stdout: (out.stdout as string | undefined) ?? "",
        stderr: (out.stderr as string | undefined) ?? "",
      };
    };
    const seen: Array<string | undefined> = [];
    const labels = await brainSetupAtStart({
      run: async () => {
        const read = await runBrainSetup({
          executable: "lazurio",
          run: child,
          env: {},
        });
        seen.push(read === null ? "none" : `${read.server} ${read.archive}`);
        return read;
      },
      handover: async () => true,
      signal: new AbortController().signal,
      sleep: async () => {
        // The refusal was passing.
        archive.refused = false;
      },
    });
    expect(seen).toEqual(["failed failed:refused", "installed off"]);
    expect(labels).toMatchObject({ server: "installed", archive: "off" });
    // Started once, and only with the archive off.
    expect(
      calls.filter((c) => c[2] === "start" && c[3] === brainUnit),
    ).toHaveLength(1);
    expect(await storedOff(paths)).toBe(true);
  });

  test("a running brain's switch that fails leaves no mark and the server running, and setup says so", async () => {
    const { setupHost, paths, archive } = await host();
    await brainSetup(setupHost);
    await rm(join(paths.brain, archiveOffMark));
    await rm(join(paths.brain, "db-archive-off"));
    archive.refused = true;
    const cli = await runBrainCommand(["setup", "--json"], {
      identity: {} as never,
      platform: "linux",
      env: {},
      executable: "lazurio",
      host: setupHost,
    });
    // Not finished: the exit status says so, and the outcome is printed.
    expect(cli.code).toBe(1);
    expect(JSON.parse(cli.stdout as string)).toMatchObject({
      server: "running",
      archive: "failed:refused",
    });
    expect(await marked(paths)).toBe(false);
    archive.refused = false;
    const text = await runBrainCommand(["setup"], {
      identity: {} as never,
      platform: "linux",
      env: {},
      executable: "lazurio",
      host: setupHost,
    });
    expect(text.code).toBe(0);
    expect(text.stdout).toContain("archive off");
  });

  test("the Launchpad runs setup again until the archive is off, also where search by meaning has nothing left", async () => {
    // Busy, then idle: a brain from before, its archive on.
    const busy = await host();
    await brainSetup(busy.setupHost);
    await rm(join(busy.paths.brain, archiveOffMark));
    await rm(join(busy.paths.brain, "db-archive-off"));
    let idle = false;
    const busyHost = { ...busy.setupHost, idle: async () => idle };
    const labels = (r: Awaited<ReturnType<typeof brainSetup>>) => ({
      server: r.server,
      ...(r.archive === undefined ? {} : { archive: r.archive }),
      meaning: "on",
    });
    const seen: string[] = [];
    const first = await brainSetupAtStart({
      run: async () => {
        const result = await brainSetup(busyHost);
        seen.push(result.archive ?? "");
        return labels(result);
      },
      handover: async () => true,
      signal: new AbortController().signal,
      sleep: async () => {
        idle = true;
      },
    });
    expect(seen).toEqual(["waits-idle", "off"]);
    expect(first).toMatchObject({ archive: "off", meaning: "on" });
    // A failed switch, then one that succeeds.
    const failing = await host();
    await brainSetup(failing.setupHost);
    await rm(join(failing.paths.brain, archiveOffMark));
    await rm(join(failing.paths.brain, "db-archive-off"));
    failing.archive.refused = true;
    const tried: string[] = [];
    await brainSetupAtStart({
      run: async () => {
        const result = await brainSetup(failing.setupHost);
        tried.push(result.archive ?? "");
        return labels(result);
      },
      handover: async () => true,
      signal: new AbortController().signal,
      sleep: async () => {
        failing.archive.refused = false;
      },
    });
    expect(tried).toEqual(["failed:refused", "off"]);
    // Bounded: an archive that never switches is tried `fills` times, no more.
    const never = await host();
    await brainSetup(never.setupHost);
    await rm(join(never.paths.brain, archiveOffMark));
    never.archive.refused = true;
    let runs = 0;
    await brainSetupAtStart({
      run: async () => {
        runs += 1;
        return labels(await brainSetup(never.setupHost));
      },
      handover: async () => true,
      signal: new AbortController().signal,
      fills: 3,
      sleep: async () => {},
    });
    expect(runs).toBe(4);
  });

  test("the mark goes with the brain: a brain made anew is switched off again, a copy brought back keeps it", async () => {
    const { setupHost, paths, calls } = await host();
    await brainSetup(setupHost);
    // A copy of the brain (as before a move or a window) carries the mark
    // with the database it belongs to.
    const copy = join(paths.home, ".gbrain.copy");
    await cp(paths.brain, copy, { recursive: true });
    // A brain made anew (its vault's rebuild): neither the switch nor the
    // mark.
    await rm(paths.brain, { recursive: true });
    await mkdir(paths.brain, { recursive: true });
    await cp(join(copy, "config.json"), join(paths.brain, "config.json"));
    await cp(join(copy, "serve"), join(paths.brain, "serve"), {
      recursive: true,
    });
    expect((await brainSetup(setupHost)).archive).toBe("off");
    expect(switches(calls)).toHaveLength(2);
    // The copy brought back: switched off already, nothing to do.
    await rm(paths.brain, { recursive: true });
    await rename(copy, paths.brain);
    expect((await brainSetup(setupHost)).archive).toBe("off");
    expect(switches(calls)).toHaveLength(2);
  });

  test("deliberate notes go on: the keys that write (Executor's, the Launchpad's) are kept and answer", async () => {
    const { setupHost } = await host();
    await brainSetup(setupHost);
    const again = await brainSetup(setupHost);
    expect(again.archive).toBe("off");
    expect(again.keys).toEqual({
      launchpad: "kept",
      executor: "kept",
      probe: "kept",
    });
    // Each key still answers on MCP (the stand's server checks the token).
    for (const key of brain.keys) {
      const answer = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${key.token}` },
        body: "{}",
      });
      expect(answer.status).toBe(200);
    }
  });
});

describe("keys after the vault's step", () => {
  const done = { state: "done", at: "2026-11-19T01:00:00.000Z" };
  test("a rebuild that succeeded and was followed by a failed durability or timer still gets its keys", () => {
    for (const failure of ["stop:durability-not-on", "stop:timer-not-on"])
      expect(keysAfterVault(failure as never, undefined, done)).toBe(true);
    expect(
      keysAfterVault(
        "stop:durability,timer-not-on",
        { ...done, at: "x" },
        done,
      ),
    ).toBe(true);
  });
  test("a recovered or rolled-back rebuild gets its keys; an unchanged record does not", () => {
    expect(keysAfterVault("stop:rebuild-interrupted", done, done)).toBe(true);
    expect(keysAfterVault("connected", done, done)).toBe(false);
    expect(keysAfterVault("stop:durability-not-on", done, done)).toBe(false);
    expect(keysAfterVault("local", undefined, undefined)).toBe(false);
  });
});

describe("what a dead run left, before the brain starts", () => {
  const at = "2026-11-19T00:00:00.000Z";

  test("a rebuild that died with ~/.gbrain moved to its copy: setup brings it back before starting anything", async () => {
    const { setupHost, paths } = await host();
    await brainSetup(setupHost);
    // The run died in `moving`: the brain (its owner credential with it) is
    // only in its copy, so its server cannot start.
    const backup = ".gbrain.bak-20261119T000000Z";
    await rename(paths.brain, join(paths.home, backup));
    brain.up = false;
    await writeBrainState(paths, {
      ...(await readBrainState(paths)),
      vault: {
        rebuild: {
          state: "moving",
          at,
          backup,
          vaultDir: join(paths.home, "vault"),
          moveAside: false,
        },
      },
    });
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("running");
    expect(await readFile(join(paths.brain, "config.json"), "utf8")).toBe("{}");
    expect((await readBrainState(paths)).vault?.rebuild?.state).toBe(
      "restored-after-interrupted",
    );
    expect(brain.up && brain.timer).toBe(true);
  });

  test("a switch to search by meaning that died half migrated: the copy comes back though the brain does not start", async () => {
    const { setupHost, paths } = await host();
    await brainSetup(setupHost);
    const backup = ".gbrain.bak-meaning-20261119T000000Z";
    await cp(paths.brain, join(paths.home, backup), { recursive: true });
    await writeFile(join(paths.brain, "config.json"), '{"half":true}');
    brain.up = false;
    await writeBrainState(paths, {
      ...(await readBrainState(paths)),
      meaningAttempt: {
        provider: meaningPin.provider,
        result: "started",
        at,
        backup,
      },
    });
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("running");
    expect(await readFile(join(paths.brain, "config.json"), "utf8")).toBe("{}");
    expect((await readBrainState(paths)).meaningAttempt).toMatchObject({
      result: "restored",
      reason: "interrupted",
    });
  });

  test("the facts' stop a run left, with starts that keep failing: each setup ends in a wait the Launchpad repeats, the record kept until the server answers", async () => {
    const { setupHost, paths } = await host();
    await brainSetup(setupHost);
    const stopping = "2026-11-22T10:00:00.000Z";
    await writeBrainState(paths, {
      ...(await readBrainState(paths)),
      meaningFacts: { stopping },
    });
    // The server is down, and gbrain does not start on this brain for now.
    brain.up = false;
    await writeFile(join(paths.brain, "config.json"), '{"half":true}');
    const labels = async () => {
      const result = await brainSetup(setupHost);
      return Object.freeze({
        server: result.server,
        ...(result.meaning === undefined ? {} : { meaning: result.meaning }),
      });
    };
    const failing = await brainSetup(setupHost);
    // Not a failed start that ends the Launchpad's runs: a wait it repeats.
    expect(failing).toMatchObject({ meaning: "waits:facts-start" });
    expect((await readBrainState(paths)).meaningFacts?.stopping).toBe(stopping);
    // The Launchpad's loop: two more runs fail to start it, then gbrain
    // starts again, and the run after it finds the server answering.
    let runs = 0;
    const final = await brainSetupAtStart({
      run: async () => {
        runs += 1;
        if (runs === 3) await writeFile(join(paths.brain, "config.json"), "{}");
        return labels();
      },
      handover: async () => true,
      signal: new AbortController().signal,
      fillMs: 1,
      sleep: async () => undefined,
    });
    expect(runs).toBe(3);
    expect(final?.server).toBe("running");
    expect(brain.up).toBe(true);
    expect(
      (await readBrainState(paths)).meaningFacts?.stopping,
    ).toBeUndefined();
  });

  test("a takeover whose way back failed waits for a person, even where Lazurio's unit is in place", async () => {
    const { setupHost, paths, calls } = await host();
    await brainSetup(setupHost);
    await writeBrainState(paths, {
      ...(await readBrainState(paths)),
      takeover: { consent: at, state: "restore-failed-reload", at },
    });
    brain.up = false;
    calls.length = 0;
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({
      server: "takeover-refused",
      takeover: "restore-failed:reload",
    });
    expect(calls.some((c) => c[2] === "start" || c[1] === "add")).toBe(false);
  });

  // The person's brain runs only on a Remote Environment on Linux (`lazurio
  // brain` is `unsupported` elsewhere), and stray writers are found in
  // /proc: the test runs where that is.
  test.skipIf(process.platform !== "linux")(
    "a gbrain command a dead run left still writing is ended before setup goes on",
    async () => {
      const { setupHost, paths } = await host();
      await brainSetup(setupHost);
      // An embedding of Lazurio's release, in its own process group, as a
      // killed setup leaves it.
      const command = releaseCommand(paths, brainPin.commit);
      const writer = spawn(
        process.execPath,
        ["-e", "setInterval(() => {}, 1000)", command, "embed", "--stale"],
        { detached: true, stdio: "ignore" },
      );
      const ended = new Promise((resolve) => writer.once("exit", resolve));
      const gone = () => writer.exitCode !== null || writer.signalCode !== null;
      // Every wait is bounded well inside the test's own limit (Bun's limit
      // does not cancel the test nor run its `finally`), so a hang fails
      // here and the writer is still killed and reaped.
      const within = <T>(ms: number, what: string, promise: Promise<T>) =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`${what}: no end in ${ms} ms`)),
              ms,
            ),
          ),
        ]);
      try {
        await new Promise((resolve) => setTimeout(resolve, 200));
        const result = await within(8_000, "setup", brainSetup(setupHost));
        expect(result.server).toBe("running");
        await within(2_000, "the writer's end", ended);
        expect(gone()).toBe(true);
      } finally {
        if (!gone()) {
          try {
            process.kill(-(writer.pid as number), "SIGKILL");
          } catch {
            writer.kill("SIGKILL");
          }
          await within(2_000, "the writer's reaping", ended).catch(
            () => undefined,
          );
        }
      }
    },
    20_000,
  );

  test("where there is no /proc to read, no writer is found and nothing waits", async () => {
    const paths = brainPaths(await mkdtemp(join(tmpdir(), "brain-writers-")));
    const proc = join(paths.home, "no-proc");
    expect(await strayWriters(paths, proc)).toEqual([]);
    expect(await endStrayWriters(paths, { proc, graceMs: 10 })).toBe(true);
  });
});

// #1214: a Folder whose state cannot be read right now (an update's refresh
// writing it) is a wait, not a verdict on the Environment; a preset that
// rules the memory out stays unsupported.
describe("setup where the Folder's state cannot be read right now", () => {
  test("folder-unreadable answers waits-folder; not-personal stays unsupported", async () => {
    const { setupHost } = await host();
    const waiting = await brainSetup({
      ...setupHost,
      context: async () => ({
        kind: "unsupported",
        reason: "folder-unreadable",
      }),
    });
    expect(waiting.server).toBe("waits-folder");
    const ruledOut = await brainSetup({
      ...setupHost,
      context: async () => ({ kind: "unsupported", reason: "not-personal" }),
    });
    expect(ruledOut.server).toBe("unsupported");
  });
});

// The canary of v0.1.31-rc.2: units an earlier release wrote, on a brain
// already on the pin, were read as foreign and left; the server never got
// the local model's batch limit (#1301). Each case starts from a brain
// this release installed, then puts back units exactly as v0.1.24 to
// v0.1.31-rc.1 wrote them (tests/fixtures/brain-units-released.json).
describe("units an earlier release wrote, on a brain that runs the pin", () => {
  const earlier = (
    paths: ReturnType<typeof brainPaths>,
    kind: "pinned" | "pinned+meaning",
  ) => {
    const shape = (released as readonly ReleasedShape[])[0] as ReleasedShape;
    expect(shape.releases).toContain("v0.1.30");
    expect(shape.releases).toContain("v0.1.31-rc.1");
    const command = releaseCommand(paths, brainPin.commit);
    return Object.entries(shape.units[kind] ?? {}).map(
      ([name, raw]) => [name, raw.replaceAll("{{command}}", command)] as const,
    );
  };
  const putBack = async (
    paths: ReturnType<typeof brainPaths>,
    units: readonly (readonly [string, string])[],
  ) => {
    for (const [name, text] of units)
      await writeFile(join(paths.units, name), text);
  };
  const restarts = (calls: string[][]) =>
    calls.filter((c) => c[2] === "restart" && c[3] === brainUnit).length;
  /** A brain this release installed, search by meaning on. */
  const installed = async (meaning: boolean) => {
    const h = await host();
    expect((await brainSetup(h.setupHost)).server).toBe("installed");
    if (meaning)
      await writeBrainState(h.paths, {
        ...(await readBrainState(h.paths)),
        meaning: {
          provider: meaningPin.provider,
          dimensions: meaningPin.dimensions,
          at: "2026-11-20T05:55:07.000Z",
        },
      });
    return h;
  };

  test("with search by meaning on (Bob from rc.1 or rc.2, any Environment from 0.1.24 to 0.1.30): rewritten with the batch limit and the server restarted", async () => {
    const { setupHost, paths, calls } = await installed(true);
    await putBack(paths, earlier(paths, "pinned+meaning"));
    expect((await brainStatus(setupHost)).state).toBe("running");
    const before = restarts(calls);
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({ server: "running", units: "rewritten" });
    expect(restarts(calls)).toBe(before + 1);
    const unit = await readFile(join(paths.units, brainUnit), "utf8");
    expect(unit).toContain("Environment=GBRAIN_AI_EMBED_TIMEOUT_MS=600000");
    expect(unit).toContain(
      "Environment=LLAMA_SERVER_BASE_URL=http://127.0.0.1:3132/v1",
    );
    // The next run finds them this release's: nothing restarts.
    const again = await brainSetup(setupHost);
    expect(again.units).toBeUndefined();
    expect(restarts(calls)).toBe(before + 1);
  });

  test("while Buddy works: nothing is rewritten or restarted until a run where Buddy is idle", async () => {
    const { setupHost, paths, calls } = await installed(true);
    const units = earlier(paths, "pinned+meaning");
    await putBack(paths, units);
    const before = restarts(calls);
    const busy = await brainSetup({ ...setupHost, idle: async () => false });
    expect(busy).toMatchObject({ server: "running", units: "waits-idle" });
    expect(restarts(calls)).toBe(before);
    for (const [name, text] of units)
      expect(await readFile(join(paths.units, name), "utf8")).toBe(text);
    expect(unitsWait({ server: busy.server, units: "waits-idle" })).toBe(true);
    expect((await brainSetup(setupHost)).units).toBe("rewritten");
  });

  test("a unit Lazurio did not write is left as it is: the brain is foreign", async () => {
    const { setupHost, paths, calls } = await installed(true);
    const units = earlier(paths, "pinned+meaning");
    const [, server] = units.find(([name]) => name === brainUnit) as readonly [
      string,
      string,
    ];
    const theirs = `${server}Environment=THEIRS=1\n`;
    await putBack(paths, units);
    await writeFile(join(paths.units, brainUnit), theirs);
    const before = restarts(calls);
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("foreign");
    expect(result.units).toBeUndefined();
    expect(restarts(calls)).toBe(before);
    expect(await readFile(join(paths.units, brainUnit), "utf8")).toBe(theirs);
  });

  // Review of #1302: the files are written before systemd reloads them, so
  // a reload or restart that failed, or a run that died after the write,
  // left the next run nothing stale to see and the server on the old units.
  for (const verb of ["daemon-reload", "restart"] as const)
    test(`a ${verb} that fails is finished by the next run, though the files are current then`, async () => {
      const { setupHost, paths, calls, failing } = await installed(true);
      await putBack(paths, earlier(paths, "pinned+meaning"));
      failing.add(verb);
      const failed = await brainSetup(setupHost);
      expect(failed).toMatchObject({
        server: "failed",
        step: "units",
        units: "failed",
      });
      expect((await readBrainState(paths)).unitsRefresh).toBeDefined();
      failing.delete(verb);
      const before = restarts(calls);
      const again = await brainSetup(setupHost);
      expect(again).toMatchObject({ server: "running", units: "rewritten" });
      expect(restarts(calls)).toBe(before + 1);
      expect((await readBrainState(paths)).unitsRefresh).toBeUndefined();
      expect(await readFile(join(paths.units, brainUnit), "utf8")).toContain(
        "Environment=GBRAIN_AI_EMBED_TIMEOUT_MS=600000",
      );
    });

  test("a run that died after writing the units: the next run reloads and restarts", async () => {
    const { setupHost, paths, calls } = await installed(true);
    // As that run left it: this release's units on disk, the refresh owed.
    await writeBrainState(paths, {
      ...(await readBrainState(paths)),
      unitsRefresh: { at: "2026-11-28T21:30:00.000Z" },
    });
    const before = restarts(calls);
    const reloads = calls.filter((c) => c[2] === "daemon-reload").length;
    expect(await brainSetup(setupHost)).toMatchObject({
      server: "running",
      units: "rewritten",
    });
    expect(restarts(calls)).toBe(before + 1);
    expect(calls.filter((c) => c[2] === "daemon-reload").length).toBe(
      reloads + 1,
    );
    expect((await readBrainState(paths)).unitsRefresh).toBeUndefined();
  });

  test("a stopped server with units of an earlier release starts on this release's", async () => {
    const { setupHost, paths, calls } = await installed(true);
    await putBack(paths, earlier(paths, "pinned+meaning"));
    brain.up = false;
    expect((await brainStatus(setupHost)).state).toBe("not-running");
    const from = calls.length;
    const result = await brainSetup(setupHost);
    expect(result).toMatchObject({ server: "started", units: "rewritten" });
    expect(await readFile(join(paths.units, brainUnit), "utf8")).toContain(
      "Environment=GBRAIN_AI_EMBED_TIMEOUT_MS=600000",
    );
    // Reloaded before the start, and no restart of a server that was down.
    const run = calls.slice(from);
    const reload = run.findIndex((c) => c[2] === "daemon-reload");
    const start = run.findIndex((c) => c[2] === "start" && c[3] === brainUnit);
    expect(reload).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(reload);
    expect(run.filter((c) => c[2] === "restart")).toEqual([]);
    expect(brain.up).toBe(true);
  });

  test("without search by meaning nothing changes: those units are this release's already", async () => {
    const { setupHost, paths, calls } = await installed(false);
    const units = earlier(paths, "pinned");
    await putBack(paths, units);
    const before = restarts(calls);
    const result = await brainSetup(setupHost);
    expect(result.server).toBe("running");
    expect(result.units).toBeUndefined();
    expect(restarts(calls)).toBe(before);
    for (const [name, text] of units)
      expect(await readFile(join(paths.units, name), "utf8")).toBe(text);
  });
});
