import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { acquireFileLock, FileLockError } from "../platform/flock";
import { writeDurableFile } from "../update/durable-file";
import { ask, git, line, type WorkshopRun } from "../workshop/git";
import {
  copyState,
  type Entry,
  entriesAt,
  removeCopy,
  stageCopy,
} from "./copy";
import {
  isServiceName,
  nameOfUnit,
  type Origin,
  originOf,
  ownProgram,
  parseService,
  type Service,
  serviceFile,
  servicesMarker,
  servicesName,
  servicesSchema,
  serviceUnit,
  serviceUnitText,
  timerUnit,
  timerUnitText,
} from "./model";

/** What has to keep running in an Environment (decision 0242, F78): its
 * original is in a repository on GitHub, the installed copy is Lazurio's and
 * the list is what the service manager has. */
export type ServiceHost = WorkshopRun &
  Readonly<{
    folder: string;
    /** Where user units live and where each service keeps its data. */
    units: string;
    data: string;
  }>;

export type Refusal =
  | "outside-folder"
  | "not-primary-checkout"
  | "remote-unavailable"
  | "not-published"
  | "declaration-invalid"
  | "content-unsupported"
  | "program-missing"
  | "schedule-invalid"
  | "name-taken"
  | "services-not-ours"
  | "copy-changed"
  | "not-installed"
  | "busy"
  | "manager-failed";

export type Blocked = Readonly<{
  kind: "blocked";
  reason: Refusal;
  detail?: string;
}>;

const blocked = (reason: Refusal, detail = ""): Blocked => ({
  kind: "blocked",
  reason,
  ...(detail === "" ? {} : { detail }),
});

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

const manager = (host: ServiceHost, ...args: string[]) =>
  ask(host, ["systemctl", "--user", ...args]);

/** `services` of the Folder, made whole beside its place so that no other
 * run sees it without its marker. Null when somebody else's lies there. */
async function openServices(
  folder: string,
  create: boolean,
): Promise<string | null | "absent"> {
  const path = join(folder, servicesName);
  if (!(await exists(path))) {
    if (!create) return "absent";
    const made = await mkdtemp(join(folder, ".services-"));
    await writeFile(
      join(made, servicesMarker),
      `${JSON.stringify({ schema: servicesSchema })}\n`,
      { flag: "wx", mode: 0o600 },
    );
    await rename(made, path).catch(() =>
      rm(made, { recursive: true, force: true }),
    );
  }
  try {
    const stat = await lstat(path);
    const marker = JSON.parse(
      await readFile(join(path, servicesMarker), "utf8"),
    ) as { schema?: unknown };
    return stat.isDirectory() &&
      stat.uid === process.getuid?.() &&
      (stat.mode & 0o022) === 0 &&
      marker.schema === servicesSchema
      ? path
      : null;
  } catch {
    return null;
  }
}

/** One change of the services at a time. The lock lies beside the folder,
 * because the folder may be the thing that is gone. */
async function locked<T>(
  host: ServiceHost,
  act: () => Promise<T>,
): Promise<T | Blocked> {
  await mkdir(host.data, { recursive: true, mode: 0o700 });
  let lock: Awaited<ReturnType<typeof acquireFileLock>>;
  try {
    lock = await acquireFileLock(join(host.data, ".lock"), {
      timeoutMs: 30_000,
      pollMs: 100,
    });
  } catch (error) {
    if (error instanceof FileLockError && error.reason === "busy")
      return blocked("busy");
    throw error;
  }
  try {
    return await act();
  } finally {
    await lock.release();
  }
}

const writeUnit = (host: ServiceHost, unit: string, text: string) =>
  writeDurableFile(host.units, unit, new TextEncoder().encode(text));

const readText = (path: string) =>
  readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });

/** An installation under way. It is written before the first change and goes
 * after the service manager runs the result, so whatever stops in between is
 * known and the next install or restore finishes it. */
type Pending = Readonly<{
  name: string;
  /** What is being installed. */
  origin: Origin;
  /** The commit whose copy was in place before, if any. */
  previous: string | null;
  /** The names beside the copies that this installation may use. They are
   * random and chosen here, so nothing else can be taken for them. */
  staged: string;
  old: string;
}>;

