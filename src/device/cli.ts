import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
  deviceAgentHeading,
  deviceAgentKit,
  deviceAgentKitRevision,
} from "../folder/device-agent";
import { readFolderState } from "../folder/read-state";
import type { CliContext, CommandOutput } from "../update/cli";
import { exitFailure, exitOk, exitUsage } from "../update/errors";

// `lazurio device` (LZD-0067): the tool the agent on the user's own computer
// calls over SSH, `ssh -n <alias> "lazurio device context"`. It lives in the
// Environment, so every Lazurio release updates it through the ordinary update;
// the computer holds only the two text files of its local project. Every
// subcommand is read-only and takes no argument with a quote in it, so the
// same line works from zsh on a Mac and from Windows PowerShell.

export const deviceHelp = `device context
  For the agent on the user's computer working here over SSH: the Lazurio
  root, the SHA-256 and line count of AGENTS.md, the current instructions
  for that agent (the section of manual/this-machine.md) and the index of
  AGENTS.md. Read-only.
device read <from> <to>
  Lines <from>..<to> of AGENTS.md (at most 200 at once). Read-only.
device resume
  After a context compaction: the SHA-256 of AGENTS.md and of the
  instructions for the agent on the computer, and the index. Read-only.
device kit [--alias <alias>] [--file]
  The AGENTS.md of the local project on the user's computer, with this
  Environment's Lazurio root filled in, and with --alias also the SSH alias
  that computer uses for this Environment. With --file it is written to a
  new folder of its own under ~/.local/share/lazurio/device-kit/ and only its
  path is printed, so the computer copies the exact bytes with scp instead of
  retyping text: scp <alias>:<printed path> <new temporary file>
  Verify the copy and preserve local edits before replacing AGENTS.md.
device version
  The Lazurio version and the revision of the computer's setup kit.`;

const maxLines = 200;
const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

/** The section for the agent on the computer, from its heading to the next
 * level-2 heading; null when this Folder has none. */
export function deviceSectionOf(
  machineManual: string,
  locale: "cs" | "en",
): string | null {
  const lines = machineManual.split("\n");
  const start = lines.indexOf(deviceAgentHeading[locale]);
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i]?.startsWith("## ")) {
      end = i;
      break;
    }
  }
  return `${lines.slice(start, end).join("\n").trimEnd()}\n`;
}

/** The index of AGENTS.md: every Markdown heading with its line number. */
export function headingIndex(agents: string): string {
  return agents
    .split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => /^#{1,6} /.test(line))
    .map(({ line, n }) => `${n}:${line}`)
    .join("\n");
}

export type DeviceFolder = Readonly<{
  root: string;
  locale: "cs" | "en";
  agents: string;
  machine: string;
}>;

async function readDeviceFolder(context: CliContext): Promise<DeviceFolder> {
  const root = await context.hostedFolder?.();
  if (root === undefined) throw new Error("no-folder");
  let locale: "cs" | "en" = "en";
  try {
    const { preferences } = await readFolderState(join(root, ".lazurio"));
    locale = preferences.profile.locale === "cs" ? "cs" : "en";
  } catch {
    // Without readable preferences the answer stays in English.
  }
  // Both files are generated into every Folder. When either cannot be read
  // the command fails, so the agent on the computer stops instead of taking
  // a missing section for "no newer instructions" (review of #1411).
  const agents = await readFile(join(root, "AGENTS.md"), "utf8");
  const machine = await readFile(
    join(root, "manual", "this-machine.md"),
    "utf8",
  );
  return { root, locale, agents, machine };
}

const lineCount = (text: string) =>
  text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;

export function renderContext(folder: DeviceFolder): string {
  const cs = folder.locale === "cs";
  const section = deviceSectionOf(folder.machine, folder.locale);
  const lines = lineCount(folder.agents);
  const sectionLine =
    section === null
      ? cs
        ? "v tomto Prostředí nejsou, platí místní AGENTS.md"
        : "none in this Environment; the local AGENTS.md applies"
      : `SHA-256 ${sha256(section)}`;
  return [
    "[lazurio device context]",
    `${cs ? "Kořen Lazuria" : "Lazurio root"}: ${folder.root}`,
    `AGENTS.md: SHA-256 ${sha256(folder.agents)}, ${lines} ${cs ? "řádků" : "lines"}`,
    `${cs ? "Pokyny pro agenta na počítači" : "Instructions for the agent on the computer"}: ${sectionLine}`,
    "",
    ...(section === null
      ? []
      : [
          cs
            ? "[Pokyny pro agenta na počítači. Kde se liší od místního AGENTS.md, platí tyto.]"
            : "[Instructions for the agent on the computer. Where they differ from the local AGENTS.md, these apply.]",
          section,
        ]),
    cs
      ? "[Rejstřík AGENTS.md v Prostředí]"
      : "[Index of AGENTS.md in the Environment]",
    headingIndex(folder.agents),
    "",
    cs
      ? `Teď přečti celý AGENTS.md po částech: lazurio device read 1 150, pak 151 300 a dál až do řádku ${lines}.`
      : `Now read all of AGENTS.md in parts: lazurio device read 1 150, then 151 300 and on to line ${lines}.`,
    "",
  ].join("\n");
}

