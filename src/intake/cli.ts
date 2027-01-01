import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import type { CliContext, CommandOutput } from "../update/cli";
import { writeDurableFile } from "../update/durable-file";
import { exitFailure, exitOk, exitUsage } from "../update/errors";
import { executableName, layout } from "../update/layout";
import { runProcess } from "../update/self-check";
import { systemctl, userUnitDirectory } from "../update/service-control";
import { IntakeBusyError, type IntakeReport, runIntake } from "./service";
import {
  type IntakePaths,
  type IntakeSettings,
  intakePaths,
  readSettings,
  SettingsError,
} from "./settings";
import { intakeUnit, intakeUnitOwner, renderIntakeUnit } from "./units";

export const intakeHelp = `intake status [--json]
  The intake of work for the bots of this Environment (docs/intake.md), read
  locally: whether it is set up and runs, and how its last poll of GitHub went.
  Nothing is changed and the network is not used.
intake setup [--json]
  Starts the intake by the settings in ~/.config/lazurio/intake.env and keeps
  it running (the user unit ${intakeUnit}), and starts it again after the
  settings changed. Settings that say nothing usable change nothing. A unit of
  this name that is not Lazurio's is left as it is. Linux only.
intake off [--json]
  Stops the intake and removes its unit. Its settings and its record stay, so a
  later setup goes on where it ended.
intake run
  The unit's process. Exit status: 0 asked to end or a newer Lazurio is
  installed, 1 another one runs or it failed, 2 settings that cannot be used.
  Exit status of the others: 0 done, 1 not done, 2 not set up or not possible
  here.`;

export type IntakeCliContext = CliContext &
  Readonly<{ signal?: AbortSignal | undefined }>;

/** The installed entry this executable was started from, `<base>/versions/<v>/lazurio`; null for any other program. */
export function installedEntry(executable: string): string | null {
  const versions = dirname(dirname(executable));
  const base = dirname(versions);
  return layout(base).versions === versions &&
    executable.endsWith(`/${executableName}`)
    ? layout(base).selector
    : null;
}

const json = (value: unknown, code: number): CommandOutput =>
  Object.freeze({ code, stdout: `${JSON.stringify(value, null, 2)}\n` });

type State =
  | "not-set-up"
  | "settings-invalid"
  | "off"
  | "not-running"
  | "running";

async function readReport(paths: IntakePaths): Promise<IntakeReport | null> {
  try {
    const report = JSON.parse(await readFile(paths.status, "utf8"));
    return report.version === 1 ? report : null;
  } catch {
    return null;
  }
}

async function status(context: CliContext) {
  const paths = intakePaths(context.env);
  const run = { run: context.run ?? runProcess, env: context.env };
  let settings: IntakeSettings | null;
  try {
    settings = await readSettings(context.env);
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    return { state: "settings-invalid" as State, reason: error.message };
  }
  if (settings === null) return { state: "not-set-up" as State };
  if (settings.github === null) return { state: "off" as State };
  const running =
    context.platform === "linux" &&
    (await systemctl(run, "is-active", "--quiet", intakeUnit));
  const report = await readReport(paths);
  return {
    state: (running ? "running" : "not-running") as State,
    ...(report
      ? {
          polled: report.at,
          ...(report.github ? { github: report.github } : {}),
          ...(report.waits ? { waits: report.waits } : {}),
        }
      : {}),
  };
}

const words: Readonly<Record<State, string>> = {
  "not-set-up":
    "The intake is not set up here: there is no ~/.config/lazurio/intake.env.",
  "settings-invalid":
    "The intake's settings (~/.config/lazurio/intake.env) cannot be used:",
  off: "The intake from GitHub is off in ~/.config/lazurio/intake.env.",
  "not-running":
    "The intake is set up and does not run; lazurio intake setup starts it.",
  running: "The intake runs.",
};

function statusText(value: Awaited<ReturnType<typeof status>>): string {
  const lines = [
    `${words[value.state]}${"reason" in value ? ` ${value.reason}` : ""}`,
  ];
  if ("waits" in value && value.waits) lines.push(`It waits ${value.waits}.`);
  if ("github" in value && value.github) {
    const { github } = value;
    lines.push(
      `GitHub, last asked ${new Date(value.polled ?? 0).toISOString()}: ${github.state}${github.lastError ? `: ${github.lastError}` : ""}`,
    );
    if (github.oldestOwed !== null)
      lines.push(
        `The oldest review still owed waits ${github.oldestOwed} min.`,
      );
    if (github.needsRecovery)
      lines.push(`${github.needsRecovery} pull requests need a person.`);
  }
  return `${lines.join("\n")}\n`;
}