const pendingSchema = "lazurio.service-pending.v1";
const pendingFile = (name: string) => `.pending-${name}.json`;
const artifact = /^\.(?:new|old)-[0-9a-f]{32}$/;

async function readPending(
  host: ServiceHost,
  name: string,
): Promise<Pending | null> {
  const text = await readText(join(host.data, pendingFile(name)));
  if (text === null) return null;
  const value = JSON.parse(text) as Pending & { schema?: unknown };
  if (
    value.schema !== pendingSchema ||
    value.name !== name ||
    !artifact.test(value.staged) ||
    !artifact.test(value.old) ||
    typeof value.origin?.folder !== "string"
  )
    throw new Error("The record of an unfinished installation is damaged");
  return value;
}

async function writePending(
  host: ServiceHost,
  value: Omit<Pending, "staged" | "old">,
): Promise<Pending> {
  const pending: Pending = {
    ...value,
    staged: `.new-${randomBytes(16).toString("hex")}`,
    old: `.old-${randomBytes(16).toString("hex")}`,
  };
  await writeDurableFile(
    host.data,
    pendingFile(value.name),
    new TextEncoder().encode(
      `${JSON.stringify({ schema: pendingSchema, ...pending })}\n`,
    ),
  );
  return pending;
}

const endPending = (host: ServiceHost, name: string) =>
  rm(join(host.data, pendingFile(name)), { force: true });

type Installed = Readonly<{
  name: string;
  /** What the unit records; without a unit, what was being installed. */
  origin: Origin;
  pending: Pending | null;
}>;

const filesIn = (directory: string) =>
  readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });

async function installedHere(host: ServiceHost): Promise<readonly Installed[]> {
  const names = new Set<string>();
  for (const file of await filesIn(host.units))
    names.add(nameOfUnit(file) ?? "");
  for (const file of await filesIn(host.data))
    names.add(/^\.pending-(.+)\.json$/.exec(file)?.[1] ?? "");
  const found: Installed[] = [];
  for (const name of [...names].filter(isServiceName).sort()) {
    const text = await readText(join(host.units, serviceUnit(name)));
    const recorded = await readPending(host, name);
    const pending = recorded?.origin.folder === host.folder ? recorded : null;
    const origin = text === null ? pending?.origin : originOf(text);
    if (origin?.folder === host.folder) found.push({ name, origin, pending });
  }
  return found;
}

const treeAt = (
  host: ServiceHost,
  checkout: string,
  commit: string,
  path: string,
) => line(host, checkout, ["rev-parse", "--verify", "-q", `${commit}:${path}`]);

/** The recorded files of an installed service, asking GitHub only for a
 * commit this checkout does not have. */
async function recordedEntries(
  host: ServiceHost,
  origin: Origin,
  fetch: boolean,
): Promise<readonly Entry[] | null> {
  const checkout = join(host.folder, origin.checkout);
  if (!(await exists(checkout))) return null;
  const read = () => entriesAt(host, checkout, origin.commit, origin.path);
  let entries = await read();
  if (entries === null && fetch) {
    await git(host, checkout, ["fetch", "--quiet", "origin"], 180_000);
    entries = await read();
  }
  return entries === "unsupported" ? null : entries;
}

async function declarationAt(
  host: ServiceHost,
  { checkout, commit, path }: Origin,
): Promise<Service | null> {
  const declared = await git(host, join(host.folder, checkout), [
    "cat-file",
    "blob",
    `${commit}:${path}/${serviceFile}`,
  ]);
  return declared.ok ? parseService(declared.stdout) : null;
}

/** Which folder of which repository the person names. It need not be in the
 * checkout's current files: what counts is the published branch. */
