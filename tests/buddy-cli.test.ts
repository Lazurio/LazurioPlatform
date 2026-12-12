import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BuddyContext, runBuddyCommand } from "../src/buddy/cli";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import type { CliContext } from "../src/update/cli";
import { personalWithEntry } from "./fixtures/machine-bindings";

// Decision F63: `lazurio buddy status` on the Launchpad's core, for an
// operator on the Environment: JSON on stdout, and nothing without Buddy's
// recorded origin. Buddy GEN3's `sign-in start` and `sign-out` went with him
// (plan LZD-0033 R9); Buddy GEN4's own state is tested beside his routes
// (tests/launchpad-buddy-gen4.test.ts).

const posix = test.skipIf(process.platform === "win32");

async function folderOf(parent: string, buddy: boolean) {
  const folder = join(parent, buddy ? "Lazurio" : "Lazurio-without-buddy");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await initializeHandoverFolder(folder, {
    preset: "hosted-personal",
    machine: personalWithEntry(20999, false, false, buddy),
    profile: presetProfile("hosted-personal", executionOs(process.platform), {
      locale: "en",
    }),
  });
  return folder;
}

async function within(
  body: (
    run: (args: string[]) => ReturnType<typeof runBuddyCommand>,
    folders: { buddy: string; without: string },
  ) => Promise<void>,
) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "buddy-cli-")));
  const home = join(parent, "home");
  await mkdir(home, { mode: 0o700 });
  try {
    const folders = {
      buddy: await folderOf(parent, true),
      without: await folderOf(parent, false),
    };
    const context: BuddyContext = {
      identity: {} as CliContext["identity"],
      platform: process.platform,
      env: { HOME: home, PATH: "/usr/bin:/bin" },
      executable: "/usr/local/bin/lazurio",
    };
    await body((args) => runBuddyCommand(args, context), folders);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

posix(
  "lazurio buddy status: an entry that names no Buddy GEN4 claims nothing, and without Buddy it is absent",
  () =>
    within(async (run, folders) => {
      // The fixture's entry names Buddy's origin alone, the shape of Buddy
      // GEN3, who is gone: no gateway is asked and nothing is claimed.
      expect(
        await run(["status", "--folder", folders.buddy, "--json"]),
      ).toEqual({
        code: 1,
        stdout: JSON.stringify({
          kind: "buddy",
          state: "unknown",
          signIn: { state: "unknown" },
          locale: "en",
        }),
      });
      expect(
        await run(["status", "--folder", folders.without, "--json"]),
      ).toEqual({
        code: 10,
        stdout: '{"kind":"blocked","reason":"buddy-absent"}',
      });
    }),
);

posix(
  "Buddy GEN3's sign-in start, sign-out, gen3 remove and archive export and verify, and a wrong command line, are usage",
  () =>
    within(async (run, folders) => {
      for (const args of [
        ["sign-in", "start"],
        ["sign-out"],
        ["sign-in"],
        ["gen3", "remove"],
        ["archive", "export"],
        ["archive", "verify", "/tmp/archive"],
        ["status", "--apply"],
        ["status", "--folder", "Lazurio"],
        ["status", "--json", "--json"],
      ])
        expect((await run([...args, "--folder", folders.buddy])).code).toBe(2);
    }),
);
