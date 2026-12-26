import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BuddyContext, runBuddyCommand } from "../src/buddy/cli";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import type { CliContext } from "../src/update/cli";
import {
  personalWithEntry,
  withoutBuddyOrigin,
} from "./fixtures/machine-bindings";

// Decision F63: `lazurio buddy status` on the Launchpad's core, for an
// operator on the Environment: JSON on stdout, and nothing without Buddy in
// the recorded entry. His state is tested beside his routes too
// (tests/launchpad-buddy-gen4.test.ts).

const posix = test.skipIf(process.platform === "win32");

async function folderOf(
  parent: string,
  /** `no-origin`: Buddy with his folder and no origin of his window. */
  buddy: "buddy" | "no-origin" | "without",
) {
  const folder = join(parent, `Lazurio-${buddy}`);
  const machine = personalWithEntry(
    20999,
    false,
    false,
    buddy !== "without" && join(parent, "Buddy"),
  );
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await initializeHandoverFolder(folder, {
    preset: "hosted-personal",
    machine: buddy === "no-origin" ? withoutBuddyOrigin(machine) : machine,
    profile: presetProfile("hosted-personal", executionOs(process.platform), {
      locale: "en",
    }),
  });
  return folder;
}

async function within(
  body: (
    run: (args: string[]) => ReturnType<typeof runBuddyCommand>,
    folders: { buddy: string; noOrigin: string; without: string },
  ) => Promise<void>,
) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "buddy-cli-")));
  const home = join(parent, "home");
  await mkdir(home, { mode: 0o700 });
  try {
    const folders = {
      buddy: await folderOf(parent, "buddy"),
      noOrigin: await folderOf(parent, "no-origin"),
      without: await folderOf(parent, "without"),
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
  "lazurio buddy status: he is not running while the shared T3 Code's unit is not, also where the entry names no origin of his window, and without Buddy it is absent",
  () =>
    within(async (run, folders) => {
      for (const folder of [folders.buddy, folders.noOrigin])
        expect(await run(["status", "--folder", folder, "--json"])).toEqual({
          code: 1,
          stdout: JSON.stringify({
            kind: "buddy",
            state: "unknown",
            reason: "not-running",
            signIn: { state: "not-needed" },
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

posix("a wrong command line is usage", () =>
  within(async (run, folders) => {
    for (const args of [
      ["sign-in"],
      ["status", "--apply"],
      ["status", "--folder", "Lazurio"],
      ["status", "--json", "--json"],
    ])
      expect((await run([...args, "--folder", folders.buddy])).code).toBe(2);
  }),
);
