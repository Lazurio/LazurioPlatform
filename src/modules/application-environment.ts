import { join } from "node:path";
import type { readModuleApplication } from "./read-application";
import {
  dataRepositoryVariable,
  type StagingDataRepository,
} from "./staging-data";

type Plan = Extract<
  Awaited<ReturnType<typeof readModuleApplication>>,
  { kind: "declared-runtime-plan" }
>;

/** The name part of a listener's variables, and of a sibling module's: the
 * id upper-cased, anything but a letter or digit as `_` (the listener and the
 * module grammar allow only `-`). */
export function listenerVariableKey(id: string) {
  return id.toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

/** The environment of every process the Platform starts for a module (its
 * install, its check and preparation scripts, the application): the closed
 * one its owner passes, with Bun's runtime auto-install off (decision F25,
 * addendum of 2026-10-07; issue #254). A Bun process that finds no
 * node_modules in its directory or above otherwise fetches a package the
 * module imports without declaring it from the registry while it runs,
 * unpinned. Bun hands `BUN_OPTIONS` to every bun a script starts, and
 * `--no-install` there outranks the module's own bunfig.toml and its own
 * command line; it changes nothing where node_modules exists, and `bun
 * install` installs as before. It follows whatever options the environment
 * already passes, which stay as they are. */
export function moduleProcessEnvironment(
  base: Readonly<Record<string, string>>,
): Record<string, string> {
  const options = base.BUN_OPTIONS?.trim() ?? "";
  return {
    ...base,
    BUN_OPTIONS: options.split(/\s+/).includes("--no-install")
      ? options
      : `${options} --no-install`.trim(),
  };
}

/** The environment of a static app's build script (decision F58): the closed
 * module environment (`moduleProcessEnvironment` of what the owner passes),
 * the production mode, the app's own dependencies as `NODE_PATH`, its
 * Organization root and its identity, and nothing of where it is served: no
 * listener, origin, sibling or secret, so that its output is the same files
 * wherever it is served and never carries a value of the vault. */
export function buildEnvironment(input: {
  base: Readonly<Record<string, string>>;
  plan: Pick<Plan, "runtime">;
  cwd: string;
  organizationRoot?: string | undefined;
}): Record<string, string> {
  return {
    ...moduleProcessEnvironment(input.base),
    NODE_ENV: "production",
    NODE_PATH: join(input.cwd, "node_modules"),
    ...(input.organizationRoot === undefined
      ? {}
      : { COMPANYASCODE_ORGANIZATION_ROOT: input.organizationRoot }),
    LAZURIO_RUNTIME_SCHEMA_VERSION: input.plan.runtime.schema_version,
    LAZURIO_RUNTIME_APP_ID: input.plan.runtime.id,
  };
}
/** The address of `/.lazurio/shell.js` on the Launchpad's loopback listener
 * for a Module's app in DEV, which the agent sets when it starts the app
 * from a worktree; the module kit inserts `<lazurio-buddy version="dev">`
 * only with it. */
export const shellScriptVariable = "LAZURIO_RUNTIME_SHELL_SCRIPT";

// The environment of a started application (decision F26): the names and
// values the replaced Launchpad gave a declared runtime, so that a module
// written for it runs unchanged (`R:lazurio/runtime/runtime-lib.mjs:703-722`
// the start, `:2080-2135` `runtimeProcessEnv` and `listenerRuntimeEnv`,
// `:130-143` `runtimeListenerState`; `R:lazurio/core/runtime-contract-lib.mjs:60-78`
// `runtimeListenerEnvironmentNames`). It is built on the closed
// `base` the owner passes (HOME, PATH, optional TMPDIR, and BUN_OPTIONS from
// `moduleProcessEnvironment`) and nothing else: no
// ambient HOST, PORT, NODE_PATH or LAZURIO_RUNTIME_* can reach it, because
// nothing ambient is read. Every value is derived from the declaration, the
// application's directory, its Organization root, its external origin, the
// declarations of the sibling modules it requires and the values of its
// declared runtime secrets, read from the Environment vault (decision F46).
export function applicationEnvironment(input: {
  base: Readonly<Record<string, string>>;
  plan: Pick<Plan, "runtime" | "listeners">;
  /** The application's own directory (its package), the working directory. */
  cwd: string;
  /** The Organization root; none for a Personalspace module. */
  organizationRoot?: string | undefined;
  /** The browser origin of the entrypoint on a hosted Machine: exactly
   * `runtime.url` without its slash. None on a workstation. */
  externalOrigin?: string | null | undefined;
  /** The loopback origins of the sibling modules the application declares,
   * by module id (`requiredSlotOrigins`); none for a Personalspace module. */
  siblings?: Readonly<Record<string, string>> | undefined;
  /** `LAZURIO_RUNTIME_SECRET_<NAME>` of each declared secret with a value,
   * read from the Environment vault at this start (`readRuntimeSecrets`,
   * decision F46). Only the application's own process gets them: never the
   * preparation's processes, never `LAZURIO_RUNTIME_LISTENERS_JSON`. */
  secrets?: Readonly<Record<string, string>> | undefined;
  /** The directory with the copy of the Organization root's files the app
   * declares in `organization_files` (`provideOrganizationFiles`, H20), as
   * `LAZURIO_ORGANIZATION_FILES_DIR`. None: the app declares none, or it is
   * a Personalspace module. */
  organizationFiles?: string | undefined;
  /** A start of the app's own server from `main` (decision F58, addendum of
   * 2026-10-21): `NODE_ENV=production` and, for an app with a client, the
   * installed output of the build it starts with as
   * `LAZURIO_RUNTIME_BUILD_OUTPUT`. None: its development run. */
  production?: Readonly<{ buildOutput: string | null }> | undefined;
  /** The Environment's own branch of the module's data in its local copy,
   * only from a start whose `db/` passed the STAGING data check
   * (`stagingDataRepository`), as `LAZURIO_RUNTIME_DATA_REPOSITORY`. None:
   * the module was not prepared for it, and the variable is never set. */
  dataRepository?: StagingDataRepository | null | undefined;
}): Record<string, string> {
  const { runtime, listeners } = input.plan;
  const entrypoint = listeners.find(
    (listener) => listener.role === "entrypoint",
  );
  if (!entrypoint) throw new Error("Exactly one entrypoint required");
  const origin = input.externalOrigin ?? null;
  const environment: Record<string, string> = {
    ...input.base,
    // The declared task's mode, whatever mode the parent runs in.
    NODE_ENV: input.production === undefined ? "development" : "production",
    // Astro 7 backgrounds its dev and preview servers when it detects an
    // agent; the owner supervises the process, so it must stay attached.
    ASTRO_DEV_BACKGROUND: "1",
    ASTRO_PREVIEW_BACKGROUND: "1",
    // The application's declared dependencies as the one fallback for module
    // and sibling config sources outside its package, never a Machine path.
    NODE_PATH: join(input.cwd, "node_modules"),
    ...(input.organizationRoot === undefined
      ? {}
      : { COMPANYASCODE_ORGANIZATION_ROOT: input.organizationRoot }),
    // The module's own checkout is the only source (no worktree yet, P9).
    COMPANYASCODE_APP_ID: runtime.id,
    COMPANYASCODE_RUNTIME_KEY: runtime.id,
    COMPANYASCODE_RUNTIME_SOURCE: "main",
    LAZURIO_RUNTIME_SCHEMA_VERSION: runtime.schema_version,
    LAZURIO_RUNTIME_APP_ID: runtime.id,
    LAZURIO_RUNTIME_ENTRYPOINT_ID: entrypoint.id,
    LAZURIO_RUNTIME_HOST: entrypoint.host,
    LAZURIO_RUNTIME_PORT: String(entrypoint.port),
  };
  // Every app Lazurio runs is a STAGING one, from `main`, its development
  // run included: never the DEV page's shell script, so the module kit never
  // frames a STAGING app as DEV (0249's DEV frame, decided
  // 2026-11-25). The closed `base` keeps it out already; this keeps it out
  // should a base ever carry it.
  delete environment[shellScriptVariable];
  // Only a verified STAGING data branch names the app's data repository;
  // nothing a base carries does.
  delete environment[dataRepositoryVariable];
  const data = input.dataRepository ?? null;
  if (data !== null)
    environment[dataRepositoryVariable] = JSON.stringify({
      remote: data.remote,
      branch: data.branch,
    });
  const state = listeners.map((listener) => ({
    id: listener.id,
    role: listener.role,
    allocation: "static",
    host: listener.host,
    port: listener.port,
    protocol: listener.protocol,
    health: listener.health,
    claim: { mode: "exclusive" },
    // Only the entrypoint is served at the origin; other listeners stay
    // loopback-only, and without an origin the field is absent.
    ...(origin !== null && listener === entrypoint
      ? { external_origin: origin }
      : {}),
  }));
  for (const listener of listeners) {
    const key = listenerVariableKey(listener.id);
    environment[`LAZURIO_RUNTIME_LISTENER_${key}_HOST`] = listener.host;
    environment[`LAZURIO_RUNTIME_LISTENER_${key}_PORT`] = String(listener.port);
  }
  if (origin !== null) {
    environment[
      `LAZURIO_RUNTIME_LISTENER_${listenerVariableKey(entrypoint.id)}_EXTERNAL_ORIGIN`
    ] = origin;
    environment.LAZURIO_RUNTIME_EXTERNAL_ORIGIN = origin;
  }
  // A declared sibling's address for calls from the application's own
  // process, loopback only, never served to a browser (root decision 0176,
  // addendum of 2026-10-10; F26 addendum of 2026-10-10).
  for (const [module, siblingOrigin] of Object.entries(input.siblings ?? {}))
    environment[
      `LAZURIO_RUNTIME_SIBLING_${listenerVariableKey(module)}_ORIGIN`
    ] = siblingOrigin;
  if (input.organizationFiles !== undefined)
    environment.LAZURIO_ORGANIZATION_FILES_DIR = input.organizationFiles;
  environment.LAZURIO_RUNTIME_LISTENERS_JSON = JSON.stringify(state);
  // Outside the checkout, never changed once there (decision F58 point 3).
  const output = input.production?.buildOutput ?? null;
  if (output !== null) environment.LAZURIO_RUNTIME_BUILD_OUTPUT = output;
  for (const [name, value] of Object.entries(input.secrets ?? {})) {
    if (!/^LAZURIO_RUNTIME_SECRET_[A-Z][A-Z0-9_]*$/.test(name))
      throw new Error("Invalid runtime secret variable");
    environment[name] = value;
  }
  return environment;
}
