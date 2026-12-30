import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inspectCheckoutDirectory } from "../folder/owned-directory";
import { parseProcessLaunch } from "./process-launch";

const execute = promisify(execFile);

/** The version `bun --version` reported: exactly `x.y.z` and a line end on
 * stdout and nothing on stderr, or null. */
export function parseBunVersion(stdout: string, stderr: string): string | null {
  const version = stdout.replace(/\r?\n$/, "");
  return stderr.length || !/^\d+\.\d+\.\d+$/.test(version) ? null : version;
}

/** The version the selected Bun reports, or null when it does not run or
 * reports none. An explicit trusted executable, never PATH discovery: every
 * App in the Environment runs with the Environment's one Bun, whatever its
 * package pins (root decision 0267). */
export async function observeBunVersion(input: {
  executable: string;
  cwd: string;
  env: Record<string, string>;
}): Promise<string | null> {
  const launch = parseProcessLaunch({
    executable: input.executable,
    cwd: input.cwd,
    env: input.env,
    args: ["--version"],
  });
  try {
    await inspectCheckoutDirectory(launch.cwd);
    const { stdout, stderr } = await execute(
      launch.executable,
      [...launch.args],
      {
        cwd: launch.cwd,
        env: launch.env,
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 4096,
        killSignal: "SIGKILL",
        windowsHide: true,
      },
    );
    return parseBunVersion(stdout, stderr);
  } catch {
    // Do not expose environment or executable stderr as a user-facing diagnosis.
    return null;
  }
}
