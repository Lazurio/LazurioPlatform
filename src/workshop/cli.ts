import { lstat, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gitEnvironmentOf } from "../content/git";
import { accountHome } from "../files/documents";
import { folderOrganizationSettings } from "../folder/state";
import { readStartState } from "../launchpad/start-check";
import {
  type WorkshopCleanUp,
  workshopCleanUpOf,
} from "../organization-settings/governance";
import { columns } from "../organizations/cli";
import { runTool, type ToolRunner } from "../tools/status";
import {
  type CliContext,
  type CommandOutput,
  operatorFolder,
} from "../update/cli";
import { exitFailure, exitOk, exitUsage } from "../update/errors";
import { type Chat, openChat } from "./chat";
import {
  type Cleaned,
  type CleanResult,
  cleaned,
  cleanWorkshop,
} from "./clean";
import { type CreateRefusal, createCopy, openWorkshop } from "./create";
import type { WorkshopRun } from "./git";
import { lookAround, type Measured, measureAll } from "./measure";
import { defaultIdleDays, isTaskName, type KeepReason } from "./model";
import { githubMergedHeads } from "./scan";

/** `lazurio workshop` (decision 0242, F77): a working copy for a task, what
 * the clean-up would do, and the clean-up itself, which nothing starts yet. */
export const workshopHelp = `workshop create <checkout> --task <name> [--branch <branch>] [--folder <absolute Folder>] [--json]
  A working copy of a repository for one task, in the workshop of the Folder:
  workshop/<task>/<repository>, a Git worktree of the primary checkout
  <checkout>. The branch is agent/<task> unless --branch names another. A
  branch that is on GitHub is continued from there, also after its copy was
  deleted; otherwise it starts from the repository's default branch. Commits
  GitHub does not have are never moved or reset. Asked again, it answers the
  copy that is there.
workshop status [--existing] [--days <n>] [--folder <absolute Folder>] [--json]
  What lies in the workshop and what a clean-up would delete, after how many
  days without a change (${defaultIdleDays} unless the Organization's settings or --days say
  otherwise), what would be lost and why the rest stays. It says so when the
  Organization turned the clean-up off, and measures all the same. Read only:
  nothing is deleted. It ends with what the clean-up deleted lately.
  --existing measures the worktrees in the
  .worktrees/ folders of the Organizations instead; the clean-up will never
  touch those. It asks GitHub for merged pull requests, and the Chat (T3
  Code) whether a Chat that asked for a copy is running and what its
  scheduled tasks name. The older worktrees do not record their Chat.
workshop clean [--folder <absolute Folder>] [--json]
  Deletes in the workshop what status says would go, for good and with no copy
  kept, after it asked everything once more right before each deletion. The
  period and whether it may run at all are the Organization's; there is no way
  to force a task out. Nothing starts it on its own yet.
  Exit status: 0 done, 2 refused or usage, 1 failure.`;

const synopsis = `lazurio workshop create <checkout> --task <name> [--branch <branch>] [--folder <absolute Folder>] [--json]
       lazurio workshop status [--existing] [--days <n>] [--folder <absolute Folder>] [--json]
       lazurio workshop clean [--folder <absolute Folder>] [--json]`;

export type WorkshopContext = CliContext & Readonly<{ cwd: string }>;

type Locale = "cs" | "en";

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

const refusals: Readonly<Record<Locale, Record<CreateRefusal, string>>> = {
  en: {
    "task-invalid":
      "The task's name may hold letters without accents, digits, dots, dashes and underscores.",
    "branch-invalid": "This is not a usable branch name.",
    "not-primary-checkout":
      "The path is not the top of a repository's primary checkout. Give the folder of the repository itself, not a folder inside it or another worktree.",
    "outside-folder": "The repository does not lie in this Folder.",
    "workshop-not-ours":
      "The Folder holds something named workshop that Lazurio did not create. It stays as it is; move it elsewhere and run the command again.",
    "place-taken":
      "Something else already lies at this place in the workshop. Choose another task name or branch.",
    "remote-unavailable":
      "GitHub did not answer, so the copy could start from an old state. Nothing was created.",
    "workshop-busy":
      "The clean-up or another copy holds the workshop. Run the command again.",
    "git-failed": "Git refused to create the copy.",
  },
  cs: {
    "task-invalid":
      "Název úkolu smí mít písmena bez diakritiky, číslice, tečky, pomlčky a podtržítka.",
    "branch-invalid": "Toto není použitelný název větve.",
    "not-primary-checkout":
      "Cesta není kořen primární kopie repozitáře. Zadej složku samotného repozitáře, ne složku v něm ani jiný worktree.",
    "outside-folder": "Repozitář neleží v tomto Folderu.",
    "workshop-not-ours":
      "Ve Folderu leží něco s názvem workshop, co nezaložilo Lazurio. Zůstává to beze změny; přesuň to jinam a spusť příkaz znovu.",
    "place-taken":
      "Na tomto místě v dílně už leží něco jiného. Zvol jiný název úkolu nebo větev.",
    "remote-unavailable":
      "GitHub neodpověděl, takže by kopie mohla vyjít ze starého stavu. Nic nevzniklo.",
    "workshop-busy":
      "Dílnu právě drží úklid nebo jiná kopie. Spusť příkaz znovu.",
    "git-failed": "Git odmítl kopii vytvořit.",
  },
};

