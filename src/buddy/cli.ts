import { isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import { buddyGeneration, type MachineEntry } from "../folder/machine-binding";
import { readFolderState } from "../folder/read-state";
import { buddyFactsOf } from "../launchpad/buddy-gate";
import { type BuddyLocale, buddyAnswer } from "../launchpad/buddy-routes";
import { toolsEnvironmentOf } from "../tools/overview";
import type { ToolRunner } from "../tools/status";
import {
  type CliContext,
  type CommandOutput,
  operatorFolder,
} from "../update/cli";
import {
  exitFailure,
  exitOk,
  exitUpdateAvailable,
  exitUsage,
} from "../update/errors";
import { serviceEnvironment } from "../update/service-control";
import { type BuddyPersona, buddyPersona } from "./persona-apply";
import { buddyStatus } from "./status";

/** `lazurio buddy status` (decision F63): the Launchpad's Buddy reading on
 * the same core, for an operator on the Environment. `lazurio buddy persona` (decision F64): Buddy's persona and
 * what the Platform derives from it, which the installer and Machines run
 * where they rendered it themselves. */
export const buddyHelp = `buddy status [--folder <absolute Folder>] [--json]
  Buddy's state (decision F63) on the user's Osobní Prostředí, exactly as
  the Launchpad's Začínáme and Nastavení → Buddy read it: Buddy GEN4 works
  while the shared T3 Code's unit (t3code.service) is active, and needs no
  sign-in of his own. {kind: "buddy", state: works|unknown, reason?:
  not-running, signIn: {state: not-needed|unknown}, locale}; without Buddy
  here {kind: "blocked", reason: "buddy-absent"}. JSON on stdout. The Folder
  is found as for lazurio doctor. Buddy GEN3's sign-in start and sign-out
  are gone with him (plan LZD-0033 R9).
  Exit status: 0 works; 10 no Buddy here; 1 unknown; 2 usage.
buddy persona [--apply] [--confirm] [--folder <absolute Folder>] [--json]
  Buddy's persona (decision F64): his name, how he addresses the user, the
  user's name in three cases and an optional tone, in
  ~/.config/lazurio/buddy/persona.json (lazurio.buddy-persona.v1), the one
  source the Platform derives from. Reads, without writing, the persona and
  whether Buddy GEN4's folder ~/Buddy is what it renders; --apply writes
  ~/Buddy again where it is not. --confirm records that the person confirmed
  the names (confirmed_at, kept once set). A persona that fails the
  installer's checks is refused with the member (invalid-<member>) and
  nothing is written. On an Environment that is not personal it does nothing
  (not-personal), and where the binding names no Buddy GEN4 neither
  (not-gen4): Buddy GEN3's SOUL.md, gateway, stored prompts and own T3
  settings are gone with him (plan LZD-0033 R9). JSON on stdout:
  {kind: "buddy-persona", state, reason?, persona?, locale?}. The Folder is
  found as for lazurio doctor.
  Exit status: 0 in place or applied, 10 outdated or skipped, 1 unavailable
  or failed, 2 usage.`;

export type BuddyContext = CliContext &
  Readonly<{
    /** Tests only: the runner of `systemctl`. */
    toolRun?: ToolRunner | undefined;
    /** Tests only: the clock of `confirmed_at`. */
    now?: (() => Date) | undefined;
  }>;

const usageText =
  "Usage: buddy status | buddy persona [--apply] [--confirm], each with [--folder <absolute Folder>] [--json]";
const usage = Object.freeze({ code: exitUsage, stderr: usageText });

const personaExitOf = (answer: BuddyPersona): number =>
  answer.state === "in-place" || answer.state === "applied"
    ? exitOk
    : answer.state === "unavailable" || answer.state === "failed"
      ? exitFailure
      : exitUpdateAvailable;

const commands: Readonly<Record<string, readonly string[]>> = {
  status: ["json", "folder"],
  persona: ["apply", "confirm", "json", "folder"],
};

const absent = Object.freeze({
  code: exitUpdateAvailable,
  stdout: JSON.stringify({ kind: "blocked", reason: "buddy-absent" }),
});

/** Buddy here: the binding records his origin or, for Buddy GEN4, his
 * folder; with the Folder's locale and his entry. */
async function buddyHere(
  folder: string | undefined,
): Promise<Readonly<{ locale: BuddyLocale; entry: MachineEntry }> | undefined> {
  if (folder === undefined) return undefined;
  const { preferences } = await readFolderState(join(folder, ".lazurio"));
  const entry = preferences.machine?.entry;
  return entry === undefined || buddyGeneration(entry) === undefined
    ? undefined
    : { locale: preferences.profile.locale, entry };
}

export async function runBuddyCommand(
  args: readonly string[],
  context: BuddyContext,
): Promise<CommandOutput> {
  let command: string;
  let values: {
    apply?: boolean;
    confirm?: boolean;
    folder?: string;
  };
  try {
    const parsed = parseArgs({
      args: [...args],
      tokens: true,
      allowPositionals: true,
      strict: true,
      options: {
        apply: { type: "boolean" },
        confirm: { type: "boolean" },
        json: { type: "boolean" },
        folder: { type: "string" },
      },
    });
    command = parsed.positionals.join(" ");
    const names = parsed.tokens.flatMap((token) =>
      token.kind === "option" ? [token.name] : [],
    );
    const allowed = Object.hasOwn(commands, command)
      ? commands[command]
      : undefined;
    if (
      allowed === undefined ||
      names.some((name) => !allowed.includes(name)) ||
      new Set(names).size !== names.length ||
      (parsed.values.folder !== undefined && !isAbsolute(parsed.values.folder))
    )
      return usage;
    values = parsed.values;
  } catch {
    return usage;
  }
  if (command === "persona") {
    try {
      const folder = values.folder ?? (await operatorFolder(context));
      const tools = toolsEnvironmentOf(
        context.env,
        context.platform,
        context.toolRun,
      );
      const answer: BuddyPersona =
        folder === undefined
          ? {
              kind: "buddy-persona",
              state: "skipped",
              reason: "not-personal",
            }
          : await buddyPersona(
              { tools, env: context.env, now: context.now },
              {
                folder,
                apply: values.apply === true,
                confirm: values.confirm === true,
              },
            );
      return { code: personaExitOf(answer), stdout: JSON.stringify(answer) };
    } catch {
      return {
        code: exitFailure,
        stderr: "Could not inspect Buddy's persona in this Environment.",
      };
    }
  }
  let here: Awaited<ReturnType<typeof buddyHere>>;
  try {
    here = await buddyHere(values.folder ?? (await operatorFolder(context)));
  } catch {
    return {
      code: exitFailure,
      stderr: "Could not read this Environment's Folder.",
    };
  }
  if (here === undefined) return absent;
  const tools = toolsEnvironmentOf(
    context.env,
    context.platform,
    context.toolRun,
  );
  const answer = buddyAnswer(
    buddyStatus(
      await buddyFactsOf(here.entry, {
        run: tools.run,
        env: serviceEnvironment(context.env),
      }),
    ),
    here.locale,
  );
  return {
    code: answer.state === "works" ? exitOk : exitFailure,
    stdout: JSON.stringify(answer),
  };
}
