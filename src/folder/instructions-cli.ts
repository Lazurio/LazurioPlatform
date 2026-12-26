import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FolderAdoptionError } from "./handover-layout";
import { readFolderOwnInstructions } from "./inspect-own-instructions";
import { FolderOperationBusyError } from "./lock";
import {
  type InstructionRole,
  instructionRoles,
  isInstructionRole,
  joinedInstructions,
  maxOwnInstructionsBytes,
  type OwnInstructionsProblem,
  ownInstructionsNotice,
  ownInstructionsProblem,
} from "./own-instructions";
import { updateOwnInstructions } from "./update-profile";

/** `lazurio folder instructions`: the terminal surface of the person's own
 * instructions for agents (root decision 0233, decision F14's addendum of
 * 2026-11-06). An agent uses it on the person's word, or on its own with a
 * notice and an undo (0233's addendum of 2026-12-06). */
export const folderInstructionsHelp = `folder instructions show [--for chat|buddy] [--folder <absolute Folder>] [--json]
  The user's own instructions for agents in this Environment's Folder: the
  text (or that there is none), its size in UTF-8 bytes and the bound (${maxOwnInstructionsBytes}),
  the Folder's revision and whether this Environment has own instructions at
  all. The user's own computer, a Personal Environment and a Work Environment
  assigned to one person have them; a Team Environment, an Environment with
  automations and a public Environment have none. Read-only.
  Without --for every command speaks about the shared text, which every agent
  gets. --for chat is the text only for the threads of Lazurio Chat, the
  agents who work for the user in the Lazurio Folder; --for buddy the text
  only for Buddy, the user's partner, who works in his own Folder. Each
  AGENTS.md holds the shared text and the text of its own role, never that of
  the other. A text for one role can be saved where Buddy has his Folder; the
  shared text and a role's text together take the ${maxOwnInstructionsBytes} bytes.
folder instructions add <line> [--for chat|buddy] [--on-users-word] [--folder <absolute Folder>] [--expected-revision <n>] [--json]
  Appends one line to the own instructions (after -- when it starts with a
  dash). On the user's word, or on the agent's own with a notice and an
  undo (manual/working-here.md, The user's own instructions). A line that
  left any of the texts before (undone, deleted or rewritten) is refused as
  line-undone, so an agent does not save it again on its own; with
  --on-users-word, only when the user asked for that line, it is saved.
  A line the user writes back by set or in Settings leaves that list; show
  --json lists such lines as "undone" when there are any.
folder instructions set (--file <path> [--exact] | --text <text>) [--for chat|buddy] [--folder <absolute Folder>] [--expected-revision <n>] [--json]
  Replaces the whole text; a file is UTF-8 and its final line end is not part
  of the text. With --exact the file is the text byte for byte, its final
  line end included: the way to restore a text saved from the "text" field
  of show --json, whatever it ends with.
folder instructions clear [--for chat|buddy] [--folder <absolute Folder>] [--expected-revision <n>] [--json]
  Removes the own instructions: the shared text, or with --for that role's.
  The text is plain: no control characters but tab and line ends, at most
  ${maxOwnInstructionsBytes} UTF-8 bytes. The Folder renders it in AGENTS.md right after the
  communication voice, through the profile transaction (recovery:
  profile-resume), so a change is a new rendering and never drift. Own
  instructions say how agents work with the user and grant nothing; Lazurio's
  rules and the Organization's win. Together with a custom communication
  voice they share one budget in AGENTS.md (person-text-too-large names the
  sizes). The command reads the Folder's revision itself;
  --expected-revision refuses when the Folder is at another one. Without
  --folder, the Environment's own Folder. In a Work Environment every answer
  of a change says that the instructions belong to the Organization with the
  Environment and that its Admins may read them ("notice" in --json): say it
  to the user before the first saved line.
folder instructions message-approval [on|off] [--folder <absolute Folder>] [--json]
  Whether agents show the user a message to people and wait for approval
  before they send it: on, unless the user turned it off in Settings. Read
  only: with on or off nothing changes and the answer is the address of
  Settings (settings-only), where the user decides it themselves. Turned off
  is a standing consent to messages alone, and AGENTS.md says it.
  Exit status: 0 read, saved or unchanged, 2 blocked or usage, 1 failure.`;

