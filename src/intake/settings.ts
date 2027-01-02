import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import {
  type GithubIntakeConfig,
  githubIntakeConfigFromEnv,
} from "./github/config";
import type { WatchAlert } from "./watch";
import {
  loadGroupMap,
  type WhatsappIntakeConfig,
  whatsappIntakeConfigFromEnv,
} from "./whatsapp/config";

// Where the intake of an Environment keeps its settings and its state, and what
// the settings may say (docs/intake.md, "Settings").

type Env = Readonly<Record<string, string | undefined>>;

const directory = (env: Env, name: string, fallback: string[]) => {
  const given = env[name];
  return given && isAbsolute(given)
    ? given
    : join(env.HOME ?? homedir(), ...fallback);
};

export type IntakePaths = Readonly<{
  /** `NAME=value` lines; owner-only is not required, for no secret belongs there. */
  settings: string;
  state: string;
  lock: string;
  status: string;
  /** How Lazurio Bots stands, as seen from outside (./watch.ts). */
  watch: string;
  github: string;
  whatsapp: string;
}>;

export function intakePaths(env: Env): IntakePaths {
  const state = join(
    directory(env, "XDG_STATE_HOME", [".local", "state"]),
    "lazurio",
    "intake",
  );
  return Object.freeze({
    settings: join(
      directory(env, "XDG_CONFIG_HOME", [".config"]),
      "lazurio",
      "intake.env",
    ),
    state,
    lock: join(state, "lock"),
    status: join(state, "status.json"),
    watch: join(state, "watch.json"),
    github: join(state, "github.json"),
    whatsapp: join(state, "whatsapp.json"),
  });
}

export class SettingsError extends Error {}

/** Variables beside those of the two intakes. */
const SHARED = new Set([
  "LAZURIO_BOTS_DATA",
  "LAZURIO_INTAKE_MIN_FREE_MB",
  "LAZURIO_INTAKE_ALERT",
]);
/** `owner/repo@login` */
const ALERT = /^([\w.-]+\/[\w.-]+)@([A-Za-z\d][A-Za-z\d-]{0,38})$/;
/** Room kept for the records of the intake and of Bots: below it no more work is handed over. */
const MIN_FREE_MB = { default: 2_048, min: 256, max: 51_200 };
const GITHUB = /^LAZURIO_GITHUB_INTAKE(?:_[A-Z_]+)?$/;
const KNOWN_GITHUB: ReadonlySet<string> = new Set([
  "LAZURIO_GITHUB_INTAKE",
  ...[
    "BOT",
    "QA_ACCOUNT_ID",
    "SCOPE",
    "OWNERS",
    "EXCLUDE",
    "INTERVAL_SECONDS",
    "SEARCH_GAP_SECONDS",
    "ASSIGNMENTS",
    "DEPLOYMENTS",
    "GH",
    "REVIEW_ATTEMPTS",
    "RUN_IDLE_MINUTES",
    "RUN_MAX_MINUTES",
    "RESETTLE_MINUTES",
    "ESCALATE",
    "PERSONA",
    "INSTRUCTIONS",
  ].map((name) => `LAZURIO_GITHUB_INTAKE_${name}`),
]);

const KNOWN_WHATSAPP: ReadonlySet<string> = new Set([
  "LAZURIO_WHATSAPP_INTAKE",
  ...[
    "BOT",
    "GROUPS",
    "OPERATOR",
    "BUNDLE",
    "WACLI",
    "STORE",
    "MAX_DB_SIZE",
    "SELF_IDS",
  ].map((name) => `LAZURIO_WHATSAPP_INTAKE_${name}`),
]);

/** One `NAME=value` a line, `#` for a remark, quotes around a value taken off.
 * A name nobody knows is refused: a typing mistake would otherwise widen what
 * the intake picks up without a word. */