async function locate(
  host: ServiceHost,
  asked: string,
): Promise<Readonly<{ checkout: string; path: string }> | Blocked> {
  let present = asked;
  let below = "";
  while (!(await exists(present))) {
    if (dirname(present) === present) return blocked("outside-folder");
    below = below === "" ? basename(present) : join(basename(present), below);
    present = dirname(present);
  }
  const real = await realpath(present);
  if (!real.startsWith(`${host.folder}/`)) return blocked("outside-folder");
  const [top, gitDir, commonDir] = await Promise.all([
    line(host, real, ["rev-parse", "--show-toplevel"]),
    line(host, real, ["rev-parse", "--absolute-git-dir"]),
    line(host, real, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]),
  ]);
  if (
    top === null ||
    !top.startsWith(`${host.folder}/`) ||
    gitDir === null ||
    gitDir !== commonDir
  )
    return blocked("not-primary-checkout");
  const path = join(relative(top, real), below);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  if (path === "." || path === "" || /[\u0000-\u001f\u007f]/.test(top + path))
    return blocked("not-published");
  return { checkout: top, path };
}

async function published(
  host: ServiceHost,
  checkout: string,
): Promise<Readonly<{ branch: string; commit: string }> | Blocked> {
  const [fetched, symref] = await Promise.all([
    git(host, checkout, ["fetch", "--quiet", "origin"], 180_000),
    git(host, checkout, ["ls-remote", "--symref", "origin", "HEAD"]),
  ]);
  if (!fetched.ok) return blocked("remote-unavailable", fetched.detail);
  const branch = symref.ok
    ? /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(symref.stdout)?.[1]
    : undefined;
  const commit =
    branch === undefined
      ? null
      : await line(host, checkout, [
          "rev-parse",
          "--verify",
          "-q",
          `refs/remotes/origin/${branch}^{commit}`,
        ]);
  return branch === undefined || commit === null
    ? blocked("remote-unavailable")
    : { branch, commit };
}

/** Takes away what an unfinished installation left beside the copies: only
 * what its record names. The copy it had put aside goes only when it is
 * still what was installed. */
async function clearPending(
  host: ServiceHost,
  services: string,
  { origin, previous, staged, old }: Pending,
): Promise<void> {
  await rm(join(services, `${staged}.tar`), { force: true });
  await removeCopy(join(services, staged));
  const aside = join(services, old);
  if (previous === null || !(await exists(aside))) return;
  const entries = await recordedEntries(
    host,
    { ...origin, commit: previous },
    false,
  );
  if (entries !== null && (await copyState(aside, entries)) === "same")
    await removeCopy(aside);
}

const unitToRun = ({ name, schedule }: Pick<Service, "name" | "schedule">) =>
  schedule === undefined ? serviceUnit(name) : timerUnit(name);

/** Whether it runs now and will after the Environment starts again. */
async function isRunning(host: ServiceHost, service: Service) {
  for (const verb of ["is-active", "is-enabled"])
    if (!(await manager(host, verb, "--quiet", unitToRun(service))).ok)
      return false;
  return true;
}

/** Runs the installed service from now on: its timer, or itself. */
async function start(
  host: ServiceHost,
  service: Pick<Service, "name" | "schedule">,
): Promise<string | null> {
  const unit = unitToRun(service);
  for (const args of [
    ["enable", "--quiet", unit],
    ["restart", unit],
  ]) {
    const answer = await manager(host, ...args);
    if (!answer.ok) return answer.detail || "systemctl";
  }
  return null;
}

export type InstallResult =
  | Blocked
  | Readonly<{
      kind: "service-installed";
      name: string;
      copy: string;
      data: string;
      commit: string;
      /** `current`: the same files were installed already. */
      state: "installed" | "updated" | "current";
    }>;

/** Installs the declared folder as it is on the repository's published
 * default branch; asked again, brings the newest one. */
