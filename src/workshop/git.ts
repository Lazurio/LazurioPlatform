import { gitEnvironmentOf } from "../content/git";
import type { ToolRunner } from "../tools/status";

/** Where the person's own git and gh find themselves and their sign-in;
 * never a token. */
const passedOn = [
  "PATH",
  "HOME",
  "USER",
  "XDG_CONFIG_HOME",
  "XDG_RUNTIME_DIR",
  "GH_CONFIG_DIR",
] as const;

export function programEnvironmentOf(
  from: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const env = gitEnvironmentOf(from);
  for (const name of passedOn) {
    const value = from[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** Git and gh as the person runs them. Reads take no optional lock, so
 * looking at a checkout never counts as work in it. */
export type WorkshopRun = Readonly<{
  run: ToolRunner;
  env: Readonly<Record<string, string>>;
}>;

export type Answer =
  | Readonly<{ ok: true; stdout: string }>
  | Readonly<{
      ok: false;
      /** Some programs say why on their standard output. */
      stdout: string;
      code: number | null;
      detail: string;
      /** The program is not on this machine at all. */
      missing?: true;
    }>;

const maxBytes = 16 * 1024 * 1024;

export async function ask(
  { run, env }: WorkshopRun,
  command: readonly string[],
  timeoutMs = 60_000,
): Promise<Answer> {
  try {
    const result = await run(
      command,
      timeoutMs,
      {
        ...env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_OPTIONAL_LOCKS: "0",
        LC_ALL: "C",
      },
      { maxBytes },
    );
    if (result === "timeout")
      return { ok: false, stdout: "", code: null, detail: "timeout" };
    if (result.exitCode === 0) return { ok: true, stdout: result.stdout };
    return {
      ok: false,
      stdout: result.stdout,
      code: result.exitCode,
      detail: result.stderr.trim().split("\n").at(-1) ?? "",
    };
  } catch (error) {
    return {
      ok: false,
      stdout: "",
      code: null,
      detail: "not started",
      ...((error as NodeJS.ErrnoException).code === "ENOENT"
        ? { missing: true as const }
        : {}),
    };
  }
}

export const git = (
  host: WorkshopRun,
  directory: string,
  args: readonly string[],
  timeoutMs?: number,
) => ask(host, ["git", "-C", directory, ...args], timeoutMs);

/** The one line Git answered, or null. */
export async function line(
  host: WorkshopRun,
  directory: string,
  args: readonly string[],
): Promise<string | null> {
  const answer = await git(host, directory, args);
  if (!answer.ok) return null;
  const text = answer.stdout.trim();
  return text === "" ? null : text;
}
