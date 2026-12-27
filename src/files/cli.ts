import { realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  LaunchpadStartRefused,
  readStartState,
} from "../launchpad/start-check";
import {
  type CliContext,
  type CommandOutput,
  operatorFolder,
} from "../update/cli";
import { exitFailure, exitOk, exitUsage } from "../update/errors";
import {
  accountHome,
  type DocumentsRefusal,
  documentAt,
  isRefused,
  openDocuments,
} from "./documents";
import { type FilesPlace, filesPlaces, filesUrlPath } from "./rules";

/** `lazurio files link <path>`: the link an agent hands the Operator for a
 * file or folder in the Documents folder (decision F35), or in the Downloads
 * folder (its addendum of 2026-12-03). The same rules and adapter as the
 * Launchpad's Files page; it records nothing. */
export const filesHelp = `files link <path> [--folder <absolute Folder>] [--json]
  The link to a file or folder in the Documents folder of this account
  (~/Documents) or in its Downloads folder (~/Downloads), for the user. The
  path is absolute or relative to the current directory and must exist
  inside one of them; a name starting with a dot is never served. In a
  Remote Environment with a recorded entry it prints <Launchpad
  origin>/files/<path>, or /downloads/<path> for ~/Downloads: the link opens
  in the user's browser behind the Environment's sign-in and downloads the
  file (a folder opens on the Files page). Without an entry it prints the
  absolute path: on a workstation the file is already on the user's
  computer. A path outside both folders, hidden or missing is refused: save
  or copy the file into ~/Documents/<task>/ first. --json prints {kind: "files-link", hosted,
  url} or {kind: "files-link", hosted, path}, and {kind: "blocked", reason}
  when refused. The Folder (for the entry) is found as for lazurio doctor.
  Exit status: 0 a link or path, 2 refused or usage, 1 failure.`;

export type FilesContext = CliContext & Readonly<{ cwd: string }>;

const synopsis = "files link <path> [--folder <absolute Folder>] [--json]";

type LinkRefusal = DocumentsRefusal;

// One sentence each, in the Folder's language; never the path, which could
// be private.
const explanations: Readonly<Record<"cs" | "en", Record<LinkRefusal, string>>> =
  {
    en: {
      "outside-documents":
        "The path is not inside ~/Documents or ~/Downloads. Save or copy the file into ~/Documents/<task>/ first, then run lazurio files link again.",
      "path-hidden":
        "A name on the path starts with a dot: hidden files and folders are never served. Save the file under a visible name in ~/Documents/<task>/.",
      "path-invalid":
        "A name on the path cannot be served (a control character, a separator or an over-long name). Save the file under a plain name in ~/Documents/<task>/.",
      "not-found":
        "Nothing exists at this path. Save the file into ~/Documents/<task>/ first.",
      "not-regular":
        "This is neither a file nor a folder. Only files and folders in ~/Documents are served.",
      "not-directory": "Not a folder.",
      "not-file": "Not a file.",
      "documents-unavailable":
        "~/Documents is not usable here: it is missing, not a folder, or a link to the home folder or the Lazurio Folder.",
    },
    cs: {
      "outside-documents":
        "Cesta neleží v ~/Documents ani v ~/Downloads. Nejdřív soubor uložte nebo zkopírujte do ~/Documents/<úkol>/ a pak spusťte lazurio files link znovu.",
      "path-hidden":
        "Jméno v cestě začíná tečkou: skryté soubory a složky se nikdy nezpřístupňují. Uložte soubor pod viditelným jménem do ~/Documents/<úkol>/.",
      "path-invalid":
        "Jméno v cestě nejde zpřístupnit (řídicí znak, oddělovač nebo příliš dlouhé jméno). Uložte soubor pod obyčejným jménem do ~/Documents/<úkol>/.",
      "not-found":
        "Na této cestě nic není. Nejdřív soubor uložte do ~/Documents/<úkol>/.",
      "not-regular":
        "Toto není soubor ani složka. Zpřístupňují se jen soubory a složky v ~/Documents.",
      "not-directory": "Není to složka.",
      "not-file": "Není to soubor.",
      "documents-unavailable":
        "~/Documents tu nejde použít: chybí, není to složka, nebo je to link na domovskou složku či Lazurio Folder.",
    },
  };

