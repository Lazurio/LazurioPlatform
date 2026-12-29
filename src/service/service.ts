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

type Installed = Readonly<{ name: string; origin: Origin }>;

async function installedHere(host: ServiceHost): Promise<readonly Installed[]> {
  const files = await readdir(host.units).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const found: Installed[] = [];
  for (const file of files.sort()) {
    const name = nameOfUnit(file);
    if (name === undefined || !isServiceName(name)) continue;
    const text = await readText(join(host.units, file));
    const origin = text === null ? null : originOf(text);
    if (origin?.folder === host.folder) found.push({ name, origin });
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

/** Puts a staged copy in its place. The old one goes only after it. */
async function place(services: string, name: string, staged: string) {
  const copy = join(services, name);
  const old = join(services, `.old-${name}`);
  await removeCopy(old);
  if (await exists(copy)) await rename(copy, old);
  await rename(staged, copy);
  await removeCopy(old);
}

/** What an interrupted run left beside the copies. */
async function sweep(services: string) {
  for (const name of await readdir(services))
    if (/^\.(new|old)-/.test(name))
      if (name.endsWith(".tar"))
        await rm(join(services, name), { force: true });
      else await removeCopy(join(services, name));
}

/** Runs the installed service from now on: its timer, or itself. */
async function start(
  host: ServiceHost,
  service: Pick<Service, "name" | "schedule">,
): Promise<string | null> {
  const unit =
    service.schedule === undefined
      ? serviceUnit(service.name)
      : timerUnit(service.name);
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
  const declared = await git(host, source.checkout, [
    "cat-file",
    "blob",
    `${head.commit}:${source.path}/${serviceFile}`,
  ]);
  if (!declared.ok) return blocked("not-published", serviceFile);
  const service = parseService(declared.stdout);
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
  const origin: Origin = {
    folder: host.folder,
    checkout: relative(host.folder, source.checkout),
    path: source.path,
    ...head,
  };

  return locked(host, async (): Promise<InstallResult> => {
    const unit = join(host.units, serviceUnit(name));
    const timer = join(host.units, timerUnit(name));
    const known = await readText(unit);
    const before = known === null ? null : originOf(known);
    if (
      (known !== null &&
        (before?.folder !== origin.folder ||
          before.checkout !== origin.checkout ||
          before.path !== origin.path)) ||
      (known === null && (await exists(timer)))
    )
      return blocked("name-taken", name);
    const services = await openServices(host.folder, true);
    if (services === null || services === "absent")
      return blocked("services-not-ours");
    await sweep(services);
    const copy = join(services, name);
    const data = join(host.data, name);
    const wanted = await copyState(copy, entries);
    if (wanted === "changed") {
      // Somebody may have repaired the installed copy by hand; that belongs
      // in the repository and is not thrown away here.
      const recorded =
        before === null ? null : await recordedEntries(host, before, false);
      if (recorded === null || (await copyState(copy, recorded)) !== "same")
        return blocked(before === null ? "name-taken" : "copy-changed", copy);
    }
    const text = serviceUnitText(service, { copy, data, origin });
    const timerText =
      service.schedule === undefined ? null : timerUnitText(service);
    const timerBefore = await readText(timer);
    const same =
      wanted === "same" && known === text && timerBefore === timerText;
    if (wanted !== "same") {
      const staged = await stageCopy(
        host,
        { ...source, commit: head.commit },
        entries,
        services,
      );
      if (staged === null) return blocked("content-unsupported");
      await place(services, name, staged);
    }
    await mkdir(data, { recursive: true, mode: 0o700 });
    if (!same) {
      // One that changes from a timer to a running program, or back, must
      // not leave its other unit behind.
      if (timerBefore !== null && timerText === null) {
        await manager(host, "disable", "--now", "--quiet", timerUnit(name));
        await rm(timer, { force: true });
      }
      if (known !== null && timerBefore === null && timerText !== null)
        await manager(host, "disable", "--now", "--quiet", serviceUnit(name));
      await mkdir(host.units, { recursive: true });
      await writeUnit(host, serviceUnit(name), text);
      if (timerText !== null) await writeUnit(host, timerUnit(name), timerText);
      const reloaded = await manager(host, "daemon-reload");
      if (!reloaded.ok) return blocked("manager-failed", reloaded.detail);
    }
    if (!same || !(await isActive(host, name, timerText !== null))) {
      const failure = await start(host, service);
      if (failure !== null) return blocked("manager-failed", failure);
    }
    return {
      kind: "service-installed",
      name,
      copy,
      data,
      commit: head.commit,
      state:
        before === null
          ? "installed"
          : wanted === "same" || before.commit === head.commit
            ? "current"
            : "updated",
    };
  });
}

const isActive = async (host: ServiceHost, name: string, timed: boolean) =>
  (
    await manager(
      host,
      "is-active",
      "--quiet",
      timed ? timerUnit(name) : serviceUnit(name),
    )
  ).ok;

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
    const entries = await recordedEntries(host, found.origin, true);
    const copy = join(host.folder, servicesName, name);
    const services = await openServices(host.folder, false);
    // Without the source nobody can say that the copy holds nothing new.
    const ours =
      services !== null &&
      services !== "absent" &&
      entries !== null &&
      (await copyState(copy, entries)) === "same";
    if (ours) await removeCopy(copy);
    for (const unit of units) await rm(join(host.units, unit), { force: true });
    await manager(host, "daemon-reload");
    // A failed last run would keep the removed unit in systemd's lists.
    await manager(host, "reset-failed", serviceUnit(name));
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
 * commit it was installed at. Nothing is updated and nothing changed by hand
 * is overwritten. */
export async function restoreServices(
  host: ServiceHost,
): Promise<
  Blocked | Readonly<{ kind: "services-restored"; services: Restored[] }>
> {
  return locked(host, async () => {
    const answers: Restored[] = [];
    const installed = await installedHere(host);
    const services =
      installed.length === 0 ? "" : await openServices(host.folder, true);
    if (services === null || services === "absent")
      return blocked("services-not-ours");
    if (services !== "") await sweep(services);
    for (const { name, origin } of installed) {
      const entries = await recordedEntries(host, origin, true);
      const state =
        entries === null
          ? null
          : await copyState(join(services, name), entries);
      if (entries === null || state === null)
        answers.push({ name, state: "source-missing" });
      else if (state !== "missing")
        answers.push({ name, state: state === "same" ? "present" : "changed" });
      else {
        const staged = await stageCopy(
          host,
          {
            checkout: join(host.folder, origin.checkout),
            commit: origin.commit,
            path: origin.path,
          },
          entries,
          services,
        );
        if (staged === null) {
          answers.push({ name, state: "failed" });
          continue;
        }
        await place(services, name, staged);
        const timed = await exists(join(host.units, timerUnit(name)));
        // One that keeps running has failed or holds the deleted files.
        const failure = timed ? null : await start(host, { name });
        answers.push({ name, state: failure === null ? "restored" : "failed" });
      }
    }
    return { kind: "services-restored" as const, services: answers };
  });
}

export type Listed = Readonly<{
  name: string;
  source: string;
  commit: string;
  copy: "same" | "missing" | "changed" | "source-missing";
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
    (await installedHere(host)).map(async ({ name, origin }) => {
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