const usage =
  "Usage: folder instructions show [--for chat|buddy] [--folder <Folder>] [--json] | folder instructions add <line> [--for chat|buddy] [--on-users-word] [--folder <Folder>] [--expected-revision <n>] [--json] | folder instructions set (--file <path> [--exact] | --text <text>) [--for chat|buddy] [--folder <Folder>] [--expected-revision <n>] [--json] | folder instructions clear [--for chat|buddy] [--folder <Folder>] [--expected-revision <n>] [--json] | folder instructions message-approval [on|off] [--folder <Folder>] [--json]";

export type FolderInstructionsOutput = Readonly<{
  code: number;
  stdout?: string;
  stderr?: string;
}>;

export type FolderInstructionsContext = Readonly<{
  /** The Folder a command without --folder speaks about: the Environment's
   * own, found as `lazurio integrations` finds it (`operatorFolder`).
   * Absent or undefined, none: the command asks for --folder. */
  defaultFolder?: (() => Promise<string | undefined>) | undefined;
}>;

type Locale = "cs" | "en";
type Words = Readonly<Record<Locale, string>>;
type Command = "add" | "set" | "clear";
// The file of `set --file` is read whole; anything this large is not own
// instructions, whatever it holds.
const maxFileBytes = 64 * 1024;

const none: Words = {
  cs: "Toto Prostředí vlastní pokyny uživatele nemá: mají je jen vlastní počítač uživatele, Osobní Prostředí a Pracovní Prostředí přiřazené jednomu člověku.",
  en: "This Environment has no own instructions of a user: only the user's own computer, a Personal Environment and a Work Environment assigned to one person have them.",
};

// Whom a text is for, as a sentence of the answers names it.
const roleNames: Readonly<Record<InstructionRole, Words>> = {
  chat: { cs: "vlákna Lazurio Chatu", en: "Lazurio Chat threads" },
  buddy: { cs: "Buddyho", en: "Buddy" },
};
const noRoles: Words = {
  cs: "Zvláštní pokyny jen pro Buddyho nebo jen pro vlákna Lazurio Chatu tu nejsou, protože Buddy v tomto Prostředí nemá vlastní složku. Společné pokyny uložíš bez --for.",
  en: "There are no separate instructions only for Buddy or only for Lazurio Chat threads here, because Buddy has no folder of his own in this Environment. Without --for you save the shared instructions.",
};

const invalid: Readonly<
  Record<OwnInstructionsProblem | "not-one-line", Words>
> = {
  "not-text": {
    cs: "text se nepodařilo přečíst jako UTF-8",
    en: "the text could not be read as UTF-8",
  },
  blank: {
    cs: "text je prázdný; vlastní pokyny odstraní `lazurio folder instructions clear`",
    en: "the text is empty; `lazurio folder instructions clear` removes the own instructions",
  },
  "not-plain-text": {
    cs: "vlastní pokyny jsou prostý text bez řídicích znaků (kromě tabulátoru a konce řádku)",
    en: "own instructions are plain text without control characters (other than tab and line ends)",
  },
  "too-long": {
    cs: "text má {bytes} bajtů a vlastní pokyny smí mít nejvýš {maxBytes}",
    en: "the text takes {bytes} bytes and own instructions may take {maxBytes} at most",
  },
  "not-one-line": {
    cs: "`add` přidává jeden neprázdný řádek; víc řádků uloží `lazurio folder instructions set`",
    en: "`add` appends one line that is not empty; `lazurio folder instructions set` saves several",
  },
};