const notes = {
  hosted: {
    en: "Hand this link to the user instead of the path: it opens in their browser behind this Environment's sign-in and downloads the file (a folder opens on the Files page).",
    cs: "Předej uživateli tento odkaz místo cesty: otevře se mu v prohlížeči za přihlášením tohoto Prostředí a soubor stáhne (složka se otevře na stránce Soubory).",
  },
  local: {
    en: "This Environment has no hosted entry: the file is already on this computer, at this path.",
    cs: "Toto Prostředí nemá hostovaný vstup: soubor už je na tomto počítači, na této cestě.",
  },
  remote: {
    en: "This Remote Environment records no hosted entry yet, so there is no browser link: the file lies at this path here.",
    cs: "Toto Prostředí zatím nemá zaznamenaný hostovaný vstup, takže odkaz do prohlížeče neexistuje: soubor leží tady na této cestě.",
  },
} as const;

export async function runFilesCommand(
  args: readonly string[],
  context: FilesContext,
): Promise<CommandOutput> {
  const usage = Object.freeze({
    code: exitUsage,
    stderr: `Usage: ${synopsis}`,
  });
  let values: { json?: boolean | undefined; folder?: string | undefined };
  let target: string;
  try {
    const parsed = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      tokens: true,
      options: {
        json: { type: "boolean" },
        folder: { type: "string" },
      },
    });
    values = parsed.values;
    const names = parsed.tokens.flatMap((token) =>
      token.kind === "option" ? [token.name] : [],
    );
    if (
      parsed.positionals.length !== 2 ||
      parsed.positionals[0] !== "link" ||
      parsed.positionals[1] === "" ||
      new Set(names).size !== names.length ||
      (values.folder !== undefined &&
        (!isAbsolute(values.folder) ||
          resolve(values.folder) !== values.folder))
    )
      return usage;
    target = parsed.positionals[1] as string;
  } catch {
    return usage;
  }
  const json = values.json === true;
  try {
    const folder = values.folder ?? (await operatorFolder(context));
    // No Folder of its own: a workstation without a supervised unit, which
    // has no recorded entry either.
    const state =
      folder === undefined
        ? null
        : await readStartState(folder, { locked: false });
    const locale = state?.preferences.profile.locale ?? "en";
    const entry = state?.entry ?? null;
    const refuse = (reason: LinkRefusal) =>
      Object.freeze({
        code: exitUsage,
        ...(json
          ? { stdout: JSON.stringify({ kind: "blocked", reason }) }
          : {
              stderr: `Files link refused (${reason}): ${explanations[locale][reason]}`,
            }),
      });
    const absolute = resolve(context.cwd, target);
    const host = {
      home: accountHome(context.env, context.platform),
      platform: context.platform,
      folder,
    };
    // Where the path really leads, then in which served folder that lies,
    // visible, by the same rules the Files page applies to a request.
    let real: string;
    try {
      real = await realpath(absolute);
    } catch {
      // As before: no usable Documents folder is said first.
      const documents = await openDocuments(host, { create: false });
      return refuse(
        isRefused(documents) && documents.refusal !== "not-found"
          ? documents.refusal
          : "not-found",
      );
    }
    let found: Readonly<{
      place: FilesPlace;
      segments: readonly string[];
    }> | null = null;
    let unusable: LinkRefusal | null = null;
    for (const place of filesPlaces) {
      const opened = await openDocuments(host, { create: false, place });
      if (isRefused(opened)) {
        if (place === "documents" && opened.refusal !== "not-found")
          unusable = opened.refusal;
        continue;
      }
      const resolved = await documentAt(opened, real);
      if (!isRefused(resolved)) {
        found = { place, segments: resolved.segments };
        break;
      }
      // Inside this folder, but not served (hidden, refused, special).
      if (resolved.refusal !== "outside-documents")
        return refuse(resolved.refusal);
    }
    if (found === null) return refuse(unusable ?? "outside-documents");
    if (entry !== null) {
      const url = `${entry.externalOrigin}${filesUrlPath(found.segments, found.place)}`;
      return Object.freeze({
        code: exitOk,
        ...(json
          ? {
              stdout: JSON.stringify({ kind: "files-link", hosted: true, url }),
            }
          : { stdout: url, stderr: notes.hosted[locale] }),
      });
    }
    // A Remote Environment whose handover has no entry yet.
    const remote = (state?.preferences.machine ?? null) !== null;
    return Object.freeze({
      code: exitOk,
      ...(json
        ? {
            stdout: JSON.stringify({
              kind: "files-link",
              hosted: false,
              path: absolute,
            }),
          }
        : {
            stdout: absolute,
            stderr: (remote ? notes.remote : notes.local)[locale],
          }),
    });
  } catch (error) {
    // The start refusal is an enumerated id; nothing else is printed, since
    // it could quote a private path.
    return Object.freeze({
      code: exitFailure,
      stderr:
        error instanceof LaunchpadStartRefused
          ? `Files link failed: the Folder could not be read (${error.reason})`
          : "Files link failed",
    });
  }
}
