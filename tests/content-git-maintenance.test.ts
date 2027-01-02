import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processContentGit } from "../src/content/git";
import { runTool } from "../src/tools/status";

// Lazurio's own git writes (`processContentGit`: init, add, commit, remote,
// push) start no background maintenance (#442). Git ends `git commit` by
// starting `git maintenance run --auto --detach`, which outlives the command
// and keeps writing into the repository; a temporary sibling removed right
// after a commit (`publishNewCheckout`, a refused `lazurio module create`)
// then sometimes survived its removal, and the module-create tests that read
// `workspace/` right after a refusal failed now and then. Real git, a private
// home and a local bare remote; nothing of the machine's configuration.

const identity = { name: "Test", email: "test@example.com" } as const;

async function scratch() {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "content-git-maintenance-")),
  );
  const home = join(root, "home");
  await mkdir(home);
  const trace = join(root, "trace");
  const git = processContentGit({
    path: process.env.PATH,
    home,
    run: runTool,
    // Git writes every command it runs, and each one it starts, here.
    env: { GIT_TRACE: trace },
  });
  return { root, home, trace, git };
}

test("a commit and a push of Lazurio start no background maintenance", async () => {
  const { root, trace, git } = await scratch();
  try {
    const checkout = join(root, "checkout");
    await mkdir(checkout);
    await writeFile(join(checkout, "README.md"), "x\n");
    expect(await git.commitAll(checkout, "First", identity)).toEqual({
      ok: true,
    });
    // The bare remote stands for GitHub: its own receive-pack's maintenance
    // (`receive.autogc`, the server's side, which never runs on this
    // machine with a real remote) is off, so the trace holds only what
    // Lazurio runs.
    const remote = join(root, "remote.git");
    expect(spawnSync("git", ["init", "--quiet", "--bare", remote]).status).toBe(
      0,
    );
    expect(
      spawnSync("git", ["-C", remote, "config", "receive.autogc", "false"])
        .status,
    ).toBe(0);
    expect(await git.push(checkout, { url: remote })).toEqual({ ok: true });
    const commands = await readFile(trace, "utf8");
    // The writes ran, and nothing of git's maintenance did.
    expect(commands).toContain("built-in: git commit");
    expect(commands).toContain("built-in: git push");
    expect(commands).not.toContain("maintenance run");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("a push that may start only in time is asked with nothing awaited before it starts", async () => {
  const { root, home, git: plain } = await scratch();
  try {
    const checkout = join(root, "checkout");
    await mkdir(checkout);
    await writeFile(join(checkout, "README.md"), "x\n");
    await plain.commitAll(checkout, "First", identity);
    const remote = join(root, "remote.git");
    spawnSync("git", ["init", "--quiet", "--bare", remote]);
    expect(await plain.addOrigin(checkout, remote)).toEqual({ ok: true });
    // True only until whatever is awaited after the question goes on.
    let asked = false;
    const started: boolean[] = [];
    const git = processContentGit({
      path: process.env.PATH,
      home,
      env: {},
      run: (command, ...rest) => {
        if (command.includes("push")) started.push(asked);
        return runTool(command, ...rest);
      },
    });
    const ask = (answer: boolean) => () => {
      asked = true;
      queueMicrotask(() => {
        asked = false;
      });
      return answer;
    };
    expect(await git.pushOrigin(checkout, {}, "main", ask(false))).toBe(
      "not-started",
    );
    expect(started).toEqual([]);
    expect(await git.pushOrigin(checkout, {}, "main", ask(true))).toEqual({
      ok: true,
    });
    expect(started).toEqual([true]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
