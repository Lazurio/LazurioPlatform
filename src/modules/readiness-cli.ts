import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { observeBunVersion } from "./bun-toolchain";
import {
  assessReadiness,
  bunWarnings,
  type Readiness,
  readReadinessInput,
} from "./readiness";

export const moduleReadinessHelp = `module readiness <absolute module directory> [--app <package>] [--json]
  Checks, without running anything and without the network, whether the
  Module is ready as an Application (decision 0249, docs/module-readiness.md):
  its generation V0-V4 by where its data are, its findings and its verdict.
  no-application: a Module without an app (V0), or one whose app is only a
  tool of the Environment ("application": false). not-ready: a blocker, the
  Application cannot run from it (an app that relies on a person's
  Environment among them). ready-for-trial: it can run, but live use
  still needs CI or contract tests. Missing runtime evidence blocks a trial.
  source-incomplete names the first five places it could not read or decide
  and their number; --json lists every one of them under places.
  ready-for-live: nothing found. Host conditions (a static build, sibling data, a sibling
  API) are what the application host must support; they are listed apart
  and do not lower the Module's verdict. Portability notes (move) name what
  ties the Module to its space (its owner, an address or port written in
  the code, an undeclared sibling) and would have to change before it
  moves, for example from the personal space into an Organization; they do
  not lower the verdict either. A warning (warn) says that the Bun the app
  pins, the one of its production version, is not this Environment's Bun, on
  which it runs here; it lowers nothing. It changes nothing: an agent fixes the
  findings in the Module. Exit 0 unless the verdict is not-ready (1).`;

export class ModuleReadinessUsageError extends Error {}

export function describeReadiness(result: Readiness): string {
  const lines = [
    `${result.module ?? "(unknown module)"}${result.app ? ` ${result.app}` : ""}: ${result.verdict}${result.generation ? ` (${result.generation})` : ""}`,
    ...result.findings.map(
      (item) => `  ${item.level}  ${item.id}: ${item.message}`,
    ),
    ...result.hostConditions.map(
      (item) => `  host     ${item.id}: ${item.detail}`,
    ),
    ...result.portability.map(
      (item) => `  move     ${item.id}: ${item.detail}`,
    ),
    ...result.warnings.map((item) => `  warn     ${item.id}: ${item.detail}`),
  ];
  return lines.join("\n");
}

/** The version of this Environment's Bun, or null where there is none (a
 * CI runner). */
async function environmentBun(
  env: Readonly<Record<string, string | undefined>>,
): Promise<string | null> {
  const home = env.HOME;
  if (!home?.startsWith("/")) return null;
  return observeBunVersion({
    executable: join(home, ".local/bin/bun"),
    cwd: home,
    env: { HOME: home, PATH: env.PATH ?? "" },
  });
}

export async function runModuleReadinessCommand(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Readonly<{ code: number; text: string; result: Readiness }>> {
  let values: { app?: string | undefined; json?: boolean | undefined };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      options: { app: { type: "string" }, json: { type: "boolean" } },
    }));
  } catch (error) {
    throw new ModuleReadinessUsageError(
      error instanceof Error ? error.message : String(error),
    );
  }
  const [noun, verb, directory, ...rest] = positionals;
  if (
    noun !== "module" ||
    verb !== "readiness" ||
    directory === undefined ||
    rest.length !== 0 ||
    !isAbsolute(directory) ||
    resolve(directory) !== directory
  )
    throw new ModuleReadinessUsageError("Usage:");
  const input = await readReadinessInput(directory, values.app);
  const result: Readiness = Object.freeze({
    ...assessReadiness(input),
    warnings: bunWarnings(input, await environmentBun(env)),
  });
  return Object.freeze({
    code: result.verdict === "not-ready" ? 1 : 0,
    text:
      values.json === true ? JSON.stringify(result) : describeReadiness(result),
    result,
  });
}