// A blocked reason in one clear sentence; any other is named as it is.
const blocked: Readonly<Record<string, Words>> = {
  "own-instructions-unavailable": none,
  "role-instructions-unavailable": noRoles,
  "role-instructions-too-large": {
    cs: "Společné pokyny a pokyny jen pro {roleName} mají dohromady {bytes} bajtů a smí mít nejvýš {maxBytes}. Jeden z těch textů musí být kratší.",
    en: "The shared instructions and those only for {roleName} take {bytes} bytes together and may take {maxBytes} at most. One of the two texts has to be shorter.",
  },
  "person-text-too-large": {
    cs: "Vlastní pokyny se nevejdou vedle tónu komunikace: tón má {voiceBytes} bajtů a oddíl vlastních pokynů {instructionsBytes}, dohromady smí mít nejvýš {maxBytes}. Kratší musí být pokyny, nebo vlastní tón.",
    en: "The own instructions do not fit next to the communication voice: the voice takes {voiceBytes} bytes and the section of own instructions {instructionsBytes}, and together they may take {maxBytes} at most. Either the instructions or the custom voice has to be shorter.",
  },
  "voice-context-too-large": {
    cs: "S tímto textem by `AGENTS.md` přesáhl 32 KiB, které harness načte.",
    en: "With this text `AGENTS.md` would exceed the 32 KiB a harness loads.",
  },
  "stale-revision": {
    cs: "Folder se mezitím změnil; stejný příkaz stačí spustit znovu.",
    en: "The Folder changed meanwhile; running the same command again is enough.",
  },
  "folder-busy": {
    cs: "S Folderem právě pracuje jiná operace Lazuria; stejný příkaz stačí za chvíli spustit znovu.",
    en: "Another Lazurio operation holds this Folder; running the same command again in a moment is enough.",
  },
};

// The approval of messages to people, as `message-approval` and `show` say it.
const approvalStates: Readonly<Record<"on" | "off" | "held", Words>> = {
  on: {
    cs: "Schvalování zpráv lidem je zapnuté: agent uživateli ukáže přesné znění a odešle ho až po schválení.",
    en: "The approval of messages to people is on: an agent shows the user the exact wording and sends it only once approved.",
  },
  off: {
    cs: "Schvalování zpráv lidem uživatel v Nastavení vypnul: agenti je smějí odesílat bez schválení. Na nic jiného to souhlas není.",
    en: "The user turned the approval of messages to people off in Settings: agents may send them without approval. It is consent to nothing else.",
  },
  held: {
    cs: "Uživatel schvalování zpráv lidem v Nastavení vypnul, ale teď to neplatí: jeho text se nevejde do instrukcí, proto agent dál ukazuje znění a čeká na schválení. Platit to začne, až vlastní pokyny, tón nebo poznámky k nástrojům zkrátí.",
    en: "The user turned the approval of messages to people off in Settings, but it does not hold now: their text does not fit into the instructions, so an agent still shows the wording and waits for approval. It will hold once they shorten their own instructions, the voice or the tool notes.",
  },
};
const approvalInSettings: Words = {
  cs: "Nezměněno: schvalování zpráv lidem mění jen uživatel sám v Nastavení → Komunikace agentů{link}. Pošli mu odkaz a sám ho neměň.",
  en: "Not changed: only the user changes the approval of messages to people, in Settings → Komunikace agentů{link}. Send them the link and do not change it yourself.",
};

const fill = (text: string, values: Readonly<Record<string, unknown>>) =>
  text.replace(/\{([a-zA-Z]+)\}/g, (_, key: string) => String(values[key]));

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

function usageError(message?: string): FolderInstructionsOutput {
  return {
    code: 2,
    stderr: `${message === undefined ? "" : `${message}\n`}${usage}\n${folderInstructionsHelp}`,
  };
}

type Options = {
  folder?: string | undefined;
  for?: string | undefined;
  json?: boolean | undefined;
  file?: string | undefined;
  exact?: boolean | undefined;
  "on-users-word"?: boolean | undefined;
  text?: string | undefined;
  "expected-revision"?: string | undefined;
};

