import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { runServiceCommand } from "../src/service/cli";
import { originOf, parseService, serviceUnitText } from "../src/service/model";
import { runTool, type ToolRunner } from "../src/tools/status";
import { commitOf, target } from "./fixtures/update-world";
import { gitEnv, removeWorlds, world } from "./fixtures/workshop-world";

// What has to keep running (decision 0242, F78). Real Git repositories in a
// temporary home and a stand-in for systemd that keeps what was asked of it.

const copies: string[] = [];
afterEach(async () => {
  // Installed copies are read-only, and so is what lies around them.
  for (const path of copies.splice(0))
    await runTool(["chmod", "-R", "u+w", path], 5_000, gitEnv("/"));
  await removeWorlds();
});

const declaration = {
  schema: "lazurio.service.v1",
  name: "disk-report",
  description: "Daily report of the disk",
  run: ["./report.sh", "--short"],
  schedule: "*-*-* 14:00:00 UTC",
};

async function services() {
  const w = await world();
  copies.push(w.folder);
  const units = join(w.home, ".config", "systemd", "user");
  const data = join(w.home, ".local", "state", "lazurio", "services");
  const calls: string[] = [];
  const active = new Set<string>();
  let refuses: string | undefined;
  const run: ToolRunner = async (command, timeoutMs, env, options) => {
    const [program, ...rest] = command;
    const done = { exitCode: 0, stdout: "", stderr: "" };
    if (program === "systemd-analyze")
      return rest.at(-1) === "never" ? { ...done, exitCode: 1 } : done;
    if (program !== "systemctl")
      return runTool(command, timeoutMs, env, options);
    const [, verb = "", ...more] = rest;
    const unit = more.at(-1) ?? "";
    if (verb === "show") {
      const state = active.has(unit) ? "active" : "inactive";
      return { ...done, stdout: `Result=success\nActiveState=${state}\n` };
    }
    if (verb === "is-active")
      return { ...done, exitCode: active.has(unit) ? 0 : 3 };
    calls.push([verb, unit].filter((one) => one !== "").join(" "));
    if (verb === refuses) return { ...done, exitCode: 1, stderr: "refused" };
    if (verb === "restart") active.add(unit);
    if (verb === "disable") active.delete(unit);
    return done;
  };
  const command = async (...args: string[]) => {
    const answer = await runServiceCommand(
      [...args, "--folder", w.folder, "--json"],
      {
        identity: { version: "1.0.0", commit: commitOf("1.0.0"), target },
        platform: "linux",
        env: gitEnv(w.home),
        executable: join(w.home, "unused"),
        hostedFolder: undefined,
        cwd: w.folder,
      },
      { run },
    );
    return JSON.parse(answer.stdout ?? JSON.stringify(answer));
  };
  const source = join(w.checkout, "services", "disk-report");
  /** The declared folder, published on the default branch. */
  const publish = async (
    declared: Record<string, unknown> = declaration,
    script = "#!/bin/sh\necho one\n",
  ) => {
    await mkdir(join(source, "lib"), { recursive: true });
    await writeFile(
      join(source, "lazurio.service.json"),
      JSON.stringify(declared),
    );
    await writeFile(join(source, "report.sh"), script, { mode: 0o755 });
    await writeFile(
      join(source, "lib", "bytes.bin"),
      new Uint8Array([0, 255, 13, 10]),
    );
    await w.git(w.checkout, "add", ".");
    await w.git(
      w.checkout,
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "service",
    );
    await w.git(w.checkout, "push", "--quiet", "origin", "v3");
  };
  return {
    ...w,
    units,
    data,
    source,
    calls,
    active,
    copy: join(w.folder, "services", "disk-report"),
    command,
    publish,
    install: () => command("install", source),
    refuse: (verb: string | undefined) => {
      refuses = verb;
    },
  };
}

test("installs what is published, starts its timer and lists it", async () => {
  const s = await services();
  await s.publish();
  const head = await s.git(s.checkout, "rev-parse", "HEAD");
  expect(await s.install()).toEqual({
    kind: "service-installed",
    name: "disk-report",
    copy: s.copy,
    data: join(s.data, "disk-report"),
    commit: head,
    state: "installed",
  });
  expect(s.calls).toEqual([
    "daemon-reload",
    "enable lazurio-service-disk-report.timer",
    "restart lazurio-service-disk-report.timer",
  ]);
  // Bytes, the right to run and nothing writable.
  expect([...(await readFile(join(s.copy, "lib", "bytes.bin")))]).toEqual([
    0, 255, 13, 10,
  ]);
  expect((await stat(join(s.copy, "report.sh"))).mode & 0o777).toBe(0o500);
  expect((await stat(s.copy)).mode & 0o777).toBe(0o500);
  expect((await stat(join(s.data, "disk-report"))).mode & 0o777).toBe(0o700);
  const unit = await readFile(
    join(s.units, "lazurio-service-disk-report.service"),
    "utf8",
  );
  expect(unit).toContain(`ExecStart=${s.copy}/report.sh --short\n`);
  expect(unit).toContain("Type=oneshot\nTimeoutStartSec=3600\n");
  expect(originOf(unit)).toEqual({
    folder: s.folder,
    checkout: "organizations/Contoso_GEN4/forecast",
    path: "services/disk-report",
    branch: "v3",
    commit: head,
  });
  expect((await s.command("list")).services).toEqual([
    {
      name: "disk-report",
      source: "organizations/Contoso_GEN4/forecast/services/disk-report",
      commit: head,
      copy: "same",
      newer: false,
      schedule: "*-*-* 14:00:00 UTC",
      state: "waiting",
      lastRun: null,
      nextRun: null,
    },
  ]);
  s.calls.length = 0;
  expect((await s.install()).state).toBe("current");
  expect(s.calls).toEqual([]);
});