async function setup(context: CliContext, off: boolean) {
  const directory = userUnitDirectory(context.env);
  const entry = installedEntry(context.executable);
  if (context.platform !== "linux" || directory === undefined || !entry)
    return {
      code: exitUsage,
      done: false,
      reason:
        "only an installed Lazurio on Linux with a user service manager runs the intake",
    };
  const command = { run: context.run ?? runProcess, env: context.env };
  const owner = await intakeUnitOwner(directory, entry);
  if (owner === "foreign")
    return {
      code: exitFailure,
      done: false,
      reason: `${intakeUnit} is not Lazurio's and is left as it is`,
    };
  if (off) {
    if (owner === "absent")
      return { code: exitOk, done: true, reason: "the intake is off" };
    if (!(await systemctl(command, "disable", "--now", intakeUnit)))
      return {
        code: exitFailure,
        done: false,
        reason: "the service manager did not stop the intake",
      };
    await rm(join(directory, intakeUnit), { force: true });
    await systemctl(command, "daemon-reload");
    return { code: exitOk, done: true, reason: "the intake is off" };
  }
  let settings: IntakeSettings | null;
  try {
    settings = await readSettings(context.env);
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    return {
      code: exitUsage,
      done: false,
      reason: `${words["settings-invalid"]} ${error.message}`,
    };
  }
  if (!settings?.github)
    return {
      code: exitUsage,
      done: false,
      reason: words[settings ? "off" : "not-set-up"],
    };
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeDurableFile(
    directory,
    intakeUnit,
    new TextEncoder().encode(renderIntakeUnit(entry)),
  );
  const started =
    (await systemctl(command, "daemon-reload")) &&
    (await systemctl(command, "enable", intakeUnit)) &&
    (await systemctl(command, "restart", intakeUnit));
  return started
    ? { code: exitOk, done: true, reason: "the intake runs" }
    : {
        code: exitFailure,
        done: false,
        reason: "the service manager did not start the intake",
      };
}

async function run(context: IntakeCliContext): Promise<CommandOutput> {
  const say = (code: number, text: string) =>
    Object.freeze({ code, stderr: `${text}\n` });
  let settings: IntakeSettings | null;
  try {
    settings = await readSettings(context.env);
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    return say(exitUsage, `${words["settings-invalid"]} ${error.message}`);
  }
  if (!settings?.github)
    return say(exitUsage, words[settings ? "off" : "not-set-up"]);
  const end = new AbortController();
  const stop = () => end.abort();
  if (!context.signal)
    for (const name of ["SIGINT", "SIGTERM"] as const) process.on(name, stop);
  try {
    await runIntake({
      paths: intakePaths(context.env),
      settings: { ...settings, github: settings.github },
      signal: context.signal ?? end.signal,
      entry: installedEntry(context.executable) ?? undefined,
    });
    return Object.freeze({ code: exitOk });
  } catch (error) {
    if (error instanceof IntakeBusyError)
      return say(exitFailure, error.message);
    throw error;
  } finally {
    for (const name of ["SIGINT", "SIGTERM"] as const) process.off(name, stop);
  }
}

export async function runIntakeCommand(
  args: readonly string[],
  context: IntakeCliContext,
): Promise<CommandOutput> {
  const usage = Object.freeze({
    code: exitUsage,
    stderr:
      "Usage: lazurio intake status|setup|off [--json], lazurio intake run\n",
  });
  let parsed: ReturnType<typeof parseArguments>;
  try {
    parsed = parseArguments(args);
  } catch {
    return usage;
  }
  const { positionals, values } = parsed;
  if (positionals.length !== 1) return usage;
  switch (positionals[0]) {
    case "status": {
      const value = await status(context);
      const code =
        value.state === "running"
          ? exitOk
          : value.state === "not-running"
            ? exitFailure
            : exitUsage;
      return values.json
        ? json(value, code)
        : Object.freeze({ code, stdout: statusText(value) });
    }
    case "setup":
    case "off": {
      const { code, ...result } = await setup(
        context,
        positionals[0] === "off",
      );
      return values.json
        ? json(result, code)
        : Object.freeze({
            code,
            [code === exitOk ? "stdout" : "stderr"]: `${result.reason}\n`,
          });
    }
    case "run":
      return values.json ? usage : run(context);
    default:
      return usage;
  }
}

const parseArguments = (args: readonly string[]) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: { json: { type: "boolean" } },
  });
