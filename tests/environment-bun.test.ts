import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  carriedBun,
  formerBunCache,
  moveEnvironmentBun,
  removeFormerBunCache,
} from "../src/tools/environment-bun";
import { runTool, type ToolRunner } from "../src/tools/status";
import { runUpdateCommand } from "../src/update/cli";
import {
  closeSharedSigstore,
  commitOf,
  createWorld,
  target,
  type World,
} from "./fixtures/update-world";

// The Environment's one Bun, moved by `lazurio update` (root decision 0267),
// over a temporary home: small programs that answer `--version` as real
// processes, and Bun's official installer as a fake that writes one. No
// network, and nothing of the account's own Bun.

let home = "";
let bin = "";
let world: World | undefined;
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "environment-bun-")));
  bin = join(home, ".local", "bin");
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
  await world?.close();
  world = undefined;
});
afterAll(closeSharedSigstore);

async function program(path: string, version: string, code = 0) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `#!/bin/sh\necho '${version}'\nexit ${code}\n`, {
    mode: 0o755,
  });
}

/** Version probes for real; the installer brings `brings`, or fails. */
function installing(brings: string | null) {
  const asked: { release: string; env: Readonly<Record<string, string>> }[] =
    [];
  const run: ToolRunner = async (command, timeoutMs, env, options) => {
    if (command[0] !== "/bin/sh")
      return runTool(command, timeoutMs, env, options);
    expect(command[2]).toContain("https://bun.sh/install");
    asked.push({ release: command.at(-1) as string, env: { ...env } });
    if (brings === null)
      return { exitCode: 22, stdout: "", stderr: "curl: (22) 404" };
    await program(join(env.BUN_INSTALL as string, "bin", "bun"), brings);
    return { exitCode: 0, stdout: "", stderr: "" };
  };
  return { asked, run };
}
const move = (run: ToolRunner, wanted = "1.5.0") =>
  moveEnvironmentBun({
    home,
    path: "/usr/bin:/bin",
    network: { HTTPS_PROXY: "http://proxy.example.test:3128" },
    wanted,
    run,
  });
const placed = () =>
  readFile(join(bin, "bun"), "utf8").then(
    (text) => /'(.*)'/.exec(text)?.[1] ?? null,
    () => null,
  );

test("an older Bun is moved to the exact version by Bun's own installer, in a home of its own and through the proxy; nothing is left beside it", async () => {
  await program(join(bin, "bun"), "1.4.5");
  const { asked, run } = installing("1.5.0");
  expect(await move(run)).toEqual({
    result: "updated",
    from: "1.4.5",
    version: "1.5.0",
  });
  expect(await placed()).toBe("1.5.0");
  expect(asked).toHaveLength(1);
  expect(asked[0]?.release).toBe("bun-v1.5.0");
  expect(asked[0]?.env.HTTPS_PROXY).toBe("http://proxy.example.test:3128");
  expect(asked[0]?.env.HOME).toStartWith(`${bin}/.lazurio-bun-`);
  expect((await readdir(bin)).sort()).toEqual(["bun", "bunx"]);
  expect(await readdir(home)).toEqual([".local"]);
  // There already: the installer is not asked again.
  expect(await move(run)).toEqual({ result: "current", version: "1.5.0" });
  expect(asked).toHaveLength(1);
});

test("a newer Bun of the user's stays", async () => {
  await program(join(bin, "bun"), "1.10.0");
  const { asked, run } = installing("1.5.0");
  expect(await move(run)).toEqual({ result: "current", version: "1.10.0" });
  expect(asked).toEqual([]);
  expect(await placed()).toBe("1.10.0");
});

test("a missing Bun and one that does not run are installed", async () => {
  const { run } = installing("1.5.0");
  expect(await move(run)).toEqual({ result: "installed", version: "1.5.0" });
  await program(join(bin, "bun"), "1.5.0", 1);
  expect(await move(run)).toEqual({ result: "installed", version: "1.5.0" });
  // A link to a program that is gone.
  await rm(join(bin, "bun"));
  await symlink(join(home, "gone"), join(bin, "bun"));
  expect(await move(run)).toEqual({ result: "installed", version: "1.5.0" });
  expect((await lstat(join(bin, "bun"))).isFile()).toBe(true);
});