test("local work is not installed, and a newer version comes only when asked", async () => {
  const s = await services();
  await mkdir(s.source, { recursive: true });
  await writeFile(
    join(s.source, "lazurio.service.json"),
    JSON.stringify(declaration),
  );
  expect((await s.install()).reason).toBe("not-published");
  await s.publish();
  await writeFile(join(s.source, "report.sh"), "local\n");
  await s.install();
  const script = join(s.copy, "report.sh");
  expect(await readFile(script, "utf8")).toBe("#!/bin/sh\necho one\n");

  await s.publish(declaration, "#!/bin/sh\necho two\n");
  expect((await s.command("list")).services[0].newer).toBe(true);
  expect((await s.command("restore")).services).toEqual([
    { name: "disk-report", state: "present" },
  ]);
  expect(await readFile(script, "utf8")).toContain("one");
  expect((await s.install()).state).toBe("updated");
  expect(await readFile(script, "utf8")).toContain("two");
  expect((await s.command("list")).services[0].newer).toBe(false);
  expect((await readdir(join(s.folder, "services"))).sort()).toEqual([
    ".lazurio-services.json",
    "disk-report",
  ]);
});

test("the whole folder of copies may be deleted: the list knows and restores the same version", async () => {
  const s = await services();
  await s.publish();
  await s.install();
  await s.publish(declaration, "#!/bin/sh\necho two\n");
  await runTool(["chmod", "-R", "u+w", s.copy], 5_000, gitEnv(s.home));
  await rm(join(s.folder, "services"), { recursive: true });
  expect((await s.command("list")).services[0].copy).toBe("missing");
  expect((await s.command("restore")).services).toEqual([
    { name: "disk-report", state: "restored" },
  ]);
  expect(await readFile(join(s.copy, "report.sh"), "utf8")).toContain("one");
  // Without its repository nothing can be said or restored, and it says so.
  await rm(s.checkout, { recursive: true });
  expect((await s.command("list")).services[0].copy).toBe("source-missing");
  expect((await s.command("restore")).services[0].state).toBe("source-missing");
});

test("a copy changed by hand is never overwritten or deleted", async () => {
  const s = await services();
  await s.publish();
  await s.install();
  const script = join(s.copy, "report.sh");
  await runTool(["chmod", "-R", "u+w", s.copy], 5_000, gitEnv(s.home));
  await writeFile(script, "repaired\n");
  await s.publish(declaration, "#!/bin/sh\necho two\n");
  expect((await s.command("list")).services[0].copy).toBe("changed");
  expect((await s.install()).reason).toBe("copy-changed");
  expect((await s.command("restore")).services[0].state).toBe("changed");
  const removed = await s.command("remove", "disk-report");
  expect(removed.keptCopy).toBe(s.copy);
  expect(await readFile(script, "utf8")).toBe("repaired\n");
  expect((await s.command("list")).services).toEqual([]);
  // What lies there now belongs to nobody Lazurio knows.
  expect((await s.install()).reason).toBe("name-taken");
});

test("remove stops it, takes the copy and keeps the data", async () => {
  const s = await services();
  await s.publish();
  await s.install();
  const kept = join(s.data, "disk-report", "2026.tsv");
  await writeFile(kept, "1");
  s.calls.length = 0;
  expect(await s.command("remove", "disk-report")).toEqual({
    kind: "service-removed",
    name: "disk-report",
    data: join(s.data, "disk-report"),
  });
  expect(s.calls).toEqual([
    "disable lazurio-service-disk-report.timer",
    "disable lazurio-service-disk-report.service",
    "daemon-reload",
    "reset-failed lazurio-service-disk-report.service",
  ]);
  expect(await readdir(s.units)).toEqual([]);
  expect(await readdir(join(s.folder, "services"))).toEqual([
    ".lazurio-services.json",
  ]);
  expect(await readFile(kept, "utf8")).toBe("1");
  expect((await s.command("remove", "disk-report")).reason).toBe(
    "not-installed",
  );
});

