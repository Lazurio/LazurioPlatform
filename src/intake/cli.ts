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
import { type BotsWatchReport, readWatch } from "./watch";
import type { WhatsappIntakeStatus } from "./whatsapp/status";

export const intakeHelp = `intake status [--json]
  The intake of work for the bots of this Environment (docs/intake.md), read
  locally: whether it is set up and runs, how its last poll of GitHub went and
  how the groups on WhatsApp stand.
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
  Exit status of setup and off: 0 done, 1 not done, 2 not possible as it is;
  of status: 0 it runs by its settings, 1 it does not run or runs by earlier
  settings, 2 it does not run and has no settings to run by.`;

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

/** What the settings file says now, apart from whether an intake runs. */
type Settings =
  | Readonly<{ kind: "absent" | "off" }>
  | Readonly<{ kind: "invalid"; reason: string }>
  | Readonly<{ kind: "on"; settings: IntakeSettings }>;

async function settingsNow(context: CliContext): Promise<Settings> {
  try {
    const settings = await readSettings(context.env);
    if (settings === null) return { kind: "absent" };
    return settings.github || settings.whatsapp
      ? { kind: "on", settings }
      : { kind: "off" };
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    return { kind: "invalid", reason: error.message };
  }
}

const settingsWords = (settings: Settings): string =>
  settings.kind === "absent"
    ? "There is no ~/.config/lazurio/intake.env."
    : settings.kind === "off"
      ? "Every intake is off in ~/.config/lazurio/intake.env."
      : settings.kind === "invalid"
        ? `~/.config/lazurio/intake.env cannot be used: ${settings.reason}.`
        : "~/.config/lazurio/intake.env is in order.";

async function readReport(paths: IntakePaths): Promise<IntakeReport | null> {
  try {
    const report = JSON.parse(await readFile(paths.status, "utf8"));
    return report.version === 1 ? report : null;
  } catch {
    return null;
  }
}

const isRunning = async (context: CliContext): Promise<boolean> =>
  context.platform === "linux" &&
  (await systemctl(
    { run: context.run ?? runProcess, env: context.env },
    "is-active",
    "--quiet",
    intakeUnit,
  ));

/** Whether it runs is asked first and told first: an intake goes on by the
 * settings it started with, whatever became of their file. */
async function status(context: CliContext) {
  const paths = intakePaths(context.env);
  const [running, settings, report, bots] = await Promise.all([
    isRunning(context),
    settingsNow(context),
    readReport(paths),
    readWatch(paths.watch),
  ]);
  const settingsState =
    settings.kind !== "on"
      ? settings.kind
      : running && report?.settingsDigest !== settings.settings.digest
        ? ("changed" as const)
        : ("current" as const);
  return {
    running,
    settings: settingsState,
    ...(settings.kind === "invalid" ? { reason: settings.reason } : {}),
    ...(report
      ? {
          polled: report.at,
          ...(report.github ? { github: report.github } : {}),
          ...(report.whatsapp ? { whatsapp: report.whatsapp } : {}),
          ...(running && report.waits ? { waits: report.waits } : {}),
        }
      : {}),
    ...(running && bots
      ? {
          bots,
          alerts: settings.kind === "on" && settings.settings.alert !== null,
        }
      : {}),
  };
}

function botsText(
  {
    at,
    answered,
    mausbot,
    oldestWaiting,
    unsure,
    fault,
    past,
  }: BotsWatchReport,
  alerts: boolean,
): string[] {
  const time = (ms: number) => new Date(ms).toISOString();
  return [
    fault
      ? `Lazurio Bots ${fault.kind === "no-answer" ? "does not answer" : "takes work and does not begin it"} since ${time(fault.since)}.${fault.issue ? ` Told in ${fault.issue}.` : fault.untold ? ` Nobody could be told: ${fault.untold}.` : ""}`
      : answered
        ? `Lazurio Bots answered at ${time(answered.at)} in ${answered.ms} ms.`
        : mausbot
          ? "Lazurio MausBot still answers in the place of Lazurio Bots."
          : `Lazurio Bots was last asked at ${time(at)}.`,
    ...(unsure ? [`The look at ${time(at)} found something wrong.`] : []),
    ...past
      .filter((earlier) => earlier.endUntold)
      .map(
        (earlier) =>
          `They ${earlier.kind === "no-answer" ? "did not answer" : "took work and did not begin it"} from ${time(earlier.since)} to ${time(earlier.until)}, and ${earlier.issue ? `its end is not told in ${earlier.issue} yet` : "nobody was told yet"}${earlier.untold ? `: ${earlier.untold}` : ""}.`,
      ),
    ...(oldestWaiting === undefined
      ? []
      : [
          `The oldest work it has not begun waits since ${time(oldestWaiting)}.`,
        ]),
    ...(alerts
      ? []
      : [
          "Nobody is named for a lasting fault of Bots (LAZURIO_INTAKE_ALERT).",
        ]),
  ];
}