const words = {
  en: {
    reasons: {
      mounted: "another drive is mounted inside",
      unread: "something could not be read",
      "git-unknown": "Git did not answer",
      chat: "its Chat is running",
      "chat-unknown": "its Chat could not be asked",
      process: "a process uses it",
      reference: "a service or timer refers to it",
      "reference-unknown":
        "services, the crontab or the Chat's tasks could not be read",
      locked: "locked in Git",
      documents: "documents that belong in the storage",
      recent: "changed recently",
    },
    merged: "merged",
    idle: "no change",
    keep: "keep",
    delete: "would delete",
    empty: "The workshop is empty.",
    total: (count: number, all: number, size: string) =>
      `Would delete ${count} of ${all}, ${size}.`,
    lost: (tasks: number) =>
      `Work that is nowhere else would be lost in ${tasks}.`,
    footer: "Read only; nothing was deleted.",
    off: "The Organization turned the clean-up off: nothing is deleted.",
    set: (days: number) =>
      `The Organization set the clean-up to ${days} days without a change.`,
    existing:
      "These worktrees do not record their Chat, so a running one is not checked.",
    unread: "Processes that could not be read",
    last: "Deleted by the clean-up (UTC):",
    busy: "Another clean-up is running.",
    deleted: (count: number, size: string) =>
      `Deleted ${count}, freed ${size}.`,
    spared: "Stays, something changed at the last look",
    unfinished: "Not wholly deleted yet, the next clean-up goes on",
    lose: "lost",
  },
  cs: {
    reasons: {
      mounted: "je v něm připojený jiný disk",
      unread: "něco nešlo přečíst",
      "git-unknown": "Git neodpověděl",
      chat: "jeho Chat běží",
      "chat-unknown": "jeho Chatu se nešlo zeptat",
      process: "používá ho proces",
      reference: "odkazuje na něj služba nebo časovač",
      "reference-unknown": "nešlo přečíst služby, crontab nebo úlohy Chatu",
      locked: "zamčené v Gitu",
      documents: "dokumenty, které patří do úložiště",
      recent: "nedávná změna",
    },
    merged: "sloučené",
    idle: "beze změny",
    keep: "zůstává",
    delete: "smazalo by se",
    empty: "Dílna je prázdná.",
    total: (count: number, all: number, size: string) =>
      `Smazalo by se ${count} z ${all}, ${size}.`,
    lost: (tasks: number) =>
      `Práce, která jinde není, by zmizela v tolika úkolech: ${tasks}.`,
    footer: "Jen čtení; nic se nesmazalo.",
    off: "Organizace úklid vypnula: nic se nemaže.",
    set: (days: number) =>
      `Organizace nastavila úklid po tolika dnech beze změny: ${days}.`,
    existing:
      "Tyto worktrees nemají zapsaný svůj Chat, takže se neověřuje, jestli běží.",
    unread: "Procesy, které nešlo přečíst",
    last: "Smazal úklid (čas UTC):",
    busy: "Právě běží jiný úklid.",
    deleted: (count: number, size: string) =>
      `Smazáno ${count}, uvolněno ${size}.`,
    spared: "Zůstává, při poslední kontrole se něco změnilo",
    unfinished: "Ještě není smazáno celé, příští úklid pokračuje",
    lose: "ztratilo by se",
  },
} as const satisfies Record<
  Locale,
  { reasons: Record<KeepReason, string> } & Record<string, unknown>
>;

const size = (bytes: number) =>
  bytes >= 2 ** 30
    ? `${(bytes / 2 ** 30).toFixed(1)} GiB`
    : `${Math.round(bytes / 2 ** 20)} MiB`;

const directoriesIn = async (path: string): Promise<string[]> => {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
};

/** Worktrees made before the workshop. They lie at different depths:
 * `.worktrees/<name>`, `.worktrees/<repository>/<name>` or one folder deeper,
 * so each is found by its own `.git`. */