export function renderResume(folder: DeviceFolder): string {
  const cs = folder.locale === "cs";
  const section = deviceSectionOf(folder.machine, folder.locale);
  return [
    "[lazurio device resume]",
    `${cs ? "Kořen Lazuria" : "Lazurio root"}: ${folder.root}`,
    `AGENTS.md: SHA-256 ${sha256(folder.agents)}, ${lineCount(folder.agents)} ${cs ? "řádků" : "lines"}`,
    `${cs ? "Pokyny pro agenta na počítači" : "Instructions for the agent on the computer"}: ${section === null ? (cs ? "nejsou" : "none") : `SHA-256 ${sha256(section)}`}`,
    cs
      ? "Když se některý otisk liší od uloženého, spusť lazurio device context a přečti pravidla znovu."
      : "When a digest differs from the one you kept, run lazurio device context and read the rules again.",
    "",
    headingIndex(folder.agents),
    "",
  ].join("\n");
}

export function renderRead(
  folder: DeviceFolder,
  from: number,
  to: number,
): string {
  const total = lineCount(folder.agents);
  const last = Math.min(to, total);
  const body = folder.agents
    .split("\n")
    .slice(from - 1, last)
    .join("\n");
  const marker =
    last >= total
      ? folder.locale === "cs"
        ? "[KONEC AGENTS.md]"
        : "[END OF AGENTS.md]"
      : `[${last}/${total}]`;
  return `${body}\n${marker}\n`;
}

/** An SSH alias as the page Settings → SSH from your devices writes it: one
 * OpenSSH word of lowercase letters, digits, dots and hyphens. */
const aliasPattern = /^[a-z0-9](?:[a-z0-9.-]{0,198}[a-z0-9])?$/;

function kitOptions(
  rest: readonly string[],
): Readonly<{ alias: string | null; file: boolean }> | null {
  let alias: string | null = null;
  let file = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--file" && !file) file = true;
    else if (arg === "--alias" && alias === null) {
      const value = rest[++i];
      if (value === undefined || !aliasPattern.test(value)) return null;
      alias = value;
    } else return null;
  }
  return { alias, file };
}

/** The kit's AGENTS.md for this Environment: its root, and the alias when the
 * computer gave it. Exactly the rendered kit's bytes otherwise. */
export function filledKit(folder: DeviceFolder, alias: string | null): string {
  // One pass, so a root or alias that itself contains ALIAS or KOREN stays
  // exactly as given.
  return deviceAgentKit(folder.locale)["AGENTS.md"].replace(
    /ALIAS|KOREN/g,
    (word) => (word === "KOREN" ? folder.root : (alias ?? word)),
  );
}

/** The kit file the computer copies with scp: in a new folder of its own under
 * Lazurio's data folder, so two computers setting up at once never copy each
 * other's alias. Folders older than a day are removed. Its absolute path. */
const kitBase = ".local/share/lazurio/device-kit";
const kitMaxAge = 24 * 60 * 60 * 1000;
function writeKitFile(context: CliContext): (text: string) => Promise<string> {
  return async (text) => {
    const home = context.env.HOME;
    if (home === undefined || !home.startsWith("/")) throw new Error("home");
    const base = join(home, kitBase);
    await mkdir(base, { recursive: true, mode: 0o700 });
    for (const entry of await readdir(base, { withFileTypes: true }))
      if (entry.isDirectory() && entry.name.startsWith("k-")) {
        const old = join(base, entry.name);
        // Best effort: another call may be removing the same folder.
        try {
          if (Date.now() - (await stat(old)).mtimeMs > kitMaxAge)
            await rm(old, { recursive: true, force: true });
        } catch {}
      }
    const own = await mkdtemp(join(base, "k-"));
    const path = join(own, "AGENTS.md");
    await writeFile(path, text, { mode: 0o600, flag: "wx" });
    return path;
  };
}

export async function runDeviceCommand(
  args: readonly string[],
  context: CliContext &
    Readonly<{
      folder?: () => Promise<DeviceFolder>;
      writeKit?: (text: string) => Promise<string>;
    }>,
): Promise<CommandOutput> {
  const usage: CommandOutput = {
    code: exitUsage,
    stderr: `Usage: device context|read <from> <to>|resume|kit [--alias <alias>] [--file]|version\n${deviceHelp}\n`,
  };
  const [sub, ...rest] = args;
  if (sub === "version" && rest.length === 0)
    return {
      code: exitOk,
      stdout: `Lazurio ${context.identity.version}; device kit revision ${deviceAgentKitRevision}\n`,
    };
  const kit = sub === "kit" ? kitOptions(rest) : null;
  const valid =
    ((sub === "context" || sub === "resume") && rest.length === 0) ||
    (sub === "kit" && kit !== null) ||
    (sub === "read" &&
      rest.length === 2 &&
      rest.every((x) => /^[1-9][0-9]{0,5}$/.test(x)) &&
      Number(rest[1]) >= Number(rest[0]) &&
      Number(rest[1]) - Number(rest[0]) < maxLines);
  if (!valid) return usage;
  let folder: DeviceFolder;
  try {
    folder = await (context.folder ?? (() => readDeviceFolder(context)))();
  } catch {
    return {
      code: exitFailure,
      stderr:
        "lazurio device: this Environment's Lazurio Folder (AGENTS.md or manual/this-machine.md) cannot be read. Stop dependent work and report this error.\n",
    };
  }
  if (sub === "context") return { code: exitOk, stdout: renderContext(folder) };
  if (sub === "resume") return { code: exitOk, stdout: renderResume(folder) };
  if (sub === "kit" && kit !== null) {
    const text = filledKit(folder, kit.alias);
    if (!kit.file) return { code: exitOk, stdout: text };
    try {
      const path = await (context.writeKit ?? writeKitFile(context))(text);
      return { code: exitOk, stdout: `${path}\n` };
    } catch {
      return {
        code: exitFailure,
        stderr:
          "lazurio device: the kit file could not be written. Stop and report this error.\n",
      };
    }
  }
  return {
    code: exitOk,
    stdout: renderRead(folder, Number(rest[0]), Number(rest[1])),
  };
}
