import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { systemdQuote, unitMarker, unitPath } from "../update/service-control";

// The intake's user unit. It names the installation's entry, not a release: a
// run ends by itself once the entry leads to a newer release, and the manager
// starts that one (src/intake/service.ts).

export const intakeUnit = "lazurio-intake.service";

const execStart = (selector: string) =>
  `ExecStart=${systemdQuote(selector)} intake run`;

export const renderIntakeUnit = (selector: string): string =>
  [
    unitMarker,
    "[Unit]",
    "Description=Lazurio: the intake of work for this Environment's bots",
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    `Environment=PATH=${unitPath}`,
    execStart(selector),
    "Restart=always",
    "RestartSec=10",
    // Settings that say nothing usable do not get better by starting again.
    "RestartPreventExitStatus=2",
    // A poll under way ends by itself; what it handed over is then on record.
    "TimeoutStopSec=90",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");

/** `ours` by the marker and this installation's own start line; any other unit
 * of the name is somebody else's and is never rewritten. */
export async function intakeUnitOwner(
  directory: string,
  selector: string,
): Promise<"absent" | "ours" | "outdated" | "foreign"> {
  const text = await readFile(join(directory, intakeUnit), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (text === null) return "absent";
  if (text === renderIntakeUnit(selector)) return "ours";
  return text.startsWith(unitMarker) &&
    text.split("\n").includes(execStart(selector))
    ? "outdated"
    : "foreign";
}
