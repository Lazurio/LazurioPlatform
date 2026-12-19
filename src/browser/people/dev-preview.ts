import { readFile, readlink } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { processContentGit } from "../../content/git";
import {
  compareListenerOwner,
  observeListenerBindings,
} from "../../modules/listener-ownership";
import { readModuleApplication } from "../../modules/read-application";
import { runTool } from "../../tools/status";

const git = processContentGit({
  path: "/usr/bin:/bin",
  home: undefined,
  env: { GIT_CONFIG_NOSYSTEM: "1" },
  platform: process.platform,
  run: runTool,
});

// A package runner may put a shell and a bundler between itself and the
// listener. Only follow parents within this package.
// Never inspect the process environment or send process details to the view.
async function runningScript(pid: number, cwd: string, script: string) {
  for (let depth = 0; depth < 6 && pid > 1; depth++) {
    const dir = `/proc/${pid}`;
    if ((await readlink(`${dir}/cwd`)) !== cwd) return false;
    const [command, ...args] = (await readFile(`${dir}/cmdline`, "utf8")).split(
      "\0",
    );
    const runner = basename(command ?? "");
    if (["bun", "npm", "pnpm", "yarn"].includes(runner)) {
      if (args[0] === "--no-env-file") args.shift();
      if (args[0] === "run" || args[0] === "run-script") args.shift();
      if (args[0] === script) return true;
    }
    const status = await readFile(`${dir}/status`, "utf8");
    pid = Number(/^PPid:\s+(\d+)$/m.exec(status)?.[1]);
  }
  return false;
}

// A display hint only. Re-observe the socket on every read so a new process
// on a previously used port cannot inherit the old version.
export async function isDevPreview(origin: string): Promise<boolean> {
  if (process.platform !== "linux") return false;
  try {
    const url = new URL(origin);
    if (
      url.origin !== origin ||
      url.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      Number(url.port) < 1024
    )
      return false;
    const host = url.hostname === "[::1]" ? "::1" : url.hostname;
    const port = Number(url.port);
    const seen = await observeListenerBindings(port);
    const listener = seen.kind === "observed" ? seen.bindings[0] : undefined;
    if (
      !listener ||
      compareListenerOwner(
        seen,
        host,
        port,
        (b) => b.uid === process.getuid?.() && b.pid === listener.pid,
      ) !== "matches-owner"
    )
      return false;
    const proc = `/proc/${listener.pid}`;
    const fd = `${proc}/fd/${listener.fd}`;
    const socket = await readlink(fd);
    const cwd = await readlink(`${proc}/cwd`);
    const tree = await git.worktree(cwd);
    if (!tree || tree.gitDir === tree.commonDir) return false;
    const application = await readModuleApplication(
      tree.top,
      relative(tree.top, join(cwd, "package.json")),
    );
    return (
      application.kind === "declared-runtime-plan" &&
      !application.listeners.some((item) => item.port === port) &&
      (await runningScript(
        listener.pid,
        cwd,
        application.runtime.dev_script,
      )) &&
      (await readlink(fd)) === socket
    );
  } catch {
    return false;
  }
}