export async function installService(
  host: ServiceHost,
  asked: string,
): Promise<InstallResult> {
  const source = await locate(host, asked);
  if ("kind" in source) return source;
  const head = await published(host, source.checkout);
  if ("kind" in head) return head;
  const entries = await entriesAt(
    host,
    source.checkout,
    head.commit,
    source.path,
  );
  if (entries === null) return blocked("not-published");
  if (entries === "unsupported") return blocked("content-unsupported");
  if (!entries.some((one) => one.path === serviceFile))
    return blocked("not-published", serviceFile);
  const origin: Origin = {
    folder: host.folder,
    checkout: relative(host.folder, source.checkout),
    path: source.path,
    ...head,
  };
  const service = await declarationAt(host, origin);
  if (service === null) return blocked("declaration-invalid");
  const program = ownProgram(service);
  if (
    program !== null &&
    entries.find((one) => one.path === program)?.executable !== true
  )
    return blocked("program-missing", program);
  if (service.schedule !== undefined) {
    const read = await ask(host, [
      "systemd-analyze",
      "calendar",
      "--",
      service.schedule,
    ]);
    if (!read.ok) return blocked("schedule-invalid", service.schedule);
  }
  const { name } = service;

  return locked(host, async (): Promise<InstallResult> => {
    const known = await readText(join(host.units, serviceUnit(name)));
    const before = known === null ? null : originOf(known);
    const pending = await readPending(host, name);
    const others = (one: Origin | null) =>
      one?.folder !== origin.folder ||
      one.checkout !== origin.checkout ||
      one.path !== origin.path;
    if (
      (known !== null && others(before)) ||
      (pending !== null && others(pending.origin)) ||
      (known === null &&
        pending === null &&
        (await exists(join(host.units, timerUnit(name)))))
    )
      return blocked("name-taken", name);
    const applied = await apply(host, { service, entries, origin, pending });
    if (applied.kind === "blocked")
      return applied.reason === "copy-changed" &&
        before === null &&
        pending === null
        ? blocked("name-taken", applied.detail)
        : applied;
    return {
      kind: "service-installed",
      name,
      copy: applied.copy,
      data: join(host.data, name),
      commit: head.commit,
      state:
        before === null
          ? "installed"
          : applied.kept || before.commit === head.commit
            ? "current"
            : "updated",
    };
  });
}

type Applied =
  | Blocked
  | Readonly<{
      kind: "applied";
      copy: string;
      /** The files were in place already. */
      kept: boolean;
      changed: boolean;
    }>;

/** Makes the copy, the units and the service manager agree with `origin`.
 * Whatever an earlier run left half done, this ends in the same state. */
async function apply(
  host: ServiceHost,
  {
    service,
    entries,
    origin,
    pending,
  }: Readonly<{
    service: Service;
    entries: readonly Entry[];
    origin: Origin;
    pending: Pending | null;
  }>,
): Promise<Applied> {
  const { name } = service;
  const services = await openServices(host.folder, true);
  if (services === null || services === "absent")
    return blocked("services-not-ours");
  const copy = join(services, name);
  const data = join(host.data, name);
  const timer = join(host.units, timerUnit(name));
  const known = await readText(join(host.units, serviceUnit(name)));
  const recorded = known === null ? null : originOf(known);
  const timerBefore = await readText(timer);

  const wanted = await copyState(copy, entries);
  let previous: string | null = null;
  if (wanted === "changed") {
    // Somebody may have repaired the installed copy by hand; that belongs in
    // the repository and is not thrown away here.
    for (const commit of new Set([
      recorded?.commit,
      pending?.origin.commit,
      pending?.previous,
    ])) {
      if (typeof commit !== "string" || previous !== null) continue;
      const files = await recordedEntries(host, { ...origin, commit }, false);
      if (files !== null && (await copyState(copy, files)) === "same")
        previous = commit;
    }
    if (previous === null) return blocked("copy-changed", copy);
  }

  const text = serviceUnitText(service, { copy, data, origin });
  const timerText =
    service.schedule === undefined ? null : timerUnitText(service);
  if (
    pending === null &&
    wanted === "same" &&
    known === text &&
    timerBefore === timerText &&
    (await isRunning(host, service))
  )
    return { kind: "applied", copy, kept: true, changed: false };

  if (pending !== null) await clearPending(host, services, pending);
  const { staged, old } = await writePending(host, { name, origin, previous });
  if (wanted !== "same") {
    const made = await stageCopy(
      host,
      {
        checkout: join(host.folder, origin.checkout),
        commit: origin.commit,
        path: origin.path,
      },
      entries,
      join(services, staged),
    );
    if (!made) {
      await rm(join(services, `${staged}.tar`), { force: true });
      await removeCopy(join(services, staged));
      // Nothing changed yet; an earlier unfinished run stays recorded.
      if (pending === null) await endPending(host, name);
      return blocked("content-unsupported");
    }
    if (previous !== null) await rename(copy, join(services, old));
    await rename(join(services, staged), copy);
    await removeCopy(join(services, old));
  }
  await mkdir(data, { recursive: true, mode: 0o700 });
  // One that changes from a timer to a running program, or back, must not
  // leave its other unit behind.
  const other =
    timerBefore !== null && timerText === null
      ? timerUnit(name)
      : known !== null && timerBefore === null && timerText !== null
        ? serviceUnit(name)
        : null;
  if (other !== null) {
    const stopped = await manager(host, "disable", "--now", "--quiet", other);
    if (!stopped.ok) return blocked("manager-failed", stopped.detail);
  }
  await mkdir(host.units, { recursive: true });
  await writeUnit(host, serviceUnit(name), text);
  if (timerText === null) await rm(timer, { force: true });
  else await writeUnit(host, timerUnit(name), timerText);
  const reloaded = await manager(host, "daemon-reload");
  if (!reloaded.ok) return blocked("manager-failed", reloaded.detail);
  const failure = await start(host, service);
  if (failure !== null) return blocked("manager-failed", failure);
  await endPending(host, name);
  return { kind: "applied", copy, kept: wanted === "same", changed: true };
}

