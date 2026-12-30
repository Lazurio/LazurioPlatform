import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { initializeFolder } from "../src/folder/initialize-folder";
import { previewFolder } from "../src/folder/preview";
import { updateProfile } from "../src/folder/update-profile";
import { runChild } from "./fixtures/run-child";

const profile = {
  os: "linux",
  access: "local",
  purpose: "human",
  locale: "en",
  detail: "concise",
} as const;

const choices = (locale: string) => [
  "--access",
  "local",
  "--locale",
  locale,
  "--detail",
  "concise",
];

test("compiled CLI initializes, updates and recovers a fresh fixture without ambient runtime", async () => {
  const temporary = await realpath(
    await mkdtemp(join(tmpdir(), "compiled-folder-cli-")),
  );
  let directory = join(temporary, "fixture");
  const binary = join(temporary, "lazurio-dev");
  try {
    await mkdir(directory, { mode: 0o700 });
    const build = await runChild([
      process.execPath,
      "build",
      resolve("src/cli.ts"),
      "--compile",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      "--outfile",
      binary,
    ]);
    expect(build.exitCode, build.stderr).toBe(0);
    const run = (command: string, ...args: string[]) =>
      runChild([binary, command, "--folder", directory, ...args], {
        cwd: directory,
        env: {},
      });
    const interrupted = join(temporary, "interrupted-init");
    await expect(
      initializeFolder(interrupted, profile, async (step) => {
        if (step === "instructions")
          throw new Error("initialization interrupted");
      }),
    ).rejects.toThrow("initialization interrupted");
    for (const extra of [["--locale", "cs"], [], []]) {
      const recovery = await runChild(
        [binary, "folder-resume", "--folder", interrupted, ...extra],
        { env: {} },
      );
      expect(recovery.exitCode, recovery.stderr).toBe(extra.length ? 1 : 0);
      if (!extra.length)
        expect(JSON.parse(recovery.stdout)).toEqual({
          kind: "recovered",
          revision: 1,
        });
    }
    const preview = await run(
      "folder-preview",
      "--profile",
      JSON.stringify(profile),
    );
    expect(preview.exitCode, preview.stderr).toBe(0);
    const initial = await previewFolder(
      { preset: "local", machine: null, profile },
      null,
      async () => ({ kind: "absent" }),
    );
    expect(JSON.parse(preview.stdout)).toEqual(initial);
    expect(await readdir(directory)).toEqual([]);
    const initialize = (...extra: string[]) =>
      runChild(
        [
          binary,
          "folder-init",
          "--folder",
          directory,
          ...choices("en"),
          ...extra,
        ],
        { cwd: temporary, env: {} },
      );
    expect((await initialize()).exitCode).toBe(1);
    expect(await readdir(directory)).toEqual([]);
    directory = join(temporary, "new-folder");
    expect((await initialize("--expected-revision", "1")).exitCode).toBe(1);
    expect((await initialize("--purpose", "buddy")).exitCode).toBe(1);
    expect(await readdir(temporary)).not.toContain("new-folder");
    const created = await initialize();
    expect(created.exitCode, created.stderr).toBe(0);
    expect(JSON.parse(created.stdout)).toEqual({
      kind: "initialized",
      revision: 1,
      preset: { name: "local", version: 1, selection: "derived" },
    });
    expect((await initialize()).exitCode).toBe(1);
    const state = join(directory, ".lazurio");
    await writeFile(join(directory, "unrelated"), "Preserve work");
    const invoke = (
      revision: string | null,
      locale: string,
      extra: string[] = [],
    ) =>
      run(
        "profile-update",
        "--profile",
        JSON.stringify({ ...profile, locale }),
        ...(revision === null ? [] : ["--expected-revision", revision]),
        ...extra,
      );
    expect((await invoke(null, "cs")).exitCode).toBe(1);
    for (const duplicate of [
      ["--folder", directory],
      ["--expected-revision=1"],
      ["--profile", JSON.stringify({ ...profile, locale: "cs" })],
    ]) {
      const rejected = await invoke("1", "cs", duplicate);
      expect(rejected.exitCode).toBe(1);
      expect(rejected.stdout).toBe("");
      expect(rejected.stderr).not.toContain(directory);
      expect(await readFile(join(directory, "AGENTS.md"), "utf8")).toBe(
        initial.desired["AGENTS.md"].content,
      );
      expect(await readdir(state)).not.toContain("transaction");
    }
    expect(await readFile(join(directory, "AGENTS.md"), "utf8")).toBe(
      initial.desired["AGENTS.md"].content,
    );
    // The compiled CLI uses the same voice transaction, preserving text
    // from a file without shell escaping or a second writer.
    const voiceFile = join(temporary, "voice.txt");
    await writeFile(voiceFile, "Piš jasně.\n\nVysvětli další krok.");
    expect(
      (await invoke("1", "cs", ["--voice-file", voiceFile, "--voice-default"]))
        .exitCode,
    ).toBe(1);
    const change = [
      ...choices("cs"),
      "--expected-revision",
      "1",
      "--voice-file",
      voiceFile,
    ];
    const plan = await run("profile-preview", ...change);
    expect(plan.exitCode, plan.stderr).toBe(0);
    for (const purpose of ["buddy", "ai_colleague"]) {
      const wrong = await run(
        "profile-update",
        ...change,
        "--purpose",
        purpose,
      );
      expect(wrong.exitCode).toBe(2);
      expect(JSON.parse(wrong.stdout)).toEqual({
        kind: "blocked",
        reason: "preset-composition",
      });
    }
    const updated = await run("profile-update", ...change);
    expect(updated.exitCode, updated.stderr).toBe(0);
    expect(JSON.parse(updated.stdout)).toEqual({
      kind: "updated",
      revision: 2,
    });
    const saved = JSON.parse(
      await readFile(join(state, "preferences.json"), "utf8"),
    );
    expect(saved.profile).toEqual({ ...profile, locale: "cs" });
    expect(saved.agentVoice.overrides.cs).toBe(
      "Piš jasně.\n\nVysvětli další krok.",
    );
    expect(await readFile(join(directory, "AGENTS.md"), "utf8")).toContain(
      "Piš jasně.\n\nVysvětli další krok.",
    );
    const stale = await invoke("1", "en");
    expect(stale.exitCode).toBe(2);
    expect(JSON.parse(stale.stdout)).toEqual({
      kind: "blocked",
      reason: "stale-revision",
    });
    const unchanged = await invoke("2", "cs");
    expect(unchanged.exitCode).toBe(0);
    expect(JSON.parse(unchanged.stdout)).toEqual({ kind: "unchanged" });
    await expect(
      updateProfile(directory, 2, { profile }, async (step) => {
        if (step === "prepared") throw new Error("Prepared interruption");
      }),
    ).rejects.toThrow("Prepared interruption");
    const beforeResume = await readFile(join(directory, "AGENTS.md"));
    const resume = (revision: string, extra: string[] = []) =>
      run("profile-resume", "--target-revision", revision, ...extra);
    expect((await resume("4")).exitCode).toBe(1);
    expect((await resume("3", ["--target-revision=3"])).exitCode).toBe(1);
    expect((await resume("3", ["--locale", "cs"])).exitCode).toBe(1);
    expect(await readFile(join(directory, "AGENTS.md"))).toEqual(beforeResume);
    expect(
      JSON.parse(await readFile(join(state, "preferences.json"), "utf8"))
        .revision,
    ).toBe(2);
    const recovered = await resume("3");
    expect(recovered.exitCode, recovered.stderr).toBe(0);
    expect(JSON.parse(recovered.stdout)).toEqual({
      kind: "recovered",
      revision: 3,
    });
    expect((await resume("3")).exitCode).toBe(0);
    expect(await readFile(join(directory, "AGENTS.md"), "utf8")).toBe(
      initial.desired["AGENTS.md"].content,
    );
    await writeFile(
      join(directory, "AGENTS.md"),
      "Preserve manual instruction edit",
    );
    expect((await invoke("3", "cs")).exitCode).toBe(2);
    expect((await resume("3")).exitCode).toBe(1);
    expect(await readFile(join(directory, "AGENTS.md"), "utf8")).toBe(
      "Preserve manual instruction edit",
    );
    expect(await readFile(join(directory, "unrelated"), "utf8")).toBe(
      "Preserve work",
    );
    expect((await readdir(join(state, "history"))).sort()).toEqual([
      "initialization",
      "revision-2",
      "revision-3",
    ]);
    expect(await readdir(state)).not.toContain("transaction");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}, 30_000);

test("CLI previews explicit fixture and reports conflicts without writes", async () => {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "folder-cli-")),
  );
  const json = JSON.stringify(profile);
  const entry = resolve("src/cli.ts");
  const run = (args: string[]) =>
    runChild([process.execPath, entry, ...args], { cwd: directory, env: {} });
  try {
    const preview = ["folder-preview", "--folder", directory];
    const args = [...preview, "--profile", json];
    const fresh = await run(args);
    expect(fresh.exitCode).toBe(0);
    expect(JSON.parse(fresh.stdout).plan.kind).toBe("write");
    const flags = choices("en");
    for (const extra of [[], ["--purpose", "human"]]) {
      const fromChoices = await run([...preview, ...flags, ...extra]);
      expect(fromChoices.exitCode, fromChoices.stderr).toBe(0);
      expect(JSON.parse(fromChoices.stdout)).toEqual(JSON.parse(fresh.stdout));
    }
    for (const invalid of [
      ["--profile", JSON.stringify({ ...profile, os: "windows" })],
      ["--profile", JSON.stringify({ ...profile, purpose: undefined })],
      ["--profile", json, ...flags],
      ["--profile", json, "--purpose", "human"],
      [...flags, "--purpose", "human", "--purpose", "human"],
      [...flags, "--purpose", ""],
      flags.slice(2),
      flags.slice(0, -2),
      ["--access", "local", "--detail", "concise"],
    ]) {
      expect((await run([...preview, ...invalid])).exitCode).toBe(1);
    }
    const help = await run(["--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("No files are written");
    expect(help.stdout).not.toContain("--purpose");
    expect((await run(["--help", "--folder", directory])).exitCode).toBe(1);
    expect(await readdir(directory)).toEqual([]);
    await writeFile(join(directory, "AGENTS.md"), "Own instructions");
    const conflict = await run(args);
    expect(conflict.exitCode).toBe(2);
    expect(JSON.parse(conflict.stdout).plan.reason).toBe("unowned-file");
    expect((await run(["folder-preview", "--profile", json])).exitCode).toBe(1);
    const bad = await run([...args, "--unexpected"]);
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr).not.toContain(directory);
    const alias = join(directory, "alias");
    await symlink(directory, alias);
    expect(
      (await run(["folder-preview", "--folder", alias, "--profile", json]))
        .exitCode,
    ).toBe(1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
