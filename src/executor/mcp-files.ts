import { randomBytes } from "node:crypto";
import { lstat, open, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
// @ts-expect-error: the text of the file, not its module (`type: "text"`).
import bridgeSource from "./mcp-bridge.ts" with { type: "text" };
import { executorPort } from "./pin";

// The two files Lazurio places beside the pinned program (decision F44,
// addendum of 2026-12-27), so that an agent's session does not load all of
// Executor only to forward its messages to the daemon that already runs:
//
//   bin/executor              the program, npm's file, never changed
//   bin/lazurio-executor      the launcher the standard entry runs
//   bin/lazurio-mcp-bridge.ts the bridge, run by the Bun inside the program
//
// The standard entry keeps its form (`executorWrapper`) and names the
// launcher instead of the program. A release that does not know the launcher
// therefore still reads the entry's version: it replaces the entry of its own
// pin with one that runs the program, and never replaces a newer pin.

const launcherName = "lazurio-executor";
const bridgeName = "lazurio-mcp-bridge.ts";

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** The launcher of `binary`. */
export const mcpLauncher = (binary: string) =>
  join(dirname(binary), launcherName);

/** The program an entry runs: the launcher's, or the entry's own. */
export const programOf = (command: string) =>
  basename(command) === launcherName
    ? join(dirname(command), "executor")
    : command;

/** The launcher's text. Exactly `mcp` and nothing else may use the bridge,
 * and only after the bridge itself said that the daemon of this version is
 * there; everything else, and any failure of that question, runs the program
 * with the caller's arguments, as the entry did before. The question reads
 * nothing of stdin, so the program finds it untouched. Any `EXECUTOR_*`
 * variable the bridge does not know also runs the program, which is how the
 * bridge is switched off without a release (`EXECUTOR_MCP_BRIDGE=off`). */
export function mcpLauncherText(
  version: string,
  binary: string,
  port: number = executorPort,
): string {
  const bridge = join(dirname(binary), bridgeName);
  return [
    "#!/bin/sh",
    `# Written by Lazurio (decision F44): Executor ${version}; \`mcp\` over the running daemon without loading it.`,
    `program=${quote(binary)}`,
    'if [ "$#" -eq 1 ] && [ "$1" = mcp ] && [ -z "$BUN_OPTIONS$BUN_BE_BUN" ]; then',
    "  bridge() {",
    `    BUN_BE_BUN=1 exec "$program" --smol --no-env-file --config=/dev/null ${quote(bridge)} "$1" ${quote(version)} ${port} "$program"`,
    "  }",
    '  if [ "$(bridge check </dev/null 2>/dev/null)" = ready ]; then bridge run; fi',
    "fi",
    'exec "$program" "$@"',
    "",
  ].join("\n");
}

const filesOf = (version: string, binary: string, port?: number) =>
  [
    { path: join(dirname(binary), bridgeName), text: bridgeSource as string },
    {
      path: mcpLauncher(binary),
      text: mcpLauncherText(version, binary, port),
      mode: 0o755,
    },
  ] as const;

async function current(path: string, text: string, mode?: number) {
  try {
    const found = await lstat(path);
    return (
      found.isFile() &&
      (mode === undefined || (found.mode & 0o777) === mode) &&
      (await readFile(path, "utf8")) === text
    );
  } catch {
    return false;
  }
}

/** Whether both files are there as this release writes them. */
export async function mcpFilesCurrent(
  version: string,
  binary: string,
): Promise<boolean> {
  for (const file of filesOf(version, binary))
    if (
      !(await current(file.path, file.text, "mode" in file ? 0o755 : undefined))
    )
      return false;
  return true;
}

/** Both files beside `binary`, each replaced whole and only when it differs;
 * the launcher last, so it never names a bridge that is not there. `at` is
 * where the program lies now when that is not yet its final path. */
export async function writeMcpFiles(
  version: string,
  binary: string,
  options: Readonly<{ at?: string; port?: number }> = {},
): Promise<void> {
  const directory = dirname(options.at ?? binary);
  for (const file of filesOf(version, binary, options.port)) {
    const path = join(directory, basename(file.path));
    const mode = "mode" in file ? file.mode : 0o644;
    if (await current(path, file.text, "mode" in file ? mode : undefined))
      continue;
    const temporary = join(
      directory,
      `.lazurio-${randomBytes(8).toString("hex")}`,
    );
    try {
      const handle = await open(temporary, "wx", mode);
      try {
        await handle.writeFile(file.text);
        await handle.chmod(mode);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}