export type RemoveResult =
  | Blocked
  | Readonly<{
      kind: "service-removed";
      name: string;
      /** The service's data stay; so does a copy somebody changed. */
      data: string;
      keptCopy?: string;
    }>;

export async function removeService(
  host: ServiceHost,
  name: string,
): Promise<RemoveResult> {
  return locked(host, async (): Promise<RemoveResult> => {
    const found = (await installedHere(host)).find((one) => one.name === name);
    if (found === undefined) return blocked("not-installed", name);
    const units = [timerUnit(name), serviceUnit(name)];
    for (const unit of units)
      if (await exists(join(host.units, unit))) {
        const stopped = await manager(
          host,
          "disable",
          "--now",
          "--quiet",
          unit,
        );
        if (!stopped.ok) return blocked("manager-failed", stopped.detail);
      }
    const copy = join(host.folder, servicesName, name);
    const services = await openServices(host.folder, false);
    // Without the source nobody can say that the copy holds nothing new.
    if (services !== null && services !== "absent") {
      if (found.pending !== null)
        await clearPending(host, services, found.pending);
      const commits = [
        found.origin.commit,
        found.pending?.origin.commit,
        found.pending?.previous,
      ];
      for (const commit of new Set(commits)) {
        if (typeof commit !== "string") continue;
        const files = await recordedEntries(
          host,
          { ...found.origin, commit },
          true,
        );
        if (files !== null && (await copyState(copy, files)) === "same") {
          await removeCopy(copy);
          break;
        }
      }
    }
    for (const unit of units) await rm(join(host.units, unit), { force: true });
    await manager(host, "daemon-reload");
    // A failed last run would keep the removed unit in systemd's lists.
    await manager(host, "reset-failed", serviceUnit(name));
    await endPending(host, name);
    return {
      kind: "service-removed",
      name,
      data: join(host.data, name),
      ...((await exists(copy)) ? { keptCopy: copy } : {}),
    };
  });
}

export type Restored = Readonly<{
  name: string;
  state: "present" | "restored" | "changed" | "source-missing" | "failed";
}>;

/** Every installed copy that is gone comes back from the repository at the
 * commit it was installed at, and an installation that stopped half way is
 * finished. Nothing is updated and nothing changed by hand is overwritten. */
export async function restoreServices(
  host: ServiceHost,
): Promise<
  Blocked | Readonly<{ kind: "services-restored"; services: Restored[] }>