export function parseSettings(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [at, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [, name, value] = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line) ?? [];
    if (name === undefined || value === undefined)
      throw new SettingsError(`line ${at + 1} is no NAME=value`);
    if (
      !SHARED.has(name) &&
      !(GITHUB.test(name) && KNOWN_GITHUB.has(name)) &&
      !KNOWN_WHATSAPP.has(name)
    )
      throw new SettingsError(`line ${at + 1}: ${name} is no setting`);
    if (name in values)
      throw new SettingsError(`line ${at + 1}: ${name} is there twice`);
    const quoted = /^(["'])(.*)\1$/.exec(value.trim());
    values[name] = quoted?.[2] ?? value.trim();
  }
  return values;
}

export type IntakeSettings = Readonly<{
  /** The data folder of this Environment's Lazurio Bots. */
  botsData: string;
  minFreeBytes: number;
  /** Where and whom a lasting fault of Bots is told; null names nobody. */
  alert: WatchAlert | null;
  /** Tells one text of the settings from another. */
  digest: string;
  /** Null while the intake from GitHub is off. */
  github: GithubIntakeConfig | null;
  /** Null while the intake from WhatsApp is off. */
  whatsapp: WhatsappIntakeConfig | null;
}>;

/** Null where there is no settings file: the intake is not set up here. */
export async function readSettings(env: Env): Promise<IntakeSettings | null> {
  const { settings } = intakePaths(env);
  const text = await readFile(settings, "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw new SettingsError(`it cannot be read: ${error.message}`);
    },
  );
  if (text === null) return null;
  const values = parseSettings(text);
  const botsData =
    values.LAZURIO_BOTS_DATA ?? join(env.HOME ?? homedir(), ".openmausbot");
  if (!isAbsolute(botsData))
    throw new SettingsError("LAZURIO_BOTS_DATA must be an absolute path");
  const free = values.LAZURIO_INTAKE_MIN_FREE_MB ?? String(MIN_FREE_MB.default);
  if (
    !/^\d+$/.test(free) ||
    Number(free) < MIN_FREE_MB.min ||
    Number(free) > MIN_FREE_MB.max
  )
    throw new SettingsError(
      `LAZURIO_INTAKE_MIN_FREE_MB must be a whole number from ${MIN_FREE_MB.min} to ${MIN_FREE_MB.max}`,
    );
  const told = values.LAZURIO_INTAKE_ALERT ?? "";
  const [, repository, person] = ALERT.exec(told) ?? [];
  if (told && !(repository && person))
    throw new SettingsError(
      "LAZURIO_INTAKE_ALERT must be owner/repository@login",
    );
  let github: GithubIntakeConfig | null;
  let whatsapp: WhatsappIntakeConfig | null;
  try {
    github = githubIntakeConfigFromEnv(values);
    whatsapp = whatsappIntakeConfigFromEnv(values);
    // The map is read again while it runs; one that cannot be used now is told now.
    if (whatsapp) loadGroupMap(whatsapp.groupsFile);
  } catch (error) {
    throw new SettingsError(
      error instanceof Error ? error.message : String(error),
    );
  }
  const own = values.LAZURIO_GITHUB_INTAKE_INSTRUCTIONS;
  if (github && own) {
    if (!isAbsolute(own))
      throw new SettingsError(
        "LAZURIO_GITHUB_INTAKE_INSTRUCTIONS must be an absolute path",
      );
    const instructions = (
      await readFile(own, "utf8").catch((error: Error) => {
        throw new SettingsError(
          `LAZURIO_GITHUB_INTAKE_INSTRUCTIONS cannot be read: ${error.message}`,
        );
      })
    ).trim();
    if (!instructions || instructions.length > 20_000)
      throw new SettingsError(
        "LAZURIO_GITHUB_INTAKE_INSTRUCTIONS must be a file of 1 to 20,000 characters",
      );
    github = { ...github, instructions };
  }
  const digest = createHash("sha256")
    .update(text)
    .update("\0")
    .update(github?.instructions ?? "")
    .digest("hex");
  return Object.freeze({
    botsData,
    minFreeBytes: Number(free) * 1024 * 1024,
    alert: repository && person ? { repository, person } : null,
    digest,
    github,
    whatsapp,
  });
}