export async function runFolderInstructionsCommand(
  args: readonly string[],
  context: FolderInstructionsContext = {},
): Promise<FolderInstructionsOutput> {
  let values: Options;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: [...args],
      strict: true,
      tokens: true,
      allowPositionals: true,
      options: {
        folder: { type: "string" },
        for: { type: "string" },
        json: { type: "boolean" },
        file: { type: "string" },
        exact: { type: "boolean" },
        "on-users-word": { type: "boolean" },
        text: { type: "string" },
        "expected-revision": { type: "string" },
      },
    });
    ({ values, positionals } = parsed);
    const supplied = new Set<string>();
    for (const token of parsed.tokens) {
      if (token.kind !== "option") continue;
      if (supplied.has(token.name)) throw new Error("Duplicate command option");
      supplied.add(token.name);
    }
  } catch (error) {
    return usageError(error instanceof Error ? error.message : String(error));
  }
  const [group, command, ...rest] = positionals;
  const expected = values["expected-revision"];
  const role = values.for;
  if (
    group !== "instructions" ||
    (command !== "show" &&
      command !== "add" &&
      command !== "set" &&
      command !== "clear" &&
      command !== "message-approval") ||
    (command === "message-approval"
      ? rest.length > 1 ||
        (rest[0] !== undefined && rest[0] !== "on" && rest[0] !== "off") ||
        role !== undefined
      : rest.length !== (command === "add" ? 1 : 0)) ||
    // Options of one command only.
    ((values.file !== undefined || values.text !== undefined) &&
      command !== "set") ||
    (command === "set" &&
      (values.file === undefined) === (values.text === undefined)) ||
    (role !== undefined && !isInstructionRole(role)) ||
    // --on-users-word belongs to add only.
    (values["on-users-word"] === true && command !== "add") ||
    // --exact says how a file is read: with --file only.
    (values.exact === true && values.file === undefined) ||
    (expected !== undefined &&
      (command === "show" ||
        command === "message-approval" ||
        !/^[1-9][0-9]*$/.test(expected) ||
        !Number.isSafeInteger(Number(expected)))) ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    return usageError();
  const json = values.json === true;
  const folder = values.folder ?? (await context.defaultFolder?.());
  if (folder === undefined)
    return {
      code: 2,
      stdout: json
        ? JSON.stringify({ kind: "blocked", reason: "folder-unknown" })
        : "No Folder known: name it with --folder <absolute Folder>.",
    };
  let recorded: Awaited<ReturnType<typeof readFolderOwnInstructions>>;
  try {
    recorded = await readFolderOwnInstructions(folder);
  } catch (error) {
    if (error instanceof FolderOperationBusyError)
      return {
        code: 2,
        stdout: json
          ? JSON.stringify({
              kind: "blocked",
              reason: "folder-busy",
              retryable: true,
            })
          : (blocked["folder-busy"]?.en ?? ""),
      };
    // Neither the path nor the state's content is echoed.
    return {
      code: 1,
      stdout: json
        ? JSON.stringify({ kind: "blocked", reason: "folder-unreadable" })
        : "The Folder's own instructions could not be read (lazurio doctor says why).",
    };
  }
  const locale: Locale = recorded.locale;
  if (command === "message-approval") {
    const { settingsUrl } = recorded;
    const said = (code: number, result: object, text: string) => ({
      code,
      stdout: json ? JSON.stringify(result) : text,
    });
    if (rest[0] !== undefined)
      return recorded.allowed
        ? said(
            2,
            { kind: "blocked", reason: "settings-only", settingsUrl },
            fill(approvalInSettings[locale], {
              link: settingsUrl === null ? "" : ` (${settingsUrl})`,
            }),
          )
        : said(
            2,
            { kind: "blocked", reason: "own-instructions-unavailable" },
            none[locale],
          );
    const required = recorded.messageApproval;
    const held = recorded.messageApprovalHeld === true;
    return said(
      0,
      {
        kind: "message-approval",
        revision: recorded.revision,
        required,
        ...(held ? { held } : {}),
        settingsUrl: recorded.allowed ? settingsUrl : null,
      },
      approvalStates[held ? "held" : required ? "on" : "off"][locale],
    );
  }
  // What the command speaks about: the shared text, or one role's.
  const own =
    role === undefined
      ? recorded
      : (recorded.roles?.[role] ?? {
          text: "",
          bytes: 0,
          totalBytes: recorded.bytes,
        });
  const allowed = role === undefined ? recorded.allowed : recorded.rolesAllowed;
  const totalOf = (text: string) =>
    role === undefined
      ? {}
      : { totalBytes: bytesOf(joinedInstructions(recorded.text, text)) };
  // Whose they are, with every answer on a Work Environment.
  const notice =
    recorded.allowed && recorded.ofOrganization
      ? { notice: ownInstructionsNotice[locale] }
      : {};
  const answer = (
    code: number,
    result: Record<string, unknown>,
    text: string,
  ): FolderInstructionsOutput => ({
    code,
    stdout: json
      ? JSON.stringify({ ...result, ...notice })
      : "notice" in notice
        ? `${text}\n${notice.notice}`
        : text,
  });
  if (command === "show") {
    const result = {
      kind: "own-instructions",
      revision: recorded.revision,
      ...(role === undefined ? {} : { for: role }),
      allowed,
      text: own.text,
      bytes: own.bytes,
      ...totalOf(own.text),
      maxBytes: recorded.maxBytes,
      ...("undone" in own ? { undone: own.undone } : {}),
      ...(role === undefined && recorded.allowed
        ? {
            messageApproval: recorded.messageApproval,
            ...(recorded.messageApprovalHeld
              ? { messageApprovalHeld: true }
              : {}),
          }
        : {}),
      ...(role === undefined && recorded.roles !== undefined
        ? { rolesAllowed: recorded.rolesAllowed, roles: recorded.roles }
        : {}),
    };
    const unavailable = (recorded.allowed ? noRoles : none)[locale];
    const notRendered = (name: InstructionRole | undefined) => {
      const suffix = name === undefined ? "" : ` --for ${name}`;
      return locale === "cs"
        ? `Uložený text se nevykresluje; odstraní ho \`lazurio folder instructions clear${suffix}\`.`
        : `The recorded text is not rendered; \`lazurio folder instructions clear${suffix}\` removes it.`;
    };
    const shown = allowed
      ? sizeLine(locale, role, { ...result, text: own.text })
      : own.text === ""
        ? unavailable
        : `${unavailable} ${notRendered(role)}`;
    // The shared text comes with the recorded texts of the roles, so nobody
    // takes it for all there is; one that no AGENTS.md holds says so.
    const others =
      role === undefined && recorded.allowed
        ? instructionRoles.flatMap((name) => {
            const text = recorded.roles?.[name];
            if (text === undefined || text.text === "") return [];
            const line = sizeLine(locale, name, {
              ...text,
              maxBytes: recorded.maxBytes,
              revision: recorded.revision,
            });
            return [
              recorded.rolesAllowed ? line : `${line}\n${notRendered(name)}`,
            ];
          })
        : [];
    // The state of the approval, where the person decided on it.
    const consent =
      role === undefined && !recorded.messageApproval
        ? [
            approvalStates[recorded.messageApprovalHeld ? "held" : "off"][
              locale
            ],
          ]
        : [];
    return answer(0, result, [shown, ...others, ...consent].join("\n\n"));
  }
  const refused = (
    reason: string,
    details: Record<string, unknown>,
    sentence: string,
  ) =>
    answer(
      2,
      { kind: "blocked", reason, ...details },
      `${locale === "cs" ? "Neuloženo" : "Not saved"}: ${sentence}`,
    );
  const refusedText = (
    problem: OwnInstructionsProblem | "not-one-line",
    size: number,
  ) => {
    const details = {
      problem,
      bytes: size,
      maxBytes: maxOwnInstructionsBytes,
    };
    return refused(
      "own-instructions-invalid",
      details,
      `${fill(invalid[problem][locale], details)}.`,
    );
  };
  // The whole next text: the recorded one with the line appended, the given
  // one, or none.
  let next: string;
  if (command === "add") {
    const line = rest[0] ?? "";
    if (/[\n\r]/.test(line) || line.trim().length === 0)
      return refusedText("not-one-line", bytesOf(line));
    // A line that left the text before is not saved again on an agent's own
    // (#1477); the user's word overrides, and the user's own edit always
    // passes, through set or Settings.
    if (
      values["on-users-word"] !== true &&
      [
        recorded.undone,
        ...instructionRoles.map((name) => recorded.roles?.[name].undone),
      ].some((undone) => undone?.includes(line))
    )
      return refused(
        "line-undone",
        {},
        locale === "cs"
          ? "tento řádek už z vlastních pokynů jednou zmizel (vrácením nebo úpravou uživatele), takže ho sám znovu nezapisuj. Když o něj uživatel výslovně požádal, přidej --on-users-word."
          : "this line already left the own instructions once (undone or edited by the user), so do not save it again on your own. When the user asked for it, add --on-users-word.",
      );
    next =
      own.text === ""
        ? line
        : `${own.text}${own.text.endsWith("\n") ? "" : "\n"}${line}`;
  } else if (command === "set") {
    if (values.file === undefined) next = values.text ?? "";
    else {
      let content: Buffer;
      try {
        const { size } = await stat(values.file);
        if (size > maxFileBytes) return refusedText("too-long", size);
        content = await readFile(values.file);
      } catch {
        return answer(
          1,
          { kind: "blocked", reason: "file-unreadable" },
          locale === "cs"
            ? "Soubor s textem se nepodařilo přečíst."
            : "The file with the text could not be read.",
        );
      }
      try {
        const decoded = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(content);
        // The file's final line end is the file's, not the text's, unless
        // the caller says the file is the text (--exact): a text saved from
        // show --json comes back byte for byte, whether it ends with a line
        // end, a lone carriage return or neither.
        next = values.exact === true ? decoded : decoded.replace(/\r?\n$/, "");
      } catch {
        return refusedText("not-text", content.length);
      }
    }
    if (next === "") return refusedText("blank", 0);
  } else next = "";
  const problem = ownInstructionsProblem(next);
  if (problem !== null) return refusedText(problem, bytesOf(next));
  // The revision the command decided against: the one it read, which the
  // caller may hold it to.
  if (expected !== undefined && Number(expected) !== recorded.revision)
    return refused(
      "stale-revision",
      {},
      blocked["stale-revision"]?.[locale] ?? "",
    );
  const size = {
    ...(role === undefined ? {} : { for: role }),
    bytes: bytesOf(next),
    ...totalOf(next),
    maxBytes: maxOwnInstructionsBytes,
  };
  let result: Awaited<ReturnType<typeof updateOwnInstructions>>;
  try {
    result = await updateOwnInstructions(folder, recorded.revision, {
      text: next === "" ? null : next,
      ...(role === undefined ? {} : { for: role }),
    });
  } catch (error) {
    if (error instanceof FolderOperationBusyError)
      return refused(
        "folder-busy",
        { retryable: true },
        blocked["folder-busy"]?.[locale] ?? "",
      );
    // A foreign entry in an owned place is a named refusal before any write.
    if (!(error instanceof FolderAdoptionError)) throw error;
    return refused(
      `folder-${error.code}`,
      { entry: error.entry },
      `folder-${error.code} (${error.entry})`,
    );
  }
  if (result.kind === "blocked") {
    const sentence = blocked[result.reason]?.[locale];
    return refused(
      result.reason,
      Object.fromEntries(
        Object.entries(result).filter(
          ([key]) => key !== "kind" && key !== "reason",
        ),
      ),
      sentence === undefined
        ? `${result.reason}${"path" in result ? ` (${result.path})` : ""}`
        : fill(sentence, {
            ...result,
            ...("role" in result
              ? { roleName: roleNames[result.role][locale] }
              : {}),
          }),
    );
  }
  const outcome = { ...result, ...size };
  const words = (role === undefined ? sharedWords : roleWords)[command];
  return answer(
    0,
    outcome,
    fill((words[result.kind] ?? words.updated)[locale], {
      ...outcome,
      roleName: role === undefined ? "" : roleNames[role][locale],
    }),
  );
}