async function existingWorktrees(folder: string) {
  const found: { name: string; path: string }[] = [];
  const organizations = join(folder, "organizations");
  const look = async (path: string, name: string, depth: number) => {
    const isCheckout = await lstat(join(path, ".git")).then(
      () => true,
      () => false,
    );
    if (isCheckout) found.push({ name, path });
    else if (depth < 4)
      for (const inside of await directoriesIn(path))
        await look(join(path, inside), join(name, inside), depth + 1);
  };
  for (const organization of await directoriesIn(organizations))
    await look(
      join(organizations, organization, ".worktrees"),
      organization,
      0,
    );
  return found;
}

const isLosing = ({ verdict }: Measured) =>
  verdict.kind === "would-delete" &&
  Object.values(verdict.lost).some((count) => count > 0);

const lostText = ({
  changed,
  ignored,
  unpushed,
  looseFiles,
}: Cleaned["lost"]) =>
  [
    ["changed", changed],
    ["ignored", ignored],
    ["unpushed", unpushed],
    ["files", looseFiles],
  ]
    .filter(([, count]) => count !== 0)
    .map(([what, count]) => `${what}=${count}`)
    .join(" ");

function cleanedRow(one: Cleaned, locale: Locale): string[] {
  const text = words[locale];
  const lost = lostText(one.lost);
  return [
    one.at.slice(0, 16).replace("T", " "),
    one.task,
    size(one.bytes),
    `${text[one.why]}${lost === "" ? "" : `; ${text.lose}: ${lost}`}`,
  ];
}

function cleanText(result: CleanResult, locale: Locale): string {
  const text = words[locale];
  if (result.state !== "done") return text[result.state];
  return [
    ...columns(result.deleted.map((one) => cleanedRow(one, locale))),
    text.deleted(
      result.deleted.length,
      size(result.deleted.reduce((total, one) => total + one.bytes, 0)),
    ),
    ...(result.spared.length === 0
      ? []
      : [`${text.spared}: ${result.spared.join(", ")}.`]),
    ...(result.unfinished.length === 0
      ? []
      : [`${text.unfinished}: ${result.unfinished.join(", ")}.`]),
  ].join("\n");
}

function statusText({
  tasks,
  unread,
  now,
  locale,
  existing,
  cleanUp,
  last,
}: Readonly<{
  tasks: readonly Measured[];
  unread: readonly string[];
  now: number;
  locale: Locale;
  existing: boolean;
  cleanUp: WorkshopCleanUp;
  last: Awaited<ReturnType<typeof cleaned>>;
}>): string {
  const text = words[locale];
  const rows = tasks.map(({ name, facts, verdict }) => {
    const age = `${Math.max(0, Math.floor((now - facts.lastChange) / 86_400_000))} d`;
    if (verdict.kind === "keep")
      return [
        text.keep,
        name,
        size(facts.bytes),
        age,
        verdict.reasons.map((reason) => text.reasons[reason]).join(", "),
      ];
    const lost = lostText(verdict.lost);
    return [
      text.delete,
      name,
      size(facts.bytes),
      age,
      `${text[verdict.why]}${lost === "" ? "" : `; ${text.lose}: ${lost}`}`,
    ];
  });
  const gone = tasks.filter((one) => one.verdict.kind === "would-delete");
  const losing = gone.filter(isLosing).length;
  return [
    ...(rows.length === 0 ? [text.empty] : columns(rows)),
    "",
    text.total(
      gone.length,
      tasks.length,
      size(gone.reduce((total, one) => total + one.facts.bytes, 0)),
    ),
    ...(losing === 0 ? [] : [text.lost(losing)]),
    ...(unread.length === 0 ? [] : [`${text.unread}: ${unread.join(", ")}.`]),
    ...(existing ? [text.existing] : []),
    // The worktrees of --existing are never cleaned, whatever is set.
    ...(existing
      ? []
      : !cleanUp.on
        ? [text.off]
        : cleanUp.organization.includes("idleDays")
          ? [text.set(cleanUp.idleDays)]
          : []),
    ...(existing || last.unfinished.length === 0
      ? []
      : [`${text.unfinished}: ${last.unfinished.join(", ")}.`]),
    ...(existing || last.deleted.length === 0
      ? []
      : [
          "",
          text.last,
          ...columns(
            last.deleted.slice(0, 10).map((one) => cleanedRow(one, locale)),
          ),
        ]),
    text.footer,
  ].join("\n");
}

