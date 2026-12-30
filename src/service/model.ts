import { join } from "node:path";
import { systemdQuote, unitPath } from "../update/service-control";

/** What a repository says about something that has to keep running in an
 * Environment (decision 0242, F78): one folder with this file, installed
 * whole. */
export const serviceFile = "lazurio.service.json";
export const serviceSchema = "lazurio.service.v1";

/** The folder of installed copies in the Folder and the file that says
 * Lazurio made it. */
export const servicesName = "services";
export const servicesMarker = ".lazurio-services.json";
export const servicesSchema = "lazurio.services.v1";

export type Limits = Readonly<{
  minutes?: number;
  memory_mb?: number;
  cpu_percent?: number;
}>;

export type Service = Readonly<{
  name: string;
  description: string;
  /** `./program` lies in the folder; another name is found on the PATH. */
  run: readonly string[];
  /** A systemd calendar expression; without it the program keeps running. */
  schedule?: string;
  /** A run missed while the Environment was off happens after it starts. */
  catchUp: boolean;
  limits: Limits;
}>;

const namePattern = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
export const isServiceName = (name: string) => namePattern.test(name);

// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const control = /[\u0000-\u001f\u007f]/;
const isLine = (value: unknown, longest: number): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= longest &&
  !control.test(value);

const bounds = {
  minutes: 24 * 60,
  memory_mb: 65_536,
  cpu_percent: 6_400,
} as const;

function limitsOf(value: unknown): Limits | null {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  for (const [key, one] of Object.entries(value))
    if (
      !Object.hasOwn(bounds, key) ||
      !Number.isInteger(one) ||
      one < 1 ||
      one > bounds[key as keyof typeof bounds]
    )
      return null;
  return value as Limits;
}

const known = new Set([
  "schema",
  "name",
  "description",
  "run",
  "schedule",
  "catch_up",
  "limits",
]);

/** The declaration, or null when anything in it is not understood: a key
 * this version does not know may be a condition it would not keep. */
export function parseService(text: string): Service | null {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const { schema, name, description, run, schedule, catch_up } = value;
  const limits = limitsOf(value.limits);
  if (
    schema !== serviceSchema ||
    Object.keys(value).some((key) => !known.has(key)) ||
    typeof name !== "string" ||
    !isServiceName(name) ||
    !isLine(description, 160) ||
    !Array.isArray(run) ||
    run.length < 1 ||
    run.length > 32 ||
    !run.every((one) => isLine(one, 1_024)) ||
    !isProgram(run[0] as string) ||
    limits === null ||
    (schedule !== undefined &&
      (typeof schedule !== "string" ||
        !/^[A-Za-z0-9*,./:~ -]{1,80}$/.test(schedule))) ||
    (catch_up !== undefined &&
      (typeof catch_up !== "boolean" || schedule === undefined)) ||
    // A program that keeps running has no longest run.
    (limits.minutes !== undefined && schedule === undefined)
  )
    return null;
  return {
    name,
    description,
    run: run as string[],
    ...(schedule === undefined ? {} : { schedule: schedule as string }),
    catchUp: catch_up !== false,
    limits,
  };
}

/** `./a/b` inside the folder, an absolute path or a plain name. */
function isProgram(program: string): boolean {
  if (program.startsWith("./"))
    return program
      .slice(2)
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== "..");
  return program.startsWith("/") || /^[A-Za-z0-9][\w.+-]*$/.test(program);
}

/** The file of the folder that the service starts, if it starts one. */
export const ownProgram = ({ run }: Service): string | null =>
  run[0]?.startsWith("./") ? run[0].slice(2) : null;

/** Where an installed copy came from. It is kept in the service's own unit,
 * so the list is what the service manager really has and outlives the copy. */
export type Origin = Readonly<{
  /** The Folder the copy is installed in. */
  folder: string;
  /** The repository's primary checkout, relative to the Folder. */
  checkout: string;
  /** The declared folder, relative to the repository. */
  path: string;
  branch: string;
  commit: string;
}>;

export const serviceMarker =
  "# Installed by `lazurio service`; it writes this file again, so change the source in its repository.";
export const serviceUnit = (name: string) => `lazurio-service-${name}.service`;
export const timerUnit = (name: string) => `lazurio-service-${name}.timer`;
export const nameOfUnit = (file: string) =>
  /^lazurio-service-(.+)\.service$/.exec(file)?.[1];

const originKeys = ["Folder", "Checkout", "Path", "Branch", "Commit"] as const;

export function originOf(unitText: string): Origin | null {
  if (!unitText.startsWith(`${serviceMarker}\n`)) return null;
  const section = /^\[X-Lazurio\]\n((?:(?!\[).*\n?)*)/m.exec(unitText)?.[1];
  const [folder, checkout, path, branch, commit] = originKeys.map(
    (key) => new RegExp(`^${key}=(.+)$`, "m").exec(section ?? "")?.[1],
  );
  return folder === undefined ||
    checkout === undefined ||
    path === undefined ||
    branch === undefined ||
    commit === undefined
    ? null
    : { folder, checkout, path, branch, commit };
}

/** A value systemd reads literally: only `%` means something in it. */
const literal = (value: string) => value.replaceAll("%", "%%");
const quoted = (value: string) =>
  `"${literal(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

export function serviceUnitText(
  service: Service,
  place: Readonly<{ copy: string; data: string; origin: Origin }>,
): string {
  const { limits, run } = service;
  const [program = "", ...rest] = run;
  const own = ownProgram(service);
  const command =
    own !== null
      ? [join(place.copy, own), ...rest]
      : program.startsWith("/")
        ? run
        : ["/usr/bin/env", ...run];
  const { origin } = place;
  return [
    serviceMarker,
    "[Unit]",
    `Description=${literal(service.description)}`,
    "",
    "[Service]",
    ...(service.schedule === undefined
      ? ["Type=simple", "Restart=always", "RestartSec=10"]
      : ["Type=oneshot", `TimeoutStartSec=${(limits.minutes ?? 60) * 60}`]),
    `ExecStart=${command.map(systemdQuote).join(" ")}`,
    `WorkingDirectory=${literal(place.copy)}`,
    `Environment=${quoted(`PATH=${unitPath}`).replaceAll("%%h", "%h")}`,
    `Environment=${quoted(`LAZURIO_SERVICE_DATA=${place.data}`)}`,
    "UMask=0077",
    ...(limits.memory_mb === undefined
      ? []
      : [`MemoryMax=${limits.memory_mb}M`]),
    ...(limits.cpu_percent === undefined
      ? []
      : [`CPUQuota=${limits.cpu_percent}%`]),
    "",
    ...(service.schedule === undefined
      ? ["[Install]", "WantedBy=default.target", ""]
      : []),
    "[X-Lazurio]",
    `Folder=${origin.folder}`,
    `Checkout=${origin.checkout}`,
    `Path=${origin.path}`,
    `Branch=${origin.branch}`,
    `Commit=${origin.commit}`,
    "",
  ].join("\n");
}

export const timerUnitText = (service: Service) =>
  [
    serviceMarker,
    "[Unit]",
    `Description=${literal(service.description)}`,
    "",
    "[Timer]",
    `OnCalendar=${service.schedule}`,
    `Persistent=${service.catchUp}`,
    "AccuracySec=5s",
    "",
    "[Install]",
    "WantedBy=timers.target",
    "",
  ].join("\n");
