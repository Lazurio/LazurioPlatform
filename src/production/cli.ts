import { join } from "node:path";
import { parseArgs } from "node:util";
import { accountHome } from "../files/documents";
import { assignedPerson } from "../folder/machine-binding";
import { readStartState } from "../launchpad/start-check";
import { machineBinding } from "../machine/binding";
import {
  type MachineContextSource,
  productionMachineContextSource,
  readMachineContext,
} from "../machine/context";
import { environmentKeyPath } from "../ssh-access/environments";
import { ensureSourceKey } from "../ssh-access/source-key";
import { runTool } from "../tools/status";
import {
  type CliContext,
  type CommandOutput,
  operatorFolder,
} from "../update/cli";
import { exitFailure, exitOk, exitUsage } from "../update/errors";
import {
  type ApplicationsHost,
  applicationsHostPath,
  readApplicationsHost,
} from "./applications-host";
import { applicationsKeys, ensureApplicationsKey } from "./keys";
import {
  type ApplicationState,
  applications,
  commandBytes,
  execute,
  KomodoError,
  logs,
  restart,
  shellLine,
} from "./komodo";
import { openWay, type Way, WayError, type WayFailure } from "./way";

/** `lazurio app`: a Repository Maintainer's work with their own Application in
 * production (root decision 0239, amendment of 2026-12-31). Komodo on the apps
 * host decides every request by the person's live rights on GitHub; this
 * command holds none and grants none. */
export const appHelp = `app list [--json]
  The Applications in production that the person of this Environment maintains
  (role Maintain or Admin in the Application's repository on GitHub): each with
  its state, Docker's own words about it and its image. For the applications
  colleagues share for use see lazurio apps.
app logs <application> [--tail <lines>] [--grep <text>] [--json]
  Its last lines (200 unless --tail says otherwise, at most 5000), or with
  --grep every kept line that holds the text.
app exec <application> [--timeout <seconds>] -- <command> [argument…]
  Runs one command inside the Application, as the Application's own account,
  and prints what it says as it comes; errors come on the same output. The exit
  status is the command's. For a pipe or more commands give them to sh:
  -- sh -c '<script>'. It works with live data and live secrets: change data
  only when the user asked for it, and print no secret. Nothing on the standard
  input reaches it. After --timeout (600) only the waiting ends, the command
  goes on.
app restart <application> [--json]
  Restarts it and waits until it runs again.
app key [--json]
  Makes this Environment's two keys where they are missing and prints the row
  with their public parts. An Organization Admin adds it once to the apps host's
  container_manager.maintainers in the Deployment Repo. The private parts never
  leave this Environment. Being named gives the way there and no right to any
  Application.
Only from the Work Environment of one person on the server where the
Applications run. A right that is taken away on GitHub ends within a minute,
with everything that runs through it. --json prints one document; a refusal is
{schema: "lazurio.app.v1", kind: "blocked", reason, message}. Exit status: 0
done, 1 failure, 2 usage or refused, app exec: the command's own, 124 after its
--timeout, 125 when it did not finish.`;

const synopsis =
  "app list [--json] | app logs <application> [--tail <lines>] [--grep <text>] [--json] | app exec <application> [--timeout <seconds>] -- <command> [argument…] | app restart <application> [--json] | app key [--json]";
export const appSchema = "lazurio.app.v1";
const exitTimeout = 124;
const exitUnfinished = 125;

export type AppContext = CliContext &
  Readonly<{
    /** Where the lines of `app exec` go as they come. */
    print: (line: string) => void;
    /** Tests only: the file Machines writes, the handover and the way. */
    hostPath?: string | undefined;
    machineSource?: MachineContextSource | undefined;
    openWay?:
      | ((host: ApplicationsHost, keyPath: string) => Promise<Way>)
      | undefined;
  }>;

