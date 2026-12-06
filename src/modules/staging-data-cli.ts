import { isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { processPersonalspaceHolder } from "../content/holder";
import { shown } from "../organizations/cli";
import type { PersonalspaceHolderRead } from "../organizations/personalspace";
import { type CliContext, operatorFolder } from "../update/cli";
import {
  createModuleOperations,
  type ModuleHost,
  processModuleHost,
  type StagingDataAction,
  type StagingDataAnswer,
  stagingDataActions,
} from "./module-operations";

/** `lazurio module staging-data prepare|status|reset`: the one explicit step
 * that switches one module's STAGING in this Environment to the
 * Environment's own branch of its data (`staging-data.ts`). */
export const moduleStagingDataHelp = `module staging-data prepare|status|reset <Organization>/<module> [--app <package>] [--discard-drafts] [--folder <absolute Folder>] [--json]
  STAGING of one module in this Environment over its own branch of the
  module's data (app/v3, repository-db), switched on only by this explicit
  step; a module nobody prepared runs exactly as before. Only for a module
  of an Organization with one data mount (a repository_db_mount slot such
  as workspace/<module>/db).
  prepare: refuses while an app of the module runs, and refuses a db/ with
  uncommitted changes or commits its production branch does not have
  (staging-data-unsaved-work, with both counts; nothing is changed).
  Otherwise it copies the production branch, as db/ last fetched it, into
  a local bare repository in this account's state
  (~/.local/state/lazurio/staging-data/<Organization directory>/<module>.git),
  creates the branch env/<Environment> there whose one commit points
  repository-db.yaml's data_repo at that copy and branch, tags it
  start/env-<Environment> (the start state), records the step beside the
  copy, and switches db/ to the copy (origin) and that branch. Nothing is
  deleted or moved; db/'s production branch stays as it was. The branch
  lives only in this Environment: colleagues never see it, it ends with the
  Environment, and nothing leads from it to production but a change made by
  hand through the Application.
  status: whether it is on; the branch, the start commit and the date of the
  start data, uncommitted and unpublished work, and the check below.
  reset: only while no app of the module runs; returns the branch to its
  start state. Uncommitted or unpublished work refuses it unless
  --discard-drafts says to throw it away.
  Every start of a prepared module checks that db/ is still that separated
  target: its real path, origin exactly the copy, the env/ branch, and
  repository-db.yaml at HEAD naming the same copy and branch. A failed check
  refuses the start (staging-data-unverified, with the check) and changes
  nothing; it never falls back to the production target. A verified start
  passes the app LAZURIO_RUNTIME_DATA_REPOSITORY={"remote","branch"}.
  Switching back to the production target is not built yet.
  Exit status: 0 done, 2 refused, 1 the Folder could not be read.`;

export class ModuleStagingDataUsageError extends Error {}

const usage =
  "Usage: module staging-data prepare|status|reset <Organization>/<module> [--app <package>] [--discard-drafts] [--folder <Folder>] [--json]";

const explanations: Readonly<Record<string, string>> = {
  "staging-data-unavailable":
    "This Environment keeps no STAGING data (its home or git is not known).",
  "staging-data-no-mount":
    "The Organization declares no data mount (repository_db_mount) directly below this module.",
  "staging-data-ambiguous":
    "The Organization declares more than one data mount below this module; nothing was changed.",
  "staging-data-personalspace":
    "A personal module's data stay in its own private repository; STAGING over a local copy is for an Organization's module only.",
  "staging-data-environment-unnamed":
    "This Environment's name could not be read, so its branch cannot be named; nothing was changed.",
  "staging-data-already-prepared":
    "This module's STAGING data are already prepared here (see status), or a copy is left at their place; nothing was changed.",
  "staging-data-no-checkout":
    "The module's db/ is not a checkout of its own; nothing was changed.",
  "staging-data-origin-mismatch":
    "The module's db/ is not a checkout of the data repository the Organization declares (its origin differs); nothing was changed.",
  "staging-data-source-missing":
    "The module's db/ has not fetched the declared production branch; nothing was changed. Synchronize the Organization first.",
  "staging-data-unsaved-work":
    "The module's db/ has uncommitted changes or commits not published; nothing was changed. Publish or put them aside yourself first (reset: --discard-drafts throws them away).",
  "staging-data-branch-exists":
    "The module's db/ already has a branch of this Environment's name; nothing was changed.",
  "staging-data-configuration-unrecognized":
    "The data repository's repository-db.yaml has no data_repo with remote and branch that could be pointed at the copy; nothing was changed.",
  "staging-data-copy-failed":
    "The local copy could not be made; it was removed again and db/ was not changed.",
  "staging-data-switch-failed":
    "The copy is ready but db/ could not be switched to it completely; its next start is refused until it is (see status).",
  "staging-data-not-prepared":
    "This module's STAGING data were never prepared here.",
  "staging-data-unverified":
    "The module's db/ is no longer the separated target its STAGING data were prepared as; nothing was changed and nothing starts until it is again.",
  "staging-data-running":
    "An app of this module runs; stop it first (lazurio module stop).",
  "staging-data-running-unknown":
    "Whether an app of this module runs cannot be confirmed here (an app of a Launchpad session, or the service manager did not answer); nothing was changed.",
  "staging-data-start-missing":
    "The branch's start tag is missing or moved in the copy; nothing was changed.",
  "staging-data-reset-failed": "The reset did not finish; see status.",
};

export function describeStagingData(
  name: string,
  result: StagingDataAnswer,
): string {
  if (result.kind === "blocked") {
    const parts = [
      `${shown(name)}: ${result.reason}`,
      ...("slot" in result && typeof result.slot === "string"
        ? [` (${shown(result.slot)})`]
        : []),
      ...("check" in result && typeof result.check === "string"
        ? [` check ${result.check}`]
        : []),
      ...("uncommitted" in result && result.uncommitted !== undefined
        ? [
            `, ${result.uncommitted ?? "?"} uncommitted, ${"unpublished" in result ? (result.unpublished ?? "?") : "?"} unpublished`,
          ]
        : []),
      ...("apps" in result && Array.isArray(result.apps) && result.apps.length
        ? [` (${result.apps.map(shown).join(", ")})`]
        : []),
    ];
    const explanation = explanations[result.reason];
    return `${parts.join("")}${explanation === undefined ? "" : `\n${explanation}`}`;
  }
  const title = `${shown(result.organization)}/${shown(result.module)}`;
  if (!result.enabled)
    return `${title}: STAGING data off (${shown(result.slot)} as declared)`;
  const verification = result.verification;
  return [
    `${title}: STAGING data on${result.outcome === "status" ? "" : `; ${result.outcome}`}`,
    `  branch      ${shown(result.branch ?? "")} in ${shown(result.copy ?? "")}`,
    `  start data  ${shown(result.production?.repository ?? "")} ${shown(result.production?.branch ?? "")} at ${(result.production?.commit ?? "").slice(0, 12)} of ${shown(result.production?.committedAt ?? "")}, prepared ${shown(result.preparedAt ?? "")}`,
    `  work        ${result.uncommitted ?? "?"} uncommitted, ${result.unpublished ?? "?"} unpublished`,
    `  check       ${verification === undefined ? "?" : verification.verified ? "verified" : `failed (${verification.check})`}`,
  ].join("\n");
}

export async function runModuleStagingDataCommand(
  args: string[],
  context: CliContext,
  // Test seam: where the operations run; the product uses this process.
  host: ModuleHost = processModuleHost(
    context.env,
    context.platform,
    context.executable,
  ),
  personalspace: PersonalspaceHolderRead = processPersonalspaceHolder(
    context.env,
    context.platform,
  ),
): Promise<
  Readonly<{ code: number; result: StagingDataAnswer; text: string }>
> {
  let values: {
    folder?: string | undefined;
    json?: boolean | undefined;
    app?: string | undefined;
    "discard-drafts"?: boolean | undefined;
  };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args,
      strict: true,
      allowPositionals: true,
      options: {
        folder: { type: "string" },
        json: { type: "boolean" },
        app: { type: "string" },
        "discard-drafts": { type: "boolean" },
      },
    }));
  } catch (error) {
    throw new ModuleStagingDataUsageError(
      `${error instanceof Error ? error.message : String(error)}\n${usage}`,
    );
  }
  const [noun, verb, action, name, ...rest] = positionals;
  if (
    noun !== "module" ||
    verb !== "staging-data" ||
    !stagingDataActions.includes(action as StagingDataAction) ||
    name === undefined ||
    rest.length !== 0 ||
    (values["discard-drafts"] !== undefined && action !== "reset") ||
    (values.folder !== undefined &&
      (!isAbsolute(values.folder) || resolve(values.folder) !== values.folder))
  )
    throw new ModuleStagingDataUsageError(usage);
  const json = values.json === true;
  const folder = values.folder ?? (await operatorFolder(context));
  if (folder === undefined) {
    const refusal: StagingDataAnswer = Object.freeze({
      kind: "blocked",
      operation: "staging-data",
      reason: "folder-unknown",
    });
    return Object.freeze({
      code: 2,
      result: refusal,
      text: json
        ? JSON.stringify(refusal)
        : "No Folder known: name it with --folder <absolute Folder>.",
    });
  }
  const operations = createModuleOperations({
    folder,
    owner: "cli",
    host,
    personalspace,
  });
  const result = await operations.stagingData(
    action as StagingDataAction,
    name,
    {
      ...(values.app === undefined ? {} : { app: values.app }),
      ...(values["discard-drafts"] === true ? { discardDrafts: true } : {}),
    },
  );
  const code =
    result.kind === "blocked"
      ? result.reason === "folder-unreadable"
        ? 1
        : 2
      : 0;
  return Object.freeze({
    code,
    result,
    text: json ? JSON.stringify(result) : describeStagingData(name, result),
  });
}