test("a program that keeps running has no timer, also after it had one", async () => {
  const s = await services();
  await s.publish();
  await s.install();
  const { schedule: _, ...always } = declaration;
  await s.publish(always);
  s.calls.length = 0;
  await s.install();
  expect(s.calls).toEqual([
    "disable lazurio-service-disk-report.timer",
    "daemon-reload",
    "enable lazurio-service-disk-report.service",
    "restart lazurio-service-disk-report.service",
  ]);
  expect(await readdir(s.units)).toEqual([
    "lazurio-service-disk-report.service",
  ]);
  expect((await s.command("list")).services[0]).toMatchObject({
    state: "running",
    schedule: null,
  });
  await s.publish();
  await s.install();
  expect([...s.active]).toEqual(["lazurio-service-disk-report.timer"]);
});

test("names, places and content that are not a service's are refused", async () => {
  const s = await services();
  const reason = async (declared: Record<string, unknown>) => {
    await s.publish(declared);
    return (await s.install()).reason;
  };
  expect(await reason({ ...declaration, when: "daily" })).toBe(
    "declaration-invalid",
  );
  expect(await reason({ ...declaration, run: ["./lib/bytes.bin"] })).toBe(
    "program-missing",
  );
  expect(await reason({ ...declaration, schedule: "never" })).toBe(
    "schedule-invalid",
  );
  await s.publish();
  expect((await s.command("install", s.remote)).reason).toBe("outside-folder");
  expect((await s.command("install", s.checkout)).reason).toBe("not-published");
  const { path } = await s.create("task");
  expect(
    (await s.command("install", join(path, "services", "disk-report"))).reason,
  ).toBe("not-primary-checkout");

  // Somebody's own unit and somebody's own folder stay as they are.
  await mkdir(s.units, { recursive: true });
  const unit = join(s.units, "lazurio-service-disk-report.service");
  await writeFile(unit, "[Service]\nExecStart=/bin/true\n");
  expect((await s.install()).reason).toBe("name-taken");
  expect((await s.command("list")).services).toEqual([]);
  await rm(unit);
  await mkdir(join(s.folder, "services"));
  expect((await s.install()).reason).toBe("services-not-ours");

  await rm(join(s.folder, "services"), { recursive: true });
  await runTool(
    ["ln", "-s", "/etc/hostname", join(s.source, "link")],
    5_000,
    gitEnv(s.home),
  );
  await s.publish();
  expect((await s.install()).reason).toBe("content-unsupported");
  expect(await readdir(s.units)).toEqual([]);
});

test("a run that systemd refused is finished by the next one, and GitHub that does not answer changes nothing", async () => {
  const s = await services();
  await s.publish();
  s.refuse("restart");
  expect((await s.install()).reason).toBe("manager-failed");
  s.refuse(undefined);
  expect((await s.install()).kind).toBe("service-installed");
  expect([...s.active]).toEqual(["lazurio-service-disk-report.timer"]);
  await s.git(s.checkout, "remote", "set-url", "origin", join(s.home, "none"));
  s.calls.length = 0;
  expect((await s.install()).reason).toBe("remote-unavailable");
  expect(s.calls).toEqual([]);
});

test("a declaration is taken whole or not at all, and systemd reads its words literally", () => {
  const parse = (change: Record<string, unknown>) =>
    parseService(JSON.stringify({ ...declaration, ...change }));
  for (const change of [
    { name: "Disk" },
    { name: "../disk" },
    { description: "two\nlines" },
    { run: [] },
    { run: ["../outside.sh"] },
    { run: ["./a/../../b"] },
    { run: ["./report.sh", "a\nExecStart=/bin/sh"] },
    { schedule: "daily\nUnit=other.service" },
    { limits: { minutes: 0 } },
    { limits: { nice: 1 } },
    { schedule: undefined, limits: { minutes: 5 } },
    { schedule: undefined, catch_up: false },
    { schema: "lazurio.service.v2" },
  ])
    expect(parse(change)).toBeNull();
  const service = parse({
    description: "100% of $HOME",
    run: ["python3", "-c", 'print("%h $HOME")'],
    catch_up: false,
    limits: { minutes: 5, memory_mb: 1024, cpu_percent: 50 },
  });
  if (service === null) throw new Error("refused");
  const text = serviceUnitText(service, {
    copy: "/home/a b/Lazurio/services/x",
    data: "/home/a b/data",
    origin: {
      folder: "/f",
      checkout: "c",
      path: "p",
      branch: "main",
      commit: "1",
    },
  });
  expect(text).toContain("Description=100%% of $HOME\n");
  expect(text).toContain(
    'ExecStart=/usr/bin/env python3 -c "print(\\"%%h $$HOME\\")"\n',
  );
  expect(text).toContain("WorkingDirectory=/home/a b/Lazurio/services/x\n");
  expect(text).toContain('Environment="PATH=%h/.local/bin:');
  expect(text).toContain("MemoryMax=1024M\nCPUQuota=50%\n");
});