type Locale = "cs" | "en";
type Reason =
  | WayFailure
  | "not-named"
  | "host-unreadable"
  | "no-key"
  | "key-unusable"
  | "not-a-persons-environment"
  | "not-maintained"
  | "command-too-long"
  | "manager-refused"
  | "manager-silent";

const meanings: Readonly<Record<Locale, Record<Reason, string>>> = {
  en: {
    "not-named":
      "This Environment has no way to the Organization's Applications in production yet. An Organization Admin names it once: run lazurio app key and give them the row it prints (skill admin-request).",
    "host-unreadable": `This release does not read ${applicationsHostPath}. Run lazurio update; if that changes nothing, tell the Organization Admin.`,
    "no-key":
      "This Environment has no key for the Applications yet. Run lazurio app key and give the row it prints to an Organization Admin (skill admin-request).",
    "key-unusable":
      "A key of this Environment cannot be used: a file in ~/.ssh or ~/.config/lazurio is missing its other half, belongs to someone else or may be read by others. Nothing was changed.",
    "not-a-persons-environment":
      "Only a Work Environment of one person maintains Applications in production: their rights are that person's. A Team's, an Autonomous and a Personal Environment are not named for it.",
    refused:
      "The apps host does not let this Environment in. Either an Organization Admin has not named its present keys yet (lazurio app key prints them), or the host closed the way for a while because it could not make sure of everybody's rights. Try again in a minute; if it stays so, tell the Organization Admin.",
    unreachable:
      "The apps host does not answer. The Applications may run on all the same. Try again in a minute; if it stays so, tell the Organization Admin.",
    "host-key-changed":
      "Another machine answers than the apps host Lazurio named here. Nothing was sent to it. Tell the Organization Admin; do not go around it.",
    "ssh-failed":
      "The way to the apps host did not open. Tell the Organization Admin if it stays so.",
    "not-maintained":
      "The person of this Environment does not maintain an Application of this name in production. lazurio app list shows theirs. The right is the role Maintain or Admin in the Application's repository on GitHub. A new one shows here only after the apps host has read it from GitHub, so it may be missing for a while: longer while an apply runs there or GitHub does not answer it.",
    "command-too-long": `The command is longer than a terminal takes at once (${commandBytes} bytes). Shorten it, or fetch the script inside the Application.`,
    "manager-refused": "The apps host refused the request.",
    "manager-silent":
      "The apps host opened the way and then did not answer. The Applications may run on all the same. Try again in a minute.",
  },
  cs: {
    "not-named":
      "Toto Prostředí zatím nemá cestu k Aplikacím Organizace v PROD. Admin Organizace ho jednou zapíše: spusť lazurio app key a předej mu řádek, který vypíše (skill admin-request).",
    "host-unreadable": `Tato verze Lazuria nepřečte ${applicationsHostPath}. Spusť lazurio update; když to nepomůže, řekni to Adminovi Organizace.`,
    "no-key":
      "Toto Prostředí ještě nemá klíč k Aplikacím. Spusť lazurio app key a řádek, který vypíše, předej Adminovi Organizace (skill admin-request).",
    "key-unusable":
      "Klíč tohoto Prostředí nejde použít: souboru v ~/.ssh nebo ~/.config/lazurio chybí druhá část, patří někomu jinému, nebo ho mohou číst ostatní. Nic se nezměnilo.",
    "not-a-persons-environment":
      "Aplikace v PROD spravuje jen Pracovní Prostředí jednoho člověka: práva jsou jeho. Týmové, Autonomní ani Osobní Prostředí se k tomu nezapisuje.",
    refused:
      "Server aplikací toto Prostředí nepustil. Buď Admin Organizace ještě nezapsal jeho současné klíče (vypíše je lazurio app key), nebo server cestu na chvíli zavřel, protože nemohl ověřit práva všech. Zkus to za minutu; když to trvá, řekni to Adminovi Organizace.",
    unreachable:
      "Server aplikací neodpovídá. Aplikace přitom mohou běžet dál. Zkus to za minutu; když to trvá, řekni to Adminovi Organizace.",
    "host-key-changed":
      "Odpovídá jiný stroj než server aplikací, který tu Lazurio zapsalo. Nic mu neodešlo. Řekni to Adminovi Organizace a neobcházej to.",
    "ssh-failed":
      "Cesta k serveru aplikací se neotevřela. Když to trvá, řekni to Adminovi Organizace.",
    "not-maintained":
      "Aplikaci s tímto názvem v PROD člověk tohoto Prostředí nespravuje. Jeho Aplikace vypíše lazurio app list. Právo dává role Maintain nebo Admin v repozitáři Aplikace na GitHubu. Nové se tu ukáže, až ho server aplikací přečte z GitHubu, takže může chvíli chybět, déle při nasazování nebo když GitHub serveru neodpovídá.",
    "command-too-long": `Příkaz je delší, než terminál vezme najednou (${commandBytes} bajtů). Zkrať ho, nebo si skript stáhni uvnitř Aplikace.`,
    "manager-refused": "Server aplikací požadavek odmítl.",
    "manager-silent":
      "Server aplikací cestu otevřel, ale pak neodpověděl. Aplikace přitom mohou běžet dál. Zkus to za minutu.",
  },
};

