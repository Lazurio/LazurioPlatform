import { expect } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../../src/folder/initialize-folder";
import { executionOs } from "../../src/folder/platform";
import { presetProfile } from "../../src/folder/presets";
import { recordOrganizationSettings } from "../../src/folder/update-profile";
import { runTool, type ToolRunner } from "../../src/tools/status";
import type { Chat, ChatTask, ThreadState } from "../../src/workshop/chat";
import { type CleanStep, cleanWorkshop } from "../../src/workshop/clean";
import {
  runWorkshopCommand,
  type WorkshopContext,
} from "../../src/workshop/cli";
import { lookAround } from "../../src/workshop/measure";
import type { TaskFacts } from "../../src/workshop/model";
import { githubMergedHeads } from "../../src/workshop/scan";
import { bindings } from "./machine-bindings";
import { commitOf, target } from "./update-world";

// A Folder with one repository in a temporary home: real Git repositories, a
// stand-in for gh, for the crontab and for the Chat.

export const day = 86_400_000;
const roots: string[] = [];
export const removeLater = (root: string) => roots.push(root);
export async function removeWorlds() {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
}

export const gitEnv = (home: string) => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
});

export async function world(settings?: Readonly<Record<string, unknown>>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "workshop-")));
  removeLater(root);
  const home = join(root, "home");
  await mkdir(home, { mode: 0o700 });
  await writeFile(
    join(home, ".gitconfig"),
    "[user]\n\tname = Alena\n\temail = alena@example.com\n[init]\n\tdefaultBranch = main\n",
  );
  const folder = join(home, "Lazurio");
  const os = executionOs(process.platform);
  if (settings === undefined)
    await initializeFolder(
      folder,
      presetProfile("local", os, { locale: "en" }),
    );
  else {
    // An Organization's Environment that recorded its settings.
    const preset = "hosted-organization-personal";
    await mkdir(folder, { mode: 0o700 });
    await mkdir(join(folder, "organizations"), { mode: 0o700 });
    await initializeHandoverFolder(folder, {
      preset,
      machine: bindings.organization,
      profile: presetProfile(preset, os, { locale: "en" }),
    });
    await recordOrganizationSettings(folder, settings);
  }
  const git = async (cwd: string, ...args: string[]) => {
    const result = await runTool(
      ["git", "-C", cwd, ...args],
      30_000,
      gitEnv(home),
    );
    if (result === "timeout" || result.exitCode !== 0)
      throw new Error(`git ${args.join(" ")}: ${JSON.stringify(result)}`);
    return result.stdout.trim();
  };
  const remote = join(root, "remote.git");
  await mkdir(remote);
  await git(remote, "init", "--bare", "--quiet", "--initial-branch=v3");
  const organization = join(folder, "organizations", "Contoso_GEN4");
  await mkdir(organization, { recursive: true });
  const seed = join(root, "seed");
  await mkdir(seed);
  await git(seed, "init", "--quiet", "--initial-branch=v3");
  await writeFile(join(seed, "README.md"), "one\n");
  await git(seed, "add", ".");
  await git(seed, "commit", "--quiet", "-m", "one");
  await git(seed, "remote", "add", "origin", remote);
  await git(seed, "push", "--quiet", "origin", "v3");
  await git(organization, "clone", "--quiet", remote, "forecast");
  const checkout = join(organization, "forecast");

  const merged = new Map<string, number>();
  let crontab: Exclude<Awaited<ReturnType<ToolRunner>>, "timeout"> | undefined;
  let gh: "answers" | "fails" = "answers";
  const run: ToolRunner = async (command, timeoutMs, env, options) => {
    if (command[0] === "gh")
      return gh === "fails"
        ? { exitCode: 1, stdout: "", stderr: "offline" }
        : {
            exitCode: 0,
            stdout: JSON.stringify(
              [...merged].map(([headRefOid, number]) => ({
                number,
                headRefOid,
              })),
            ),
            stderr: "",
          };
    if (command[0] === "crontab")
      return (
        crontab ?? { exitCode: 1, stdout: "", stderr: "no crontab for alena\n" }
      );
    return runTool(command, timeoutMs, env, options);
  };
  // The Chat rests unless a test says otherwise.
  const threads = new Map<string, ThreadState>();
  let askThread: Chat["thread"] | undefined;
  let chatTasks: readonly ChatTask[] | null = [];
  const chat: Chat = {
    thread: async (id) =>
      askThread?.(id) ?? threads.get(id) ?? { kind: "resting", lastChange: 0 },
    tasks: async () => chatTasks,
  };
  const context: WorkshopContext = {
    identity: { version: "1.0.0", commit: commitOf("1.0.0"), target },
    platform: process.platform,
    env: { ...gitEnv(home), T3CODE_THREAD_ID: "thread-1" },
    executable: join(root, "unused"),
    hostedFolder: undefined,
    cwd: folder,
  };
  const command = (args: string[], now?: number) =>
    runWorkshopCommand(
      [...args, "--folder", folder],
      context,
      now === undefined ? { run, chat } : { run, chat, now },
    );
  const create = async (task: string, ...more: string[]) => {
    const answer = await command([
      "create",
      checkout,
      "--task",
      task,
      ...more,
      "--json",
    ]);
    return JSON.parse(answer.stdout ?? "null");
  };
  const status = async (now: number, ...more: string[]) => {
    const answer = await command(["status", ...more, "--json"], now);
    expect(answer.code).toBe(0);
    const { tasks } = JSON.parse(answer.stdout ?? "null") as {
      tasks: { name: string; facts: TaskFacts; verdict: unknown }[];
    };
    return new Map(tasks.map((one) => [one.name, one]));
  };
  /** The clean-up itself, with something happening between its steps. */
  const clean = (
    now: number,
    between?: (step: CleanStep, path: string) => Promise<void>,
    proc?: string,
  ) => {
    const host = { run, env: gitEnv(home) };
    return cleanWorkshop({
      host,
      workshop: join(folder, "workshop"),
      look: () =>
        lookAround({
          host,
          home,
          chat,
          mergedHeads: githubMergedHeads(host),
          existing: false,
          proc,
        }),
      proc,
      idleDays: 7,
      now: () => now,
      ...(between === undefined ? {} : { between }),
    });
  };
  /** The checkout's origin named as on GitHub, so that gh is asked. */
  const onGitHub = () =>
    git(
      checkout,
      "remote",
      "set-url",
      "origin",
      "git@github.com:contoso/forecast.git",
    );
  const commit = async (path: string, file: string) => {
    await writeFile(join(path, file), file);
    await git(path, "add", file);
    await git(path, "commit", "--quiet", "-m", file);
    return git(path, "rev-parse", "HEAD");
  };
  return {
    home,
    folder,
    workshop: join(folder, "workshop"),
    checkout,
    remote,
    merged,
    git,
    command,
    create,
    status,
    clean,
    commit,
    onGitHub,
    threads,
    setChatTasks: (tasks: readonly ChatTask[] | null) => {
      chatTasks = tasks;
    },
    setThread: (ask: Chat["thread"] | undefined) => {
      askThread = ask;
    },
    setCrontab: (stdout: string, exitCode = 0, stderr = "") => {
      crontab = { exitCode, stdout, stderr };
    },
    failGh: () => {
      gh = "fails";
    },
  };
}

export const soon = () => Date.now() + day;
export const later = () => Date.now() + 8 * day;