/** No chat id and no message: only what the operator named in the group map. */
function whatsappText(whatsapp: WhatsappIntakeStatus): string[] {
  const { groups, follower, stopped } = whatsapp;
  const running = groups.filter((group) => group.runId).map(({ key }) => key);
  return [
    `WhatsApp: ${whatsapp.state}${whatsapp.state === "ok" || !whatsapp.lastError ? "" : `: ${whatsapp.lastError}`}; wacli ${follower.state}, ${groups.length} groups.`,
    ...(stopped.all
      ? ["Sending to every group is paused by the operator's STOP."]
      : stopped.groups.length
        ? [`Sending is paused in ${stopped.groups.join(", ")}.`]
        : []),
    ...(running.length ? [`The bot works for ${running.join(", ")}.`] : []),
  ];
}

function statusText(value: Awaited<ReturnType<typeof status>>): string {
  const lines = [
    value.running ? "The intake runs." : "The intake does not run.",
  ];
  if (value.settings === "changed")
    lines.push("~/.config/lazurio/intake.env changed since it started.");
  else if (value.settings !== "current")
    lines.push(
      settingsWords(
        value.settings === "invalid"
          ? { kind: "invalid", reason: value.reason ?? "" }
          : { kind: value.settings },
      ),
    );
  if (value.running && value.settings !== "current")
    lines.push(
      "It goes on by the settings it started with: lazurio intake setup takes the new ones, lazurio intake off stops it.",
    );
  if (!value.running && value.settings === "current")
    lines.push("lazurio intake setup starts it.");
  if (value.waits) lines.push(`It waits ${value.waits}.`);
  if (value.bots) lines.push(...botsText(value.bots, value.alerts === true));
  if (value.github) {
    const { github } = value;
    lines.push(
      `GitHub, last asked ${new Date(value.polled ?? 0).toISOString()}: ${github.state}${github.lastError ? `: ${github.lastError}` : ""}`,
    );
    if (github.oldestOwed !== null)
      lines.push(
        `The oldest review still owed waits ${github.oldestOwed} min.`,
      );
    const waiting = Object.entries(github.faults ?? {});
    if (waiting.length)
      lines.push(
        `Reviews that wait for a fault to pass: ${waiting.map(([pull, cause]) => `${pull} (${cause})`).join(", ")}.`,
      );
    const untold = Object.entries(github.unanswered ?? {});
    if (untold.length)
      lines.push(
        `Requests it could not answer: ${untold.map(([pull, why]) => `${pull} (${why})`).join(", ")}.`,
      );
    for (const [pull, { kind, on, since }] of Object.entries(
      github.waiting ?? {},
    ))
      lines.push(
        `${pull} (${kind}) waits on ${on.length ? on.join(", ") : "the person responsible for the bots"} since ${new Date(since).toISOString()}.`,
      );
    if (github.needsRecovery)
      lines.push(`${github.needsRecovery} pull requests need a person.`);
  }
  if (value.whatsapp) lines.push(...whatsappText(value.whatsapp));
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
  const settings = await settingsNow(context);
  if (settings.kind !== "on")
    return {
      code: exitUsage,
      done: false,
      reason: `${settingsWords(settings)} Nothing was changed${(await isRunning(context)) ? ": the intake goes on by the settings it started with, and lazurio intake off stops it" : ""}.`,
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
  const now = await settingsNow(context);
  if (now.kind !== "on") return say(exitUsage, settingsWords(now));
  const { settings } = now;
  const end = new AbortController();
  const stop = () => end.abort();
  if (!context.signal)
    for (const name of ["SIGINT", "SIGTERM"] as const) process.on(name, stop);
  try {
    await runIntake({
      paths: intakePaths(context.env),
      settings,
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
        value.running && value.settings === "current"
          ? exitOk
          : value.running || value.settings === "current"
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