class Refused extends Error {
  constructor(
    readonly reason: Reason,
    readonly said = "",
  ) {
    super(reason);
  }
}

type Wanted =
  | Readonly<{ verb: "list"; json: boolean }>
  | Readonly<{ verb: "key"; json: boolean }>
  | Readonly<{ verb: "restart"; name: string; json: boolean }>
  | Readonly<{
      verb: "logs";
      name: string;
      tail: number;
      grep: string | undefined;
      json: boolean;
    }>
  | Readonly<{
      verb: "exec";
      name: string;
      command: readonly string[];
      seconds: number;
    }>;

const whole = (value: string | undefined, fallback: number, most: number) => {
  if (value === undefined) return fallback;
  const number = /^[1-9]\d{0,5}$/.test(value) ? Number(value) : Number.NaN;
  return number <= most ? number : null;
};

/** What was asked, or null for anything the help does not name. */
function wantedOf(args: readonly string[]): Wanted | null {
  const [verb, ...rest] = args;
  const split = rest.indexOf("--");
  const own = verb === "exec" && split >= 0 ? rest.slice(0, split) : rest;
  const command = verb === "exec" && split >= 0 ? rest.slice(split + 1) : [];
  const options =
    verb === "logs"
      ? { tail: "string", grep: "string", json: "boolean" }
      : verb === "exec"
        ? { timeout: "string" }
        : { json: "boolean" };
  let values: Record<string, string | boolean | undefined>;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: own,
      strict: true,
      allowPositionals: true,
      options: Object.fromEntries(
        Object.entries(options).map(([name, type]) => [
          name,
          { type: type as "string" | "boolean" },
        ]),
      ),
    }));
  } catch {
    return null;
  }
  const json = values.json === true;
  const text = (name: string) => values[name] as string | undefined;
  const [name, ...others] = positionals;
  if (verb === "list" || verb === "key")
    return name === undefined ? { verb, json } : null;
  if (
    name === undefined ||
    others.length > 0 ||
    !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)
  )
    return null;
  switch (verb) {
    case "restart":
      return { verb, name, json };
    case "logs": {
      const tail = whole(text("tail"), 200, 5_000);
      const grep = text("grep");
      return tail === null ||
        grep === "" ||
        (grep !== undefined && text("tail") !== undefined)
        ? null
        : { verb, name, tail, grep, json };
    }
    case "exec": {
      const seconds = whole(text("timeout"), 600, 86_400);
      return seconds === null || command.length === 0
        ? null
        : { verb, name, command, seconds };
    }
    default:
      return null;
  }
}