> {
  return locked(host, async () => {
    const services: Restored[] = [];
    for (const { name, origin, pending } of await installedHere(host)) {
      const wanted = pending?.origin ?? origin;
      const entries = await recordedEntries(host, wanted, true);
      const declared =
        entries === null ? null : await declarationAt(host, wanted);
      if (entries === null || declared?.name !== name) {
        services.push({ name, state: "source-missing" });
        continue;
      }
      if (pending === null) {
        const copy = join(host.folder, servicesName, name);
        const state = await copyState(copy, entries);
        if (state !== "missing") {
          services.push({
            name,
            state: state === "same" ? "present" : "changed",
          });
          continue;
        }
      }
      const applied = await apply(host, {
        service: declared,
        entries,
        origin: wanted,
        pending,
      });
      if (applied.kind === "applied")
        services.push({ name, state: "restored" });
      else if (applied.reason === "services-not-ours") return applied;
      else
        services.push({
          name,
          state: applied.reason === "copy-changed" ? "changed" : "failed",
        });
    }
    return { kind: "services-restored" as const, services };
  });
}

export type Listed = Readonly<{
  name: string;
  source: string;
  commit: string;
  copy: "same" | "missing" | "changed" | "source-missing";
  /** Its installation stopped half way; install or restore finishes it. */
  unfinished: boolean;
  /** The checkout already knows a newer published version. */
  newer: boolean;
  schedule: string | null;
  state: "running" | "waiting" | "stopped" | "failed" | "unknown";
  lastRun: string | null;
  nextRun: string | null;
}>;

const instant = (value: string | undefined) => {
  // `Tue 2026-12-29 14:00:29 UTC`; empty or `n/a` where there is none.
  const at = Date.parse((value ?? "").replace(/^\w{3} /, ""));
  return Number.isNaN(at) ? null : new Date(at).toISOString();
};

async function shown(
  host: ServiceHost,
  unit: string,
  properties: string,
): Promise<ReadonlyMap<string, string> | null> {
  const answer = await ask({ ...host, env: { ...host.env, TZ: "UTC" } }, [
    "systemctl",
    "--user",
    "show",
    `--property=${properties}`,
    "--",
    unit,
  ]);
  if (!answer.ok) return null;
  return new Map(
    answer.stdout.split("\n").flatMap((row) => {
      const at = row.indexOf("=");
      return at < 1 ? [] : [[row.slice(0, at), row.slice(at + 1)] as const];
    }),
  );
}

/** Reads only, and asks nobody but this machine. */
export async function listServices(host: ServiceHost): Promise<Listed[]> {
  return Promise.all(
    (await installedHere(host)).map(async ({ name, origin, pending }) => {
      const checkout = join(host.folder, origin.checkout);
      const timerText = await readText(join(host.units, timerUnit(name)));
      const [entries, installed, newest, service, timer] = await Promise.all([
        recordedEntries(host, origin, false),
        treeAt(host, checkout, origin.commit, origin.path),
        treeAt(
          host,
          checkout,
          `refs/remotes/origin/${origin.branch}`,
          origin.path,
        ),
        shown(
          host,
          serviceUnit(name),
          "ActiveState,Result,ExecMainStartTimestamp",
        ),
        timerText === null
          ? null
          : shown(host, timerUnit(name), "ActiveState,NextElapseUSecRealtime"),
      ]);
      const active = service?.get("ActiveState");
      const state =
        service === null
          ? "unknown"
          : active === "active" || active === "activating"
            ? "running"
            : active === "failed" ||
                (service.get("Result") ?? "success") !== "success"
              ? "failed"
              : timer?.get("ActiveState") === "active"
                ? "waiting"
                : "stopped";
      return {
        name,
        source: `${origin.checkout}/${origin.path}`,
        commit: origin.commit,
        copy:
          entries === null
            ? "source-missing"
            : await copyState(join(host.folder, servicesName, name), entries),
        unfinished: pending !== null,
        newer: newest !== null && installed !== null && newest !== installed,
        schedule:
          timerText === null
            ? null
            : (/^OnCalendar=(.+)$/m.exec(timerText)?.[1] ?? null),
        state,
        lastRun: instant(service?.get("ExecMainStartTimestamp")),
        nextRun: instant(timer?.get("NextElapseUSecRealtime")),
      } as const;
    }),
  );
}
