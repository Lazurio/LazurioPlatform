import { realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { accountHome } from "../files/documents";
import { readStartState } from "../launchpad/start-check";
import { columns } from "../organizations/cli";
import { runTool, type ToolRunner } from "../tools/status";
import {
  type CliContext,
  type CommandOutput,
  operatorFolder,
} from "../update/cli";
import { exitFailure, exitOk, exitUsage } from "../update/errors";
import { userUnitDirectory } from "../update/user-unit-directory";
import { programEnvironmentOf } from "../workshop/git";
import { serviceFile } from "./model";
import {
  installService,
  type Listed,
  listServices,
  type Refusal,
  type Restored,
  removeService,
  restoreServices,
  type ServiceHost,
} from "./service";

/** `lazurio service` (decision 0242, F78): scripts and programs that have to
 * keep running in this Environment, installed from a repository. */
export const serviceHelp = `service install <folder in a repository> [--folder <absolute Folder>] [--json]
  Runs something in this Environment regularly or all the time. The original
  is a folder of a repository in the Folder, with ${serviceFile}:
    { "schema": "lazurio.service.v1", "name": "disk-report",
      "description": "Daily report of the disk",
      "run": ["./report.sh", "--short"],
      "schedule": "*-*-* 14:00:00 UTC" }
  "run" starts a file of the folder (./name), or a program by its name or
  path. "schedule" is a systemd calendar expression; without it the program
  keeps running and is started again when it ends. Optional: "catch_up": false
  skips a run missed while the Environment was off; "limits" may hold
  "minutes" (60 unless said), "memory_mb" and "cpu_percent".
  It installs what is published on the repository's default branch, never
  local changes, into services/<name> of the Folder, read-only. The program
  starts in that folder and keeps its data in $LAZURIO_SERVICE_DATA. Run it
  again to install a newer version or to start one that was stopped; nothing
  updates on its own.
service list [--folder <absolute Folder>] [--json]
  What is installed, where it came from, whether it runs, how its last run
  ended and whether its copy still matches the repository. Read only.
service restore [--folder <absolute Folder>] [--json]
  Brings back installed copies that are gone, at the version they had, starts
  them and finishes an installation that stopped half way.
service remove <name> [--folder <absolute Folder>] [--json]
  Stops it and removes it. Its data stay, and so does a copy changed by hand.
  Exit status: 0 done, 2 refused or usage, 1 failure.`;

const synopsis = `lazurio service install <folder in a repository> [--folder <absolute Folder>] [--json]
       lazurio service list [--folder <absolute Folder>] [--json]
       lazurio service restore [--folder <absolute Folder>] [--json]
       lazurio service remove <name> [--folder <absolute Folder>] [--json]`;

export type ServiceContext = CliContext & Readonly<{ cwd: string }>;

type Locale = "cs" | "en";

const refusals: Readonly<Record<Locale, Record<Refusal, string>>> = {
  en: {
    "outside-folder": "The path does not lie in this Folder.",
    "not-primary-checkout":
      "The path is not inside a repository's primary checkout. A worktree is not a source: it goes away with its task.",
    "remote-unavailable":
      "GitHub did not answer, so it is not known what is published. Nothing was changed.",
    "not-published": `The folder with ${serviceFile} is not on the repository's default branch. Merge it first.`,
    "declaration-invalid": `${serviceFile} is not valid; see lazurio --help.`,
    "content-unsupported":
      "The folder holds a link, a submodule, too much, or files that Git changes when it writes them out.",
    "program-missing":
      "The program to run is not an executable file of the folder.",
    "schedule-invalid": "systemd does not understand the schedule.",
    "name-taken":
      "Something else of this name is installed or lies in its place.",
    "services-not-ours":
      "The Folder holds something named services that Lazurio did not create. Move it elsewhere and run the command again.",
    "copy-changed":
      "Somebody changed the installed copy. Put the change into the repository, delete the copy (chmod -R u+w first) and run the command again.",
    "not-installed": "No service of this name is installed in this Folder.",
    busy: "Another change of the services is running. Run the command again.",
    "manager-failed":
      "systemd refused. See systemctl --user status of the service.",
  },
  cs: {
    "outside-folder": "Cesta neleží v tomto Folderu.",
    "not-primary-checkout":
      "Cesta neleží v primární kopii repozitáře. Worktree zdrojem být nemůže, zmizí se svým úkolem.",
    "remote-unavailable":
      "GitHub neodpověděl, takže není jisté, co je publikované. Nic se nezměnilo.",
    "not-published": `Složka s ${serviceFile} není na výchozí větvi repozitáře. Nejdřív ji sluč.`,
    "declaration-invalid": `${serviceFile} není platný; popis dává lazurio --help.`,
    "content-unsupported":
      "Ve složce je odkaz, submodul, příliš mnoho dat nebo soubor, který Git při zápisu mění.",
    "program-missing":
      "Program ke spuštění není spustitelný soubor této složky.",
    "schedule-invalid": "systemd zadanému času nerozumí.",
    "name-taken":
      "Pod tímto názvem je nainstalované něco jiného nebo něco leží na jeho místě.",
    "services-not-ours":
      "Ve Folderu leží něco s názvem services, co nezaložilo Lazurio. Přesuň to jinam a spusť příkaz znovu.",
    "copy-changed":
      "Nainstalovanou kopii někdo změnil. Změnu dej do repozitáře, kopii smaž (předtím chmod -R u+w) a spusť příkaz znovu.",
    "not-installed": "Služba tohoto názvu v tomto Folderu nainstalovaná není.",
    busy: "Služby právě mění jiný příkaz. Spusť ho znovu.",
    "manager-failed":
      "systemd to odmítl. Podívej se na systemctl --user status té služby.",
  },
};

const words = {
  en: {
    none: "No services are installed.",
    installed: "installed",
    updated: "updated",
    current: "already current",
    data: "Data",
    removed: "removed",
    keptCopy: "The copy stays, it differs from its source or that is gone",
    always: "keeps running",
    last: "last",
    next: "next",
    newer: "a newer version is published",
    unfinished: "its installation did not finish, run lazurio service restore",
    state: {
      running: "running",
      waiting: "waiting",
      stopped: "stopped",
      failed: "FAILED",
      unknown: "unknown",
    },
    copy: {
      missing: "the copy is gone, run lazurio service restore",
      changed: "the copy was changed by hand",
      "source-missing": "its repository or version is not here",
    },
    restore: {
      present: "in place",
      restored: "restored",
      changed: "changed by hand, left alone",
      "source-missing": "its repository or version is not here",
      failed: "failed",
    },
  },
  cs: {
    none: "Žádná služba není nainstalovaná.",
    installed: "nainstalováno",
    updated: "aktualizováno",
    current: "už bylo aktuální",
    data: "Data",
    removed: "odebráno",
    keptCopy: "Kopie zůstává, liší se od zdroje nebo zdroj chybí",
    always: "běží trvale",
    last: "naposledy",
    next: "příště",
    newer: "je publikovaná novější verze",
    unfinished: "instalace nedoběhla, spusť lazurio service restore",
    state: {
      running: "běží",
      waiting: "čeká",
      stopped: "stojí",
      failed: "SELHALO",
      unknown: "nezjištěno",
    },
    copy: {
      missing: "kopie chybí, spusť lazurio service restore",
      changed: "kopii někdo změnil ručně",
      "source-missing": "její repozitář nebo verze tu není",
    },
    restore: {
      present: "na místě",
      restored: "obnoveno",
      changed: "změněno ručně, zůstává",
      "source-missing": "její repozitář nebo verze tu není",
      failed: "selhalo",
    },
  },
} as const;

const minute = (at: string) => `${at.slice(0, 16).replace("T", " ")} UTC`;

function listText(services: readonly Listed[], locale: Locale): string {
  const text = words[locale];
  if (services.length === 0) return text.none;
  return columns(
    services.map((one) => [
      one.name,
      text.state[one.state],
      one.schedule ?? text.always,
      `${one.source}@${one.commit.slice(0, 8)}`,
      [
        ...(one.lastRun === null
          ? []
          : [`${text.last} ${minute(one.lastRun)}`]),
        ...(one.nextRun === null
          ? []
          : [`${text.next} ${minute(one.nextRun)}`]),
        ...(one.copy === "same" ? [] : [text.copy[one.copy]]),
        ...(one.unfinished ? [text.unfinished] : []),
        ...(one.newer ? [text.newer] : []),
      ].join("; "),
    ]),
  ).join("\n");
}

const restoreText = (services: readonly Restored[], locale: Locale) =>
  services.length === 0
    ? words[locale].none
    : columns(
        services.map(({ name, state }) => [name, words[locale].restore[state]]),
      ).join("\n");

/** `${XDG_STATE_HOME:-~/.local/state}/lazurio/services`. */
function dataDirectory(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  const state = env.XDG_STATE_HOME;
  return join(
    state !== undefined && isAbsolute(state)
      ? state
      : join(home, ".local", "state"),
    "lazurio",
    "services",
  );
}

export async function runServiceCommand(
  args: readonly string[],
  context: ServiceContext,
  seams: Readonly<{ run?: ToolRunner }> = {},
): Promise<CommandOutput> {
  const usage = { code: exitUsage, stderr: `Usage: ${synopsis}` };
  let parsed: ReturnType<typeof parse>;
  function parse() {
    return parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: { json: { type: "boolean" }, folder: { type: "string" } },
    });
  }
  try {
    parsed = parse();
  } catch {
    return usage;
  }
  const { values, positionals } = parsed;
  const [verb, target] = positionals;
  if (
    !(verb === "install" || verb === "remove"
      ? positionals.length === 2
      : (verb === "list" || verb === "restore") && positionals.length === 1) ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    return usage;
  const json = values.json === true;
  try {
    const found = values.folder ?? (await operatorFolder(context));
    const home = accountHome(context.env);
    const units = userUnitDirectory(context.env);
    if (found === undefined)
      return {
        code: exitUsage,
        stderr:
          "Service refused: no Lazurio Folder here; name it with --folder.",
      };
    if (
      context.platform !== "linux" ||
      home === undefined ||
      units === undefined
    )
      return {
        code: exitUsage,
        stderr: "Service refused: it needs systemd of a Linux account.",
      };
    const state = await readStartState(found, { locked: false });
    const locale: Locale = state?.preferences.profile.locale ?? "en";
    const text = words[locale];
    const host: ServiceHost = {
      run: seams.run ?? runTool,
      env: programEnvironmentOf(context.env),
      folder: await realpath(found),
      units,
      data: dataDirectory(context.env, home),
    };
    if (verb === "list") {
      const services = await listServices(host);
      return {
        code: exitOk,
        stdout: json
          ? JSON.stringify({ kind: "services", services })
          : listText(services, locale),
      };
    }
    const result =
      verb === "install"
        ? await installService(host, resolve(context.cwd, target as string))
        : verb === "remove"
          ? await removeService(host, target as string)
          : await restoreServices(host);
    if (result.kind === "blocked")
      return json
        ? { code: exitUsage, stdout: JSON.stringify(result) }
        : {
            code: exitUsage,
            stderr: `Service refused (${result.reason}): ${refusals[locale][result.reason]}${result.detail === undefined ? "" : `\n${result.detail}`}`,
          };
    const complete =
      result.kind !== "services-restored" ||
      result.services.every(
        ({ state: one }) => one === "present" || one === "restored",
      );
    return {
      code: complete ? exitOk : exitFailure,
      stdout: json
        ? JSON.stringify(result)
        : result.kind === "service-installed"
          ? `${result.name}: ${text[result.state]}, ${result.commit.slice(0, 8)}\n${result.copy}\n${text.data}: ${result.data}`
          : result.kind === "service-removed"
            ? `${result.name}: ${text.removed}\n${text.data}: ${result.data}${result.keptCopy === undefined ? "" : `\n${text.keptCopy}: ${result.keptCopy}`}`
            : restoreText(result.services, locale),
    };
  } catch {
    // Nothing else is printed: it could quote a private path.
    return { code: exitFailure, stderr: "Service failed" };
  }
}