function homeOf(context: AppContext): string {
  const home = accountHome(context.env);
  if (home === undefined) throw new Refused("key-unusable");
  return home;
}

/** The row an Organization Admin adds, with both keys made here. */
async function keyRow(context: AppContext) {
  const home = homeOf(context);
  const { context: handover, digest } = await readMachineContext(
    context.machineSource ?? productionMachineContextSource,
  ).catch(() => {
    throw new Refused("not-a-persons-environment");
  });
  const machine = machineBinding(handover, digest);
  const assignment =
    machine.owner.kind === "organization"
      ? machine.owner.assignment
      : undefined;
  const person = assignedPerson(assignment);
  if (assignment?.kind !== "operator" || person === null)
    throw new Refused("not-a-persons-environment");
  const way = await ensureSourceKey(
    { home, uid: process.getuid?.() ?? 0 },
    runTool,
  );
  if (way.kind === "blocked" || way.kind === "failed")
    throw new Refused("key-unusable");
  const komodo = await ensureApplicationsKey(home).catch(() => {
    throw new Refused("key-unusable");
  });
  return Object.freeze({
    machine: machine.name,
    github_id: person.githubId,
    ssh_public_key: way.publicKey,
    komodo_public_key: komodo,
  });
}

const listText = (list: readonly ApplicationState[], locale: Locale) =>
  list.length === 0
    ? locale === "cs"
      ? "Člověk tohoto Prostředí teď v PROD nespravuje žádnou Aplikaci. Právo dává role Maintain nebo Admin v repozitáři Aplikace na GitHubu. Nové se tu ukáže, až ho server aplikací přečte z GitHubu, takže může chvíli chybět, déle při nasazování nebo když GitHub serveru neodpovídá."
      : "The person of this Environment maintains no Application in production right now. The right is the role Maintain or Admin in the Application's repository on GitHub. A new one shows here only after the apps host has read it from GitHub, so it may be missing for a while: longer while an apply runs there or GitHub does not answer it."
    : list
        .map(({ name, state, status, services }) =>
          [
            name,
            state,
            status ?? "-",
            services.map(({ image }) => image).join(", "),
          ].join("  "),
        )
        .join("\n");

const document = (kind: string, value: object) =>
  JSON.stringify({ schema: appSchema, kind, ...value }, null, 2);

