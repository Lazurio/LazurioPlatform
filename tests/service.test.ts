import { afterEach, expect, test } from "bun:test";
import {
  chmod,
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
  const enabled = new Set<string>();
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
    if (verb === "is-enabled")
      return { ...done, exitCode: enabled.has(unit) ? 0 : 1 };
    calls.push([verb, unit].filter((one) => one !== "").join(" "));
    if (verb === refuses) return { ...done, exitCode: 1, stderr: "refused" };
    if (verb === "restart") active.add(unit);
    if (verb === "enable") enabled.add(unit);
    if (verb === "disable") {
      active.delete(unit);
      enabled.delete(unit);
    }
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
    enabled,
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
      unfinished: false,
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

test("an update that stopped after the copy was replaced is finished, also when the source moved on", async () => {
  for (const finish of ["install", "restore"] as const) {
    const s = await services();
    await s.publish();
    await s.install();
    const script = join(s.copy, "report.sh");
    const unit = join(s.units, "lazurio-service-disk-report.service");
    await s.publish(declaration, "#!/bin/sh\necho two\n");
    const two = await s.git(s.checkout, "rev-parse", "HEAD");
    // The units cannot be written: the run ends between the two.
    await chmod(s.units, 0o500);
    expect((await s.install()).stderr).toBe("Service failed");
    await chmod(s.units, 0o700);
    expect(await readFile(script, "utf8")).toContain("two");
    expect(originOf(await readFile(unit, "utf8"))?.commit).not.toBe(two);
    expect((await s.command("list")).services[0].unfinished).toBe(true);

    await s.publish(declaration, "#!/bin/sh\necho three\n");
    s.calls.length = 0;
    if (finish === "install") expect((await s.install()).state).toBe("updated");
    else
      expect((await s.command("restore")).services).toEqual([
        { name: "disk-report", state: "restored" },
      ]);
    // Install brings the newest; restore ends what was asked for.
    expect(await readFile(script, "utf8")).toContain(
      finish === "install" ? "three" : "two",
    );
    expect(s.calls).toContain("daemon-reload");
    expect(s.calls.at(-1)).toBe("restart lazurio-service-disk-report.timer");
    const listed = (await s.command("list")).services[0];
    expect(listed).toMatchObject({ copy: "same", unfinished: false });
    expect(originOf(await readFile(unit, "utf8"))?.commit).toBe(listed.commit);
    expect((await readdir(join(s.folder, "services"))).sort()).toEqual([
      ".lazurio-services.json",
      "disk-report",
    ]);
  }
});

test("whatever systemd refused is asked again, though the files are written and the old unit still runs", async () => {
  for (const refused of ["daemon-reload", "enable", "restart"]) {
    const s = await services();
    await s.publish();
    await s.install();
    await s.publish({ ...declaration, schedule: "*-*-* 15:00:00 UTC" });
    s.refuse(refused);
    expect((await s.install()).reason).toBe("manager-failed");
    expect((await s.command("list")).services[0].unfinished).toBe(true);
    s.refuse(undefined);
    s.calls.length = 0;
    expect((await s.install()).kind).toBe("service-installed");
    expect(s.calls).toEqual([
      "daemon-reload",
      "enable lazurio-service-disk-report.timer",
      "restart lazurio-service-disk-report.timer",
    ]);
    expect((await s.command("list")).services[0].unfinished).toBe(false);
  }
});

test("install starts a timer or a program that was stopped or disabled, though no file changed", async () => {
  const { schedule: _, ...always } = declaration;
  for (const [declared, unit] of [
    [declaration, "lazurio-service-disk-report.timer"],
    [always, "lazurio-service-disk-report.service"],
  ] as const) {
    const s = await services();
    await s.publish(declared);
    await s.install();
    for (const state of [s.active, s.enabled]) {
      state.delete(unit);
      s.calls.length = 0;
      expect((await s.install()).state).toBe("current");
      expect(s.calls).toEqual([
        "daemon-reload",
        `enable ${unit}`,
        `restart ${unit}`,
      ]);
      expect([...s.active, ...s.enabled]).toEqual([unit, unit]);
    }
    s.calls.length = 0;
    await s.install();
    expect(s.calls).toEqual([]);
  }
});

test("a first installation that stopped is finished or removed, and only its own leftovers go", async () => {
  const s = await services();
  await s.publish();
  await mkdir(s.units, { recursive: true });
  await chmod(s.units, 0o500);
  expect((await s.install()).stderr).toBe("Service failed");
  await chmod(s.units, 0o700);
  expect((await s.command("list")).services[0]).toMatchObject({
    name: "disk-report",
    unfinished: true,
    state: "stopped",
  });
  // The record names what it may leave; the same shape of name is not enough.
  const places = join(s.folder, "services");
  const record = JSON.parse(
    await readFile(join(s.data, ".pending-disk-report.json"), "utf8"),
  );
  const mine = [
    `.new-${"a".repeat(32)}`,
    `.old-${"b".repeat(32)}`,
    ".new-notes",
    ".old-report.tar",
  ];
  for (const name of [record.staged, ...mine]) {
    await mkdir(join(places, name));
    await writeFile(join(places, name, "note.txt"), "mine");
  }
  await writeFile(join(places, `${record.staged}.tar`), "half");
  expect((await s.command("restore")).services[0].state).toBe("restored");
  expect((await readdir(places)).sort()).toEqual(
    [".lazurio-services.json", "disk-report", ...mine].sort(),
  );
  for (const name of mine)
    expect(await readFile(join(places, name, "note.txt"), "utf8")).toBe("mine");

  // What was put aside goes only while it is still what was installed.
  await s.publish(declaration, "#!/bin/sh\necho two\n");
  await chmod(s.units, 0o500);
  await s.install();
  await chmod(s.units, 0o700);
  const { old } = JSON.parse(
    await readFile(join(s.data, ".pending-disk-report.json"), "utf8"),
  );
  await mkdir(join(places, old));
  await writeFile(join(places, old, "report.sh"), "somebody's");
  expect((await s.command("remove", "disk-report")).keptCopy).toBeUndefined();
  expect(await readFile(join(places, old, "report.sh"), "utf8")).toBe(
    "somebody's",
  );
  expect((await s.command("list")).services).toEqual([]);
  expect(await readdir(s.units)).toEqual([]);
});

test("GitHub that does not answer changes nothing", async () => {
  const s = await services();
  await s.publish();
  await s.install();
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