type Outcomes = Readonly<
  Record<Command, Readonly<{ updated: Words; unchanged?: Words }>>
>;

const sharedWords: Outcomes = {
  add: {
    updated: {
      cs: "Řádek je uložený ({bytes} z {maxBytes} bajtů); revize Folderu {revision}.",
      en: "The line is saved ({bytes} of {maxBytes} bytes); Folder revision {revision}.",
    },
  },
  set: {
    updated: {
      cs: "Vlastní pokyny jsou uložené ({bytes} z {maxBytes} bajtů); revize Folderu {revision}.",
      en: "The own instructions are saved ({bytes} of {maxBytes} bytes); Folder revision {revision}.",
    },
    unchanged: {
      cs: "Beze změny: vlastní pokyny už takto znějí.",
      en: "Unchanged: the own instructions already read this way.",
    },
  },
  clear: {
    updated: {
      cs: "Vlastní pokyny jsou odstraněné; revize Folderu {revision}.",
      en: "The own instructions are removed; Folder revision {revision}.",
    },
    unchanged: {
      cs: "Beze změny: žádné vlastní pokyny tu nejsou.",
      en: "Unchanged: there are no own instructions here.",
    },
  },
};

const roleWords: Outcomes = {
  add: {
    updated: {
      cs: "Řádek jen pro {roleName} je uložený (se společnými pokyny {totalBytes} z {maxBytes} bajtů); revize Folderu {revision}.",
      en: "The line only for {roleName} is saved ({totalBytes} of {maxBytes} bytes with the shared instructions); Folder revision {revision}.",
    },
  },
  set: {
    updated: {
      cs: "Pokyny jen pro {roleName} jsou uložené (se společnými pokyny {totalBytes} z {maxBytes} bajtů); revize Folderu {revision}.",
      en: "The instructions only for {roleName} are saved ({totalBytes} of {maxBytes} bytes with the shared instructions); Folder revision {revision}.",
    },
    unchanged: {
      cs: "Beze změny: pokyny jen pro {roleName} už takto znějí.",
      en: "Unchanged: the instructions only for {roleName} already read this way.",
    },
  },
  clear: {
    updated: {
      cs: "Pokyny jen pro {roleName} jsou odstraněné; revize Folderu {revision}.",
      en: "The instructions only for {roleName} are removed; Folder revision {revision}.",
    },
    unchanged: {
      cs: "Beze změny: žádné pokyny jen pro {roleName} tu nejsou.",
      en: "Unchanged: there are no instructions only for {roleName} here.",
    },
  },
};