export async function runAppCommand(
  args: readonly string[],
  context: AppContext,
): Promise<CommandOutput> {
  const wanted = wantedOf(args);
  if (wanted === null)
    return { code: exitUsage, stderr: `Usage: lazurio ${synopsis}` };
  const json = "json" in wanted && wanted.json;
  const locale = await localeOf(context);
  let way: Way | undefined;
  try {
    if (wanted.verb === "key") {
      const row = await keyRow(context);
      const named = (await readApplicationsHost(context.hostPath)) !== "absent";
      return json
        ? { code: exitOk, stdout: document("application-keys", { row, named }) }
        : {
            code: exitOk,
            stdout: JSON.stringify(row, null, 2),
            stderr: keyNote(locale, named),
          };
    }
    const host = await readApplicationsHost(context.hostPath);
    if (host === "absent") throw new Refused("not-named");
    if (host === "invalid") throw new Refused("host-unreadable");
    const home = homeOf(context);
    const keys = await applicationsKeys(home).catch(() => {
      throw new Refused("key-unusable");
    });
    if (keys === null) throw new Refused("no-key");
    const command = wanted.verb === "exec" ? shellLine(wanted.command) : "";
    if (Buffer.byteLength(command) > commandBytes)
      throw new Refused("command-too-long");
    const keyPath = join(home, environmentKeyPath.slice("~/".length));
    way = await (
      context.openWay ?? ((to, key) => openWay(to, key, context.env))
    )(host, keyPath);
    const call = { socket: way.socket, address: host.komodo, keys };
    const list = await applications(call);
    if (wanted.verb === "list")
      return {
        code: exitOk,
        stdout: json
          ? document("applications", { applications: list })
          : listText(list, locale),
      };
    const application = list.find(({ name }) => name === wanted.name);
    if (application === undefined) throw new Refused("not-maintained");
    if (wanted.verb === "logs") {
      const log = await logs(call, wanted.name, wanted);
      if (!log.success)
        throw new Refused("manager-refused", log.stderr || log.stdout);
      const text = [log.stdout, log.stderr]
        .map((part) => part.trimEnd())
        .filter((part) => part !== "")
        .join("\n");
      return {
        code: exitOk,
        stdout: json
          ? document("application-logs", {
              application: wanted.name,
              log: text,
            })
          : text,
      };
    }
    if (wanted.verb === "restart") {
      const { success, said } = await restart(call, wanted.name);
      if (!success) throw new Refused("manager-refused", said);
      const after = (await applications(call)).find(
        ({ name }) => name === wanted.name,
      );
      return {
        code: exitOk,
        stdout: json
          ? document("application-restarted", { application: after ?? null })
          : listText(after === undefined ? [] : [after], locale),
      };
    }
    const service = application.services[0]?.service;
    if (service === undefined) throw new Refused("not-maintained");
    const signal = AbortSignal.timeout(wanted.seconds * 1_000);
    try {
      const code = await execute(
        call,
        { name: wanted.name, service },
        command,
        context.print,
        signal,
      );
      return code === null
        ? { code: exitUnfinished, stderr: unfinished[locale] }
        : { code };
    } catch (error) {
      if (!signal.aborted) throw error;
      return { code: exitTimeout, stderr: waited[locale] };
    }
  } catch (error) {
    const refusal =
      error instanceof Refused
        ? error
        : error instanceof WayError
          ? new Refused(error.reason)
          : error instanceof KomodoError
            ? new Refused(
                error.status === 0 ? "manager-silent" : "manager-refused",
                error.status === 0 ? "" : error.message,
              )
            : null;
    if (refusal === null)
      return { code: exitFailure, stderr: "Application command failed" };
    const message = [meanings[locale][refusal.reason], refusal.said.trim()]
      .filter((part) => part !== "")
      .join(" ");
    return {
      code: exitUsage,
      ...(json
        ? {
            stdout: document("blocked", { reason: refusal.reason, message }),
          }
        : { stderr: `Application (${refusal.reason}): ${message}` }),
    };
  } finally {
    await way?.close();
  }
}

const unfinished: Readonly<Record<Locale, string>> = {
  en: "The command ended without its exit status: the Application restarted, or the right to it ended.",
  cs: "Příkaz skončil bez výsledku: Aplikace se restartovala, nebo skončilo právo k ní.",
};
const waited: Readonly<Record<Locale, string>> = {
  en: "The waiting ended, the command goes on inside the Application until it finishes or the Application restarts.",
  cs: "Čekání skončilo, příkaz uvnitř Aplikace běží dál, dokud nedoběhne nebo se Aplikace nerestartuje.",
};
const keyNote = (locale: Locale, named: boolean) =>
  locale === "cs"
    ? named
      ? "Prostředí už cestu k serveru aplikací má. Řádek předej Adminovi Organizace jen tehdy, když se liší od zapsaného."
      : "Řádek předej Adminovi Organizace (skill admin-request): přidá ho k serveru aplikací v repozitáři nasazení. Obsahuje jen veřejné části klíčů."
    : named
      ? "This Environment has its way to the apps host. Give the row to an Organization Admin only when it differs from the one there."
      : "Give the row to an Organization Admin (skill admin-request): they add it to the apps host in the Deployment Repo. It holds only the public parts of the keys.";

async function localeOf(context: AppContext): Promise<Locale> {
  try {
    const folder = await operatorFolder(context);
    if (folder === undefined) return "en";
    const state = await readStartState(folder, { locked: false });
    return state.preferences.profile.locale;
  } catch {
    return "en";
  }
}