export async function runWorkshopCommand(
  args: readonly string[],
  context: WorkshopContext,
  seams: Readonly<{
    now?: number;
    proc?: string;
    run?: ToolRunner;
    chat?: Chat;
  }> = {},
): Promise<CommandOutput> {
  const usage = { code: exitUsage, stderr: `Usage: ${synopsis}` };
  let parsed: ReturnType<typeof parse>;
  function parse() {
    return parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        folder: { type: "string" },
        task: { type: "string" },
        branch: { type: "string" },
        existing: { type: "boolean" },
        days: { type: "string" },
      },
    });
  }
  try {
    parsed = parse();
  } catch {
    return usage;
  }
  const { values, positionals } = parsed;
  const [verb, target] = positionals;
  const creates = verb === "create";
  const cleans = verb === "clean";
  const asked = values.days === undefined ? undefined : Number(values.days);
  if (
    (creates
      ? positionals.length !== 2 ||
        values.task === undefined ||
        values.existing !== undefined ||
        values.days !== undefined
      : (verb !== "status" && !cleans) ||
        (cleans &&
          (values.existing !== undefined || values.days !== undefined)) ||
        positionals.length !== 1 ||
        values.task !== undefined ||
        values.branch !== undefined) ||
    (asked !== undefined &&
      (!Number.isInteger(asked) || asked < 1 || asked > 3650)) ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    return usage;
  const json = values.json === true;
  try {
    const found = values.folder ?? (await operatorFolder(context));
    if (found === undefined)
      return {
        code: exitUsage,
        stderr:
          "Workshop refused: no Lazurio Folder here; name it with --folder.",
      };
    const state = await readStartState(found, { locked: false });
    const locale: Locale = state?.preferences.profile.locale ?? "en";
    const folder = await realpath(found);
    const home = accountHome(context.env);
    if (home === undefined) throw new Error("No home");
    const env = gitEnvironmentOf(context.env);
    for (const name of passedOn) {
      const value = context.env[name];
      if (value !== undefined) env[name] = value;
    }
    const host: WorkshopRun = { run: seams.run ?? runTool, env };
    if (creates) {
      const result = await createCopy(host, {
        folder,
        checkout: resolve(context.cwd, target as string),
        task: values.task as string,
        branch: values.branch,
        thread: context.env.T3CODE_THREAD_ID,
      });
      if (json)
        return {
          code: result.kind === "blocked" ? exitUsage : exitOk,
          stdout: JSON.stringify(result),
        };
      if (result.kind === "blocked")
        return {
          code: exitUsage,
          stderr: `Workshop refused (${result.reason}): ${refusals[locale][result.reason]}${result.detail === undefined ? "" : `\n${result.detail}`}`,
        };
      return {
        code: exitOk,
        stdout: result.path,
        stderr: `${result.branch} (${result.from})`,
      };
    }
    const cleanUp = workshopCleanUpOf(
      state.preferences.preset.name,
      folderOrganizationSettings(state.preferences),
    );
    const workshop = await openWorkshop(folder);
    const mergedHeads = githubMergedHeads(host);
    // A new Chat each time: it remembers what a thread answered.
    const look = async () =>
      lookAround({
        host,
        home,
        chat: seams.chat ?? (await openChat(host, home)),
        mergedHeads,
        existing: values.existing === true,
        proc: seams.proc,
      });
    const now = () => seams.now ?? Date.now();
    if (cleans) {
      const none = {
        kind: "workshop-clean",
        deleted: [],
        spared: [],
        unfinished: [],
      } as const;
      const result: CleanResult = !cleanUp.on
        ? { ...none, state: "off" }
        : workshop === null
          ? { ...none, state: "done" }
          : await cleanWorkshop({
              host,
              workshop,
              look,
              proc: seams.proc,
              idleDays: cleanUp.idleDays,
              now,
            });
      return {
        code: result.state === "busy" ? exitUsage : exitOk,
        stdout: json ? JSON.stringify(result) : cleanText(result, locale),
      };
    }
    const days = asked ?? cleanUp.idleDays;
    const places =
      values.existing === true
        ? await existingWorktrees(folder)
        : workshop === null
          ? []
          : (await directoriesIn(workshop))
              .filter(isTaskName)
              .map((name) => ({ name, path: join(workshop, name) }));
    const around = await look();
    const tasks = await measureAll(places, around, now(), days);
    const last =
      workshop === null
        ? { deleted: [], unfinished: [] }
        : await cleaned(workshop);
    return {
      code: exitOk,
      stdout: json
        ? JSON.stringify({
            kind: "workshop-status",
            deletes: false,
            existing: values.existing === true,
            idleDays: days,
            cleanUp,
            processesUnread: around.processesUnread,
            referencesUnread: [
              ...around.starts.unread,
              ...(around.chatTasks === null ? ["chat-tasks"] : []),
            ],
            notChecked: values.existing === true ? ["running-chats"] : [],
            tasks,
            cleaned: last.deleted,
            unfinished: last.unfinished,
          })
        : statusText({
            tasks,
            unread: around.processesUnread,
            now: now(),
            locale,
            existing: values.existing === true,
            // `--days` asked about another period than the one that is set.
            cleanUp:
              asked === undefined ? cleanUp : { ...cleanUp, organization: [] },
            last,
          }),
    };
  } catch {
    // Nothing else is printed: it could quote a private path.
    return { code: exitFailure, stderr: "Workshop failed" };
  }
}