test("the standard path that leads to the installer's own copy keeps leading there", async () => {
  const own = join(home, ".bun", "bin", "bun");
  await program(own, "1.4.5");
  await mkdir(bin, { recursive: true });
  await symlink(own, join(bin, "bun"));
  expect((await move(installing("1.5.0").run)).result).toBe("updated");
  expect(await readlink(join(bin, "bun"))).toBe(own);
  expect(await placed()).toBe("1.5.0");
});

test("a download that fails, or brings another version, leaves the Bun that is there and says so", async () => {
  await program(join(bin, "bun"), "1.4.5");
  expect(await move(installing(null).run)).toEqual({
    result: "failed",
    wanted: "1.5.0",
    version: "1.4.5",
    reason: "install-failed",
    detail: "curl: (22) 404",
  });
  expect(await move(installing("1.4.9").run)).toMatchObject({
    result: "failed",
    version: "1.4.5",
    reason: "install-failed",
  });
  expect(await placed()).toBe("1.4.5");
  expect(await readdir(bin)).toEqual(["bun"]);
  await rm(join(bin, "bun"));
  expect(await move(installing(null).run)).toMatchObject({
    result: "failed",
    version: null,
  });
  // One that does not answer is not judged, so it is not replaced either.
  await program(join(bin, "bun"), "1.4.5");
  const { asked, run } = installing("1.5.0");
  expect(
    await move((command, ...rest) =>
      command[1] === "--version"
        ? Promise.resolve("timeout" as const)
        : run(command, ...rest),
    ),
  ).toMatchObject({ result: "failed", version: null, reason: "not-answering" });
  expect(asked).toEqual([]);
});

test("the former cache and its locks go once no process runs from it, and nothing else does", async () => {
  const cache = formerBunCache(home);
  const runtimes = dirname(cache);
  const old = join(cache, "1.4.4", "bin", "bun");
  await program(old, "1.4.4");
  await mkdir(join(runtimes, "bun.locks"));
  await mkdir(join(runtimes, "other"));
  const proc = join(home, "proc");
  await mkdir(join(proc, "self"), { recursive: true });
  await mkdir(join(proc, "41"));
  await symlink("/usr/bin/true", join(proc, "41", "exe"));
  await mkdir(join(proc, "42"));
  await symlink(old, join(proc, "42", "exe"));
  await removeFormerBunCache(home, proc);
  expect((await readdir(runtimes)).sort()).toEqual([
    "bun",
    "bun.locks",
    "other",
  ]);
  await rm(join(proc, "42"), { recursive: true });
  await removeFormerBunCache(home, proc);
  expect(await readdir(runtimes)).toEqual(["other"]);
  // Again, with nothing there.
  await removeFormerBunCache(home, proc);
});

test("lazurio update moves Bun to what the activated release carries, and to its own when it is current; a failure leaves the update successful and says so", async () => {
  world = await createWorld();
  await program(join(bin, "bun"), "1.4.5");
  const update = (running: string, run: ToolRunner, ...args: string[]) =>
    runUpdateCommand(["--base", world?.base ?? "", ...args], {
      identity: { version: running, commit: commitOf(running), target },
      platform: "linux",
      env: { HOME: home, PATH: "/usr/bin:/bin" },
      executable: join(home, "downloaded-lazurio"),
      environment: world?.environment(running),
      bun: run,
    });
  await world.release("1.1.0", { bun: "1.5.1" });
  const failed = await update("1.0.0", installing(null).run, "--json");
  expect(failed.code).toBe(0);
  expect(JSON.parse(failed.stdout ?? "")).toMatchObject({
    kind: "updated",
    to: "1.1.0",
    environmentBun: { result: "failed", wanted: "1.5.1", version: "1.4.5" },
  });
  // Nothing newer: the version that runs brings its own.
  const words = await update("1.1.0", installing(carriedBun).run);
  expect(words.code).toBe(0);
  expect(words.stdout).toContain(`Updated Bun from 1.4.5 to ${carriedBun}`);
  expect(await placed()).toBe(carriedBun);
  // A release from before says nothing about Bun: nothing is moved.
  await world.release("1.2.0");
  const older = await update("1.1.0", installing("9.9.9").run, "--json");
  expect(JSON.parse(older.stdout ?? "")).not.toHaveProperty("environmentBun");
  // A failure in words: what is wanted, what runs and that it is tried again.
  await world.release("1.3.0", { bun: "9.9.9" });
  const told = await update("1.2.0", installing(null).run);
  expect(told.code).toBe(0);
  expect(told.stdout).toContain(
    `Bun could not be moved to 9.9.9 (install-failed); the Apps run on Bun ${carriedBun}.`,
  );
});