// One text of `show`: how large it is, and the text itself.
function sizeLine(
  locale: Locale,
  role: InstructionRole | undefined,
  own: Readonly<{
    text: string;
    bytes: number;
    totalBytes?: number;
    maxBytes: number;
    revision: number;
  }>,
): string {
  const words: Words =
    role === undefined
      ? own.text === ""
        ? {
            cs: "Vlastní pokyny: žádné (0 z {maxBytes} bajtů). Revize Folderu {revision}.",
            en: "Own instructions: none (0 of {maxBytes} bytes). Folder revision {revision}.",
          }
        : {
            cs: "Vlastní pokyny ({bytes} z {maxBytes} bajtů), revize Folderu {revision}:",
            en: "Own instructions ({bytes} of {maxBytes} bytes), Folder revision {revision}:",
          }
      : own.text === ""
        ? {
            cs: "Pokyny jen pro {roleName}: žádné. Revize Folderu {revision}.",
            en: "Instructions only for {roleName}: none. Folder revision {revision}.",
          }
        : {
            cs: "Pokyny jen pro {roleName} ({bytes} bajtů, se společnými pokyny {totalBytes} z {maxBytes}), revize Folderu {revision}:",
            en: "Instructions only for {roleName} ({bytes} bytes, {totalBytes} of {maxBytes} with the shared instructions), Folder revision {revision}:",
          };
  const line = fill(words[locale], {
    ...own,
    roleName: role === undefined ? "" : roleNames[role][locale],
  });
  return own.text === "" ? line : `${line}\n${own.text}`;
}
